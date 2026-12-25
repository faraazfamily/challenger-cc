// Cricket scoring engine for Challengers Scorer.
//
// A match is plain JSON. Every innings keeps an ordered list of events and ALL numbers
// (score, overs, batters, bowlers, fall of wickets, result) are re-calculated from those
// events by summarize(). That makes Undo trivial (drop the last event) and the match can
// be saved on the phone and resumed at any time.

// ---------- words ----------
// Every sentence the engine makes (results, situation, dismissals). English here; the app swaps in
// its language with setSay(), and the PDF is always made in English (inEnglish) because the club
// website reads it in English.
import { cleanRules } from './localrules.js';

export const ENGINE_EN = {
  won_by: '{team} won by {margin}', wickets: '{n} wickets', wicket: '1 wicket', runs: '{n} runs', run: '1 run',
  balls: '{n} balls', ball: '1 ball', won_by_left: '{team} won by {margin} ({n} balls left)', won_by_left_1: '{team} won by {margin} (1 ball left)',
  innings_and: 'an innings and {margin}', drawn: 'Match drawn', tied: 'Match tied', no_result: 'No result', team_won: '{team} won',
  reached: '{team} have reached the target', need_from: '{team} need {runs} from {balls}', need: '{team} need {runs}',
  lead: '{team} lead by {runs}', trail: '{team} trail by {runs}', level: 'Scores are level', batting_first: '{team} batting first',
  toss_bat: '{team} won the toss and opted to Bat first.', toss_bowl: '{team} won the toss and opted to Bowl first.',
  inns_1: '{team} 1st inns', inns_2: '{team} 2nd inns', ov: '{overs} ov',
  how_b: 'b {b}', how_cb: 'c & b {b}', how_c: 'c {f} b {b}', how_lbw: 'lbw b {b}', how_st: 'st {f} b {b}', how_ro: 'run out ({f})',
  how_hw: 'hit wicket b {b}', how_obs: 'obstructing the field', how_hb: 'handled the ball', how_ht: 'hit the ball twice',
  how_rh: 'retired hurt', how_rout: 'retired out', how_rlim: 'retired (limit)', sub: 'sub', wk: 'wk',
};
const english = (k, v) => (ENGINE_EN[k] ?? k).replace(/\{(\w+)\}/g, (m, x) => (v && v[x] !== undefined ? v[x] : m));
let say = english;
export function setSay(fn) { say = fn || english; } // null: back to English
export function inEnglish(fn) {
  const before = say;
  say = english;
  try { return fn(); } finally { say = before; }
}
const count = (n, one, many) => say(n === 1 ? one : many, { n });

export function defaultConfig(format) {
  const base = { format, ballsPerOver: 6, wideRuns: 1, noBallRuns: 1, freeHit: true, followOnLead: 0, inningsPerSide: 1, playersPerSide: 11 };
  switch (format) {
    case 'T10': return { ...base, overs: 10, maxBowlerOvers: 2 };
    case 'T20': return { ...base, overs: 20, maxBowlerOvers: 4 };
    case 'ODI': return { ...base, overs: 50, maxBowlerOvers: 10 };
    case 'Test': return { ...base, overs: null, maxBowlerOvers: null, inningsPerSide: 2, followOnLead: 200 };
    default: return { ...base, overs: 5, maxBowlerOvers: 1 };
  }
}

export const WICKET_TYPES = [
  { key: 'bowled', label: 'Bowled' },
  { key: 'caught', label: 'Caught', fielder: true },
  { key: 'lbw', label: 'LBW' },
  { key: 'run out', label: 'Run out', fielder: true, either: true, runs: true },
  { key: 'stumped', label: 'Stumped', fielder: true },
  { key: 'hit wicket', label: 'Hit wicket' },
  { key: 'obstructing', label: 'Obstructing the field', either: true },
  { key: 'handled', label: 'Handled the ball' },
  { key: 'hit twice', label: 'Hit the ball twice' },
];
const BOWLER_WICKETS = new Set(['bowled', 'caught', 'lbw', 'stumped', 'hit wicket']);
const WIDE_WICKETS = new Set(['stumped', 'run out', 'hit wicket', 'obstructing']);
const NOBALL_WICKETS = new Set(['run out', 'handled', 'obstructing', 'hit twice']);

// Which dismissals are allowed on this delivery (wide / no-ball / free hit rules).
export function allowedWickets(extra, freeHit) {
  return WICKET_TYPES.filter((w) => {
    if (extra === 'wd') return WIDE_WICKETS.has(w.key);
    if (extra === 'nb' || freeHit) return NOBALL_WICKETS.has(w.key);
    return true;
  });
}

export const fmtOvers = (legal, bpo = 6) => `${Math.floor(legal / bpo)}.${legal % bpo}`;

let uid = 0;
export const newPid = (team) => `${team}-${Date.now().toString(36)}${(uid++).toString(36)}`;

// ---------- match creation / structure ----------

