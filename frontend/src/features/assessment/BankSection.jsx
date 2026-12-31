import { useState } from 'react';
import { Library, Plus } from 'lucide-react';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { t } from '../../i18n/locale.js';
import { PROBLEM_LABELS, TYPE_LABELS, formatNumber, newQuestion, newRubric, problemsOf } from './assessment-model.js';
import { SkillSelect, skillName, useSkills } from './parts.jsx';
import QuestionFields, { cleanQuestion } from './QuestionFields.jsx';
import RubricFields, { cleanRubric } from './RubricFields.jsx';
import { useAction, useLoad } from './use-request.js';

const KINDS = {
  questions: {
    title: () => t('Ngân hàng câu hỏi'), add: () => t('Thêm câu hỏi'), search: () => t('Tìm theo nội dung câu hỏi'),
    empty: () => t('Ngân hàng chưa có câu hỏi nào'), hint: () => t('Câu hỏi lưu ở đây dùng lại được cho nhiều đề.'),
    sorts: () => [['updatedAt', t('Mới cập nhật')], ['prompt', t('Nội dung')]],
    list: (api, options) => api.listQuestions(options),
    blank: () => ({ ...newQuestion(), skillCode: null }),
    edit: (row) => ({ ...newQuestion(row.type), ...row, explanation: row.explanation ?? '' }),
    save: (api, value) => api.saveQuestion(value.revision ? value.id : null, { ...cleanQuestion(value), skillCode: value.skillCode, ...(value.revision ? { revision: value.revision } : {}) }),
    setStatus: (api, row, status) => api.setQuestionStatus(row.id, { status, revision: row.revision }),
    name: (row) => row.prompt,
  },
  rubrics: {
    title: () => t('Bộ tiêu chí chấm'), add: () => t('Thêm bộ tiêu chí'), search: () => t('Tìm theo tên bộ tiêu chí'),
    empty: () => t('Chưa có bộ tiêu chí nào'), hint: () => t('Bộ tiêu chí giúp các người chấm cho điểm giống nhau với câu tự luận và bài nộp tệp.'),
    sorts: () => [['updatedAt', t('Mới cập nhật')], ['title', t('Tên')]],
    list: (api, options) => api.listRubrics(options),
    blank: () => newRubric(),
    edit: (row) => row,
    save: (api, value) => api.saveRubric(value.revision ? value.id : null, { ...cleanRubric(value), ...(value.revision ? { revision: value.revision } : {}) }),
    setStatus: (api, row, status) => api.setRubricStatus(row.id, { status, revision: row.revision }),
    name: (row) => row.title,
  },
};

function ItemDialog({ kind, api, initial, onClose, onSaved }) {
  const skills = useSkills();
  const action = useAction();
  const [value, setValue] = useState(initial);
  const problems = problemsOf(action.error);
  async function save(event) {
    event.preventDefault();
    if (await action.run(() => KINDS[kind].save(api, value))) onSaved();
  }
  return (
    <Dialog open title={initial.revision ? t('Sửa') : KINDS[kind].add()} onClose={() => { if (!action.busy) onClose(); }} closeOnBackdrop={false}>
      <form className="grid gap-4" onSubmit={save}>
        {kind === 'questions' ? (
          <>
            <QuestionFields value={value} onChange={setValue} />
            <SkillSelect skills={skills} value={value.skillCode} onChange={(skillCode) => setValue({ ...value, skillCode })} />
          </>
        ) : <RubricFields value={value} onChange={setValue} />}
        {problems.length > 0 ? (
          <ul className="field-error list-disc pl-5 text-sm" role="alert">{[...new Set(problems.map((problem) => PROBLEM_LABELS[problem.issue]))].map((line) => <li key={line}>{line}</li>)}</ul>
        ) : <CanonicalErrorAlert error={action.error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Hủy')}</Button>
          <Button type="submit" disabled={action.busy}>{action.busy ? t('Đang lưu…') : t('Lưu')}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Questions or rubrics that authors share inside one organization (or across LearnLoop's templates). */
export default function BankSection({ api, kind }) {
  const config = KINDS[kind];
  const skills = useSkills();
  const list = useListQuery('updatedAt', 'desc');
  const rows = useLoad((signal) => config.list(api, { signal, params: list.params }), [api, kind, list.params]);
  const action = useAction();
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState(null);
  async function toggle(row) {
    const next = row.status === 'active' ? 'archived' : 'active';
    if (!await action.run(() => config.setStatus(api, row, next))) return;
    setNotice(next === 'archived' ? t('Đã lưu trữ.') : t('Đã khôi phục.'));
    rows.reload();
  }
  return (
    <Card className="content-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{config.title()}</h2>
        <Button onClick={() => setEditing(config.blank())}><Plus size={16} aria-hidden="true" /> {config.add()}</Button>
      </div>
      <p className="mt-1 text-sm text-muted">{config.hint()}</p>
      <ListControls list={list} label={config.search()} sorts={config.sorts()} filters={[['status', t('Trạng thái'), { active: t('Đang dùng'), archived: t('Đã lưu trữ') }]]} pagination={rows.data?.pagination} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      <CanonicalErrorAlert error={action.error} />
      {rows.data === null ? (!rows.error && <div className="mt-4"><SkeletonCardList count={3} /></div>) : rows.data.length === 0 ? (
        <EmptyState className="mt-4" icon={Library} title={list.q || list.filters.status ? t('Không tìm thấy kết quả phù hợp') : config.empty()} />
      ) : (
        <ul className="mt-4 grid list-none gap-3 p-0">
          {rows.data.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
              <div className="min-w-0">
                <h3 className="break-words text-base font-semibold text-ink">{config.name(row)}</h3>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                  {row.status === 'archived' && <span className="status-pill">{t('Đã lưu trữ')}</span>}
                  {row.type && <span className="status-pill">{TYPE_LABELS[row.type]}</span>}
                  {row.totalPoints !== undefined && <span>{t('Tổng tối đa: {points} điểm', { points: formatNumber(row.totalPoints) })}</span>}
                  {row.skillCode && <span>{skillName(skills, row.skillCode)}</span>}
                  {row.authorName && <span>{row.authorName}</span>}
                </p>
              </div>
              {row.canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setEditing(config.edit(row))}>{t('Sửa')}</Button>
                  <Button variant="quiet" disabled={action.busy} onClick={() => toggle(row)}>{row.status === 'active' ? t('Lưu trữ') : t('Khôi phục')}</Button>
                </div>
              ) : <span className="text-sm text-muted">{t('Chỉ tác giả hoặc quản trị tổ chức sửa được.')}</span>}
            </li>
          ))}
        </ul>
      )}
      {editing && <ItemDialog kind={kind} api={api} initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNotice(t('Đã lưu.')); rows.reload(); }} />}
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </Card>
  );
}
