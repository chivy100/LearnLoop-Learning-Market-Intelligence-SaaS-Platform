import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { UserMinus, UserPlus, UsersRound } from 'lucide-react';
import { peopleApi } from '../../api/people.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import { Card } from '../../components/ui/card.jsx';
import { cleanSyntheticTitle } from '../../components/ui/display-hygiene.js';
import EmptyState from '../../components/ui/empty-state.jsx';
import ListControls from '../../components/ui/list-controls.jsx';
import PageHeader from '../../components/ui/page-header.jsx';
import { SkeletonCardList } from '../../components/ui/skeleton.jsx';
import Tabs from '../../components/ui/tabs.jsx';
import Toast from '../../components/ui/toast.jsx';
import { useListQuery } from '../../components/ui/use-list-query.js';
import { t } from '../../i18n/locale.js';
import { ConfirmDialog, useSkills } from '../assessment/parts.jsx';
import { useAction, useLoad } from '../assessment/use-request.js';
import MemberAvatar from './MemberAvatar.jsx';
import { formatTimestamp } from './community-shared.js';
import { plainText } from './rich-text.js';

const TABS = [['directory', t('Danh bạ')], ['following', t('Đang theo dõi')], ['feed', t('Bài mới')], ['followers', t('Người theo dõi bạn')]];
const profilePath = (userId) => `/profiles/${encodeURIComponent(userId)}`;
const SHOWN_WORDS = 6;

/** Follow or stop following. Stays usable by keyboard while the answer is on its way. */
export function FollowButton({ userId, name, followed, onChanged }) {
  const action = useAction();
  async function toggle() {
    const answer = await action.run(() => peopleApi.setFollow(userId, !followed));
    if (answer) onChanged(answer.followed);
  }
  return (
    <span className="grid gap-1">
      <Button variant={followed ? 'secondary' : 'primary'} disabled={action.busy} aria-label={followed ? t('Bỏ theo dõi {name}', { name }) : t('Theo dõi {name}', { name })} onClick={toggle}>
        {followed ? <UserMinus size={16} aria-hidden="true" /> : <UserPlus size={16} aria-hidden="true" />} {followed ? t('Bỏ theo dõi') : t('Theo dõi')}
      </Button>
      <CanonicalErrorAlert error={action.error} />
    </span>
  );
}

function Words({ label, items }) {
  if (items.length === 0) return null;
  return (
    <ul className="flex list-none flex-wrap gap-1.5 p-0" aria-label={label}>
      {items.slice(0, SHOWN_WORDS).map((word) => <li key={word} className="status-pill">{word}</li>)}
      {items.length > SHOWN_WORDS && <li className="self-center text-xs text-muted">{t('và {count} mục khác', { count: items.length - SHOWN_WORDS })}</li>}
    </ul>
  );
}

