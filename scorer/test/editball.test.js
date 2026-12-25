// Fixing an earlier ball (src/editball.js). Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import * as F from '../src/editball.js';
import { validRow } from '../src/handover.js';
import { matchLine } from '../src/voice.js';
import { liveSnapshot as buildSnapshot } from '../src/livesnap.js';
import { inningsShots } from '../src/wagon.js';
import { game } from './_game.js';

const sums = (m) => m.innings.map((_, i) => E.summarize(m, i));
// a saved match is JSON: a key that is undefined is the same as no key
const norm = (v) => JSON.parse(JSON.stringify(v));
const lists = (m) => norm(m.innings.map((x) => x.events));
const ball = (m, inn, label, nth = 0) => {
  const b = F.inningsBalls(m, inn).filter((x) => x.label === label)[nth];
  assert.ok(b, `no ball ${label} in innings ${inn}`);
  return b;
};
const fixOf = (b, kind, change = {}, more = {}) => ({ inn: b.inn, at: b.at, sig: b.sig, kind, ball: { ...(kind === 'insert' ? F.blankSpec() : F.specOf(b)), ...change }, ...more });
const edit = (m, b, change, more, answers) => F.planFix(m, fixOf(b, 'edit', change, more), answers);
const good = (plan) => { assert.equal(plan.ok, true, JSON.stringify(plan.error)); assert.ok(plan.match, `asks: ${JSON.stringify(plan.ask)}`); return plan; };
const bat = (s, name) => s.batters.find((b) => b.name === name);
const bowl = (s, name) => s.bowlers.find((b) => b.name === name);
const pidOf = (m, team, name) => m.teams[team].players.find((p) => p.name === name).pid;

// two full overs: A and B bat, X and Y bowl
const twoOvers = (cfg) => game({ overs: 4, ...cfg }).open('A', 'B', 'X').seq([1, 0, 2, 0, 0, 1, 0, 4, 0, 1, 0, 0]);

test('the balls of an innings have over.ball labels and a stable place', () => {
  const g = game({ overs: 4 }).open('A', 'B', 'X').ball(1).ball(0, { extra: 'wd' }).ball(4).seq([0, 0, 0, 0, 2]);
  const balls = F.inningsBalls(g.m, 0);
  assert.deepEqual(balls.map((b) => b.label), ['0.1', '0.2', '0.2', '0.3', '0.4', '0.5', '0.6', '1.1']);
  assert.deepEqual(balls.map((b) => b.chip.label), ['1', 'Wd', '4', '•', '•', '•', '•', '2']);
  assert.equal(balls[0].strikerName, 'A');
  assert.equal(balls[1].strikerName, 'B'); // the single changed the strike
  assert.equal(balls[7].bowlerName, 'Y');
  balls.forEach((b) => assert.equal(g.m.innings[0].events[b.at], b.ev));
  const overs = F.ballsByOver(g.m, 0);
  assert.deepEqual(overs.map((o) => o.over), [1, 0]); // newest over first
  assert.equal(overs[1].balls[0].label, '0.6'); // newest ball first
  assert.deepEqual(F.inningsBalls(g.m, 5), []);
});

