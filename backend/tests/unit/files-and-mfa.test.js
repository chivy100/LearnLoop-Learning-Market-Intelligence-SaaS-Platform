import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createSecretBox, codeForStep, matchCode, toBase32 } from '../../src/modules/identity/mfa/totp.js';
import { cleanFileName, detectFileType } from '../../src/modules/files/file-inspection.js';
import { createClamAvScanner } from '../../src/modules/files/file-scanner.js';
import { createFileService } from '../../src/modules/files/file.service.js';
import { createLocalFileStorage } from '../../src/modules/files/file-storage.js';
import { createMaintenanceRunner } from '../../src/runtime/maintenance-runner.js';

test('one-time codes match the published RFC 6238 examples', () => {
  const secret = Buffer.from('12345678901234567890');
  for (const [seconds, expected] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']]) {
    assert.equal(codeForStep(secret, Math.floor(seconds / 30)), expected);
  }
  assert.equal(toBase32(secret), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  const date = new Date(59_000);
  assert.equal(matchCode({ secret, code: '287082', date }), 1);
  assert.equal(matchCode({ secret, code: '287082', date, lastUsedStep: 1 }), null);
  assert.equal(matchCode({ secret, code: '287082', date: new Date(200_000) }), null);
});

test('an authenticator secret opens only for the account it was sealed for', () => {
  const box = createSecretBox({ fallbackSecret: 'x'.repeat(43) });
  const sealed = box.seal(Buffer.from('secret'), 7);
  assert.equal(box.open(sealed, 7).toString(), 'secret');
  assert.throws(() => box.open(sealed, 8));
});

test('file type comes from the content and names are made safe', () => {
  assert.equal(detectFileType(Buffer.from('GIF89a'.padEnd(80, 'x'))), null);
  assert.equal(detectFileType(Buffer.from(`%PDF-1.4${' '.repeat(80)}`)), null, 'a PDF without its end is refused');
  assert.equal(cleanFileName('../../etc/passwd\u0000.png', 'webp'), 'passwd.webp');
  assert.equal(cleanFileName('C:\\x\\<b>.PDF', 'pdf'), 'b.pdf');
  assert.equal(cleanFileName('', 'pdf'), 'tep.pdf');
});

test('the storage folder accepts only keys the server makes and never replaces a file', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'learnloop-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const storage = createLocalFileStorage({ directory });
  const key = `ab/${'0'.repeat(36)}`;
  await storage.put(key, Buffer.from('one'));
  await assert.rejects(storage.put(key, Buffer.from('two')));
  assert.equal(await readFile(path.join(directory, key), 'utf8'), 'one');
  await writeFile(path.join(directory, 'outside'), 'x');
  await assert.rejects(storage.open('../outside'));
  await assert.rejects(storage.remove('..\\outside'));
  await storage.remove(key);
  await storage.remove(key);
});

test('ClamAV answers are understood and no answer means not scanned', async (t) => {
  const answers = ['stream: OK\0', 'stream: Eicar-Test-Signature FOUND\0', 'INSTREAM size limit exceeded. ERROR\0'];
  const server = net.createServer((socket) => {
    let bytes = Buffer.alloc(0);
    socket.on('data', (chunk) => { bytes = Buffer.concat([bytes, chunk]); if (bytes.subarray(-4).equals(Buffer.alloc(4))) { assert.ok(bytes.includes('hello')); socket.end(answers.shift()); } });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => server.close());
  const scanner = createClamAvScanner({ host: '127.0.0.1', port: server.address().port, timeoutMs: 2000 });
  assert.equal(await scanner.scan(Buffer.from('hello')), 'clean');
  assert.equal(await scanner.scan(Buffer.from('hello')), 'infected');
  await assert.rejects(scanner.scan(Buffer.from('hello')));
});

test('an unscanned PDF stays with its uploader unless the server says otherwise', async () => {
  const file = { id: 1, publicId: '00000000-0000-4000-8000-000000000000', ownerUserId: 1, purpose: 'evidence', storageKey: 'k', originalName: 'a.pdf', mediaType: 'application/pdf', byteSize: 1, scanStatus: 'not_scanned', attachedAt: new Date() };
  const make = (extra) => createFileService({
    dbGateway: { withConnection: (action) => action({}) }, storage: { open: async () => 'bytes' },
    repository: { find: async () => file }, readPolicies: { evidence: async () => true }, ...extra,
  });
  const open = (service, userId) => service.open({ authContext: { userId }, fileId: file.publicId });
  assert.equal((await open(make({}), 1)).stream, 'bytes');
  await assert.rejects(open(make({}), 2), { statusCode: 404 });
  assert.equal((await open(make({ acceptUnscanned: true }), 2)).stream, 'bytes');
  await assert.rejects(open(make({ acceptUnscanned: true, readPolicies: {} }), 2), { statusCode: 404 }, 'no rule means no access');
});

test('one failing maintenance task does not stop the others', async () => {
  const runner = createMaintenanceRunner({ tasks: { bad: async () => { throw new Error('x'); }, good: async () => 3 } });
  assert.deepEqual(await runner.runOnce(), { good: 3 });
  await runner.stop();
});