export function createMatch({ config, teams, toss, meta }) {
  const battingFirst = toss.elected === 'bat' ? toss.winner : 1 - toss.winner;
  return {
    v: 1,
    config,
    teams,
    toss,
    meta,
    battingFirst,
    followOn: false,
    resultOverride: null,
    innings: [{ team: battingFirst, events: [], revised: null }],
  };
}

export const totalInnings = (m) => (m.config.inningsPerSide || 1) * 2;

export function battingTeamOf(m, i, followOn = m.followOn) {
  const first = m.battingFirst;
  if ((m.config.inningsPerSide || 1) === 1) return i === 0 ? first : 1 - first;
  if (i === 0) return first;
  if (i === 1) return 1 - first;
  if (i === 2) return followOn ? 1 - first : first;
  return followOn ? first : 1 - first;
}

const teamName = (m, t) => m.teams[t].name;
const playerName = (m, t, pid) => m.teams[t].players.find((p) => p.pid === pid)?.name || '?';

export function targetFor(m, i) {
  if (i !== totalInnings(m) - 1 || m.innings.length - 1 < i) return null;
  const inn = m.innings[i];
  if (inn.revised?.target) return inn.revised.target;
  let own = 0;
  let opp = 0;
  for (let j = 0; j < i; j++) {
    const s = summarize(m, j);
    if (m.innings[j].team === inn.team) own += s.runs;
    else opp += s.runs;
  }
  return opp - own + 1;
}

// ---------- the replay ----------

