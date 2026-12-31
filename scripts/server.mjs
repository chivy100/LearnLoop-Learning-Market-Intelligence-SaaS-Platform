// Operator tool for a real server, where the application and MySQL run on the same machine.
//
//   node scripts/server.mjs init          --admin <mysql option file> --confirm-database learnloop_prod
//   node scripts/server.mjs migrate       --admin <mysql option file> --confirm-database learnloop_prod
//   node scripts/server.mjs first-admin
//   node scripts/server.mjs approve-admin
//   node scripts/server.mjs backup        --admin <mysql option file> --out <folder> [--keep-days 14]
//   node scripts/server.mjs verify-backup --admin <mysql option file> --from <backup folder>
//   node scripts/server.mjs restore       --admin <mysql option file> --from <backup folder> --confirm-database learnloop_prod
//
// Settings are read from --env <file> (default: .env at the project root), the same file the
// server reads. The admin file is a MySQL option file: [client] with user= and password=.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import {
  backupKey, checkPieces, countProblems, folderName, listFiles, MANIFEST, openSealed, pruneBackups, readManifest, sealFile, sealStream,
} from './lib/backup.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const DATABASE = 'learnloop_prod';
const CHECK_DATABASE = 'learnloop_restore_check';
const RESERVED_PORTS = [3307, 3308, 3316];
const WINDOWS = process.platform === 'win32';

const fail = (message) => { console.error(`\n${message}`); process.exit(1); };
const [command, ...rest] = process.argv.slice(2);
const option = (name) => { const at = rest.indexOf(`--${name}`); return at === -1 ? undefined : rest[at + 1]; };

const envFile = path.resolve(option('env') ?? path.join(root, '.env'));
const settings = () => {
  if (!existsSync(envFile)) fail(`Settings file not found: ${envFile}`);
  return parseEnv(readFileSync(envFile, 'utf8'));
};

function tool(name) {
  const file = WINDOWS ? `${name}.exe` : name;
  const programs = process.env.ProgramFiles ?? 'C:\\Program Files';
  const dirs = [
    process.env.MYSQL_BIN_DIR, ...String(process.env.PATH ?? '').split(path.delimiter),
    ...(WINDOWS ? ['8.4', '8.0'].map((version) => path.join(programs, 'MySQL', `MySQL Server ${version}`, 'bin')) : ['/usr/bin', '/usr/local/mysql/bin']),
  ];
  const found = dirs.filter(Boolean).map((dir) => path.join(dir, file)).find((candidate) => existsSync(candidate));
  if (!found) fail(`${name} was not found. Install the MySQL client, or set MYSQL_BIN_DIR to its folder.`);
  return found;
}

function connection(env) {
  const admin = option('admin');
  if (!admin || !existsSync(admin)) fail('Name the MySQL administrator option file: --admin <file>');
  const port = Number(env.MYSQL_PORT ?? 3306);
  if (env.MYSQL_HOST !== '127.0.0.1') fail('MYSQL_HOST must be 127.0.0.1: the database runs on the same server.');
  if (RESERVED_PORTS.includes(port)) fail(`Port ${port} is reserved for the project maintainer's own databases.`);
  if (!env.MYSQL_SSL_CA) fail('MYSQL_SSL_CA is required: every connection uses TLS.');
  // --defaults-extra-file has to come first.
  return [`--defaults-extra-file=${path.resolve(admin)}`, '--protocol=TCP', '-h', '127.0.0.1', '-P', String(port),
    '--ssl-mode=VERIFY_CA', `--ssl-ca=${env.MYSQL_SSL_CA}`, '--default-character-set=utf8mb4'];
}

