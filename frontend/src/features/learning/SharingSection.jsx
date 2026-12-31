import { useState } from 'react';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import LoadingState from '../../components/ui/loading-state.jsx';
import { t } from '../../i18n/locale.js';
import { ConfirmDialog, Facts } from '../assessment/parts.jsx';
import { useAction, useLoad } from '../assessment/use-request.js';
import { audienceKey, percent } from './learning-model.js';

const nameOf = (audience) => (audience.cohortId === null ? t('Mọi người học của tổ chức') : audience.cohortName);

function ProgressDialog({ api, moduleId, audience, onClose }) {
  const progress = useLoad((signal) => api.progress(moduleId, audienceKey(audience), { signal }), [api, moduleId, audienceKey(audience)]);
  const { data } = progress;
  return (
    <Dialog open title={t('Tiến độ đọc')} description={nameOf(audience)} onClose={onClose}>
      <CanonicalErrorAlert error={progress.error} onRetry={progress.reload} />
      {!data ? (!progress.error && <LoadingState>{t('Đang tải…')}</LoadingState>) : (
        <div className="grid gap-4">
          <Facts items={[[t('Người học'), data.learnerCount], !data.totalsHidden && [t('Đã bắt đầu'), data.startedCount], !data.totalsHidden && [t('Đã xong'), data.finishedCount]]} />
          {data.totalsHidden && <p className="text-sm text-muted">{t('Nhóm có dưới 10 người học nên số liệu được ẩn để không lộ kết quả của từng người.')}</p>}
          {data.learners?.length > 0 && (
            <ul className="grid list-none gap-2 p-0">
              {data.learners.map((learner) => (
                <li key={learner.learnerId} className="grid gap-1 rounded-xl border border-hairline p-3 text-sm">
                  <span className="flex flex-wrap justify-between gap-2"><strong className="min-w-0 break-words">{learner.learnerName}</strong><span className="tabular-nums text-muted">{t('{done}/{total} phần', { done: learner.doneCount, total: data.itemCount })}</span></span>
                  <progress className="ll-meter" max={100} value={percent(learner.doneCount, data.itemCount)} aria-label={t('Tiến độ của {name}', { name: learner.learnerName })} />
                </li>
              ))}
            </ul>
          )}
          {data.learnerCount === 0 && <p className="text-sm text-muted">{t('Lớp này chưa có người học.')}</p>}
        </div>
      )}
      <div className="mt-3 flex justify-end"><Button onClick={onClose}>{t('Đóng')}</Button></div>
    </Dialog>
  );
}

/** Which classes read this module, and how far they are. */
export default function SharingSection({ api, choicesApi, data, isOrgAdmin, onChanged }) {
  const choices = useLoad((signal) => choicesApi.assigningChoices({ signal }), [choicesApi]);
  const action = useAction();
  const [target, setTarget] = useState('');
  const [dialog, setDialog] = useState(null);
  const shared = new Set(data.audiences.map(audienceKey));
  const mine = new Set((choices.data?.cohorts ?? []).map((cohort) => String(cohort.id)));
  const mayManage = (audience) => (audience.cohortId === null ? isOrgAdmin : isOrgAdmin || mine.has(audience.cohortId));
  const free = (choices.data?.cohorts ?? []).filter((cohort) => !shared.has(String(cohort.id)));
  const offersAll = isOrgAdmin && !shared.has('all');

  async function share(event) {
    event.preventDefault();
    const next = await action.run(() => api.share(data.id, target));
    if (next) { setTarget(''); onChanged(next, t('Đã chia sẻ. Người học vừa được báo.')); }
  }
  async function stop() {
    const next = await action.run(() => api.unshare(data.id, audienceKey(dialog.audience)));
    if (next) { setDialog(null); onChanged(next, t('Đã ngừng chia sẻ.')); }
  }
  return (
    <Card className="content-card grid gap-4">
      <h2>{t('Chia sẻ và tiến độ')}</h2>
      {data.status !== 'published' && <p className="text-sm text-muted">{t('Xuất bản tài liệu trước, rồi chọn lớp để chia sẻ.')}</p>}
      {data.audiences.length > 0 && (
        <ul className="grid list-none gap-2 p-0">
          {data.audiences.map((audience) => (
            <li key={audienceKey(audience)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline p-3">
              <span className="min-w-0 break-words font-semibold">{nameOf(audience)}</span>
              {mayManage(audience) && (
                <span className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setDialog({ kind: 'progress', audience })}>{t('Xem tiến độ')}</Button>
                  <Button variant="secondary" disabled={action.busy} onClick={() => { action.clear(); setDialog({ kind: 'stop', audience }); }}>{t('Ngừng chia sẻ')}</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <CanonicalErrorAlert error={choices.error} onRetry={choices.reload} />
      {data.status === 'published' && choices.data && (free.length > 0 || offersAll ? (
        <form className="flex flex-wrap items-end gap-3" onSubmit={share}>
          <label className="field min-w-0 flex-1 basis-60">
            <span>{t('Chia sẻ với')}</span>
            <select name="learning_audience" required value={target} onChange={(event) => setTarget(event.target.value)}>
              <option value="">{t('Chọn lớp')}</option>
              {offersAll && <option value="all">{t('Mọi người học của tổ chức')}</option>}
              {free.map((cohort) => <option key={cohort.id} value={cohort.id}>{cohort.name}</option>)}
            </select>
          </label>
          <Button type="submit" disabled={action.busy || !target}>{action.busy ? t('Đang chia sẻ…') : t('Chia sẻ')}</Button>
        </form>
      ) : data.audiences.length === 0 && <p className="text-sm text-muted">{t('Bạn chưa phụ trách lớp nào để chia sẻ.')}</p>)}
      {dialog?.kind !== 'stop' && <CanonicalErrorAlert error={action.error} />}
      {dialog?.kind === 'progress' && <ProgressDialog api={api} moduleId={data.id} audience={dialog.audience} onClose={() => setDialog(null)} />}
      <ConfirmDialog
        open={dialog?.kind === 'stop'} title={t('Ngừng chia sẻ tài liệu?')}
        description={dialog ? t('{name} sẽ không mở được tài liệu này nữa. Phần đã đánh dấu vẫn được giữ nếu bạn chia sẻ lại.', { name: nameOf(dialog.audience) }) : ''}
        confirmLabel={t('Ngừng chia sẻ')} busy={action.busy} error={action.error} onConfirm={stop} onClose={() => setDialog(null)}
      />
    </Card>
  );
}
