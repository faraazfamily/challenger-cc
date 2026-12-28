// The tables the AI helper may use: this match, and the career numbers of the matches on this
// phone. Plain data from the engine and stats.js. Tested in test/aiboard.test.js.
import { summarize, matchTitle, nextStep, scoreString, situation, tossText, inEnglish } from './engine.js';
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

export function matchFacts(match) {
  return inEnglish(() => {
    const step = nextStep(match);
    return [
      `Match: ${matchTitle(match)}, ${match.config.format}${match.config.overs ? `, ${match.config.overs} overs a side` : ''}`,
      match.meta?.date && `Date: ${match.meta.date}`,
      match.meta?.venue && `Ground: ${match.meta.venue}`,
      `Toss: ${tossText(match)}`,
      ...match.teams.map((tm, k) => `${tm.name}: ${scoreString(match, k) || 'yet to bat'}`),
      step.kind === 'done' ? `Result: ${step.result?.text || 'match over'}` : `In progress. ${situation(match) || ''}`.trim(),
    ].filter(Boolean);
  });
}

// Empty tables are left out: the AI should not be offered a chart with nothing in it.
export const filled = (tables) => Object.fromEntries(Object.entries(tables).filter(([, tb]) => tb.rows.length));
