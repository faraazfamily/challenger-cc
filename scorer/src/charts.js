// Match graphs: the numbers behind the Manhattan, the worm, the run rate and the partnerships.
// Everything here is plain data worked out from the engine's replay of the ball-by-ball events
// (summarize), so the pictures can never disagree with the scorecard. Nothing touches the screen:
// Graphs.jsx draws it as SVG, pdfcharts.js draws it in the PDF. Tested in test/charts.test.js.
import { summarize } from './engine.js';

const ballsOf = (over, bpo) => {
  const [o, b] = String(over).split('.').map(Number);
  return (o || 0) * bpo + (b || 0);
};
const wicketChips = (chips) => chips.filter((c) => c.t === 'w').length;

// One innings.
//   overs:        [{ no, runs, balls, wickets, total, rate, bowler, partial }]
//                 runs: off this over (bat + extras); balls: legal balls in it; total: score after it;
//                 rate: run rate of the innings after it (null before the first legal ball);
//                 partial: the over was not finished (innings in progress, or it ended mid-over)
//   worm:         [{ x, runs }] from 0,0; x is overs as a number (3.4 overs = 3.667)
//   falls:        [{ x, runs, wkt }] where each wicket fell, on the worm
//   partnerships: [{ wkt, a, b, runs, balls, unbroken, retired }] in batting order
// Penalty runs belong to no over: they are in `penalty`, and are added to the last point so the
// worm always ends on the real score.
export function inningsChart(match, i) {
  const s = summarize(match, i);
  const bpo = match.config.ballsPerOver || 6;
  const overs = s.completedOvers.map((o, k) => ({ no: k + 1, runs: o.runs, balls: bpo, wickets: wicketChips(o.chips), bowler: o.bowler, partial: false }));
  const doneRuns = overs.reduce((n, o) => n + o.runs, 0);
  const penalty = s.extras.pen || 0;
  if (s.currentChips.length) {
    overs.push({
      no: overs.length + 1, runs: s.runs - penalty - doneRuns, balls: s.legal - s.completedOvers.length * bpo,
      wickets: wicketChips(s.currentChips), bowler: s.bowlers.find((b) => b.pid === s.bowler)?.name || '', partial: true,
    });
  }
  // A batter who retired out lost his wicket with no ball bowled: it goes to the over being
  // bowled at the time (or the one about to start).
  if (overs.length) {
    s.fow.forEach((f) => {
      const b = s.batters.find((x) => x.pid === f.pid);
      if (b && b.type) return; // out on a ball: already counted from the over's balls
      const k = Math.min(Math.floor(ballsOf(f.over, bpo) / bpo), overs.length - 1);
      overs[k].wickets += 1;
    });
  }

  let total = 0;
  let balls = 0;
  const worm = [{ x: 0, runs: 0 }];
  overs.forEach((o, k) => {
    total += o.runs;
    balls += o.balls;
    if (k === overs.length - 1) total += penalty;
    o.total = total;
    o.rate = balls ? (total * bpo) / balls : null;
    worm.push({ x: balls / bpo, runs: total });
  });
  const falls = s.fow.map((f) => ({ x: ballsOf(f.over, bpo) / bpo, runs: f.score, wkt: f.wkt }));

  // Partnerships. A stand that ends without a wicket (retired hurt) does not use up a wicket
  // number, so the next pair bats for the same wicket.
  const partnerships = [];
  let fell = 0;
  s.partnerships.forEach((p) => {
    const f = s.fow[fell];
    const gap = f ? f.score - (p.startScore + p.runs) : -1;
    const out = !!f && (f.pid === p.a || f.pid === p.b) && gap >= 0 && gap <= penalty;
    if (p.runs > 0 || p.balls > 0 || out) partnerships.push({ wkt: fell + 1, a: p.aName, b: p.bName, runs: p.runs, balls: p.balls, unbroken: false, retired: !out });
    if (out) fell += 1;
  });
  if (s.partnership) {
    const name = (pid) => s.batters.find((b) => b.pid === pid)?.name || '?';
    partnerships.push({ wkt: fell + 1, a: name(s.partnership.a), b: name(s.partnership.b), runs: s.partnership.runs, balls: s.partnership.balls, unbroken: true, retired: false });
  }

  return {
    i, team: s.team, teamName: s.teamName, nth: match.innings.slice(0, i + 1).filter((x) => x.team === s.team).length,
    opened: s.opened, complete: s.complete, runs: s.runs, wickets: s.wickets, legal: s.legal, oversText: s.overs, limit: s.limit,
    bpo, penalty, overs, worm, falls, partnerships,
  };
}

// Every innings that has started, plus the sizes the charts share.
export function matchCharts(match) {
  const innings = match.innings.map((_, i) => inningsChart(match, i)).filter((d) => d.opened);
  const all = innings.flatMap((d) => d.overs);
  return {
    innings,
    hasBalls: all.length > 0,
    maxOvers: Math.max(0, ...innings.map((d) => Math.max(d.limit || 0, d.overs.length))),
    maxRuns: Math.max(0, ...innings.map((d) => d.runs)),
    maxOverRuns: Math.max(0, ...all.map((o) => o.runs)),
    maxRate: Math.max(0, ...all.map((o) => o.rate || 0)),
  };
}

// The stand worth most runs in an innings list (fewer balls wins a tie); null when no pair scored.
export function bestPartnership(innings) {
  let best = null;
  innings.forEach((d) => d.partnerships.forEach((p) => {
    if (p.runs <= 0) return;
    if (!best || p.runs > best.runs || (p.runs === best.runs && p.balls < best.balls)) best = { ...p, i: d.i, team: d.team, teamName: d.teamName };
  }));
  return best;
}

// Round axis steps: 0, 5, 10 ... never more than `count` gaps, always reaching `max`.
// whole: steps are whole numbers (overs, runs).
export function axisTicks(max, count = 5, whole = true) {
  const top = max > 0 ? max : 1;
  const raw = top / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  let step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  if (whole) step = Math.max(1, Math.round(step));
  const out = [];
  for (let k = 0; k * step < top + step - 1e-9; k++) out.push(Math.round(k * step * 100) / 100);
  return out;
}

// 3.667 overs -> "3.4"
export const oversLabel = (x, bpo = 6) => {
  const balls = Math.round(x * bpo);
  return `${Math.floor(balls / bpo)}.${balls % bpo}`;
};
