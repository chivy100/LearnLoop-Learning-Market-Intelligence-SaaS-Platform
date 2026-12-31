import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { communityApi } from '../api/community.js';
import CanonicalErrorAlert from '../components/CanonicalErrorAlert.jsx';
import Button from '../components/ui/button.jsx';
import EmptyState from '../components/ui/empty-state.jsx';
import ListControls from '../components/ui/list-controls.jsx';
import PageHeader from '../components/ui/page-header.jsx';
import { SkeletonCardList } from '../components/ui/skeleton.jsx';
import Toast from '../components/ui/toast.jsx';
import { useListQuery } from '../components/ui/use-list-query.js';
import { cleanSyntheticTitle } from '../components/ui/display-hygiene.js';
import { formatTimestamp } from '../features/community/community-shared.js';
import { plainText } from '../features/community/rich-text.js';
import { t } from '../i18n/locale.js';

/** The posts a person kept for later. Only they see this list. */
export default function SavedPostsPage() {
  const list = useListQuery('savedAt', 'desc');
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [notice, setNotice] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    setError(null);
    try {
      const found = await communityApi.listBookmarks({ params: list.params });
      if (mine === latest.current) setItems(found);
    } catch (requestError) {
      if (mine === latest.current) setError(requestError);
    }
  }, [list.params]);

  useEffect(() => { void load(); }, [load]);

  async function remove(item) {
    if (removing) return;
    setRemoving(item.postId);
    setNotice('');
    setError(null);
    try {
      await communityApi.setBookmark(item.groupPublicId, item.postId, false);
      setNotice(t('Đã bỏ lưu bài.'));
      await load();
    } catch (requestError) {
      setError(requestError);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="community-page grid gap-5 ll-enter">
      <PageHeader
        eyebrow={t('Cộng đồng học tập')}
        title={t('Bài đã lưu')}
        description={t('Những bài bạn giữ lại để đọc sau. Chỉ bạn thấy danh sách này.')}
        breadcrumbs={[{ label: t('Cộng đồng'), to: '/community' }, { label: t('Bài đã lưu') }]}
      />
      <CanonicalErrorAlert error={error} onRetry={load} />
      {notice && <Toast onDismiss={() => setNotice('')}>{notice}</Toast>}
      <div data-list-root>
        <ListControls list={list} label={t('Tìm trong bài đã lưu')} sorts={[['savedAt', t('Thời điểm lưu')], ['createdAt', t('Thời điểm tạo')]]} pagination={items?.pagination} />
        {items === null ? !error && <SkeletonCardList count={3} /> : items.length === 0 ? (
          <EmptyState
            icon={Bookmark}
            title={list.q ? t('Không tìm thấy kết quả phù hợp') : t('Chưa lưu bài nào')}
            description={list.q ? t('Hãy thử từ khóa khác.') : t('Bấm "Lưu bài" dưới một bài trong nhóm học tập để đọc lại sau.')}
            action={list.q ? null : <Link className="button button-secondary" to="/community">{t('Xem các nhóm học tập')}</Link>}
          />
        ) : (
          <ul className="grid gap-3">
            {items.map((item) => (
              <li key={item.postId} className="ll-post-card">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold break-words">
                    <Link className="text-teal-900 hover:underline" to={`/community/groups/${encodeURIComponent(item.groupPublicId)}?post=${item.postId}`}>{item.title}</Link>
                  </h2>
                  <p className="mt-1 text-xs text-muted">{cleanSyntheticTitle(item.groupName)}<span className="ll-gap" />{cleanSyntheticTitle(item.authorDisplayName) || t('Thành viên')}<span className="ll-gap" />{formatTimestamp(item.createdAt)}</p>
                  <p className="mt-2 text-sm text-text-secondary break-words">{plainText(item.excerpt)}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted">{t('Lưu ngày {date}', { date: formatTimestamp(item.savedAt) })}</span>
                  <Button type="button" variant="secondary" disabled={removing !== null} onClick={() => remove(item)}>{t('Bỏ lưu')}</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
