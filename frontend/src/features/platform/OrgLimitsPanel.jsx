import { useEffect, useState } from 'react';
import { organizationApi } from '../../api/organization.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import Input from '../../components/ui/input.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Toast from '../../components/ui/toast.jsx';
import { t } from '../../i18n/locale.js';
import { limitValue } from '../organization/organization-model.js';
import UsageMeters from '../organization/UsageMeters.jsx';

const textOf = (value) => (value === null ? '' : String(value));
const formOf = (limits) => ({ seats: textOf(limits.seatLimit), storage: textOf(limits.storageLimitMb), reason: '', password: '' });

/** Seats and storage for one organization, set by hand. An empty box means no limit. */
export default function OrgLimitsPanel({ organizationPublicId }) {
  const [limits, setLimits] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    organizationApi.limits(organizationPublicId, { signal: controller.signal })
      .then((result) => { setLimits(result); setForm(formOf(result)); })
      .catch((nextError) => { if (!controller.signal.aborted) setError(nextError); });
    return () => controller.abort();
  }, [organizationPublicId, attempt]);

  if (!limits || !form) return error ? <CanonicalErrorAlert error={error} onRetry={() => setAttempt((value) => value + 1)} /> : <SkeletonCardList count={1} />;

  const seats = limitValue(form.seats);
  const storage = limitValue(form.storage);
  const ready = !seats.error && !storage.error && form.reason.trim() && form.password;
  const set = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setSaveError(null);
    setNotice('');
    try {
      const saved = await organizationApi.saveLimits(organizationPublicId, { seatLimit: seats.value, storageLimitMb: storage.value, reason: form.reason.trim(), stepUpPassword: form.password });
      setLimits(saved);
      setForm(formOf(saved));
      setNotice(t('Đã lưu hạn mức.'));
    } catch (nextError) {
      setSaveError(nextError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 rounded-xl border border-hairline bg-surface p-4">
      <h3 className="text-base font-semibold">{t('Hạn mức của tổ chức')}</h3>
      {notice && <Toast>{notice}</Toast>}
      <UsageMeters usage={limits.usage} />
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={save} aria-busy={busy}>
        <div className="sm:col-span-2"><CanonicalErrorAlert error={saveError} /></div>
        <label className="field"><span>{t('Số chỗ thành viên tối đa')}</span><Input name="org_limit_seats" inputMode="numeric" value={form.seats} disabled={busy} aria-invalid={Boolean(seats.error) || undefined} onChange={set('seats')} />{seats.error ? <small className="field-error" role="alert">{seats.error}</small> : <small className="text-muted">{t('Để trống nếu không giới hạn.')}</small>}</label>
        <label className="field"><span>{t('Dung lượng tệp tối đa (MB)')}</span><Input name="org_limit_storage" inputMode="numeric" value={form.storage} disabled={busy} aria-invalid={Boolean(storage.error) || undefined} onChange={set('storage')} />{storage.error ? <small className="field-error" role="alert">{storage.error}</small> : <small className="text-muted">{t('Để trống nếu không giới hạn.')}</small>}</label>
        <label className="field"><span>{t('Lý do')}</span><Input required name="org_limit_reason" maxLength={500} value={form.reason} disabled={busy} onChange={set('reason')} /></label>
        <label className="field"><span>{t('Mật khẩu xác nhận')}</span><Input required name="org_limit_password" type="password" autoComplete="current-password" value={form.password} disabled={busy} onChange={set('password')} /></label>
        <Button type="submit" variant="secondary" className="justify-self-start" disabled={busy || !ready}>{busy ? t('Đang lưu…') : t('Lưu hạn mức')}</Button>
      </form>
    </div>
  );
}
