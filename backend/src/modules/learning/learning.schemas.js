import { z } from 'zod';

export const LEARNING_LIMITS = Object.freeze({ items: 40, body: 10_000 });
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;
const text = (max) => z.string().max(max).refine((value) => !CONTROL.test(value), 'Control characters are not allowed');
const revision = z.number().int().min(1);

// Shapes and lengths only: an author may save half-finished work. What is missing is checked on publishing.
const item = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/u),
  type: z.enum(['text', 'link', 'file']),
  title: text(160),
  body: text(LEARNING_LIMITS.body).nullish(),
  url: text(500).nullish(),
  fileId: z.uuid().nullish(),
});

export const learningRequests = Object.freeze({
  create: z.strictObject({ title: text(160).refine((value) => value.trim() !== '', 'A title is required') }),
  save: z.strictObject({
    title: text(160),
    summary: text(1000).nullish(),
    skillCode: z.string().regex(/^[\x21-\x7e]{1,80}$/u).nullable(),
    items: z.array(item).max(LEARNING_LIMITS.items).refine((items) => new Set(items.map((one) => one.id)).size === items.length, 'Part ids must differ'),
    revision,
  }),
  status: z.strictObject({ status: z.enum(['draft', 'published', 'archived']), revision }),
  done: z.strictObject({ done: z.boolean() }),
});
