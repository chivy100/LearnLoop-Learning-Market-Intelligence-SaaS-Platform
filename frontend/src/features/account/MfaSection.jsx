import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, ShieldCheck } from 'lucide-react';
import { mfaApi } from '../../api/mfa.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import Input from '../../components/ui/input.jsx';
import StatusNotice from '../../components/ui/status-notice.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { formatDay, t } from '../../i18n/locale.js';
import MfaCodeInput, { isCompleteCode } from './MfaCodeInput.jsx';
import QrCode from './QrCode.jsx';

function PasswordField({ value, onChange, disabled }) {
  return (
    <label className="field" htmlFor="mfa-password">
      <span>{t('Mật khẩu hiện tại')}</span>
      <Input id="mfa-password" name="password" type="password" autoComplete="current-password" value={value} onChange={(event) => onChange(event.target.value)} required disabled={disabled} />
    </label>
  );
}

function RecoveryCodes({ codes, onDone }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([`LearnLoop\n\n${text}\n`], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'learnloop-recovery-codes.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return (
    <div className="grid gap-4">
      <p className="m-0 text-sm">{t('Mỗi mã dùng được một lần khi bạn mất điện thoại. LearnLoop không hiện lại các mã này.')}</p>
      <ul className="m-0 grid list-none grid-cols-1 gap-2 rounded-xl bg-subtle p-4 font-mono text-sm sm:grid-cols-2">{codes.map((code) => <li key={code}>{code}</li>)}</ul>
      <div className="button-row">
        <Button variant="secondary" onClick={copy}><Copy size={16} aria-hidden="true" /> {copied ? t('Đã sao chép') : t('Sao chép')}</Button>
        <Button variant="secondary" onClick={download}><Download size={16} aria-hidden="true" /> {t('Tải tệp')}</Button>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> <span>{t('Tôi đã cất các mã này ở nơi an toàn.')}</span></label>
      <div className="button-row justify-end"><Button disabled={!saved} onClick={onDone}>{t('Hoàn tất')}</Button></div>
    </div>
  );
}

const TITLES = Object.freeze({
  setup: t('Bật xác thực hai bước'),
  disable: t('Tắt xác thực hai bước?'),
  renew: t('Tạo mã khôi phục mới'),
});

