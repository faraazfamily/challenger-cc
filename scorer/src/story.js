// Match story: the facts for the full-screen "story" of a finished match, one object per slide.
// Plain names and numbers only (no wording, no screen): MatchStory.jsx puts the words on, storycard.js
// paints a slide as a picture. A slide is left out when its fact does not exist (nobody batted,
// no stand scored, no over bowled), so a slide never shows an empty or made-up fact.
// Tested in test/story.test.js.
//
// The rules, in one place:
//   top scorer        most runs in one innings; fewer balls wins a tie. Needs a ball faced or a run.
//   best bowler       most wickets in one innings, then fewer runs, then more balls bowled.
//                     When no bowler took a wicket: the lowest economy among bowlers with a full
//                     over (any bowler when nobody finished one), marked byEconomy.
//   best partnership  most runs; fewer balls wins a tie. Needs at least one run.
//   turning point     the over with the most wickets when that is 2 or more (fewer runs, then the
//                     later over, wins a tie); otherwise the over with the most runs (the later
//                     over wins a tie). Needs an over with a wicket pair or a run.
import { summarize, nextStep, scoreString, inningsLabel } from './engine.js';
import { matchCharts, bestPartnership } from './charts.js';

export function buildStory(match) {
  const step = nextStep(match);
  if (step.kind !== 'done') return null; // only a finished match has a story
  const res = step.result;
  const bpo = match.config.ballsPerOver || 6;
  const sums = match.innings.map((_, i) => summarize(match, i));
  const charts = matchCharts(match);
  const label = (i) => inningsLabel(match, i);
  const winner = res.type === 'win' && (res.winner === 0 || res.winner === 1) ? res.winner : null;

  const teams = match.teams.map((team, k) => ({ name: team.name, score: (sums.some((x) => x.team === k && x.opened) && scoreString(match, k)) || null, won: winner === k })); // null: did not bat
  const slides = [{
    kind: 'teams', teams, result: res.text, type: res.type,
    date: match.meta?.date || '', venue: match.meta?.venue || '', format: match.config.format || '', overs: match.config.overs || null,
  }];

  // top scorer
  let bat = null;
  sums.forEach((s) => s.batters.forEach((b) => {
    if (!b.balls && !b.runs) return;
    if (!bat || b.runs > bat.runs || (b.runs === bat.runs && b.balls < bat.balls)) bat = { ...b, teamName: s.teamName };
  }));
  if (bat) {
    slides.push({
      kind: 'batter', name: bat.name, team: bat.teamName, runs: bat.runs, balls: bat.balls, fours: bat.fours, sixes: bat.sixes,
      notOut: bat.status !== 'out', strikeRate: bat.balls ? (bat.runs * 100) / bat.balls : null,
    });
  }

  // best bowler
  const bowled = sums.flatMap((s) => s.bowlers.filter((b) => b.legal > 0).map((b) => ({ ...b, teamName: match.teams[1 - s.team].name })));
  let bowl = null;
  let byEconomy = false;
  if (bowled.some((b) => b.wk > 0)) {
    bowl = [...bowled].sort((a, b) => b.wk - a.wk || a.runs - b.runs || b.legal - a.legal)[0];
  } else if (bowled.length) {
    const full = bowled.filter((b) => b.legal >= bpo);
    bowl = [...(full.length ? full : bowled)].sort((a, b) => a.econ - b.econ || b.legal - a.legal)[0];
    byEconomy = true;
  }
  if (bowl) {
    slides.push({ kind: 'bowler', name: bowl.name, team: bowl.teamName, wickets: bowl.wk, runs: bowl.runs, overs: bowl.overs, maidens: bowl.maidens, economy: bowl.econ, byEconomy });
  }

  // best partnership
  const stand = bestPartnership(charts.innings);
  if (stand) {
    slides.push({ kind: 'stand', a: stand.a, b: stand.b, team: stand.teamName, runs: stand.runs, balls: stand.balls, wkt: stand.wkt, unbroken: stand.unbroken, innings: label(stand.i) });
  }

  // turning point
  const overs = charts.innings.flatMap((d) => d.overs.map((o) => ({ ...o, i: d.i, team: d.teamName })));
  let turn = null;
  const mostWickets = Math.max(0, ...overs.map((o) => o.wickets));
  if (mostWickets >= 2) {
    overs.filter((o) => o.wickets === mostWickets).forEach((o) => { if (!turn || o.runs <= turn.runs) turn = o; });
    turn = { ...turn, by: 'wickets' };
  } else {
    const mostRuns = Math.max(0, ...overs.map((o) => o.runs));
    if (mostRuns > 0) {
      overs.filter((o) => o.runs === mostRuns).forEach((o) => { turn = o; });
      turn = { ...turn, by: 'runs' };
    }
  }
  if (turn) {
    slides.push({ kind: 'turn', by: turn.by, over: turn.no, runs: turn.runs, wickets: turn.wickets, bowler: turn.bowler || '', team: turn.team, innings: label(turn.i), scoreAfter: turn.total });
  }

  // the worm: only when at least one innings has a line to draw
  const lines = charts.innings.filter((d) => d.worm.length > 1);
  if (lines.length) {
    slides.push({
      kind: 'worm', bpo,
      series: lines.map((d) => ({ i: d.i, team: d.team, nth: d.nth, label: label(d.i), runs: d.runs, wickets: d.wickets, overs: d.oversText, points: d.worm, falls: d.falls })),
      maxX: Math.max(1, ...lines.map((d) => d.worm[d.worm.length - 1].x)),
      maxY: Math.max(1, ...lines.map((d) => d.runs)),
    });
  }

  slides.push({ kind: 'final', result: res.text, type: res.type, winner: winner === null ? null : match.teams[winner].name, teams });
  return { slides, title: match.teams.map((x) => x.name).join(' v/s ') };
}

export function storyName(match, n) {
  const clean = match.teams.map((x) => String(x.name).replace(/[^\w ]+/g, '').replace(/\s+/g, ' ').trim());
  return `${clean.every((x) => /[A-Za-z0-9]/.test(x)) ? clean.join(' vs ') : 'match'} story ${n}.png`;
}
