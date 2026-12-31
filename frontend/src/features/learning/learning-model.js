import { t } from '../../i18n/locale.js';
import { newId } from '../assessment/assessment-model.js';

export const LEARNING_STATUS = Object.freeze({ draft: t('Bản nháp'), published: t('Đã xuất bản'), archived: t('Đã lưu trữ') });
export const PART_TYPES = Object.freeze({ text: t('Bài đọc'), link: t('Liên kết'), file: t('Tệp') });
export const MAX_PARTS = 40;

const PROBLEMS = Object.freeze({
  TITLE_REQUIRED: t('Chưa có tiêu đề.'),
  PART_REQUIRED: t('Cần ít nhất một phần nội dung.'),
  PART_TITLE_REQUIRED: t('Chưa có tên phần.'),
  PART_TEXT_REQUIRED: t('Chưa có nội dung bài đọc.'),
  PART_LINK_REQUIRED: t('Liên kết chưa đúng. Hãy dán địa chỉ bắt đầu bằng https://'),
  PART_FILE_REQUIRED: t('Chưa có tệp.'),
});

/** One readable line for each thing the server says is missing. */
export function problemLines(problems) {
  return [...new Set((problems ?? []).filter((problem) => PROBLEMS[problem.issue]).map((problem) => {
    const part = /^items\.(\d+)\./u.exec(problem.field ?? '');
    return part ? t('Phần {number}: {problem}', { number: Number(part[1]) + 1, problem: PROBLEMS[problem.issue] }) : PROBLEMS[problem.issue];
  }))];
}
export const problemsFrom = (error) => problemLines(error?.response?.data?.error?.details);

export const newPart = (type) => ({ id: newId(), type, title: '', body: '', url: '', file: null });
export const toForm = (data) => ({
  title: data.title, summary: data.summary ?? '', skillCode: data.skillCode,
  items: data.items.map((item) => ({ id: item.id, type: item.type, title: item.title, body: item.body ?? '', url: item.url ?? '', file: item.file ?? null })),
});
export const toBody = (form, revision) => ({
  title: form.title.trim(), summary: form.summary.trim() || null, skillCode: form.skillCode, revision,
  items: form.items.map((item) => ({
    id: item.id, type: item.type, title: item.title.trim(), body: item.body.trim() || null,
    ...(item.type === 'link' ? { url: item.url.trim() || null } : {}),
    ...(item.type === 'file' ? { fileId: item.file?.fileId ?? null } : {}),
  })),
});
export const audienceKey = (audience) => audience.cohortId ?? 'all';
export const percent = (done, total) => (total > 0 ? Math.round((done / total) * 100) : 0);
