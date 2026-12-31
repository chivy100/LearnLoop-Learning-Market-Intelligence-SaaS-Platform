/** What an assessment may hold, how it is scored and what a learner may see of it. No database, no requests. */
export const QUESTION_TYPES = Object.freeze(['single', 'multiple', 'short_answer', 'essay', 'file']);
export const LIMITS = Object.freeze({ items: 100, options: 10, accepted: 20, criteria: 10, levels: 6, points: 100, shortAnswer: 500, essay: 20_000, minMinutes: 5, maxMinutes: 300, attempts: 10 });
export const EMPTY_CONTENT = Object.freeze({ instructions: null, passPct: 70, timeLimitMinutes: null, showAnswers: true, items: [] });

const CHOICE = new Set(['single', 'multiple']);
const REVIEWED = new Set(['essay', 'file']);
export const isReviewed = (item) => REVIEWED.has(item.type);
const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

export const rubricPoints = (rubric) => round2(rubric.criteria.reduce((sum, criterion) => sum + Math.max(0, ...criterion.levels.map((level) => level.points)), 0));
export const itemPoints = (item) => (item.rubric ? rubricPoints(item.rubric) : item.points);
export const totalPoints = (content) => round2(content.items.reduce((sum, item) => sum + itemPoints(item), 0));

