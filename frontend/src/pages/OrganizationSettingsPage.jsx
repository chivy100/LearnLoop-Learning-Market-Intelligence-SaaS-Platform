import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { organizationApi } from '../api/organization.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import CanonicalErrorAlert from '../components/CanonicalErrorAlert.jsx';
import Button from '../components/ui/button.jsx';
import { Card } from '../components/ui/card.jsx';
import { formatWorkspaceName } from '../components/ui/display-hygiene.js';
import FileField from '../components/ui/file-field.jsx';
import Input from '../components/ui/input.jsx';
import PageHeader from '../components/ui/page-header.jsx';
import { SkeletonCardList } from '../components/ui/skeleton.jsx';
import { StoredImage } from '../components/ui/stored-file.jsx';
import Toast from '../components/ui/toast.jsx';
import { useUnsavedWarning } from '../components/use-unsaved-warning.js';
import ExportAndClose from '../features/organization/ExportAndClose.jsx';
import UsageMeters from '../features/organization/UsageMeters.jsx';
import { t } from '../i18n/locale.js';

const fieldsOf = (profile) => ({ description: profile.description ?? '', contactEmail: profile.contactEmail ?? '', websiteUrl: profile.websiteUrl ?? '' });

export default function OrganizationSettingsPage() {
  const { orgId } = useParams();
  const context = useAuth().orgContexts.find((item) => item.organizationPublicId === orgId);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(null);
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [logoError, setLogoError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dirty = Boolean(form && profile && JSON.stringify(form) !== JSON.stringify(fieldsOf(profile)));
  useUnsavedWarning(dirty);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(null);
    Promise.all([organizationApi.profile(orgId, { signal }), organizationApi.usage(orgId, { signal })])
      .then(([found, used]) => { setProfile(found); setForm(fieldsOf(found)); setUsage(used); })
      .catch((nextError) => { if (!signal.aborted) setError(nextError); });
    return () => controller.abort();
  }, [orgId, attempt]);

  const set = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setSaveError(null);
    setNotice('');
    try {
      const saved = await organizationApi.saveSettings(orgId, form);
      setProfile(saved);
      setForm(fieldsOf(saved));
      setNotice(t('Đã lưu thay đổi.'));
    } catch (nextError) {
      setSaveError(nextError);
    } finally {
      setBusy(false);
    }
  }

  /** The new logo is in place as soon as the server answers; the usage figure follows. */
  async function showLogo(saved, message) {
    setProfile((current) => ({ ...current, logoFileId: saved.logoFileId }));
    setNotice(message);
    try { setUsage(await organizationApi.usage(orgId)); } catch (nextError) { setLogoError(nextError); }
  }

  async function removeLogo() {
    setLogoError(null);
    setNotice('');
    setLogoBusy(true);
    try {
      await showLogo(await organizationApi.removeLogo(orgId), t('Đã gỡ logo.'));
    } catch (nextError) {
      setLogoError(nextError);
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader eyebrow={formatWorkspaceName(context.name)} title={t('Cài đặt tổ chức')} description={t('Thông tin mọi thành viên nhìn thấy, logo, và mức sử dụng so với hạn mức.')} titleId="org-settings-title" helpTo="/help" />
      {notice && <Toast>{notice}</Toast>}
      <CanonicalErrorAlert error={error} onRetry={() => setAttempt((value) => value + 1)} />
      {!form || !usage ? (!error && <SkeletonCardList count={2} />) : (
        <>
          <Card className="content-card">
            <h2 className="mt-0">{t('Logo')}</h2>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              {profile.logoFileId
                ? <StoredImage file={{ fileId: profile.logoFileId }} alt={t('Logo của {name}', { name: formatWorkspaceName(profile.name) })} className="h-20 w-20 rounded-xl border border-hairline object-contain" />
                : <span className="grid h-20 w-20 place-items-center rounded-xl border border-dashed border-hairline text-xs text-muted">{t('Chưa có')}</span>}
              <div className="grid min-w-56 flex-1 gap-2">
                <FileField label={t('Chọn ảnh logo')} kinds={['image']} value={null} disabled={logoBusy} upload={(file, options) => organizationApi.uploadLogo(orgId, file, options)} onChange={(saved) => { setLogoError(null); void showLogo(saved, t('Đã đổi logo.')); }} />
                {profile.logoFileId && <Button type="button" variant="quiet" className="justify-self-start" disabled={logoBusy} onClick={() => void removeLogo()}>{logoBusy ? t('Đang lưu…') : t('Gỡ logo')}</Button>}
              </div>
            </div>
            <CanonicalErrorAlert error={logoError} />
          </Card>

          <Card className="content-card">
            <h2 className="mt-0">{t('Thông tin tổ chức')}</h2>
            <p className="muted-copy text-sm">{t('Tên tổ chức do Quản trị nền tảng đặt: {name}.', { name: formatWorkspaceName(profile.name) })}</p>
            <form className="mt-4 grid gap-4" onSubmit={save} aria-busy={busy}>
              <CanonicalErrorAlert error={saveError} />
              <label className="field"><span>{t('Giới thiệu')}</span><textarea name="org_description" rows={4} maxLength={1000} value={form.description} onChange={set('description')} /></label>
              <label className="field"><span>{t('Email liên hệ')}</span><Input type="email" name="org_contact_email" maxLength={254} value={form.contactEmail} onChange={set('contactEmail')} /></label>
              <label className="field"><span>{t('Trang web')}</span><Input type="url" name="org_website" maxLength={500} placeholder="https://" value={form.websiteUrl} onChange={set('websiteUrl')} /></label>
              <Button type="submit" className="justify-self-start" disabled={busy || !dirty}>{busy ? t('Đang lưu…') : t('Lưu thay đổi')}</Button>
            </form>
          </Card>

          <Card className="content-card">
            <h2 className="mt-0">{t('Mức sử dụng')}</h2>
            <p className="muted-copy text-sm mb-4">{t('Hạn mức do Quản trị nền tảng đặt. Hết hạn mức thì không thêm được mới; dữ liệu đang có vẫn dùng bình thường.')}</p>
            <UsageMeters usage={usage} />
          </Card>
          <ExportAndClose orgId={orgId} name={profile.name} onNotice={setNotice} />
        </>
      )}
    </div>
  );
}
