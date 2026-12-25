// The score as a short message for WhatsApp: at the end of an over, or whenever "Share score now"
// is tapped. `tr` is the app's t(), so the message is in the language on screen (the engine's own
// sentences, like "need 40 runs from 36 balls", already are).
import { summarize, matchTitle, matchResult, situation } from './engine.js';

export const chipText = (chips) => chips.map((c) => (c.label === '•' ? '0' : c.label)).join(' ');

// overNo: the over that has just ended (its balls are listed); leave out for "now".
export function liveScoreText(match, tr, { overNo } = {}) {
  const i = match.innings.length - 1;
  const s = summarize(match, i);
  const lines = [matchTitle(match)];
  const over = overNo ? s.completedOvers[overNo - 1] : null;
  if (over) lines.push(tr('k_sc_tx_over_end', { n: over.no, balls: chipText(over.chips) }));
  lines.push(tr('k_sc_tx_score', { team: s.teamName, score: `${s.runs}/${s.wickets}${s.declared ? 'd' : ''}`, overs: s.overs }));

  const res = matchResult(match);
  if (res.done) { lines.push(res.text); return lines.join('\n'); }

  if (s.opened && !s.complete) {
    const crease = [s.striker, s.nonStriker].map((pid) => s.batters.find((b) => b.pid === pid)).filter(Boolean)
      .map((b) => `${b.name} ${b.runs}${b.pid === s.striker ? '*' : ''} (${b.balls})`);
    if (crease.length) lines.push(crease.join(', '));
    if (!over && s.currentChips.length) lines.push(tr('k_sc_tx_this_over', { balls: chipText(s.currentChips) }));
  }
  const rates = [tr('k_sc_tx_rr', { rr: s.crr.toFixed(2) })];
  if (s.target !== null && s.rrr !== null && !s.complete) rates.push(tr('k_sc_tx_rrr', { rr: s.rrr.toFixed(2) }));
  if (s.legal) lines.push(rates.join(' · '));
  const sit = i > 0 ? situation(match) : '';
  if (sit) lines.push(sit);
  return lines.join('\n');
}
