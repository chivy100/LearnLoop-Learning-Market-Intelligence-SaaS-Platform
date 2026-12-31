/** What the composer holds, and what of it the server takes. */
export const EMPTY_POST = Object.freeze({ postType: 'discussion', title: '', body: '', tags: '', files: [] });
export const POST_LIMITS = Object.freeze({ tags: 5, tagLength: 30, images: 6, documents: 3 });

/** Tags are typed as one line, separated by commas. */
export function splitTags(text) {
  const words = String(text ?? '').split(',').map((word) => word.replace(/^\s*#+/u, '').replace(/\s+/gu, ' ').trim()).filter(Boolean);
  return [...new Map(words.map((word) => [word.toLowerCase(), word])).values()];
}

export function tagProblem(tags) {
  if (tags.length > POST_LIMITS.tags) return 'count';
  return tags.some((tag) => tag.length > POST_LIMITS.tagLength || !/^[\p{L}\p{N}][\p{L}\p{N} .+#_-]*$/u.test(tag)) ? 'word' : null;
}

export const isImage = (file) => String(file.mediaType ?? '').startsWith('image/');

export const attachmentsOf = (files) => files.map((file) => ({ fileId: file.fileId, alt: isImage(file) ? (file.alt ?? '').trim() : '' }));

export const postContent = (post) => ({ postType: post.postType, title: post.title, body: post.body, tags: splitTags(post.tags), attachments: attachmentsOf(post.files) });

export const hasContent = (post) => Boolean(post.title.trim() || post.body.trim() || post.tags.trim() || post.files.length);

/** A draft the server kept, as the composer holds it. */
export const fromDraft = (draft) => ({
  postType: draft.postType ?? 'discussion', title: draft.title ?? '', body: draft.body ?? '',
  tags: (draft.tags ?? []).join(', '), files: (draft.files ?? []).map((file) => ({ ...file, alt: file.alt ?? '' })),
});
