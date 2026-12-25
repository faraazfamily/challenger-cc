// Local rules for street and club cricket. Each one is OFF unless the match was set up with it,
// so a match without `config.rules` replays exactly as it always did.
//
//   config.rules = {
//     lastMan: true,        the last batter bats on alone (all out when EVERY batter is out)
//     retireAt: 30,         a batter who reaches this many runs retires not out after that ball
//     retireBack: true,     ...and may come back, in the order they retired, once nobody else is left
//     wideCounts: true,     a wide is not bowled again: it counts as a ball of the over
//     nbCounts: true,       the same for a no-ball   (neither applies in the innings' last over)
//     maxOverBalls: 8,      an over ends after this many deliveries in all, wides and no-balls included
//     firstBallSafe: true,  a batter cannot be out on the first ball they face (the ball counts, no run)
//   }
// "No free hit after a no-ball" is the setup's older switch, config.freeHit === false.
//
// The engine enforces them (engine.js summarize); this file only knows their shape, their names
// and the club's saved set. Nothing here words anything on screen: the app translates the keys.
// Tested in test/localrules.test.js.

export const RULE_RANGE = { retireAt: [1, 999], maxOverBalls: [6, 20] };
const SWITCHES = ['lastMan', 'retireBack', 'wideCounts', 'nbCounts', 'firstBallSafe'];
const NUMBERS = ['retireAt', 'maxOverBalls'];
export const NO_RULES = Object.freeze({ lastMan: false, retireAt: 0, retireBack: false, wideCounts: false, nbCounts: false, maxOverBalls: 0, firstBallSafe: false });

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, key) => Number.isInteger(v) && v >= RULE_RANGE[key][0] && v <= RULE_RANGE[key][1];

// The rules the engine plays by: anything missing, odd or out of range is simply off.
// An over cannot be capped below its own length (bpo).
export function cleanRules(raw, bpo = 6) {
  if (!isObj(raw)) return NO_RULES;
  const out = { ...NO_RULES };
  for (const k of SWITCHES) out[k] = raw[k] === true;
  if (inRange(raw.retireAt, 'retireAt')) out.retireAt = raw.retireAt;
  if (inRange(raw.maxOverBalls, 'maxOverBalls') && raw.maxOverBalls >= bpo) out.maxOverBalls = raw.maxOverBalls;
  if (!out.retireAt) out.retireBack = false; // nobody retires, so nobody comes back
  return out;
}

// What a match file may bring (untrusted): no rules at all, or switches that are true / false and
// numbers that are off (0, null) or in range. Anything else and the file is refused.
export function okRules(raw) {
  if (raw === undefined || raw === null) return true;
  if (!isObj(raw)) return false;
  for (const k of SWITCHES) if (raw[k] !== undefined && typeof raw[k] !== 'boolean') return false;
  for (const k of NUMBERS) if (raw[k] !== undefined && raw[k] !== null && raw[k] !== 0 && !inRange(raw[k], k)) return false;
  return true;
}

// The rules that are on in a match, in a fixed order: [{ key, n? }].
export function activeRules(config) {
  const cfg = config || {};
  const r = cleanRules(cfg.rules, cfg.ballsPerOver || 6);
  const out = [];
  if (r.lastMan) out.push({ key: 'lastMan' });
  if (r.retireAt) out.push({ key: r.retireBack ? 'retireBack' : 'retireAt', n: r.retireAt });
  if (r.wideCounts) out.push({ key: 'wideCounts' });
  if (r.nbCounts) out.push({ key: 'nbCounts' });
  if (!cfg.freeHit) out.push({ key: 'noFreeHit' });
  if (r.maxOverBalls) out.push({ key: 'maxOverBalls', n: r.maxOverBalls });
  if (r.firstBallSafe) out.push({ key: 'firstBallSafe' });
  return out;
}

// English names: the scorecard PDF and the live score snapshot (the app's screens use
// k_sc_lr_r_<key> from the translations table instead).
const ENGLISH = {
  lastMan: () => 'Last man stands',
  retireAt: (n) => `Retire at ${n} runs`,
  retireBack: (n) => `Retire at ${n} runs (may bat again at the end)`,
  wideCounts: () => 'Wide not bowled again (except last over)',
  nbCounts: () => 'No-ball not bowled again (except last over)',
  noFreeHit: () => 'No free hit',
  maxOverBalls: (n) => `At most ${n} balls an over`,
  firstBallSafe: () => 'First-ball out does not count',
};
export const rulesEnglish = (config) => activeRules(config).map((r) => ENGLISH[r.key](r.n));

// ---- "my club's rules": the set saved on this phone (localStorage cs_rules) ----
// { rules: { ... }, freeHit: true | false }. Read back through cleanRules, so a damaged or
// hand-edited entry can only ever switch a rule off.
const KEY = 'cs_rules';
const box = () => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export function presetOf(config) {
  const cfg = config || {};
  return { rules: { ...cleanRules(cfg.rules, cfg.ballsPerOver || 6) }, freeHit: !!cfg.freeHit };
}
export function readPreset(text) {
  let v = null;
  try { v = JSON.parse(text || 'null'); } catch { return null; }
  if (!isObj(v) || !okRules(v.rules) || typeof v.freeHit !== 'boolean') return null;
  const preset = presetOf({ rules: v.rules, freeHit: v.freeHit });
  return activeRules(preset).length ? preset : null; // an empty set is not worth a button
}
export function savedRules() {
  try { return readPreset(box()?.getItem(KEY)); } catch { return null; }
}
// Returns false when the phone could not keep it (storage full or blocked).
export function saveRules(config) {
  try { box().setItem(KEY, JSON.stringify(presetOf(config))); return true; } catch { return false; }
}
export const samePreset = (a, b) => JSON.stringify(presetOf(a)) === JSON.stringify(presetOf(b));

// Setup: a number typed for a rule that the app cannot use. 'retire' | 'over' | null.
export function rulesError(raw) {
  if (!isObj(raw)) return null;
  if (raw.retireAt && !inRange(raw.retireAt, 'retireAt')) return 'retire';
  if (raw.maxOverBalls && !inRange(raw.maxOverBalls, 'maxOverBalls')) return 'over';
  return null;
}
// True when at least one rule kept in config.rules is on (the free-hit switch lives outside it).
export const anyRule = (rules) => Object.values(rules || {}).some(Boolean);
