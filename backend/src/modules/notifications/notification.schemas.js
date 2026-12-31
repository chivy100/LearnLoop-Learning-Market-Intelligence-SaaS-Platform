import { z } from 'zod';
import { OPTIONAL_CATEGORIES } from './notification.catalog.js';

const id = z.string().regex(/^[1-9]\d{0,18}$/u);

export const notificationListQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  before: id.optional(),
  unread: z.enum(['true', 'false']).optional(),
});

export const notificationPreferencesRequest = z.strictObject({
  muted: z.array(z.enum(Object.keys(OPTIONAL_CATEGORIES))).max(20),
});

export const notificationReadRequest = z.union([
  z.strictObject({ ids: z.array(id).min(1).max(100) }),
  z.strictObject({ upToId: id }),
]);
