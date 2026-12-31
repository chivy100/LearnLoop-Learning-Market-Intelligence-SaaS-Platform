import { apiClient } from './client.js';
import { listOf } from './list-response.js';

const base = '/community/people';
const dataOf = (response) => response.data.data;
const list = (path) => ({ signal, params } = {}) => apiClient.get(`${base}${path}`, { signal, params }).then(listOf);
const follow = (userId) => `${base}/${encodeURIComponent(userId)}/follow`;

/** Member directory and following. */
export const peopleApi = Object.freeze({
  directory: list(''),
  following: list('/following'),
  followers: list('/followers'),
  feed: list('/feed'),
  status: ({ signal } = {}) => apiClient.get(`${base}/status`, { signal }).then(dataOf),
  setFollow: (userId, on) => (on ? apiClient.put(follow(userId)) : apiClient.delete(follow(userId))).then(dataOf),
  removeFollower: (userId) => apiClient.delete(`${base}/followers/${encodeURIComponent(userId)}`).then(dataOf),
});
