import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { createOrgAssessmentsApi } from '../../api/assessments.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Input from '../../components/ui/input.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useUnsavedWarning } from '../../components/use-unsaved-warning.js';
import { t } from '../../i18n/locale.js';
import { GivenAnswer } from './AnswerField.jsx';
import { ATTEMPT_STATUS, TYPE_LABELS, formatMoment, formatNumber, pathOf } from './assessment-model.js';
import { ConfirmDialog, Facts, StatusPill } from './parts.jsx';
import { useAction, useLoad } from './use-request.js';

const toForm = (attempt) => ({
  feedback: attempt.feedback ?? '',
  items: Object.fromEntries(attempt.items.map((item) => [item.id, { points: item.earned ?? '', rubricScores: item.rubricScores ?? {}, comment: item.comment ?? '' }])),
});

/** A person may give or change points for written work, files and short answers; choices are scored by the system. */
const graded = (item) => Boolean(item.rubric) || ['essay', 'file', 'short_answer'].includes(item.type);

function rubricTotal(rubric, scores) {
  let sum = 0;
  for (const criterion of rubric.criteria) {
    const level = criterion.levels.find((candidate) => candidate.id === scores[criterion.id]);
    if (!level) return null;
    sum += level.points;
  }
  return Math.round(sum * 100) / 100;
}
const pointsOf = (item, entry) => {
  if (item.rubric) return rubricTotal(item.rubric, entry.rubricScores);
  return entry.points === '' ? null : Number(entry.points);
};

function GradeFields({ item, entry, onChange, disabled, number }) {
  return (
    <div className="mt-4 grid gap-3 border-t border-hairline pt-4">
      {item.rubric ? item.rubric.criteria.map((criterion) => (
        <fieldset key={criterion.id} className="grid gap-1" disabled={disabled}>
          <legend className="mb-1 text-sm font-semibold">{criterion.name}</legend>
          {criterion.description && <p className="text-sm text-muted">{criterion.description}</p>}
          {criterion.levels.map((level) => (
            <label key={level.id} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" className="size-5 shrink-0 accent-teal-700" name={`rubric-${item.id}-${criterion.id}`} checked={entry.rubricScores[criterion.id] === level.id} onChange={() => onChange({ rubricScores: { ...entry.rubricScores, [criterion.id]: level.id } })} />
              <span className="min-w-0 break-words">{level.label} <span className="text-muted">({t('{points} điểm', { points: formatNumber(level.points) })})</span>{level.description && <span className="block text-muted">{level.description}</span>}</span>
            </label>
          ))}
        </fieldset>
      )) : graded(item) ? (
        <label className="field max-w-52">
          <span>{t('Điểm (tối đa {points})', { points: formatNumber(item.points) })}</span>
          <Input name={`points_${item.id}`} type="number" min={0} max={item.points} step="0.25" disabled={disabled} value={entry.points} onChange={(event) => onChange({ points: event.target.value })} />
        </label>
      ) : null}
      <label className="field">
        <span>{t('Nhận xét câu {number} (không bắt buộc)', { number })}</span>
        <textarea name={`comment_${item.id}`} rows={2} maxLength={2000} disabled={disabled} value={entry.comment} onChange={(event) => onChange({ comment: event.target.value })} />
      </label>
    </div>
  );
}

