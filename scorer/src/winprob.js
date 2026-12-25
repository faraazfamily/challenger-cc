// Win chance in a limited-overs chase. An ESTIMATE from runs needed, balls left and wickets in
// hand, set against the first innings' scoring rate. It is not a prediction and knows nothing
// about the players, the pitch or the weather.
//
// The model, in three steps:
//   1. Runs the chasing side can still expect = balls left x the first innings' runs per ball,
//      scaled down when few wickets are left for the balls to come (a side five down with
//      fifteen overs to go will not get to use all of them at full speed).
//   2. Margin = expected runs - runs needed, measured against a spread that grows with the
//      runs still to be made (a long chase is less certain than six to win).
//   3. The margin is turned into a chance with an S-curve.
// By construction the chance never goes up when more runs are needed, and never goes down
// with more balls or more wickets. 0% and 100% are kept for a decided match.
// Pure: no screen, no storage.

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const DEFAULT_RATE = 7.5; // runs an over, when the first innings tells nothing
const BALLS_PER_WICKET = 24; // roughly how long one more wicket in hand keeps the scoring going
const used = (wickets, balls) => 1 - Math.exp((-wickets * BALLS_PER_WICKET) / balls);

/**
 * need: runs still needed to win (target - runs). ballsLeft: legal balls left.
 * wickets: wickets in hand. firstRate: first-innings runs per over. bpo: balls per over.
 * wicketsTotal: wickets a side has (10 for eleven a side). over: the innings is finished.
 * Returns { chance, decided, tie }: chance is the chasing side's, from 0 to 1.
 */
export function winChance({ need, ballsLeft, wickets, firstRate, bpo = 6, wicketsTotal = 10, over = false } = {}) {
  const n = Math.max(0, Math.round(num(need, 0)));
  const b = Math.max(0, Math.floor(num(ballsLeft, 0)));
  const w = Math.max(0, Math.floor(num(wickets, 0)));

  if (n <= 0) return { chance: 1, decided: true, tie: false };
  if (over || b <= 0 || w <= 0) {
    // one short with nothing left is a tie: scores level
    return n === 1 ? { chance: 0.5, decided: true, tie: true } : { chance: 0, decided: true, tie: false };
  }

  // more than a six off every ball left: only extras could do it
  if (n > b * 6) return { chance: 0.01, decided: false, tie: false };

  const perOver = Math.max(1, num(bpo, 6));
  const rate = clamp(num(firstRate, 0) > 0 ? num(firstRate, DEFAULT_RATE) : DEFAULT_RATE, 3, 15) / perOver;
  const all = Math.max(w, Math.floor(num(wicketsTotal, 10)), 1);
  const expected = b * rate * (used(w, b) / used(all, b));
  const spread = 1.5 + 1.5 * Math.sqrt(n);
  const z = (expected - n) / spread;
  const chance = 1 / (1 + Math.exp(-1.702 * z)); // close to the normal curve
  return { chance: clamp(Number.isFinite(chance) ? chance : 0.5, 0.01, 0.99), decided: false, tie: false };
}

// Whole percentages for the two sides that always add up to 100. While the match is still
// open neither side shows 0 or 100.
export function winSplit(input) {
  const r = winChance(input);
  let chasing = Math.round(r.chance * 100);
  if (!r.decided) chasing = clamp(chasing, 1, 99);
  return { chasing, defending: 100 - chasing, decided: r.decided, tie: r.tie };
}

// What the bar needs from a match, or null when there is nothing to show: only the chase of a
// one-innings-a-side match with an overs limit; not after "End match" or an abandoned chase.
export function chaseInputs(match, summarize) {
  const cfg = match?.config || {};
  if ((cfg.inningsPerSide || 1) !== 1 || match.innings.length !== 2 || match.resultOverride) return null;
  const s = summarize(match, 1);
  if (s.target === null || s.ballsLeft === null) return null;
  if (s.reason === 'end') return null; // stopped by rain: no result, nothing to estimate
  const first = summarize(match, 0);
  const bpo = cfg.ballsPerOver || 6;
  const side = cfg.playersPerSide || s.battingPlayers.length || 11;
  // wickets the side can lose: the engine says (all of them when the last man stands)
  const all = Math.max(1, Number.isFinite(s.wicketsMax) ? s.wicketsMax : side - 1);
  return {
    need: s.need, ballsLeft: s.ballsLeft, wickets: Math.max(0, all - s.wickets), wicketsTotal: all,
    firstRate: first.legal ? (first.runs * bpo) / first.legal : 0, bpo, over: s.complete,
    chasing: s.teamName, defending: first.teamName,
  };
}