/** One dialog walks through a change: password, then the app, then the recovery codes. */
function MfaDialog({ mode, onClose, onChanged }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const askCode = mode === 'disable' || setup;
  const ready = setup ? isCompleteCode(code) : password.length > 0 && (mode !== 'disable' || isCompleteCode(code) || isCompleteCode(code, true));

  async function submit(event) {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    try {
      if (setup) { setCodes((await mfaApi.confirm(code)).recoveryCodes); onChanged(); }
      else if (mode === 'setup') { setSetup(await mfaApi.setup(password)); setPassword(''); }
      else if (mode === 'renew') { setCodes((await mfaApi.renewRecoveryCodes(password)).recoveryCodes); onChanged(); }
      else { await mfaApi.disable({ password, code }); onChanged(); onClose(); }
    } catch (requestError) {
      setError(requestError);
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open closeOnBackdrop={!codes} title={codes ? t('Lưu mã khôi phục') : TITLES[mode]} onClose={() => { if (!busy) onClose(); }}>
      {codes ? <RecoveryCodes codes={codes} onDone={onClose} /> : (
        <form className="grid gap-4" onSubmit={submit} aria-busy={busy}>
          <CanonicalErrorAlert error={error} />
          {setup ? (
            <>
              <p className="m-0 text-sm">{t('Mở ứng dụng xác thực (Google Authenticator, Microsoft Authenticator, 1Password…), quét mã QR, rồi nhập mã 6 số ứng dụng hiện ra.')}</p>
              <div className="flex flex-wrap items-center gap-4">
                <QrCode text={setup.otpauthUri} label={t('Mã QR để thêm LearnLoop vào ứng dụng xác thực')} />
                <p className="m-0 min-w-0 max-w-full flex-1 text-sm">{t('Không quét được? Nhập khóa này vào ứng dụng:')}<code className="mt-1 block break-all rounded-lg bg-subtle p-2">{setup.setupKey.match(/.{1,4}/gu).join(' ')}</code></p>
              </div>
            </>
          ) : (
            <>
              {mode === 'disable' && <p className="m-0 text-sm">{t('Tài khoản sẽ chỉ còn được bảo vệ bằng mật khẩu.')}</p>}
              {mode === 'renew' && <p className="m-0 text-sm">{t('Các mã khôi phục cũ sẽ không dùng được nữa.')}</p>}
              <PasswordField value={password} onChange={setPassword} disabled={busy} />
            </>
          )}
          {askCode && <MfaCodeInput id="mfa-code" value={code} onChange={setCode} disabled={busy} autoFocus={Boolean(setup)} />}
          {mode === 'disable' && <p className="fine-print m-0">{t('Bạn cũng nhập được một mã khôi phục vào ô này.')}</p>}
          <div className="button-row justify-end">
            <Button variant="secondary" disabled={busy} onClick={onClose}>{t('Hủy')}</Button>
            <Button type="submit" variant={mode === 'disable' ? 'danger' : 'primary'} disabled={busy || !ready}>{busy ? t('Đang kiểm tra…') : mode === 'disable' ? t('Tắt xác thực hai bước') : setup ? t('Xác nhận mã') : t('Tiếp tục')}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export default function MfaSection() {
  const { syncContexts } = useAuth();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [mode, setMode] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try { setStatus(await mfaApi.status()); } catch (requestError) { setError(requestError); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function changed() {
    void load();
    void syncContexts();
  }

  return (
    <section id="two-step" className="mt-6 scroll-mt-24 border-t border-hairline pt-6" aria-labelledby="mfa-title">
      <h2 id="mfa-title" className="mt-0">{t('Xác thực hai bước')}</h2>
      <p className="muted-copy mb-4 mt-1 text-sm">{t('Khi đăng nhập, ngoài mật khẩu bạn nhập thêm mã 6 số từ ứng dụng trên điện thoại. Người biết mật khẩu của bạn vẫn không vào được.')}</p>
      <CanonicalErrorAlert error={error} onRetry={load} />
      {!status && !error && <SkeletonCardList count={1} />}
      {status?.enabled && (
        <div className="grid gap-3">
          <p className="m-0 flex items-center gap-2 text-sm font-semibold text-success"><ShieldCheck size={18} aria-hidden="true" /> {t('Đang bật từ ngày {date}', { date: formatDay(status.enabledAt) })}</p>
          {status.recoveryCodesLeft <= 3 && <StatusNotice variant="warning">{t('Bạn còn {count} mã khôi phục. Hãy tạo bộ mã mới.', { count: status.recoveryCodesLeft })}</StatusNotice>}
          <div className="button-row">
            <Button variant="secondary" onClick={() => setMode('renew')}>{t('Tạo mã khôi phục mới')}</Button>
            {status.required
              ? <p className="fine-print m-0 self-center">{t('Vai trò quản trị của bạn bắt buộc bật xác thực hai bước.')}</p>
              : <Button variant="danger" onClick={() => setMode('disable')}>{t('Tắt xác thực hai bước')}</Button>}
          </div>
        </div>
      )}
      {status && !status.enabled && (
        <div className="grid gap-3">
          {status.required && <StatusNotice variant="warning">{t('Vai trò quản trị của bạn bắt buộc bật xác thực hai bước. Các trang quản trị nền tảng chỉ mở sau khi bạn bật.')}</StatusNotice>}
          <div><Button onClick={() => setMode('setup')}>{t('Bật xác thực hai bước')}</Button></div>
        </div>
      )}
      {mode && <MfaDialog mode={mode} onClose={() => setMode(null)} onChanged={changed} />}
    </section>
  );
}
