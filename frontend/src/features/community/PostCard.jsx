import { Bookmark, MessageSquareText } from 'lucide-react';
import { communityApi } from '../../api/community.js';
import Button from '../../components/ui/button.jsx';
import { FileDownload, StoredImage } from '../../components/ui/stored-file.jsx';
import { cleanSyntheticTitle } from '../../components/ui/display-hygiene.js';
import { t } from '../../i18n/locale.js';
import { formatTimestamp } from './community-shared.js';
import MemberAvatar from './MemberAvatar.jsx';
import ReactionBar from './ReactionBar.jsx';
import RichText from './RichText.jsx';
import { isImage } from './post-draft.js';

export default function PostCard({
  post, comments, groupId, canWrite, authenticated, busy, form, set, setForm, submit, setNotice,
  showCommentForm, setExpandedCommentsPostId, onReact, onBookmark, bookmarking, onTag,
  contentActions, nameLink,
}) {
  const authorName = cleanSyntheticTitle(post.authorDisplayName) || t('Thành viên');
  const images = (post.files ?? []).filter(isImage);
  const documents = (post.files ?? []).filter((file) => !isImage(file));
  const reply = (parentId) => {
    setForm((v) => ({ ...v, comment: '', commentParentId: parentId, charterAcknowledged: false }));
    setExpandedCommentsPostId(post.id);
  };

  return (
    <article className="ll-post-card">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <MemberAvatar fileId={post.authorAvatarId} name={authorName} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink truncate">{nameLink(post.authorPublicId, authorName)}</p>
            <p className="text-xs text-muted flex flex-wrap items-center gap-1.5">
              <span>{post.postType === 'q_and_a' ? t('Hỏi & đáp') : t('Thảo luận')}</span>
              {post.createdAt && <span className="tabular-nums">{formatTimestamp(post.createdAt)}</span>}
              {post.editedAt && <span title={formatTimestamp(post.editedAt)}>{t('đã sửa')}</span>}
            </p>
          </div>
        </div>
        <span className={`status-pill ${post.postType === 'q_and_a' ? 'status-validated' : ''}`}>
          {post.postType === 'q_and_a' ? 'Q&A' : t('Thảo luận')}
        </span>
      </div>

      <div className="grid gap-2">
        <h2 className="text-xl font-semibold text-teal-900 leading-snug break-words">{post.title}</h2>
        <RichText text={post.body} />
      </div>

      {images.length > 0 && (
        <ul className={`grid gap-2 ${images.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {images.map((file) => (
            <li key={file.fileId}><StoredImage file={file} alt={file.alt || t('Ảnh đính kèm bài viết')} className="max-h-96 w-full rounded-xl border border-hairline object-contain" /></li>
          ))}
        </ul>
      )}
      {documents.length > 0 && <ul className="grid gap-1">{documents.map((file) => <li key={file.fileId}><FileDownload file={file} /></li>)}</ul>}
      {post.tags?.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('Thẻ của bài viết')}>
          {post.tags.map((tag) => (
            <li key={tag}><button type="button" className="ll-reaction-btn" title={t('Xem bài cùng thẻ {tag}', { tag })} onClick={() => onTag(tag)}>#{tag}</button></li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
        <ReactionBar item={post} authenticated={authenticated} disabled={!canWrite} onToggle={(type, key) => onReact('post', post, type, key)} />
        <div className="flex flex-wrap items-center gap-1.5">
          {canWrite && (
            <button
              type="button"
              className="ll-reaction-btn"
              aria-expanded={showCommentForm}
              onClick={() => {
                setForm((v) => ({ ...v, comment: '', commentParentId: null, charterAcknowledged: false }));
                setExpandedCommentsPostId(showCommentForm ? null : post.id);
              }}
            >
              <MessageSquareText size={14} aria-hidden="true" />
              <span>{t('Bình luận ({length})', { length: comments.length })}</span>
            </button>
          )}
          {authenticated && (
            <button type="button" className="ll-reaction-btn" aria-pressed={post.bookmarked ? 'true' : 'false'} disabled={bookmarking} onClick={() => onBookmark(post)}>
              <Bookmark size={14} aria-hidden="true" fill={post.bookmarked ? 'currentColor' : 'none'} />
              <span>{post.bookmarked ? t('Đã lưu') : t('Lưu bài')}</span>
            </button>
          )}
          {contentActions('post', post, 'll-reaction-btn')}
        </div>
      </div>

      {comments.length > 0 && (
        <div className="grid gap-2.5 pt-1">
          {comments.map((comment) => {
            const name = cleanSyntheticTitle(comment.authorDisplayName) || t('Thành viên');
            return (
              <div className="community-comment grid gap-1" key={comment.id}>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <MemberAvatar fileId={comment.authorAvatarId} name={name} size="sm" />
                  <span className="font-medium text-text-secondary">{nameLink(comment.authorPublicId, name)}</span>
                  {comment.editedAt && <span title={formatTimestamp(comment.editedAt)}>{t('đã sửa')}</span>}
                </div>
                <RichText text={comment.body} />
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                  <ReactionBar compact item={comment} authenticated={authenticated} disabled={!canWrite} onToggle={(type, key) => onReact('comment', comment, type, key)} />
                  {canWrite && Number(comment.depth) < 2 && <button type="button" className="text-button text-xs" onClick={() => reply(comment.id)}>{t('Trả lời')}</button>}
                  {contentActions('comment', comment, 'text-button text-xs')}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {canWrite && showCommentForm && (
        <form
          className="community-comment-form"
          onSubmit={(event) => submit(event, async () => {
            await communityApi.createComment(groupId, post.id, {
              body: form.comment,
              parentCommentId: form.commentParentId,
              charterAcknowledged: form.charterAcknowledged,
            });
            setForm((v) => ({ ...v, comment: '', commentParentId: null, charterAcknowledged: false }));
            setExpandedCommentsPostId(null);
            setNotice(t('Đã gửi bình luận.'));
          })}
        >
          <label className="field" htmlFor={`comment-body-${post.id}`}>
            <span>{form.commentParentId ? t('Trả lời bình luận') : t('Viết bình luận')}</span>
            <textarea id={`comment-body-${post.id}`} name={`commentBody_${post.id}`} required maxLength={1500} rows="2" value={form.comment} onChange={set('comment')} />
          </label>
          <label className="community-check" htmlFor={`comment-charter-${post.id}`}>
            <input id={`comment-charter-${post.id}`} name={`commentCharter_${post.id}`} type="checkbox" checked={form.charterAcknowledged} onChange={set('charterAcknowledged')} required />
            <span>{t('Tôi đã đọc và tuân thủ Quy ước cộng đồng.')}</span>
          </label>
          <div className="button-row">
            <Button type="submit" variant="primary" disabled={busy || !form.charterAcknowledged}>
              {form.commentParentId ? t('Gửi trả lời') : t('Gửi bình luận')}
            </Button>
            <Button type="button" variant="quiet" onClick={() => setExpandedCommentsPostId(null)}>{t('Hủy')}</Button>
          </div>
        </form>
      )}
    </article>
  );
}
