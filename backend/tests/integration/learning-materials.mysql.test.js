import assert from 'node:assert/strict';
import test from 'node:test';
import { integrationOptions, startJourney } from '../helpers/http-journey.js';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(80, 32), Buffer.from('\n%%EOF\n')]);
const pdf = () => { const form = new FormData(); form.append('file', new Blob([PDF], { type: 'application/pdf' }), 'Slides.pdf'); return form; };
const errorOf = (code) => (error) => assert.equal(error.code, code, JSON.stringify(error));

test('learning material is written, shared with a class, read, marked and counted', integrationOptions, async (t) => {
  const j = await startJourney(t, { env: { FILE_SCAN_MODE: 'accept_unscanned' } });
  const people = {};
  for (const label of ['admin', 'orgadmin', 'teacher', 'other', 'lan', 'minh', 'outsider']) people[label] = await j.join(label);
  const { admin, orgadmin, teacher, other, lan, minh, outsider } = people;
  await j.makePlatformAdmins(admin);
  const room = await j.openClass({ admin, orgAdmin: orgadmin, teacher, learners: [lan] });
  await j.post(orgadmin, `/orgs/${room.orgId}/members`, { email: other.email, roles: ['instructor'], reason: 'Teaches' });
  await j.post(orgadmin, `/orgs/${room.orgId}/members`, { email: minh.email, roles: ['learner'], reason: 'Studies' });
  const base = `/orgs/${room.orgId}/learning`;

  // Writing. A half-finished module can be saved, not published; an old copy cannot overwrite a newer one.
  await j.post(lan, `${base}/modules`, { title: 'No' }, { status: 403 });
  await j.get(outsider, `${base}/modules`, { status: 404 });
  const draft = await j.post(teacher, `${base}/modules`, { title: 'Hooks' });
  const save = (who, revision, over = {}, status) => j.put(who, `${base}/modules/${draft.id}`, { title: 'Hooks', summary: 'Start here', skillCode: null, revision, items: [], ...over }, status ? { status } : undefined);
  const setStatus = (who, revision, status, expected) => j.patch(who, `${base}/modules/${draft.id}/status`, { status, revision }, expected ? { status: expected } : undefined);
  errorOf('LEARNING_INCOMPLETE')(await setStatus(teacher, draft.revision, 'published', 422));
  await j.post(lan, `${base}/files`, pdf(), { status: 403 });
  const file = await j.post(teacher, `${base}/files`, pdf());
  const items = [
    { id: 'p1', type: 'text', title: 'Read', body: '**useState** keeps a value' },
    { id: 'p2', type: 'link', title: 'Watch', url: 'https://react.dev/learn' },
    { id: 'p3', type: 'file', title: 'Slides', fileId: file.fileId },
  ];
  errorOf('AUTHOR_ONLY')(await save(other, draft.revision, {}, 403));
  const saved = await save(teacher, draft.revision, { items });
  assert.deepEqual([saved.items[2].file.name, saved.problems], ['Slides.pdf', []]);
  errorOf('STALE_REVISION')(await save(teacher, draft.revision, { items }, 409));
  const share = (who, audience, status) => j.put(who, `${base}/modules/${draft.id}/audiences/${audience}`, undefined, status ? { status } : undefined);
  errorOf('LEARNING_NOT_PUBLISHED')(await share(teacher, room.cohortId, 409));
  const published = await setStatus(teacher, saved.revision, 'published');
  // Published work must stay complete, and a link that is not a web address is refused.
  errorOf('LEARNING_INCOMPLETE')(await save(teacher, published.revision, { items: [{ ...items[1], url: 'javascript:alert(1)' }] }, 422));

  // Sharing: only the teacher of the class, and only an administrator with everyone.
  assert.equal((await j.get(lan, `${base}/mine`)).length, 0);
  await j.get(lan, `/files/${file.fileId}`, { status: 404 });
  await share(other, room.cohortId, 404);
  await share(teacher, 'all', 403);
  await share(teacher, room.cohortId);
  assert.equal((await share(teacher, room.cohortId)).audiences.length, 1, 'sharing twice changes nothing');
  assert.equal((await j.get(lan, '/me/notifications')).filter((notice) => notice.event === 'LEARNING_SHARED').length, 1);

  // Reading and marking.
  assert.deepEqual((await j.get(lan, `${base}/mine`)).map((row) => [row.title, row.itemCount, row.doneCount]), [['Hooks', 3, 0]]);
  await j.get(minh, `${base}/mine/${draft.id}`, { status: 404 });
  assert.equal((await j.get(lan, `/files/${file.fileId}`, { raw: true })).status, 200);
  await j.get(minh, `/files/${file.fileId}`, { status: 404 });
  const mark = (who, item, done, status) => j.put(who, `${base}/mine/${draft.id}/items/${item}`, { done }, status ? { status } : undefined);
  await Promise.all([mark(lan, 'p1', true), mark(lan, 'p1', true)]);
  assert.equal((await mark(lan, 'p2', true)).doneCount, 2);
  assert.equal((await mark(lan, 'p2', false)).doneCount, 1);
  await mark(lan, 'nope', true, 404);
  await mark(minh, 'p1', true, 404);

  // Following: names for the teacher of the class, nothing about a small class for an administrator.
  const seen = await j.get(teacher, `${base}/modules/${draft.id}/audiences/${room.cohortId}/progress`);
  assert.deepEqual([seen.learnerCount, seen.startedCount, seen.finishedCount, seen.learners[0].doneCount], [1, 1, 0, 1]);
  const hidden = await j.get(orgadmin, `${base}/modules/${draft.id}/audiences/${room.cohortId}/progress`);
  assert.deepEqual([hidden.learnerCount, hidden.startedCount, hidden.learners, hidden.totalsHidden], [1, null, null, true]);
  await j.get(other, `${base}/modules/${draft.id}/audiences/${room.cohortId}/progress`, { status: 404 });

  // Removing a part drops its mark from the count and its file from reach.
  const shorter = await save(teacher, published.revision, { items: [items[0]] });
  assert.deepEqual((await j.get(lan, `${base}/mine`)).map((row) => [row.itemCount, row.doneCount]), [[1, 1]]);
  await j.get(teacher, `/files/${file.fileId}`, { status: 404 });
  // Everyone, then nobody.
  await share(orgadmin, 'all');
  assert.equal((await j.get(minh, `${base}/mine`)).length, 1);
  await j.del(orgadmin, `${base}/modules/${draft.id}/audiences/all`);
  assert.equal((await j.get(minh, `${base}/mine`)).length, 0);
  await setStatus(orgadmin, shorter.revision, 'archived');
  await j.get(lan, `${base}/mine/${draft.id}`, { status: 404 });
});