// `trace` (optional, used by editball.js to fix an earlier ball): an array that gets one entry
// for every event the replay really used, in order: { at: its place in inn.events, t, ... }.
// An event that is missing from it was ignored. Nothing else changes when it is given.
export function summarize(m, i, trace) {
  const inn = m.innings[i];
  const cfg = m.config;
  const bpo = cfg.ballsPerOver || 6;
  const bt = m.teams[inn.team];
  const fl = m.teams[1 - inn.team];
  const nameBat = (pid) => bt.players.find((p) => p.pid === pid)?.name || '?';
  const nameBowl = (pid) => fl.players.find((p) => p.pid === pid)?.name || '?';
  const limit = oversLimit(m, i);
  const maxBalls = limit ? limit * bpo : Infinity;
  const target = targetFor(m, i);
  // Local rules (localrules.js). All off for a match without them: every branch below that
  // reads R then does exactly what it did before the rules existed.
  const R = cleanRules(cfg.rules, bpo);

  let S = null;
  let N = null;
  let bowler = null;
  let lastBowler = null;
  let runs = 0;
  let wk = 0;
  let legal = 0;
  let inOver = 0;
  let inOverAll = 0; // every delivery of this over, wides and no-balls too (rule: most balls in an over)
  const limitQueue = []; // batters retired at the run limit, in the order they went off
  let overRuns = 0;
  let opened = false;
  let complete = false;
  let reason = null;
  let freeHit = false;
  let chips = [];
  let part = null;
  const extras = { wd: 0, nb: 0, b: 0, lb: 0, pen: 0 };
  const batters = Object.create(null); // no prototype: a pid from a file is only ever a key
  const order = [];
  const bowlers = Object.create(null);
  const bOrder = [];
  const fow = [];
  const overs = [];
  const partnerships = [];
  const fielding = Object.create(null);

  const ensureBatter = (pid) => {
    if (!batters[pid]) {
      batters[pid] = { pid, name: nameBat(pid), runs: 0, balls: 0, fours: 0, sixes: 0, status: 'batting', how: '' };
      order.push(pid);
    } else if (batters[pid].status === 'retired') {
      const b = batters[pid];
      // back from the run limit: he bats on with no limit this time
      if (b.limit) { b.limit = false; b.back = true; limitQueue.splice(limitQueue.indexOf(pid), 1); }
      b.status = 'batting';
      b.how = '';
    }
    return batters[pid];
  };
  const ensureBowler = (pid) => {
    if (!bowlers[pid]) {
      // streak: wickets on this bowler's last legal balls in a row (run-outs are not his); three make a hat-trick
      bowlers[pid] = { pid, name: nameBowl(pid), legal: 0, runs: 0, wk: 0, maidens: 0, wd: 0, nb: 0, dots: 0, overRuns: 0, overBalls: 0, streak: 0, hatTricks: 0 };
      bOrder.push(pid);
    }
    return bowlers[pid];
  };
  // Players can be added while scoring, so with playersPerSide set the innings ends on
  // wickets (10 for 11-a-side), not when the typed-in list runs out. Older matches had a
  // fixed lineup and no playersPerSide.
  const pps = cfg.playersPerSide || 0;
  // Is there a batter who has not been in yet?
  const fresh = () => (pps ? order.length < pps : bt.players.some((p) => !batters[p.pid]));
  // A retired batter may come back: always when hurt; from the run limit only when the rule
  // says so, nobody new is left, and it is his turn (first off, first back).
  const canReturn = (b) => b.status === 'retired' && (!b.limit || (R.retireBack && !fresh() && limitQueue[0] === b.pid));
  const canCome = () => fresh() || order.some((pid) => canReturn(batters[pid]));
  // Last man stands: one batter at the crease and nobody who could join him.
  const alone = () => R.lastMan && (S === null) !== (N === null) && !canCome();
  const swap = () => { if (!alone()) [S, N] = [N, S]; }; // a lone batter keeps the strike
  const settle = () => { if (S === null && N !== null && alone()) { S = N; N = null; } };
  const available = () => bt.players.filter((p) => !batters[p.pid] || canReturn(batters[p.pid]));
  const startPart = () => { if (S && N) part = { a: S, b: N, runs: 0, balls: 0, startScore: runs }; };
  const closePart = () => { if (part) { partnerships.push({ ...part, aName: nameBat(part.a), bName: nameBat(part.b) }); part = null; } };
  // Wickets the side can lose: one fewer than its players, all of them when the last man stands.
  const wicketsMax = (pps || bt.players.length) - (R.lastMan ? 0 : 1);
  const checkAllOut = () => {
    if (complete || (S !== null && N !== null)) return;
    const nobody = S === null && N === null;
    if (pps ? wk >= wicketsMax : available().length === 0 && (!R.lastMan || nobody)) { complete = true; reason = 'allout'; return; }
    // Retire-at-limit can leave nobody to come in while wickets still stand: the innings is over.
    if (R.retireAt && !canCome() && (!R.lastMan || nobody)) { complete = true; reason = 'allout'; }
  };
  // Rule "retire at N runs": the striker of this ball goes off not out once he has N, when a
  // partner is at the other end and somebody can take his place. (The ball that ends the
  // innings retires nobody; a batter who came back from the limit bats on.)
  const limitRetire = (b) => {
    if (!R.retireAt || b.status !== 'batting' || b.back || b.runs < R.retireAt) return;
    if (S === null || N === null || (S !== b.pid && N !== b.pid) || !canCome()) return;
    b.status = 'retired'; b.limit = true; b.how = say('how_rlim');
    limitQueue.push(b.pid);
    closePart();
    if (S === b.pid) S = null; else N = null;
  };
  const chip = (ev) => {
    if (ev.wicket) return { t: 'w', label: ev.runs ? `W+${ev.runs}` : 'W' };
    if (ev.extra === 'wd') return { t: 'x', label: ev.runs ? `Wd+${ev.runs}` : 'Wd' };
    if (ev.extra === 'nb') {
      const off = ev.nbOff && ev.nbOff !== 'bat' ? ev.nbOff : '';
      return { t: 'x', label: ev.runs ? `Nb+${ev.runs}${off}` : 'Nb' };
    }
    if (ev.extra === 'b') return { t: 'x', label: `${ev.runs}b` };
    if (ev.extra === 'lb') return { t: 'x', label: `${ev.runs}lb` };
    if (ev.boundary === 4) return { t: 'four', label: '4' };
    if (ev.boundary === 6) return { t: 'six', label: '6' };
    return { t: ev.runs ? 'run' : 'dot', label: ev.runs ? String(ev.runs) : '•' };
  };

  let at = -1; // the place of the event in inn.events
  let bowlerAt = -1; // the event that named the bowler now bowling
  const note = (ev, more) => { if (trace) trace.push({ at, t: ev.t, ...more }); };
  const traceQuota = trace ? (bowlerQuota(m, i) || Infinity) * bpo : Infinity;
  for (let ev of inn.events) {
    at += 1;
    if (complete) break;
    switch (ev.t) {
      case 'open':
        S = ev.striker; N = ev.nonStriker; bowler = ev.bowler;
        ensureBatter(S); ensureBatter(N); ensureBowler(bowler);
        opened = true; startPart(); bowlerAt = at; note(ev);
        break;
      case 'bat':
        // a batter who is out, or already at the crease, cannot come in (again)
        if (ev.pid === S || ev.pid === N || batters[ev.pid]?.status === 'out') break;
        // retired at the run limit and not (yet) allowed back
        if (batters[ev.pid]?.status === 'retired' && !canReturn(batters[ev.pid])) break;
        note(ev, { vacancy: S === null || N === null });
        if (S === null) S = ev.pid; else N = ev.pid;
        ensureBatter(ev.pid); startPart();
        { const other = batters[S === ev.pid ? N : S]; if (other) limitRetire(other); } // he passed the limit while the other end was empty
        break;
      case 'bowler': {
        // fresh: he starts an over; blocked: he bowled the over before, or has no overs left
        if (trace) note(ev, { fresh: bowler === null, blocked: bowler !== null ? '' : ev.pid === lastBowler ? 'last' : (bowlers[ev.pid]?.legal || 0) >= traceQuota ? 'quota' : '' });
        bowler = ev.pid; bowlerAt = at;
        const b = ensureBowler(ev.pid);
        if (inOver === 0) { b.overRuns = 0; b.overBalls = 0; }
        break;
      }
      case 'swap': swap(); note(ev); break;
      case 'pen':
        extras.pen += ev.runs; runs += ev.runs; note(ev);
        break;
      case 'retire': {
        const b = batters[ev.pid];
        if (!b) break;
        note(ev, { role: S === ev.pid ? 'S' : N === ev.pid ? 'N' : 'X' });
        if (ev.hurt) { b.status = 'retired'; b.how = say('how_rh'); } else { b.status = 'out'; b.how = say('how_rout'); wk += 1; fow.push({ wkt: wk, score: runs, pid: ev.pid, name: b.name, over: fmtOvers(legal, bpo) }); }
        closePart();
        if (S === ev.pid) S = null; else if (N === ev.pid) N = null;
        checkAllOut();
        break;
      }
      case 'declare': complete = true; reason = 'declared'; note(ev); break;
      case 'end': complete = true; reason = 'end'; note(ev); break;
      case 'ball': {
        settle();
        if (!opened || S === null || (N === null && !alone()) || bowler === null) break;
        const wide = ev.extra === 'wd';
        const nb = ev.extra === 'nb';
        const nbOff = ev.nbOff || 'bat';
        const striker = batters[S];
        const bw = bowlers[bowler];
        const legalBall = !wide && !nb;
        const wasFree = freeHit;
        // for the trace: the ball as it was bowled (who faced, who bowled, where in the over)
        const tr = trace ? { S, N, bowler, bowlerAt, over: overs.length, k: inOver + 1, n: inOverAll + 1, free: freeHit, role: !ev.wicket ? '' : (ev.wicket.out || S) === S ? 'S' : ev.wicket.out === N ? 'N' : 'X' } : null;
        // Rule: a wide / no-ball is not bowled again, so it uses up a ball of the over (the runs
        // are still given). Never in the last over of the innings.
        const lastOver = maxBalls !== Infinity && legal >= maxBalls - bpo;
        const counts = legalBall || (!lastOver && (wide ? R.wideCounts : R.nbCounts));
        // Rule: not out on the first ball faced. The ball counts, with no run and no wicket.
        const safe = R.firstBallSafe && !!ev.wicket && (ev.wicket.out || S) === S && striker.balls === 0;
        if (safe) ev = { ...ev, runs: 0, boundary: undefined, wicket: undefined, extra: ev.extra === 'b' || ev.extra === 'lb' ? undefined : ev.extra };
        let total = 0;
        let bat = 0;
        let charged = 0;
        if (wide) { total = cfg.wideRuns + ev.runs; charged = total; extras.wd += total; bw.wd += 1; }
        else if (nb) {
          total = cfg.noBallRuns + ev.runs; extras.nb += cfg.noBallRuns; bw.nb += 1;
          if (nbOff === 'bat') { bat = ev.runs; charged = total; }
          else { extras[nbOff] += ev.runs; charged = cfg.noBallRuns; }
        } else if (ev.extra === 'b' || ev.extra === 'lb') { total = ev.runs; extras[ev.extra] += ev.runs; }
        else { total = ev.runs; bat = ev.runs; charged = ev.runs; }

        runs += total; bw.runs += charged; bw.overRuns += charged; overRuns += total;
        if (!wide) striker.balls += 1;
        striker.runs += bat;
        if (bat && ev.boundary === 4) striker.fours += 1;
        if (bat && ev.boundary === 6) striker.sixes += 1;
        // a dot for the bowler: nothing charged to him (byes and leg byes count as dots)
        if (counts) { legal += 1; inOver += 1; bw.legal += 1; bw.overBalls += 1; }
        if (legalBall && charged === 0) bw.dots += 1;
        inOverAll += 1;
        if (part) { part.runs += total; if (legalBall) part.balls += 1; }

        const ran = ev.boundary ? 0 : ev.runs;
        if (ran % 2 === 1) swap();

        if (ev.wicket) {
          const w = ev.wicket;
          const outPid = w.out || S;
          if (w.crossed) swap();
          const ob = batters[outPid];
          if (ob) {
            ob.status = 'out';
            const f = w.fielder ? nameBowl(w.fielder) : '';
            const bn = bw.name;
            if (w.type === 'bowled') ob.how = say('how_b', { b: bn });
            else if (w.type === 'caught') ob.how = w.fielder === bowler ? say('how_cb', { b: bn }) : say('how_c', { f: f || say('sub'), b: bn });
            else if (w.type === 'lbw') ob.how = say('how_lbw', { b: bn });
            else if (w.type === 'stumped') ob.how = say('how_st', { f: f || say('wk'), b: bn });
            else if (w.type === 'run out') ob.how = say('how_ro', { f: f || say('sub') });
            else if (w.type === 'hit wicket') ob.how = say('how_hw', { b: bn });
            else if (w.type === 'obstructing') ob.how = say('how_obs');
            else if (w.type === 'handled') ob.how = say('how_hb');
            else ob.how = say('how_ht');
            ob.type = w.type;
          }
          wk += 1;
          if (BOWLER_WICKETS.has(w.type)) bw.wk += 1;
          if (legalBall && BOWLER_WICKETS.has(w.type)) { bw.streak += 1; if (bw.streak === 3) bw.hatTricks += 1; }
          else if (legalBall) bw.streak = 0;
          const field = { caught: 'catches', stumped: 'stumpings', 'run out': 'runOuts' }[w.type];
          if (field && w.fielder) {
            const fd = fielding[w.fielder] || (fielding[w.fielder] = { pid: w.fielder, catches: 0, stumpings: 0, runOuts: 0 });
            fd[field] += 1;
          }
          fow.push({ wkt: wk, score: runs, pid: outPid, name: nameBat(outPid), over: fmtOvers(legal, bpo) });
          closePart();
          if (S === outPid) S = null; else if (N === outPid) N = null;
        } else if (legalBall) bw.streak = 0;
        chips.push(chip(ev));
        if (tr) note(ev, { ...tr, chip: chips[chips.length - 1], safe });
        freeHit = !!cfg.freeHit && (nb || (wasFree && wide));

        // Rule: at most N deliveries in an over. An over cut short is still one whole over: the
        // balls not bowled are counted, so overs stay "3.0" and the innings keeps its length.
        const capped = R.maxOverBalls > 0 && inOverAll >= R.maxOverBalls;
        if ((counts && inOver === bpo) || capped) {
          const short = bpo - inOver;
          if (short > 0) { legal += short; bw.legal += short; bw.overBalls += short; }
          swap();
          if (bw.overBalls === bpo && bw.overRuns === 0) bw.maidens += 1;
          bw.overRuns = 0; bw.overBalls = 0;
          overs.push({ no: overs.length + 1, bowler: bw.name, chips, runs: overRuns });
          chips = []; overRuns = 0; inOver = 0; inOverAll = 0; lastBowler = bowler; bowler = null;
        }
        if (target !== null && runs >= target) { complete = true; reason = 'target'; }
        else {
          const oversUp = legal >= maxBalls;
          if (!oversUp) limitRetire(striker);
          checkAllOut();
          if (!complete && oversUp) { complete = true; reason = 'overs'; }
        }
        break;
      }
      default: break;
    }
    settle();
  }

  let needs = null;
  if (!opened) needs = 'open';
  else if (!complete) needs = (S === null || N === null) && !alone() ? 'batter' : bowler === null ? 'bowler' : null;

  const ballsLeft = limit ? Math.max(0, maxBalls - legal) : null;
  const crr = legal ? (runs * bpo) / legal : 0;
  const need = target !== null ? Math.max(0, target - runs) : null;
  const rrr = need !== null && ballsLeft ? (need * bpo) / ballsLeft : null;
  const batList = order.map((pid) => {
    const b = batters[pid];
    return { ...b, sr: b.balls ? (b.runs / b.balls) * 100 : 0 };
  });
  const bowlList = bOrder.map((pid) => {
    const b = bowlers[pid];
    return { ...b, overs: fmtOvers(b.legal, bpo), econ: b.legal ? (b.runs * bpo) / b.legal : 0 };
  });
  const quota = bowlerQuota(m, i);
  const maxB = quota ? quota * bpo : Infinity;
  const bowlerOptions = fl.players.map((p) => {
    const b = bowlers[p.pid];
    let blocked = '';
    if (p.pid === lastBowler) blocked = 'bowled the last over';
    else if (b && b.legal >= maxB) blocked = 'quota finished';
    return { ...p, overs: b ? fmtOvers(b.legal, bpo) : '0.0', runs: b?.runs || 0, wk: b?.wk || 0, blocked };
  });

  return {
    i, team: inn.team, teamName: bt.name, runs, wickets: wk, legal, overs: fmtOvers(legal, bpo),
    extras, extrasTotal: extras.wd + extras.nb + extras.b + extras.lb + extras.pen,
    batters: batList, bowlers: bowlList, fow, completedOvers: overs, currentChips: chips,
    partnership: part, partnerships, fielding: Object.values(fielding), striker: S, nonStriker: N, bowler, lastBowler,
    opened, complete, reason, needs, freeHit, target, need, ballsLeft, crr, rrr, limit, bowlerQuota: quota,
    available: available(), didNotBat: bt.players.filter((p) => !batters[p.pid]),
    bowlerOptions, battingPlayers: bt.players, fieldingPlayers: fl.players,
    declared: reason === 'declared',
    wicketsMax, alone: !complete && alone(), // wickets the side can lose; the last man is batting alone
  };
}

