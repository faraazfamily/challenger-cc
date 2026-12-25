// The live score snapshot: what this phone sends to the club website while a match is "live".
// A pure function of the match (no storage, no network, no wording), tested in
// test/livesnap.test.js. It carries DATA only: teams, scores, the players' names as typed, the
// scorecard. The website adds every word in the visitor's language. Nothing else from the phone
// is in it: no match id, no other matches, no squad list, no settings.
// The shape and every limit are checked again by the server (backend-go/internal/server/live.go).
import { summarize, matchTitle, nextStep, teamRuns, oversLimit, inEnglish, fmtOvers } from './engine.js';
import { rulesEnglish } from './localrules.js';

export const LIVE_V = 1;
export const LIVE_MAX = { name: 60, title: 130, how: 120, note: 200, format: 12, rows: 40, over: 40, recent: 12, num: 99999, bytes: 60000, rules: 8, rule: 80 };

// One tidy line of at most `max` letters (counted the way the server counts them).
export function clip(text, max) {
  const clean = String(text ?? '').replace(/\p{Cc}/gu, ' ').split(/\s+/u).filter(Boolean).join(' ');
  return Array.from(clean).slice(0, max).join('').trim();
}
const name = (s) => clip(s, LIVE_MAX.name) || '?';
const num = (v) => Math.max(0, Math.min(LIVE_MAX.num, Math.trunc(Number(v) || 0)));
const numOrNull = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : num(v));
const KINDS = new Set(['dot', 'run', 'four', 'six', 'w', 'x']);
const chip = (c) => ({ t: KINDS.has(c.t) ? c.t : 'run', label: String(c.label ?? '').replace(/[^0-9A-Za-z+•]/g, '').slice(0, 8) || '0' });
const overs = (text) => (/^\d{1,4}\.\d$/.test(text) ? text : '0.0');

const batLine = (b) => ({ name: name(b.name), runs: num(b.runs), balls: num(b.balls), fours: num(b.fours), sixes: num(b.sixes) });
const bowlLine = (b) => ({ name: name(b.name), overs: overs(b.overs), balls: num(b.legal), maidens: num(b.maidens), runs: num(b.runs), wkts: num(b.wk), wd: num(b.wd), nb: num(b.nb) });

function inningsCard(m, i, s) {
  const team = m.innings[i].team;
  return {
    team,
    no: m.innings.slice(0, i + 1).filter((x) => x.team === team).length === 2 ? 2 : 1,
    runs: num(s.runs), wkts: num(s.wickets), balls: num(s.legal), overs: overs(s.overs),
    declared: !!s.declared, complete: !!s.complete,
    extras: { wd: num(s.extras.wd), nb: num(s.extras.nb), b: num(s.extras.b), lb: num(s.extras.lb), pen: num(s.extras.pen) },
    bat: s.batters.slice(0, LIVE_MAX.rows).map((b) => ({ ...batLine(b), status: ['out', 'retired'].includes(b.status) ? b.status : 'batting', how: clip(b.how, LIVE_MAX.how) })),
    dnb: s.didNotBat.slice(0, LIVE_MAX.rows).map((p) => name(p.name)),
    bowl: s.bowlers.slice(0, LIVE_MAX.rows).map(bowlLine),
    fow: s.fow.slice(-LIVE_MAX.rows).map((f) => ({ wkt: num(f.wkt), score: num(f.score), name: name(f.name), over: overs(f.over) })),
  };
}

// The middle of the page: who is batting and bowling right now, this over, the last 12 balls.
function nowOf(s) {
  if (!s.opened) return null;
  const at = (pid) => (pid === null ? null : s.batters.find((b) => b.pid === pid) || null);
  const striker = at(s.striker);
  const non = at(s.nonStriker);
  // between overs there is no bowler yet: the one who has just finished stays on the page
  const bowler = s.bowlers.find((b) => b.pid === (s.bowler ?? s.lastBowler)) || null;
  const all = s.completedOvers.flatMap((o) => o.chips).concat(s.currentChips);
  const last = s.fow[s.fow.length - 1];
  const out = last ? s.batters.find((b) => b.pid === last.pid) : null;
  return {
    target: numOrNull(s.target), need: numOrNull(s.need), balls_left: numOrNull(s.ballsLeft),
    striker: striker && !s.complete ? { ...batLine(striker), status: '', how: '' } : null,
    non_striker: non && !s.complete ? { ...batLine(non), status: '', how: '' } : null,
    bowler: bowler && !s.complete ? bowlLine(bowler) : null,
    over: s.complete ? [] : s.currentChips.slice(-LIVE_MAX.over).map(chip),
    recent: all.slice(-LIVE_MAX.recent).map(chip),
    last_wicket: last ? { name: name(last.name), runs: num(out?.runs), balls: num(out?.balls), how: clip(out?.how, LIVE_MAX.how), score: num(last.score), wkt: num(last.wkt), over: overs(last.over) } : null,
    partnership: s.partnership && !s.complete ? { runs: num(s.partnership.runs), balls: num(s.partnership.balls) } : null,
    free_hit: !!s.freeHit && !s.complete,
  };
}

