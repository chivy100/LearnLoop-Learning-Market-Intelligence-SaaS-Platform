import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, FileText, Plus } from 'lucide-react';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button, { buttonStyles } from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import Input from '../../components/ui/input.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { t } from '../../i18n/locale.js';
import { ASSESSMENT_STATUS } from './assessment-model.js';
import { SkillSelect, StatusPill, skillName, useSkills } from './parts.jsx';
import { useAction, useLoad } from './use-request.js';

function CreateDialog({ api, open, onClose, onCreated, platform }) {
  const skills = useSkills();
  const action = useAction();
  const [title, setTitle] = useState('');
  const [skillCode, setSkillCode] = useState(null);
  const [isPractice, setPractice] = useState(false);
  async function create(event) {
    event.preventDefault();
    const made = await action.run(() => api.createAssessment({ title: title.trim(), skillCode, ...(platform ? { isPractice } : {}) }));
    if (made) onCreated(made);
  }
  return (
    <Dialog open={open} title={t('Tạo đề đánh giá')} description={t('Đề mới là bản nháp. Người học chỉ thấy sau khi bạn xuất bản và giao bài.')} onClose={onClose}>
      <form className="grid gap-4" onSubmit={create}>
        <label className="field"><span>{t('Tên đề')}</span><Input name="assessment_title" required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <SkillSelect skills={skills} value={skillCode} onChange={setSkillCode} required={isPractice} hint={platform ? null : t('Khi người chấm cho đạt, kỹ năng này được ghi là đã đánh giá.')} />
        {platform && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5 accent-teal-700" checked={isPractice} onChange={(event) => setPractice(event.target.checked)} />
            {t('Là bài tự luyện cho mọi người học')}
          </label>
        )}
        <CanonicalErrorAlert error={action.error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Hủy')}</Button>
          <Button type="submit" disabled={action.busy}>{action.busy ? t('Đang tạo…') : t('Tạo đề')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Published templates from LearnLoop; a copy becomes the organization's own draft. */
function TemplateDialog({ api, onClose, onCopied }) {
  const list = useListQuery('updatedAt', 'desc');
  const templates = useLoad((signal) => api.listTemplates({ signal, params: list.params }), [api, list.params]);
  const action = useAction();
  async function copy(template) {
    const made = await action.run(() => api.copyAssessment(template.id));
    if (made) onCopied(made);
  }
  return (
    <Dialog open title={t('Chép từ đề mẫu')} description={t('Bản chép là của tổ chức bạn, sửa thoải mái mà không ảnh hưởng đề mẫu.')} onClose={onClose}>
      <ListControls list={list} label={t('Tìm đề mẫu')} sorts={[['updatedAt', t('Mới cập nhật')], ['title', t('Tên')]]} pagination={templates.data?.pagination} />
      <CanonicalErrorAlert error={templates.error} onRetry={templates.reload} />
      <CanonicalErrorAlert error={action.error} />
      {templates.data === null ? (!templates.error && <SkeletonCardList count={2} />) : templates.data.length === 0 ? (
        <EmptyState compact title={t('Chưa có đề mẫu nào')} />
      ) : (
        <ul className="grid list-none gap-2 p-0">
          {templates.data.map((template) => (
            <li key={template.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline p-3">
              <span className="min-w-0 break-words font-semibold">{template.title} <span className="font-normal text-muted">· {t('{count} câu hỏi', { count: template.questionCount })}</span></span>
              <Button variant="secondary" disabled={action.busy} onClick={() => copy(template)}><Copy size={16} aria-hidden="true" /> {t('Chép')}</Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export default function LibrarySection({ api, base, platform = false }) {
  const navigate = useNavigate();
  const skills = useSkills();
  const list = useListQuery('updatedAt', 'desc');
  const rows = useLoad((signal) => api.listAssessments({ signal, params: list.params }), [api, list.params]);
  const [dialog, setDialog] = useState(null);
  const open = (assessment) => navigate(`${base}/library/${encodeURIComponent(assessment.id)}`);
  const narrowed = Boolean(list.q || list.filters.status);
  return (
    <Card className="content-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{platform ? t('Đề mẫu và bài tự luyện') : t('Kho đề của tổ chức')}</h2>
        <div className="flex flex-wrap gap-2">
          {!platform && <Button variant="secondary" onClick={() => setDialog('templates')}><Copy size={16} aria-hidden="true" /> {t('Chép từ đề mẫu')}</Button>}
          <Button onClick={() => setDialog('create')}><Plus size={16} aria-hidden="true" /> {t('Tạo đề mới')}</Button>
        </div>
      </div>
      <ListControls list={list} label={t('Tìm theo tên đề')} sorts={[['updatedAt', t('Mới cập nhật')], ['title', t('Tên')]]} filters={[['status', t('Trạng thái'), ASSESSMENT_STATUS]]} pagination={rows.data?.pagination} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? (!rows.error && <div className="mt-4"><SkeletonCardList count={3} /></div>) : rows.data.length === 0 ? (
        <EmptyState className="mt-4" icon={FileText} title={narrowed ? t('Không tìm thấy kết quả phù hợp') : t('Chưa có đề nào')} description={narrowed ? t('Hãy thử từ khóa khác.') : t('Tạo đề mới hoặc chép một đề mẫu để bắt đầu.')} />
      ) : (
        <ul className="mt-4 grid list-none gap-3 p-0">
          {rows.data.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
              <div className="min-w-0">
                <h3 className="break-words text-base font-semibold text-ink">{row.title || t('Đề chưa đặt tên')}</h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                  <StatusPill status={row.status} labels={ASSESSMENT_STATUS} />
                  {row.hasUnpublishedChanges && row.status === 'published' && <span className="status-pill status-candidate">{t('Có thay đổi chưa xuất bản')}</span>}
                  {row.isPractice && <span className="status-pill">{t('Bài tự luyện')}</span>}
                  <span>{t('{count} câu hỏi', { count: row.questionCount })}</span>
                  {row.versionNo && <span>{t('Phiên bản {number}', { number: row.versionNo })}</span>}
                  {row.skillCode && <span>{skillName(skills, row.skillCode)}</span>}
                  {row.authorName && <span>{row.authorName}</span>}
                </p>
              </div>
              <Link className={buttonStyles({ variant: 'secondary' })} to={`${base}/library/${encodeURIComponent(row.id)}`}>{row.canEdit ? t('Mở để soạn') : t('Xem đề')}</Link>
            </li>
          ))}
        </ul>
      )}
      {dialog === 'create' && <CreateDialog api={api} open platform={platform} onClose={() => setDialog(null)} onCreated={open} />}
      {dialog === 'templates' && <TemplateDialog api={api} onClose={() => setDialog(null)} onCopied={open} />}
    </Card>
  );
}