function Grader({ api, base, attempt }) {
  const navigate = useNavigate();
  const [data, setData] = useState(attempt);
  const [form, setForm] = useState(() => toForm(attempt));
  const [saved, setSaved] = useState(() => JSON.stringify(toForm(attempt)));
  const [confirm, setConfirm] = useState(null);
  const [notice, setNotice] = useState(null);
  const action = useAction();
  const dirty = JSON.stringify(form) !== saved;
  const locked = data.status === 'redo_requested' || data.answersRemoved;
  const corrected = data.status === 'returned';
  useUnsavedWarning(dirty);

  const setEntry = (id, patch) => setForm((current) => ({ ...current, items: { ...current.items, [id]: { ...current.items[id], ...patch } } }));
  const earned = data.items.map((item) => pointsOf(item, form.items[item.id]));
  const missing = earned.filter((value) => value === null).length;
  const total = data.items.reduce((sum, item) => sum + item.points, 0);
  const soFar = earned.reduce((sum, value) => sum + (value ?? 0), 0);

  // A score out of range is shown at its own box, before anything is asked or sent.
  const root = useRef(null);
  const scoresFit = () => {
    const wrong = root.current.querySelector('input[type="number"]:invalid');
    wrong?.reportValidity();
    return !wrong;
  };

  async function send(decision) {
    const next = await action.run(() => api.review(data.id, {
      revision: data.revision,
      decision,
      feedback: form.feedback.trim() || null,
      items: data.items.map((item) => {
        const entry = form.items[item.id];
        return {
          itemId: item.id,
          comment: entry.comment.trim() || null,
          ...(item.rubric ? { rubricScores: entry.rubricScores } : graded(item) && entry.points !== '' ? { points: Number(entry.points) } : {}),
        };
      }),
    }));
    setConfirm(null);
    if (!next) return;
    const value = toForm(next);
    setData(next);
    setForm(value);
    setSaved(JSON.stringify(value));
    setNotice(decision === 'save' ? t('Đã lưu tạm. Người học chưa thấy.') : decision === 'redo' ? t('Đã yêu cầu người học làm lại.') : t('Đã trả kết quả cho người học.'));
  }

  return (
    <div ref={root} className="grid gap-5 ll-enter">
      <PageHeader
        breadcrumbs={[{ label: t('Bài đánh giá'), to: `${base}?tab=reviews` }, { label: data.assignment.title, to: `${base}/assignments/${encodeURIComponent(data.assignment.id)}` }, { label: data.learnerName }]}
        title={data.learnerName}
        description={data.assignment.title}
        actions={<StatusPill status={data.status} labels={ATTEMPT_STATUS} />}
      />
      <Card className="content-card">
        <Facts items={[
          [t('Lần làm'), data.attemptNo],
          [t('Nộp lúc'), formatMoment(data.submittedAt)],
          data.isLate && [t('Đúng hạn'), t('Nộp muộn')],
          [t('Điểm đang chấm'), t('{earned}/{total} điểm', { earned: formatNumber(soFar), total: formatNumber(total) })],
        ]} />
      </Card>
      {data.answersRemoved && <p className="text-sm text-muted">{t('Tài khoản của người học đã đóng nên câu trả lời đã được xóa.')}</p>}

      {data.items.map((item, index) => (
        <Card key={item.id} className="content-card">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2>{t('Câu {number}', { number: index + 1 })} <span className="text-sm font-normal text-muted">· {TYPE_LABELS[item.type]}</span></h2>
            <span className="text-sm font-semibold tabular-nums">{earned[index] === null ? t('Chưa chấm / {points}', { points: formatNumber(item.points) }) : t('{earned}/{total} điểm', { earned: formatNumber(earned[index]), total: formatNumber(item.points) })}</span>
          </div>
          <p className="my-3 whitespace-pre-wrap break-words">{item.prompt}</p>
          <GivenAnswer item={item} />
          {item.explanation && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted"><strong>{t('Giải thích:')}</strong> {item.explanation}</p>}
          <GradeFields item={item} number={index + 1} entry={form.items[item.id]} disabled={locked || action.busy} onChange={(patch) => setEntry(item.id, patch)} />
        </Card>
      ))}

      <Card className="content-card grid gap-3">
        <label className="field">
          <span>{t('Nhận xét chung')}</span>
          <textarea name="review_feedback" rows={4} maxLength={4000} disabled={locked || action.busy} value={form.feedback} onChange={(event) => setForm({ ...form, feedback: event.target.value })} />
          <small>{t('Bắt buộc khi yêu cầu làm lại.')}</small>
        </label>
        <CanonicalErrorAlert error={action.error} />
        {!locked && missing > 0 && <p className="text-sm text-muted">{t('Còn {count} câu chưa có điểm.', { count: missing })}</p>}
        <div className="flex flex-wrap gap-2">
          {!locked && <Button disabled={action.busy || missing > 0 || (corrected && !dirty)} onClick={() => { if (scoresFit()) setConfirm('return'); }}>{corrected ? t('Cập nhật điểm') : t('Trả kết quả')}</Button>}
          {!locked && !corrected && <Button variant="secondary" disabled={action.busy || !dirty} onClick={() => { if (scoresFit()) void send('save'); }}>{action.busy ? t('Đang lưu…') : t('Lưu tạm')}</Button>}
          {!locked && !corrected && data.assignment.status === 'open' && <Button variant="quiet" disabled={action.busy || !form.feedback.trim()} onClick={() => setConfirm('redo')}>{t('Yêu cầu làm lại')}</Button>}
          <Button variant="quiet" onClick={() => { if (!dirty || window.confirm(t('Nội dung bạn viết chưa được lưu. Rời trang sẽ mất nội dung này. Vẫn rời trang?'))) navigate(`${base}?tab=reviews`); }}>{t('Về hàng chờ chấm')}</Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirm === 'return'}
        title={corrected ? t('Cập nhật điểm đã trả?') : t('Trả kết quả cho người học?')}
        description={t('Người học thấy điểm và nhận xét, và nhận một thông báo.')}
        confirmLabel={corrected ? t('Cập nhật điểm') : t('Trả kết quả')}
        busy={action.busy}
        onConfirm={() => send('return')}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'redo'}
        title={t('Yêu cầu làm lại?')}
        description={t('Lần làm này không tính điểm. Người học được làm thêm một lần và đọc nhận xét chung của bạn.')}
        confirmLabel={t('Yêu cầu làm lại')}
        busy={action.busy}
        onConfirm={() => send('redo')}
        onClose={() => setConfirm(null)}
      />
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </div>
  );
}

export default function ReviewPage() {
  const { orgId, attemptId } = useParams();
  const api = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const detail = useLoad((signal) => api.getReview(attemptId, { signal }), [api, attemptId]);
  if (detail.data?.id !== attemptId) {
    return (
      <div className="grid gap-5">
        <CanonicalErrorAlert error={detail.error} onRetry={detail.reload} />
        {!detail.error && <SkeletonCardList count={3} />}
      </div>
    );
  }
  return <Grader key={attemptId} api={api} base={pathOf(orgId, 'assessments')} attempt={detail.data} />;
}
