import assert from 'node:assert/strict';
import test from 'node:test';
import { autoPoints, cleanItem, learnerItems, normalizeAnswer, pointsFromRubric, publishProblems, summarize, totalPoints } from '../../src/modules/assessment/assessment.rules.js';
import { assessmentRequests } from '../../src/modules/assessment/assessment.schemas.js';

const options = ['a', 'b', 'c'].map((id) => ({ id, text: `Option ${id}` }));
const single = { id: 'q1', type: 'single', prompt: 'One', points: 2, options, correct: ['b'], explanation: 'Because' };
const multiple = { id: 'q2', type: 'multiple', prompt: 'Many', points: 3, options, correct: ['a', 'c'] };
const short = { id: 'q3', type: 'short_answer', prompt: 'Short', points: 1, accepted: ['Hà Nội', 'Thủ đô'] };
const rubric = { title: 'Essay', criteria: [
  { id: 'c1', name: 'Idea', levels: [{ id: 'l0', label: 'Weak', points: 0 }, { id: 'l1', label: 'Good', points: 2 }] },
  { id: 'c2', name: 'Form', levels: [{ id: 'l0', label: 'Weak', points: 0.5 }, { id: 'l1', label: 'Good', points: 2 }] },
] };
const essay = { id: 'q4', type: 'essay', prompt: 'Long', points: 0, rubric };
const content = { instructions: null, passPct: 50, timeLimitMinutes: null, showAnswers: true, items: [single, multiple, short, essay] };

test('the system scores choices and listed answers, and leaves the rest to a person', () => {
  assert.equal(autoPoints(single, 'b'), 2);
  assert.equal(autoPoints(single, 'a'), 0);
  assert.equal(autoPoints(multiple, ['c', 'a']), 3);
  assert.equal(autoPoints(multiple, ['a']), 0, 'half of the right choices is not the right answer');
  assert.equal(autoPoints(short, '  hà   NỘI '), 1);
  assert.equal(autoPoints(short, 'Hà Nội'.normalize('NFD')), 1);
  assert.equal(autoPoints(essay, 'text'), null);
  assert.equal(autoPoints(essay, null), 0, 'nothing written, nothing to read');
  assert.equal(autoPoints({ ...essay, type: 'file' }, null, { hasFile: true }), null);
});

test('a rubric needs one level for every criterion and sets the worth of its question', () => {
  assert.equal(totalPoints(content), 10);
  assert.equal(pointsFromRubric(rubric, { c1: 'l1' }), null);
  assert.equal(pointsFromRubric(rubric, { c1: 'l1', c2: 'l0' }), 2.5);
  assert.deepEqual(summarize(content, [2, 0, 1, 2]), { points: 5, totalPoints: 10, scorePct: 50, passed: true });
  assert.equal(summarize(content, [2, 0, 1, 1.75]).passed, false);
});

test('a learner sees neither answers nor explanations until they are released', () => {
  const hidden = JSON.stringify(learnerItems(content));
  for (const word of ['correct', 'accepted', 'explanation', 'Because', 'Thủ đô']) assert.equal(hidden.includes(word), false, word);
  assert.equal(learnerItems(content, { withAnswers: true })[0].explanation, 'Because');
});

test('an answer has to fit its question', () => {
  const refused = (item, value) => assert.throws(() => normalizeAnswer(item, value), (error) => error.answerIssue === 'ANSWER_INVALID');
  refused(single, 'z');
  refused(single, ['a']);
  refused(multiple, ['a', 'a']);
  refused(short, 'x'.repeat(501));
  refused(essay, { text: 'no' });
  for (const url of ['javascript:alert(1)', 'https://user:pass@example.com/', 'nothing']) refused({ type: 'file' }, { url });
  assert.deepEqual(normalizeAnswer({ type: 'file' }, { url: 'https://example.com/work' }), { url: 'https://example.com/work' });
  assert.deepEqual(normalizeAnswer(multiple, ['c', 'a']), ['a', 'c']);
  assert.equal(normalizeAnswer(essay, '   '), null);
});

test('publishing reports every problem at once', () => {
  const issues = (draft) => publishProblems({ title: 'T', skillCode: null, isPractice: false, ...draft }).map((problem) => `${problem.field}:${problem.issue}`);
  assert.deepEqual(issues({ content }), []);
  assert.deepEqual(issues({ title: ' ', content: { ...content, items: [] } }), ['title:TITLE_REQUIRED', 'items:QUESTION_REQUIRED']);
  const broken = [{ ...single, correct: [] }, { ...multiple, options: [options[0], { id: 'b', text: 'option A' }] }, { ...short, id: 'q1', accepted: [' '], points: 0 }, { ...single, id: 'q9', rubric }];
  assert.deepEqual(issues({ content: { ...content, items: broken } }), ['items:QUESTION_REPEATED', 'items.0.correct:CORRECT_OPTION_REQUIRED', 'items.1.options:OPTIONS_MUST_DIFFER', 'items.2.accepted:ACCEPTED_ANSWER_REQUIRED', 'items.2.points:POINTS_REQUIRED', 'items.3.rubric:RUBRIC_NOT_FOR_THIS_TYPE']);
  assert.deepEqual(issues({ isPractice: true, content: { ...content, items: [essay] } }), ['items.0.type:PRACTICE_SINGLE_CHOICE_ONLY', 'skillCode:PRACTICE_NEEDS_SKILL']);
});

test('a published question keeps only what its type uses', () => {
  assert.deepEqual(Object.keys(cleanItem({ ...essay, options, correct: ['a'], accepted: ['x'] })).sort(), ['explanation', 'id', 'points', 'prompt', 'rubric', 'type']);
  assert.equal(cleanItem(essay).points, 4);
});

test('requests refuse unknown fields and impossible numbers', () => {
  const draft = { title: 'T', skillCode: null, revision: 1, content: { ...content, items: [single] } };
  assert.equal(assessmentRequests.draft.safeParse(draft).success, true);
  assert.equal(assessmentRequests.draft.safeParse({ ...draft, organizationId: 5 }).success, false);
  assert.equal(assessmentRequests.draft.safeParse({ ...draft, content: { ...draft.content, items: [{ ...single, points: 0.1 }] } }).success, false);
  assert.equal(assessmentRequests.assignment.safeParse({ assessmentId: '5ca1ab1e-0032-4000-8000-000000000001', targetType: 'cohort', cohortId: '1', maxAttempts: 11 }).success, false);
});
