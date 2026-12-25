import { t, tx } from './i18n';
import { SUB_LABELS, TIER_COLORS, isRated, tierOf } from './ratings';

// The share picture of a player's power card (kind 'power' in share.js, which hands over its
// drawing kit "k"): the overall rating in the tier's colour, the photo, and the six sub-ratings.

const W = 1080;
const MUTED = '#a9bbd1';
export function drawPower(k, ctx, { player, clubName }, crest, photo) {
  const rating = player.rating || { rated: false, subs: [] };
  const rated = isRated(rating);
  const tier = tierOf(rating);
  const [light, deep] = TIER_COLORS[tier];
  k.background();
  k.header(crest, clubName);

  // rating on the near side, photo on the far side (mirrored for Arabic and Urdu)
  const nearX = k.rtl ? W - 290 : 290;
  const farX = k.rtl ? 330 : W - 330;
  k.circle(photo || crest, farX, 540, 170, !photo);
  if (rated) {
    const glow = ctx.createLinearGradient(0, 400, 0, 620);
    glow.addColorStop(0, light);
    glow.addColorStop(1, deep);
    k.line(rating.overall, nearX, 610, { size: 250, weight: 800, color: glow, max: 380, ltr: true });
    k.line(t('k_pc_overall'), nearX, 672, { size: 34, weight: 700, family: 'body', color: MUTED, max: 400 });
    k.pill(t(`k_pc_tier_${tier}`), nearX, 728, { size: 30, bg: deep, color: '#071018' });
  } else {
    k.wrapped(t('k_pc_not_rated'), nearX, 540, { size: 60, weight: 800, family: 'display', color: light, max: 400, maxLines: 2, gap: 1.2 });
  }

  k.line(player.name, W / 2, 846, { size: 88, min: 44, weight: 800, color: '#fff', max: W - 140 });
  const role = [tx(player.role), player.is_captain ? t('k_captain') : player.is_vice_captain ? t('k_vice_captain') : ''].filter(Boolean).join(' · ');
  k.pill(role, W / 2, 904, { size: 28, bg: 'rgba(59,182,220,0.18)', color: '#67d4f0', weight: 700 });

  // six bars, two columns of three
  const colW = 420;
  const gap = 60;
  const x0 = (W - colW * 2 - gap) / 2;
  (rating.subs || []).slice(0, 6).forEach((sub, i) => {
    const col = i < 3 ? 0 : 1;
    const x = x0 + (k.rtl ? 1 - col : col) * (colW + gap);
    const y = 990 + (i % 3) * 84;
    const has = sub.value != null;
    k.line(t(SUB_LABELS[sub.key] || sub.key), k.rtl ? x + colW : x, y, { size: 30, weight: 700, family: 'body', color: MUTED, max: colW - 90, align: 'start' });
    k.line(has ? sub.value : '-', k.rtl ? x : x + colW, y, { size: 40, weight: 800, color: has ? '#fff' : '#6f8299', max: 80, align: k.rtl ? 'left' : 'right', ltr: true });
    k.box(x, y + 14, colW, 14, 7, 'rgba(255,255,255,0.10)');
    if (has) {
      const w = Math.max(14, (colW * sub.value) / 99);
      const fill = ctx.createLinearGradient(x, 0, x + colW, 0);
      fill.addColorStop(k.rtl ? 1 : 0, deep);
      fill.addColorStop(k.rtl ? 0 : 1, light);
      k.box(k.rtl ? x + colW - w : x, y + 14, w, 14, 7, fill);
    }
  });
  k.footer();
}
