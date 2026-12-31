import { apiClient } from './client.js';

const dataOf = (response) => response.data.data;

export const mfaApi = Object.freeze({
  status: ({ signal } = {}) => apiClient.get('/me/mfa', { signal }).then(dataOf),
  setup: (password) => apiClient.post('/me/mfa/setup', { password }).then(dataOf),
  confirm: (code) => apiClient.post('/me/mfa/confirm', { code }).then(dataOf),
  disable: (input) => apiClient.post('/me/mfa/disable', input).then(dataOf),
  renewRecoveryCodes: (password) => apiClient.post('/me/mfa/recovery-codes', { password }).then(dataOf),
});
