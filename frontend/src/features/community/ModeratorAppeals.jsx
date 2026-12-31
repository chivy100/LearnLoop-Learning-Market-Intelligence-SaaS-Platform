import { useState } from 'react';
import { appealsApi } from '../../api/appeals.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { cleanSyntheticTitle } from '../../components/ui/display-hygiene.js';
import EmptyState from '../../components/ui/empty-state.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import StatusNotice from '../../components/ui/status-notice.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { t } from '../../i18n/locale.js';
import { useAction, useLoad } from '../assessment/use-request.js';
import { formatTimestamp, MODERATION_DECISION_LABELS, REPORT_REASON_LABELS } from './community-shared.js';
import { plainText } from './rich-text.js';

const STATUSES = { pending: t('Đang chờ'), upheld: t('Giữ nguyên quyết định'), overturned: t('Đã hiện lại nội dung') };
const BLOCKED = {
  own_content: t('Đây là nội dung của bạn nên người khác sẽ xem lại.'),
  own_report: t('Bạn là người gửi báo cáo này nên người khác sẽ xem lại.'),
  own_decision: t('Bạn là người ra quyết định này nên người khác sẽ xem lại.'),
  affiliation: t('Bạn thuộc tổ chức này nên một kiểm duyệt viên khác sẽ xem lại.'),
};

function Decide({ item, groupId, onDone }) {
  const action = useAction();
  const [note, setNote] = useState('');
  const decide = async (decision) => {
    const done = await action.run(() => appealsApi.decide({ groupId, appealId: item.appealId, payload: { decision, note: note.trim() } }));
    if (done) onDone();
  };
  const disabled = action.busy || !note.trim();
  return (
    <form className="community-form mt-2" onSubmit={(event) => event.preventDefault()}>
      {item.selfReview && <StatusNotice variant="info">{t('Bạn là người ra quyết định này. Không còn ai khác xem lại được nên bạn xem lại chính quyết định của mình.')}</StatusNotice>}
      <label className="field">
        <span>{t('Trả lời tác giả')}</span>
        <textarea name={`appealNote_${item.appealId}`} required rows="3" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        <small className="text-muted">{t('Tác giả đọc được câu trả lời này nhưng không thấy tên bạn.')}</small>
      </label>
      <CanonicalErrorAlert error={action.error} />
      <div className="button-row">
        <Button disabled={disabled} onClick={() => decide('overturned')}>{t('Hiện lại nội dung')}</Button>
        <Button variant="secondary" disabled={disabled} onClick={() => decide('upheld')}>{t('Giữ nguyên quyết định')}</Button>
      </div>
    </form>
  );
}

/** Authors asking for another look at a decision, for a group or, without a group, for the platform. */
export default function ModeratorAppeals({ groupId }) {
  const list = useListQuery('createdAt');
  const rows = useLoad((signal) => appealsApi.waiting({ groupId, signal, params: list.params }), [groupId, list.params]);
  const [notice, setNotice] = useState(null);
  const narrowed = Boolean(list.q || list.filters.status);
  return (
    <div className="mt-4" data-list-root>
      <ListControls list={list} label={t('Tìm trong khiếu nại')} filters={[['status', t('Trạng thái'), STATUSES]]} sorts={[['createdAt', t('Thời điểm tạo')]]} pagination={rows.data?.pagination} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? !rows.error && <SkeletonCardList count={2} /> : rows.data.length === 0 ? (
        <EmptyState title={narrowed ? t('Không tìm thấy kết quả phù hợp') : t('Chưa có khiếu nại nào')} description={narrowed ? t('Hãy thử từ khóa hoặc bộ lọc khác.') : t('Khi tác giả khiếu nại việc ẩn hoặc gỡ nội dung, khiếu nại hiện ở đây.')} />
      ) : (
        <div className="community-list">
          {rows.data.map((item) => (
            <article className="community-item" key={item.appealId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="min-w-0 break-words text-lg font-semibold text-teal-900">{item.contentTitle || t('Bình luận')}</h2>
                <span className="status-pill">{STATUSES[item.status]}</span>
              </div>
              <p className="fine-print mt-0">{t('Tác giả: {value}', { value: item.authorDisplayName || t('Tài khoản đã đóng') })}{!groupId && <><span className="ll-gap" />{cleanSyntheticTitle(item.groupName)}</>}</p>
              <p className="break-words text-sm text-ink">{plainText(item.contentBody ?? '')}</p>
              <dl className="grid gap-1 rounded-xl border border-hairline bg-subtle p-3 text-sm">
                <div><dt className="inline font-semibold">{t('Quyết định')}: </dt><dd className="inline">{MODERATION_DECISION_LABELS[`${item.decision}_content`]}<span className="ll-gap" />{REPORT_REASON_LABELS[item.reasonCategory] ?? REPORT_REASON_LABELS.other}<span className="ll-gap" />{formatTimestamp(item.decidedAt)}</dd></div>
                <div><dt className="inline font-semibold">{t('Người quyết định')}: </dt><dd className="inline">{item.decidedByName}</dd></div>
                <div><dt className="inline font-semibold">{t('Lý do kiểm duyệt')}: </dt><dd className="inline break-words">{item.decisionReason}</dd></div>
                {item.appealReason && <div><dt className="inline font-semibold">{t('Tác giả viết')}: </dt><dd className="inline break-words">{item.appealReason}</dd></div>}
                {item.appealNote && <div><dt className="inline font-semibold">{t('Trả lời của {name}', { name: item.appealDecidedBy })}: </dt><dd className="inline break-words">{item.appealNote}</dd></div>}
              </dl>
              {item.status === 'pending' && (item.blockedBecause
                ? <StatusNotice variant="info">{BLOCKED[item.blockedBecause]}</StatusNotice>
                : <Decide item={item} groupId={groupId} onDone={() => { setNotice(t('Đã ghi nhận quyết định.')); rows.reload(); }} />)}
            </article>
          ))}
        </div>
      )}
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </div>
  );
}
