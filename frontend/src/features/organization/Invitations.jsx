import { useCallback, useEffect, useState } from 'react';
import { Copy, Mail } from 'lucide-react';
import { invitationLink, organizationApi } from '../../api/organization.js';
import { ASSIGNABLE_ROLES } from '../../api/org-members.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import Input from '../../components/ui/input.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import StatusNotice from '../../components/ui/status-notice.jsx';
import { useUnsavedWarning } from '../../components/use-unsaved-warning.js';
import { nextRoleSelection } from '../roles-policy.js';
import { ORG_ROLE_LABELS_VI } from '../../i18n/vi.js';
import { t } from '../../i18n/locale.js';
import ActionDialog from '../community/ActionDialog.jsx';
import { formatTimestamp } from '../community/community-shared.js';
import { INVITATION_STATUS, invitationErrors } from './organization-model.js';

const EMPTY = { email: '', roles: [], reason: '' };
const roleNames = (roles) => roles.map((role) => ORG_ROLE_LABELS_VI[role] || role).join(', ');

/** The link is shown once, right after it is made: only its fingerprint is kept by the server. */
function LinkBox({ issued }) {
  const [copied, setCopied] = useState(false);
  const link = invitationLink(issued.token);
  return (
    <StatusNotice variant="success" className="mt-4">
      <p className="font-semibold">{issued.emailSent ? t('Đã gửi lời mời tới {email}.', { email: issued.email }) : t('Đã tạo lời mời cho {email}. Email chưa gửi được, hãy gửi liên kết này cho họ.', { email: issued.email })}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input readOnly className="min-w-0 flex-1" aria-label={t('Liên kết mời')} value={link} onFocus={(event) => event.target.select()} />
        <Button type="button" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true)); }}><Copy size={16} aria-hidden="true" /> {copied ? t('Đã sao chép') : t('Sao chép')}</Button>
      </div>
      <p className="mt-2 text-sm">{t('Liên kết chỉ hiện lần này, dùng được một lần trong 7 ngày và chỉ cho đúng email được mời.')}</p>
    </StatusNotice>
  );
}

