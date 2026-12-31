import { t } from '../i18n/locale.js';
/**
 * Strictly allowlist public profile fields for (/profiles/:publicUserRef).
 * Never forwards email, private skills, evidence links, goals, roadmaps, or journals.
 */
export function extractPublicProfileFields(dto) {
  if (!dto || typeof dto !== 'object') return null;
  const displayName = typeof dto.displayName === 'string' && dto.displayName.trim()
    ? dto.displayName.trim()
    : t('Thành viên cộng đồng');
  const words = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  // Each part is rebuilt field by field, so nothing the page does not know about is carried along.
  const picture = (file) => (typeof file?.fileId === 'string' ? { fileId: file.fileId, width: file.width, height: file.height } : null);
  const activity = dto.activity && typeof dto.activity === 'object' ? {
    posts: Number(dto.activity.posts) || 0,
    comments: Number(dto.activity.comments) || 0,
    recent: (dto.activity.recent ?? []).map(({ postId, title, createdAt, groupPublicId, groupName }) => ({ postId: String(postId), title, createdAt, groupPublicId, groupName })),
  } : null;
  const interests = (dto.interests ?? []).filter((item) => words(item));
  const skills = (dto.skills ?? []).filter((skill) => words(skill?.name)).map(({ name, level, verification }) => ({ name, level, verification }));
  const avatar = picture(dto.avatar);
  const cover = picture(dto.cover);
  const languages = words(dto.languages);
  // A part the owner keeps to themselves has no key at all.
  return Object.freeze({
    displayName,
    headline: words(dto.headline),
    bio: words(dto.bio),
    ...(languages ? { languages } : {}),
    ...(interests.length ? { interests } : {}),
    ...(skills.length ? { skills } : {}),
    ...(avatar ? { avatar } : {}),
    ...(cover ? { cover } : {}),
    ...(activity ? { activity } : {}),
    // Present only for a listed member who is someone else.
    ...(typeof dto.followed === 'boolean' ? { followed: dto.followed } : {}),
  });
}

/**
 * Pure filter helper for Public IT Taxonomy (/market/taxonomy).
 */
export function filterPublicTaxonomy(catalog, { query = '', track = 'all' } = {}) {
  const safeCatalog = catalog && typeof catalog === 'object' ? catalog : {};
  const q = String(query ?? '').trim().toLowerCase();
  const normalizedTrack = String(track ?? 'all').trim();

  const roles = (Array.isArray(safeCatalog.roles) ? safeCatalog.roles : []).filter((role) => {
    const matchesTrack = normalizedTrack === 'all' || role.domainTrack === normalizedTrack;
    const matchesQuery = !q || `${role.name ?? ''} ${role.code ?? ''} ${role.domainTrack ?? ''}`.toLowerCase().includes(q);
    return matchesTrack && matchesQuery;
  });

  const skills = (Array.isArray(safeCatalog.skills) ? safeCatalog.skills : []).filter((skill) => (
    !q || `${skill.name ?? ''} ${skill.code ?? ''} ${skill.category ?? ''}`.toLowerCase().includes(q)
  ));

  const visibleSkillIds = new Set(skills.map((skill) => String(skill.id)));
  const aliases = (Array.isArray(safeCatalog.aliases) ? safeCatalog.aliases : []).filter((alias) => {
    const matchesQuery = !q || `${alias.alias ?? ''} ${alias.normalized ?? ''}`.toLowerCase().includes(q);
    return matchesQuery || visibleSkillIds.has(String(alias.canonicalSkillId));
  });

  return { roles, skills, aliases };
}
