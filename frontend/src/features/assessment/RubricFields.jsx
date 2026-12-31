import { Plus, Trash2 } from 'lucide-react';
import Button from '../../components/ui/button.jsx';
import Input from '../../components/ui/input.jsx';
import { t } from '../../i18n/locale.js';
import { formatNumber, newCriterion, newId, rubricPoints } from './assessment-model.js';

/** Criteria and their levels. The best level of every criterion adds up to the worth of the question. */
export default function RubricFields({ value, onChange, disabled = false }) {
  const setCriterion = (index, patch) => onChange({ ...value, criteria: value.criteria.map((item, at) => (at === index ? { ...item, ...patch } : item)) });
  const setLevel = (index, levelIndex, patch) => setCriterion(index, { levels: value.criteria[index].levels.map((item, at) => (at === levelIndex ? { ...item, ...patch } : item)) });
  return (
    <div className="grid gap-4">
      <label className="field">
        <span>{t('Tên bộ tiêu chí')}</span>
        <Input name="rubric_title" maxLength={160} value={value.title} disabled={disabled} onChange={(event) => onChange({ ...value, title: event.target.value })} />
      </label>
      {value.criteria.map((criterion, index) => (
        <fieldset key={criterion.id} className="min-w-0 rounded-xl border border-hairline p-3" disabled={disabled}>
          <legend className="px-1 text-sm font-semibold">{t('Tiêu chí {number}', { number: index + 1 })}</legend>
          <div className="flex items-end gap-2">
            <label className="field min-w-0 flex-1">
              <span>{t('Tên tiêu chí')}</span>
              <Input name={`criterion_${criterion.id}`} maxLength={160} value={criterion.name} onChange={(event) => setCriterion(index, { name: event.target.value })} />
            </label>
            {value.criteria.length > 1 && (
              <button type="button" className="ll-icon-button" aria-label={t('Xóa tiêu chí {number}', { number: index + 1 })} title={t('Xóa tiêu chí {number}', { number: index + 1 })} onClick={() => onChange({ ...value, criteria: value.criteria.filter((_item, at) => at !== index) })}><Trash2 size={18} aria-hidden="true" /></button>
            )}
          </div>
          <ul className="mt-3 grid list-none gap-2 p-0">
            {criterion.levels.map((level, levelIndex) => (
              <li key={level.id} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-end gap-2">
                <label className="field"><span>{t('Mức {number}', { number: levelIndex + 1 })}</span><Input name={`level_${level.id}`} maxLength={80} value={level.label} onChange={(event) => setLevel(index, levelIndex, { label: event.target.value })} /></label>
                <label className="field"><span>{t('Điểm')}</span><Input name={`level_points_${level.id}`} type="number" min={0} max={100} step={0.25} value={level.points} onChange={(event) => setLevel(index, levelIndex, { points: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
                <button type="button" className="ll-icon-button" disabled={criterion.levels.length <= 2} aria-label={t('Xóa mức {number}', { number: levelIndex + 1 })} title={t('Xóa mức {number}', { number: levelIndex + 1 })} onClick={() => setCriterion(index, { levels: criterion.levels.filter((_item, at) => at !== levelIndex) })}><Trash2 size={16} aria-hidden="true" /></button>
                <label className="field col-span-full"><span className="sr-only">{t('Mô tả mức {number}', { number: levelIndex + 1 })}</span><Input name={`level_description_${level.id}`} maxLength={500} placeholder={t('Mô tả: bài ở mức này trông như thế nào? (không bắt buộc)')} value={level.description ?? ''} onChange={(event) => setLevel(index, levelIndex, { description: event.target.value })} /></label>
              </li>
            ))}
          </ul>
          {criterion.levels.length < 6 && <button type="button" className="text-button mt-2 inline-flex min-h-11 items-center gap-1" onClick={() => setCriterion(index, { levels: [...criterion.levels, { id: newId(), label: '', description: '', points: 0 }] })}><Plus size={16} aria-hidden="true" /> {t('Thêm mức')}</button>}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {value.criteria.length < 10 && <Button variant="secondary" disabled={disabled} onClick={() => onChange({ ...value, criteria: [...value.criteria, newCriterion()] })}><Plus size={16} aria-hidden="true" /> {t('Thêm tiêu chí')}</Button>}
        <span className="text-sm text-muted">{t('Tổng tối đa: {points} điểm', { points: formatNumber(rubricPoints(value)) })}</span>
      </div>
    </div>
  );
}

/** Numbers left empty while typing are sent as zero, so that the server can name what is missing. */
export const cleanRubric = (rubric) => rubric && ({ title: rubric.title, criteria: rubric.criteria.map(({ id, name, description, levels }) => ({ id, name, description: description || null, levels: levels.map((level) => ({ id: level.id, label: level.label, description: level.description || null, points: Number(level.points) || 0 })) })) });
