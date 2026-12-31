// Registers new migration files in the manifest and profile, with their checksums.
//
//   node scripts/register-migration.mjs --reason "What this migration adds" --decision "Who approved it and when"
//
// Run it after writing or changing a migration that has not been released yet. Never use it to change a
// file that a database has already applied: the runner refuses such a database.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(root, 'db', 'migrations');
const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? undefined : process.argv[at + 1]; };
const reason = option('reason');
const decisionRef = option('decision');
if (!reason || !decisionRef) { console.error('Usage: node scripts/register-migration.mjs --reason "..." --decision "..."'); process.exit(1); }

const { computeMigrationChecksum, computeMigrationProfileSha256, loadMigrationPlan } = await import(pathToFileURL(path.join(root, 'backend/src/db/migrator.js')).href);
const manifestFile = path.join(dir, 'manifest.g6-domain.json');
const profilesFile = path.join(dir, 'profiles.json');
const write = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
const registry = JSON.parse(readFileSync(profilesFile, 'utf8'));
const profile = registry.profiles.find((item) => item.id === 'g6-domain');
const numbered = (id) => /^\d{3}_/u.test(id);
let changed = 0;
for (const file of readdirSync(dir).filter((name) => /^\d{3}_.+\.sql$/u.test(name)).sort()) {
  const id = file.slice(0, -4);
  const sha256 = computeMigrationChecksum(readFileSync(path.join(dir, file), 'utf8'));
  const known = manifest.entries.find((entry) => entry.id === id);
  if (known?.sha256 === sha256) continue;
  if (known && Number(id.slice(0, 3)) <= 30) { console.error(`${id} is released and must not change.`); process.exit(1); }
  if (known) known.sha256 = sha256;
  else {
    const last = manifest.entries.findLastIndex((entry) => entry.kind === 'migration' && entry.status === 'ACTIVE' && numbered(entry.id));
    manifest.entries.splice(last + 1, 0, { id, kind: 'migration', file, status: 'ACTIVE', sha256, dependsOn: [manifest.entries[last].id], reason });
    profile.migrationIds.push(id);
  }
  profile.migrationChecksums[id] = sha256;
  changed += 1;
  console.log(`${known ? 'updated' : 'added'} ${id}`);
}
if (changed === 0) { console.log('Nothing to register.'); process.exit(0); }
write(manifestFile, manifest);
profile.sourceManifestSha256 = (await loadMigrationPlan(dir, { manifestFile: 'manifest.g6-domain.json' })).manifestSha256;
profile.version += 1;
profile.scopeRationale = `Everything added after the base tables: migrations 010 through ${profile.migrationIds.at(-1).slice(0, 3)}.`;
profile.profileSha256 = computeMigrationProfileSha256(profile);
profile.approval = { authority: 'PO', decisionRef, approvedAt: new Date().toISOString(), profileSha256: profile.profileSha256 };
write(profilesFile, registry);
console.log(`g6-domain is now version ${profile.version}.`);
