import { HandHeart, Lightbulb, Sparkles, ThumbsUp } from 'lucide-react';
import { REACTION_OPTIONS, isReactionPressed } from '../../api/community-reaction.js';
import { t } from '../../i18n/locale.js';
import { REACTION_LABELS } from './community-shared.js';

const ICONS = { LIKE: ThumbsUp, HELPFUL: HandHeart, INSIGHTFUL: Lightbulb, THANKS: Sparkles };

/**
 * The four reactions, one per person. Under a comment (`compact`) the words are left to screen readers
 * and the tooltip, so the row stays short on a phone.
 */
export default function ReactionBar({ item, authenticated, disabled, onToggle, compact = false }) {
  return (
    <div className="reaction-list" role="group" aria-label={t('Phản hồi tích cực')}>
      {REACTION_OPTIONS.map(([type, key]) => {
        const pressed = isReactionPressed({ viewerReaction: item.viewerReaction, reactionKey: key, authenticated });
        const Icon = ICONS[type];
        const count = Number(item.reactionCounts?.[key] ?? 0);
        return (
          <button key={type} type="button" className="ll-reaction-btn" title={REACTION_LABELS[type]} aria-pressed={pressed ? 'true' : 'false'} disabled={disabled} onClick={() => onToggle(type, key)}>
            <Icon size={14} aria-hidden="true" />
            <span className={compact ? 'sr-only' : 'sr-only sm:not-sr-only'}>{REACTION_LABELS[type]}</span>
            {(!compact || count > 0) && <span className="tabular-nums font-semibold">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
