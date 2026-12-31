import sharp from 'sharp';
import { AppError } from '../../shared/errors/app-error.js';

export const FILE_LIMITS = Object.freeze({ imageBytes: 5 * 1024 * 1024, pdfBytes: 10 * 1024 * 1024, pixels: 40_000_000 });

const IMAGE = Object.freeze({ image: true, pdf: false });
/** What each use accepts, and the largest size an image is kept at. */
export const FILE_PURPOSES = Object.freeze({
  avatar: { ...IMAGE, box: { width: 512, height: 512, fit: 'cover' } },
  cover: { ...IMAGE, box: { width: 1600, height: 500, fit: 'cover' } },
  org_logo: { ...IMAGE, box: { width: 512, height: 512, fit: 'inside' } },
  post_image: { ...IMAGE, box: { width: 1920, height: 1920, fit: 'inside' } },
  post_document: { image: false, pdf: true },
  evidence: { image: true, pdf: true, box: { width: 2400, height: 2400, fit: 'inside' } },
  learning_file: { image: true, pdf: true, box: { width: 2400, height: 2400, fit: 'inside' } },
  answer_file: { image: true, pdf: true, box: { width: 2400, height: 2400, fit: 'inside' } },
});

sharp.cache(false);

const refuse = (code, message, statusCode = 422) => new AppError({ statusCode, code, message, details: [{ field: 'file', issue: code, message }] });

/** The type is read from the content. The name and the type the browser sends are not trusted. */
export function detectFileType(bytes) {
  if (bytes.length > 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length > 12 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.length > 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (bytes.length > 64 && bytes.toString('latin1', 0, 5) === '%PDF-' && bytes.subarray(-2048).includes('%%EOF')) return 'pdf';
  return null;
}

/** Keeps a readable name for downloads, without folders, control characters or characters file systems refuse. */
export function cleanFileName(raw, extension) {
  const base = String(raw ?? '').normalize('NFC').split(/[\\/]/u).at(-1)
    .replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '').replace(/\.[^.]{1,8}$/u, '').trim().replace(/^\.+/u, '');
  return `${[...(base || 'tep')].slice(0, 140).join('')}.${extension}`;
}

/** Returns the bytes to keep. Images are drawn again, which drops location data and anything hidden in the file. */
export async function prepareUpload({ purpose, bytes, originalName }) {
  const rules = Object.hasOwn(FILE_PURPOSES, purpose) ? FILE_PURPOSES[purpose] : null;
  if (!rules) throw refuse('FILE_PURPOSE_INVALID', 'Unknown file purpose');
  if (!bytes?.length) throw refuse('FILE_EMPTY', 'The file is empty');
  const type = detectFileType(bytes);
  if (type === 'pdf' ? !rules.pdf : !(type && rules.image)) {
    throw refuse('FILE_TYPE_NOT_ALLOWED', rules.pdf && rules.image ? 'Only JPEG, PNG, WebP and PDF files are accepted' : rules.pdf ? 'Only PDF files are accepted' : 'Only JPEG, PNG and WebP images are accepted');
  }
  const limit = type === 'pdf' ? FILE_LIMITS.pdfBytes : FILE_LIMITS.imageBytes;
  if (bytes.length > limit) throw refuse('FILE_TOO_LARGE', `The file is larger than ${limit / 1024 / 1024} MB`, 413);
  if (type === 'pdf') {
    return { bytes, mediaType: 'application/pdf', originalName: cleanFileName(originalName, 'pdf'), width: null, height: null, needsScan: true };
  }
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: FILE_LIMITS.pixels, failOn: 'error' })
      .rotate().resize({ ...rules.box, withoutEnlargement: rules.box.fit === 'inside' }).webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: data, mediaType: 'image/webp', originalName: cleanFileName(originalName, 'webp'), width: info.width, height: info.height, needsScan: false };
  } catch {
    throw refuse('FILE_UNREADABLE', 'The image could not be read');
  }
}
