import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BookOpen, Plus } from 'lucide-react';
import { createLearningApi } from '../../api/learning.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button, { buttonStyles } from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import Input from '../../components/ui/input.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { t } from '../../i18n/locale.js';
import { pathOf } from '../assessment/assessment-model.js';
import { StatusPill, skillName, useSkills } from '../assessment/parts.jsx';
import { useAction, useLoad } from '../assessment/use-request.js';
import { LEARNING_STATUS } from './learning-model.js';

function CreateDialog({ api, onClose, onCreated }) {
  const action = useAction();
  const [title, setTitle] = useState('');
  async function create(event) {
    event.preventDefault();
    const made = await action.run(() => api.create({ title: title.trim() }));
    if (made) onCreated(made);
  }
  return (
    <Dialog open title={t('Tạo tài liệu học')} description={t('Tài liệu mới là bản nháp. Người học chỉ thấy sau khi bạn xuất bản và chia sẻ.')} onClose={() => { if (!action.busy) onClose(); }}>
      <form className="grid gap-4" onSubmit={create}>
        <label className="field"><span>{t('Tên tài liệu')}</span><Input name="learning_title" required pattern=".*\S.*" maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <CanonicalErrorAlert error={action.error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Hủy')}</Button>
          <Button type="submit" disabled={action.busy}>{action.busy ? t('Đang tạo…') : t('Tạo tài liệu')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Everything the organization has prepared, for instructors and administrators. */
export default function LearningLibraryPage() {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const api = useMemo(() => createLearningApi(orgId), [orgId]);
  const skills = useSkills();
  const list = useListQuery('updatedAt', 'desc');
  const rows = useLoad((signal) => api.list({ signal, params: list.params }), [api, list.params]);
  const [creating, setCreating] = useState(false);
  const base = pathOf(orgId, 'learning');
  const narrowed = Boolean(list.q || list.filters.status);
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader
        title={t('Tài liệu học')}
        description={t('Soạn bài đọc, liên kết và tệp cho người học, rồi chia sẻ với lớp.')}
        actions={<Button onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> {t('Tạo tài liệu')}</Button>}
      />
      <Card className="content-card">
        <ListControls list={list} label={t('Tìm theo tên tài liệu')} sorts={[['updatedAt', t('Mới cập nhật')], ['title', t('Tên')]]} filters={[['status', t('Trạng thái'), LEARNING_STATUS]]} pagination={rows.data?.pagination} />
        <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
        {rows.data === null ? (!rows.error && <div className="mt-4"><SkeletonCardList count={3} /></div>) : rows.data.length === 0 ? (
          <EmptyState className="mt-4" icon={BookOpen} title={narrowed ? t('Không tìm thấy kết quả phù hợp') : t('Chưa có tài liệu nào')} description={narrowed ? t('Hãy thử từ khóa khác.') : t('Tạo tài liệu đầu tiên để chia sẻ với lớp của bạn.')} />
        ) : (
          <ul className="mt-4 grid list-none gap-3 p-0">
            {rows.data.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
                <div className="min-w-0">
                  <h2 className="break-words text-base font-semibold text-ink">{row.title}</h2>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                    <StatusPill status={row.status} labels={LEARNING_STATUS} />
                    <span>{t('{count} phần', { count: row.itemCount })}</span>
                    <span>{row.audienceCount > 0 ? t('Chia sẻ với {count} nơi', { count: row.audienceCount }) : t('Chưa chia sẻ')}</span>
                    {row.skillCode && <span>{skillName(skills, row.skillCode)}</span>}
                    {row.authorName && <span>{row.authorName}</span>}
                  </p>
                </div>
                <Link className={buttonStyles({ variant: 'secondary' })} to={`${base}/${encodeURIComponent(row.id)}`}>{row.canEdit ? t('Mở để soạn') : t('Xem tài liệu')}</Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {creating && <CreateDialog api={api} onClose={() => setCreating(false)} onCreated={(made) => navigate(`${base}/${encodeURIComponent(made.id)}`)} />}
    </div>
  );
}
