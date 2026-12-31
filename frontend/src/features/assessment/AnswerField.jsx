import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import FileField from '../../components/ui/file-field.jsx';
import Input from '../../components/ui/input.jsx';
import { FileDownload } from '../../components/ui/stored-file.jsx';
import { t } from '../../i18n/locale.js';

function FileAnswer({ item, onChange, upload, disabled }) {
  const [url, setUrl] = useState(item.answer?.url ?? '');
  const [problem, setProblem] = useState(null);
  function leaveUrl() {
    const value = url.trim();
    if (value === (item.answer?.url ?? '')) return;
    if (value && !/^https?:\/\/[^\s]+\.[^\s]+/iu.test(value)) { setProblem(t('Liên kết phải bắt đầu bằng http:// hoặc https://')); return; }
    setProblem(null);
    onChange(value ? { url: value } : null, { file: null });
  }
  return (
    <div className="grid gap-3">
      <FileField label={t('Tệp bài làm')} upload={upload} value={item.file} disabled={disabled} onChange={(file) => { setUrl(''); setProblem(null); onChange(file ? { fileId: file.fileId } : null, { file }); }} />
      {!item.file && (
        <label className="field">
          <span>{t('Hoặc dán liên kết tới bài làm')}</span>
          <Input name={`link_${item.id}`} type="url" maxLength={500} placeholder="https://" value={url} disabled={disabled} aria-invalid={Boolean(problem) || undefined} onChange={(event) => setUrl(event.target.value)} onBlur={leaveUrl} />
          {problem && <small className="field-error" role="alert">{problem}</small>}
        </label>
      )}
    </div>
  );
}

/** Where a learner answers. `onChange(answer, extra)`: extra carries the file that was just sent. */
export default function AnswerField({ item, labelId, onChange, upload = null, disabled = false }) {
  if (item.type === 'single' || item.type === 'multiple') {
    const chosen = [].concat(item.answer ?? []);
    return (
      <div className="quiz-options" role={item.type === 'single' ? 'radiogroup' : 'group'} aria-labelledby={labelId}>
        {item.options.map((option) => {
          const selected = chosen.includes(option.id);
          return (
            <label key={option.id} className={`quiz-option ${selected ? 'is-selected' : ''}`}>
              <input
                type={item.type === 'single' ? 'radio' : 'checkbox'} name={`answer-${item.id}`} value={option.id} checked={selected} disabled={disabled}
                onChange={() => onChange(item.type === 'single' ? option.id : selected ? chosen.filter((id) => id !== option.id) : [...chosen, option.id])}
              />
              <span className="min-w-0 break-words">{option.text}</span>
            </label>
          );
        })}
      </div>
    );
  }
  if (item.type === 'file') return <FileAnswer item={item} onChange={onChange} upload={upload} disabled={disabled} />;
  const shared = { name: `answer-${item.id}`, 'aria-labelledby': labelId, value: item.answer ?? '', disabled, onChange: (event) => onChange(event.target.value) };
  return item.type === 'essay' ? (
    <div className="field"><textarea rows={8} maxLength={20_000} {...shared} /><small className="tabular-nums">{t('{count}/20000 ký tự', { count: (item.answer ?? '').length })}</small></div>
  ) : <Input maxLength={500} autoComplete="off" {...shared} />;
}

/** The answer as it was handed in; the right answer is marked when the server sent it. */
export function GivenAnswer({ item }) {
  if (item.options) {
    const chosen = [].concat(item.answer ?? []);
    return (
      <ul className="grid list-none gap-2 p-0">
        {item.options.map((option) => {
          const right = item.correct?.includes(option.id);
          const selected = chosen.includes(option.id);
          return (
            <li key={option.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${selected ? 'border-teal-700 bg-subtle' : 'border-hairline'}`}>
              <span className="min-w-0 break-words">{option.text}</span>
              <span className="flex flex-wrap gap-1">
                {selected && <span className="status-pill">{t('Đã chọn')}</span>}
                {right && <span className="status-pill status-verified_active">{t('Đáp án đúng')}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    );
  }
  if (item.file) return <FileDownload file={item.file} />;
  if (item.answer?.url) return <a className="ll-inline-action-link inline-flex min-h-11 items-center gap-2 break-all" href={item.answer.url} target="_blank" rel="noopener noreferrer">{item.answer.url} <ExternalLink size={14} aria-hidden="true" /></a>;
  return (
    <>
      {item.answer ? <p className="whitespace-pre-wrap break-words rounded-xl bg-subtle p-3">{item.answer}</p> : <p className="text-sm text-muted">{t('Không có câu trả lời.')}</p>}
      {item.accepted && <p className="mt-2 text-sm"><strong>{t('Câu trả lời được chấp nhận:')}</strong> {item.accepted.join('; ')}</p>}
    </>
  );
}