// ---------- editing helpers (all return a NEW match) ----------

const withLast = (m, fn) => ({ ...m, innings: m.innings.map((inn, k) => (k === m.innings.length - 1 ? fn(inn) : inn)) });

export const addEvent = (m, ev) => withLast(m, (inn) => ({ ...inn, events: [...inn.events, ev] }));

export function undo(m) {
  const last = m.innings[m.innings.length - 1];
  if (last.events.length === 0) {
    if (m.innings.length === 1) return m;
    const next = { ...m, innings: m.innings.slice(0, -1) };
    if (m.innings.length === 3) next.followOn = false;
    return next;
  }
  const ev = [...last.events];
  while (ev.length) {
    const e = ev.pop();
    if (e.t !== 'bat' && e.t !== 'bowler') break;
  }
  return withLast(m, (inn) => ({ ...inn, events: ev }));
}

export function startNext(m, followOn = false) {
  const i = m.innings.length;
  const fo = i === 2 ? followOn : m.followOn;
  const next = { ...m, followOn: fo };
  // Rain in the first innings of a one-innings match: the chase gets the same reduced overs.
  const cut = i === 1 && (m.config.inningsPerSide || 1) === 1 ? m.innings[0].revised : null;
  const revised = cut?.overs ? { target: null, overs: cut.overs, ...('maxBowlerOvers' in cut ? { maxBowlerOvers: cut.maxBowlerOvers } : {}) } : null;
  next.innings = [...m.innings, { team: battingTeamOf(next, i, fo), events: [], revised }];
  return next;
}

