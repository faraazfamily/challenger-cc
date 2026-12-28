// The tables the AI helper may use: this match, and the career numbers of the matches on this
// phone. Plain data from the engine and stats.js. Tested in test/aiboard.test.js.
import { summarize, nextStep, scoreString, inEnglish } from './engine.js';
import { liveSnapshot } from './livesnap.js';
import { chaseInputs, winSplit } from './winprob.js';
import { inningsChart } from './charts.js';
import { playerStats, teamRecords } from './stats.js';

const MAX_ROWS = 200;
const one = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const table = (columns, rows) => ({ columns: columns.split(' '), rows: rows.slice(0, MAX_ROWS) });

export function matchTables(match) {
  const bat = [];
  const bowl = [];
  const overs = [];
  const pairs = [];
  match.innings.forEach((inn, i) => {
    const s = summarize(match, i);
    if (!s.opened) return;
    const d = inningsChart(match, i);
    const side = match.teams[inn.team].name;
    const other = match.teams[1 - inn.team].name;
    const bpo = match.config.ballsPerOver || 6;
    const label = d.nth > 1 ? `${side} ${d.nth}` : side; // names the innings in charts
    s.batters.forEach((b) => bat.push([label, side, b.name, b.runs, b.balls, b.fours, b.sixes, b.balls ? one((b.runs * 100) / b.balls) : null, b.status === 'out' ? b.how || 'out' : 'not out']));
    s.bowlers.forEach((b) => bowl.push([label, other, b.name, b.overs, b.maidens, b.runs, b.wk, b.legal ? one((b.runs * bpo) / b.legal) : null, b.wd, b.nb]));
    d.overs.forEach((o) => overs.push([label, o.no, o.runs, o.wickets, o.total, one(o.rate), o.bowler]));
    d.partnerships.forEach((p) => pairs.push([label, p.wkt, `${p.a} & ${p.b}`, p.runs, p.balls]));
  });
  return {
    batting: table('innings team player runs balls fours sixes strike_rate how_out', bat),
    bowling: table('innings team player overs maidens runs wickets economy wides no_balls', bowl),
    overs: table('innings over runs wickets total run_rate bowler', overs),
    partnerships: table('innings wicket pair runs balls', pairs),
  };
}

export function careerTables(rows) {
  const players = playerStats(rows)
    .sort((a, b) => b.bat.runs + b.bowl.wk * 20 - (a.bat.runs + a.bowl.wk * 20))
    .map((p) => [p.name, p.team, p.matches, p.bat.runs, p.bat.hs || 0, one(p.bat.avg), p.bat.balls ? one(p.bat.sr) : null, p.bat.fours, p.bat.sixes, p.bowl.wk, p.bowl.balls ? one(p.bowl.econ) : null, p.field.catches]);
  const teams = teamRecords(rows).map((r) => [r.name, r.m, r.w, r.l, r.t, one(r.pct)]);
  const matches = inEnglish(() => rows.slice(0, 60).map(({ state: m }) => {
    const step = nextStep(m);
    return [m.meta?.date || '', m.teams[0].name, scoreString(m, 0) || '', m.teams[1].name, scoreString(m, 1) || '', step.kind === 'done' ? step.result?.text || '' : 'in progress'];
  }));
  return {
    players: table('player team matches runs highest average strike_rate fours sixes wickets economy catches', players),
    teams: table('team matches won lost tied win_percent', teams),
    matches: table('date team1 score1 team2 score2 result', matches),
  };
}

// The state of the match, for reports, estimates and advice.
export function matchInfo(match) {
  const snap = liveSnapshot(match);
  const chase = chaseInputs(match, summarize);
  const split = chase && !chase.over ? winSplit(chase) : null;
  const nth = [0, 0];
  const innings = snap.innings.flatMap((n, i) => {
    nth[n.team] += 1;
    if (!summarize(match, i).opened) return [];
    const team = match.teams[n.team].name;
    return [{ label: nth[n.team] > 1 ? `${team} ${nth[n.team]}` : team, team: n.team, runs: n.runs, wkts: n.wkts, overs: n.overs, balls: n.balls }];
  });
  const r = snap.result;
  return {
    teams: match.teams.map((tm) => tm.name), date: match.meta?.date || '', venue: match.meta?.venue || '', overs: snap.overs, bpo: snap.bpo,
    toss: snap.toss && { winner: snap.toss.winner, bat: snap.toss.elected === 'bat' }, innings,
    need: r ? null : snap.now?.need ?? null, balls_left: r ? null : snap.now?.balls_left ?? null,
    result: r && { type: r.type, winner: r.winner, by: r.by, n: r.n, note: r.note },
    win: split && { chasing: split.chasing, defending: split.defending },
  };
}

// Empty tables are left out: a chart needs something in it.
export const filled = (tables) => Object.fromEntries(Object.entries(tables).filter(([, tb]) => tb.rows.length));
