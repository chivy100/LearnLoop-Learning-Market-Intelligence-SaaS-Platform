import { useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider.jsx';
import { firstInvalidField, getValidationSummary, validateLoginForm } from '../auth/form-validation.js';
import CanonicalErrorAlert from '../components/CanonicalErrorAlert.jsx';
import StatusNotice from '../components/ui/status-notice.jsx';
import { FieldValidationMessage, FormValidationSummary } from '../components/FormValidationMessages.jsx';
import { safeInternalDestination } from '../auth/safe-destination.js';
import Button from '../components/ui/button.jsx';
import Input from '../components/ui/input.jsx';
import { Card } from '../components/ui/card.jsx';
import MfaCodeInput, { isCompleteCode } from '../features/account/MfaCodeInput.jsx';
import { t } from '../i18n/locale.js';

export default function LoginPage() {
  const { login, loginMfa, status, message, retrySessionRecovery } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const submitting = useRef(false);
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);

  if (status === 'authenticated') return <Navigate to="/app" replace />;
  if (status === 'suspended') return <Navigate to="/account-suspended" replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current) return;
    setError(null);
    const errors = validateLoginForm({ email, password });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const first = firstInvalidField(errors, ['email', 'password']);
      if (first) event.currentTarget.elements[first]?.focus();
      return;
    }
    setFieldErrors({});
    submitting.current = true;
    setBusy(true);
    try {
      const result = await login({ email: email.trim(), password });
      if (result.mfaRequired) { setChallenge(result.challengeToken); setPassword(''); setCode(''); return; }
      const destination = safeInternalDestination(location.state?.from);
      navigate(destination, { replace: true });
    } catch (submitError) {
      if (submitError?.response?.status === 403 && submitError?.response?.data?.error?.code === 'ACCOUNT_SUSPENDED') {
        navigate('/account-suspended', { replace: true });
        return;
      }
      setError(submitError);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function startAgain(nextError = null) {
    setChallenge(null);
    setCode('');
    setRecovery(false);
    setError(nextError);
  }

  async function handleCode(event) {
    event.preventDefault();
    if (submitting.current || !isCompleteCode(code, recovery)) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      await loginMfa({ challengeToken: challenge, code: recovery ? code.trim() : code.replace(/\s/gu, '') });
      navigate(safeInternalDestination(location.state?.from), { replace: true });
    } catch (submitError) {
      if (submitError?.response?.data?.error?.code === 'MFA_CHALLENGE_EXPIRED') startAgain(submitError);
      else { setError(submitError); setCode(''); }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <Card className="auth-card" aria-labelledby="login-code-title">
        <p className="eyebrow">{t('Xác thực hai bước')}</p>
        <h1 id="login-code-title" className="font-editorial">{t('Nhập mã xác thực')}</h1>
        <p className="muted-copy text-sm">{recovery ? t('Nhập một trong các mã khôi phục bạn đã lưu. Mỗi mã chỉ dùng được một lần.') : t('Mở ứng dụng xác thực trên điện thoại và nhập mã của LearnLoop.')}</p>
        <CanonicalErrorAlert error={error} />
        <form onSubmit={handleCode} noValidate aria-busy={busy}>
          <MfaCodeInput key={String(recovery)} id="login-code" value={code} onChange={(value) => { setCode(value); setError(null); }} recovery={recovery} disabled={busy} autoFocus />
          <Button type="submit" disabled={busy || !isCompleteCode(code, recovery)} className="button-wide">{busy ? t('Đang kiểm tra…') : t('Đăng nhập')}</Button>
        </form>
        <div className="auth-links">
          <button type="button" className="text-button" onClick={() => { setRecovery((value) => !value); setCode(''); setError(null); }}>{recovery ? t('Dùng ứng dụng xác thực') : t('Dùng mã khôi phục')}</button>
          <button type="button" className="text-button" onClick={() => startAgain()}>{t('Đăng nhập lại từ đầu')}</button>
        </div>
        <p className="fine-print">{t('Mất cả điện thoại và mã khôi phục? Hãy liên hệ quản trị viên nền tảng.')}</p>
      </Card>
    );
  }

  return (
    <Card className="auth-card" aria-labelledby="login-title">
      <p className="eyebrow">{t('Chào mừng trở lại')}</p>
      <h1 id="login-title" className="font-editorial">{t('Đăng nhập LearnLoop')}</h1>
      <p className="muted-copy text-sm">{t('Sử dụng email gắn với tài khoản LearnLoop của bạn.')}</p>
      {message && (
        status === 'recovery' || /phiên đăng nhập|kết nối|làm mới|session|connect|refresh/iu.test(message) ? (
          <StatusNotice variant="warning" title={t('Chưa thể kiểm tra phiên làm việc')}>
            <span>{message}</span>
            {status === 'recovery' && typeof retrySessionRecovery === 'function' && (
              <div className="mt-2">
                <Button type="button" variant="secondary" onClick={retrySessionRecovery}>
                  {t('Thử kiểm tra lại')}
                </Button>
              </div>
            )}
          </StatusNotice>
        ) : (
          <StatusNotice variant="info">{message}</StatusNotice>
        )
      )}
      <CanonicalErrorAlert error={error} message={typeof error === 'string' ? error : undefined} />
      <form onSubmit={handleSubmit} noValidate aria-busy={busy}>
        <FormValidationSummary message={getValidationSummary(fieldErrors)} errors={fieldErrors} id="login-validation-summary" />
        <label className="field" htmlFor="login-email">
          <span>Email</span>
          <Input
            id="login-email"
            name="email"
            autoComplete="username"
            type="email"
            placeholder={t('ban@vi-du.vn')}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
              if (Object.keys(fieldErrors).length) setFieldErrors(validateLoginForm({ email: event.target.value, password }));
            }}
            required
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
          />
          <FieldValidationMessage id="login-email-error">{fieldErrors.email}</FieldValidationMessage>
        </label>
        <label className="field" htmlFor="login-password">
          <span>{t('Mật khẩu')}</span>
          <Input
            id="login-password"
            name="password"
            autoComplete="current-password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
              if (Object.keys(fieldErrors).length) setFieldErrors(validateLoginForm({ email, password: event.target.value }));
            }}
            required
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
          />
          <FieldValidationMessage id="login-password-error">{fieldErrors.password}</FieldValidationMessage>
        </label>
        <button
          className="text-button inline-flex items-center gap-2"
          type="button"
          aria-pressed={showPassword}
          onClick={() => setShowPassword((visible) => !visible)}
        >
          {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          {showPassword ? t('Ẩn mật khẩu') : t('Hiện mật khẩu')}
        </button>
        <Button type="submit" disabled={busy} className="button-wide">
          {busy ? t('Đang đăng nhập…') : t('Đăng nhập')}
        </Button>
      </form>
      <div className="auth-links">
        <Link to="/forgot-password">{t('Quên mật khẩu?')}</Link>
        <Link to="/register">{t('Tạo tài khoản mới')}</Link>
      </div>
      <p className="fine-print">
        {t('Chưa xác minh email?')} <Link to="/verify-email">{t('Tiếp tục xác minh email')}</Link>.
      </p>
    </Card>
  );
}
