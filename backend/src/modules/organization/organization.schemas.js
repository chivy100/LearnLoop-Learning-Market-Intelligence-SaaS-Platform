import { z } from 'zod';
import { AppError, mapZodError } from '../../shared/errors/app-error.js';

const line = (max) => z.string().trim().max(max).refine((value) => !/[\u0000-\u001F\u007F]/u.test(value), 'Text must not contain control characters');
const reason = line(500).min(1);
const email = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const token = z.string().min(20).max(200).regex(/^[A-Za-z0-9_-]+$/u);
const emptyToNull = (schema) => z.union([z.literal('').transform(() => null), z.null(), schema]);

export const invitationCreateSchema = z.strictObject({ email, roles: z.array(z.string().trim().min(1).max(40)).min(1).max(4), reason });
export const invitationTokenSchema = z.strictObject({ token });
export const invitationListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export const settingsSchema = z.strictObject({
  description: emptyToNull(z.string().trim().max(1000)),
  contactEmail: emptyToNull(email),
  websiteUrl: emptyToNull(z.string().trim().url().max(500).refine((value) => /^https?:\/\//iu.test(value), 'Only http and https addresses are accepted')),
});
const password = z.string().min(1).max(128);
export const exportSchema = z.strictObject({ stepUpPassword: password });
export const closeSchema = z.strictObject({ confirmName: z.string().trim().min(1).max(200), reason, stepUpPassword: password });
export const limitsSchema = z.strictObject({
  seatLimit: z.number().int().min(1).max(1_000_000).nullable(),
  storageLimitMb: z.number().int().min(1).max(10_000_000).nullable(),
  reason,
  stepUpPassword: z.string().min(1).max(128),
});

export function parseOrganization(schema, value) {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) throw mapZodError(parsed.error);
  return parsed.data;
}

export const notFound = () => new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', message: 'Organization resource not found' });