/** The answer as people compare it: case, accents typed in another form and extra spaces do not matter. */
export const comparable = (value) => String(value ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('vi');

function questionProblems(item, field) {
  const problems = [];
  const add = (name, issue) => problems.push({ field: `${field}${name}`, issue });
  if (!item.prompt?.trim()) add('prompt', 'PROMPT_REQUIRED');
  if (CHOICE.has(item.type)) {
    const options = item.options ?? [];
    const ids = new Set(options.map((option) => option.id));
    if (options.length < 2) add('options', 'TWO_OPTIONS_REQUIRED');
    else if (options.some((option) => !option.text?.trim())) add('options', 'OPTION_TEXT_REQUIRED');
    else if (new Set(options.map((option) => comparable(option.text))).size !== options.length) add('options', 'OPTIONS_MUST_DIFFER');
    if (ids.size !== options.length) add('options', 'OPTIONS_MUST_DIFFER');
    const correct = (item.correct ?? []).filter((id) => ids.has(id));
    if (correct.length === 0 || (item.type === 'single' && correct.length !== 1)) add('correct', 'CORRECT_OPTION_REQUIRED');
  }
  if (item.type === 'short_answer' && !(item.accepted ?? []).some((answer) => comparable(answer))) add('accepted', 'ACCEPTED_ANSWER_REQUIRED');
  return problems;
}

export function rubricProblems(rubric, field = '') {
  const problems = [];
  if (!rubric.title?.trim()) problems.push({ field: `${field}title`, issue: 'TITLE_REQUIRED' });
  if (rubric.criteria.length === 0) problems.push({ field: `${field}criteria`, issue: 'CRITERION_REQUIRED' });
  rubric.criteria.forEach((criterion, index) => {
    if (!criterion.name?.trim()) problems.push({ field: `${field}criteria.${index}.name`, issue: 'CRITERION_NAME_REQUIRED' });
    if (criterion.levels.length < 2 || criterion.levels.some((level) => !level.label?.trim())) problems.push({ field: `${field}criteria.${index}.levels`, issue: 'TWO_LEVELS_REQUIRED' });
  });
  if (problems.length === 0 && rubricPoints(rubric) <= 0) problems.push({ field: `${field}criteria`, issue: 'POINTS_REQUIRED' });
  return problems;
}

export { questionProblems };

/** Everything that stops a draft from being published, so the author sees it all at once. */
export function publishProblems({ title, skillCode, isPractice, content }) {
  const problems = [];
  if (!title?.trim()) problems.push({ field: 'title', issue: 'TITLE_REQUIRED' });
  if (content.items.length === 0) problems.push({ field: 'items', issue: 'QUESTION_REQUIRED' });
  if (new Set(content.items.map((item) => item.id)).size !== content.items.length) problems.push({ field: 'items', issue: 'QUESTION_REPEATED' });
  content.items.forEach((item, index) => {
    const field = `items.${index}.`;
    problems.push(...questionProblems(item, field));
    if (item.rubric) problems.push(...(isReviewed(item) ? rubricProblems(item.rubric, `${field}rubric.`) : [{ field: `${field}rubric`, issue: 'RUBRIC_NOT_FOR_THIS_TYPE' }]));
    else if (!(item.points > 0)) problems.push({ field: `${field}points`, issue: 'POINTS_REQUIRED' });
    if (isPractice && item.type !== 'single') problems.push({ field: `${field}type`, issue: 'PRACTICE_SINGLE_CHOICE_ONLY' });
  });
  if (isPractice && !skillCode) problems.push({ field: 'skillCode', issue: 'PRACTICE_NEEDS_SKILL' });
  return problems;
}

/** Keeps only the fields that belong to the type, so a changed type leaves nothing behind in a version. */
export function cleanItem(item) {
  const base = { id: item.id, type: item.type, prompt: item.prompt.trim(), points: isReviewed(item) && item.rubric ? rubricPoints(item.rubric) : item.points, explanation: item.explanation?.trim() || null };
  if (CHOICE.has(item.type)) return { ...base, options: item.options.map(({ id, text }) => ({ id, text: text.trim() })), correct: item.correct.filter((id) => item.options.some((option) => option.id === id)) };
  if (item.type === 'short_answer') return { ...base, accepted: item.accepted.map((answer) => answer.trim()).filter(Boolean) };
  return { ...base, rubric: item.rubric ?? null };
}

/** null when the answer is empty; throws a field issue when it does not fit the question. */
export function normalizeAnswer(item, value) {
  const refuse = () => { throw Object.assign(new Error('Answer does not fit the question'), { answerIssue: 'ANSWER_INVALID' }); };
  if (value === null || value === undefined || value === '') return null;
  if (CHOICE.has(item.type)) {
    const chosen = item.type === 'single' ? [value] : value;
    if (!Array.isArray(chosen) || chosen.some((id) => !item.options.some((option) => option.id === id)) || new Set(chosen).size !== chosen.length) refuse();
    if (chosen.length === 0) return null;
    return item.type === 'single' ? chosen[0] : item.options.map((option) => option.id).filter((id) => chosen.includes(id));
  }
  if (item.type === 'file') {
    if (typeof value !== 'object' || typeof value.url !== 'string') refuse();
    let url;
    try { url = new URL(value.url.trim()); } catch { refuse(); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 500) refuse();
    return { url: url.href };
  }
  if (typeof value !== 'string' || value.length > (item.type === 'essay' ? LIMITS.essay : LIMITS.shortAnswer)) refuse();
  return value.trim() ? value : null;
}

/** Points the system can give by itself; null means a person has to look at the answer. */
export function autoPoints(item, answer, { hasFile = false } = {}) {
  if (answer === null || answer === undefined) return item.type === 'file' && hasFile ? null : 0;
  if (isReviewed(item)) return null;
  if (item.type === 'short_answer') return item.accepted.some((accepted) => comparable(accepted) === comparable(answer)) ? item.points : 0;
  const chosen = [].concat(answer);
  return chosen.length === item.correct.length && chosen.every((id) => item.correct.includes(id)) ? item.points : 0;
}

/** Points for a rubric: every criterion needs one level. Returns null while some are missing. */
export function pointsFromRubric(rubric, scores) {
  let sum = 0;
  for (const criterion of rubric.criteria) {
    const level = criterion.levels.find((candidate) => candidate.id === scores?.[criterion.id]);
    if (!level) return null;
    sum += level.points;
  }
  return round2(sum);
}

export function summarize(content, points) {
  const total = totalPoints(content);
  const earned = round2(points.reduce((sum, value) => sum + Number(value ?? 0), 0));
  const scorePct = round2((earned / total) * 100);
  return { points: earned, totalPoints: total, scorePct, passed: scorePct >= content.passPct };
}

/** The questions as a learner sees them. Answers and explanations appear only when `withAnswers` is true. */
export function learnerItems(content, { withAnswers = false } = {}) {
  return content.items.map((item) => ({
    id: item.id,
    type: item.type,
    prompt: item.prompt,
    points: itemPoints(item),
    ...(item.options ? { options: item.options } : {}),
    ...(item.rubric ? { rubric: item.rubric } : {}),
    ...(withAnswers ? { explanation: item.explanation ?? null, ...(item.correct ? { correct: item.correct } : {}), ...(item.accepted ? { accepted: item.accepted } : {}) } : {}),
  }));
}