// ---------- rain: fewer overs ----------
// The cut lives on the innings (inn.revised), never in config, so a match saved before this
// existed replays exactly as it did: no `revised` means the overs and bowler limit from setup.

// Overs this innings may last (null: no limit).
export const oversLimit = (m, i) => (m.innings[i]?.revised?.overs ?? m.config.overs) || null;

// Most overs one bowler may bowl in this innings (null: no limit).
export function bowlerQuota(m, i) {
  const r = m.innings[i]?.revised;
  return (r && 'maxBowlerOvers' in r ? r.maxBowlerOvers : m.config.maxBowlerOvers) || null;
}

// The bowler limit after a cut. Setup gives one fifth of the overs, rounded up; a limit typed by
// hand shrinks in the same proportion. No limit stays no limit, and a cut never raises it.
export function scaledBowlerOvers(config, overs) {
  const max = config.maxBowlerOvers;
  const full = config.overs;
  if (!max || !full || !overs) return max || null;
  if (overs >= full) return max;
  const cut = max === Math.ceil(full / 5) ? Math.ceil(overs / 5) : Math.ceil((max * overs) / full);
  return Math.max(1, Math.min(max, cut));
}

// Whole overs only, never more than the match started with, never fewer than already bowled.
// Returns the number, or null when it cannot be used.
export function usableOvers(m, overs) {
  const o = Number(overs);
  const last = m.innings.length - 1;
  if (!m.config.overs || !Number.isInteger(o) || o < 1 || o > m.config.overs) return null;
  const bpo = m.config.ballsPerOver || 6;
  // counted against the innings as it stands now, with no limit of its own in the way
  const free = { ...m, innings: m.innings.map((inn, k) => (k === last ? { ...inn, revised: inn.revised ? { ...inn.revised, overs: null } : null } : inn)) };
  const legal = summarize(free, last).legal;
  if (legal > o * bpo) return null;
  // with "not bowled again except in the last over" a cut can change how a ball already bowled counts: not allowed
  const cut = { ...m, innings: m.innings.map((inn, k) => (k === last ? { ...inn, revised: { ...(inn.revised || { target: null }), overs: o } } : inn)) };
  return summarize(cut, last).legal !== legal ? null : o;
}

