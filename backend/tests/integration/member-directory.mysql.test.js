import assert from 'node:assert/strict';
import test from 'node:test';
import { integrationOptions, startJourney } from '../helpers/http-journey.js';

test('members are listed by consent, followed, and leave no trace when they step back', integrationOptions, async (t) => {
  const { get, post, put, patch, del, join, db } = await startJourney(t);
  const [lan, minh, hoa, outsider] = [await join('d-lan'), await join('d-minh'), await join('d-hoa'), await join('d-outsider')];
  const charter = { charterAcknowledged: true };
  const group = await post(lan, '/community/groups', { name: `QA_TEST_ people ${Date.now()}`, topic: 'Testing', description: 'QA_TEST_', visibility: 'public', ...charter });
  for (const who of [minh, hoa]) await post(who, `/community/groups/${group.publicId}/join`, charter);
  const [[skill]] = await db.withConnection((c) => c.execute("SELECT id, code, name FROM canonical_skills WHERE status = 'active' ORDER BY id LIMIT 1"));
  await post(minh, '/growth/skills', { canonicalSkillId: String(skill.id) });
  const people = '/community/people';
  const names = (rows) => rows.map((row) => row.displayName);

  // Nobody is listed, and nobody can be followed, before they ask to be.
  assert.deepEqual(await get(lan, people), []);
  await put(lan, `${people}/${minh.publicId}/follow`, undefined, { status: 404 });
  await patch(minh, '/growth/profile', { headline: 'Learns Node', interests: ['Chess'], directoryVisibility: 'public_in_community' });
  assert.deepEqual(await get(minh, `${people}/status`), { listed: true });

  // Listed with the parts they show only: a hidden headline is neither returned nor searchable.
  const [row] = await get(lan, people);
  assert.deepEqual([row.displayName, row.headline, row.interests, row.skills, row.avatarId, row.followed], ['d-minh', null, [], [], null, false]);
  assert.deepEqual(await get(lan, `${people}?q=Node`), []);
  assert.deepEqual(await get(lan, `${people}?skill=${encodeURIComponent(skill.code)}`), []);
  await patch(minh, '/growth/profile', { headlineVisibility: 'public_in_community', skillsVisibility: 'public_in_community', interestsVisibility: 'public_in_community' });
  assert.deepEqual(names(await get(lan, `${people}?q=Node`)), ['d-minh']);
  assert.deepEqual((await get(lan, `${people}?skill=${encodeURIComponent(skill.code)}`))[0].skills, [skill.name]);
  assert.deepEqual(await get(outsider, people), [], 'only people who share a group');
  await put(outsider, `${people}/${minh.publicId}/follow`, undefined, { status: 404 });
  await put(minh, `${people}/${minh.publicId}/follow`, undefined, { status: 404 });

  // Following twice is one follow and one notice.
  await Promise.all([put(lan, `${people}/${minh.publicId}/follow`), put(lan, `${people}/${minh.publicId}/follow`)]);
  await put(hoa, `${people}/${minh.publicId}/follow`);
  assert.equal((await get(minh, '/me/notifications')).filter((notice) => notice.event === 'MEMBER_FOLLOWED').length, 1);
  assert.equal((await get(lan, `/profiles/${minh.publicId}`)).followed, true);
  assert.equal(Object.hasOwn(await get(minh, `/profiles/${minh.publicId}`), 'followed'), false);
  assert.deepEqual(names(await get(minh, `${people}/followers`)).sort(), ['d-hoa', 'd-lan']);

  // The feed holds what they wrote where the reader may read it.
  const created = await post(minh, `/community/groups/${group.publicId}/posts`, { postType: 'discussion', title: 'Streams', body: 'Notes', ...charter });
  assert.deepEqual((await get(lan, `${people}/feed`)).map((item) => [item.postId, item.title]), [[String(created.id), 'Streams']]);
  const closed = await post(minh, '/community/groups', { name: `QA_TEST_ closed ${Date.now()}`, topic: 'Testing', description: 'QA_TEST_', visibility: 'restricted', ...charter });
  await post(minh, `/community/groups/${closed.publicId}/posts`, { postType: 'discussion', title: 'Hidden', body: 'Notes', ...charter });
  assert.equal((await get(lan, `${people}/feed`)).length, 1);

  // Leaving the directory hides everything at once; the choice comes back with it, and a follower can be removed.
  await del(minh, `${people}/followers/${hoa.publicId}`);
  assert.deepEqual(names(await get(minh, `${people}/followers`)), ['d-lan']);
  await patch(minh, '/growth/profile', { directoryVisibility: 'private' });
  for (const page of ['', '/following', '/feed']) assert.deepEqual(await get(lan, `${people}${page}`), [], page);
  await patch(minh, '/growth/profile', { directoryVisibility: 'public_in_community' });
  assert.deepEqual(names(await get(lan, `${people}/following`)), ['d-minh']);
  await del(lan, `${people}/${minh.publicId}/follow`);
  assert.deepEqual(await get(lan, `${people}/following`), []);
});