export default function Invitations({ organizationPublicId, onChanged }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState(null);
  const [issued, setIssued] = useState(null);
  const [page, setPage] = useState({ items: [], pagination: null });
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState(null);
  const [version, setVersion] = useState(0);
  const [revoking, setRevoking] = useState(null);
  const [busyId, setBusyId] = useState(null);
  useUnsavedWarning(Boolean(form.email || form.reason));

  useEffect(() => {
    const controller = new AbortController();
    setListError(null);
    organizationApi.listInvitations(organizationPublicId, { offset, signal: controller.signal })
      .then((result) => { setPage(result); setLoading(false); })
      .catch((error) => { if (!controller.signal.aborted) { setListError(error); setLoading(false); } });
    return () => controller.abort();
  }, [organizationPublicId, offset, version]);

  const refresh = useCallback(() => { setVersion((value) => value + 1); onChanged?.(); }, [onChanged]);
  const set = (name, value) => { setForm((current) => ({ ...current, [name]: value })); setErrors((current) => ({ ...current, [name]: undefined })); };

  async function submit(event) {
    event.preventDefault();
    if (sending) return;
    const found = invitationErrors(form);
    setErrors(found);
    setFormError(null);
    setIssued(null);
    if (Object.keys(found).length) return;
    setSending(true);
    try {
      const email = form.email.trim().toLowerCase();
      const result = await organizationApi.invite(organizationPublicId, { email, roles: form.roles, reason: form.reason.trim() });
      setIssued({ ...result, email });
      setForm(EMPTY);
      setOffset(0);
      refresh();
    } catch (error) {
      setFormError(error);
    } finally {
      setSending(false);
    }
  }

  async function resend(item) {
    setBusyId(item.invitationId);
    setListError(null);
    setIssued(null);
    try {
      const result = await organizationApi.resend(organizationPublicId, item.invitationId);
      setIssued({ ...result, email: item.email });
      refresh();
    } catch (error) {
      setListError(error);
    } finally {
      setBusyId(null);
    }
  }

  const { items, pagination } = page;
  return (
    <section className="mt-8" aria-labelledby="invitations-title">
      <h2 id="invitations-title" className="text-xl font-semibold">{t('Mời qua email')}</h2>
      <p className="muted-copy text-sm mt-1">{t('Dùng được cả khi người đó chưa có tài khoản LearnLoop. Họ phải đăng nhập đúng email được mời và tự đồng ý.')}</p>
      <form className="org-member-form mt-4" onSubmit={submit} noValidate aria-busy={sending}>
        <CanonicalErrorAlert error={formError} />
        <label className="field"><span>{t('Email người được mời')}</span><Input required type="email" name="invitation_email" autoComplete="off" value={form.email} disabled={sending} aria-invalid={Boolean(errors.email) || undefined} onChange={(event) => set('email', event.target.value)} />{errors.email && <small className="field-error" role="alert">{errors.email}</small>}</label>
        <fieldset className="role-choice" disabled={sending}><legend className="ll-required">{t('Vai trò trong tổ chức')}</legend>{ASSIGNABLE_ROLES.map((role) => <label key={role}><input type="checkbox" name={`invitation_role_${role}`} checked={form.roles.includes(role)} onChange={() => set('roles', nextRoleSelection(form.roles, role, !form.roles.includes(role)))} /> <span>{ORG_ROLE_LABELS_VI[role]}</span></label>)}{errors.roles && <small className="field-error" role="alert">{errors.roles}</small>}</fieldset>
        <label className="field"><span>{t('Lý do mời')}</span><Input required name="invitation_reason" maxLength={500} value={form.reason} disabled={sending} aria-invalid={Boolean(errors.reason) || undefined} onChange={(event) => set('reason', event.target.value)} />{errors.reason && <small className="field-error" role="alert">{errors.reason}</small>}</label>
        <Button type="submit" disabled={sending}><Mail size={16} aria-hidden="true" /> {sending ? t('Đang gửi…') : t('Gửi lời mời')}</Button>
      </form>
      {issued && <LinkBox key={issued.token} issued={issued} />}
      <CanonicalErrorAlert error={listError} onRetry={() => setVersion((value) => value + 1)} />
      {loading ? <div className="mt-4"><SkeletonCardList count={2} /></div> : items.length === 0 ? (!listError && <EmptyState className="mt-4" icon={Mail} title={t('Chưa có lời mời nào')} description={t('Lời mời đã gửi và trạng thái của chúng sẽ hiện ở đây.')} />) : (
        <ul className="mt-4 grid list-none gap-3 p-0">
          {items.map((item) => (
            <li key={item.invitationId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline p-3">
              <div className="min-w-0">
                <strong className="block break-all">{item.email}</strong>
                <span className="text-sm text-muted">{roleNames(item.roles)} · {item.status === 'pending' ? t('Hết hạn ngày {date}', { date: formatTimestamp(item.expiresAt) }) : formatTimestamp(item.createdAt)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="status-pill">{INVITATION_STATUS[item.status]}</span>
                {['pending', 'expired'].includes(item.status) && <>
                  <Button variant="secondary" disabled={busyId === item.invitationId} onClick={() => void resend(item)}>{busyId === item.invitationId ? t('Đang gửi…') : t('Gửi lại')}</Button>
                  <Button variant="quiet" onClick={() => setRevoking(item)}>{t('Thu hồi')}</Button>
                </>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {pagination && (offset > 0 || pagination.hasMore) && (
        <div data-pager className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pagination.limit))}>{t('Trang trước')}</Button>
          <Button variant="secondary" disabled={!pagination.hasMore} onClick={() => setOffset(offset + pagination.limit)}>{t('Trang sau')}</Button>
        </div>
      )}
      {revoking && (
        <ActionDialog
          danger
          title={t('Thu hồi lời mời')}
          confirmLabel={t('Thu hồi')}
          description={t('Liên kết đã gửi cho {email} sẽ không dùng được nữa.', { email: revoking.email })}
          onClose={() => setRevoking(null)}
          onConfirm={async () => { await organizationApi.revoke(organizationPublicId, revoking.invitationId); setRevoking(null); setIssued(null); refresh(); }}
        />
      )}
    </section>
  );
}
