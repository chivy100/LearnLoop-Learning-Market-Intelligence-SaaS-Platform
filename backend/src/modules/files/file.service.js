import { createHash, randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.js';
import { prepareUpload } from './file-inspection.js';
import { createFileRepository } from './file.repository.js';
import { assertStorageFree } from '../organization/limits.js';

export const USER_STORAGE_BYTES = 200 * 1024 * 1024;
export const UNUSED_FILE_DAYS = 30;
const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

const fail = (statusCode, code, message, field = null) => new AppError({ statusCode, code, message, ...(field ? { details: [{ field, issue: code, message }] } : {}) });
const notFound = () => fail(404, 'RESOURCE_NOT_FOUND', 'File not found');

export const describeFile = (file) => ({
  fileId: file.publicId,
  name: file.originalName,
  mediaType: file.mediaType,
  byteSize: Number(file.byteSize),
  width: file.width === null || file.width === undefined ? null : Number(file.width),
  height: file.height === null || file.height === undefined ? null : Number(file.height),
  scanStatus: file.scanStatus,
});

/**
 * Receives, keeps and hands out files. Whether someone other than the uploader may open a file is decided
 * by the module that uses it: `readPolicies[purpose](tx, { viewerUserId, file })`. No policy means no access.
 */
export function createFileService({ dbGateway, storage, scanner = null, acceptUnscanned = false, repository = createFileRepository(), readPolicies = {}, logger = null, now = () => new Date() }) {
  const policies = { ...readPolicies };

  function requireUser(authContext) {
    if (!authContext?.userId) throw fail(401, 'UNAUTHORIZED', 'Authentication required');
    return authContext.userId;
  }

  async function scanStatusOf(prepared) {
    // A redrawn image holds nothing of the original file.
    if (!prepared.needsScan) return 'clean';
    if (!scanner) return 'not_scanned';
    try {
      return await scanner.scan(prepared.bytes);
    } catch {
      logger?.error?.('A file could not be scanned', { incidentCode: 'FILE_SCAN_FAILED' });
      return 'not_scanned';
    }
  }

  const visibleToOthers = (file) => file.scanStatus === 'clean' || (acceptUnscanned && file.scanStatus === 'not_scanned');

  return Object.freeze({
    /** Modules composed later say who may open the files they use. */
    allow(purpose, policy) { policies[purpose] = policy; },
    visibleToOthers,

    async upload({ authContext, purpose, bytes, originalName, organizationId = null }) {
      const ownerUserId = requireUser(authContext);
      const prepared = await prepareUpload({ purpose, bytes, originalName });
      const scanStatus = await scanStatusOf(prepared);
      if (scanStatus === 'infected') throw fail(422, 'FILE_INFECTED', 'The file was refused by the virus scanner', 'file');
      const publicId = randomUUID();
      const storageKey = `${publicId.slice(0, 2)}/${randomUUID()}`;
      const file = { ...prepared, publicId, ownerUserId, organizationId, purpose, storageKey, byteSize: prepared.bytes.length, sha256: createHash('sha256').update(prepared.bytes).digest(), scanStatus };
      await storage.put(storageKey, prepared.bytes);
      try {
        await dbGateway.withTransaction(async (tx) => {
          // Locked so that uploads sent at the same moment cannot pass the limit together.
          const user = await repository.lockUploader(tx, ownerUserId);
          if (user?.status !== 'active') throw fail(403, 'FORBIDDEN', 'Account is not active');
          if (await repository.usedBytes(tx, ownerUserId) + file.byteSize > USER_STORAGE_BYTES) throw fail(409, 'STORAGE_LIMIT_REACHED', 'Your file storage is full', 'file');
          if (organizationId !== null) await assertStorageFree(tx, organizationId, file.byteSize);
          await repository.insert(tx, file);
        });
      } catch (error) {
        await storage.remove(storageKey).catch(() => {});
        throw error;
      }
      return describeFile(file);
    },

    async open({ authContext, fileId }) {
      const viewerUserId = requireUser(authContext);
      if (!PUBLIC_ID.test(String(fileId))) throw notFound();
      const file = await dbGateway.withConnection(async (tx) => {
        const found = await repository.find(tx, fileId);
        if (!found) return null;
        if (String(found.ownerUserId) === String(viewerUserId)) return found;
        const policy = policies[found.purpose];
        return found.attachedAt && visibleToOthers(found) && policy && await policy(tx, { viewerUserId, file: found }) ? found : null;
      });
      if (!file) throw notFound();
      try {
        return { file: describeFile(file), stream: await storage.open(file.storageKey) };
      } catch {
        logger?.error?.('A stored file is missing from the storage folder', { incidentCode: 'FILE_BYTES_MISSING' });
        throw notFound();
      }
    },

    /** Removes an upload that nothing uses yet. */
    async discard({ authContext, fileId }) {
      const ownerUserId = requireUser(authContext);
      if (!PUBLIC_ID.test(String(fileId))) throw notFound();
      await dbGateway.withTransaction(async (tx) => {
        const file = await repository.find(tx, fileId, { lock: true });
        if (!file || String(file.ownerUserId) !== String(ownerUserId)) throw notFound();
        if (file.attachedAt) throw fail(409, 'STATE_CONFLICT', 'This file is in use');
        await repository.markDeleted(tx, file.id);
      });
    },

    /** Ties an upload to the thing that uses it, inside that thing's transaction. One file has one use. */
    async attach(tx, { fileId, ownerUserId, purpose, field = 'fileId' }) {
      const file = PUBLIC_ID.test(String(fileId)) ? await repository.find(tx, fileId, { lock: true }) : null;
      if (!file || String(file.ownerUserId) !== String(ownerUserId) || file.purpose !== purpose) throw fail(422, 'FILE_NOT_USABLE', 'Upload the file again before saving', field);
      if (file.attachedAt) throw fail(409, 'FILE_ALREADY_USED', 'This file is already in use');
      await repository.markAttached(tx, file.id);
      return file;
    },
    release: (tx, id) => repository.markReleased(tx, id),
    markDeleted: (tx, id) => repository.markDeleted(tx, id),

    /** Deletes the bytes of files that were removed, or that nothing has used for a month. */
    async purge({ limit = 200 } = {}) {
      const before = new Date(now().getTime() - UNUSED_FILE_DAYS * 86_400_000).toISOString().slice(0, 23).replace('T', ' ');
      const files = await dbGateway.withTransaction(async (tx) => {
        await repository.expireUnused(tx, before);
        return repository.listToPurge(tx, limit);
      });
      for (const file of files) {
        await storage.remove(file.storageKey);
        await dbGateway.withTransaction((tx) => repository.markPurged(tx, file.id));
      }
      return files.length;
    },
    checkStorage: () => storage.check(),
  });
}