function sql(env, statements, database) {
  const result = spawnSync(tool('mysql'), [...connection(env), '--batch', '--skip-column-names', ...(database ? [database] : [])],
    { input: statements, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) fail(`MySQL refused:\n${String(result.stderr || result.error?.message || '').trim()}`);
  return result.stdout.trim();
}

/** Refuses to act on any server other than the one named in the settings. */
function pinnedServer(env) {
  const uuid = sql(env, 'SELECT @@server_uuid;');
  if (String(env.LEARNLOOP_SERVER_UUID ?? '').toLowerCase() !== uuid.toLowerCase()) {
    fail(`This MySQL server is ${uuid}, and the settings name ${env.LEARNLOOP_SERVER_UUID || 'none'}.\nIf it is the right server, set LEARNLOOP_SERVER_UUID=${uuid} in ${envFile}.`);
  }
}

const confirmed = () => { if (option('confirm-database') !== DATABASE) fail(`Add --confirm-database ${DATABASE} to show you mean this database.`); };

/** A password that can be written inside an SQL string without escaping. */
function password(env, name) {
  const value = env[name] ?? '';
  if (!/^[\x21-\x7e]{16,}$/.test(value) || /['"\\]/.test(value)) fail(`${name} must be at least 16 characters, without spaces, quotes or backslashes.`);
  return value;
}

function init() {
  const env = settings();
  confirmed();
  const uuid = sql(env, 'SELECT @@server_uuid;');
  if (env.LEARNLOOP_SERVER_UUID && env.LEARNLOOP_SERVER_UUID.toLowerCase() !== uuid.toLowerCase()) {
    fail(`This MySQL server is ${uuid}, not the one named by LEARNLOOP_SERVER_UUID. Nothing was changed.`);
  }
  sql(env, [
    `CREATE DATABASE IF NOT EXISTS ${DATABASE} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`,
    `CREATE USER IF NOT EXISTS 'learnloop_app'@'localhost' IDENTIFIED BY '${password(env, 'MYSQL_PASSWORD')}' REQUIRE SSL;`,
    `CREATE USER IF NOT EXISTS 'learnloop_migrator'@'localhost' IDENTIFIED BY '${password(env, 'MYSQL_MIGRATOR_PASSWORD')}' REQUIRE SSL;`,
  ].join('\n'));
  console.log(`Database and accounts are ready.\nAdd this line to ${envFile} if it is not there:\n  LEARNLOOP_SERVER_UUID=${uuid}`);
}

const childEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(MYSQL_|LEARNLOOP_|NODE_ENV$|APP_ENV$)/.test(name)));

function node(args, cwd, extra = {}) {
  const result = spawnSync(process.execPath, args, { cwd, env: { ...childEnv(), ...extra }, encoding: 'utf8' });
  if (result.status !== 0) fail(String(result.stderr || result.stdout).trim());
  return result.stdout.trim();
}

const forTarget = (text) => text.replaceAll('learnloop_dev', DATABASE);

function applyRuntimeRights(env) {
  for (const file of ['03_app_grants.sql', '04_support_identity_boundary.sql']) {
    sql(env, forTarget(readFileSync(path.join(root, 'db', 'provision', file), 'utf8')), DATABASE);
  }
}

function migrate() {
  const env = settings();
  confirmed();
  pinnedServer(env);
  const revoke = "REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'learnloop_migrator'@'localhost';";
  const ledger = sql(env, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '${DATABASE}' AND table_name = 'schema_migrations';`);
  const later = ledger === '1' && sql(env, "SELECT COUNT(*) FROM schema_migrations WHERE version LIKE '010%';", DATABASE) === '1';
  try {
    for (const profile of later ? ['g6-domain'] : ['g5-foundation', 'g6-domain']) {
      const grants = forTarget(node(['scripts/uat.mjs', 'migrator-grants', profile], root));
      sql(env, `${revoke}\n${grants}`);
      const account = env.MYSQL_MIGRATOR_USER ? {} : { MYSQL_MIGRATOR_USER: 'learnloop_migrator' };
      console.log(node([`--env-file=${envFile}`, 'src/cli/migrate.js', '--profile', profile, '--database', DATABASE, '--apply', '--confirm-database', DATABASE], path.join(root, 'backend'), account));
    }
  } finally {
    sql(env, revoke);
  }
  applyRuntimeRights(env);
  console.log(`${DATABASE} is up to date.`);
}

/** The interactive account commands, told that they are run on the server itself. */
function operatorCommand(script) {
  settings();
  const child = spawn(process.execPath, [`--env-file=${envFile}`, script],
    { cwd: path.join(root, 'backend'), env: { ...childEnv(), LEARNLOOP_SERVER_BOOTSTRAP: '1' }, stdio: 'inherit' });
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
}
const firstAdmin = () => operatorCommand('src/cli/bootstrap-admin.js');
const approveAdmin = () => operatorCommand('src/cli/platform-operator.js');

const storageFolder = (env) => path.resolve(root, env.FILE_STORAGE_DIR || 'storage');

function tableCounts(env, database) {
  const tables = sql(env, `SELECT table_name FROM information_schema.tables WHERE table_schema = '${database}' AND table_type = 'BASE TABLE' ORDER BY table_name;`).split(/\r?\n/).filter(Boolean);
  const query = tables.map((table) => `SELECT '${table}', COUNT(*) FROM \`${table}\``).join(' UNION ALL ');
  return Object.fromEntries(sql(env, `${query};`, database).split(/\r?\n/).map((line) => { const [table, count] = line.split('\t'); return [table.trim(), Number(count)]; }));
}

const objectCounts = (env, database) => ({
  triggers: Number(sql(env, `SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = '${database}';`)),
  routines: Number(sql(env, `SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = '${database}';`)),
});

async function backup() {
  const env = settings();
  pinnedServer(env);
  const key = backupKey(env.BACKUP_ENCRYPTION_KEY);
  const out = option('out');
  if (!out) fail('Name the folder for backups, outside the project: --out <folder>');
  if (path.resolve(out).startsWith(path.resolve(root) + path.sep)) fail('Keep backups outside the project folder.');
  const createdAt = new Date();
  const folder = path.join(path.resolve(out), folderName(createdAt));
  mkdirSync(folder, { recursive: true, mode: 0o700 });

  const tablesBefore = tableCounts(env, DATABASE);
  const dump = spawn(tool('mysqldump'), [...connection(env), '--single-transaction', '--triggers', '--routines', '--hex-blob', '--set-gtid-purged=OFF', '--no-tablespaces', DATABASE], { stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  dump.stderr.on('data', (chunk) => { errors += chunk; });
  const finished = new Promise((resolve) => dump.on('close', resolve));
  const dumpHash = await sealStream(dump.stdout, path.join(folder, 'database.sql.enc'), key);
  if (await finished !== 0) fail(`The dump failed, so ${folder} is not a backup:\n${errors.trim()}`);

  // Files after the rows: a file named by a row in the dump is already on disk by now.
  const storage = storageFolder(env);
  const files = [];
  for (const relative of listFiles(storage)) {
    const stored = `files/${relative}.enc`;
    const target = path.join(folder, ...stored.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    files.push({ path: relative, stored, sha256: await sealFile(path.join(storage, ...relative.split('/')), target, key) });
  }
  const manifest = {
    format: 1, database: DATABASE, createdAt: createdAt.toISOString(),
    dump: { stored: 'database.sql.enc', sha256: dumpHash }, files,
    tablesBefore, tablesAfter: tableCounts(env, DATABASE), ...objectCounts(env, DATABASE),
  };
  writeFileSync(path.join(folder, MANIFEST), JSON.stringify(manifest, null, 2), { mode: 0o600 });
  console.log(`Backup written: ${folder} (${Object.keys(tablesBefore).length} tables, ${files.length} uploaded files, encrypted).`);
  const keepDays = Number(option('keep-days'));
  if (Number.isInteger(keepDays) && keepDays >= 1) {
    for (const name of pruneBackups(path.resolve(out), keepDays)) console.log(`Removed old backup: ${name}`);
  }
}

/** Opens the whole backup once before anything is changed, so damage or a wrong key stops early. */
async function openBackup(env) {
  const from = option('from');
  if (!from || !existsSync(path.join(from, MANIFEST))) fail('Name a backup folder: --from <folder with manifest.json>');
  const folder = path.resolve(from);
  const key = backupKey(env.BACKUP_ENCRYPTION_KEY);
  const manifest = readManifest(folder);
  await checkPieces(folder, manifest);
  await openSealed(path.join(folder, manifest.dump.stored), key);
  return { folder, key, manifest };
}

async function loadDump(env, { folder, key, manifest }, database) {
  sql(env, `DROP DATABASE IF EXISTS ${database}; CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`);
  const load = spawn(tool('mysql'), [...connection(env), database], { stdio: ['pipe', 'ignore', 'pipe'] });
  let errors = '';
  load.stderr.on('data', (chunk) => { errors += chunk; });
  const finished = new Promise((resolve) => load.on('close', resolve));
  const plain = new PassThrough();
  await Promise.all([openSealed(path.join(folder, manifest.dump.stored), key, plain), pipeline(plain, load.stdin)])
    .catch((error) => fail(`The dump could not be loaded: ${error.message}\n${errors.trim()}`));
  if (await finished !== 0) fail(`MySQL could not load the dump:\n${errors.trim()}`);
}

async function verifyBackup() {
  const env = settings();
  pinnedServer(env);
  const opened = await openBackup(env);
  const started = Date.now();
  let problems;
  try {
    await loadDump(env, opened, CHECK_DATABASE);
    problems = countProblems(opened.manifest, tableCounts(env, CHECK_DATABASE));
    const restored = objectCounts(env, CHECK_DATABASE);
    for (const kind of ['triggers', 'routines']) {
      if (restored[kind] !== opened.manifest[kind]) problems.push(`${kind}: ${restored[kind]} restored, expected ${opened.manifest[kind]}`);
    }
    for (const file of opened.manifest.files) await openSealed(path.join(opened.folder, ...file.stored.split('/')), opened.key);
  } finally {
    sql(env, `DROP DATABASE IF EXISTS ${CHECK_DATABASE};`);
  }
  if (problems.length > 0) fail(`The backup does not restore completely:\n  ${problems.join('\n  ')}`);
  console.log(`Backup verified in ${((Date.now() - started) / 1000).toFixed(1)}s: ${Object.keys(opened.manifest.tablesBefore).length} tables, ${opened.manifest.triggers} triggers, ${opened.manifest.files.length} uploaded files.`);
}

async function restore() {
  const env = settings();
  pinnedServer(env);
  if (option('confirm-database') !== DATABASE) fail(`Restoring deletes everything now in ${DATABASE}. Stop the server, then add: --confirm-database ${DATABASE}`);
  const opened = await openBackup(env);
  await loadDump(env, opened, DATABASE);
  // Dropping the database also drops the rights on its routines.
  applyRuntimeRights(env);
  const storage = storageFolder(env);
  // Files uploaded after the backup stay in the folder: no row names them, so nobody can open them.
  for (const file of opened.manifest.files) {
    const target = path.join(storage, ...file.path.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await openSealed(path.join(opened.folder, ...file.stored.split('/')), opened.key, createWriteStream(target, { mode: 0o600 }));
  }
  console.log(`Restored ${DATABASE} and ${opened.manifest.files.length} uploaded files from ${opened.folder}`);
}

const commands = { init, migrate, 'first-admin': firstAdmin, 'approve-admin': approveAdmin, backup, 'verify-backup': verifyBackup, restore };
if (!commands[command]) fail('Usage: node scripts/server.mjs init|migrate|first-admin|approve-admin|backup|verify-backup|restore (see docs/operations.md)');
try {
  await commands[command]();
} catch (error) {
  fail(error.message);
}
