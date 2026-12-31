/** What the profile form sends. */
export const INTEREST_LIMITS = Object.freeze({ count: 10, length: 30 });

export const splitInterests = (text) => [...new Set(String(text ?? '').split(',').map((word) => word.replace(/\s+/gu, ' ').trim()).filter(Boolean))];

export const interestProblem = (words) => words.length > INTEREST_LIMITS.count || words.some((word) => word.length > INTEREST_LIMITS.length);

export function profilePayload(form, shown, visibilityNames) {
  return {
    headline: form.headline || null,
    bio: form.bio || null,
    languages: form.languages || null,
    interests: splitInterests(form.interests),
    ...Object.fromEntries(visibilityNames.map((name) => [name, shown(name)])),
    // A picture is sent only when it was changed: a new upload, or null to take it away.
    ...(form.avatar === undefined ? {} : { avatarFileId: form.avatar?.fileId ?? null }),
    ...(form.cover === undefined ? {} : { coverFileId: form.cover?.fileId ?? null }),
  };
}
