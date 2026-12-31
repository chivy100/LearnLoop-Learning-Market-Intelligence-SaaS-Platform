import { useState } from 'react';
import { resetPlatformUserMfa } from '../../api/platform-admin.js';
import Button from '../../components/ui/button.jsx';
import Input from '../../components/ui/input.jsx';
import Toast from '../../components/ui/toast.jsx';
import { t } from '../../i18n/locale.js';
import ActionDialog from '../community/ActionDialog.jsx';

/** For a person who lost both the phone and the recovery codes, after they proved who they are. */
export default function ResetMfaPanel({ user }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');

  function close() {
    setOpen(false);
    setPassword('');
  }

  return (
    <div className="rounded-xl border border-hairline bg-surface p-4">
      <h3 className="text-base font-semibold">{t('Đặt lại xác thực hai bước')}</h3>
      <p className="mt-1 text-sm text-muted">{t('Dùng khi người này mất cả điện thoại và mã khôi phục. Hãy xác minh đúng người trước khi làm.')}</p>
      {notice && <Toast onDismiss={() => setNotice('')}>{notice}</Toast>}
      <Button className="mt-3" variant="secondary" onClick={() => setOpen(true)}>{t('Đặt lại')}</Button>
      {open && (
        <ActionDialog
          danger
          title={t('Đặt lại xác thực hai bước?')}
          description={t('{name} sẽ bị đăng xuất khỏi mọi thiết bị và đăng nhập lại chỉ bằng mật khẩu.', { name: user.displayName })}
          confirmLabel={t('Đặt lại')}
          ready={Boolean(reason.trim() && password)}
          onConfirm={async () => {
            await resetPlatformUserMfa(user.userPublicId, { reason: reason.trim(), stepUpPassword: password });
            setReason('');
            setNotice(t('Đã đặt lại xác thực hai bước.'));
            close();
          }}
          onClose={close}
        >
          <label className="field"><span>{t('Lý do')}</span><Input name="mfa_reset_reason" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} required /></label>
          <label className="field"><span>{t('Mật khẩu của bạn')}</span><Input name="mfa_reset_password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
        </ActionDialog>
      )}
    </div>
  );
}
