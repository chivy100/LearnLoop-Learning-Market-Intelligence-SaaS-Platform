import { useState } from 'react';
import { getNotificationPreferences, saveNotificationPreferences } from '../../api/notifications.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import { Card } from '../../components/ui/card.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { t } from '../../i18n/locale.js';

const CATEGORIES = Object.freeze({
  community_activity: t('Bình luận, người theo dõi mới và thay đổi trong nhóm học tập'),
  organization_updates: t('Cập nhật đề xuất và kết quả cải tiến của tổ chức'),
  learning_materials: t('Tài liệu học mới được chia sẻ với bạn'),
  assessment_reminders: t('Nhắc bài được giao sắp đến hạn'),
  review_queue: t('Việc mới đang chờ bạn chấm hoặc duyệt'),
});

/** Optional notices can be turned off; each change is saved at once and undone if it fails. */
export default function NotificationPreferences() {
  const [categories, setCategories] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  function load() {
    setError(null);
    getNotificationPreferences().then((result) => setCategories(result.categories), setError);
  }

  async function toggle(code) {
    const before = categories;
    const next = before.map((item) => (item.code === code ? { ...item, muted: !item.muted } : item));
    setCategories(next);
    setSaving(true);
    setError(null);
    try {
      await saveNotificationPreferences(next.filter((item) => item.muted).map((item) => item.code));
    } catch (requestError) {
      setCategories(before);
      setError(requestError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="content-card">
      <details onToggle={(event) => { if (event.currentTarget.open && !categories) load(); }}>
        <summary className="min-h-11 cursor-pointer font-semibold">{t('Tùy chọn thông báo')}</summary>
        <p className="muted-copy text-sm">{t('Bỏ chọn loại bạn không muốn nhận. Thông báo về tài khoản, vai trò, tư cách thành viên và kết quả của chính bạn luôn được gửi.')}</p>
        <CanonicalErrorAlert error={error} onRetry={categories ? null : load} />
        {!categories ? (!error && <div className="mt-3"><SkeletonCardList count={1} /></div>) : (
          <fieldset className="mt-3 grid gap-2" disabled={saving}>
            <legend className="sr-only">{t('Tùy chọn thông báo')}</legend>
            {categories.filter((item) => CATEGORIES[item.code]).map((item) => (
              <label key={item.code} className="flex min-h-11 items-center gap-3"><input type="checkbox" name={`notice_${item.code}`} checked={!item.muted} onChange={() => void toggle(item.code)} /><span>{CATEGORIES[item.code]}</span></label>
            ))}
          </fieldset>
        )}
      </details>
    </Card>
  );
}
