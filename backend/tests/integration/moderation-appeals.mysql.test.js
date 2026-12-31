import assert from 'node:assert/strict';
import test from 'node:test';
import { integrationOptions, startJourney } from '../helpers/http-journey.js';

test('an author asks once for a decision to be reviewed, and someone else decides', integrationOptions, async (t) => {
  const { get, post, patch, join, db } = await startJourney(t);
  const p = {};
  for (const label of ['owner', 'helper', 'author', 'reader', 'platform1', 'platform2']) p[label] = await join(`a-${label}`);
  const charter = { charterAcknowledged: true };
  const group = await post(p.owner, '/community/groups', { name: `QA_TEST_ appeals ${Date.now()}`, topic: 'Testing', description: 'QA_TEST_', visibility: 'public', ...charter });
  const base = `/community/groups/${group.publicId}`;
  for (const who of [p.helper, p.author, p.reader]) await post(who, `${base}/join`, charter);
  const write = async (title) => String((await post(p.author, `${base}/posts`, { postType: 'discussion', title, body: 'Words', ...charter })).id);
  const report = async (postId) => post(p.reader, '/community/reports', { groupId: group.publicId, postId, reasonCategory: 'spam' });
  const queue = async (who) => (await get(who, `${base}/moderation-queue`)).items;
  const takeDown = async (who, title, action = 'hide') => {
    const postId = await write(title);
    await report(postId);
    const row = (await queue(who)).find((item) => item.contentTitle === title);
    await post(who, `${base}/reports/${row.reportId}/action`, { action, moderatorReason: 'Private note' });
    return { postId, reportId: row.reportId };
  };
  const appeal = (postId, options) => post(p.author, '/community/appeals', { targetType: 'post', targetId: postId, reason: 'It was a question' }, options);
  const notices = async (who, event) => (await get(who, '/me/notifications')).filter((notice) => notice.event === event);

  // With one moderator, that person looks again. The author sees the kind of violation, never the private note.
  const first = await takeDown(p.owner, 'First');
  const [mine] = await get(p.author, '/community/my-moderated');
  assert.deepEqual([mine.excerpt, mine.decision, mine.reasonCategory, mine.canAppeal, mine.appealStatus], ['First', 'hide', 'spam', true, null]);
  assert.equal(JSON.stringify(mine).includes('Private note'), false);
  assert.deepEqual(await get(p.reader, '/community/my-moderated'), []);
  await post(p.reader, '/community/appeals', { targetType: 'post', targetId: first.postId, reason: 'Not mine' }, { status: 404 });
  const answers = await Promise.all([appeal(first.postId, { status: [201, 409] }), appeal(first.postId, { status: [201, 409] })]);
  assert.equal(answers.filter((answer) => answer.appealId).length, 1, 'one appeal for one decision');
  assert.equal((await notices(p.owner, 'APPEAL_WAITING')).length, 1);
  await get(p.author, `${base}/appeals`, { status: 403 });
  const [waiting] = await get(p.owner, `${base}/appeals?status=pending`);
  assert.deepEqual([waiting.contentTitle, waiting.appealReason, waiting.blockedBecause], ['First', 'It was a question', null]);

  // As soon as a second moderator exists, the decision is no longer the first one's to repeat.
  await patch(p.owner, `${base}/members/${p.helper.publicId}/role`, { roleCode: 'group_moderator', ...charter });
  assert.equal((await get(p.owner, `${base}/appeals`))[0].blockedBecause, 'own_decision');
  const decide = (who, appealId, decision, options) => post(who, `${base}/appeals/${appealId}/decision`, { decision, note: 'Looked again' }, options);
  assert.equal((await decide(p.owner, waiting.appealId, 'upheld', { status: 403 })).code, 'APPEAL_NEEDS_ANOTHER_MODERATOR');
  await decide(p.author, waiting.appealId, 'overturned', { status: 403 });
  await decide(p.helper, waiting.appealId, 'overturned');
  await decide(p.helper, waiting.appealId, 'upheld', { status: 409 });
  assert.ok((await get(p.reader, `${base}/posts`)).posts.some((row) => row.title === 'First'));
  assert.deepEqual(await get(p.author, '/community/my-moderated'), []);
  assert.equal((await notices(p.author, 'APPEAL_DECIDED'))[0].params.status, 'overturned');

  // Upheld is final: the content stays down and the same decision cannot be appealed again.
  const second = await takeDown(p.owner, 'Second', 'remove');
  await appeal(second.postId);
  const [again] = await get(p.helper, `${base}/appeals?status=pending`);
  await decide(p.helper, again.appealId, 'upheld');
  const [kept] = await get(p.author, '/community/my-moderated');
  assert.deepEqual([kept.appealStatus, kept.appealNote, kept.canAppeal], ['upheld', 'Looked again', false]);
  assert.equal((await appeal(second.postId, { status: 409 })).code, 'APPEAL_ALREADY_SENT');

  // Restoring through the report answers a waiting appeal, and late appeals are refused.
  const third = await takeDown(p.owner, 'Third');
  await appeal(third.postId);
  await post(p.helper, `${base}/reports/${third.reportId}/action`, { action: 'restore', moderatorReason: 'Fine after all' });
  assert.deepEqual(await get(p.owner, `${base}/appeals?status=pending`), []);
  const fourth = await takeDown(p.owner, 'Fourth');
  await db.withTransaction((tx) => tx.execute(`INSERT INTO moderation_actions (content_report_id, study_group_id, post_id, moderator_user_id, moderator_scope, action_type, reason_text, created_at)
    SELECT content_report_id, study_group_id, post_id, moderator_user_id, moderator_scope, action_type, reason_text, DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 15 DAY) FROM moderation_actions WHERE post_id = ?`, [fourth.postId]));
  assert.equal((await appeal(fourth.postId, { status: 409 })).code, 'APPEAL_TOO_LATE');

  // A platform decision is reviewed on the platform and never by the group, and the other way round.
  await db.withTransaction(async (tx) => {
    for (const one of [p.platform1, p.platform2]) await tx.execute("INSERT INTO platform_role_grants (user_id, role_code, status) SELECT id, 'platform_moderator', 'active' FROM users WHERE public_id = ?", [one.publicId]);
  });
  const postId = await write('Fifth');
  await report(postId);
  const row = (await queue(p.owner)).find((item) => item.contentTitle === 'Fifth');
  await post(p.owner, `${base}/reports/${row.reportId}/action`, { action: 'escalate', moderatorReason: 'Please decide' });
  await post(p.platform1, `/admin/reports/${row.reportId}/action`, { action: 'hide', moderatorReason: 'Hidden' });
  await appeal(postId);
  assert.deepEqual(await get(p.helper, `${base}/appeals?status=pending`), []);
  await get(p.owner, '/admin/appeals', { status: 403 });
  const [high] = await get(p.platform2, '/admin/appeals?status=pending');
  await decide(p.helper, high.appealId, 'overturned', { status: 404 });
  const decideHigh = (who, options) => post(who, `/admin/appeals/${high.appealId}/decision`, { decision: 'overturned', note: 'Fine' }, options);
  await decideHigh(p.platform1, { status: 403 });
  await decideHigh(p.platform2);
  assert.ok((await get(p.reader, `${base}/posts`)).posts.some((item) => item.title === 'Fifth'));
});