// "Rain: reduce overs" in the FIRST innings of a one-innings match. The chase gets the same
// overs (startNext). Asking for the full overs again takes the cut away. Unusable: same match back.
export function reduceOvers(m, overs) {
  if ((m.config.inningsPerSide || 1) !== 1 || m.innings.length !== 1) return m;
  const o = usableOvers(m, overs);
  if (!o) return m;
  if (o === m.config.overs) return withLast(m, (inn) => ({ ...inn, revised: null }));
  return withLast(m, (inn) => ({ ...inn, revised: { target: null, overs: o, maxBowlerOvers: scaledBowlerOvers(m.config, o) } }));
}

// The overs the first innings counts for in a run-rate target: what it was allotted (all out early
// still used them), or what it really got when it was stopped by hand (rain, time).
export function firstInningsOvers(m) {
  const s = summarize(m, 0);
  return s.reason === 'end' && s.legal > 0 ? fmtOvers(s.legal, m.config.ballsPerOver || 6) : oversLimit(m, 0);
}

// A target for a shortened chase by plain run rate: one more than the first innings' runs scaled
// to the new overs (37 in 4 overs is 18.5 in 2, so 19 wins), and never more than the full target.
// NOT Duckworth-Lewis; the scorer may type any other.
export function suggestTarget(m, overs) {
  const o = Number(overs);
  if ((m.config.inningsPerSide || 1) !== 1 || m.innings.length < 2 || !(o > 0)) return null;
  const bpo = m.config.ballsPerOver || 6;
  const first = summarize(m, 0);
  const balls = first.reason === 'end' && first.legal > 0 ? first.legal : (oversLimit(m, 0) || 0) * bpo;
  if (!balls) return null;
  return Math.min(Math.floor((first.runs * o * bpo) / balls), first.runs) + 1;
}

