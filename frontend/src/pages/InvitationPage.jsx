import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { organizationApi } from '../api/organization.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import CanonicalErrorAlert from '../components/CanonicalErrorAlert.jsx';
import Button, { buttonStyles } from '../components/ui/button.jsx';
import { Card } from '../components/ui/card.jsx';
import { formatWorkspaceName } from '../components/ui/display-hygiene.js';
import LanguageSwitcher from '../components/ui/language-switcher.jsx';
import { SkeletonCardList } from '../components/ui/skeleton.jsx';
import ThemeSwitcher from '../components/ui/theme-switcher.jsx';
import { formatTimestamp } from '../features/community/community-shared.js';
import { ORG_ROLE_LABELS_VI } from '../i18n/vi.js';
import { t } from '../i18n/locale.js';

const KEY = 'learnloop.invitation';

/** The code arrives after "#". It is kept for this tab only, and taken out of the address bar. */
function takeToken() {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get('token');
  if (fromHash) {
    window.sessionStorage.setItem(KEY, fromHash);
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }
  return fromHash || window.sessionStorage.getItem(KEY) || '';
}

const forget = () => window.sessionStorage.removeItem(KEY);

export default function InvitationPage() {
  const { status, user, logout, refreshContexts } = useAuth();
  const navigate = useNavigate();
  const [token] = useState(takeToken);
  const [invitation, setInvitation] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const signedIn = status === 'authenticated';

  useEffect(() => {
    if (!signedIn || !token) return undefined;
    let active = true;
    setError(null);
    organizationApi.preview(token).then((result) => { if (active) setInvitation(result); }, (nextError) => { if (active) setError(nextError); });
    return () => { active = false; };
  }, [signedIn, token, attempt, user?.publicId]);

  async function respond(accept) {
    setBusy(true);
    setError(null);
    try {
      await organizationApi.respond(token, accept);
      forget();
      setOutcome(accept ? 'accepted' : 'declined');
      if (accept) await refreshContexts?.();
    } catch (nextError) {
      setError(nextError);
    } finally {
      setBusy(false);
    }
  }

  let body;
  if (!token) body = <p>{t('Trang này mở từ liên kết trong thư mời. Hãy mở lại đúng liên kết bạn nhận được.')}</p>;
  else if (status === 'initializing') body = <SkeletonCardList count={1} />;
  else if (!signedIn) {
    body = (
      <>
        <p>{t('Đăng nhập bằng đúng email nhận lời mời để xem và trả lời. Nếu chưa có tài khoản, hãy tạo bằng email đó, xác minh, rồi mở lại liên kết mời.')}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link className={buttonStyles({})} to="/login" state={{ from: '/invitations' }}>{t('Đăng nhập')}</Link>
          <Link className={buttonStyles({ variant: 'secondary' })} to="/register">{t('Tạo tài khoản')}</Link>
        </div>
      </>
    );
  } else if (outcome) {
    body = (
      <>
        <p role="status">{outcome === 'accepted' ? t('Bạn đã tham gia tổ chức. Chọn không gian tổ chức ở thanh trên cùng để bắt đầu.') : t('Bạn đã từ chối lời mời. Không có gì thay đổi với tài khoản của bạn.')}</p>
        <Button className="mt-4" onClick={() => navigate('/app')}>{t('Về trang chủ')}</Button>
      </>
    );
  } else if (error) {
    const gone = error?.response?.status === 410;
    body = (
      <>
        <CanonicalErrorAlert error={error} onRetry={gone ? null : () => setAttempt((value) => value + 1)} />
        <Button className="mt-4" variant="secondary" onClick={() => { if (gone) forget(); navigate('/app'); }}>{t('Về trang chủ')}</Button>
      </>
    );
  } else if (!invitation) body = <SkeletonCardList count={1} />;
  else if (!invitation.emailMatches) {
    body = (
      <>
        <p>{t('Lời mời này dành cho một email khác với email của tài khoản {name} đang đăng nhập.', { name: user?.displayName ?? '' })}</p>
        <Button className="mt-4" onClick={async () => { await logout(); navigate('/login', { state: { from: '/invitations' } }); }}>{t('Đăng nhập bằng email khác')}</Button>
      </>
    );
  } else if (invitation.status !== 'pending') {
    body = (
      <>
        <p>{t('Lời mời này không còn dùng được. Hãy nhờ quản trị viên tổ chức gửi lời mời mới.')}</p>
        <Button className="mt-4" variant="secondary" onClick={() => { forget(); navigate('/app'); }}>{t('Về trang chủ')}</Button>
      </>
    );
  } else {
    body = (
      <>
        <p>{t('Bạn được mời tham gia tổ chức')} <strong>{formatWorkspaceName(invitation.organizationName)}</strong>.</p>
        <p className="muted-copy text-sm">{t('Vai trò: {roles}', { roles: invitation.roles.map((role) => ORG_ROLE_LABELS_VI[role] || role).join(', ') })}</p>
        <p className="muted-copy text-sm">{t('Hết hạn ngày {date}', { date: formatTimestamp(invitation.expiresAt) })}</p>
        <p className="fine-print">{t('Khi đồng ý, tổ chức thấy tên, email và vai trò của bạn. Nhật ký và hồ sơ riêng tư của bạn không được chia sẻ. Bạn có thể rời tổ chức ở trang Tài khoản.')}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button disabled={busy} onClick={() => void respond(true)}>{busy ? t('Đang lưu…') : t('Đồng ý tham gia')}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => void respond(false)}>{t('Từ chối')}</Button>
        </div>
      </>
    );
  }

  return (
    <main className="center-state">
      <div className="flex flex-wrap items-center justify-center gap-3"><BrandLogo /><LanguageSwitcher /><ThemeSwitcher /></div>
      <Card className="state-card text-left ll-enter" aria-labelledby="invitation-title">
        <div className="mb-2 flex items-center gap-2"><MailCheck size={20} aria-hidden="true" /><span className="eyebrow mb-0">{t('Lời mời vào tổ chức')}</span></div>
        <h1 id="invitation-title" className="font-editorial">{t('Lời mời của bạn')}</h1>
        {body}
      </Card>
    </main>
  );
}
