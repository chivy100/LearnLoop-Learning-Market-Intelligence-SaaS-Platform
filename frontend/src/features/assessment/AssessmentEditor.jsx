import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, BookmarkPlus, Copy, Library, Plus, Send, Trash2 } from 'lucide-react';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import Input from '../../components/ui/input.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { useUnsavedWarning } from '../../components/use-unsaved-warning.js';
import { t } from '../../i18n/locale.js';
import AssignDialog from './AssignDialog.jsx';
import { ASSESSMENT_STATUS, TYPE_LABELS, contentPoints, formatMoment, formatNumber, newId, newQuestion, problemsOf, questionPoints } from './assessment-model.js';
import { ConfirmDialog, ProblemList, SkillSelect, StatusPill, useSkills } from './parts.jsx';
import QuestionFields, { cleanContent, cleanQuestion } from './QuestionFields.jsx';
import { useAction, useLoad } from './use-request.js';

const toQuestion = (item) => ({ ...newQuestion(item.type), ...item, explanation: item.explanation ?? '', rubric: item.rubric ?? null });
const toForm = (data) => ({
  title: data.title,
  skillCode: data.skillCode ?? null,
  isPractice: data.isPractice,
  content: { ...data.content, instructions: data.content.instructions ?? '', timeLimitMinutes: data.content.timeLimitMinutes ?? '', items: data.content.items.map(toQuestion) },
});

