// Encrypted backups: the database dump and every uploaded file, each sealed with AES-256-GCM, plus
// a manifest that says what a restore must give back. Nothing is written to disk unencrypted.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('LLBK1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + IV_BYTES;

export const MANIFEST = 'manifest.json';
const FOLDER_NAME = /^learnloop-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;

export function backupKey(value) {
  const key = Buffer.from(String(value ?? ''), 'base64url');
  if (key.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY must be 32 random bytes written as 43 base64url characters.');
  return key;
}

export const folderName = (date) => `learnloop-${date.toISOString().replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '')}`;

/** Encrypts a stream into a file and returns the SHA-256 of what was stored. */
export async function sealStream(source, file, key) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const hash = createHash('sha256');
  const header = Buffer.concat([MAGIC, iv]);
  let started = false;
  const wrap = new Transform({
    transform(chunk, _encoding, done) {
      if (!started) { started = true; hash.update(header); this.push(header); }
      hash.update(chunk);
      done(null, chunk);
    },
    flush(done) {
      if (!started) { hash.update(header); this.push(header); }
      const tag = cipher.getAuthTag();
      hash.update(tag);
      done(null, tag);
    },
  });
  await pipeline(source, cipher, wrap, createWriteStream(file, { mode: 0o600 }));
  return hash.digest('hex');
}

export const sealFile = (from, to, key) => sealStream(createReadStream(from), to, key);

/**
 * Decrypts a sealed file into `target`. The authentication tag is checked only at the end, so a
 * caller that must not act on damaged data verifies first with `openSealed(file, key)`.
 */
export async function openSealed(file, key, target = new Writable({ write: (_chunk, _encoding, done) => done() })) {
  const size = statSync(file).size;
  if (size < HEADER_BYTES + TAG_BYTES) throw new Error(`${path.basename(file)} is not a LearnLoop backup file.`);
  const handle = await open(file, 'r');
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    await handle.read(header, 0, HEADER_BYTES, 0);
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${path.basename(file)} is not a LearnLoop backup file.`);
  const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length));
  decipher.setAuthTag(tag);
  const body = size - HEADER_BYTES - TAG_BYTES;
  const source = body > 0
    ? createReadStream(file, { start: HEADER_BYTES, end: HEADER_BYTES + body - 1 })
    : createReadStream(file, { start: 0, end: 0 }).pipe(new Transform({ transform: (_chunk, _encoding, done) => done() }));
  try {
    await pipeline(source, decipher, target);
  } catch (error) {
    throw new Error(`${path.basename(file)} could not be opened: wrong key or damaged file.`, { cause: error });
  }
}

export function sha256OfFile(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });
}

/** Relative paths, with forward slashes, of every file below a folder. */
export function listFiles(folder, prefix = '') {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return listFiles(path.join(folder, entry.name), relative);
    return entry.isFile() ? [relative] : [];
  });
}

export function readManifest(folder) {
  const manifest = JSON.parse(readFileSync(path.join(folder, MANIFEST), 'utf8'));
  if (manifest.format !== 1) throw new Error('This backup was written by another version of the tool.');
  return manifest;
}

/** Every stored piece is present and unchanged since it was written. */
export async function checkPieces(folder, manifest) {
  for (const piece of [manifest.dump, ...manifest.files]) {
    const file = path.join(folder, ...piece.stored.split('/'));
    if (!existsSync(file) || await sha256OfFile(file) !== piece.sha256) {
      throw new Error(`The backup is incomplete or was changed: ${piece.stored}`);
    }
  }
}

/** Compares a restored copy with the counts taken just before and just after the dump. */
export function countProblems(manifest, restored) {
  const problems = [];
  for (const [table, before] of Object.entries(manifest.tablesBefore)) {
    const after = manifest.tablesAfter[table] ?? before;
    const got = restored[table];
    if (got === undefined) problems.push(`${table}: missing after restore`);
    else if (got < Math.min(before, after) || got > Math.max(before, after)) {
      problems.push(`${table}: ${got} rows restored, expected ${before === after ? before : `between ${Math.min(before, after)} and ${Math.max(before, after)}`}`);
    }
  }
  return problems;
}

/** Removes backup folders of this tool that are older than the given number of days. */
export function pruneBackups(out, keepDays, now = new Date()) {
  const limit = now.getTime() - keepDays * 86_400_000;
  const removed = [];
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    const match = FOLDER_NAME.exec(entry.name);
    if (!entry.isDirectory() || !match || !existsSync(path.join(out, entry.name, MANIFEST))) continue;
    const [, year, month, day, hour, minute, second] = match.map(Number);
    if (Date.UTC(year, month - 1, day, hour, minute, second) < limit) {
      rmSync(path.join(out, entry.name), { recursive: true, force: true });
      removed.push(entry.name);
    }
  }
  return removed;
}
