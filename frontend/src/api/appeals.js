import { apiClient } from './client.js';
import { listOf } from './list-response.js';

const dataOf = (response) => response.data.data;
const scope = (groupId) => (groupId ? `/community/groups/${encodeURIComponent(groupId)}/appeals` : '/admin/appeals');

/** Appeals against hiding or removing content. No group means the platform's own decisions. */
export const appealsApi = Object.freeze({
  mine: ({ signal, params } = {}) => apiClient.get('/community/my-moderated', { signal, params }).then(listOf),
  file: (payload) => apiClient.post('/community/appeals', payload).then(dataOf),
  waiting: ({ groupId, signal, params } = {}) => apiClient.get(scope(groupId), { signal, params }).then(listOf),
  decide: ({ groupId, appealId, payload }) => apiClient.post(`${scope(groupId)}/${encodeURIComponent(appealId)}/decision`, payload).then(dataOf),
});