function PeopleList({ followingOnly }) {
  const skills = useSkills();
  const list = useListQuery('name');
  const rows = useLoad((signal) => (followingOnly ? peopleApi.following : peopleApi.directory)({ signal, params: list.params }), [followingOnly, list.params]);
  const narrowed = Boolean(list.q || list.filters.skill);
  const setFollowed = (userId, followed) => rows.setData(Object.assign(rows.data.map((row) => (row.userId === userId ? { ...row, followed } : row)), { pagination: rows.data.pagination }));
  return (
    <>
      <ListControls
        list={list} label={t('Tìm theo tên, tiêu đề, sở thích hoặc kỹ năng')} sorts={[['name', t('Tên')], ...(followingOnly ? [['followedAt', t('Ngày theo dõi')]] : [])]}
        filters={[['skill', t('Kỹ năng'), Object.fromEntries(skills.map((skill) => [skill.code, skill.name]))]]} pagination={rows.data?.pagination}
      />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? !rows.error && <SkeletonCardList count={3} /> : rows.data.length === 0 ? (
        <EmptyState
          icon={UsersRound} title={narrowed ? t('Không tìm thấy kết quả phù hợp') : followingOnly ? t('Bạn chưa theo dõi ai') : t('Chưa có ai trong danh bạ')}
          description={narrowed ? t('Hãy thử từ khóa khác.') : followingOnly ? t('Mở Danh bạ để tìm người học cùng quan tâm.') : t('Danh bạ chỉ gồm người chung nhóm học tập với bạn và đã tự bật có tên trong danh bạ.')}
        />
      ) : (
        <ul className="grid list-none gap-3 p-0">
          {rows.data.map((row) => (
            <li key={row.userId} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
              <div className="flex min-w-0 flex-1 basis-60 gap-3">
                <MemberAvatar fileId={row.avatarId} name={row.displayName} />
                <div className="grid min-w-0 gap-2">
                  <h2 className="break-words text-base font-semibold"><Link className="text-teal-900 hover:underline" to={profilePath(row.userId)}>{row.displayName}</Link></h2>
                  {row.headline && <p className="break-words text-sm text-text-secondary">{row.headline}</p>}
                  <Words label={t('Kỹ năng')} items={row.skills} />
                  {row.interests.length > 0 && <p className="break-words text-xs text-muted">{t('Sở thích: {value}', { value: row.interests.join(', ') })}</p>}
                </div>
              </div>
              <FollowButton userId={row.userId} name={row.displayName} followed={row.followed} onChanged={(followed) => setFollowed(row.userId, followed)} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Feed() {
  const list = useListQuery('createdAt', 'desc');
  const rows = useLoad((signal) => peopleApi.feed({ signal, params: list.params }), [list.params]);
  return (
    <>
      <ListControls list={list} label={t('Tìm theo tiêu đề hoặc người viết')} sorts={[['createdAt', t('Thời điểm tạo')]]} pagination={rows.data?.pagination} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? !rows.error && <SkeletonCardList count={3} /> : rows.data.length === 0 ? (
        <EmptyState icon={UsersRound} title={list.q ? t('Không tìm thấy kết quả phù hợp') : t('Chưa có bài nào')} description={list.q ? t('Hãy thử từ khóa khác.') : t('Bài của người bạn theo dõi, trong các nhóm bạn đọc được, sẽ hiện ở đây.')} />
      ) : (
        <ul className="grid list-none gap-3 p-0">
          {rows.data.map((item) => (
            <li key={item.postId} className="ll-post-card">
              <h2 className="break-words text-lg font-semibold"><Link className="text-teal-900 hover:underline" to={`/community/groups/${encodeURIComponent(item.groupPublicId)}?post=${item.postId}`}>{item.title}</Link></h2>
              <p className="text-xs text-muted"><Link className="text-teal-700 underline" to={profilePath(item.authorPublicId)}>{item.authorDisplayName}</Link><span className="ll-gap" />{cleanSyntheticTitle(item.groupName)}<span className="ll-gap" />{formatTimestamp(item.createdAt)}</p>
              <p className="break-words text-sm text-text-secondary">{plainText(item.excerpt)}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Followers() {
  const list = useListQuery('followedAt', 'desc');
  const rows = useLoad((signal) => peopleApi.followers({ signal, params: list.params }), [list.params]);
  const action = useAction();
  const [removing, setRemoving] = useState(null);
  const [notice, setNotice] = useState(null);
  async function remove() {
    if (!await action.run(() => peopleApi.removeFollower(removing.userId))) return;
    setRemoving(null);
    setNotice(t('Đã gỡ người theo dõi.'));
    rows.reload();
  }
  return (
    <>
      <ListControls list={list} label={t('Tìm theo tên')} sorts={[['followedAt', t('Ngày theo dõi')], ['name', t('Tên')]]} pagination={rows.data?.pagination} />
      <CanonicalErrorAlert error={rows.error} onRetry={rows.reload} />
      {rows.data === null ? !rows.error && <SkeletonCardList count={2} /> : rows.data.length === 0 ? (
        <EmptyState icon={UsersRound} title={list.q ? t('Không tìm thấy kết quả phù hợp') : t('Chưa có ai theo dõi bạn')} description={list.q ? t('Hãy thử từ khóa khác.') : t('Người khác chỉ theo dõi được khi bạn có tên trong danh bạ.')} />
      ) : (
        <ul className="grid list-none gap-3 p-0">
          {rows.data.map((row) => (
            <li key={row.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4">
              <span className="min-w-0 break-words">
                {row.profileOpen ? <Link className="font-semibold text-teal-900 hover:underline" to={profilePath(row.userId)}>{row.displayName}</Link> : <strong>{row.displayName}</strong>}
                <span className="block text-xs text-muted">{t('Theo dõi từ {date}', { date: formatTimestamp(row.followedAt) })}</span>
              </span>
              <Button variant="secondary" onClick={() => { action.clear(); setRemoving(row); }}>{t('Gỡ')}</Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null} title={t('Gỡ người theo dõi này?')} description={t('{name} không thấy bài của bạn trong mục Bài mới nữa và không được báo. Người đó vẫn theo dõi lại được khi bạn còn trong danh bạ.', { name: removing?.displayName ?? '' })}
        confirmLabel={t('Gỡ')} busy={action.busy} error={action.error} onConfirm={remove} onClose={() => setRemoving(null)}
      />
      {notice && <Toast onDismiss={() => setNotice(null)}>{notice}</Toast>}
    </>
  );
}

/** People who share a study group and chose to be found. */
export default function PeoplePage() {
  const [search, setSearch] = useSearchParams();
  const wanted = search.get('tab');
  const tab = TABS.some(([id]) => id === wanted) ? wanted : 'directory';
  const status = useLoad((signal) => peopleApi.status({ signal }), []);
  return (
    <div className="grid gap-5 ll-enter">
      <PageHeader
        eyebrow={t('Cộng đồng học tập')} title={t('Danh bạ thành viên')} description={t('Tìm và theo dõi người học chung nhóm với bạn.')}
        breadcrumbs={[{ label: t('Cộng đồng'), to: '/community' }, { label: t('Danh bạ thành viên') }]}
      />
      {status.data && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-xl border border-hairline bg-subtle px-4 py-3 text-sm">
          <span>{status.data.listed ? t('Bạn đang có tên trong danh bạ.') : t('Bạn chưa có tên trong danh bạ nên người khác không tìm hay theo dõi bạn được.')}</span>
          <Link className="inline-flex min-h-11 items-center font-medium text-teal-700 underline" to="/growth/profile">{status.data.listed ? t('Đổi trong hồ sơ') : t('Bật trong hồ sơ')}</Link>
        </p>
      )}
      <Tabs label={t('Danh bạ thành viên')} items={TABS} value={tab} onChange={(next) => setSearch({ tab: next }, { replace: true })} />
      <Card key={tab} className="content-card grid gap-4 ll-enter">
        {tab === 'directory' && <PeopleList followingOnly={false} />}
        {tab === 'following' && <PeopleList followingOnly />}
        {tab === 'feed' && <Feed />}
        {tab === 'followers' && <Followers />}
      </Card>
    </div>
  );
}
