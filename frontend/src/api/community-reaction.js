export const REACTION_OPTIONS = Object.freeze([
  Object.freeze(['LIKE', 'like']),
  Object.freeze(['HELPFUL', 'helpful']),
  Object.freeze(['INSIGHTFUL', 'insightful']),
  Object.freeze(['THANKS', 'thanks']),
]);

const VALID_REACTIONS = new Set(['like', 'helpful', 'insightful', 'thanks']);

export function normalizeViewerReaction(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.toLowerCase();
  return VALID_REACTIONS.has(normalized) ? normalized : null;
}

export function isReactionPressed({ viewerReaction, reactionKey, authenticated = false }) {
  if (authenticated !== true) return false;
  return normalizeViewerReaction(viewerReaction) === reactionKey;
}

/** The post or comment as it will look once the server takes the change. */
export function applyReaction(item, reactionKey) {
  const current = normalizeViewerReaction(item.viewerReaction);
  const counts = { ...(item.reactionCounts ?? {}) };
  const step = (key, by) => { counts[key] = Math.max(0, Number(counts[key] ?? 0) + by); };
  if (current) step(current, -1);
  if (current !== reactionKey) step(reactionKey, 1);
  return { ...item, reactionCounts: counts, viewerReaction: current === reactionKey ? null : reactionKey };
}

/**
 * Shows the choice at once and takes it back when the server refuses. `type` is post or comment;
 * one request per item is in flight at a time, so a quick double press changes nothing.
 */
export async function executeReactionToggle({ apiClient, groupId, type, item, reactionType, reactionKey, inFlightKeys, onChange, setError, onSettled }) {
  const key = `${type}:${item.id}`;
  if (inFlightKeys?.has(key)) return { skipped: true };
  inFlightKeys?.add(key);
  setError?.(null);
  onChange(applyReaction(item, reactionKey));
  const path = `/community/groups/${encodeURIComponent(groupId)}/items/${type}/${encodeURIComponent(item.id)}/reaction`;
  try {
    if (normalizeViewerReaction(item.viewerReaction) === reactionKey) await apiClient.delete(path, { data: { charterAcknowledged: true } });
    else await apiClient.put(path, { reactionType, charterAcknowledged: true });
    return { skipped: false };
  } catch (error) {
    onChange(item);
    setError?.(error);
    return { skipped: false, error };
  } finally {
    inFlightKeys?.delete(key);
    onSettled?.(key);
  }
}
