import { intlLocale, t } from '../../i18n/locale.js';

export const INVITATION_STATUS = Object.freeze({
  pending: t('Đang chờ trả lời'),
  accepted: t('Đã nhận'),
  declined: t('Đã từ chối'),
  revoked: t('Đã thu hồi'),
  expired: t('Đã hết hạn'),
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

export function invitationErrors({ email, roles, reason }) {
  const errors = {};
  if (!EMAIL.test(String(email).trim())) errors.email = t('Vui lòng nhập đúng địa chỉ email.');
  if (!roles.length) errors.roles = t('Vui lòng chọn ít nhất một vai trò trong tổ chức.');
  if (!String(reason).trim()) errors.reason = t('Vui lòng nhập lý do để ghi vào nhật ký kiểm toán.');
  return errors;
}

/** 1536 → "1,5 KB"; whole numbers above, one decimal below ten. */
export function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Number(bytes) || 0;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0 }).format(value)} ${units[unit]}`;
}

/** An empty box means no limit; anything else must be a whole number from 1. */
export function limitValue(text) {
  const clean = String(text).trim();
  if (!clean) return { value: null };
  const value = Number(clean);
  return Number.isInteger(value) && value >= 1 ? { value } : { error: t('Nhập số nguyên từ 1 trở lên, hoặc để trống nếu không giới hạn.') };
}

export const usageShare = (used, limit) => (limit ? Math.min(100, Math.round((used / limit) * 100)) : 0);
