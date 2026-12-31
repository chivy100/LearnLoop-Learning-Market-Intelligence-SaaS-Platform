import { useEffect, useState } from 'react';
import { organizationApi } from '../../api/organization.js';
import { Card } from '../../components/ui/card.jsx';
import { formatWorkspaceName, isPlaceholderDisplayName } from '../../components/ui/display-hygiene.js';
import { StoredImage } from '../../components/ui/stored-file.jsx';
import { t } from '../../i18n/locale.js';

/** The organization's logo, introduction and contacts, when it has filled any in. */
export default function OrganizationCard({ organizationPublicId }) {
  const [profile, setProfile] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    setProfile(null);
    // This card only adds to the page: if it cannot be read, the page stands without it.
    organizationApi.profile(organizationPublicId, { signal: controller.signal }).then(setProfile, () => {});
    return () => controller.abort();
  }, [organizationPublicId]);

  // A text that still carries the fixture marker was written for developers, not for members.
  const description = profile?.description && !isPlaceholderDisplayName(profile.description) ? profile.description : null;
  if (!profile || !(profile.logoFileId || description || profile.contactEmail || profile.websiteUrl)) return null;
  return (
    <Card className="content-card ll-enter" aria-label={t('Thông tin tổ chức')}>
      <div className="flex flex-wrap items-start gap-4">
        {profile.logoFileId && <StoredImage file={{ fileId: profile.logoFileId }} alt={t('Logo của {name}', { name: formatWorkspaceName(profile.name) })} className="h-16 w-16 rounded-xl border border-hairline object-contain" />}
        <div className="min-w-0 flex-1">
          <h2 className="mt-0 break-words text-lg">{formatWorkspaceName(profile.name)}</h2>
          {description && <p className="muted-copy mt-1 whitespace-pre-line break-words text-sm">{description}</p>}
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {profile.contactEmail && <a className="break-all underline" href={`mailto:${profile.contactEmail}`}>{profile.contactEmail}</a>}
            {profile.websiteUrl && <a className="break-all underline" href={profile.websiteUrl} target="_blank" rel="noopener noreferrer">{profile.websiteUrl}</a>}
          </p>
        </div>
      </div>
    </Card>
  );
}
