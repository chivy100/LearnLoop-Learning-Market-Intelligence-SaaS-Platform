import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { createMockAdapter } from '../src/api/mock-adapter.js';
import {
  applyReaction,
  executeReactionToggle,
  isReactionPressed,
} from '../src/api/community-reaction.js';

function req(adapter, method, url, data = undefined, headers = {}) {
  return adapter({ method, url, data, headers, baseURL: '/api/v1', withCredentials: true }).then((result) => result);
}

function makeApiClient(adapter, calls) {
  return {
    get: async (url) => {
      calls.push({ method: 'get', url });
      return adapter({ method: 'get', url, baseURL: '/api/v1', withCredentials: true });
    },
    put: async (url, data) => {
      calls.push({ method: 'put', url, data });
      return adapter({ method: 'put', url, data, baseURL: '/api/v1', withCredentials: true });
    },
    delete: async (url, config) => {
      calls.push({ method: 'delete', url, data: config?.data });
      return adapter({ method: 'delete', url, data: config?.data, baseURL: '/api/v1', withCredentials: true });
    },
  };
}

async function setupGroupWithPost() {
  const adapter = createMockAdapter(axios, { latencyMs: 0 });
  await req(adapter, 'post', '/auth/login', { email: 'learner@example.test', password: 'mock-password' });
  const group = (await req(adapter, 'post', '/community/groups', { name: 'Reaction Lab', topic: 'JS', visibility: 'public', charterAcknowledged: true })).data.data;
  const post = (await req(adapter, 'post', `/community/groups/${group.publicId}/posts`, { postType: 'discussion', title: 'Hello', body: 'Test body', charterAcknowledged: true })).data.data;
  return { adapter, groupId: group.publicId, postId: post.id };
}

const idle = () => {};
const toggle = (options) => executeReactionToggle({ groupId: 'grp-1', type: 'post', reactionType: 'LIKE', reactionKey: 'like', inFlightKeys: new Set(), onChange: idle, ...options });

function recorder() {
  const calls = [];
  return {
    calls,
    put: async (url, data) => { calls.push({ method: 'put', url, data }); return { status: 200 }; },
    delete: async (url, config) => { calls.push({ method: 'delete', url, config }); return { status: 204 }; },
  };
}

test('(1) a choice shows before the server answers and sends PUT, even when others already reacted', async () => {
  const apiClient = recorder();
  const shown = [];
  await toggle({ apiClient, item: { id: 1, reactionCounts: { like: 1 }, viewerReaction: null }, onChange: (next) => shown.push([next.viewerReaction, next.reactionCounts.like, apiClient.calls.length]) });
  assert.deepEqual(shown, [['like', 2, 0]]);
  assert.equal(apiClient.calls[0].method, 'put');
  assert.deepEqual(apiClient.calls[0].data, { reactionType: 'LIKE', charterAcknowledged: true });
});

test('(2) pressing the chosen reaction again calls DELETE with the charter acknowledgement', async () => {
  const apiClient = recorder();
  await toggle({ apiClient, type: 'comment', item: { id: 5, reactionCounts: { like: 2 }, viewerReaction: 'like' } });
  assert.equal(apiClient.calls[0].method, 'delete');
  assert.equal(apiClient.calls[0].url, '/community/groups/grp-1/items/comment/5/reaction');
  assert.deepEqual(apiClient.calls[0].config, { data: { charterAcknowledged: true } });
});

test('(3)-(5) what is shown after PUT and DELETE matches what the server returns on reload', async () => {
  const { adapter, groupId } = await setupGroupWithPost();
  const apiClient = makeApiClient(adapter, []);
  const load = async () => (await apiClient.get(`/community/groups/${groupId}/posts`)).data.data.posts[0];
  let shown = await load();
  const press = () => toggle({ apiClient, groupId, item: shown, onChange: (next) => { shown = next; } });

  await press();
  assert.deepEqual([shown.viewerReaction, shown.reactionCounts.like], ['like', 1]);
  shown = await load();
  assert.deepEqual([shown.viewerReaction, shown.reactionCounts.like], ['like', 1]);
  await press();
  assert.deepEqual([shown.viewerReaction, shown.reactionCounts.like], [null, 0]);
  shown = await load();
  assert.deepEqual([shown.viewerReaction, shown.reactionCounts.like], [null, 0]);
});

test('(6) a refused request puts the earlier choice back and reports the error', async () => {
  const before = { id: 7, reactionCounts: { like: 2 }, viewerReaction: 'like' };
  let shown = before;
  let captured = null;
  const apiError = Object.assign(new Error('Server error'), { response: { status: 500 } });
  const failing = { put: async () => { throw apiError; }, delete: async () => { throw apiError; } };
  const result = await toggle({ apiClient: failing, item: before, onChange: (next) => { shown = next; }, setError: (error) => { captured = error; } });
  assert.equal(result.error, apiError);
  assert.equal(captured, apiError);
  assert.equal(shown, before);
});

test('(7) a quick second press on the same item sends nothing while the first is in flight', async () => {
  let release;
  let requests = 0;
  const apiClient = { put: () => new Promise((resolve) => { requests += 1; release = resolve; }), delete: async () => ({}) };
  const inFlightKeys = new Set();
  const item = { id: 42, reactionCounts: { like: 0 }, viewerReaction: null };
  const first = toggle({ apiClient, item, inFlightKeys });
  assert.deepEqual(await toggle({ apiClient, item, inFlightKeys }), { skipped: true });
  assert.equal(requests, 1);
  release({ status: 200 });
  assert.deepEqual(await first, { skipped: false });
  assert.equal(inFlightKeys.size, 0);
});

test('switching reactions moves the one count of this person', () => {
  const next = applyReaction({ id: 1, reactionCounts: { like: 3, thanks: 1 }, viewerReaction: 'LIKE' }, 'thanks');
  assert.deepEqual([next.viewerReaction, next.reactionCounts], ['thanks', { like: 2, thanks: 2 }]);
});

test('(8) aria-pressed logic is true only for active authenticated reaction and false for unauthenticated', () => {
  assert.equal(isReactionPressed({ viewerReaction: 'like', reactionKey: 'like', authenticated: true }), true);
  assert.equal(isReactionPressed({ viewerReaction: 'LIKE', reactionKey: 'like', authenticated: true }), true);
  assert.equal(isReactionPressed({ viewerReaction: 'like', reactionKey: 'helpful', authenticated: true }), false);
  assert.equal(isReactionPressed({ viewerReaction: null, reactionKey: 'like', authenticated: true }), false);
  assert.equal(isReactionPressed({ viewerReaction: 'like', reactionKey: 'like', authenticated: false }), false);
});
