import { useStoredImage } from '../../components/ui/stored-file.jsx';
import { getInitials } from '../../components/ui/display-hygiene.js';

const SIZES = { sm: 'h-7 w-7 text-[0.65rem]', md: '', lg: 'h-20 w-20 text-xl' };

/** The picture a member chose to show, else their initials. It sits next to the name, so it says nothing itself. */
export default function MemberAvatar({ fileId = null, name, size = 'md' }) {
  const { url } = useStoredImage(fileId);
  return (
    <span className={`ll-avatar overflow-hidden ${SIZES[size]}`} aria-hidden="true">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : getInitials(name)}
    </span>
  );
}
