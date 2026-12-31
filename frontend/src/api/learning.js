import { apiClient } from './client.js';
import { organizationResourcePath } from './contexts.js';
import { uploadFile } from './files.js';
import { listOf } from './list-response.js';

const dataOf = (response) => response.data.data;
const id = encodeURIComponent;

/** Learning materials of one organization. `audience` is a class id, or "all" for every learner. */
export function createLearningApi(organizationPublicId, client = apiClient) {
  const base = organizationResourcePath(organizationPublicId, 'learning');
  const get = (path, { params, signal } = {}) => client.get(`${base}/${path}`, { params, signal });
  const audiencePath = (moduleId, audience) => `${base}/modules/${id(moduleId)}/audiences/${id(audience)}`;
  return Object.freeze({
    list: (options) => get('modules', options).then(listOf),
    get: (moduleId, options) => get(`modules/${id(moduleId)}`, options).then(dataOf),
    create: (input) => client.post(`${base}/modules`, input).then(dataOf),
    save: (moduleId, input) => client.put(`${base}/modules/${id(moduleId)}`, input).then(dataOf),
    setStatus: (moduleId, input) => client.patch(`${base}/modules/${id(moduleId)}/status`, input).then(dataOf),
    share: (moduleId, audience) => client.put(audiencePath(moduleId, audience)).then(dataOf),
    unshare: (moduleId, audience) => client.delete(audiencePath(moduleId, audience)).then(dataOf),
    progress: (moduleId, audience, options) => get(`modules/${id(moduleId)}/audiences/${id(audience)}/progress`, options).then(dataOf),
    listMine: (options) => get('mine', options).then(dataOf),
    getMine: (moduleId, options) => get(`mine/${id(moduleId)}`, options).then(dataOf),
    mark: (moduleId, itemId, done) => client.put(`${base}/mine/${id(moduleId)}/items/${id(itemId)}`, { done }).then(dataOf),
    uploadFile: (file, options) => uploadFile(`${base}/files`, file, options),
  });
}
