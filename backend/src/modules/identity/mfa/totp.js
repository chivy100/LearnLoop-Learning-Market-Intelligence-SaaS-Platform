import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** One-time codes as authenticator apps make them: RFC 6238, SHA-1, 30 seconds, 6 digits. */
const STEP_SECONDS = 30;
const DIGITS = 6;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

export const newMfaSecret = () => randomBytes(20);
export const stepAt = (date) => Math.floor(date.getTime() / 1000 / STEP_SECONDS);

export function toBase32(bytes) {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/gu).map((part) => BASE32[Number.parseInt(part.padEnd(5, '0'), 2)]).join('');
}

export function codeForStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * Returns the time step a code belongs to, or null. One step either side is allowed for clocks that are
 * slightly off. A step at or before lastUsedStep is refused, so an observed code cannot be used again.
 */
export function matchCode({ secret, code, date, lastUsedStep = null }) {
  if (!/^\d{6}$/u.test(code)) return null;
  const current = stepAt(date);
  let matched = null;
  for (const step of [current - 1, current, current + 1]) {
    const same = timingSafeEqual(Buffer.from(codeForStep(secret, step)), Buffer.from(code));
    if (same && (lastUsedStep === null || step > Number(lastUsedStep))) matched = step;
  }
  return matched;
}

export const enrollmentUri = ({ secret, account, issuer = 'LearnLoop' }) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${toBase32(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;

export const newRecoveryCode = () => {
  const text = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join('');
  return `${text.slice(0, 5)}-${text.slice(5)}`;
};
export const normalizeRecoveryCode = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/gu, '');

/** Encrypts secrets at rest. The user id is bound in, so a row copied to another account cannot be read. */
export function createSecretBox({ key, fallbackSecret }) {
  const material = key ? Buffer.from(key, 'base64url') : Buffer.from(hkdfSync('sha256', fallbackSecret, 'learnloop', 'mfa-secret-v1', 32));
  if (material.length !== 32) throw new Error('The MFA encryption key must be 32 bytes');
  return Object.freeze({
    seal(plain, userId) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', material, iv);
      cipher.setAAD(Buffer.from(`user:${userId}`));
      return Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    },
    open(sealed, userId) {
      const decipher = createDecipheriv('aes-256-gcm', material, sealed.subarray(0, 12));
      decipher.setAAD(Buffer.from(`user:${userId}`));
      decipher.setAuthTag(sealed.subarray(-16));
      return Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]);
    },
  });
}
