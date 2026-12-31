import { useEffect, useState } from 'react';
import { Download, ImageOff } from 'lucide-react';
import { fetchFile, saveFile } from '../../api/files.js';
import CanonicalErrorAlert from '../CanonicalErrorAlert.jsx';
import { t } from '../../i18n/locale.js';
import { formatFileSize } from './file-rules.js';

const MAX_KEPT = 60;
const kept = new Map();

/** One download per picture while the page is open. The oldest are let go so memory stays small. */
function objectUrl(fileId) {
  if (kept.has(fileId)) return kept.get(fileId);
  const loading = fetchFile(fileId).then((blob) => URL.createObjectURL(blob));
  kept.set(fileId, loading);
  loading.catch(() => kept.delete(fileId));
  if (kept.size > MAX_KEPT) {
    const [oldest, url] = kept.entries().next().value;
    kept.delete(oldest);
    url.then((address) => URL.revokeObjectURL(address), () => {});
  }
  return loading;
}

/** Pictures belong to whoever is signed in. */
export function forgetPictures() {
  for (const url of kept.values()) url.then((address) => URL.revokeObjectURL(address), () => {});
  kept.clear();
}

export function useStoredImage(fileId) {
  const [state, setState] = useState({ fileId: null, url: null, failed: false });
  useEffect(() => {
    if (!fileId) return undefined;
    let active = true;
    objectUrl(fileId).then(
      (url) => { if (active) setState({ fileId, url, failed: false }); },
      () => { if (active) setState({ fileId, url: null, failed: true }); },
    );
    return () => { active = false; };
  }, [fileId]);
  return state.fileId === fileId ? state : { url: null, failed: false };
}

export function StoredImage({ file, alt, className = '' }) {
  const { url, failed } = useStoredImage(file?.fileId);
  const ratio = file?.width && file?.height ? { aspectRatio: `${file.width} / ${file.height}` } : undefined;
  if (failed) return <span role="img" aria-label={alt || t('Không tải được ảnh')} className={`grid place-items-center bg-subtle text-muted ${className}`} style={ratio}><ImageOff size={20} aria-hidden="true" /></span>;
  if (!url) return <span aria-hidden="true" className={`skeleton block ${className}`} style={ratio} />;
  return <img src={url} alt={alt} width={file.width ?? undefined} height={file.height ?? undefined} className={className} style={ratio} />;
}

export function FileDownload({ file, className = '' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function download() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await saveFile(file); } catch (requestError) { setError(requestError); } finally { setBusy(false); }
  }
  return (
    <span className={`inline-grid gap-1 ${className}`}>
      <button type="button" className="text-button inline-flex min-h-11 items-center gap-2 text-left" disabled={busy} onClick={download}>
        <Download size={16} aria-hidden="true" className="shrink-0" />
        <span className="break-words">{busy ? t('Đang tải xuống…') : file.name} <span className="font-normal text-muted">({formatFileSize(file.byteSize)})</span></span>
      </button>
      <CanonicalErrorAlert error={error} />
    </span>
  );
}
