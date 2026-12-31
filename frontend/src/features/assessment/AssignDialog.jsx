import { useState } from 'react';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import Input from '../../components/ui/input.jsx';
import LoadingState from '../../components/ui/loading-state.jsx';
import { t } from '../../i18n/locale.js';
import { fromLocalInput } from './assessment-model.js';
import { useAction, useLoad } from './use-request.js';

const START = { targetType: 'cohort', cohortId: '', learnerIds: [], reviewerId: '', opensAt: '', dueAt: '', allowLate: false, maxAttempts: 1, note: '' };

/** Who gets the assessment, when, and how often they may try. */
export default function AssignDialog({ api, assessment, needsReviewer, onClose, onAssigned }) {
  const choices = useLoad((signal) => api.assigningChoices({ signal }), [api]);
  const action = useAction();
  const [form, setForm] = useState(START);
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const learners = useLoad((signal) => (form.targetType === 'individual' && form.cohortId ? api.cohortLearners(form.cohortId, { signal }) : Promise.resolve([])), [api, form.targetType, form.cohortId]);
  const data = choices.data;
  const nothingToChoose = data && data.cohorts.length === 0 && !data.mayAssignOrganization;

  async function assign(event) {
    event.preventDefault();
    const made = await action.run(() => api.assign({
      assessmentId: assessment.id,
      targetType: form.targetType,
      cohortId: form.targetType === 'organization' ? null : form.cohortId || null,
      ...(form.targetType === 'individual' ? { learnerIds: form.learnerIds } : {}),
      reviewerId: form.reviewerId || null,
      opensAt: fromLocalInput(form.opensAt),
      dueAt: fromLocalInput(form.dueAt),
      allowLate: Boolean(form.dueAt) && form.allowLate,
      maxAttempts: Number(form.maxAttempts) || 1,
      note: form.note.trim() || null,
    }));
    if (made) onAssigned(made);
  }
  const toggle = (publicId) => set({ learnerIds: form.learnerIds.includes(publicId) ? form.learnerIds.filter((id) => id !== publicId) : [...form.learnerIds, publicId] });
  const targets = [['cohort', t('Cả lớp')], ['individual', t('Một số người trong lớp')], ...(data?.mayAssignOrganization ? [['organization', t('Mọi người học trong tổ chức')]] : [])];

  return (
    <Dialog open title={t('Giao bài')} description={assessment.title} onClose={() => { if (!action.busy) onClose(); }} closeOnBackdrop={false}>
      <CanonicalErrorAlert error={choices.error} onRetry={choices.reload} />
      {!data ? (!choices.error && <LoadingState>{t('Đang tải danh sách lớp…')}</LoadingState>) : nothingToChoose ? (
        <EmptyState compact title={t('Bạn chưa phụ trách lớp nào đang mở')} description={t('Hãy nhờ quản trị tổ chức phân công lớp cho bạn ở trang Cơ cấu đào tạo.')} />
      ) : (
        <form className="grid gap-4" onSubmit={assign}>
          <fieldset className="grid gap-1">
            <legend className="mb-1 text-sm font-medium">{t('Giao cho')}</legend>
            {targets.map(([value, label]) => (
              <label key={value} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="assign_target" className="size-5 accent-teal-700" checked={form.targetType === value} onChange={() => set({ targetType: value, learnerIds: [] })} />
                {label}
              </label>
            ))}
          </fieldset>
          {form.targetType !== 'organization' && (
            <label className="field">
              <span>{t('Lớp')}</span>
              <select name="assign_cohort" required value={form.cohortId} onChange={(event) => set({ cohortId: event.target.value, learnerIds: [] })}>
                <option value="">{t('Chọn lớp')}</option>
                {data.cohorts.map((cohort) => <option key={cohort.id} value={cohort.id}>{t('{name} ({count} người học)', { name: cohort.name, count: cohort.learnerCount })}</option>)}
              </select>
            </label>
          )}
          {form.targetType === 'individual' && form.cohortId && (
            <fieldset className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-hairline p-3">
              <legend className="px-1 text-sm font-medium">{t('Chọn người học (đã chọn {count})', { count: form.learnerIds.length })}</legend>
              <CanonicalErrorAlert error={learners.error} onRetry={learners.reload} />
              {(learners.data ?? []).map((learner) => (
                <label key={learner.publicId} className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-5 accent-teal-700" checked={form.learnerIds.includes(learner.publicId)} onChange={() => toggle(learner.publicId)} />
                  {learner.displayName}
                </label>
              ))}
              {!learners.loading && learners.data?.length === 0 && <p className="text-sm text-muted">{t('Lớp này chưa có người học.')}</p>}
            </fieldset>
          )}
          <label className="field">
            <span>{t('Người chấm thêm (không bắt buộc)')}</span>
            <select name="assign_reviewer" value={form.reviewerId} onChange={(event) => set({ reviewerId: event.target.value })}>
              <option value="">{t('Giảng viên phụ trách lớp')}</option>
              {data.reviewers.map((reviewer) => <option key={reviewer.publicId} value={reviewer.publicId}>{reviewer.displayName}</option>)}
            </select>
            {needsReviewer && <small>{t('Đề này có câu cần người chấm. Lớp phải có giảng viên phụ trách, hoặc bạn chọn người chấm ở đây.')}</small>}
          </label>
          <div className="grid gap-4">
            <label className="field"><span>{t('Mở từ (không bắt buộc)')}</span><Input name="assign_opens" type="datetime-local" value={form.opensAt} onChange={(event) => set({ opensAt: event.target.value })} /></label>
            <label className="field"><span>{t('Hạn nộp (không bắt buộc)')}</span><Input name="assign_due" type="datetime-local" min={form.opensAt || undefined} value={form.dueAt} onChange={(event) => set({ dueAt: event.target.value })} /></label>
          </div>
          {form.dueAt && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-teal-700" checked={form.allowLate} onChange={(event) => set({ allowLate: event.target.checked })} />
              {t('Vẫn nhận bài nộp muộn')}
            </label>
          )}
          <label className="field"><span>{t('Số lần làm')}</span><Input name="assign_attempts" type="number" min={1} max={10} required value={form.maxAttempts} onChange={(event) => set({ maxAttempts: event.target.value })} /></label>
          <label className="field"><span>{t('Lời dặn (không bắt buộc)')}</span><textarea name="assign_note" rows={2} maxLength={1000} value={form.note} onChange={(event) => set({ note: event.target.value })} /></label>
          <CanonicalErrorAlert error={action.error} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={action.busy} onClick={onClose}>{t('Hủy')}</Button>
            <Button type="submit" disabled={action.busy || (form.targetType === 'individual' && form.learnerIds.length === 0)}>{action.busy ? t('Đang giao…') : t('Giao bài')}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
