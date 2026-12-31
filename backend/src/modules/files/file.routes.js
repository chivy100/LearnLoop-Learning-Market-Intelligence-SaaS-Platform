import Busboy from '@fastify/busboy';
import express from 'express';
import { pipeline } from 'node:stream/promises';
import { sendSuccess } from '../../http/error-handler.js';
import { AppError } from '../../shared/errors/app-error.js';
import { FILE_LIMITS, FILE_PURPOSES } from './file-inspection.js';

const fail = (statusCode, code, message) => new AppError({ statusCode, code, message, details: [{ field: 'file', issue: code, message }] });

/** Reads one file from a multipart request into memory; the size is checked while it arrives. */
export function readSingleFile(req, { maxBytes = FILE_LIMITS.pdfBytes } = {}) {
  return new Promise((resolve, reject) => {
    let parser;
    try {
      parser = new Busboy({ headers: req.headers, limits: { files: 1, fields: 0, parts: 1, fileSize: maxBytes, headerPairs: 20 } });
    } catch {
      reject(fail(400, 'INVALID_CONTENT_TYPE', 'Expected Content-Type: multipart/form-data'));
      return;
    }
    let found = null;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) {
        req.unpipe(parser);
        req.resume();
        reject(error);
      } else resolve(value);
    };
    parser.on('file', (_field, stream, name) => {
      const chunks = [];
      stream.on('limit', () => finish(fail(413, 'FILE_TOO_LARGE', `The file is larger than ${maxBytes / 1024 / 1024} MB`)));
      stream.on('data', (chunk) => { if (!settled) chunks.push(chunk); });
      stream.on('end', () => { found = { bytes: Buffer.concat(chunks), originalName: name }; });
    });
    parser.on('error', () => finish(fail(400, 'INVALID_MULTIPART_SYNTAX', 'Multipart request is malformed')));
    parser.on('finish', () => (found ? finish(null, found) : finish(fail(422, 'FILE_REQUIRED', 'Choose a file'))));
    req.on('aborted', () => finish(fail(400, 'INVALID_MULTIPART_SYNTAX', 'The upload was interrupted')));
    req.pipe(parser);
  });
}

/** Sends stored bytes. A PDF is only ever downloaded; an image cannot run anything. */
export async function sendFile(res, { file, stream }) {
  const fallback = file.name.normalize('NFKD').replace(/[^\x20-\x7e]/gu, '').replace(/["\\]/gu, '') || 'file';
  res.set({
    'Content-Type': file.mediaType,
    'Content-Length': String(file.byteSize),
    'Content-Disposition': `${file.mediaType.startsWith('image/') ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/gu, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
  });
  try {
    await pipeline(stream, res);
  } catch {
    // The reader left, or the disk failed after the headers were sent: nothing more can be said.
    res.destroy();
  }
}

export function createFileRouter({ fileService, authenticateMiddleware, rateLimiters, now = () => new Date() }) {
  if (!fileService || typeof authenticateMiddleware !== 'function' || !rateLimiters?.fileUploadUser || !rateLimiters?.fileReadUser) throw new Error('createFileRouter requires its service, authentication and limiters');
  const router = express.Router();
  router.post('/:purpose', authenticateMiddleware, rateLimiters.fileUploadUser, async (req, res) => {
    const { purpose } = req.params;
    // answer_file, learning_file and org_logo belong to an organization and have routes of their own.
    if (!Object.hasOwn(FILE_PURPOSES, purpose) || ['answer_file', 'learning_file', 'org_logo'].includes(purpose)) throw fail(422, 'FILE_PURPOSE_INVALID', 'Unknown file purpose');
    const upload = await readSingleFile(req);
    const data = await fileService.upload({ authContext: req.auth, purpose, ...upload });
    return sendSuccess(res, { statusCode: 201, data, requestId: req.requestId, now });
  });
  router.get('/:fileId', authenticateMiddleware, rateLimiters.fileReadUser, async (req, res) => sendFile(res, await fileService.open({ authContext: req.auth, fileId: req.params.fileId })));
  router.delete('/:fileId', authenticateMiddleware, rateLimiters.fileUploadUser, async (req, res) => {
    await fileService.discard({ authContext: req.auth, fileId: req.params.fileId });
    return res.status(204).end();
  });
  return router;
}
