import { useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { createOrgAssessmentsApi } from '../../api/assessments.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button, { buttonStyles } from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import Input from '../../components/ui/input.jsx';
import LoadingState from '../../components/ui/loading-state.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Toast from '../../components/ui/toast.jsx';
import { t } from '../../i18n/locale.js';
import { ASSIGNMENT_STATUS, ATTEMPT_STATUS, TYPE_LABELS, formatMoment, formatNumber, fromLocalInput, pathOf, toLocalInput } from './assessment-model.js';
import { ConfirmDialog, Facts, StatusPill } from './parts.jsx';
import { targetText } from './StaffSections.jsx';
import { useAction, useLoad } from './use-request.js';

function ChangeDialog({ api, assignment, onClose, onSaved }) {
  const choices = useLoad((signal) => api.assigningChoices({ signal }), [api]);
  const action = useAction();
  const [form, setForm] = useState({
    dueAt: toLocalInput(assignment.dueAt), allowLate: assignment.allowLate, maxAttempts: assignment.maxAttempts,
    reviewerId: assignment.reviewer?.publicId ?? '', note: assignment.note ?? '',
  });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  async function save(event) {
    event.preventDefault();
    const dueChanged = form.dueAt !== toLocalInput(assignment.dueAt);
    const saved = await action.run(() => api.changeAssignment(assignment.id, {
      ...(dueChanged ? { dueAt: fromLocalInput(form.dueAt) } : {}),
      allowLate: Boolean(form.dueAt) && form.allowLate,
      maxAttempts: Number(form.maxAttempts),
      reviewerId: form.reviewerId || null,
      note: form.note.trim() || null,
    }));
    if (saved) onSaved();
  }
  return (
    <Dialog open title={t('Sửa bài đã giao')} description={assignment.title} onClose={() => { if (!action.busy) onClose(); }} closeOnBackdrop={false}>
      <CanonicalErrorAlert error={choices.error} onRetry={choices.reload} />
      {!choices.data ? (!choices.error && <LoadingState>{t('Đang tải…')}</LoadingState>) : (
        <form className="grid gap-4" onSubmit={save}>
          <label className="field"><span>{t('Hạn nộp (không bắt buộc)')}</span><Input name="change_due" type="datetime-local" value={form.dueAt} onChange={(event) => set({ dueAt: event.target.value })} /></label>
          {form.dueAt && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-teal-700" checked={form.allowLate} onChange={(event) => set({ allowLate: event.target.checked })} />
              {t('Vẫn nhận bài nộp muộn')}
            </label>
          )}
          <label className="field"><span>{t('Số lần làm')}</span><Input name="change_attempts" type="number" min={1} max={10} required value={form.maxAttempts} onChange={(event) => set({ maxAttempts: event.target.value })} /></label>
          <label className="field">
            <span>{t('Người chấm thêm (không bắt buộc)')}</span>
            <select name="change_reviewer" value={form.reviewerId} onChange={(event) => set({ reviewerId: event.target.value })}>
              <option value="">{t('Giảng viên phụ trách lớp')}</option>
              {choices.data.reviewers.map((reviewer) => <option key={reviewer.publicId} value={reviewer.publicId}>{reviewer.displayName}</option>)}
            </select>
          </label>
          <label className="field"><span>{t('Lời dặn (không bắt buộc)')}</span><textarea name="change_note" rows={2} maxLength={1000} value={form.note} onChange={(event) => set({ note: event.target.value })} /></label>
          <CanonicalErrorAlert error={action.error} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Hủy')}</Button>
            <Button type="submit" disabled={action.busy}>{action.busy ? t('Đang lưu…') : t('Lưu')}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function Learners({ assignment, base }) {
  return (
    <Card className="content-card">
      <h2>{t('Tiến độ từng người')}</h2>
      {assignment.learners.length === 0 ? <EmptyState compact title={t('Chưa có người học nào trong bài này')} /> : (
        <ul className="mt-3 grid list-none gap-2 p-0">
          {assignment.learners.map((learner) => {
            const status = learner.status ?? 'not_started';
            return (
              <li key={learner.learnerId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline px-3 py-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                  <strong className="break-words">{learner.learnerName}</strong>
                  <StatusPill status={status} labels={ATTEMPT_STATUS} />
                  {learner.isLate && <span className="status-pill status-candidate">{t('Nộp muộn')}</span>}
                  {status === 'returned' && learner.scorePct !== null && <span className="tabular-nums">{formatNumber(learner.scorePct)}% · {learner.passed ? t('Đạt') : t('Chưa đạt')}</span>}
                </span>
                {learner.attemptId && (
                  <Link className={buttonStyles({ variant: status === 'submitted' ? 'primary' : 'secondary' })} to={`${base}/reviews/${encodeURIComponent(learner.attemptId)}`}>
                    {status === 'submitted' ? t('Chấm bài') : t('Xem bài')}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export default function AssignmentPage() {
  const { orgId, assignmentId } = useParams();
  const location = useLocation();
  const api = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const detail = useLoad((signal) => api.getAssignment(assignmentId, { signal }), [api, assignmentId]);
  const action = useAction();
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(location.state?.notice ?? null);
  const base = pathOf(orgId, 'assessments');
  const assignment = detail.data?.id === assignmentId ? detail.data : null;

  async function close() {
    if (!await action.run(() => api.closeAssignment(assignmentId))) return;
    setDialog(null);
    setNotice(t('Đã đóng bài.'));
    detail.reload();
  }

  if (!assignment) {
    return (
      <div className="grid gap-5">
        <CanonicalErrorAlert error={detail.error} onRetry={detail.reload} />
        {!detail.error && <SkeletonCardList count={3} />}
      </div>
    );
  }
  const open = assignment.status === 'open';
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader
        breadcrumbs={[{ label: t('Bài đánh giá'), to: `${base}?tab=assignments` }, { label: assignment.title }]}
        title={assignment.title}
        description={targetText(assignment)}
        actions={(
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill status={assignment.status} labels={ASSIGNMENT_STATUS} />
            {assignment.canManage && open && <Button variant="secondary" onClick={() => setDialog('change')}>{t('Sửa hạn, người chấm')}</Button>}
            {assignment.canManage && open && <Button variant="quiet" onClick={() => setDialog('close')}>{t('Đóng bài')}</Button>}
          </span>
        )}
      />
      <CanonicalErrorAlert error={detail.error} onRetry={detail.reload} />
      <Card className="content-card grid gap-3">
        <Facts items={[
          [t('Phiên bản đề'), assignment.versionNo],
          [t('Tổng điểm'), formatNumber(assignment.totalPoints)],
          [t('Được giao'), t('{count} người học', { count: assignment.learnerCount })],
          [t('Mở từ'), formatMoment(assignment.opensAt)],
          [t('Hạn nộp'), assignment.dueAt ? formatMoment(assignment.dueAt) : t('Không có hạn')],
          assignment.dueAt && [t('Nộp muộn'), assignment.allowLate ? t('Vẫn nhận') : t('Không nhận')],
          [t('Số lần làm'), assignment.maxAttempts],
          assignment.reviewer && [t('Người chấm thêm'), assignment.reviewer.displayName],
        ]} />
        {assignment.note && <p className="whitespace-pre-wrap break-words text-sm"><strong>{t('Lời dặn:')}</strong> {assignment.note}</p>}
      </Card>

      <Card className="content-card">
        <h2>{t('Kết quả chung')}</h2>
        {assignment.results ? (
          <div className="mt-3">
            <Facts items={[
              [t('Đã có kết quả'), t('{count} người học', { count: assignment.results.learners })],
              [t('Điểm trung bình'), assignment.results.averagePct === null ? '—' : `${formatNumber(assignment.results.averagePct)}%`],
              [t('Số người đạt'), assignment.results.passed ?? 0],
            ]} />
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">{t('Số liệu chung chỉ hiện khi bài đã đóng, chấm xong và có ít nhất 10 người có kết quả, để không lộ điểm của từng người.')}</p>
        )}
        {assignment.items?.some((item) => item.answers > 0) && (
          <ul className="mt-4 grid list-none gap-2 p-0">
            {assignment.items.map((item, index) => (
              <li key={item.id} className="rounded-xl bg-subtle px-3 py-2 text-sm">
                <strong>{t('Câu {number}', { number: index + 1 })}</strong> <span className="text-muted">({TYPE_LABELS[item.type]})</span>
                <span className="block break-words">{item.prompt}</span>
                <span className="text-muted tabular-nums">{item.averagePoints === null ? t('Chưa có số liệu') : t('Trung bình {average}/{points} điểm', { average: formatNumber(item.averagePoints), points: formatNumber(item.points) })}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {assignment.learners && <Learners assignment={assignment} base={base} />}
      {!assignment.canReview && <p className="text-sm text-muted">{t('Bài làm và điểm của từng người chỉ người chấm xem được.')}</p>}

      {dialog === 'change' && <ChangeDialog api={api} assignment={assignment} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setNotice(t('Đã lưu.')); detail.reload(); }} />}
      <ConfirmDialog open={dialog === 'close'} title={t('Đóng bài này?')} description={t('Người học không làm thêm được nữa. Bài đã nộp vẫn chấm được.')} confirmLabel={t('Đóng bài')} busy={action.busy} error={action.error} onConfirm={close} onClose={() => { action.clear(); setDialog(null); }} />
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </div>
  );
}
