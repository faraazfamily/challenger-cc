import { isRated, tierOf } from '../ratings';
import { t } from '../i18n';
import './powercard.css';

// The small power-card rating in the corner of a squad card, in the tier's metal.
// Nothing for a player who is not rated yet.
export default function RatingBadge({ rating }) {
  if (!isRated(rating)) return null;
  return (
    <span className={`pc-rating tier-${tierOf(rating)}`} role="img" aria-label={t('k_pc_badge', { n: rating.overall })}>
      <b dir="ltr" aria-hidden="true">{rating.overall}</b>
    </span>
  );
}
