import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BookOpen, CheckCircle2, Circle } from 'lucide-react';
import { createLearningApi } from '../../api/learning.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button, { buttonStyles } from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { t } from '../../i18n/locale.js';
import { pathOf } from '../assessment/assessment-model.js';
import { skillName, useSkills } from '../assessment/parts.jsx';
import { useAction, useLoad } from '../assessment/use-request.js';
import { PART_TYPES, percent } from './learning-model.js';
import PartView from './PartView.jsx';

function ReadingProgress({ done, total }) {
  return (
    <div className="grid gap-1 text-sm">
      <span className="tabular-nums text-muted">{done === total && total > 0 ? t('Đã xong cả {total} phần', { total }) : t('Đã xong {done}/{total} phần', { done, total })}</span>
      <progress className="ll-meter" max={100} value={percent(done, total)} aria-label={t('Tiến độ của bạn')} />
    </div>
  );
}

/** Materials shared with the learner in this organization. */
export function MyLearningPage() {
  const { orgId } = useParams();
  const api = useMemo(() => createLearningApi(orgId), [orgId]);
  const skills = useSkills();
  const rows = useLoad((signal) => api.listMine({ signal }), [api]);
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader title={t('Tài liệu của tôi')} description={t('Bài đọc, liên kết và tệp mà lớp hoặc tổ chức chia sẻ với bạn.')} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? (!rows.error && <SkeletonCardList count={3} />) : rows.data.length === 0 ? (
        <EmptyState icon={BookOpen} title={t('Chưa có tài liệu nào')} description={t('Khi giảng viên chia sẻ tài liệu với lớp của bạn, tài liệu sẽ hiện ở đây.')} />
      ) : (
        <ul className="grid list-none gap-4 p-0 md:grid-cols-2">
          {rows.data.map((row) => (
            <li key={row.id}>
              <Card className="content-card flex h-full flex-col gap-3">
                <h2 className="break-words">{row.title}</h2>
                {row.summary && <p className="line-clamp-3 break-words text-sm text-muted">{row.summary}</p>}
                {row.skillCode && <p className="text-sm text-muted">{skillName(skills, row.skillCode)}</p>}
                <div className="mt-auto grid gap-3">
                  <ReadingProgress done={row.doneCount} total={row.itemCount} />
                  <Link className={buttonStyles({ variant: row.doneCount === row.itemCount ? 'secondary' : 'primary' })} to={`${pathOf(orgId, 'my-learning')}/${encodeURIComponent(row.id)}`}>{row.doneCount === 0 ? t('Bắt đầu đọc') : row.doneCount === row.itemCount ? t('Xem lại') : t('Đọc tiếp')}</Link>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LearningReaderPage() {
  const { orgId, moduleId } = useParams();
  const api = useMemo(() => createLearningApi(orgId), [orgId]);
  const found = useLoad((signal) => api.getMine(moduleId, { signal }), [api, moduleId]);
  const action = useAction();
  const { data } = found;
  if (!data) return found.error ? <CanonicalErrorAlert error={found.error} onRetry={found.reload} /> : <SkeletonCardList count={3} />;
  async function mark(part) {
    const next = await action.run(() => api.mark(data.id, part.id, !part.done));
    if (next) found.setData(next);
  }
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader breadcrumbs={[{ label: t('Tài liệu của tôi'), to: pathOf(orgId, 'my-learning') }, { label: data.title }]} title={data.title} description={data.authorName ? t('Soạn bởi {name}', { name: data.authorName }) : null} />
      <Card className="content-card grid gap-3">
        {data.summary && <p className="whitespace-pre-line break-words">{data.summary}</p>}
        <ReadingProgress done={data.doneCount} total={data.itemCount} />
      </Card>
      <CanonicalErrorAlert error={action.error} />
      {data.items.map((part, index) => (
        <Card key={part.id} className="content-card grid gap-4">
          <h2 className="break-words">{index + 1}. {part.title} <span className="status-pill ml-1">{PART_TYPES[part.type]}</span></h2>
          <PartView part={part} />
          <div>
            <Button variant={part.done ? 'secondary' : 'primary'} aria-pressed={part.done} disabled={action.busy} onClick={() => mark(part)}>
              {part.done ? <CheckCircle2 size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />} {part.done ? t('Đã xong') : t('Đánh dấu đã xong')}
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
