import { z } from 'zod';
import { LIMITS, QUESTION_TYPES } from './assessment.rules.js';

// Shapes and lengths only. Whether a draft is complete is checked when it is published, because an
// author must be able to save half-finished work.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u;
const text = (max) => z.string().max(max).refine((value) => !CONTROL.test(value), 'Control characters are not allowed');
const ref = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/u);
const uuid = z.uuid();
const points = z.number().min(0).max(LIMITS.points).multipleOf(0.25);
const revision = z.number().int().min(1);
const skillCode = z.string().regex(/^[\x21-\x7e]{1,80}$/u).nullable();

const level = z.strictObject({ id: ref, label: text(80), description: text(500).nullish(), points });
const criterion = z.strictObject({ id: ref, name: text(160), description: text(500).nullish(), levels: z.array(level).max(LIMITS.levels) });
export const rubricContent = z.strictObject({ title: text(160), criteria: z.array(criterion).max(LIMITS.criteria) });

const questionFields = {
  type: z.enum(QUESTION_TYPES),
  prompt: text(2000),
  options: z.array(z.strictObject({ id: ref, text: text(500) })).max(LIMITS.options).nullish(),
  correct: z.array(ref).max(LIMITS.options).nullish(),
  accepted: z.array(text(LIMITS.shortAnswer)).max(LIMITS.accepted).nullish(),
  explanation: text(1000).nullish(),
};
const item = z.strictObject({ ...questionFields, id: ref, points, rubric: rubricContent.nullish() });
const content = z.strictObject({
  instructions: text(4000).nullish(),
  passPct: z.number().int().min(1).max(100),
  timeLimitMinutes: z.number().int().min(LIMITS.minMinutes).max(LIMITS.maxMinutes).nullable(),
  showAnswers: z.boolean(),
  items: z.array(item).max(LIMITS.items),
});
const moment = z.iso.datetime({ offset: true });

export const assessmentRequests = Object.freeze({
  question: z.strictObject({ ...questionFields, skillCode: skillCode.optional() }),
  questionChange: z.strictObject({ ...questionFields, skillCode: skillCode.optional(), revision }),
  status: z.strictObject({ status: z.enum(['active', 'archived']), revision }),
  rubric: rubricContent,
  rubricChange: rubricContent.extend({ revision }),
  assessment: z.strictObject({ title: text(160).min(1), skillCode: skillCode.optional(), isPractice: z.boolean().optional() }),
  draft: z.strictObject({ title: text(160), skillCode, isPractice: z.boolean().optional(), content, revision }),
  revision: z.strictObject({ revision }),
  empty: z.strictObject({}),
  assignment: z.strictObject({
    assessmentId: uuid,
    targetType: z.enum(['cohort', 'individual', 'organization']),
    cohortId: z.string().regex(/^[1-9]\d{0,18}$/u).nullish(),
    learnerIds: z.array(uuid).max(500).nullish(),
    reviewerId: uuid.nullish(),
    opensAt: moment.nullish(),
    dueAt: moment.nullish(),
    allowLate: z.boolean().optional(),
    maxAttempts: z.number().int().min(1).max(LIMITS.attempts).optional(),
    note: text(1000).nullish(),
  }),
  assignmentChange: z.strictObject({ dueAt: moment.nullish(), allowLate: z.boolean().optional(), maxAttempts: z.number().int().min(1).max(LIMITS.attempts).optional(), reviewerId: uuid.nullish(), note: text(1000).nullish() }),
  answer: z.strictObject({ answer: z.unknown() }),
  review: z.strictObject({
    revision,
    decision: z.enum(['save', 'return', 'redo']),
    feedback: text(4000).nullish(),
    items: z.array(z.strictObject({ itemId: ref, points: points.nullish(), rubricScores: z.record(ref, ref).nullish(), comment: text(2000).nullish() })).max(LIMITS.items),
  }),
});
