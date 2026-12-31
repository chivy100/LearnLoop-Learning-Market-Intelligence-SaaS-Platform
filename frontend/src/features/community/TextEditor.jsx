import { useRef, useState } from 'react';
import { Bold, Code, Eye, Italic, Link2, List, PenLine } from 'lucide-react';
import { t } from '../../i18n/locale.js';
import RichText from './RichText.jsx';
import { prefixLines, wrapSelection } from './rich-text.js';

const TOOLS = [
  [Bold, t('Chữ đậm'), (value, from, to) => wrapSelection(value, from, to, '**', '**', t('chữ đậm'))],
  [Italic, t('Chữ nghiêng'), (value, from, to) => wrapSelection(value, from, to, '*', '*', t('chữ nghiêng'))],
  [List, t('Danh sách'), (value, from, to) => prefixLines(value, from, to, '- ')],
  [Code, t('Đoạn mã'), (value, from, to) => (value.slice(from, to).includes('\n')
    ? wrapSelection(value, from, to, '```\n', '\n```', '')
    : wrapSelection(value, from, to, '`', '`', t('mã')))],
  [Link2, t('Liên kết'), (value, from, to) => wrapSelection(value, from, to, '', '', 'https://')],
];

/** A text box with buttons for the few formats posts understand, and a preview of how it will read. */
export default function TextEditor({ label, name, value, onChange, maxLength, rows = 6, required = false }) {
  const box = useRef(null);
  const [preview, setPreview] = useState(false);
  const apply = (format) => {
    const area = box.current;
    const next = format(value, area.selectionStart, area.selectionEnd);
    if (next.value.length > maxLength) return;
    onChange(next.value);
    requestAnimationFrame(() => { area.focus(); area.setSelectionRange(next.start, next.end); });
  };
  return (
    <div className="field">
      <span><label htmlFor={name}>{label}</label></span>
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label={t('Định dạng')}>
        {TOOLS.map(([Icon, text, format]) => (
          <button key={text} type="button" className="ll-icon-button" title={text} aria-label={text} disabled={preview} onClick={() => apply(format)}><Icon size={16} aria-hidden="true" /></button>
        ))}
        <button type="button" className="text-button ml-auto inline-flex min-h-11 items-center gap-1.5" aria-pressed={preview} onClick={() => setPreview((shown) => !shown)}>
          {preview ? <PenLine size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
          {preview ? t('Viết tiếp') : t('Xem trước')}
        </button>
      </div>
      {preview
        ? <div className="min-h-24 rounded-xl border border-hairline bg-subtle p-3">{value.trim() ? <RichText text={value} /> : <p className="text-sm text-muted">{t('Chưa có nội dung để xem.')}</p>}</div>
        : null}
      {/* Kept in the page while previewing, so the form still checks it. */}
      <textarea ref={box} id={name} name={name} className={preview ? 'sr-only' : undefined} tabIndex={preview ? -1 : undefined} required={required} maxLength={maxLength} rows={rows} value={value} onChange={(event) => onChange(event.target.value)} />
      <small className="text-muted tabular-nums">{t('{length}/{max} ký tự', { length: value.length, max: maxLength })}</small>
    </div>
  );
}