// The chase: a new target and / or fewer overs. The bowler limit shrinks with the overs.
export const reviseTarget = (m, target, overs) =>
  withLast(m, (inn) => {
    const was = (inn.revised?.overs ?? m.config.overs) || null;
    const o = Number(overs) || was; // box left empty: the overs stay as they are
    const revised = { target: Number(target) || null, overs: o };
    if (inn.revised && 'maxBowlerOvers' in inn.revised) revised.maxBowlerOvers = inn.revised.maxBowlerOvers;
    if (o && o !== was) revised.maxBowlerOvers = scaledBowlerOvers(m.config, o);
    return { ...inn, revised };
  });

// Change a player's display name while scoring (tap the name).
export const renamePlayer = (m, team, pid, name) => {
  const clean = String(name || '').trim();
  if (!clean) return m;
  return { ...m, teams: m.teams.map((t, k) => (k !== team ? t : { ...t, players: t.players.map((p) => (p.pid === pid ? { ...p, name: clean } : p)) })) };
};

// Players are created "on the go": a pick is either an existing pid or just a typed name.
// Returns the match with that player in the team plus their pid.
export function withPlayer(m, team, pick) {
  if (pick.pid) return { m, pid: pick.pid };
  const players = m.teams[team].players;
  const name = String(pick.name || '').trim();
  const found = pick.playerId
    ? players.find((p) => p.playerId === pick.playerId)
    : players.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (found) return { m, pid: found.pid };
  const p = { pid: newPid(pick.playerId ? 'p' : 'g'), playerId: pick.playerId || null, name };
  return { m: { ...m, teams: m.teams.map((t, k) => (k !== team ? t : { ...t, players: [...t.players, p] })) }, pid: p.pid };
}

export const setOverride = (m, resultOverride) => ({ ...m, resultOverride });

// ---------- totals, lead, results ----------

export function teamRuns(m) {
  const r = [0, 0];
  m.innings.forEach((inn, i) => { r[inn.team] += summarize(m, i).runs; });
  return r;
}

const winText = (m, w, margin) => say('won_by', { team: teamName(m, w), margin });

// A result chosen by hand (rain, abandoned...): its note if one was typed, else the usual words.
function overrideText(m, o) {
  if (o.text) return o.text;
  if (o.type === 'win') return say('team_won', { team: teamName(m, o.winner) });
  return say({ draw: 'drawn', tie: 'tied' }[o.type] || 'no_result');
}

export function matchResult(m) {
  if (m.resultOverride) return { done: true, ...m.resultOverride, text: overrideText(m, m.resultOverride) };
  const per = m.config.inningsPerSide || 1;
  const sums = m.innings.map((_, i) => summarize(m, i));

  const chaseResult = (k) => {
    const s = sums[k];
    const chaser = m.innings[k].team;
    const defender = 1 - chaser;
    const tgt = s.target;
    const left = s.wicketsMax - s.wickets;
    if (s.runs >= tgt) {
      return { done: true, type: 'win', winner: chaser, text: s.ballsLeft ? say(s.ballsLeft === 1 ? 'won_by_left_1' : 'won_by_left', { team: teamName(m, chaser), margin: count(left, 'wicket', 'wickets'), n: s.ballsLeft }) : winText(m, chaser, count(left, 'wicket', 'wickets')) };
    }
    if (s.reason === 'end' && per === 2) return { done: true, type: 'draw', winner: null, text: say('drawn') };
    // a limited-overs chase stopped early (rain / bad light) without a revised target: no result
    if (s.reason === 'end') return { done: true, type: 'noresult', winner: null, text: say('no_result') };
    if (s.runs === tgt - 1) return { done: true, type: 'tie', winner: null, text: say('tied') };
    const margin = tgt - 1 - s.runs;
    return { done: true, type: 'win', winner: defender, text: winText(m, defender, count(margin, 'run', 'runs')) };
  };

  if (per === 1) {
    if (m.innings.length === 2 && sums[1].complete) return chaseResult(1);
    return { done: false };
  }
  if (m.innings.length >= 3 && sums[2].complete) {
    const t = m.innings[2].team;
    const o = 1 - t;
    let tAgg = 0;
    let oRuns = 0;
    for (let k = 0; k <= 2; k++) { if (m.innings[k].team === t) tAgg += sums[k].runs; else oRuns += sums[k].runs; }
    if (tAgg < oRuns) {
      const margin = oRuns - tAgg;
      return { done: true, type: 'win', winner: o, text: winText(m, o, say('innings_and', { margin: count(margin, 'run', 'runs') })) };
    }
  }
  if (m.innings.length === 4 && sums[3].complete) return chaseResult(3);
  return { done: false };
}

