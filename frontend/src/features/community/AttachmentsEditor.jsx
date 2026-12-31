import { FileText, X } from 'lucide-react';
import FileField from '../../components/ui/file-field.jsx';
import Input from '../../components/ui/input.jsx';
import { StoredImage } from '../../components/ui/stored-file.jsx';
import { t } from '../../i18n/locale.js';
import { POST_LIMITS, isImage, splitTags, tagProblem } from './post-draft.js';

/** The tags line of a post, with what is wrong with it said under the box. */
export function TagsField({ value, onChange }) {
  const problem = tagProblem(splitTags(value));
  return (
    <label className="field" htmlFor="community-post-tags">
      <span>{t('Thẻ (tùy chọn)')}</span>
      <Input id="community-post-tags" name="postTags" maxLength={200} placeholder={t('Ví dụ: React, SQL')} aria-invalid={Boolean(problem) || undefined} value={value} onChange={(event) => onChange(event.target.value)} />
      {problem
        ? <small className="field-error" role="alert">{problem === 'count' ? t('Mỗi bài tối đa {max} thẻ.', { max: POST_LIMITS.tags }) : t('Mỗi thẻ tối đa {max} ký tự, gồm chữ, số, khoảng trắng và các dấu . + # _ -', { max: POST_LIMITS.tagLength })}</small>
        : <small className="text-muted">{t('Cách nhau bằng dấu phẩy, tối đa {max} thẻ.', { max: POST_LIMITS.tags })}</small>}
    </label>
  );
}

/** Pictures with their descriptions and PDF files of one post. `onChange` receives an updater of the list. */
export default function AttachmentsEditor({ files, onChange, onRemove = null, onBusy }) {
  const images = files.filter(isImage);
  const documents = files.filter((file) => !isImage(file));
  const add = (file) => { if (file) onChange((current) => [...current, { ...file, alt: '' }]); };
  const remove = (file) => {
    onChange((current) => current.filter((item) => item.fileId !== file.fileId));
    onRemove?.(file);
  };
  const describe = (fileId, alt) => onChange((current) => current.map((item) => (item.fileId === fileId ? { ...item, alt } : item)));
  return (
    <>
      {images.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('Ảnh đính kèm')}>
          {images.map((file) => (
            <li key={file.fileId} className="grid content-start gap-2 rounded-xl border border-hairline p-2">
              <StoredImage file={file} alt={file.alt || file.name} className="h-32 w-full rounded-lg object-cover" />
              <label className="field">
                <span>{t('Mô tả ảnh')}</span>
                <Input name="postImageAlt" maxLength={200} placeholder={t('Ảnh này cho thấy gì?')} value={file.alt ?? ''} onChange={(event) => describe(file.fileId, event.target.value)} />
              </label>
              <button type="button" className="text-button inline-flex min-h-11 items-center gap-1 justify-self-start" onClick={() => remove(file)}><X size={16} aria-hidden="true" />{t('Bỏ ảnh')}</button>
            </li>
          ))}
        </ul>
      )}
      {documents.length > 0 && (
        <ul className="grid gap-2" aria-label={t('Tệp PDF đính kèm')}>
          {documents.map((file) => (
            <li key={file.fileId} className="flex min-h-11 items-center gap-3 rounded-xl border border-hairline bg-subtle px-3 py-2">
              <FileText size={18} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 flex-1 break-words text-sm">{file.name}</span>
              <button type="button" className="text-button inline-flex min-h-11 items-center gap-1" onClick={() => remove(file)}><X size={16} aria-hidden="true" />{t('Bỏ tệp')}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {images.length < POST_LIMITS.images && <FileField label={t('Thêm ảnh ({count}/{max})', { count: images.length, max: POST_LIMITS.images })} purpose="post_image" kinds={['image']} value={null} onChange={add} onBusy={onBusy} />}
        {documents.length < POST_LIMITS.documents && <FileField label={t('Thêm tệp PDF ({count}/{max})', { count: documents.length, max: POST_LIMITS.documents })} purpose="post_document" kinds={['pdf']} value={null} onChange={add} onBusy={onBusy} />}
      </div>
    </>
  );
}
