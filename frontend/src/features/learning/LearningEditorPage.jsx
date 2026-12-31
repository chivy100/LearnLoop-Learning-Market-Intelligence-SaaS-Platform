import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { createOrgAssessmentsApi } from '../../api/assessments.js';
import { createLearningApi } from '../../api/learning.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import FileField from '../../components/ui/file-field.jsx';
import Input from '../../components/ui/input.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useUnsavedWarning } from '../../components/use-unsaved-warning.js';
import { t } from '../../i18n/locale.js';
import { pathOf } from '../assessment/assessment-model.js';
import { ConfirmDialog, SkillSelect, StatusPill, useSkills } from '../assessment/parts.jsx';
import { useAction, useLoad } from '../assessment/use-request.js';
import TextEditor from '../community/TextEditor.jsx';
import PartView from './PartView.jsx';
import SharingSection from './SharingSection.jsx';
import { LEARNING_STATUS, MAX_PARTS, PART_TYPES, newPart, problemsFrom, toBody, toForm } from './learning-model.js';

function PartEditor({ api, part, index, count, onChange, onMove, onRemove, onBusy }) {
  const set = (patch) => onChange({ ...part, ...patch });
  return (
    <Card className="content-card grid gap-4 ll-enter">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{t('Phần {number}', { number: index + 1 })} <span className="status-pill ml-1">{PART_TYPES[part.type]}</span></h2>
        <span className="flex gap-1">
          <button type="button" className="ll-icon-button" disabled={index === 0} aria-label={t('Chuyển phần {number} lên', { number: index + 1 })} title={t('Chuyển lên')} onClick={() => onMove(-1)}><ArrowUp size={16} aria-hidden="true" /></button>
          <button type="button" className="ll-icon-button" disabled={index === count - 1} aria-label={t('Chuyển phần {number} xuống', { number: index + 1 })} title={t('Chuyển xuống')} onClick={() => onMove(1)}><ArrowDown size={16} aria-hidden="true" /></button>
          <button type="button" className="ll-icon-button" aria-label={t('Xóa phần {number}', { number: index + 1 })} title={t('Xóa phần này')} onClick={onRemove}><Trash2 size={16} aria-hidden="true" /></button>
        </span>
      </div>
      <label className="field"><span>{t('Tên phần')}</span><Input name={`part_title_${part.id}`} maxLength={160} value={part.title} onChange={(event) => set({ title: event.target.value })} /></label>
      {part.type === 'link' && <label className="field"><span>{t('Địa chỉ trang')}</span><Input name={`part_url_${part.id}`} type="url" inputMode="url" placeholder="https://" maxLength={500} value={part.url} onChange={(event) => set({ url: event.target.value })} /></label>}
      {part.type === 'file' && <FileField label={t('Tệp cho người học')} value={part.file} upload={api.uploadFile} onBusy={onBusy} onChange={(file) => set({ file })} />}
      <TextEditor
        label={part.type === 'text' ? t('Nội dung') : t('Lời dặn (không bắt buộc)')} name={`part_body_${part.id}`} rows={part.type === 'text' ? 8 : 3}
        maxLength={10_000} value={part.body} onChange={(body) => set({ body })}
      />
    </Card>
  );
}