// What should the scorer do next?
export function nextStep(m) {
  if (m.resultOverride) return { kind: 'done', result: matchResult(m) };
  const last = m.innings.length - 1;
  const s = summarize(m, last);
  if (!s.complete) return { kind: 'play' };
  const res = matchResult(m);
  if (res.done) return { kind: 'done', result: res };
  if (m.innings.length >= totalInnings(m)) return { kind: 'done', result: { done: true, type: 'draw', winner: null, text: say('drawn') } };
  if ((m.config.inningsPerSide || 1) === 2 && last === 1) {
    const r = teamRuns(m);
    const lead = r[m.battingFirst] - r[1 - m.battingFirst];
    if (m.config.followOnLead > 0 && lead >= m.config.followOnLead) return { kind: 'followon', lead };
  }
  return { kind: 'next', index: last + 1 };
}

// One-line situation shown under the score.
export function situation(m) {
  const i = m.innings.length - 1;
  const s = summarize(m, i);
  const tn = (t) => teamName(m, t);
  if (s.target !== null) {
    if (s.need === 0) return say('reached', { team: s.teamName });
    const runs = count(s.need, 'run', 'runs');
    if (s.ballsLeft === null) return say('need', { team: s.teamName, runs });
    return say('need_from', { team: s.teamName, runs, balls: count(s.ballsLeft, 'ball', 'balls') });
  }
  if ((m.config.inningsPerSide || 1) === 2 && i >= 1) {
    const r = teamRuns(m);
    const diff = r[s.team] - r[1 - s.team];
    if (diff > 0) return say('lead', { team: tn(s.team), runs: count(diff, 'run', 'runs') });
    if (diff < 0) return say('trail', { team: tn(s.team), runs: count(-diff, 'run', 'runs') });
    return say('level');
  }
  return i === 0 ? say('batting_first', { team: s.teamName }) : '';
}

// ---------- strings ----------

export function scoreString(m, team) {
  const parts = [];
  let lastOvers = '';
  m.innings.forEach((inn, i) => {
    if (inn.team !== team) return;
    const s = summarize(m, i);
    parts.push(`${s.runs}/${s.wickets}${s.declared ? 'd' : ''}`);
    lastOvers = s.overs;
  });
  if (!parts.length) return '';
  return (m.config.inningsPerSide || 1) === 1 ? `${parts[0]} (${lastOvers})` : parts.join(' & ');
}

export const matchTitle = (m) => `${m.teams[0].name} v/s ${m.teams[1].name}`;

export const tossText = (m) => say(m.toss.elected === 'bat' ? 'toss_bat' : 'toss_bowl', { team: teamName(m, m.toss.winner) });

export function inningsLabel(m, i) {
  const team = m.innings[i].team;
  let nth = 0;
  for (let k = 0; k <= i; k++) if (m.innings[k].team === team) nth += 1;
  const two = (m.config.inningsPerSide || 1) === 2;
  return two ? say(nth === 1 ? 'inns_1' : 'inns_2', { team: teamName(m, team) }) : teamName(m, team);
}

// Score after every over of an innings, for the worm / run-rate / manhattan charts.
// points: [{ x: overs as a number (3.5 overs = 3.833), runs }]; wickets: same shape.
export function progression(m, i) {
  const s = summarize(m, i);
  const bpo = m.config.ballsPerOver || 6;
  const points = [{ x: 0, runs: 0 }];
  let tot = 0;
  s.completedOvers.forEach((o, k) => { tot += o.runs; points.push({ x: k + 1, runs: tot }); });
  if (s.legal > s.completedOvers.length * bpo) points.push({ x: s.legal / bpo, runs: s.runs });
  const toX = (over) => { const [o, b] = String(over).split('.').map(Number); return o + (b || 0) / bpo; };
  const wickets = s.fow.map((f) => ({ x: toX(f.over), runs: f.score }));
  return { s, points, wickets, perOver: s.completedOvers.map((o) => o.runs) };
}

// Plain-text scorecard for the Share button.
export function shareText(m) {
  const lines = [matchTitle(m), tossText(m), ''];
  m.innings.forEach((_, i) => {
    const s = summarize(m, i);
    lines.push(`${inningsLabel(m, i)}: ${s.runs}/${s.wickets}${s.declared ? 'd' : ''} (${say('ov', { overs: s.overs })})`);
    s.batters.filter((b) => b.balls || b.runs).sort((a, b) => b.runs - a.runs).slice(0, 3)
      .forEach((b) => lines.push(`  ${b.name} ${b.runs}${b.status === 'out' ? '' : '*'} (${b.balls})`));
    s.bowlers.filter((b) => b.wk).sort((a, b) => b.wk - a.wk || a.runs - b.runs).slice(0, 2)
      .forEach((b) => lines.push(`  ${b.name} ${b.wk}/${b.runs} (${b.overs})`));
  });
  const res = matchResult(m);
  if (res.done) lines.push('', res.text);
  return lines.join('\n');
}
export const playerLabel = playerName;
