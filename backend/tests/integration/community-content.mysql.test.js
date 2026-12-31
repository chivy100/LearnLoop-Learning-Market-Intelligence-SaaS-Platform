/** Posts with files, tags, drafts, bookmarks and member reports, and profiles, over HTTP against MySQL. */
import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { integrationOptions, startJourney } from '../helpers/http-journey.js';

const PDF = Buffer.from(`%PDF-1.4\n${'1 0 obj<<>>endobj\n'.repeat(10)}trailer<<>>\n%%EOF\n`);

test('[GATED MYSQL INTEGRATION] community posts and profiles', integrationOptions, async (t) => {
  const journey = await startJourney(t, { env: { FILE_SCAN_MODE: 'accept_unscanned' } });
  const { get, post, put, patch, del, join, db, items } = journey;
  const [owner, writer, reader, outsider] = [await join('c-owner'), await join('c-writer'), await join('c-reader'), await join('c-outsider')];
  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#2a7a70' } }).jpeg().toBuffer();
  const upload = (who, purpose, bytes, name) => { const form = new FormData(); form.append('file', new Blob([bytes]), name); return post(who, `/files/${purpose}`, form); };
  const charter = { charterAcknowledged: true };

  const group = await post(owner, '/community/groups', { name: `QA_TEST_ posts ${Date.now()}`, topic: 'Testing', description: 'QA_TEST_', visibility: 'restricted', ...charter });
  const groupPath = `/community/groups/${group.publicId}`;
  for (const who of [writer, reader]) {
    await post(who, `${groupPath}/join`, charter);
    const [request] = items(await get(owner, `${groupPath}/join-requests`));
    await patch(owner, `${groupPath}/members/${request.publicId}/status`, { decision: 'approve', ...charter });
  }

  let postId;
  let image;
  let document;

  await t.test('a draft survives until the post is published', async () => {
    image = await upload(writer, 'post_image', photo, 'diagram.jpg');
    document = await upload(writer, 'post_document', PDF, 'notes.pdf');
    await put(writer, `${groupPath}/draft`, { title: 'Half written', body: '', tags: ['Node.js'], attachments: [{ fileId: image.fileId, alt: 'A diagram' }] });
    const { draft } = await get(writer, `${groupPath}/draft`);
    assert.deepEqual([draft.title, draft.tags, draft.files.map((file) => [file.fileId, file.alt])], ['Half written', ['node.js'], [[image.fileId, 'A diagram']]]);
    assert.equal((await get(reader, `${groupPath}/draft`)).draft, null);
    await get(outsider, `${groupPath}/draft`, { status: 403 });

    const created = await post(writer, `${groupPath}/posts`, { postType: 'discussion', title: 'Caching notes', body: '**bold** text', tags: ['Node.js', '#node.js', 'SQL'], attachments: [{ fileId: image.fileId, alt: 'A diagram' }, { fileId: document.fileId }], ...charter });
    postId = String(created.id);
    assert.equal((await get(writer, `${groupPath}/draft`)).draft, null);
  });

  const read = async (who, query = '') => (await get(who, `${groupPath}/posts${query}`));

  await t.test('members see the tags and files; people outside the group do not', async () => {
    const page = await read(reader);
    assert.deepEqual(page.posts[0].tags, ['node.js', 'sql']);
    assert.deepEqual(page.posts[0].files.map((file) => [file.fileId, file.alt]), [[image.fileId, 'A diagram'], [document.fileId, null]]);
    assert.equal((await get(reader, `/files/${image.fileId}`, { raw: true })).status, 200);
    assert.equal((await get(reader, `/files/${document.fileId}`, { raw: true })).status, 200);
    await get(outsider, `/files/${image.fileId}`, { status: 404 });
    await get(outsider, `${groupPath}/posts`, { status: 404 });
    assert.equal((await read(reader, '?tag=sql')).posts.length, 1);
    assert.equal((await read(reader, '?tag=missing')).posts.length, 0);
    assert.deepEqual((await get(reader, `${groupPath}/tags`)).tags, ['node.js', 'sql']);
  });

  await t.test('a file belongs to one post and only its uploader may attach it', async () => {
    assert.equal((await post(writer, `${groupPath}/posts`, { postType: 'discussion', title: 'Again', body: 'x', attachments: [{ fileId: image.fileId }], ...charter }, { status: 422 })).code, 'FILE_NOT_USABLE');
    const foreign = await upload(reader, 'post_image', photo, 'mine.jpg');
    assert.equal((await post(writer, `${groupPath}/posts`, { postType: 'discussion', title: 'Stolen', body: 'x', attachments: [{ fileId: foreign.fileId }], ...charter }, { status: 422 })).code, 'FILE_NOT_USABLE');
  });

  await t.test('editing replaces the files and the removed one is gone', async () => {
    await patch(writer, `${groupPath}/posts/${postId}`, { title: 'Caching notes', body: 'plain', attachments: [{ fileId: document.fileId }], tags: ['sql'], ...charter });
    const [edited] = (await read(reader)).posts;
    assert.deepEqual([edited.files.map((file) => file.fileId), edited.tags, Boolean(edited.editedAt)], [[document.fileId], ['sql'], true]);
    await get(writer, `/files/${image.fileId}`, { status: 404 });
  });

  await t.test('reactions sent at the same moment count one per person', async () => {
    const send = (who, reactionType) => put(who, `${groupPath}/items/post/${postId}/reaction`, { reactionType, ...charter });
    await Promise.all([send(reader, 'LIKE'), send(reader, 'HELPFUL'), send(reader, 'LIKE'), send(owner, 'LIKE')]);
    const [found] = (await read(reader, '?sortBy=reactions')).posts;
    assert.equal(found.reactionTotal, 2);
  });

  await t.test('a saved post is listed for the person who saved it, while they can read it', async () => {
    await put(reader, `${groupPath}/posts/${postId}/bookmark`);
    await put(reader, `${groupPath}/posts/${postId}/bookmark`);
    assert.equal((await read(reader)).posts[0].bookmarked, true);
    assert.equal((await read(writer)).posts[0].bookmarked, false);
    assert.equal((await read(reader, '?saved=1')).posts.length, 1);
    assert.equal((await read(writer, '?saved=1')).posts.length, 0);
    assert.deepEqual(items(await get(reader, '/community/bookmarks')).map((item) => String(item.postId)), [postId]);
    assert.equal(items(await get(writer, '/community/bookmarks')).length, 0);
    await put(outsider, `${groupPath}/posts/${postId}/bookmark`, undefined, { status: 404 });
    await del(reader, `${groupPath}/posts/${postId}/bookmark`);
    assert.equal(items(await get(reader, '/community/bookmarks')).length, 0);
  });

  await t.test('a member report reaches the people who run the group, not the person reported', async () => {
    const [writerRef] = (await read(reader)).posts.map((item) => item.authorPublicId);
    await post(reader, `${groupPath}/members/${writerRef}/report`, { reasonCategory: 'harassment', details: 'QA_TEST_ detail' });
    assert.equal((await post(reader, `${groupPath}/members/${writerRef}/report`, { reasonCategory: 'spam' }, { status: 409 })).code, 'DUPLICATE_OPEN_REPORT');
    await get(writer, `${groupPath}/member-reports`, { status: 403 });
    const [waiting] = items(await get(owner, `${groupPath}/member-reports?status=open`));
    assert.equal(waiting.details, 'QA_TEST_ detail');
    await post(owner, `${groupPath}/member-reports/${waiting.reportId}/decision`, { decision: 'resolved', note: 'QA_TEST_ talked to them' });
    await post(owner, `${groupPath}/member-reports/${waiting.reportId}/decision`, { decision: 'dismissed', note: 'again' }, { status: 409 });
  });

  await t.test('a profile shows only the parts its owner opened', async () => {
    const avatar = await upload(writer, 'avatar', photo, 'me.jpg');
    const [[skill]] = await db.withConnection((c) => c.execute("SELECT id FROM canonical_skills WHERE status = 'active' ORDER BY id LIMIT 1"));
    await post(writer, '/growth/skills', { canonicalSkillId: String(skill.id) });
    const saved = await patch(writer, '/growth/profile', { headline: 'Backend learner', interests: ['API', 'API', 'SQL'], languages: 'Tiếng Việt', avatarFileId: avatar.fileId });
    assert.deepEqual([saved.interests, saved.avatar.fileId, saved.photoVisibility], [['API', 'SQL'], avatar.fileId, 'private']);
    const [ref] = (await read(reader)).posts.map((item) => item.authorPublicId);
    assert.deepEqual(Object.keys(await get(reader, `/profiles/${ref}`)), ['displayName']);
    await get(reader, `/files/${avatar.fileId}`, { status: 404 });

    await patch(writer, '/growth/profile', { headlineVisibility: 'public_in_community', interestsVisibility: 'public_in_community', skillsVisibility: 'public_in_community', activityVisibility: 'public_in_community', photoVisibility: 'public_in_community' });
    const seen = await get(reader, `/profiles/${ref}`);
    assert.deepEqual([seen.headline, seen.interests, seen.skills.length, seen.activity.posts, seen.activity.recent.length, seen.avatar.fileId], ['Backend learner', ['API', 'SQL'], 1, 1, 1, avatar.fileId]);
    assert.equal((await get(reader, `/files/${avatar.fileId}`, { raw: true })).status, 200);
    assert.equal((await read(reader)).posts[0].authorAvatarId, avatar.fileId);
    await get(outsider, `/profiles/${ref}`, { status: 404 });
    await get(outsider, `/files/${avatar.fileId}`, { status: 404 });

    await patch(writer, '/growth/profile', { avatarFileId: null });
    await get(writer, `/files/${avatar.fileId}`, { status: 404 });
    assert.equal((await read(reader)).posts[0].authorAvatarId, null);
  });
});
