import { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import Input from '../../components/ui/input.jsx';
import { t } from '../../i18n/locale.js';
import { TYPE_LABELS, changeType, formatNumber, isChoice, isReviewed, newId, newRubric, rubricPoints } from './assessment-model.js';
import RubricFields, { cleanRubric } from './RubricFields.jsx';

function Options({ value, onChange }) {
  const group = useId();
  const mark = (id) => onChange({ correct: value.type === 'single' ? [id] : value.correct.includes(id) ? value.correct.filter((item) => item !== id) : [...value.correct, id] });
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-medium">{value.type === 'single' ? t('Đáp án (đánh dấu một đáp án đúng)') : t('Đáp án (đánh dấu mọi đáp án đúng)')}</legend>
      <ul className="grid list-none gap-2 p-0">
        {value.options.map((option, index) => (
          <li key={option.id} className="flex items-center gap-2">
            <label className="grid size-11 shrink-0 cursor-pointer place-items-center">
              <span className="sr-only">{t('Đáp án {number} là đáp án đúng', { number: index + 1 })}</span>
              <input type={value.type === 'single' ? 'radio' : 'checkbox'} className="size-5 accent-teal-700" name={`${group}-correct`} checked={value.correct.includes(option.id)} onChange={() => mark(option.id)} />
            </label>
            <Input name={`option_${option.id}`} maxLength={500} aria-label={t('Nội dung đáp án {number}', { number: index + 1 })} placeholder={t('Đáp án {number}', { number: index + 1 })} value={option.text} onChange={(event) => onChange({ options: value.options.map((item) => (item.id === option.id ? { ...item, text: event.target.value } : item)) })} />
            <button type="button" className="ll-icon-button" disabled={value.options.length <= 2} aria-label={t('Xóa đáp án {number}', { number: index + 1 })} title={t('Xóa đáp án {number}', { number: index + 1 })} onClick={() => onChange({ options: value.options.filter((item) => item.id !== option.id), correct: value.correct.filter((item) => item !== option.id) })}><Trash2 size={16} aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
      {value.options.length < 10 && <button type="button" className="text-button mt-1 inline-flex min-h-11 items-center gap-1" onClick={() => onChange({ options: [...value.options, { id: newId(), text: '' }] })}><Plus size={16} aria-hidden="true" /> {t('Thêm đáp án')}</button>}
    </fieldset>
  );
}

/** One question, in an assessment (`withScore`) or in the question bank. */
export default function QuestionFields({ value, onChange, withScore = false, rubrics = [], onlySingle = false }) {
  const change = (patch) => onChange({ ...value, ...patch });
  const reviewed = isReviewed(value.type);
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <label className="field">
          <span>{t('Loại câu hỏi')}</span>
          <select name="question_type" value={value.type} onChange={(event) => onChange(changeType(value, event.target.value))}>
            {Object.entries(TYPE_LABELS).filter(([type]) => !onlySingle || type === 'single' || type === value.type).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
          </select>
        </label>
        {withScore && !value.rubric && (
          <label className="field"><span>{t('Điểm')}</span><Input name="question_points" type="number" min={0} max={100} step={0.25} value={value.points} onChange={(event) => change({ points: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
        )}
        {withScore && value.rubric && <p className="self-end pb-3 text-sm text-muted">{t('{points} điểm theo tiêu chí', { points: formatNumber(rubricPoints(value.rubric)) })}</p>}
      </div>
      <label className="field">
        <span>{t('Nội dung câu hỏi')}</span>
        <textarea name="question_prompt" rows={3} maxLength={2000} value={value.prompt} onChange={(event) => change({ prompt: event.target.value })} />
      </label>
      {isChoice(value.type) && <Options value={value} onChange={change} />}
      {value.type === 'short_answer' && (
        <label className="field">
          <span>{t('Các câu trả lời được chấp nhận')}</span>
          <textarea name="question_accepted" rows={3} value={(value.accepted ?? []).join('\n')} onChange={(event) => change({ accepted: event.target.value.split('\n').slice(0, 20).map((line) => line.slice(0, 500)) })} />
          <small>{t('Mỗi dòng một cách trả lời. Không phân biệt chữ hoa, chữ thường và khoảng trắng thừa.')}</small>
        </label>
      )}
      {reviewed && withScore && (
        <div className="grid gap-3">
          <label className="field">
            <span>{t('Cách chấm')}</span>
            <select
              name="question_rubric"
              value={value.rubric ? 'own' : ''}
              onChange={(event) => {
                const chosen = event.target.value;
                if (chosen === '') change({ rubric: null, points: Number(value.points) || 1 });
                else if (chosen === 'new') change({ rubric: newRubric() });
                else if (chosen !== 'own') { const { title, criteria } = rubrics.find((item) => item.id === chosen); change({ rubric: { title, criteria } }); }
              }}
            >
              <option value="">{t('Người chấm tự cho điểm')}</option>
              {value.rubric && <option value="own">{t('Theo bộ tiêu chí bên dưới')}</option>}
              <option value="new">{t('Tạo bộ tiêu chí mới')}</option>
              {rubrics.map((item) => <option key={item.id} value={item.id}>{t('Dùng bộ tiêu chí: {title}', { title: item.title })}</option>)}
            </select>
            <small>{t('Loại câu này cần người chấm đọc bài.')}</small>
          </label>
          {value.rubric && <RubricFields value={value.rubric} onChange={(rubric) => change({ rubric })} />}
        </div>
      )}
      <label className="field">
        <span>{t('Giải thích đáp án (không bắt buộc)')}</span>
        <textarea name="question_explanation" rows={2} maxLength={1000} value={value.explanation ?? ''} onChange={(event) => change({ explanation: event.target.value })} />
        <small>{t('Người học chỉ thấy phần này khi được xem đáp án.')}</small>
      </label>
    </div>
  );
}

/** What is sent to the server for one question. */
export function cleanQuestion({ type, prompt, options, correct, accepted, explanation }) {
  return { type, prompt, explanation: explanation || null, options: isChoice(type) ? options.map(({ id, text }) => ({ id, text })) : null, correct: isChoice(type) ? correct : null, accepted: type === 'short_answer' ? accepted : null };
}
export const cleanContent = (content) => ({
  instructions: content.instructions || null, passPct: Number(content.passPct) || 1, timeLimitMinutes: content.timeLimitMinutes ? Number(content.timeLimitMinutes) : null, showAnswers: content.showAnswers,
  items: content.items.map((item) => ({ ...cleanQuestion(item), id: item.id, points: item.rubric ? 0 : Number(item.points) || 0, rubric: cleanRubric(item.rubric) ?? null })),
});
