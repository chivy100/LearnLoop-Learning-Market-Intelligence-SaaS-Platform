import { intlLocale, t } from '../../i18n/locale.js';

export const TYPE_LABELS = Object.freeze({
  single: t('Chọn một đáp án'),
  multiple: t('Chọn nhiều đáp án'),
  short_answer: t('Trả lời ngắn'),
  essay: t('Tự luận'),
  file: t('Nộp tệp hoặc liên kết'),
});
export const isChoice = (type) => type === 'single' || type === 'multiple';
export const isReviewed = (type) => type === 'essay' || type === 'file';

export const ASSESSMENT_STATUS = Object.freeze({ draft: t('Bản nháp'), published: t('Đã xuất bản'), retired: t('Ngừng dùng') });
export const ASSIGNMENT_STATUS = Object.freeze({ open: t('Đang mở'), closed: t('Đã đóng') });
export const ATTEMPT_STATUS = Object.freeze({
  not_started: t('Chưa làm'),
  in_progress: t('Đang làm'),
  submitted: t('Chờ chấm'),
  returned: t('Đã có kết quả'),
  redo_requested: t('Cần làm lại'),
});
const TONES = { published: 'status-verified_active', open: 'status-verified_active', returned: 'status-verified_active', submitted: 'status-candidate', redo_requested: 'status-candidate', in_progress: 'status-validated' };
export const toneOf = (status) => TONES[status] ?? '';

export const START_PROBLEMS = Object.freeze({
  ASSIGNMENT_CLOSED: t('Bài này đã đóng.'),
  ASSIGNMENT_NOT_OPEN: t('Bài này chưa đến giờ mở.'),
  ATTEMPT_WAITING_REVIEW: t('Bài bạn nộp đang chờ chấm.'),
  NO_ATTEMPTS_LEFT: t('Bạn đã dùng hết số lần làm.'),
  ASSIGNMENT_PAST_DUE: t('Bài này đã hết hạn.'),
});

/** What the server names when a question, a rubric or an assessment is not complete yet. */
export const PROBLEM_LABELS = Object.freeze({
  TITLE_REQUIRED: t('Chưa có tiêu đề.'),
  QUESTION_REQUIRED: t('Cần ít nhất một câu hỏi.'),
  QUESTION_REPEATED: t('Có câu hỏi bị trùng. Hãy xóa bớt.'),
  PROMPT_REQUIRED: t('Chưa có nội dung câu hỏi.'),
  TWO_OPTIONS_REQUIRED: t('Cần ít nhất hai đáp án.'),
  OPTION_TEXT_REQUIRED: t('Có đáp án còn để trống.'),
  OPTIONS_MUST_DIFFER: t('Có đáp án bị trùng nhau.'),
  CORRECT_OPTION_REQUIRED: t('Chưa đánh dấu đáp án đúng.'),
  ACCEPTED_ANSWER_REQUIRED: t('Cần ít nhất một câu trả lời được chấp nhận.'),
  POINTS_REQUIRED: t('Điểm phải lớn hơn 0.'),
  RUBRIC_NOT_FOR_THIS_TYPE: t('Loại câu này không dùng tiêu chí chấm.'),
  CRITERION_REQUIRED: t('Cần ít nhất một tiêu chí.'),
  CRITERION_NAME_REQUIRED: t('Có tiêu chí chưa đặt tên.'),
  TWO_LEVELS_REQUIRED: t('Mỗi tiêu chí cần ít nhất hai mức, mức nào cũng có tên.'),
  PRACTICE_SINGLE_CHOICE_ONLY: t('Bài tự luyện chỉ dùng câu chọn một đáp án.'),
  PRACTICE_NEEDS_SKILL: t('Bài tự luyện cần gắn với một kỹ năng.'),
});

export const newId = () => Math.random().toString(36).slice(2, 10);
export const newQuestion = (type = 'single') => ({
  id: newId(), type, prompt: '', points: 1, explanation: '',
  options: isChoice(type) ? [{ id: newId(), text: '' }, { id: newId(), text: '' }] : null,
  correct: isChoice(type) ? [] : null,
  accepted: type === 'short_answer' ? [''] : null,
  rubric: null,
});
/** Keeps what still makes sense when the type changes: options stay between the two kinds of choice. */
export function changeType(question, type) {
  const fresh = newQuestion(type);
  const keepsOptions = isChoice(type) && question.options?.length;
  return {
    ...question, type,
    options: keepsOptions ? question.options : fresh.options,
    correct: keepsOptions ? (type === 'single' ? (question.correct ?? []).slice(0, 1) : question.correct ?? []) : fresh.correct,
    accepted: type === 'short_answer' ? question.accepted ?? [''] : null,
    rubric: isReviewed(type) ? question.rubric ?? null : null,
  };
}
const round2 = (value) => Math.round(value * 100) / 100;
export const rubricPoints = (rubric) => round2((rubric?.criteria ?? []).reduce((sum, criterion) => sum + Math.max(0, ...criterion.levels.map((level) => Number(level.points) || 0)), 0));
export const questionPoints = (question) => (question.rubric ? rubricPoints(question.rubric) : Number(question.points) || 0);
export const contentPoints = (content) => round2(content.items.reduce((sum, item) => sum + questionPoints(item), 0));
export const newRubric = () => ({ title: '', criteria: [newCriterion()] });
export const newCriterion = () => ({ id: newId(), name: '', description: '', levels: [{ id: newId(), label: t('Chưa đạt'), description: '', points: 0 }, { id: newId(), label: t('Đạt'), description: '', points: 1 }] });

export const formatNumber = (value) => new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 2 }).format(value ?? 0);
export const formatMoment = (value) => (value ? new Date(value).toLocaleString(intlLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : null);
/** For a datetime-local field, which speaks the clock of the person's own computer. */
export function toLocalInput(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);

export function formatClock(seconds) {
  const left = Math.max(0, Math.floor(seconds));
  const parts = [Math.floor(left / 3600), Math.floor((left % 3600) / 60), left % 60];
  return (parts[0] ? parts : parts.slice(1)).map((part) => String(part).padStart(2, '0')).join(':');
}
export const isAnswered = (item) => Boolean(item.file) || (Array.isArray(item.answer) ? item.answer.length > 0 : item.answer !== null && item.answer !== undefined && item.answer !== '');
export const problemsOf = (error) => (error?.response?.data?.error?.details ?? []).filter((detail) => PROBLEM_LABELS[detail.issue]);
export const pathOf = (orgId, page) => `/orgs/${encodeURIComponent(orgId)}/${page}`;
