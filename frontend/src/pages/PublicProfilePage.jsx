import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { growthApi } from '../api/growth.js';
import { extractPublicProfileFields } from './public-profile-model.js';
import CanonicalErrorAlert from '../components/CanonicalErrorAlert.jsx';
import { Card } from '../components/ui/card.jsx';
import StatusNotice from '../components/ui/status-notice.jsx';
import { StoredImage } from '../components/ui/stored-file.jsx';
import { buttonStyles } from '../components/ui/button.jsx';
import { cleanSyntheticTitle } from '../components/ui/display-hygiene.js';
import { FollowButton } from '../features/community/PeoplePage.jsx';
import MemberAvatar from '../features/community/MemberAvatar.jsx';
import { formatTimestamp } from '../features/community/community-shared.js';
import { SKILL_LEVEL_LABELS, VERIFICATION_LABELS } from '../features/growth/growth-shared.js';
import { t } from '../i18n/locale.js';

/**
 * Community Public Profile Projection.
 * Route: /profiles/:publicUserRef.
 * Renders strictly allowlisted public fields returned by the backend DTO.
 */
export default function PublicProfilePage() {
  const { publicUserRef } = useParams();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setProfile(null);
    growthApi.getPublicProfile(publicUserRef, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setProfile(extractPublicProfileFields(data));
        }
      })
      .catch((requestError) => {
        if (requestError?.code !== 'ERR_CANCELED' && !controller.signal.aborted) {
          setError(requestError);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [publicUserRef, reloadTick]);

  const section = (title, children) => (
    <section className="mt-6 border-t border-hairline pt-5" aria-label={title}>
      <h2 className="mt-0">{title}</h2>
      {children}
    </section>
  );

  return (
    <div className="w-full ll-enter">
      <Card className="content-card ll-page-reading mx-auto" aria-labelledby="public-profile-title">
        <p className="eyebrow">{t('Hồ sơ thành viên cộng đồng')}</p>
        {loading ? (
          <StatusNotice variant="loading">{t('Đang tải hồ sơ…')}</StatusNotice>
        ) : error ? (
          <>
            <h1 id="public-profile-title" className="font-editorial">{t('Không thể xem hồ sơ')}</h1>
            <CanonicalErrorAlert error={error} onRetry={() => setReloadTick((n) => n + 1)} />
            <p className="fine-print">{t('Hồ sơ này không được công khai hoặc không tồn tại trong nhóm học tập chung của bạn.')}</p>
            <div className="mt-5">
              <Link className={buttonStyles({ variant: 'secondary' })} to="/community">{t('Quay lại cộng đồng')}</Link>
            </div>
          </>
        ) : profile ? (
          <>
            {profile.cover && <StoredImage file={profile.cover} alt={t('Ảnh bìa của {name}', { name: profile.displayName })} className="mb-4 h-40 w-full rounded-xl object-cover" />}
            <div className="flex items-center gap-4">
              <MemberAvatar fileId={profile.avatar?.fileId} name={profile.displayName} size="lg" />
              <h1 id="public-profile-title" className="font-editorial min-w-0 break-words">{profile.displayName}</h1>
            </div>
            {profile.followed !== undefined && <div className="mt-3 flex"><FollowButton userId={publicUserRef} name={profile.displayName} followed={profile.followed} onChanged={(followed) => setProfile((current) => ({ ...current, followed }))} /></div>}
            {profile.headline ? (
              <p className="mt-2 text-lg font-medium text-text-secondary break-words">{profile.headline}</p>
            ) : (
              <p className="fine-print">{t('Chưa chia sẻ dòng giới thiệu ngắn.')}</p>
            )}
            {profile.bio ? section(t('Giới thiệu'), <p className="mt-2 whitespace-pre-wrap break-words leading-7 text-ink">{profile.bio}</p>) : (
              <p className="fine-print">{t('Chưa chia sẻ tiểu sử công khai.')}</p>
            )}
            {(profile.interests || profile.languages) && section(t('Sở thích và ngôn ngữ'), (
              <>
                {profile.interests && <ul className="mt-2 flex flex-wrap gap-1.5">{profile.interests.map((word) => <li key={word} className="status-pill">{word}</li>)}</ul>}
                {profile.languages && <p className="mt-2 text-sm text-text-secondary break-words">{t('Ngôn ngữ: {value}', { value: profile.languages })}</p>}
              </>
            ))}
            {profile.skills && section(t('Kỹ năng'), (
              <ul className="mt-2 grid gap-2">
                {profile.skills.map((skill) => (
                  <li key={skill.name} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <strong>{skill.name}</strong>
                    <span className="text-muted">{SKILL_LEVEL_LABELS[skill.level] ?? skill.level}<span className="ll-gap" />{VERIFICATION_LABELS[skill.verification] ?? skill.verification}</span>
                  </li>
                ))}
              </ul>
            ))}
            {profile.activity && section(t('Hoạt động trong các nhóm bạn đọc được'), (
              <>
                <p className="mt-2 text-sm text-text-secondary">{t('{posts} bài viết', { posts: profile.activity.posts })}<span className="ll-gap" />{t('{comments} bình luận', { comments: profile.activity.comments })}</p>
                {profile.activity.recent.length > 0 && (
                  <ul className="mt-2 grid gap-2">
                    {profile.activity.recent.map((post) => (
                      <li key={post.postId} className="text-sm">
                        <Link className="font-medium text-teal-700 underline break-words" to={`/community/groups/${encodeURIComponent(post.groupPublicId)}?post=${post.postId}`}>{post.title}</Link>
                        <span className="block text-xs text-muted">{cleanSyntheticTitle(post.groupName)}<span className="ll-gap" />{formatTimestamp(post.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ))}
            <p className="fine-print mt-6">{t('Chỉ hiển thị các phần được chủ tài khoản chủ động chia sẻ cho cộng đồng. Email, minh chứng và nhật ký cá nhân không bao giờ hiển thị tại đây.')}</p>
            <div className="mt-4">
              <Link className={buttonStyles({ variant: 'secondary' })} to="/community">{t('Quay lại cộng đồng')}</Link>
            </div>
          </>
        ) : null}
      </Card>
    </div>
  );
}
