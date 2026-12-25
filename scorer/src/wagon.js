// Wagon wheel (shot map): where a scoring shot went on the ground. Strictly optional.
// A ball event may carry   shot: { a, d }
//   a: direction in whole degrees, 0-359. 0 is the top of the drawn ground (the bowler's end,
//      straight back past the bowler), 90 the right-hand side of the screen, clockwise.
//   d: how far, 0 (the batter) to 1 (the rope).
// It is the raw place on the ground: nothing here knows about left- or right-handed batters.
// The engine never reads the field, so scores are the same with and without it; Undo takes it
// away with its ball. Nothing here touches the screen or storage: tested in test/wagon.test.js.
import { summarize } from './engine.js';

export const ZONES = 8;
const ZONE_DEG = 360 / ZONES;

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// A shot the app can draw: both numbers present and in range.
export const validShot = (s) => isObj(s) && num(s.a) && s.a >= 0 && s.a < 360 && num(s.d) && s.d >= 0 && s.d <= 1;
// What a match file may bring on an event: no shot at all, or a well-formed one.
export const okShotField = (s) => s === undefined || s === null || validShot(s);

// Runs off the bat with no wicket: the only balls the scorer is asked about.
// (A no-ball hit for runs counts; wides, byes, leg byes and dots do not.)
export function wantsShot(ev) {
  if (!isObj(ev) || ev.t !== 'ball' || !(ev.runs > 0) || ev.wicket) return false;
  if (!ev.extra) return true;
  return ev.extra === 'nb' && (ev.nbOff || 'bat') === 'bat';
}

// A tap on the drawn ground, as offsets from its centre (x to the right, y DOWN, like the
// screen) and the ground's radius in the same unit. Taps outside the rope count as on it.
export function pointToShot(dx, dy, radius) {
  if (!num(dx) || !num(dy) || !(radius > 0)) return null;
  const dist = Math.hypot(dx, dy);
  const deg = dist === 0 ? 0 : (Math.atan2(dx, -dy) * 180) / Math.PI;
  const a = ((Math.round(deg) % 360) + 360) % 360;
  const d = Math.round(Math.min(1, dist / radius) * 100) / 100;
  return { a, d };
}

// The other way round, for drawing: offsets from the centre for a ground of `radius`.
export function shotPoint(shot, radius = 1) {
  const rad = (shot.a * Math.PI) / 180;
  return { x: Math.sin(rad) * shot.d * radius, y: -Math.cos(rad) * shot.d * radius };
}

// Eight equal zones clockwise from the top: zone 0 is 0-44 degrees, zone 1 is 45-89, ...
export function zoneOf(angle) {
  if (!num(angle)) return null;
  const a = ((angle % 360) + 360) % 360;
  return Math.floor(a / ZONE_DEG) % ZONES;
}

// 'six' | 'four' | 'run' (1, 2, 3 and the rare 5): the three colours of the wheel.
export const shotKind = (runs) => (runs === 6 ? 'six' : runs === 4 ? 'four' : 'run');

// Puts a shot on the ball at innings `inn`, event `at`. Anything else (no such ball, a ball
// that is not a scoring shot, a bad shot) leaves the match exactly as it was.
export function withShot(m, inn, at, shot) {
  const ev = m?.innings?.[inn]?.events?.[at];
  if (!validShot(shot) || !wantsShot(ev)) return m;
  const clean = { a: shot.a, d: shot.d };
  return {
    ...m,
    innings: m.innings.map((x, k) => (k === inn ? { ...x, events: x.events.map((e, j) => (j === at ? { ...e, shot: clean } : e)) } : x)),
  };
}

// Every drawn shot of an innings, in order: { pid (the batter who hit it), a, d, runs }.
// Balls without a shot, with a broken shot, or that the engine does not count are left out.
export function inningsShots(m, i) {
  const inn = m?.innings?.[i];
  if (!inn || !Array.isArray(inn.events)) return [];
  const out = [];
  inn.events.forEach((ev, k) => {
    if (!wantsShot(ev) || !validShot(ev.shot)) return;
    // who was on strike: the innings as it stood just before this ball
    const before = summarize({ ...m, innings: m.innings.map((x, j) => (j === i ? { ...x, events: inn.events.slice(0, k) } : x)) }, i);
    if (before.complete || before.needs || before.striker == null) return;
    out.push({ pid: before.striker, a: ev.shot.a, d: ev.shot.d, runs: ev.runs });
  });
  return out;
}

// Runs and shots in each of the eight zones, plus how many of each colour.
export function zoneTotals(shots) {
  const zones = Array.from({ length: ZONES }, () => ({ runs: 0, shots: 0 }));
  const kinds = { run: 0, four: 0, six: 0 };
  let runs = 0;
  let count = 0;
  for (const s of shots || []) {
    if (!validShot(s) || !(s.runs > 0)) continue;
    const z = zones[zoneOf(s.a)];
    z.runs += s.runs; z.shots += 1;
    kinds[shotKind(s.runs)] += 1;
    runs += s.runs; count += 1;
  }
  return { zones, kinds, runs, shots: count };
}

// One wheel per batter who has shots (in batting order of first shot), and the team's.
export function wagonData(m, i) {
  const all = inningsShots(m, i);
  const byPid = new Map();
  for (const s of all) {
    if (!byPid.has(s.pid)) byPid.set(s.pid, []);
    byPid.get(s.pid).push(s);
  }
  return { all, batters: [...byPid].map(([pid, shots]) => ({ pid, shots })) };
}