function Editor({ api, choicesApi, base, isOrgAdmin, initial }) {
  const skills = useSkills();
  const [data, setData] = useState(initial);
  const [form, setForm] = useState(() => toForm(initial));
  const [saved, setSaved] = useState(() => JSON.stringify(toForm(initial)));
  const [notice, setNotice] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [uploading, setUploading] = useState(0);
  const action = useAction();
  const dirty = JSON.stringify(form) !== saved;
  const locked = !data.canEdit || data.status === 'archived';
  useUnsavedWarning(dirty);
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  // Always from the newest list: a file may finish uploading after another part was edited.
  const setItems = (change) => setForm((current) => ({ ...current, items: change(current.items) }));
  const move = (index, step) => setItems((items) => { const next = [...items]; [next[index], next[index + step]] = [next[index + step], next[index]]; return next; });

  function accept(next, message) {
    const value = toForm(next);
    setData(next);
    setForm(value);
    setSaved(JSON.stringify(value));
    setNotice(message);
  }
  async function save() {
    const next = await action.run(() => api.save(data.id, toBody(form, data.revision)));
    if (next) accept(next, t('Đã lưu.'));
  }
  async function publish() {
    let current = data;
    const next = await action.run(async () => {
      // What is on screen is what gets published.
      if (dirty) { current = await api.save(data.id, toBody(form, data.revision)); accept(current, null); }
      return api.setStatus(data.id, { status: 'published', revision: current.revision });
    });
    if (next) accept(next, t('Đã xuất bản. Chọn lớp bên dưới để chia sẻ.'));
  }
  async function changeStatus(status, message) {
    const next = await action.run(() => api.setStatus(data.id, { status, revision: data.revision }));
    if (next) { setDialog(null); accept(next, message); }
  }
  const problems = problemsFrom(action.error);
  const busy = action.busy || uploading > 0;

  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader
        breadcrumbs={[{ label: t('Tài liệu học'), to: base }, { label: data.title }]}
        title={data.title}
        description={t('{count} phần', { count: form.items.length })}
        actions={(
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill status={data.status} labels={LEARNING_STATUS} />
            {dirty && <span className="status-pill status-candidate" role="status">{t('Chưa lưu')}</span>}
          </span>
        )}
      />
      {!data.canEdit && <p className="text-sm text-muted">{t('Bạn xem và chia sẻ được tài liệu này. Chỉ tác giả hoặc quản trị tổ chức sửa được.')}</p>}
      {data.status === 'archived' && <p className="text-sm text-muted">{t('Tài liệu đã lưu trữ nên người học không mở được. Đưa về bản nháp để sửa và xuất bản lại.')}</p>}

      {locked ? (
        <>
          {data.summary && <p className="whitespace-pre-line break-words">{data.summary}</p>}
          {data.items.map((part, index) => (
            <Card key={part.id} className="content-card grid gap-3"><h2 className="break-words">{index + 1}. {part.title}</h2><PartView part={part} /></Card>
          ))}
          {data.canEdit && (
            <div className="flex justify-end"><Button disabled={busy} onClick={() => changeStatus('draft', t('Đã đưa về bản nháp.'))}>{t('Đưa về bản nháp')}</Button></div>
          )}
          <CanonicalErrorAlert error={action.error} />
        </>
      ) : (
        <form className="grid gap-5" onSubmit={(event) => { event.preventDefault(); if (event.nativeEvent.submitter?.value === 'publish') void publish(); else void save(); }}>
          <Card className="content-card grid gap-4">
            <h2>{t('Thông tin chung')}</h2>
            <label className="field"><span>{t('Tên tài liệu')}</span><Input name="learning_title" required pattern=".*\S.*" maxLength={160} value={form.title} onChange={(event) => set({ title: event.target.value })} /></label>
            <label className="field"><span>{t('Giới thiệu ngắn (không bắt buộc)')}</span><textarea name="learning_summary" rows={3} maxLength={1000} value={form.summary} onChange={(event) => set({ summary: event.target.value })} /></label>
            <SkillSelect skills={skills} value={form.skillCode} onChange={(skillCode) => set({ skillCode })} />
          </Card>
          {form.items.map((part, index) => (
            <PartEditor
              key={part.id} api={api} part={part} index={index} count={form.items.length}
              onChange={(next) => setItems((items) => items.map((item) => (item.id === part.id ? next : item)))}
              onMove={(step) => move(index, step)}
              onRemove={() => setItems((items) => items.filter((item) => item.id !== part.id))}
              onBusy={(on) => setUploading((value) => value + (on ? 1 : -1))}
            />
          ))}
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('Thêm nội dung')}>
            {Object.entries(PART_TYPES).map(([type, label]) => (
              <Button key={type} variant="secondary" disabled={form.items.length >= MAX_PARTS} onClick={() => setItems((items) => [...items, newPart(type)])}><Plus size={16} aria-hidden="true" /> {t('Thêm {type}', { type: label.toLowerCase() })}</Button>
            ))}
          </div>
          {problems.length > 0 ? (
            <div role="alert" className="rounded-xl border border-hairline bg-subtle p-3 text-sm">
              <p className="font-semibold">{t('Còn thiếu trước khi xuất bản:')}</p>
              <ul className="mt-1 list-disc pl-5">{problems.map((line) => <li key={line}>{line}</li>)}</ul>
            </div>
          ) : dialog === null && <CanonicalErrorAlert error={action.error} />}
          <div className="flex flex-wrap justify-end gap-2">
            {data.status === 'published' && <Button variant="secondary" disabled={busy || dirty} onClick={() => { action.clear(); setDialog('archive'); }}>{t('Lưu trữ tài liệu')}</Button>}
            <Button type="submit" variant={data.status === 'draft' ? 'secondary' : 'primary'} value="save" disabled={busy || !dirty}>{action.busy ? t('Đang lưu…') : data.status === 'draft' ? t('Lưu bản nháp') : t('Lưu thay đổi')}</Button>
            {data.status === 'draft' && <Button type="submit" value="publish" disabled={busy}>{t('Xuất bản')}</Button>}
          </div>
        </form>
      )}
      <SharingSection api={api} choicesApi={choicesApi} data={data} isOrgAdmin={isOrgAdmin} onChanged={(next, message) => { setData((current) => ({ ...current, audiences: next.audiences })); setNotice(message); }} />
      <ConfirmDialog
        open={dialog === 'archive'} title={t('Lưu trữ tài liệu này?')} description={t('Người học không mở được nữa. Bạn có thể đưa về bản nháp và xuất bản lại bất cứ lúc nào.')}
        confirmLabel={t('Lưu trữ tài liệu')} busy={action.busy} error={action.error} onConfirm={() => changeStatus('archived', t('Đã lưu trữ tài liệu.'))} onClose={() => setDialog(null)}
      />
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </div>
  );
}

export default function LearningEditorPage() {
  const { orgId, moduleId } = useParams();
  const { orgContexts = [] } = useAuth();
  const api = useMemo(() => createLearningApi(orgId), [orgId]);
  const choicesApi = useMemo(() => createOrgAssessmentsApi(orgId), [orgId]);
  const found = useLoad((signal) => api.get(moduleId, { signal }), [api, moduleId]);
  const roles = orgContexts.find((item) => item.organizationPublicId === orgId)?.roles ?? [];
  if (!found.data) return found.error ? <CanonicalErrorAlert error={found.error} onRetry={found.reload} /> : <SkeletonCardList count={3} />;
  return <Editor key={found.data.id} api={api} choicesApi={choicesApi} base={pathOf(orgId, 'learning')} isOrgAdmin={roles.some((role) => String(role).toLowerCase() === 'org_admin')} initial={found.data} />;
}
