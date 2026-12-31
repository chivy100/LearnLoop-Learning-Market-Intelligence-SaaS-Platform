import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Lock } from 'lucide-react';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { growthApi } from '../../api/growth.js';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import FileField from '../../components/ui/file-field.jsx';
import Input from '../../components/ui/input.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { StoredImage } from '../../components/ui/stored-file.jsx';
import { useUnsavedWarning } from '../../components/use-unsaved-warning.js';
import { t } from '../../i18n/locale.js';
import { INTEREST_LIMITS, interestProblem, profilePayload, splitInterests } from './profile-model.js';
import { VISIBILITY_LABELS } from './growth-shared.js';

const PARTS = [
  ['photoVisibility', t('Ảnh đại diện và ảnh bìa')],
  ['headlineVisibility', t('Tiêu đề giới thiệu')],
  ['bioVisibility', t('Phần giới thiệu')],
  ['interestsVisibility', t('Sở thích và ngôn ngữ')],
  ['skillsVisibility', t('Danh sách kỹ năng')],
  ['activityVisibility', t('Hoạt động trong cộng đồng')],
];

export default function ProfileSection({ busy, clearFields, field, form, setForm, state, submit }) {
  const publicId = useAuth().user?.publicId;
  const [uploading, setUploading] = useState(false);
  // Only the community setting opens a part to others; any older value counts as private.
  const shown = (name) => ((form[name] ?? state.profile?.[name]) === 'public_in_community' ? 'public_in_community' : 'private');
  const listed = shown('directoryVisibility') === 'public_in_community';
  const anyShared = PARTS.some(([name]) => shown(name) !== 'private');
  const picture = (key) => (form[key] !== undefined ? form[key] : state.profile?.[key] ?? null);
  const interests = splitInterests(form.interests);
  const problem = interestProblem(interests);
  useUnsavedWarning(form.avatar !== undefined || form.cover !== undefined);
  const set = (name) => (value) => setForm((current) => ({ ...current, [name]: value }));

  const pictureField = (key, label, purpose, preview) => (
    <div className="grid content-start gap-2">
      {picture(key) && <StoredImage file={picture(key)} alt={label} className={preview} />}
      <FileField label={label} purpose={purpose} kinds={['image']} value={picture(key)} onChange={set(key)} onBusy={setUploading} />
    </div>
  );

  return (
    <Card className="content-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2>{t('Hồ sơ học tập lũy tiến')}</h2>
          <p className="muted-copy text-sm mt-1">{t('Chủ động chọn phạm vi hiển thị cho từng phần thông tin trong hồ sơ của bạn.')}</p>
        </div>
        <span className="status-pill status-verified_active inline-flex items-center gap-1.5">
          <Lock size={12} aria-hidden="true" />
          {VISIBILITY_LABELS[anyShared ? 'public_in_community' : 'private']}
        </span>
      </div>
      {busy && !state.profile ? (
        <div className="mt-4"><SkeletonCardList count={2} /></div>
      ) : (
        <form
          className="mt-5 grid gap-4"
          onSubmit={(e) => {
            if (problem) { e.preventDefault(); return; }
            submit(e, () => growthApi.patchProfile(profilePayload(form, shown, [...PARTS.map(([name]) => name), 'directoryVisibility'])), () => clearFields('avatar', 'cover'));
          }}
        >
          <div className="grid gap-4 md:grid-cols-2">
            {pictureField('avatar', t('Ảnh đại diện'), 'avatar', 'h-24 w-24 rounded-full object-cover')}
            {pictureField('cover', t('Ảnh bìa'), 'cover', 'h-24 w-full rounded-xl object-cover')}
          </div>
          {field('headline', t('Tiêu đề giới thiệu'), 'text', false, { maxLength: 200 })}
          {field('bio', t('Giới thiệu bản thân'), 'textarea', false, { maxLength: 1500 })}
          <label className="field" htmlFor="personal_growth_interests">
            <span>{t('Sở thích')}</span>
            <Input id="personal_growth_interests" name="personal_growth_interests" maxLength={400} placeholder={t('Ví dụ: Lập trình web, thiết kế dữ liệu')} aria-invalid={Boolean(problem) || undefined} value={form.interests ?? ''} onChange={(event) => set('interests')(event.target.value)} />
            {problem
              ? <small className="field-error" role="alert">{t('Tối đa {max} sở thích, mỗi sở thích tối đa {length} ký tự.', { max: INTEREST_LIMITS.count, length: INTEREST_LIMITS.length })}</small>
              : <small className="text-muted">{t('Cách nhau bằng dấu phẩy.')}</small>}
          </label>
          {field('languages', t('Ngôn ngữ bạn dùng được'), 'text', false, { maxLength: 160 })}

          <fieldset className="grid gap-3 rounded-xl border border-hairline p-4">
            <legend className="px-1 text-sm font-semibold">{t('Ai xem được từng phần')}</legend>
            {PARTS.map(([name, label]) => (
              <label key={name} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{label}</span>
                <select name={`profile_${name}`} className="min-h-11" value={shown(name)} onChange={(event) => set(name)(event.target.value)}>
                  <option value="private">{t('Riêng tư')}</option>
                  <option value="public_in_community">{t('Công khai trong cộng đồng')}</option>
                </select>
              </label>
            ))}
            <p className="fine-print mt-0">{t('Công khai trong cộng đồng nghĩa là thành viên chung nhóm học tập với bạn xem được.')}</p>
          </fieldset>
          <label className="flex items-start gap-3 rounded-xl border border-hairline p-4 text-sm">
            <input type="checkbox" name="profile_directory" className="mt-0.5 size-5 shrink-0 accent-teal-700" checked={listed} onChange={(event) => set('directoryVisibility')(event.target.checked ? 'public_in_community' : 'private')} />
            <span><strong className="block">{t('Có tên trong danh bạ thành viên')}</strong><span className="text-muted">{t('Người chung nhóm học tập tìm thấy tên bạn cùng những phần bạn để công khai, và theo dõi được bạn. Tắt đi là tên bạn biến mất khỏi danh bạ ngay.')}</span></span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy || uploading || Boolean(problem)}>{t('Lưu hồ sơ')}</Button>
            {publicId && <Link className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-teal-700 underline" to={`/profiles/${publicId}`}><Eye size={16} aria-hidden="true" />{t('Xem như người khác')}</Link>}
          </div>
          {publicId && <p className="fine-print mt-0">{t('Trang xem trước dùng đúng dữ liệu người khác nhận được, theo bản đã lưu.')}</p>}
        </form>
      )}
    </Card>
  );
}