test('runs: a single that was really a four changes the batters, the bowler and who faced what', () => {
  const g = twoOvers();
  const before = g.sum();
  const plan = good(edit(g.m, ball(g.m, 0, '0.1'), { runs: 4, boundary: true }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.runs, before.runs + 3);
  // A no longer went to the other end: he faced the balls B had faced
  assert.equal(bat(s, 'A').fours, 2); // his own four, and the one B had hit in the second over
  assert.notDeepEqual(bat(s, 'A'), bat(before, 'A'));
  assert.equal(bowl(s, 'X').runs, bowl(before, 'X').runs + 3);
  assert.equal(s.legal, before.legal);
  assert.equal(plan.note.was, '1');
  assert.equal(plan.note.now, '4');
  assert.equal(plan.note.pos, '0.1');
  const inn = plan.preview.innings[0];
  assert.equal(inn.before.runs, before.runs);
  assert.equal(inn.after.runs, before.runs + 3);
  assert.ok(inn.batters.some((b) => b.name === 'A' && b.after.runs > b.before.runs));
  assert.ok(inn.bowlers.some((b) => b.name === 'X'));
  assert.equal(g.sum().runs, before.runs); // planning changes nothing
});

test('runs without the boundary mark are run: the strike changes on three, not on a four', () => {
  const g = game().open('A', 'B', 'X').ball(4).ball(1);
  const run4 = good(edit(g.m, ball(g.m, 0, '0.1'), { runs: 3, boundary: false }));
  assert.equal(bat(E.summarize(run4.match, 0), 'B').runs, 1); // B faced the next ball now
  assert.equal(bat(E.summarize(run4.match, 0), 'A').fours, 0);
});

test('a legal ball that was a wide: the over is one ball longer and takes it from the next over', () => {
  const g = twoOvers();
  const plan = good(edit(g.m, ball(g.m, 0, '0.2'), { extra: 'wd' }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.runs, g.sum().runs + 1);
  assert.equal(s.extras.wd, 1);
  assert.equal(s.overs, '1.5');
  assert.equal(s.completedOvers.length, 1);
  assert.equal(bowl(s, 'X').overs, '1.0');
  assert.equal(bowl(s, 'Y').overs, '0.5');
  assert.equal(s.needs, null); // Y is still the bowler of the second over
  assert.equal(s.bowler, pidOf(plan.match, 1, 'Y'));
  // every ball is still there
  assert.equal(F.inningsBalls(plan.match, 0).length, 12);
  assert.deepEqual(plan.preview.dropped, []);
});

test('a wide that was a legal ball: the over ends one ball earlier', () => {
  const g = game({ overs: 4 }).open('A', 'B', 'X').ball(0, { extra: 'wd' }).seq([0, 0, 0, 0, 0, 0, 1, 1]);
  assert.equal(g.sum().overs, '1.2');
  const plan = good(edit(g.m, ball(g.m, 0, '0.1', 0), { extra: '' }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.overs, '1.3');
  assert.equal(s.extras.wd, 0);
  assert.equal(bowl(s, 'X').overs, '1.0');
  assert.equal(bowl(s, 'X').maidens, 1);
  assert.equal(bowl(s, 'Y').overs, '0.3');
  assert.equal(F.inningsBalls(plan.match, 0).length, 9);
});

test('no-ball: runs off the bat, as byes or as leg byes', () => {
  const g = game().open('A', 'B', 'X').ball(2).ball(0);
  const b = ball(g.m, 0, '0.1');
  const offBat = E.summarize(good(edit(g.m, b, { extra: 'nb', nbOff: 'bat' })).match, 0);
  assert.equal(offBat.runs, 3);
  assert.equal(bat(offBat, 'A').runs, 2);
  assert.equal(offBat.extras.nb, 1);
  assert.equal(offBat.legal, 1);
  const asByes = E.summarize(good(edit(g.m, b, { extra: 'nb', nbOff: 'b' })).match, 0);
  assert.equal(bat(asByes, 'A').runs, 0);
  assert.equal(asByes.extras.b, 2);
  assert.equal(bowl(asByes, 'X').runs, 1);
  const asLb = E.summarize(good(edit(g.m, b, { extra: 'nb', nbOff: 'lb' })).match, 0);
  assert.equal(asLb.extras.lb, 2);
  // and the next ball became a free hit
  assert.equal(good(edit(g.m, b, { extra: 'nb' })).match.innings[0].events.length, g.m.innings[0].events.length);
});

test('byes and leg byes; no byes with nothing run', () => {
  const g = game().open('A', 'B', 'X').ball(2).ball(0);
  const b = ball(g.m, 0, '0.1');
  const byes = E.summarize(good(edit(g.m, b, { extra: 'b' })).match, 0);
  assert.equal(bat(byes, 'A').runs, 0);
  assert.equal(byes.extras.b, 2);
  assert.equal(bowl(byes, 'X').runs, 0);
  assert.equal(E.summarize(good(edit(g.m, b, { extra: 'lb' })).match, 0).extras.lb, 2);
  assert.equal(edit(g.m, ball(g.m, 0, '0.2'), { extra: 'b' }).error.code, 'byes_zero');
  assert.equal(edit(g.m, b, { runs: -1 }).error.code, 'bad_ball');
  assert.equal(edit(g.m, b, { runs: 2.5 }).error.code, 'bad_ball');
});

test('a wicket that was missed: the next batter is asked for, then the preview shows what changed', () => {
  const g = twoOvers();
  const b = ball(g.m, 0, '0.3');
  const change = { wicket: { type: 'bowled', who: 'S', fielder: null, crossed: false } };
  const first = edit(g.m, b, change);
  assert.equal(first.ok, true);
  assert.equal(first.match, undefined);
  assert.equal(first.ask.kind, 'batter');
  assert.equal(first.ask.after, '0.3');
  const plan = good(edit(g.m, b, change, {}, { [first.ask.key]: { pick: { name: 'C' } } }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.wickets, 1);
  assert.equal(bat(s, 'B').status, 'out');
  assert.equal(bat(s, 'B').how, 'b X');
  assert.equal(bat(s, 'B').runs, 0); // the 2 he was given are gone (bowled keeps no runs)
  assert.ok(bat(s, 'C'));
  assert.equal(bowl(s, 'X').wk, 1);
  assert.equal(s.fow[0].over, '0.3');
  assert.equal(plan.decided[0].name, 'C');
  assert.equal(plan.decided[0].canSwap, true);
  assert.equal(plan.note.now, 'W');
  assert.equal(F.inningsBalls(plan.match, 0).length, 12);
  // "the other batter took strike": the new man's balls go to his partner and the other way
  const swapped = good(edit(g.m, b, change, {}, { [first.ask.key]: { pick: { name: 'C' }, swap: true } }));
  const s2 = E.summarize(swapped.match, 0);
  assert.equal(swapped.decided[0].swap, true);
  assert.notEqual(swapped.decided[0].strike, plan.decided[0].strike);
  assert.notEqual(bat(s2, 'C').balls, bat(s, 'C').balls);
  assert.equal(s2.runs, s.runs);
});

test('a wicket added on the last ball scored needs no answer: the scoring screen asks', () => {
  const g = game().open('A', 'B', 'X').ball(1).ball(0);
  const plan = good(edit(g.m, ball(g.m, 0, '0.2'), { wicket: { type: 'lbw', who: 'S' } }));
  assert.equal(plan.preview.needs, 'batter');
  assert.equal(E.summarize(plan.match, 0).needs, 'batter');
});

test('the incoming batter must be somebody who can come in', () => {
  const g = twoOvers();
  const b = ball(g.m, 0, '0.3');
  const change = { wicket: { type: 'bowled', who: 'S' } };
  const key = edit(g.m, b, change).ask.key;
  assert.equal(edit(g.m, b, change, {}, { [key]: { pick: { name: 'A' } } }).error.code, 'batter_unavailable'); // at the crease
  assert.equal(edit(g.m, b, change, {}, { [key]: { pick: { name: 'b' } } }).error.code, 'batter_unavailable'); // the man who is out
  assert.equal(edit(g.m, b, change, {}, { [key]: { pick: { pid: 'nobody' } } }).error.code, 'batter_unavailable');
  assert.equal(edit(g.m, b, change, {}, { [key]: { pick: { name: '  ' } } }).error.code, 'batter_unavailable');
});

test('a wicket that never was: the batter stays and the man who came in for him does not', () => {
  const g = game({ overs: 4 }).open('A', 'B', 'X').seq([1, 'W', 2, 1, 0, 0, 1]);
  const before = g.sum();
  assert.equal(bat(before, 'N2').runs, 4);
  const plan = good(edit(g.m, ball(g.m, 0, '0.2'), { wicket: null }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.wickets, 0);
  assert.equal(bat(s, 'N2'), undefined);
  assert.equal(bat(s, 'B').status, 'batting');
  assert.equal(bat(s, 'B').runs, bat(before, 'N2').runs); // his runs are B's
  assert.equal(s.runs, before.runs);
  assert.equal(s.legal, before.legal);
  assert.ok(plan.preview.innings[0].batters.some((x) => x.name === 'N2' && x.after === null));
  assert.equal(plan.note.was, 'W');
  assert.equal(plan.note.now, '0');
});

test('the kind of wicket, the fielder and who is out can be changed', () => {
  const g = game({ overs: 4 }).open('A', 'B', 'X').seq([1, 'W', 2, 1]);
  const b = ball(g.m, 0, '0.2');
  assert.equal(edit(g.m, b, { wicket: { type: 'caught', who: 'S', fielder: null } }).error.code, 'need_fielder');
  const caught = good(edit(g.m, b, { wicket: { type: 'caught', who: 'S', fielder: { name: 'Zed' }, crossed: false } }));
  let s = E.summarize(caught.match, 0);
  assert.equal(bat(s, 'B').how, 'c Zed b X');
  assert.equal(s.fielding[0].catches, 1);
  assert.equal(bat(s, 'N2').runs, 3); // the same man still came in
  // run out of the non-striker after one run: A is out, the recorded batter comes in at his end
  const ro = good(edit(g.m, b, { runs: 1, wicket: { type: 'run out', who: 'N', fielder: null } }));
  s = E.summarize(ro.match, 0);
  assert.equal(bat(s, 'A').status, 'out');
  assert.equal(bat(s, 'A').how, 'run out (sub)');
  assert.equal(bat(s, 'B').status, 'batting');
  assert.equal(bat(s, 'B').runs, 1);
  assert.equal(bowl(s, 'X').wk, 0);
  assert.ok(bat(s, 'N2'));
  assert.equal(s.wickets, 1);
  // a wicket that cannot fall on a wide
  assert.equal(edit(g.m, b, { extra: 'wd', wicket: { type: 'bowled', who: 'S' } }).error.code, 'wicket_not_allowed');
  assert.equal(good(edit(g.m, b, { extra: 'wd', wicket: { type: 'stumped', who: 'S', fielder: { name: 'Zed' } } })).note.now, 'W');
});

test('a no-ball makes the next ball a free hit: a wicket standing on it is not dropped quietly', () => {
  const g = game({ overs: 4 }).open('A', 'B', 'X').seq([0, 'W', 1]);
  const r = edit(g.m, ball(g.m, 0, '0.1'), { extra: 'nb' });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'free_hit_clash');
  assert.equal(r.error.vars.ball, '0.2');
  // with the free hit switched off in the match it is fine
  const g2 = game({ overs: 4, freeHit: false }).open('A', 'B', 'X').seq([0, 'W', 1]);
  good(edit(g2.m, ball(g2.m, 0, '0.1'), { extra: 'nb' }));
});

test('the shot-map point is kept, cleared, or goes with a ball that is no shot any more', () => {
  const g = game().open('A', 'B', 'X').ball(4, { shot: { a: 90, d: 1 } }).ball(1);
  const b = ball(g.m, 0, '0.1');
  const kept = good(edit(g.m, b, { runs: 2, boundary: false }));
  assert.deepEqual(kept.match.innings[0].events[b.at].shot, { a: 90, d: 1 });
  assert.equal(inningsShots(kept.match, 0)[0].runs, 2);
  const cleared = good(edit(g.m, b, { shot: 'clear' }));
  assert.equal(cleared.match.innings[0].events[b.at].shot, undefined);
  assert.deepEqual(sums(cleared.match), sums(g.m)); // only the point went
  const dot = good(edit(g.m, b, { runs: 0, boundary: false }));
  assert.equal(dot.match.innings[0].events[b.at].shot, undefined);
});

test('delete this ball: later balls move up, the over takes one from the next', () => {
  const g = twoOvers();
  const before = g.sum();
  const plan = good(F.planFix(g.m, fixOf(ball(g.m, 0, '0.3'), 'delete')));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.runs, before.runs - 2);
  assert.equal(s.overs, '1.5');
  assert.equal(F.inningsBalls(plan.match, 0).length, 11);
  assert.equal(bowl(s, 'X').overs, '1.0');
  assert.equal(s.bowler, pidOf(plan.match, 1, 'Y'));
  assert.equal(plan.note.kind, 'delete');
  assert.equal(plan.note.was, '2');
  // a deleted wicket takes its incoming batter with it
  const g2 = game({ overs: 4 }).open('A', 'B', 'X').seq([1, 'W', 2, 1]);
  const gone = good(F.planFix(g2.m, fixOf(ball(g2.m, 0, '0.2'), 'delete')));
  assert.equal(E.summarize(gone.match, 0).wickets, 0);
  assert.equal(bat(E.summarize(gone.match, 0), 'N2'), undefined);
});

test('insert a ball before this one: a ball pushed into a new over asks who bowled it', () => {
  const g = twoOvers();
  const before = g.sum();
  const fix = fixOf(ball(g.m, 0, '0.3'), 'insert', { runs: 6, boundary: true });
  const first = F.planFix(g.m, fix);
  // 13 balls now: the last one opens a third over
  assert.equal(first.ask.kind, 'bowler');
  assert.equal(first.ask.over, 3);
  assert.equal(first.ask.options.find((o) => o.name === 'Y').blocked, 'bowled the last over');
  assert.equal(F.planFix(g.m, fix, { [first.ask.key]: { pick: { name: 'Y' } } }).error.code, 'bowler_last');
  const plan = good(F.planFix(g.m, fix, { [first.ask.key]: { pick: { name: 'X' } } }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.runs, before.runs + 6);
  assert.equal(s.overs, '2.1');
  assert.equal(F.inningsBalls(plan.match, 0).length, 13);
  assert.deepEqual(F.inningsBalls(plan.match, 0).slice(2, 4).map((x) => x.chip.label), ['6', '2']);
  assert.equal(bowl(s, 'X').overs, '1.1');
  assert.deepEqual(plan.decided, [{ key: first.ask.key, kind: 'bowler', over: 3, name: 'X' }]);
  assert.equal(plan.note.kind, 'insert');
  assert.equal(plan.note.now, '6');
  // in an over that is still going on nothing has to be asked
  const g2 = game({ overs: 4 }).open('A', 'B', 'X').seq([1, 0, 2]);
  const easy = good(F.planFix(g2.m, fixOf(ball(g2.m, 0, '0.1'), 'insert', { runs: 0, extra: 'wd' })));
  assert.equal(E.summarize(easy.match, 0).runs, 4);
  assert.equal(F.inningsBalls(easy.match, 0)[0].chip.label, 'Wd');
});

test('who bowled the over: the whole over goes to another bowler, limits are kept', () => {
  const g = twoOvers({ maxBowlerOvers: 2 });
  const b = ball(g.m, 0, '1.2');
  const plan = good(edit(g.m, b, {}, { bowler: { name: 'Z' } }));
  const s = E.summarize(plan.match, 0);
  assert.equal(bowl(s, 'Y'), undefined);
  assert.equal(bowl(s, 'Z').overs, '1.0');
  assert.equal(bowl(s, 'Z').runs, 5);
  assert.deepEqual(plan.note.bowler, ['Y', 'Z']);
  assert.equal(s.runs, g.sum().runs);
  // the opening over's bowler lives in the opening event
  const first = good(edit(g.m, ball(g.m, 0, '0.4'), {}, { bowler: { name: 'Z' } }));
  assert.equal(bowl(E.summarize(first.match, 0), 'Z').overs, '1.0');
  assert.equal(first.match.innings[0].events[0].bowler, pidOf(first.match, 1, 'Z'));
  // X bowled the first over: he cannot have bowled the second too
  const twice = edit(g.m, b, {}, { bowler: { name: 'X' } });
  assert.equal(twice.error.code, 'bowler_last');
  assert.equal(twice.error.vars.name, 'X');
  assert.equal(twice.error.vars.over, 2);
  // nor may the first over go to the man who bowled the second
  assert.equal(edit(g.m, ball(g.m, 0, '0.1'), {}, { bowler: { name: 'Y' } }).error.code, 'bowler_last');
  // the same bowler again changes nothing
  assert.equal(edit(g.m, b, {}, { bowler: { name: 'Y' } }).error.code, 'same');
});

test('a bowler cannot be given more overs than the limit', () => {
  const g = game({ overs: 5, maxBowlerOvers: 1 }).open('A', 'B', 'X');
  [0, 0, 0, 0, 0, 0].forEach((r) => g.ball(r));
  g.bowler('Y'); [0, 0, 0, 0, 0, 0].forEach((r) => g.ball(r));
  g.bowler('Z'); [0, 0, 0].forEach((r) => g.ball(r));
  const r = edit(g.m, ball(g.m, 0, '2.1'), {}, { bowler: { name: 'X' } });
  assert.equal(r.error.code, 'bowler_quota');
  assert.equal(r.error.vars.name, 'X');
  good(edit(g.m, ball(g.m, 0, '2.1'), {}, { bowler: { name: 'W' } }));
});

test('swap the two batters from this ball on', () => {
  const g = twoOvers();
  const before = g.sum();
  const plan = good(edit(g.m, ball(g.m, 0, '0.4'), {}, { swap: true }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.runs, before.runs);
  assert.equal(bat(s, 'A').runs + bat(s, 'B').runs, bat(before, 'A').runs + bat(before, 'B').runs);
  assert.notEqual(bat(s, 'A').balls, bat(before, 'A').balls);
  assert.equal(plan.note.swap, true);
  // the first three balls are untouched
  assert.deepEqual(F.inningsBalls(plan.match, 0).slice(0, 3).map((x) => x.strikerName), F.inningsBalls(g.m, 0).slice(0, 3).map((x) => x.strikerName));
  assert.notEqual(F.inningsBalls(plan.match, 0)[3].strikerName, F.inningsBalls(g.m, 0)[3].strikerName);
  // swapping there again takes the swap away: the very same events as before
  const b2 = F.inningsBalls(plan.match, 0)[3];
  const back = good(edit(plan.match, b2, {}, { swap: true }));
  assert.deepEqual(lists(back.match), lists(g.m));
});

test('over boundaries: the last ball of an over and the first of the next', () => {
  const g = twoOvers();
  // last ball of over 1 was a wide: the over needs one more ball, the first of over 2
  const last = good(edit(g.m, ball(g.m, 0, '0.6'), { extra: 'wd', runs: 0 }));
  let s = E.summarize(last.match, 0);
  assert.equal(s.overs, '1.5');
  assert.equal(s.completedOvers[0].chips.length, 7);
  assert.equal(s.completedOvers[0].bowler, 'X');
  assert.equal(bowl(s, 'Y').overs, '0.5');
  // first ball of over 2 was a no-ball
  const first = good(edit(g.m, ball(g.m, 0, '1.1'), { extra: 'nb' }));
  s = E.summarize(first.match, 0);
  assert.equal(s.overs, '1.5');
  assert.equal(bowl(s, 'X').overs, '1.0');
  assert.equal(bowl(s, 'Y').nb, 1);
  // a wicket on the last ball of the over: batter first, then the bowler, as when scoring
  const w = edit(g.m, ball(g.m, 0, '0.6'), { wicket: { type: 'bowled', who: 'S' } });
  const done = good(edit(g.m, ball(g.m, 0, '0.6'), { wicket: { type: 'bowled', who: 'S' } }, {}, { [w.ask.key]: { pick: { name: 'C' } } }));
  const evs = done.match.innings[0].events;
  const at = evs.findIndex((e) => e.wicket);
  assert.deepEqual([evs[at + 1].t, evs[at + 2].t], ['bat', 'bowler']);
  assert.equal(E.summarize(done.match, 0).legal, 12);
});

test('a fix that ends the innings earlier reports the ball that no longer fits', () => {
  // 2 overs, a wide in the first: 13 deliveries. The wide was a legal ball: 12 legal balls end it one ball earlier
  const g = game({ overs: 2 }).open('A', 'B', 'X').ball(0, { extra: 'wd' }).seq([1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 4]);
  assert.equal(g.sum().complete, true);
  assert.equal(g.sum().runs, 11);
  const plan = good(edit(g.m, ball(g.m, 0, '0.1', 0), { extra: '' }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.complete, true);
  assert.equal(s.overs, '2.0');
  assert.equal(s.runs, 6); // the wide's run and the last four are gone
  assert.deepEqual(plan.preview.dropped, [{ inn: 0, label: '1.6', chip: '4', t: 'ball' }]);
  assert.equal(F.inningsBalls(plan.match, 0).length, 12);
  assert.equal(plan.match.innings[0].events.some((e) => e.boundary === 4), false);
});

test('a fix that makes the last innings longer: play goes on', () => {
  const g = game({ overs: 1 }).open('A', 'B', 'X').seq([1, 1, 1, 1, 1, 1]);
  assert.equal(g.sum().complete, true);
  const plan = good(edit(g.m, ball(g.m, 0, '0.3'), { extra: 'wd', runs: 0 }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.complete, false);
  assert.equal(s.overs, '0.5');
  assert.equal(plan.preview.innings[0].before.complete, true);
  assert.equal(plan.preview.innings[0].after.complete, false);
  assert.equal(plan.preview.closed, null);
  assert.equal(E.nextStep(plan.match).kind, 'play');
});

test('all out, and a wicket taken back: the innings is open again; a wicket added ends it early', () => {
  const g = game({ overs: 4, pps: 3 }).open('A', 'B', 'X').seq([1, 'W', 1, 'W']);
  assert.equal(g.sum().reason, 'allout');
  const plan = good(edit(g.m, ball(g.m, 0, '0.4'), { wicket: null }));
  assert.equal(E.summarize(plan.match, 0).complete, false);
  assert.equal(E.summarize(plan.match, 0).wickets, 1);
  // the other way round: a second wicket earlier ends the innings, the balls after it are reported
  const g2 = game({ overs: 4, pps: 3 }).open('A', 'B', 'X').seq([1, 'W', 1, 2, 4]);
  const early = good(edit(g2.m, ball(g2.m, 0, '0.3'), { wicket: { type: 'bowled', who: 'S' } }));
  const s = E.summarize(early.match, 0);
  assert.equal(s.reason, 'allout');
  assert.deepEqual(early.preview.dropped.map((d) => d.label), ['0.4', '0.5']);
  assert.deepEqual(early.preview.dropped.map((d) => d.chip), ['2', '4']);
  assert.equal(s.runs, 1);
});

// first innings 2 overs: 8 runs; chase in progress
function chase() {
  const g = game({ overs: 2 }).open('A', 'B', 'X').seq([1, 0, 2, 0, 0, 1, 0, 4, 0, 0, 0, 0]);
  g.next().open('P', 'Q', 'A').seq([1, 1, 2, 0]);
  return g;
}

test('fixing a first-innings ball during the chase changes the target', () => {
  const g = chase();
  assert.equal(E.summarize(g.m, 1).target, 9);
  const plan = good(edit(g.m, ball(g.m, 0, '0.3'), { runs: 6, boundary: true }));
  assert.equal(E.summarize(plan.match, 0).runs, 12);
  assert.equal(E.summarize(plan.match, 1).target, 13);
  const chasing = plan.preview.innings.find((x) => x.i === 1);
  assert.equal(chasing.before.target, 9);
  assert.equal(chasing.after.target, 13);
  assert.deepEqual(chasing.batters, []); // nobody's own numbers changed in the chase
  assert.notEqual(plan.preview.result.before.text, plan.preview.result.after.text);
  assert.equal(plan.preview.result.after.text, 'Hamid need 9 runs from 8 balls');
  assert.deepEqual(plan.match.innings[1].events, g.m.innings[1].events);
});

test('a first innings that is now a ball short stays closed, and the preview says so', () => {
  const g = chase();
  const plan = good(edit(g.m, ball(g.m, 0, '1.2'), { extra: 'wd', runs: 0, boundary: false }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.complete, true);
  assert.equal(s.reason, 'end');
  assert.equal(s.overs, '1.5');
  assert.equal(s.runs, 5); // 8 - 4 + 1
  assert.deepEqual(plan.preview.closed, { inn: 0, overs: '1.5' });
  assert.equal(E.summarize(plan.match, 1).target, 6);
  assert.equal(E.nextStep(plan.match).kind, 'play');
});

test('a lower target the chase had already passed: the match is over, later balls are reported', () => {
  const g = chase(); // chase: 4 after 4 balls, target 9
  const plan = good(edit(g.m, ball(g.m, 0, '1.2'), { runs: 0, boundary: false })); // first innings 4: target 5
  assert.equal(E.summarize(plan.match, 1).target, 5);
  assert.equal(E.summarize(plan.match, 1).runs, 4);
  assert.equal(plan.preview.result.after.done, false);
  const g2 = chase();
  g2.seq([1, 1]); // chase 6 after 6 balls
  const won = good(edit(g2.m, ball(g2.m, 0, '1.2'), { runs: 0, boundary: false }));
  const s = E.summarize(won.match, 1);
  assert.equal(s.reason, 'target');
  assert.equal(s.runs, 5);
  assert.equal(won.preview.result.after.done, true);
  assert.match(won.preview.result.after.text, /Hamid won by 10 wickets/);
  assert.deepEqual(won.preview.dropped, [{ inn: 1, label: '0.6', chip: '1', t: 'ball' }]);
  assert.equal(won.match.innings[1].events.length, g2.m.innings[1].events.length - 1);
});

test('a finished match can be fixed: the result changes, or the match is on again', () => {
  const g = game({ overs: 1 }).open('A', 'B', 'X').seq([1, 1, 1, 1, 1, 1]);
  g.next().open('P', 'Q', 'A').seq([1, 1, 1, 1, 1, 0]);
  assert.equal(E.matchResult(g.m).text, 'Asad won by 1 run');
  // the last ball of the chase was a single: a tie
  const tie = good(edit(g.m, ball(g.m, 1, '0.6'), { runs: 1 }));
  assert.equal(tie.preview.result.before.text, 'Asad won by 1 run');
  assert.equal(tie.preview.result.after.text, 'Match tied');
  // a first-innings single was a dot: scores level; two of them: the chase had won with a ball to spare
  const level = good(edit(g.m, ball(g.m, 0, '0.1'), { runs: 0 }));
  assert.equal(E.matchResult(level.match).type, 'tie');
  const won = good(edit(level.match, ball(level.match, 0, '0.2'), { runs: 0 }));
  assert.equal(E.matchResult(won.match).winner, 1);
  assert.equal(won.preview.result.after.text, 'Hamid won by 10 wickets (1 ball left)');
  assert.deepEqual(won.preview.dropped, [{ inn: 1, label: '0.6', chip: '0', t: 'ball' }]);
  // a chase ball was a wide: one ball is still to be bowled
  const on = good(edit(g.m, ball(g.m, 1, '0.6'), { extra: 'wd' }));
  assert.equal(on.preview.result.before.done, true);
  assert.equal(on.preview.result.after.done, false);
  assert.equal(on.preview.result.after.text, 'Hamid need 1 run from 1 ball');
  // a result given by hand stays as it was given
  const byHand = E.setOverride(g.m, { type: 'noresult', winner: null, text: null });
  assert.equal(good(edit(byHand, ball(byHand, 1, '0.6'), { runs: 1 })).preview.result.after.text, 'No result');
});

test('a target typed by hand (rain) does not follow the first innings: the preview says so', () => {
  const g = chase();
  g.m = E.reviseTarget(g.m, 7, 2);
  const plan = good(edit(g.m, ball(g.m, 0, '0.3'), { runs: 6, boundary: true }));
  assert.equal(E.summarize(plan.match, 1).target, 7);
  assert.equal(plan.preview.handTarget, true);
});

test('rain-revised overs: the shorter innings still ends where it should', () => {
  const g = game({ overs: 5 }).open('A', 'B', 'X').seq([1, 0, 0, 0, 0, 0, 1, 1]);
  g.m = E.reduceOvers(g.m, 2);
  g.seq([1, 1, 1, 2]);
  assert.equal(g.sum().reason, 'overs');
  // a dot in the first over was a wide: the innings is one ball short, so it is open again
  const open = good(edit(g.m, ball(g.m, 0, '0.2'), { extra: 'wd' }));
  assert.equal(E.summarize(open.match, 0).complete, false);
  assert.equal(E.summarize(open.match, 0).ballsLeft, 1);
  assert.deepEqual(open.match.innings[0].revised, g.m.innings[0].revised);
  // an extra ball put in: the innings is full one ball earlier and the last ball is reported
  const full = good(F.planFix(g.m, fixOf(ball(g.m, 0, '0.2'), 'insert', { runs: 0 })));
  assert.equal(E.summarize(full.match, 0).overs, '2.0');
  assert.deepEqual(full.preview.dropped.map((d) => d.chip), ['2']);
  // and the chase gets the same overs, with the new target
  g.next().open('P', 'Q', 'A').seq([1, 1]);
  const t2 = good(edit(g.m, ball(g.m, 0, '0.1'), { runs: 3 }));
  assert.equal(E.summarize(t2.match, 1).target, E.summarize(g.m, 1).target + 2);
  assert.equal(E.summarize(t2.match, 1).limit, 2);
});

test('local rule, last man stands: the last batter bats on alone after a fix', () => {
  const g = game({ overs: 4, pps: 3, rules: { lastMan: true } }).open('A', 'B', 'X').seq([1, 'W', 1, 'W', 2, 2]);
  assert.equal(g.sum().alone, true);
  assert.equal(g.sum().runs, 6);
  // the second wicket never fell: two batters again, same runs
  const plan = good(edit(g.m, ball(g.m, 0, '0.4'), { wicket: null }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.alone, false);
  assert.equal(s.wickets, 1);
  assert.equal(s.runs, 6);
  // a third wicket while alone ends the innings and reports the last ball
  const out = good(edit(g.m, ball(g.m, 0, '0.5'), { wicket: { type: 'bowled', who: 'S' } }));
  assert.equal(E.summarize(out.match, 0).reason, 'allout');
  assert.equal(E.summarize(out.match, 0).wickets, 3);
  assert.deepEqual(out.preview.dropped.map((d) => d.label), ['0.6']);
  // nobody is at the other end to be run out
  assert.equal(edit(g.m, ball(g.m, 0, '0.5'), { wicket: { type: 'run out', who: 'N' } }).error.code, 'no_partner');
});

test('local rule, retire at N: a fix that takes a batter past the limit retires him and asks who came in', () => {
  const g = game({ overs: 4, rules: { retireAt: 10 } }).open('A', 'B', 'X').seq([4, 4, 1, 1, 0, 0, 2]);
  assert.equal(bat(g.sum(), 'A').status, 'batting');
  const b = ball(g.m, 0, '0.2');
  const ask = edit(g.m, b, { runs: 6, boundary: true });
  assert.equal(ask.ask.kind, 'batter');
  const plan = good(edit(g.m, b, { runs: 6, boundary: true }, {}, { [ask.ask.key]: { pick: { name: 'C' } } }));
  const s = E.summarize(plan.match, 0);
  assert.equal(bat(s, 'A').runs, 10);
  assert.equal(bat(s, 'A').how, 'retired (limit)');
  assert.ok(bat(s, 'C').balls > 0);
  assert.equal(s.wickets, 0);
  // and the other way: he never got to the limit, so the man who came in for him did not
  const g2 = game({ overs: 4, rules: { retireAt: 10 } }).open('A', 'B', 'X').seq([4, 6, 1, 1]);
  assert.equal(bat(g2.sum(), 'A').status, 'retired');
  const back = good(edit(g2.m, ball(g2.m, 0, '0.2'), { runs: 4, boundary: true }));
  const sb = E.summarize(back.match, 0);
  assert.equal(bat(sb, 'A').status, 'batting');
  assert.equal(bat(sb, 'N2'), undefined);
  assert.equal(sb.runs, g2.sum().runs - 2);
});

test('local rule, wide not bowled again: the over length follows the rule after a fix', () => {
  const g = game({ overs: 4, rules: { wideCounts: true } }).open('A', 'B', 'X').seq([1, 0, 2, 0, 0, 1, 0, 4]);
  const plan = good(edit(g.m, ball(g.m, 0, '0.2'), { extra: 'wd' }));
  const s = E.summarize(plan.match, 0);
  assert.equal(s.overs, '1.2'); // the wide used up its ball
  assert.equal(s.runs, g.sum().runs + 1);
  assert.equal(s.completedOvers[0].chips.length, 6);
  // first-ball-safe: a wicket put on a batter's first ball does not count, so nothing must be decided
  const g2 = game({ overs: 4, rules: { firstBallSafe: true } }).open('A', 'B', 'X').seq([0, 0]);
  assert.equal(edit(g2.m, ball(g2.m, 0, '0.1'), { wicket: { type: 'bowled', who: 'S' } }).error.code, 'same');
  const later = edit(g2.m, ball(g2.m, 0, '0.2'), { wicket: { type: 'bowled', who: 'S' } }); // his second ball: out
  assert.equal(later.ok, true);
  assert.equal(E.summarize(later.match, 0).wickets, 1);
  // most balls in an over
  const g3 = game({ overs: 4, rules: { maxOverBalls: 7 } }).open('A', 'B', 'X').seq([1, 0, 2, 0, 0, 1, 0, 4]);
  const capped = good(edit(g3.m, ball(g3.m, 0, '0.2'), { extra: 'wd' }));
  assert.equal(E.summarize(capped.match, 0).completedOvers[0].chips.length, 7);
});

test('a two-innings match: a fix in the first innings changes the lead, later innings stay', () => {
  const g = game({ format: 'Test', pps: 3 }).open('A', 'B', 'X').seq([4, 'W', 1, 'W']);
  g.next().open('P', 'Q', 'A').seq([1, 1, 'W', 2]);
  const plan = good(edit(g.m, ball(g.m, 0, '0.1'), { runs: 6, boundary: true }));
  assert.equal(E.summarize(plan.match, 0).runs, 7);
  assert.deepEqual(plan.match.innings[1].events, g.m.innings[1].events);
  assert.notEqual(plan.preview.result.before.text, plan.preview.result.after.text);
  assert.match(plan.preview.result.after.text, /trail by 3 runs/);
});

test('a fix made for another state of the match is refused', () => {
  const g = twoOvers();
  const b = ball(g.m, 0, '0.3');
  const moved = E.undo(E.undo(E.undo(E.undo(E.undo(E.undo(E.undo(E.undo(E.undo(E.undo(E.undo(g.m)))))))))));
  assert.equal(F.planFix(moved, fixOf(b, 'edit', { runs: 3 })).error.code, 'stale');
  assert.equal(F.planFix(g.m, { ...fixOf(b, 'edit', { runs: 3 }), at: 0 }).error.code, 'stale'); // not a ball
  assert.equal(F.planFix(g.m, { ...fixOf(b, 'edit', { runs: 3 }), inn: 3 }).error.code, 'stale');
  assert.equal(F.planFix(g.m, { ...fixOf(b, 'edit', { runs: 3 }), sig: '{}' }).error.code, 'stale');
  assert.equal(F.planFix(g.m, { ...fixOf(b, 'edit'), kind: 'explode' }).error.code, 'bad_ball');
});

// ---------- applying, noting, taking back ----------

test('applying a fix notes it; undoing it gives back the exact event lists', () => {
  const g = chase();
  const plan = good(edit(g.m, ball(g.m, 0, '0.3'), { runs: 6, boundary: true }));
  const fixed = F.applyFix(g.m, plan, '2026-12-25T10:30:00.000Z');
  assert.equal(E.summarize(fixed, 1).target, 13);
  assert.equal(fixed.fixes.length, 1);
  const n = F.fixNotes(fixed)[0];
  assert.deepEqual([n.inn, n.pos, n.kind, n.was, n.now, n.newest], [0, '0.3', 'edit', '2', '6', true]);
  assert.equal(F.undoBlock(fixed), '');
  const back = F.undoFix(fixed);
  assert.equal(back.ok, true);
  assert.deepEqual(norm(back.match), norm(g.m));
  assert.equal('fixes' in back.match, false);
  assert.notEqual(F.fixStamp(fixed), F.fixStamp(g.m));
  assert.equal(F.fixStamp(g.m), '');
  assert.equal(F.undoFix(g.m).code, 'none');
  // the saved match (JSON) undoes the same way
  assert.deepEqual(F.undoFix(JSON.parse(JSON.stringify(fixed))).match, JSON.parse(JSON.stringify(g.m)));
});

test('undo of a fix that moved many things: reflowed overs, dropped balls, a new player', () => {
  const g = twoOvers();
  const b = ball(g.m, 0, '0.3');
  const change = { wicket: { type: 'caught', who: 'S', fielder: { name: 'Keeper' } } };
  const key = edit(g.m, b, change).ask.key;
  const plan = good(edit(g.m, b, change, {}, { [key]: { pick: { name: 'C' } } }));
  const fixed = F.applyFix(g.m, plan);
  assert.ok(fixed.teams[0].players.some((p) => p.name === 'C'));
  assert.ok(fixed.teams[1].players.some((p) => p.name === 'Keeper'));
  const back = F.undoFix(fixed).match;
  assert.deepEqual(norm(back), norm(g.m)); // the two new players are gone again too
  // a fix in the first innings that cut the chase short
  const c = chase();
  c.seq([1, 1]);
  const won = F.applyFix(c.m, good(edit(c.m, ball(c.m, 0, '1.2'), { runs: 0, boundary: false })));
  assert.equal(Object.keys(won.fixes[0].undo.lists).length, 2);
  assert.deepEqual(norm(F.undoFix(won).match), norm(c.m));
});

test('balls scored after a fix stay when it is undone, if they still fit', () => {
  const g = twoOvers();
  const fixed = F.applyFix(g.m, good(edit(g.m, ball(g.m, 0, '0.3'), { runs: 0 })));
  const on = E.addEvent(E.addEvent(fixed, { t: 'bowler', pid: pidOf(fixed, 1, 'X') }), { t: 'ball', runs: 3 });
  const back = F.undoFix(on);
  assert.equal(back.ok, true);
  assert.equal(E.summarize(back.match, 0).runs, g.sum().runs + 3);
  assert.equal(back.match.innings[0].events.length, g.m.innings[0].events.length + 2);
  // an Undo that went back past the fixed ball: the fix cannot be taken back any more
  let cut = fixed;
  for (let k = 0; k < 11; k++) cut = E.undo(cut);
  assert.equal(F.undoFix(cut).code, 'changed');
  assert.equal(F.undoBlock(cut), 'changed');
  // the wide made the over longer; taking it back with one more ball scored would leave a ball with no bowler
  const g2 = twoOvers();
  const wide = F.applyFix(g2.m, good(edit(g2.m, ball(g2.m, 0, '0.2'), { extra: 'wd' })));
  const more = E.addEvent(wide, { t: 'ball', runs: 1 }); // the 6th ball of the second over
  assert.equal(E.summarize(more, 0).overs, '2.0');
  assert.equal(F.undoFix(more).code, 'moved');
});

test('fixes stack: each undo takes back the newest one', () => {
  const g = twoOvers();
  let m = g.m;
  const states = [m];
  for (const [label, runs] of [['0.1', 3], ['0.2', 2], ['1.1', 1]]) {
    m = F.applyFix(m, good(edit(m, ball(m, 0, label), { runs, boundary: false })));
    states.push(m);
  }
  assert.equal(m.fixes.length, 3);
  assert.deepEqual(F.fixNotes(m).map((n) => n.pos), ['1.1', '0.2', '0.1']);
  for (let k = 2; k >= 0; k--) {
    m = F.undoFix(m).match;
    assert.deepEqual(lists(m), lists(states[k]));
  }
  assert.equal('fixes' in m, false);
});

test('the list of corrections is bounded: 30 notes, undo for the newest 10', () => {
  const g = twoOvers();
  let m = g.m;
  for (let k = 0; k < 35; k++) m = F.applyFix(m, good(edit(m, ball(m, 0, '0.2'), { runs: (k % 3) + 1, boundary: false })));
  assert.equal(m.fixes.length, F.MAX_NOTES);
  assert.equal(m.fixes.filter((f) => f.undo).length, F.MAX_UNDO);
  assert.ok(m.fixes.slice(-F.MAX_UNDO).every((f) => f.undo));
  assert.ok(JSON.stringify(m.fixes).length < 20000);
  for (let k = 0; k < F.MAX_UNDO; k++) m = F.undoFix(m).match;
  assert.equal(F.undoFix(m).code, 'old');
  assert.equal(validRow({ id: 'abcd', state: m }), true);
});

test('corrections in English for the PDF', () => {
  const g = twoOvers();
  let m = F.applyFix(g.m, good(edit(g.m, ball(g.m, 0, '0.3'), { runs: 6, boundary: true })), '2026-12-25T10:30:00');
  m = F.applyFix(m, good(F.planFix(m, fixOf(ball(m, 0, '0.4'), 'delete'))), '2026-12-25T10:31:00');
  m = F.applyFix(m, good(F.planFix(m, fixOf(ball(m, 0, '0.4'), 'insert', { runs: 1 }))), '2026-12-25T10:32:00');
  m = F.applyFix(m, good(edit(m, ball(m, 0, '1.2'), {}, { bowler: { name: 'Z' }, swap: true })), 'not a time');
  assert.deepEqual(F.correctionsEnglish(m), [
    'Asad innings, ball 0.3: 2 changed to 6 at 10:30',
    'Asad innings, ball 0.4: ball removed (was 0) at 10:31',
    'Asad innings, ball 0.4: ball added (1) at 10:32',
    'Asad innings, ball 1.2: bowler Y changed to Z, batters swapped',
  ]);
  assert.deepEqual(F.correctionsEnglish(g.m), []);
});

test('match files: fixes are checked like everything else from a file', () => {
  const g = twoOvers();
  const m = F.applyFix(g.m, good(edit(g.m, ball(g.m, 0, '0.3'), { runs: 6, boundary: true })));
  const row = (state) => ({ id: 'abcd', state });
  assert.equal(validRow(row(m)), true);
  assert.equal(validRow(row(g.m)), true); // older files: no fixes
  const bad = (change) => { const c = JSON.parse(JSON.stringify(m)); change(c); return validRow(row(c)); };
  assert.equal(bad((c) => { c.fixes = 'x'; }), false);
  assert.equal(bad((c) => { c.fixes = Array.from({ length: 31 }, () => c.fixes[0]); }), false);
  assert.equal(bad((c) => { c.fixes[0].kind = 'evil'; }), false);
  assert.equal(bad((c) => { c.fixes[0].pos = 'x'.repeat(50); }), false);
  assert.equal(bad((c) => { c.fixes[0].inn = -1; }), false);
  assert.equal(bad((c) => { c.fixes[0].time = 5; }), false);
  assert.equal(bad((c) => { c.fixes[0].undo.lists[0].old = [{ t: 'bat', pid: '__proto__' }]; }), false);
  assert.equal(bad((c) => { c.fixes[0].undo.lists[0].from = -2; }), false);
  assert.equal(bad((c) => { c.fixes[0].undo.lists.x = c.fixes[0].undo.lists[0]; }), false);
  assert.equal(bad((c) => { c.fixes[0].undo.added = [[0, 'constructor']]; }), false);
  assert.equal(bad((c) => { c.fixes[0].undo = 7; }), false);
  assert.equal(bad((c) => { c.fixes[0].bowler = ['a']; }), false);
  assert.equal(bad((c) => { delete c.fixes[0].undo; }), true);
  // undo data from a file that does not belong to this match: refused or harmless, never a crash
  const odd = JSON.parse(JSON.stringify(m));
  odd.fixes[0].undo.lists[0] = { from: 900, n: 2, old: [], len: 5, mark: 'zz' };
  assert.equal(F.undoFix(odd).ok, false);
});

// ---------- everything that reads the match follows ----------

test('the voice says nothing for a fix or its undo; the live snapshot carries the corrected score', () => {
  const g = twoOvers();
  const fixed = F.applyFix(g.m, good(edit(g.m, ball(g.m, 0, '0.3'), { runs: 6, boundary: true })));
  assert.equal(matchLine(g.m, fixed, 'en'), '');
  assert.equal(matchLine(fixed, F.undoFix(fixed).match, 'en'), '');
  // an inserted ball makes the list one longer, like a new ball: still nothing
  const part = game({ overs: 4 }).open('A', 'B', 'X').seq([1, 0, 2]);
  const ins = F.applyFix(part.m, good(F.planFix(part.m, fixOf(ball(part.m, 0, '0.3'), 'insert', { runs: 4, boundary: true }))));
  assert.equal(ins.innings[0].events.length, part.m.innings[0].events.length + 1);
  assert.equal(matchLine(part.m, ins, 'en'), '');
  assert.equal(matchLine(part.m, ins, 'hi'), '');
  // a fix that ends the match: the scorer reads it on the screen, the phone stays quiet
  const c = chase();
  c.seq([1, 1]);
  const won = F.applyFix(c.m, good(edit(c.m, ball(c.m, 0, '1.2'), { runs: 0, boundary: false })));
  assert.equal(matchLine(c.m, won, 'en'), '');
  // the next real ball is spoken as always
  const next = E.addEvent(E.addEvent(fixed, { t: 'bowler', pid: pidOf(fixed, 1, 'X') }), { t: 'ball', runs: 4, boundary: 4 });
  assert.notEqual(matchLine(E.addEvent(fixed, { t: 'bowler', pid: pidOf(fixed, 1, 'X') }), next, 'en'), '');
  const snap = buildSnapshot(fixed);
  assert.equal(JSON.stringify(snap).includes('fixes'), false);
  assert.equal(JSON.stringify(snap).includes(`${E.summarize(fixed, 0).runs}`), true);
});

// ---------- property checks ----------

// a small seeded random number maker, so a failure can be run again
function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

// plays a whole match the way the app does: every question (batter, bowler) is answered at once
function randomMatch(seed, cfg = {}) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const g = game({ overs: 3, pps: 5, maxBowlerOvers: 2, ...cfg });
  const bowlers = ['X', 'Y', 'Z', 'V'];
  let n = 0;
  const play = () => {
    for (let guard = 0; guard < 400; guard++) {
      const s = g.sum();
      if (s.complete) return;
      if (s.needs === 'open') { g.open(`B${n++}`, `B${n++}`, pick(bowlers)); continue; }
      if (s.needs === 'batter') {
        const back = s.available.filter((p) => s.batters.some((b) => b.pid === p.pid));
        if (back.length && r() < 0.5) g.ev({ t: 'bat', pid: back[0].pid }); else g.batter(`B${n++}`);
        continue;
      }
      if (s.needs === 'bowler') { g.bowler(pick(s.bowlerOptions.filter((p) => !p.blocked && bowlers.includes(p.name)).map((p) => p.name).concat(bowlers.filter((b) => !s.bowlerOptions.some((p) => p.name === b))))); continue; }
      const x = r();
      if (x < 0.45) { const runs = pick([0, 0, 0, 1, 1, 2, 3, 4, 6]); g.ball(runs, runs && r() < 0.3 ? { shot: { a: Math.floor(r() * 360), d: 0.5 } } : {}); }
      else if (x < 0.53) g.ball(pick([0, 0, 1, 4]), { extra: 'wd', boundary: undefined });
      else if (x < 0.6) g.ball(pick([0, 1, 4]), { extra: 'nb', nbOff: pick(['bat', 'b', 'lb']) });
      else if (x < 0.66) g.ball(pick([1, 2]), { extra: pick(['b', 'lb']) });
      else if (x < 0.76) {
        const type = s.freeHit ? 'run out' : pick(['bowled', 'caught', 'lbw', 'run out', 'stumped']);
        const who = type === 'run out' && s.nonStriker && r() < 0.5 ? s.nonStriker : s.striker;
        g.ev({ t: 'ball', runs: type === 'run out' ? pick([0, 1]) : 0, wicket: { type, out: who, fielder: type === 'caught' || type === 'stumped' ? s.fieldingPlayers[0].pid : null, crossed: type === 'caught' && r() < 0.3 } });
      } else if (x < 0.8) g.ev({ t: 'swap' });
      else if (x < 0.83) g.ev({ t: 'pen', runs: 5 });
      else if (x < 0.86 && s.striker) g.ev({ t: 'retire', pid: r() < 0.5 || !s.nonStriker ? s.striker : s.nonStriker, hurt: r() < 0.7 });
      else if (x < 0.88) g.ev({ t: 'bowler', pid: s.fieldingPlayers[0].pid }); // a change in the middle of the over
      else g.ball(pick([0, 1, 2]));
    }
  };
  play();
  if (g.sum().complete && E.nextStep(g.m).kind === 'next') { g.next(); n = 20; play(); }
  return g.m;
}

const RULE_SETS = [
  {}, { rules: { lastMan: true } }, { rules: { retireAt: 8, retireBack: true } }, { rules: { retireAt: 6 } },
  { rules: { wideCounts: true, nbCounts: true } }, { rules: { maxOverBalls: 7 } }, { rules: { firstBallSafe: true } }, { freeHit: false },
  { rules: { lastMan: true, retireAt: 7, retireBack: true, wideCounts: true, maxOverBalls: 8, firstBallSafe: true } },
];

test('property: replaying an innings with nothing changed gives the very same events', () => {
  let balls = 0;
  for (let seed = 1; seed <= 90; seed++) {
    const m = randomMatch(seed, RULE_SETS[seed % RULE_SETS.length]);
    m.innings.forEach((_, i) => {
      const again = F.reflow(m, i);
      assert.deepEqual(again.innings[i].events, m.innings[i].events, `seed ${seed} innings ${i}`);
      assert.deepEqual(sums(again), sums(m), `seed ${seed} innings ${i}`);
      balls += F.inningsBalls(m, i).length;
    });
  }
  assert.ok(balls > 1500, `only ${balls} balls were played`);
});

test('property: an edit that changes nothing is refused as "same" and leaves every innings identical', () => {
  for (let seed = 1; seed <= 45; seed++) {
    const m = randomMatch(seed, RULE_SETS[seed % RULE_SETS.length]);
    const before = JSON.stringify(sums(m));
    m.innings.forEach((_, i) => {
      for (const b of F.inningsBalls(m, i)) {
        const plan = F.planFix(m, fixOf(b, 'edit'));
        assert.equal(plan.ok, false, `seed ${seed} innings ${i} ball ${b.label} at ${b.at}: ${JSON.stringify(plan.preview?.innings)}`);
        assert.equal(plan.error.code, 'same', `seed ${seed} innings ${i} ball ${b.label}`);
      }
    });
    assert.equal(JSON.stringify(sums(m)), before);
  }
});

test('property: any accepted fix replays cleanly, and its undo gives back the exact match', () => {
  let accepted = 0;
  let refused = 0;
  const why = {};
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed * 7919);
    const m = randomMatch(seed, RULE_SETS[seed % RULE_SETS.length]);
    m.innings.forEach((_, i) => {
      const all = F.inningsBalls(m, i);
      if (!all.length) return;
      for (let tries = 0; tries < 6; tries++) {
        const b = all[Math.floor(r() * all.length)];
        const kind = ['edit', 'edit', 'edit', 'delete', 'insert'][Math.floor(r() * 5)];
        const change = [{ runs: 4, boundary: true }, { runs: 1, boundary: false }, { extra: 'wd', runs: 0, boundary: false }, { extra: '', runs: 0, boundary: false, wicket: null },
          { wicket: { type: 'run out', who: 'S', fielder: null } }, { wicket: null }, { extra: 'nb', nbOff: 'bat' }][Math.floor(r() * 7)];
        const fix = fixOf(b, kind, kind === 'delete' ? {} : change, kind === 'edit' && r() < 0.2 ? { swap: true } : {});
        let plan = F.planFix(m, fix);
        const answers = {};
        for (let q = 0; q < 12 && plan.ok && plan.ask; q++) {
          answers[plan.ask.key] = { pick: plan.ask.kind === 'batter' ? { name: `New${q}` } : { pid: (plan.ask.options.find((o) => !o.blocked) || plan.ask.options[0]).pid }, swap: r() < 0.3 };
          plan = F.planFix(m, fix, answers);
        }
        if (!plan.ok || !plan.match) { refused += 1; why[plan.error?.code || 'ask'] = (why[plan.error?.code || 'ask'] || 0) + 1; continue; }
        accepted += 1;
        const fixed = F.applyFix(m, plan);
        // every event of the fixed match is used by the replay: no ball by a batter who is not in,
        // nothing after the end of an innings
        fixed.innings.forEach((x, k) => {
          const tr = [];
          E.summarize(fixed, k, tr);
          assert.equal(tr.length, x.events.length, `seed ${seed} innings ${k}: an event of the fixed match is not used`);
          if (k < fixed.innings.length - 1) assert.equal(E.summarize(fixed, k).complete, true, `seed ${seed}: an earlier innings is left open`);
        });
        // nothing was lost quietly: balls after + balls reported = balls before (+1 / -1)
        const count = (mm) => mm.innings.reduce((s, _, k) => s + F.inningsBalls(mm, k).length, 0);
        assert.equal(count(fixed) + plan.preview.dropped.filter((d) => d.t === 'ball').length, count(m) + (kind === 'insert' ? 1 : kind === 'delete' ? -1 : 0), `seed ${seed} innings ${i} ball ${b.label} ${kind}`);
        assert.equal(validRow({ id: 'abcd', state: JSON.parse(JSON.stringify(fixed)) }), true);
        const back = F.undoFix(fixed);
        assert.equal(back.ok, true);
        assert.deepEqual(norm(back.match), norm(m), `seed ${seed} innings ${i} ball ${b.label} ${kind}`);
      }
    });
  }
  if (process.env.FX_TALLY) console.log('TALLY', accepted, refused, JSON.stringify(why));
  assert.ok(accepted > 250, `only ${accepted} fixes were accepted (${refused} refused)`);
});
