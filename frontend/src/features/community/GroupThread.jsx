import { useState } from 'react';
import ListControls from '../../components/ui/list-controls.jsx';
import StatusNotice from '../../components/ui/status-notice.jsx';
import EmptyState from '../../components/ui/empty-state.jsx';
import { Bookmark, Flag, MessageSquarePlus, MessageSquareText, ShieldCheck } from 'lucide-react';
import { t } from '../../i18n/locale.js';
import Button from '../../components/ui/button.jsx';
import { Link, useNavigate } from 'react-router-dom';
import { cleanSyntheticTitle } from '../../components/ui/display-hygiene.js';
import { communityApi } from '../../api/community.js';
import GroupActionDialog from './GroupActionDialog.jsx';
import GroupMembers from './GroupMembers.jsx';
import JoinGroupButton from './JoinGroupButton.jsx';
import PostCard from './PostCard.jsx';
import { isSameNameRefusal, visibilityLabel } from './community-shared.js';

export default function GroupThread({
  GroupVisIcon,
  busy,
  decideJoinRequest,
  expandedCommentsPostId,
  form,
  group,
  groupId,
  onReact,
  onBookmark,
  bookmarkingId,
  tags,
  joinRequests,
  memberList,
  members,
  onActionDone,
  onlyPostId,
  postList,
  set,
  setComposerOpen,
  setExpandedCommentsPostId,
  setForm,
  setNotice,
  setReportDetails,
  setReportReason,
  setReportAbout,
  setReportTarget,
  setRoleDialog,
  setShowModerators,
  showModerators,
  status,
  submit,
  thread,
}) {
  const navigate = useNavigate();
  // One decision waits for confirmation at a time; GroupActionDialog knows each kind.
  const [request, setRequest] = useState(null);
  const active = group?.status !== 'archived';
  const isOwner = group?.viewerRoleCode === 'group_owner';
  const isMember = ['member', 'group_moderator', 'group_owner'].includes(group?.viewerRoleCode);
  const canWrite = active && status === 'authenticated';
  const offer = group?.ownerOffer;
  const answerOffer = (decision, notice) => submit(null, async () => {
    await communityApi.decideOwnerOffer(groupId, decision);
    setNotice(notice);
  });
  // The author changes or removes their own text; everyone else in the group can report it.
  const contentActions = (type, item, className) => {
    if (!canWrite || !isMember) return null;
    if (!item.isMine) {
      return (
        <button
          type="button"
          className={className}
          aria-label={type === 'post' ? t('Báo cáo bài viết') : t('Báo cáo bình luận')}
          onClick={() => { setReportTarget({ type, id: item.id, authorPublicId: item.authorPublicId, authorName: item.authorDisplayName }); setReportAbout('content'); setReportReason(''); setReportDetails(''); }}
        >
          {type === 'post' && <Flag size={13} aria-hidden="true" />}
          <span className={type === 'post' ? 'sr-only sm:not-sr-only' : undefined}>{t('Báo cáo')}</span>
        </button>
      );
    }
    const content = { type, id: item.id, title: item.title, body: item.body, tags: item.tags, files: item.files };
    return (
      <>
        <button type="button" className={className} aria-label={type === 'post' ? t('Sửa bài viết') : t('Sửa bình luận')} onClick={() => setRequest({ kind: 'edit', content })}>{t('Sửa')}</button>
        <button type="button" className={className} aria-label={type === 'post' ? t('Xóa bài viết') : t('Xóa bình luận')} onClick={() => setRequest({ kind: 'delete', content })}>{t('Xóa')}</button>
      </>
    );
  };
  // The profile page only answers to people who share a study group, so names link for signed-in readers.
  const nameLink = (publicId, name) => (status === 'authenticated' && publicId
    ? <Link className="text-inherit hover:underline" to={`/profiles/${publicId}`}>{name}</Link>
    : name);
  const filtered = Boolean(postList.q) || Object.values(postList.filters).some(Boolean);
  const [groupEdit, setGroupEdit] = useState(null);
  const [sameName, setSameName] = useState(false);
  const canLeave = status === 'authenticated' && ['member', 'group_moderator'].includes(group?.viewerRoleCode);
  return (
    <div className="ll-dash-grid">
      <div className="grid gap-4 content-start">
        {!active && (
          <StatusNotice variant="info" title={t('Nhóm đã lưu trữ')}>
            <p>{isOwner ? t('Mọi người chỉ đọc được. Bạn khôi phục được nhóm khi cần dùng lại.') : t('Mọi người chỉ đọc được. Chỉ chủ nhóm khôi phục được.')}</p>
            {isOwner && <Button type="button" variant="primary" className="mt-2" disabled={busy} onClick={() => setRequest({ kind: 'restore' })}>{t('Khôi phục nhóm')}</Button>}
          </StatusNotice>
        )}
        {offer?.toMe && (
          <StatusNotice variant="info" title={t('Bạn được mời làm chủ nhóm này')}>
            <p>{t('Chủ nhóm quản lý thành viên, chỉ định điều phối viên và xử lý báo cáo vi phạm. Nếu đồng ý, bạn thay chủ nhóm hiện tại ngay.')}</p>
            <div className="button-row mt-2">
              <Button type="button" variant="primary" disabled={busy} onClick={() => answerOffer('accept', t('Bạn đã là chủ nhóm.'))}>{t('Đồng ý')}</Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => answerOffer('decline', t('Đã từ chối lời mời làm chủ nhóm.'))}>{t('Từ chối')}</Button>
            </div>
          </StatusNotice>
        )}
        {offer && !offer.toMe && (
          <StatusNotice variant="info" title={t('Đang chờ người nhận đồng ý')}>
            <p>{t('Bạn đã mời {name} làm chủ nhóm. Bạn vẫn là chủ nhóm cho đến khi người đó đồng ý.', { name: cleanSyntheticTitle(offer.to?.displayName) || t('Thành viên') })}</p>
            <Button type="button" variant="secondary" className="mt-2" disabled={busy} onClick={() => answerOffer('cancel', t('Đã hủy lời mời làm chủ nhóm.'))}>{t('Hủy lời mời')}</Button>
          </StatusNotice>
        )}
        {canWrite && !isMember && group?.visibility === 'public' && group?.membershipStatus !== 'blocked' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{t('Bạn đang xem nhóm công khai. Tham gia để bình luận, bày tỏ cảm nhận và báo cáo vi phạm.')}</p>
            <JoinGroupButton group={{ ...group, publicId: groupId }} disabled={busy} variant="primary" onJoined={(message) => { void submit(null, async () => { setNotice(message); }); }} />
          </div>
        )}
        {canLeave && (
          <div className="flex justify-end">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setRequest({ kind: 'leave' })}>{t('Rời nhóm')}</Button>
          </div>
        )}
        {onlyPostId ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted" role="status">{thread.posts.length === 0 ? t('Bài viết này không còn hiển thị.') : t('Bạn đang xem một bài viết.')}</p>
            <Link className="button button-secondary" to={`/community/groups/${encodeURIComponent(groupId)}`}>{t('Xem tất cả bài viết')}</Link>
          </div>
        ) : (
          <ListControls
            list={postList}
            label={t('Tìm trong thảo luận')}
            filters={[
              ['postType', t('Loại bài viết'), { discussion: t('Thảo luận'), q_and_a: t('Hỏi & đáp (Q&A)') }],
              ...(tags.length ? [['tag', t('Thẻ'), Object.fromEntries([...new Set([...tags, postList.filters.tag].filter(Boolean))].map((tag) => [tag, `#${tag}`]))]] : []),
              ...(status === 'authenticated' ? [['saved', t('Bài đã lưu'), { 1: t('Đã lưu') }]] : []),
            ]}
            sorts={[['createdAt', t('Thời điểm tạo')], ['title', t('Tiêu đề')], ['reactions', t('Nhiều cảm xúc')], ['comments', t('Nhiều bình luận')]]}
            pagination={thread.pagination}
          />
        )}
        {thread.posts.length === 0 ? !onlyPostId && (
          <EmptyState
            icon={MessageSquareText}
            title={filtered ? t('Không tìm thấy kết quả phù hợp') : t('Chưa có bài thảo luận nào')}
            description={filtered ? t('Hãy thử từ khóa hoặc bộ lọc khác.') : t('Hãy mở đầu cuộc trao đổi bằng một câu hỏi chuyên môn hoặc kinh nghiệm thực tế.')}
            action={filtered || !active || (status === 'authenticated' && !isMember) ? null :
              status === 'authenticated' ? (
                <Button type="button" variant="primary" onClick={() => setComposerOpen(true)}>
                  <MessageSquarePlus size={15} aria-hidden="true" />
                  {t('Chia sẻ kiến thức')}
                </Button>
              ) : (
                <Link className="button button-secondary" to="/login">{t('Đăng nhập để thảo luận')}</Link>
              )
            }
          />
        ) : (
          thread.posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              comments={thread.comments.filter((c) => String(c.postId) === String(post.id))}
              groupId={groupId}
              canWrite={canWrite}
              authenticated={status === 'authenticated'}
              busy={busy}
              form={form}
              set={set}
              setForm={setForm}
              submit={submit}
              setNotice={setNotice}
              showCommentForm={expandedCommentsPostId === post.id}
              setExpandedCommentsPostId={setExpandedCommentsPostId}
              onReact={onReact}
              onBookmark={onBookmark}
              bookmarking={bookmarkingId === post.id}
              onTag={(tag) => postList.filter('tag', tag)}
              contentActions={contentActions}
              nameLink={nameLink}
            />
          ))
        )}
      </div>

      <aside className="grid gap-4 content-start" aria-label={t('Thông tin nhóm học tập')}>
        <section className="ll-dash-panel grid gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-700">
            <GroupVisIcon size={14} aria-hidden="true" />
            <span>{visibilityLabel(group)}</span>
          </div>
          {group?.topic && (
            <div>
              <p className="text-xs text-muted">{t('Chủ đề chính')}</p>
              <p className="text-sm font-semibold text-ink mt-0.5">{group.topic}</p>
            </div>
          )}
          {status === 'authenticated' && (
            <Link to="/community/saved" className="button button-secondary w-full"><Bookmark size={15} aria-hidden="true" /><span>{t('Bài đã lưu')}</span></Link>
          )}
          {!onlyPostId && (
            <div>
              <p className="text-xs text-muted">{t('Số bài thảo luận hiện có')}</p>
              <p className="text-lg font-bold text-teal-900 tabular-nums mt-0.5">{thread.pagination?.total ?? thread.posts.length}</p>
            </div>
          )}
          {active && ['group_owner', 'group_moderator'].includes(group?.viewerRoleCode) && (
            <Link className="button button-secondary w-full" to={`/community/groups/${encodeURIComponent(groupId)}/moderation`}>
              <ShieldCheck size={15} aria-hidden="true" />
              <span>{t('Kiểm duyệt nhóm')}</span>
            </Link>
          )}
          <Link to="/community" className="text-xs font-semibold text-center pt-1">{t('← Xem tất cả nhóm học tập')}</Link>
        </section>

        {active && isOwner && group?.visibility === 'restricted' && (
          <section className="ll-dash-panel grid gap-3" aria-labelledby="group-requests-title">
            <h2 id="group-requests-title" className="ll-dash-panel-title">{t('Yêu cầu tham gia')}</h2>
            {joinRequests.items.length === 0 ? (
              <p className="text-xs text-muted">{t('Không có yêu cầu nào đang chờ.')}</p>
            ) : (
              <ul className="community-moderator-list">
                {joinRequests.items.map((request) => (
                  <li key={request.publicId}>
                    <strong className="text-xs text-ink">{cleanSyntheticTitle(request.displayName)}</strong>
                    <span className="flex gap-2">
                      <Button type="button" variant="primary" disabled={busy} aria-label={`${t('Duyệt')}: ${request.displayName}`} onClick={() => decideJoinRequest(request, 'approve')}>{t('Duyệt')}</Button>
                      <Button type="button" variant="secondary" disabled={busy} aria-label={`${t('Từ chối')}: ${request.displayName}`} onClick={() => decideJoinRequest(request, 'reject')}>{t('Từ chối')}</Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {joinRequests.hasMore && <p className="text-xs text-muted">{t('Còn yêu cầu khác, sẽ hiện sau khi bạn xử lý bớt.')}</p>}
          </section>
        )}

        {active && ['group_owner', 'group_moderator'].includes(group?.viewerRoleCode) && (
          <GroupMembers
            group={group}
            groupId={groupId}
            members={members}
            memberList={memberList}
            open={showModerators}
            onToggle={() => setShowModerators((value) => !value)}
            busy={busy}
            nameLink={nameLink}
            onChangeRole={(member, nextRole) => setRoleDialog({ member, nextRole })}
            onAction={setRequest}
            onUnblock={(member) => submit(null, async () => {
              await communityApi.unblockMember(groupId, member.publicId);
              setNotice(t('Đã bỏ chặn {name}. Người này xin tham gia lại được.', { name: cleanSyntheticTitle(member.displayName) }));
            })}
          />
        )}
        {active && isOwner && (
          <section className="ll-dash-panel grid gap-2" aria-labelledby="group-info-title">
            <h2 id="group-info-title" className="ll-dash-panel-title">{t('Thông tin nhóm')}</h2>
            {groupEdit ? (
              <form
                className="grid gap-2"
                onSubmit={(event) => submit(event, async () => {
                  try {
                    await communityApi.updateGroup(groupId, { ...groupEdit, charterAcknowledged: true, ...(sameName ? { allowDuplicateName: true } : {}) });
                  } catch (error) {
                    setSameName(isSameNameRefusal(error));
                    throw error;
                  }
                  setSameName(false);
                  setGroupEdit(null);
                  setNotice(t('Đã cập nhật thông tin nhóm.'));
                })}
              >
                <label className="field"><span>{t('Tên nhóm')}</span><input name="groupEditName" required maxLength={160} value={groupEdit.name} onChange={(e) => { setSameName(false); setGroupEdit({ ...groupEdit, name: e.target.value }); }} /></label>
                <label className="field"><span>{t('Chủ đề')}</span><input name="groupEditTopic" required maxLength={160} value={groupEdit.topic} onChange={(e) => setGroupEdit({ ...groupEdit, topic: e.target.value })} /></label>
                <label className="field"><span>{t('Mô tả (tùy chọn)')}</span><textarea name="groupEditDescription" maxLength={1000} value={groupEdit.description} onChange={(e) => setGroupEdit({ ...groupEdit, description: e.target.value })} /></label>
                <div className="button-row">
                  <Button type="button" variant="secondary" onClick={() => setGroupEdit(null)}>{t('Hủy')}</Button>
                  <Button type="submit" disabled={busy}>{sameName ? t('Vẫn dùng tên này') : t('Lưu thay đổi')}</Button>
                </div>
              </form>
            ) : (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setGroupEdit({ name: group.name ?? '', topic: group.topic ?? '', description: group.description ?? '' })}>{t('Sửa thông tin nhóm')}</Button>
            )}
          </section>
        )}
        {active && isOwner && (
          <section className="ll-dash-panel grid gap-2" aria-labelledby="group-archive-title">
            <h2 id="group-archive-title" className="ll-dash-panel-title">{t('Lưu trữ nhóm')}</h2>
            <p className="text-xs text-muted">{t('Thành viên vẫn đọc được nhưng không ai đăng bài nữa. Bạn khôi phục lại được. Nếu muốn rời nhóm, hãy mời người khác làm chủ trước.')}</p>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setRequest({ kind: 'archive' })}>{t('Lưu trữ nhóm')}</Button>
          </section>
        )}
      </aside>
      {request && (
        <GroupActionDialog
          request={request}
          groupId={groupId}
          onClose={() => setRequest(null)}
          onDone={(notice, { left = false } = {}) => {
            setRequest(null);
            if (left) navigate('/community');
            else onActionDone(notice);
          }}
        />
      )}
    </div>
  );
}
