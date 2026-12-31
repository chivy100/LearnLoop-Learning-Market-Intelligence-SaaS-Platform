import { apiClient } from './client.js';
import { uploadFile } from './files.js';

const dataOf = (response) => response.data.data;
const org = (orgId) => `/orgs/${encodeURIComponent(orgId)}`;
const invitation = (orgId, id) => `${org(orgId)}/invitations/${encodeURIComponent(id)}`;

export const organizationApi = Object.freeze({
  listInvitations: async (orgId, { offset = 0, signal } = {}) => {
    const response = await apiClient.get(`${org(orgId)}/invitations`, { params: { limit: 20, offset }, signal });
    return { items: response.data.data, pagination: response.data.pagination };
  },
  invite: (orgId, payload) => apiClient.post(`${org(orgId)}/invitations`, payload).then(dataOf),
  resend: (orgId, id) => apiClient.post(`${invitation(orgId, id)}/resend`).then(dataOf),
  revoke: (orgId, id) => apiClient.post(`${invitation(orgId, id)}/revoke`).then(dataOf),
  preview: (token) => apiClient.post('/invitations/preview', { token }).then(dataOf),
  respond: (token, accept) => apiClient.post(`/invitations/${accept ? 'accept' : 'decline'}`, { token }).then(dataOf),
  profile: (orgId, { signal } = {}) => apiClient.get(`${org(orgId)}/profile`, { signal }).then(dataOf),
  usage: (orgId, { signal } = {}) => apiClient.get(`${org(orgId)}/usage`, { signal }).then(dataOf),
  saveSettings: (orgId, payload) => apiClient.put(`${org(orgId)}/settings`, payload).then(dataOf),
  uploadLogo: (orgId, file, options) => uploadFile(`${org(orgId)}/logo`, file, options),
  removeLogo: (orgId) => apiClient.delete(`${org(orgId)}/logo`).then(dataOf),
  exportData: (orgId, payload) => apiClient.post(`${org(orgId)}/export`, payload).then(dataOf),
  close: (orgId, payload) => apiClient.post(`${org(orgId)}/close`, payload).then(dataOf),
  limits: (orgId, { signal } = {}) => apiClient.get(`/admin/orgs/${encodeURIComponent(orgId)}/limits`, { signal }).then(dataOf),
  saveLimits: (orgId, payload) => apiClient.put(`/admin/orgs/${encodeURIComponent(orgId)}/limits`, payload).then(dataOf),
});

export const invitationLink = (token) => `${window.location.origin}/invitations#token=${encodeURIComponent(token)}`;
