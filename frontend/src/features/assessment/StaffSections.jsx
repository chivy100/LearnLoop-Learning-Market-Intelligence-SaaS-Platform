import { Link } from 'react-router-dom';
import { ClipboardCheck, Send } from 'lucide-react';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import { buttonStyles } from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { t } from '../../i18n/locale.js';
import { ASSIGNMENT_STATUS, formatMoment } from './assessment-model.js';
import { StatusPill } from './parts.jsx';
import { useLoad } from './use-request.js';

const targetText = (row) => (row.targetType === 'organization' ? t('Mọi người học trong tổ chức') : row.targetType === 'individual' ? t('Một số người trong {name}', { name: row.cohortName ?? t('lớp') }) : row.cohortName);

export { targetText };

export function AssignmentsSection({ api, base }) {
  const list = useListQuery('createdAt', 'desc');
  const rows = useLoad((signal) => api.listAssignments({ signal, params: list.params }), [api, list.params]);
  const narrowed = Boolean(list.q || list.filters.status);
  return (
    <Card className="content-card">
      <h2>{t('Bài đã giao')}</h2>
      <ListControls list={list} label={t('Tìm theo tên đề hoặc lớp')} sorts={[['createdAt', t('Mới giao')], ['dueAt', t('Hạn nộp')], ['title', t('Tên')]]} filters={[['status', t('Trạng thái'), ASSIGNMENT_STATUS]]} pagination={rows.data?.pagination} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? (!rows.error && <div className="mt-4"><SkeletonCardList count={3} /></div>) : rows.data.length === 0 ? (
        <EmptyState className="mt-4" icon={Send} title={narrowed ? t('Không tìm thấy kết quả phù hợp') : t('Chưa giao bài nào')} description={narrowed ? t('Hãy thử từ khóa khác.') : t('Giao bài từ một đề đã xuất bản trong kho đề.')} />
      ) : (
        <ul className="mt-4 grid list-none gap-3 p-0">
          {rows.data.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
              <div className="min-w-0">
                <h3 className="break-words text-base font-semibold text-ink">{row.title}</h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                  <StatusPill status={row.status} labels={ASSIGNMENT_STATUS} />
                  {row.waitingCount > 0 && <span className="status-pill status-candidate">{t('{count} bài chờ chấm', { count: row.waitingCount })}</span>}
                  <span>{targetText(row)}</span>
                  <span>{row.dueAt ? t('Hạn {value}', { value: formatMoment(row.dueAt) }) : t('Không có hạn')}</span>
                </p>
              </div>
              <Link className={buttonStyles({ variant: 'secondary' })} to={`${base}/assignments/${encodeURIComponent(row.id)}`}>{t('Theo dõi')}</Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ReviewQueueSection({ api, base }) {
  const list = useListQuery('submittedAt', 'asc');
  const rows = useLoad((signal) => api.listReviews({ signal, params: list.params }), [api, list.params]);
  return (
    <Card className="content-card">
      <h2>{t('Bài chờ chấm')}</h2>
      <ListControls list={list} label={t('Tìm theo tên người học hoặc đề')} sorts={[['submittedAt', t('Thời gian nộp')], ['title', t('Tên đề')]]} pagination={rows.data?.pagination} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? (!rows.error && <div className="mt-4"><SkeletonCardList count={3} /></div>) : rows.data.length === 0 ? (
        <EmptyState className="mt-4" icon={ClipboardCheck} title={list.q ? t('Không tìm thấy kết quả phù hợp') : t('Không có bài nào chờ chấm')} />
      ) : (
        <ul className="mt-4 grid list-none gap-3 p-0">
          {rows.data.map((row) => (
            <li key={row.attemptId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
              <div className="min-w-0">
                <h3 className="break-words text-base font-semibold text-ink">{row.learnerName}</h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                  <span>{row.title}</span>
                  {row.cohortName && <span>{row.cohortName}</span>}
                  <span>{t('Lần {number}', { number: row.attemptNo })}</span>
                  <span>{t('Nộp lúc {value}', { value: formatMoment(row.submittedAt) })}</span>
                  {row.isLate && <span className="status-pill status-candidate">{t('Nộp muộn')}</span>}
                </p>
              </div>
              <Link className={buttonStyles()} to={`${base}/reviews/${encodeURIComponent(row.attemptId)}`}>{t('Chấm bài')}</Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
