import { useCallback, useEffect, useRef, useState } from 'react';
import { communityApi } from '../../api/community.js';
import { filesApi } from '../../api/files.js';
import CanonicalErrorAlert from '../../components/CanonicalErrorAlert.jsx';
import Button from '../../components/ui/button.jsx';
import Dialog from '../../components/ui/dialog.jsx';
import Input from '../../components/ui/input.jsx';
import { cleanSyntheticTitle } from '../../components/ui/display-hygiene.js';
import { useUnsavedWarning } from '../../components/use-unsaved-warning.js';
import { intlLocale, t } from '../../i18n/locale.js';
import { visibilityLabel } from './community-shared.js';
import TextEditor from './TextEditor.jsx';
import AttachmentsEditor, { TagsField } from './AttachmentsEditor.jsx';
import { EMPTY_POST, POST_LIMITS, fromDraft, hasContent, postContent, splitTags, tagProblem } from './post-draft.js';

const SAVE_AFTER_MS = 1500;
const clock = (value) => new Date(value).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' });

/**
 * Writes a post. What is typed is kept on the server as a draft, one per person and group, so closing
 * the box or reloading the page loses nothing. Mounted only while it is open.
 */
export default function PostComposer({ group, groupId, onClose, onPublished }) {
  const [post, setPost] = useState(EMPTY_POST);
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState({ state: 'none', at: null });
  const latest = useRef(EMPTY_POST);
  latest.current = post;
  // What the server holds now, so that only real changes are sent.
  const kept = useRef(JSON.stringify(postContent(EMPTY_POST)));
  // Saves run one after another: a late one must not overtake a newer one, or follow the post itself.
  const queue = useRef(Promise.resolve());
  const closed = useRef(false);
  const ready = useRef(false);

  useEffect(() => {
    let active = true;
    communityApi.getDraft(groupId).then((found) => {
      if (!active) return;
      if (found) {
        const restored = fromDraft(found);
        kept.current = JSON.stringify(postContent(restored));
        setPost(restored);
        setDraft({ state: 'restored', at: found.updatedAt });
      }
    }).catch((requestError) => { if (active) setError(requestError); })
      .finally(() => { if (active) { ready.current = true; setLoading(false); } });
    return () => { active = false; };
  }, [groupId]);

  const save = useCallback(() => {
    queue.current = queue.current.then(async () => {
      if (closed.current || !ready.current) return;
      const current = latest.current;
      const content = postContent(current);
      // A tag still being typed is left out of the draft until it is one the server accepts.
      const sendable = { ...content, tags: content.tags.filter((tag) => !tagProblem([tag])).slice(0, POST_LIMITS.tags) };
      const text = JSON.stringify(content);
      if (text === kept.current) return;
      setDraft({ state: 'saving', at: null });
      try {
        await communityApi.saveDraft(groupId, sendable);
        kept.current = text;
        setDraft({ state: hasContent(current) ? 'saved' : 'none', at: Date.now() });
      } catch {
        setDraft({ state: 'failed', at: null });
      }
    });
    return queue.current;
  }, [groupId]);

  useEffect(() => {
    if (loading) return undefined;
    const timer = setTimeout(() => { void save(); }, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [post, loading, save]);

  useUnsavedWarning(!loading && draft.state !== 'none' && JSON.stringify(postContent(post)) !== kept.current);

  const set = (key) => (value) => setPost((current) => ({ ...current, [key]: value }));
  const problem = tagProblem(splitTags(post.tags));
  function close() {
    void save();
    onClose();
  }

  async function discard() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await queue.current;
      await communityApi.discardDraft(groupId);
      for (const file of latest.current.files) void filesApi.discard(file.fileId).catch(() => {});
      kept.current = JSON.stringify(postContent(EMPTY_POST));
      setPost(EMPTY_POST);
      setDraft({ state: 'none', at: null });
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  }

  async function publish(event) {
    event.preventDefault();
    if (busy || uploading || problem) return;
    setBusy(true);
    setError(null);
    closed.current = true;
    try {
      await queue.current;
      await communityApi.createPost(groupId, { ...postContent(post), charterAcknowledged: agreed });
      onPublished();
    } catch (requestError) {
      closed.current = false;
      setError(requestError);
      setBusy(false);
    }
  }

  const status = {
    saving: t('Đang lưu nháp…'),
    saved: t('Đã lưu nháp lúc {time}.', { time: draft.at ? clock(draft.at) : '' }),
    restored: t('Đã mở lại bản nháp lưu lúc {time}.', { time: draft.at ? clock(draft.at) : '' }),
    failed: t('Chưa lưu được nháp. Nội dung vẫn còn trên màn hình.'),
  }[draft.state];

  return (
    <Dialog
      open
      className="ll-dialog-wide"
      closeOnBackdrop={false}
      title={t('Chia sẻ kiến thức')}
      description={group ? t('Đăng trong nhóm {name} ({visibility}).', { name: cleanSyntheticTitle(group.name), visibility: visibilityLabel(group) }) : undefined}
      onClose={close}
    >
      <form className="grid gap-4" onSubmit={publish} aria-busy={loading || busy}>
        <CanonicalErrorAlert error={error} />
        <fieldset className="grid gap-4" disabled={loading || busy}>
          <label className="field" htmlFor="community-post-type">
            <span>{t('Loại bài viết')}</span>
            <select id="community-post-type" name="postType" value={post.postType} onChange={(event) => set('postType')(event.target.value)}>
              <option value="discussion">{t('Thảo luận')}</option>
              <option value="q_and_a">{t('Hỏi & đáp (Q&A)')}</option>
            </select>
          </label>
          <label className="field" htmlFor="community-post-title">
            <span>{t('Tiêu đề')}</span>
            <Input id="community-post-title" name="postTitle" required maxLength={200} value={post.title} onChange={(event) => set('title')(event.target.value)} />
          </label>
          <TextEditor label={t('Nội dung')} name="postBody" required maxLength={5000} value={post.body} onChange={set('body')} />
          <TagsField value={post.tags} onChange={set('tags')} />
          <AttachmentsEditor
            files={post.files}
            onChange={(update) => setPost((current) => ({ ...current, files: update(current.files) }))}
            // The upload belongs to no post yet; if this fails it simply stays unused.
            onRemove={(file) => { void filesApi.discard(file.fileId).catch(() => {}); }}
            onBusy={setUploading}
          />

          <label className="community-check" htmlFor="community-post-charter">
            <input id="community-post-charter" name="postCharter" type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} required />
            <span>{t('Tôi đã đọc và đồng ý tuân thủ Quy ước cộng đồng.')}</span>
          </label>
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted" role="status">{status}</p>
          <div className="button-row ml-auto justify-end">
            {hasContent(post) && <Button type="button" variant="quiet" disabled={busy || uploading} onClick={discard}>{t('Bỏ nháp')}</Button>}
            <Button type="button" variant="secondary" onClick={close}>{t('Đóng')}</Button>
            <Button type="submit" disabled={loading || busy || uploading || !agreed || Boolean(problem)}>
              {busy ? t('Đang đăng…') : t('Đăng bài')}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