// The result as data: who won, by how much. A result typed by hand travels as its note.
function resultOf(m, step, last) {
  if (step.kind !== 'done') return null;
  const r = step.result;
  const type = ['win', 'tie', 'draw', 'noresult'].includes(r.type) ? r.type : 'noresult';
  const winner = type === 'win' && (r.winner === 0 || r.winner === 1) ? r.winner : null;
  const out = { type: winner === null && type === 'win' ? 'noresult' : type, winner, by: '', n: 0, balls: 0, note: '' };
  if (m.resultOverride) { out.note = clip(m.resultOverride.text, LIVE_MAX.note); return out; }
  if (out.type !== 'win') return out;
  if (last.target !== null) {
    if (last.runs >= last.target) {
      out.by = 'wickets';
      out.n = num(last.wicketsMax - last.wickets); // every wicket counts when the last man stands
      out.balls = num(last.ballsLeft);
    } else {
      out.by = 'runs';
      out.n = num(last.target - 1 - last.runs);
    }
  } else {
    const r2 = teamRuns(m);
    out.by = 'innings';
    out.n = num(r2[winner] - r2[1 - winner]);
  }
  return out;
}

const bytes = (obj) => new TextEncoder().encode(JSON.stringify(obj)).length;

// A match with very many long names could pass the size the server takes: the cards are cut
// down (the score and the players at the crease always stay).
export function fitSnapshot(snap, max = LIVE_MAX.bytes) {
  if (bytes(snap) <= max) return snap;
  let out = { ...snap, innings: snap.innings.map((c) => ({ ...c, dnb: [], bat: c.bat.slice(0, 15), bowl: c.bowl.slice(0, 15), fow: c.fow.slice(-12) })) };
  if (bytes(out) <= max) return out;
  out = { ...out, innings: out.innings.map((c) => ({ ...c, bat: c.bat.map((b) => ({ ...b, how: '' })), fow: [] })) };
  if (bytes(out) <= max) return out;
  return { ...out, innings: out.innings.map((c) => ({ ...c, bat: [], bowl: [] })) };
}

export function liveSnapshot(match) {
  // dismissals ("c Asad b Hamid") in English cricket notation, whatever language the app is in
  return inEnglish(() => {
    const m = match;
    const lastIndex = m.innings.length - 1;
    const sums = m.innings.map((_, i) => summarize(m, i));
    const last = sums[lastIndex];
    const step = nextStep(m);
    const limit = oversLimit(m, lastIndex);
    const bpo = Math.max(1, Math.min(10, Math.trunc(m.config.ballsPerOver || 6)));
    const teams = [name(m.teams[0].name), name(m.teams[1].name)];
    const toss = m.toss && (m.toss.winner === 0 || m.toss.winner === 1) ? { winner: m.toss.winner, elected: m.toss.elected === 'bat' ? 'bat' : 'bowl' } : null;
    // local rules that are on, as short English names; the field is left out when there are none
    const rules = rulesEnglish(m.config).map((r) => clip(r, LIVE_MAX.rule)).filter(Boolean).slice(0, LIVE_MAX.rules);
    return fitSnapshot({
      v: LIVE_V,
      title: clip(matchTitle(m), LIVE_MAX.title),
      teams,
      format: clip(m.config.format, LIVE_MAX.format),
      overs: Number.isInteger(limit) && limit >= 1 && limit <= 1000 ? limit : null,
      bpo,
      status: step.kind === 'done' ? 'done' : step.kind === 'play' ? 'live' : 'break',
      toss,
      innings: sums.slice(0, 4).map((s, i) => inningsCard(m, i, s)),
      now: nowOf(last),
      result: resultOf(m, step, last),
      ...(rules.length ? { rules } : {}),
    });
  });
}

// "3.4" style overs from legal balls, for anyone reading a snapshot (the website does the same).
export const snapOvers = (balls, bpo = 6) => fmtOvers(balls, bpo);
