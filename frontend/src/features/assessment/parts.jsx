import { useEffect, useState } from 'react';
import { getCanonicalSkills } from '../../api/taxonomy.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import { t } from '../../i18n/locale.js';
import { PROBLEM_LABELS, toneOf } from './assessment-model.js';

export function StatusPill({ status, labels }) {
  return <span className={`status-pill ${toneOf(status)}`}>{labels[status] ?? status}</span>;
}

/** Short label and value pairs about one thing. */
export function Facts({ items }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {items.filter(Boolean).map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-xl bg-subtle px-3 py-2">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="m-0 break-words text-sm font-semibold text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ConfirmDialog({ open, title, description, confirmLabel, busy, error, onConfirm, onClose, danger = false, children = null }) {
  return (
    <Dialog
      open={open}
      title={title}
      description={description}
      onClose={() => { if (!busy) onClose(); }}
      footer={(
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>{t('Hủy')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={busy} onClick={onConfirm}>{busy ? t('Đang xử lý…') : confirmLabel}</Button>
        </>
      )}
    >
      {children}
      <CanonicalErrorAlert error={error} />
    </Dialog>
  );
}

/** Everything that stops publishing, with the number of the question it is about. */
export function ProblemList({ problems }) {
  const lines = [...new Set((problems ?? []).filter((problem) => PROBLEM_LABELS[problem.issue]).map((problem) => {
    const match = /^items\.(\d+)\./u.exec(problem.field ?? '');
    return match ? t('Câu {number}: {problem}', { number: Number(match[1]) + 1, problem: PROBLEM_LABELS[problem.issue] }) : PROBLEM_LABELS[problem.issue];
  }))];
  if (lines.length === 0) return null;
  return (
    <div className="rounded-xl border border-hairline bg-subtle p-3 text-sm">
      <p className="font-semibold">{t('Còn thiếu trước khi xuất bản:')}</p>
      <ul className="mt-1 list-disc pl-5">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
    </div>
  );
}

let skillsOnce = null;
/** The skill dictionary, fetched once while the app is open. An empty list leaves "no skill" choosable. */
export function useSkills() {
  const [skills, setSkills] = useState([]);
  useEffect(() => {
    let active = true;
    skillsOnce ??= getCanonicalSkills().catch(() => { skillsOnce = null; return []; });
    skillsOnce.then((list) => { if (active) setSkills(list); });
    return () => { active = false; };
  }, []);
  return skills;
}

export const skillName = (skills, code) => skills.find((skill) => skill.code === code)?.name ?? code;

export function SkillSelect({ skills, value, onChange, hint = null, required = false, disabled = false }) {
  return (
    <label className="field">
      <span>{t('Kỹ năng liên quan')}</span>
      <select name="assessment_skill" value={value ?? ''} required={required} disabled={disabled} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{t('Không gắn kỹ năng')}</option>
        {value && !skills.some((skill) => skill.code === value) && <option value={value}>{value}</option>}
        {skills.map((skill) => <option key={skill.code} value={skill.code}>{skill.name}</option>)}
      </select>
      {hint && <small>{hint}</small>}
    </label>
  );
}
