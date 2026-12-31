import { useCallback, useEffect, useRef, useState } from 'react';
import { communityApi } from '../../api/community.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import StatusNotice from '../../components/ui/status-notice.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { cleanSyntheticTitle } from '../../components/ui/display-hygiene.js';
import { intlLocale, t } from '../../i18n/locale.js';
import { REPORT_REASON_LABELS } from './community-shared.js';

const STATUS_LABELS = Object.freeze({ open: t('Đang chờ'), resolved: t('Đã xử lý'), dismissed: t('Đã bỏ qua') });
const moment = (value) => new Date(value).toLocaleString(intlLocale(), { dateStyle: 'short', timeStyle: 'short' });

/** Reports about how a member behaves. The group records what it did; removing someone is done on the member list. */
export default function MemberReports({ groupId }) {
  const list = useListQuery('createdAt', 'desc');
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState(null);
  const [failed, setFailed] = useState({});
  const [notice, setNotice] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    setError(null);
    try {
      const found = await communityApi.listMemberReports(groupId, { params: list.params });
      if (mine === latest.current) setItems(found);
    } catch (requestError) {
      if (mine === latest.current) setError(requestError);
    }
  }, [groupId, list.params]);

  useEffect(() => { void load(); }, [load]);

  async function decide(report, decision) {
    const note = (notes[report.reportId] ?? '').trim();
    if (busy || !note) return;
    setBusy(report.reportId);
    setNotice('');
    setFailed((current) => ({ ...current, [report.reportId]: null }));
    try {
      await communityApi.decideMemberReport(groupId, report.reportId, { decision, note });
      setNotice(t('Đã ghi nhận quyết định.'));
      await load();
    } catch (requestError) {
      setFailed((current) => ({ ...current, [report.reportId]: requestError }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-4" data-list-root>
      {notice && <Toast onDismiss={() => setNotice('')}>{notice}</Toast>}
      <CanonicalErrorAlert error={error} onRetry={load} />
      <ListControls list={list} label={t('Tìm theo tên thành viên')} filters={[['status', t('Trạng thái'), STATUS_LABELS]]} sorts={[['createdAt', t('Thời điểm tạo')]]} pagination={items?.pagination} />
      {items === null ? !error && <SkeletonCardList count={2} /> : items.length === 0 ? (
        <EmptyState
          title={list.q || list.filters.status ? t('Không tìm thấy kết quả phù hợp') : t('Chưa có báo cáo nào về thành viên')}
          description={list.q || list.filters.status ? t('Hãy thử từ khóa hoặc bộ lọc khác.') : t('Khi thành viên báo cáo cách cư xử của một người trong nhóm, báo cáo hiện ở đây.')}
        />
      ) : (
        <div className="community-list">
          {items.map((report) => (
            <article className="community-item" key={report.reportId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold text-teal-900">{t('Báo cáo về {name}', { name: cleanSyntheticTitle(report.memberName) || t('Thành viên') })}</h2>
                <span className="status-pill">{STATUS_LABELS[report.status] ?? report.status}</span>
              </div>
              <p className="text-sm text-text-secondary">{REPORT_REASON_LABELS[report.reasonCategory] ?? report.reasonCategory}<span className="ll-gap" />{moment(report.createdAt)}</p>
              {report.details && <p className="text-sm text-ink break-words">{report.details}</p>}
              <CanonicalErrorAlert error={failed[report.reportId]} />
              {report.status !== 'open' ? (
                <p className="fine-print mt-0 break-words">{t('{name} ghi: {note}', { name: cleanSyntheticTitle(report.handledByName) || t('Tài khoản đã đóng'), note: report.handledNote })}</p>
              ) : report.reportedByMe ? (
                <StatusNotice variant="info">{t('Bạn là người gửi báo cáo này nên một người điều phối khác sẽ xử lý.')}</StatusNotice>
              ) : (
                <form className="community-form mt-2" onSubmit={(event) => { event.preventDefault(); void decide(report, 'resolved'); }}>
                  <label className="field">
                    <span>{t('Ghi chú xử lý')}</span>
                    <textarea name={`memberReportNote_${report.reportId}`} required maxLength={500} rows="2" value={notes[report.reportId] ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [report.reportId]: event.target.value }))} />
                    <small className="text-muted">{t('Chủ nhóm và điều phối viên đọc được. Người bị báo cáo không thấy.')}</small>
                  </label>
                  <div className="button-row">
                    <Button type="submit" disabled={busy !== null || !(notes[report.reportId] ?? '').trim()}>{t('Đã xử lý')}</Button>
                    <Button type="button" variant="secondary" disabled={busy !== null || !(notes[report.reportId] ?? '').trim()} onClick={() => decide(report, 'dismissed')}>{t('Bỏ qua báo cáo')}</Button>
                  </div>
                </form>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
