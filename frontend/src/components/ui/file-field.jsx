import { useEffect, useId, useRef, useState } from 'react';
import { FileText, Image as ImageIcon, Upload, X } from 'lucide-react';
import { filesApi } from '../../api/files.js';
import CanonicalErrorAlert from '../CanonicalErrorAlert.jsx';
import { t } from '../../i18n/locale.js';
import { acceptOf, fileProblem, formatFileSize, limitText } from './file-rules.js';

const BOTH = Object.freeze(['image', 'pdf']);

/**
 * Chooses a file and sends it at once. `value` is what the server answered; the form then sends its id.
 * `upload(file, { signal, onProgress })` is given for files that go to an address of their own.
 */
export default function FileField({ label, purpose = null, upload = null, kinds = BOTH, value, onChange, onBusy = null, disabled = false, error: fieldError = null, required = false }) {
  const id = useId();
  const input = useRef(null);
  const running = useRef(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [over, setOver] = useState(false);

  useEffect(() => () => running.current?.abort(), []);

  async function send(file) {
    if (!file || running.current) return;
    const problem = fileProblem(file, kinds);
    setError(problem);
    if (problem) return;
    const controller = new AbortController();
    running.current = controller;
    setProgress(0);
    onBusy?.(true);
    try {
      const options = { signal: controller.signal, onProgress: setProgress };
      onChange(await (upload ? upload(file, options) : filesApi.upload(purpose, file, options)));
    } catch (requestError) {
      if (!controller.signal.aborted) setError(requestError);
    } finally {
      running.current = null;
      setProgress(null);
      onBusy?.(false);
      if (input.current) input.current.value = '';
    }
  }

  const sending = progress !== null;
  const Icon = value?.mediaType === 'application/pdf' ? FileText : ImageIcon;
  return (
    <div className="field">
      <span id={`${id}-label`}>{label}</span>
      {value && !sending ? (
        <div className="flex min-h-11 items-center gap-3 rounded-xl border border-hairline bg-subtle px-3 py-2">
          <Icon size={18} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 flex-1 break-words text-sm">{value.name} <span className="text-muted">({formatFileSize(value.byteSize)})</span></span>
          <button type="button" className="text-button inline-flex min-h-11 items-center gap-1" disabled={disabled} onClick={() => { onChange(null); setError(null); }}>
            <X size={16} aria-hidden="true" /> {t('Bỏ tệp')}
          </button>
        </div>
      ) : (
        <div
          className={`rounded-xl border border-dashed p-4 text-center text-sm ${over ? 'border-teal-700 bg-subtle' : 'border-border'}`}
          onDragOver={(event) => { event.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => { event.preventDefault(); setOver(false); if (!disabled) void send(event.dataTransfer.files[0]); }}
        >
          <input ref={input} id={id} type="file" className="sr-only" accept={acceptOf(kinds)} required={required} disabled={disabled || sending} aria-labelledby={`${id}-label ${id}-button`} aria-invalid={Boolean(fieldError || error) || undefined} aria-describedby={`${id}-help`} onChange={(event) => { void send(event.target.files[0]); }} />
          {sending ? (
            <div className="grid gap-2">
              <progress className="ll-meter" max={100} value={progress} aria-label={t('Đang tải tệp lên')} />
              <span role="status">{progress < 100 ? t('Đang tải lên {value}%', { value: progress }) : t('Đang kiểm tra tệp…')}</span>
              <button type="button" className="text-button mx-auto" onClick={() => running.current?.abort()}>{t('Hủy tải lên')}</button>
            </div>
          ) : (
            <label id={`${id}-button`} htmlFor={id} className="button button-secondary inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border px-4 py-2.5 font-semibold">
              <Upload size={16} aria-hidden="true" /> {t('Chọn tệp')}
            </label>
          )}
        </div>
      )}
      <small id={`${id}-help`}>{limitText(kinds)}</small>
      {fieldError && <small className="field-error">{fieldError}</small>}
      <CanonicalErrorAlert error={error} />
    </div>
  );
}
