import { ExternalLink } from 'lucide-react';
import { FileDownload, StoredImage } from '../../components/ui/stored-file.jsx';
import { t } from '../../i18n/locale.js';
import RichText from '../community/RichText.jsx';

/** What a learner reads in one part of a module. */
export default function PartView({ part }) {
  return (
    <div className="grid gap-3">
      {part.body && <RichText text={part.body} />}
      {part.type === 'link' && part.url && (
        <a className="inline-flex min-h-11 items-center gap-2 break-all font-semibold text-teal-700 underline" href={part.url} target="_blank" rel="noopener noreferrer nofollow">
          <ExternalLink size={16} aria-hidden="true" className="shrink-0" /> {part.url}
          <span className="sr-only">{t('(mở trong tab mới)')}</span>
        </a>
      )}
      {part.type === 'file' && (part.file ? (
        <>
          {part.file.mediaType?.startsWith('image/') && <StoredImage file={part.file} alt={part.title} className="h-auto max-h-[32rem] w-auto max-w-full rounded-xl border border-hairline object-contain" />}
          <FileDownload file={part.file} />
        </>
      ) : <p className="text-sm text-muted">{t('Tệp này không còn.')}</p>)}
    </div>
  );
}
