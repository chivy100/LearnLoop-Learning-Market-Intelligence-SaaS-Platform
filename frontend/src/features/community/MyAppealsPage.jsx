import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { appealsApi } from '../../api/appeals.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import { cleanSyntheticTitle } from '../../components/ui/display-hygiene.js';
import EmptyState from '../../components/ui/empty-state.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { t } from '../../i18n/locale.js';
import { useAction, useLoad } from '../assessment/use-request.js';
import { formatTimestamp, REPORT_REASON_LABELS } from './community-shared.js';
import { plainText } from './rich-text.js';

const OUTCOMES = {
  pending: t('Khiếu nại đang chờ xem lại'),
  upheld: t('Quyết định được giữ nguyên'),
  overturned: t('Khiếu nại được chấp nhận'),
};

function AppealForm({ item, onSent }) {
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <div><Button variant="secondary" onClick={() => setOpen(true)}>{t('Khiếu nại')}</Button></div>;
  async function send(event) {
    event.preventDefault();
    const sent = await action.run(() => appealsApi.file({ targetType: item.targetType, targetId: item.targetId, reason: reason.trim() }));
    if (sent) onSent();
  }
  return (
    <form className="grid gap-3" onSubmit={send}>
      <label className="field">
        <span>{t('Vì sao bạn cho rằng quyết định chưa đúng?')}</span>
        <textarea name={`appeal_${item.contentKey}`} autoFocus required rows="3" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        <small className="text-muted">{t('Mỗi quyết định chỉ khiếu nại được một lần. Người điều phối đọc được lời này.')}</small>
      </label>
      <CanonicalErrorAlert error={action.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={action.busy || !reason.trim()}>{action.busy ? t('Đang gửi…') : t('Gửi khiếu nại')}</Button>
        <Button variant="secondary" disabled={action.busy} onClick={() => { action.clear(); setOpen(false); }}>{t('Hủy')}</Button>
      </div>
    </form>
  );
}

/** What moderators hid or removed of the reader's own writing, and the way to ask for another look. */
export default function MyAppealsPage() {
  const list = useListQuery('decidedAt', 'desc');
  const rows = useLoad((signal) => appealsApi.mine({ signal, params: list.params }), [list.params]);
  const [notice, setNotice] = useState(null);
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader
        eyebrow={t('Cộng đồng học tập')} title={t('Nội dung của tôi bị ẩn hoặc gỡ')} description={t('Xem lý do và khiếu nại trong 14 ngày kể từ khi có quyết định.')}
        breadcrumbs={[{ label: t('Cộng đồng'), to: '/community' }, { label: t('Nội dung của tôi bị ẩn hoặc gỡ') }]}
      />
      <Card className="content-card grid gap-4">
        <ListControls list={list} label={t('Tìm theo nội dung hoặc nhóm')} sorts={[['decidedAt', t('Thời điểm quyết định')]]} pagination={rows.data?.pagination} />
        <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
        {rows.data === null ? !rows.error && <SkeletonCardList count={2} /> : rows.data.length === 0 ? (
          <EmptyState icon={ShieldCheck} title={list.q ? t('Không tìm thấy kết quả phù hợp') : t('Không có nội dung nào của bạn bị ẩn hoặc gỡ')} description={list.q ? t('Hãy thử từ khóa khác.') : undefined} />
        ) : (
          <ul className="grid list-none gap-3 p-0">
            {rows.data.map((item) => (
              <li key={item.contentKey} className="grid gap-3 rounded-xl border border-hairline bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="min-w-0 break-words text-base font-semibold text-ink">{plainText(item.excerpt)}</h2>
                  <span className="status-pill">{item.decision === 'remove' ? t('Đã bị gỡ') : t('Đã bị ẩn')}</span>
                </div>
                <p className="text-xs text-muted">{item.targetType === 'comment' ? t('Bình luận') : t('Bài viết')}<span className="ll-gap" />{cleanSyntheticTitle(item.groupName)}<span className="ll-gap" />{formatTimestamp(item.decidedAt)}</p>
                <p className="text-sm">{t('Lý do: {reason}', { reason: REPORT_REASON_LABELS[item.reasonCategory] ?? REPORT_REASON_LABELS.other })}</p>
                {item.appealStatus && (
                  <div className="grid gap-1 rounded-xl bg-subtle p-3 text-sm">
                    <strong>{OUTCOMES[item.appealStatus]}</strong>
                    {item.appealReason && <span className="break-words">{t('Bạn viết: {text}', { text: item.appealReason })}</span>}
                    {item.appealNote && <span className="break-words">{t('Người xem lại trả lời: {text}', { text: item.appealNote })}</span>}
                  </div>
                )}
                {item.canAppeal && <><p className="text-xs text-muted">{t('Khiếu nại được đến {date}', { date: formatTimestamp(item.appealUntil) })}</p><AppealForm item={item} onSent={() => { setNotice(t('Đã gửi khiếu nại. Bạn sẽ được báo khi có kết quả.')); rows.reload(); }} /></>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </div>
  );
}
