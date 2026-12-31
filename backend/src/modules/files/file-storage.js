import { createReadStream } from 'node:fs';
import { mkdir, open, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const KEY = /^[a-z0-9]{2}\/[a-z0-9-]{36}$/u;

/**
 * Where file bytes are kept. Another store (an object store, for example) only has to offer the same
 * four functions: put, open, remove and check. Keys are made by the server, never by a visitor.
 */
export function createLocalFileStorage({ directory }) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw new Error('File storage needs an absolute folder');
  const locate = (key) => {
    if (!KEY.test(key)) throw new Error('Invalid storage key');
    return path.join(directory, ...key.split('/'));
  };
  return Object.freeze({
    async put(key, bytes) {
      const target = locate(key);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      // wx: an existing file is never replaced.
      const handle = await open(target, 'wx', 0o600);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
    },
    async open(key) {
      const target = locate(key);
      await stat(target);
      return createReadStream(target);
    },
    async remove(key) { await rm(locate(key), { force: true }); },
    async check() { await mkdir(directory, { recursive: true, mode: 0o700 }); },
  });
}
