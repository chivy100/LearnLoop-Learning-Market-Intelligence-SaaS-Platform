import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import test from 'node:test';
import { backupKey, checkPieces, countProblems, folderName, listFiles, openSealed, pruneBackups, sealFile } from '../../../scripts/lib/backup.mjs';

function scratch(t) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'llbackup-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

async function open(file, key) {
  const parts = [];
  await openSealed(file, key, new Writable({ write(chunk, _encoding, done) { parts.push(chunk); done(); } }));
  return Buffer.concat(parts);
}

test('[PURE UNIT] a sealed file opens with its key only, and damage is noticed', async (t) => {
  const folder = scratch(t);
  const key = backupKey(randomBytes(32).toString('base64url'));
  const plain = path.join(folder, 'plain');
  const sealed = path.join(folder, 'sealed');
  for (const content of [Buffer.from('INSERT INTO users VALUES (1);'), randomBytes(200_000), Buffer.alloc(0)]) {
    writeFileSync(plain, content);
    const hash = await sealFile(plain, sealed, key);
    assert.deepEqual(await open(sealed, key), content);
    assert.equal(content.length > 0 && readFileSync(sealed).includes(content), false);
    await checkPieces(folder, { dump: { stored: 'sealed', sha256: hash }, files: [] });
  }
  await assert.rejects(() => open(sealed, backupKey(randomBytes(32).toString('base64url'))), /wrong key or damaged/);
  const damaged = readFileSync(sealed);
  damaged[damaged.length - 1] ^= 1;
  writeFileSync(sealed, damaged);
  await assert.rejects(() => open(sealed, key), /wrong key or damaged/);
  await assert.rejects(() => checkPieces(folder, { dump: { stored: 'sealed', sha256: '0'.repeat(64) }, files: [] }), /incomplete or was changed/);
  assert.throws(() => backupKey('too-short'), /32 random bytes/);
});

test('[PURE UNIT] restored row counts must match what was there around the dump', () => {
  const manifest = { tablesBefore: { users: 3, audit_logs: 10 }, tablesAfter: { users: 3, audit_logs: 12 } };
  assert.deepEqual(countProblems(manifest, { users: 3, audit_logs: 11 }), []);
  assert.deepEqual(countProblems(manifest, { users: 2 }), ['users: 2 rows restored, expected 3', 'audit_logs: missing after restore']);
});

test('[PURE UNIT] only old backups of this tool are removed', (t) => {
  const out = scratch(t);
  const make = (name, manifest = true) => {
    mkdirSync(path.join(out, name, 'files'), { recursive: true });
    if (manifest) writeFileSync(path.join(out, name, 'manifest.json'), '{}');
  };
  const now = new Date('2026-12-31T00:00:00Z');
  const old = folderName(new Date('2026-12-01T02:03:04Z'));
  const recent = folderName(new Date('2026-12-30T02:03:04Z'));
  const unfinished = folderName(new Date('2026-11-01T00:00:00Z'));
  make(old); make(recent); make(unfinished, false); make('family-photos');
  writeFileSync(path.join(out, recent, 'files', 'a.enc'), 'x');
  assert.deepEqual(listFiles(path.join(out, recent, 'files')), ['a.enc']);
  assert.deepEqual(pruneBackups(out, 14, now), [old]);
  for (const name of [recent, unfinished, 'family-photos']) assert.equal(existsSync(path.join(out, name)), true);
});
