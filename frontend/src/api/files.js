import { apiClient } from './client.js';

export const FILE_RULES = Object.freeze({
  image: { accept: 'image/jpeg,image/png,image/webp', maxBytes: 5 * 1024 * 1024 },
  pdf: { accept: 'application/pdf', maxBytes: 10 * 1024 * 1024 },
});

/** Sends one file; `onProgress` receives 0 to 100. */
export async function uploadFile(url, file, { signal, onProgress } = {}) {
  const form = new FormData();
  form.append('file', file);
  const response = await apiClient.post(url, form, {
    signal,
    onUploadProgress: ({ loaded, total }) => { if (total) onProgress?.(Math.round((loaded / total) * 100)); },
  });
  return response.data.data;
}

/** Files need the sign-in token, so the browser cannot load them from a plain address. */
export async function fetchFile(fileId, { signal } = {}) {
  const response = await apiClient.get(`/files/${encodeURIComponent(fileId)}`, { responseType: 'blob', signal });
  return response.data;
}

export const filesApi = Object.freeze({
  upload: (purpose, file, options) => uploadFile(`/files/${purpose}`, file, options),
  discard: (fileId) => apiClient.delete(`/files/${encodeURIComponent(fileId)}`),
});

export async function saveFile({ fileId, name }) {
  const url = URL.createObjectURL(await fetchFile(fileId));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
