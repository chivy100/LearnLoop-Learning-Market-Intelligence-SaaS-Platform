import Input from '../../components/ui/input.jsx';
import { t } from '../../i18n/locale.js';

/** The code from the authenticator app. Browsers and password managers know it by `one-time-code`. */
export default function MfaCodeInput({ id, value, onChange, recovery = false, disabled = false, autoFocus = false }) {
  return (
    <label className="field" htmlFor={id}>
      <span>{recovery ? t('Mã khôi phục') : t('Mã 6 số trong ứng dụng xác thực')}</span>
      <Input
        id={id}
        name={recovery ? 'recovery-code' : 'one-time-code'}
        type="text"
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete={recovery ? 'off' : 'one-time-code'}
        autoCapitalize={recovery ? 'characters' : undefined}
        spellCheck={false}
        maxLength={recovery ? 14 : 8}
        placeholder={recovery ? 'ABCDE-12345' : '123456'}
        className="font-mono tracking-widest"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
        disabled={disabled}
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={autoFocus}
      />
    </label>
  );
}

export const isCompleteCode = (value, recovery = false) => (recovery ? value.replace(/[^a-z0-9]/giu, '').length === 10 : /^\d{6}$/u.test(value.replace(/\s/gu, '')));
