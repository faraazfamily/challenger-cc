// Power-card ratings come ready-made from the server (backend-go/internal/server/ratings.go
// holds the one formula). This file only knows how to label and colour them.

// sub-rating key -> translation key, in the order the server sends them
export const SUB_LABELS = {
  batting: 'k_batting', power: 'k_pc_power', consistency: 'k_pc_consistency',
  bowling: 'k_bowling', control: 'k_pc_control', experience: 'k_pc_experience',
};

// The same limits as ratings.go (tierSilver / tierGold / tierSpecial, ratingProvisional);
// only used to word the "How ratings work" text. The tier itself always comes from the server.
export const TIER_FROM = { silver: 60, gold: 72, special: 84 };
export const PROVISIONAL_MATCHES = 5;

// [light, deep] metal colours per tier, for the canvas share picture (the page uses powercard.css)
export const TIER_COLORS = {
  bronze: ['#f3c6a0', '#c7814a'],
  silver: ['#f1f5f9', '#aab8c8'],
  gold: ['#fff3c4', '#f5b700'],
  special: ['#b9f3ff', '#3bb6dc'],
  none: ['#c5d0dd', '#7b8a9c'],
};

export const isRated = (rating) => !!rating && rating.rated === true && Number.isFinite(rating.overall);
export const tierOf = (rating) => (isRated(rating) && TIER_COLORS[rating.tier] ? rating.tier : 'none');