/** Picks questions from the shared bank; a copy goes into the assessment, so later edits stay here. */
function BankPicker({ api, onPick, onClose }) {
  const list = useListQuery('updatedAt', 'desc');
  const questions = useLoad((signal) => api.listQuestions({ signal, params: { ...list.params, status: 'active' } }), [api, list.params]);
  const [added, setAdded] = useState([]);
  return (
    <Dialog open title={t('Lấy từ ngân hàng câu hỏi')} onClose={onClose}>
      <ListControls list={list} label={t('Tìm theo nội dung câu hỏi')} sorts={[['updatedAt', t('Mới cập nhật')], ['prompt', t('Nội dung')]]} filters={[['type', t('Loại câu hỏi'), TYPE_LABELS]]} pagination={questions.data?.pagination} />
      <CanonicalErrorAlert error={questions.error} onRetry={questions.reload} />
      {questions.data === null ? (!questions.error && <SkeletonCardList count={2} />) : questions.data.length === 0 ? (
        <EmptyState compact title={t('Không có câu hỏi phù hợp')} />
      ) : (
        <ul className="grid list-none gap-2 p-0">
          {questions.data.map((question) => (
            <li key={question.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline p-3">
              <span className="min-w-0 flex-1 break-words text-sm"><span className="status-pill mr-2">{TYPE_LABELS[question.type]}</span>{question.prompt}</span>
              <Button variant="secondary" disabled={added.includes(question.id)} onClick={() => { onPick(question); setAdded([...added, question.id]); }}>
                {added.includes(question.id) ? t('Đã thêm') : t('Thêm')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex justify-end"><Button onClick={onClose}>{t('Xong')}</Button></div>
    </Dialog>
  );
}

function Editor({ api, base, platform, assignmentsPath, detail }) {
  const navigate = useNavigate();
  const skills = useSkills();
  const [data, setData] = useState(detail.data);
  const [form, setForm] = useState(() => toForm(detail.data));
  const [saved, setSaved] = useState(() => JSON.stringify(toForm(detail.data)));
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const [newType, setNewType] = useState('single');
  const action = useAction();
  const dirty = JSON.stringify(form) !== saved;
  const locked = !data.canEdit || data.status === 'retired';
  const rubrics = useLoad((signal) => (locked ? Promise.resolve([]) : api.listRubrics({ signal, params: { status: 'active', limit: 50 } })), [api, locked]);
  useUnsavedWarning(dirty);

  const setContent = (patch) => setForm((current) => ({ ...current, content: { ...current.content, ...patch } }));
  const items = form.content.items;
  const setItems = (next) => setContent({ items: next });
  const move = (index, step) => { const next = [...items]; [next[index], next[index + step]] = [next[index + step], next[index]]; setItems(next); };

  function accept(next) {
    const value = toForm(next);
    setData(next);
    setForm(value);
    setSaved(JSON.stringify(value));
  }
  const draftBody = () => ({ title: form.title, skillCode: form.skillCode, ...(platform ? { isPractice: form.isPractice } : {}), content: cleanContent(form.content), revision: data.revision });

  async function save() {
    const next = await action.run(() => api.saveDraft(data.id, draftBody()));
    if (next) { accept(next); setNotice(t('Đã lưu bản nháp.')); }
  }
  async function publish() {
    let current = data;
    const next = await action.run(async () => {
      // What is on screen is what gets published.
      if (dirty) { current = await api.saveDraft(data.id, draftBody()); accept(current); }
      return api.act(data.id, 'publish', current.revision);
    });
    setDialog(null);
    if (next) { accept(next); setNotice(t('Đã xuất bản. Bạn có thể giao bài ngay.')); }
  }
  async function change(name, message) {
    const next = await action.run(() => api.act(data.id, name, data.revision));
    setDialog(null);
    if (next) { accept(next); setNotice(message); }
  }
  async function copy() {
    const made = await action.run(() => api.copyAssessment(data.id));
    if (made) navigate(`${base}/library/${encodeURIComponent(made.id)}`);
  }
  async function keep(item) {
    if (await action.run(() => api.saveQuestion(null, { ...cleanQuestion(item), skillCode: form.skillCode }))) setNotice(t('Đã lưu câu hỏi vào ngân hàng.'));
  }

  const publishable = data.status === 'draft' || data.status === 'published';
  const needsPublish = data.status === 'draft' || data.hasUnpublishedChanges || dirty;
  const problems = problemsOf(action.error);
  const latest = data.versions[0];

  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader
        breadcrumbs={[{ label: platform ? t('Đề mẫu và bài tự luyện') : t('Bài đánh giá'), to: platform ? base : `${base}?tab=library` }, { label: data.title || t('Đề chưa đặt tên') }]}
        title={data.title || t('Đề chưa đặt tên')}
        description={t('{count} câu hỏi · {points} điểm', { count: items.length, points: formatNumber(contentPoints(form.content)) })}
        actions={(
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill status={data.status} labels={ASSESSMENT_STATUS} />
            {dirty && <span className="status-pill status-candidate" role="status">{t('Chưa lưu')}</span>}
          </span>
        )}
      />
      {!data.canEdit && <p className="text-sm text-muted">{t('Bạn xem được đề này. Chỉ tác giả hoặc quản trị tổ chức sửa được; bạn có thể chép thành đề của mình.')}</p>}
      {data.status === 'retired' && <p className="text-sm text-muted">{t('Đề đã ngừng dùng nên không giao mới được. Bài đã giao vẫn làm và chấm bình thường.')}</p>}

      <form className="grid gap-5" onSubmit={(event) => { event.preventDefault(); if (event.nativeEvent.submitter?.value === 'publish') setDialog('publish'); else void save(); }}>
        <fieldset disabled={locked} className="grid min-w-0 gap-5 border-0 p-0">
          <Card className="content-card grid gap-4">
            <h2>{t('Thông tin chung')}</h2>
            <label className="field"><span>{t('Tên đề')}</span><Input name="assessment_title" required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <SkillSelect skills={skills} value={form.skillCode} onChange={(skillCode) => setForm({ ...form, skillCode })} hint={platform ? null : t('Khi người chấm cho đạt, kỹ năng này được ghi là đã đánh giá.')} />
            {platform && (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-teal-700" checked={form.isPractice} onChange={(event) => setForm({ ...form, isPractice: event.target.checked })} />
                {t('Là bài tự luyện cho mọi người học')}
              </label>
            )}
            <label className="field"><span>{t('Hướng dẫn cho người làm (không bắt buộc)')}</span><textarea name="assessment_instructions" rows={3} maxLength={4000} value={form.content.instructions} onChange={(event) => setContent({ instructions: event.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field"><span>{t('Điểm đạt (% tổng điểm)')}</span><Input name="assessment_pass" type="number" min={1} max={100} required value={form.content.passPct} onChange={(event) => setContent({ passPct: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
              <label className="field"><span>{t('Giới hạn thời gian (phút, để trống nếu không)')}</span><Input name="assessment_minutes" type="number" min={5} max={300} value={form.content.timeLimitMinutes} onChange={(event) => setContent({ timeLimitMinutes: event.target.value === '' ? '' : Number(event.target.value) })} /></label>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-teal-700" checked={form.content.showAnswers} onChange={(event) => setContent({ showAnswers: event.target.checked })} />
              {t('Cho người học xem đáp án sau khi không ai nộp được nữa')}
            </label>
          </Card>

          {items.map((item, index) => (
            <Card key={item.id} className="content-card ll-enter">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2>{t('Câu {number}', { number: index + 1 })} <span className="text-sm font-normal text-muted">· {t('{points} điểm', { points: formatNumber(questionPoints(item)) })}</span></h2>
                <span className="flex gap-1">
                  <button type="button" className="ll-icon-button" disabled={index === 0} aria-label={t('Đưa câu {number} lên', { number: index + 1 })} title={t('Đưa câu {number} lên', { number: index + 1 })} onClick={() => move(index, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
                  <button type="button" className="ll-icon-button" disabled={index === items.length - 1} aria-label={t('Đưa câu {number} xuống', { number: index + 1 })} title={t('Đưa câu {number} xuống', { number: index + 1 })} onClick={() => move(index, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                  <button type="button" className="ll-icon-button" aria-label={t('Lưu câu {number} vào ngân hàng', { number: index + 1 })} title={t('Lưu câu {number} vào ngân hàng', { number: index + 1 })} disabled={action.busy} onClick={() => keep(item)}><BookmarkPlus size={16} aria-hidden="true" /></button>
                  <button type="button" className="ll-icon-button" aria-label={t('Xóa câu {number}', { number: index + 1 })} title={t('Xóa câu {number}', { number: index + 1 })} onClick={() => setDialog({ remove: index })}><Trash2 size={16} aria-hidden="true" /></button>
                </span>
              </div>
              <div className="mt-3">
                <QuestionFields value={item} withScore onlySingle={platform && form.isPractice} rubrics={rubrics.data ?? []} onChange={(next) => setItems(items.map((entry, at) => (at === index ? next : entry)))} />
              </div>
            </Card>
          ))}

          {!locked && (
            <Card className="content-card">
              {items.length === 0 && <EmptyState compact title={t('Đề chưa có câu hỏi')} description={t('Thêm câu mới hoặc lấy từ ngân hàng câu hỏi.')} />}
              <div className="flex flex-wrap items-end gap-2">
                <label className="field">
                  <span>{t('Loại câu hỏi mới')}</span>
                  <select name="new_question_type" value={newType} onChange={(event) => setNewType(event.target.value)}>
                    {Object.entries(TYPE_LABELS).filter(([type]) => !(platform && form.isPractice) || type === 'single').map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                  </select>
                </label>
                <Button variant="secondary" disabled={items.length >= 100} onClick={() => setItems([...items, newQuestion(platform && form.isPractice ? 'single' : newType)])}><Plus size={16} aria-hidden="true" /> {t('Thêm câu hỏi')}</Button>
                <Button variant="secondary" disabled={items.length >= 100} onClick={() => setDialog('bank')}><Library size={16} aria-hidden="true" /> {t('Lấy từ ngân hàng')}</Button>
              </div>
            </Card>
          )}
        </fieldset>

        {problems.length > 0 ? <ProblemList problems={problems} /> : <CanonicalErrorAlert error={action.error} />}
        {problems.length === 0 && data.status === 'draft' && !dirty && <ProblemList problems={data.problems} />}

        <Card className="content-card flex flex-wrap items-center gap-2">
          {!locked && <Button type="submit" value="save" variant="secondary" disabled={action.busy || !dirty}>{t('Lưu bản nháp')}</Button>}
          {!locked && publishable && <Button type="submit" value="publish" disabled={action.busy || !needsPublish}>{t('Xuất bản')}</Button>}
          {!platform && data.status === 'published' && <Button variant={needsPublish ? 'secondary' : 'primary'} disabled={action.busy} onClick={() => setDialog('assign')}><Send size={16} aria-hidden="true" /> {t('Giao bài')}</Button>}
          <Button variant="quiet" disabled={action.busy} onClick={copy}><Copy size={16} aria-hidden="true" /> {t('Chép thành đề mới')}</Button>
          {data.canEdit && data.status === 'published' && <Button variant="quiet" disabled={action.busy} onClick={() => setDialog('retire')}>{t('Ngừng dùng')}</Button>}
          {data.canEdit && data.status === 'retired' && <Button variant="secondary" disabled={action.busy} onClick={() => change('restore', t('Đã đưa đề về bản nháp.'))}>{t('Dùng lại')}</Button>}
        </Card>
      </form>

      {data.versions.length > 0 && (
        <Card className="content-card">
          <h2>{t('Các phiên bản đã xuất bản')}</h2>
          <p className="mt-1 text-sm text-muted">{t('Bài đã giao giữ nguyên phiên bản lúc giao.')}</p>
          <ul className="mt-3 grid list-none gap-2 p-0">
            {data.versions.map((version) => (
              <li key={version.versionNo} className="rounded-xl bg-subtle px-3 py-2 text-sm">
                <strong>{t('Phiên bản {number}', { number: version.versionNo })}</strong> · {version.title} · {t('{points} điểm', { points: formatNumber(version.totalPoints) })} · {formatMoment(version.publishedAt)}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {dialog === 'bank' && <BankPicker api={api} onClose={() => setDialog(null)} onPick={(question) => setForm((current) => ({ ...current, content: { ...current.content, items: [...current.content.items, { ...toQuestion({ ...question, points: 1, rubric: null }), id: newId(), skillCode: undefined }] } }))} />}
      {dialog === 'assign' && <AssignDialog api={api} assessment={data} needsReviewer={latest?.needsReviewer} onClose={() => setDialog(null)} onAssigned={(assignment) => navigate(`${assignmentsPath}/${encodeURIComponent(assignment.id)}`, { state: { notice: t('Đã giao bài.') } })} />}
      <ConfirmDialog open={dialog === 'publish'} title={t('Xuất bản đề này?')} description={t('Người học làm đúng nội dung của phiên bản được giao. Sửa sau này sẽ tạo phiên bản mới.')} confirmLabel={t('Xuất bản')} busy={action.busy} onConfirm={publish} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'retire'} title={t('Ngừng dùng đề này?')} description={t('Không giao mới được nữa. Bài đã giao vẫn làm và chấm bình thường.')} confirmLabel={t('Ngừng dùng')} busy={action.busy} onConfirm={() => change('retire', t('Đã ngừng dùng đề.'))} onClose={() => setDialog(null)} />
      <ConfirmDialog
        open={dialog?.remove !== undefined}
        title={t('Xóa câu {number}?', { number: (dialog?.remove ?? 0) + 1 })}
        description={t('Câu hỏi bị bỏ khỏi bản nháp. Phiên bản đã xuất bản không đổi.')}
        confirmLabel={t('Xóa câu hỏi')}
        danger
        onConfirm={() => { setItems(items.filter((_item, at) => at !== dialog.remove)); setDialog(null); }}
        onClose={() => setDialog(null)}
      />
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </div>
  );
}

export default function AssessmentEditor({ api, base, platform = false, assignmentsPath = null, assessmentId }) {
  const detail = useLoad((signal) => api.getAssessment(assessmentId, { signal }), [api, assessmentId]);
  // The page is kept while another assessment loads, so the old draft is never saved onto the new id.
  if (detail.data?.id !== assessmentId) {
    return (
      <div className="grid gap-5">
        <CanonicalErrorAlert error={detail.error} onRetry={detail.reload} />
        {!detail.error && <SkeletonCardList count={3} />}
      </div>
    );
  }
  return <Editor key={assessmentId} api={api} base={base} platform={platform} assignmentsPath={assignmentsPath} detail={detail} />;
}
