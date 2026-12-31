import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { createOrgAssessmentsApi } from '../../api/assessments.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button, { buttonStyles } from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { t } from '../../i18n/locale.js';
import { ATTEMPT_STATUS, START_PROBLEMS, formatMoment, formatNumber, pathOf } from './assessment-model.js';
import { ConfirmDialog, Facts, StatusPill } from './parts.jsx';
import { useAction, useLoad } from './use-request.js';

const dueText = (row) => (row.dueAt ? t('Hạn {value}', { value: formatMoment(row.dueAt) }) : t('Không có hạn'));

/** Work assigned to the learner in this organization. */
export default function MyAssessmentsPage() {
  const { orgId } = useParams();
  const api = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const rows = useLoad((signal) => api.listMine({ signal }), [api]);
  const base = pathOf(orgId, 'my-assessments');
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader title={t('Bài được giao')} description={t('Bài đánh giá lớp hoặc tổ chức giao cho bạn.')} helpTo="/help" />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? (!rows.error && <SkeletonCardList count={3} />) : rows.data.length === 0 ? (
        <EmptyState icon={ClipboardList} title={t('Bạn chưa được giao bài nào')} description={t('Khi giảng viên giao bài, bạn nhận thông báo và bài hiện ở đây.')} />
      ) : (
        <ul className="grid list-none gap-3 p-0">
          {rows.data.map((row) => (
            <Card as="li" key={row.id} className="content-card flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="break-words text-base font-semibold">{row.title}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                  <StatusPill status={row.lastStatus} labels={ATTEMPT_STATUS} />
                  {row.status === 'closed' && <span className="status-pill">{t('Đã đóng')}</span>}
                  {row.cohortName && <span>{row.cohortName}</span>}
                  <span>{dueText(row)}</span>
                  {row.bestPct !== null && <span className="tabular-nums">{t('Điểm cao nhất {value}%', { value: formatNumber(row.bestPct) })} · {row.passed ? t('Đạt') : t('Chưa đạt')}</span>}
                </p>
              </div>
              <Link className={buttonStyles({ variant: ['not_started', 'in_progress', 'redo_requested'].includes(row.lastStatus) && row.status === 'open' ? 'primary' : 'secondary' })} to={`${base}/${encodeURIComponent(row.id)}`}>{t('Mở bài')}</Link>
            </Card>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MyAssignmentPage() {
  const { orgId, assignmentId } = useParams();
  const navigate = useNavigate();
  const api = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const detail = useLoad((signal) => api.getMine(assignmentId, { signal }), [api, assignmentId]);
  const action = useAction();
  const [confirm, setConfirm] = useState(false);
  const base = pathOf(orgId, 'my-assessments');
  const work = detail.data?.id === assignmentId ? detail.data : null;
  const attemptPath = (id) => `${base}/${encodeURIComponent(assignmentId)}/attempts/${encodeURIComponent(id)}`;

  if (!work) {
    return (
      <div className="grid gap-5">
        <CanonicalErrorAlert error={detail.error} onRetry={detail.reload} />
        {!detail.error && <SkeletonCardList count={2} />}
      </div>
    );
  }
  async function start() {
    const attempt = await action.run(() => api.start(assignmentId));
    setConfirm(false);
    if (attempt) navigate(attemptPath(attempt.id));
    else detail.reload();
  }
  const begun = work.attempts.length > 0;
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader breadcrumbs={[{ label: t('Bài được giao'), to: base }, { label: work.title }]} title={work.title} description={dueText(work)} />
      <Card className="content-card grid gap-3">
        <Facts items={[
          [t('Số câu'), work.questionCount],
          [t('Tổng điểm'), formatNumber(work.totalPoints)],
          [t('Điểm đạt'), `${formatNumber(work.passPct)}%`],
          [t('Thời gian làm'), work.timeLimitMinutes ? t('{count} phút', { count: work.timeLimitMinutes }) : t('Không giới hạn')],
          [t('Số lần làm'), t('Đã làm {used}/{max}', { used: work.attempts.length, max: work.maxAttempts })],
          [t('Cách chấm'), work.needsReviewer ? t('Có người chấm') : t('Chấm tự động')],
          work.dueAt && [t('Nộp muộn'), work.allowLate ? t('Vẫn nhận') : t('Không nhận')],
        ]} />
        {work.note && <p className="whitespace-pre-wrap break-words text-sm"><strong>{t('Lời dặn:')}</strong> {work.note}</p>}
        {work.instructions && <p className="whitespace-pre-wrap break-words text-sm">{work.instructions}</p>}
        <CanonicalErrorAlert error={action.error} />
        {work.openAttemptId ? (
          <div><Link className={buttonStyles()} to={attemptPath(work.openAttemptId)}>{t('Làm tiếp')}</Link></div>
        ) : work.cannotStart ? (
          <p className="text-sm text-muted">{START_PROBLEMS[work.cannotStart] ?? t('Hiện chưa làm được bài này.')}{work.cannotStart === 'ASSIGNMENT_NOT_OPEN' && ` ${t('Mở lúc {value}.', { value: formatMoment(work.opensAt) })}`}</p>
        ) : (
          <div><Button disabled={action.busy} onClick={() => (work.timeLimitMinutes ? setConfirm(true) : start())}>{action.busy ? t('Đang mở bài…') : begun ? t('Làm lại') : t('Bắt đầu làm')}</Button></div>
        )}
      </Card>

      {begun && (
        <Card className="content-card">
          <h2>{t('Các lần làm')}</h2>
          <ul className="mt-3 grid list-none gap-2 p-0">
            {work.attempts.map((attempt) => (
              <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline px-3 py-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                  <strong>{t('Lần {number}', { number: attempt.attemptNo })}</strong>
                  <StatusPill status={attempt.status} labels={ATTEMPT_STATUS} />
                  {attempt.scorePct !== null && <span className="tabular-nums">{formatNumber(attempt.scorePct)}% · {attempt.passed ? t('Đạt') : t('Chưa đạt')}</span>}
                  {attempt.submittedAt && <span className="text-muted">{t('Nộp lúc {value}', { value: formatMoment(attempt.submittedAt) })}</span>}
                  {attempt.isLate && <span className="status-pill status-candidate">{t('Nộp muộn')}</span>}
                  {attempt.feedback && <span className="block w-full whitespace-pre-wrap break-words text-muted">{attempt.feedback}</span>}
                </span>
                <Link className={buttonStyles({ variant: 'secondary' })} to={attemptPath(attempt.id)}>{attempt.status === 'in_progress' ? t('Làm tiếp') : t('Xem bài')}</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ConfirmDialog
        open={confirm}
        title={t('Bắt đầu làm bài?')}
        description={t('Đồng hồ {count} phút chạy ngay, kể cả khi bạn đóng trang. Hết giờ, bài tự được nộp.', { count: work.timeLimitMinutes })}
        confirmLabel={t('Bắt đầu làm')}
        busy={action.busy}
        onConfirm={start}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}
