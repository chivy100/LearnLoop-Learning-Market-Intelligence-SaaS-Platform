import { FILE_RULES } from '../../api/files.js';
import { intlLocale, t } from '../../i18n/locale.js';

export function formatFileSize(bytes) {
  const number = (value) => new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 }).format(value);
  return bytes >= 1024 * 1024 ? `${number(bytes / 1024 / 1024)} MB` : `${number(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

/** What is wrong with a chosen file, before anything is sent. The server checks the content again. */
export function fileProblem(file, kinds) {
  const kind = kinds.find((name) => FILE_RULES[name].accept.split(',').includes(file.type));
  if (!kind) {
    if (kinds.length > 1) return t('Chỉ nhận ảnh JPEG, PNG, WebP hoặc tệp PDF.');
    return kinds[0] === 'pdf' ? t('Chỉ nhận tệp PDF.') : t('Chỉ nhận ảnh JPEG, PNG hoặc WebP.');
  }
  if (file.size > FILE_RULES[kind].maxBytes) return t('Tệp lớn hơn {limit}. Hãy chọn tệp nhỏ hơn.', { limit: formatFileSize(FILE_RULES[kind].maxBytes) });
  return null;
}

export const acceptOf = (kinds) => kinds.map((kind) => FILE_RULES[kind].accept).join(',');
export const limitText = (kinds) => (kinds.length > 1 ? t('Ảnh JPEG, PNG, WebP tối đa 5 MB; PDF tối đa 10 MB.') : kinds[0] === 'pdf' ? t('PDF tối đa 10 MB.') : t('Ảnh JPEG, PNG, WebP tối đa 5 MB.'));
