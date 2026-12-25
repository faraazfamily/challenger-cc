// Local rules for street / club cricket (src/localrules.js, enforced in src/engine.js).
// Each rule alone, sensible pairs, Undo, a rain-shortened chase, and everything that reads
// summarize(): voice, win bar, live snapshot, charts, story, wagon wheel, PDF, match files.
// Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import * as L from '../src/localrules.js';
import * as H from '../src/handover.js';
import { liveSnapshot } from '../src/livesnap.js';
import { matchLine } from '../src/voice.js';
import { chaseInputs, winSplit } from '../src/winprob.js';
import { inningsChart, matchCharts } from '../src/charts.js';
import { buildStory } from '../src/story.js';
import { inningsShots, withShot } from '../src/wagon.js';
import { milestones } from '../src/milestones.js';
import { game } from './_game.js';

const names = (g) => ({ striker: g.sum().batters.find((b) => b.pid === g.sum().striker)?.name ?? null, non: g.sum().batters.find((b) => b.pid === g.sum().nonStriker)?.name ?? null });
const bat = (g, name) => g.sum().batters.find((b) => b.name === name);
const bowl = (g, name) => g.sum().bowlers.find((b) => b.name === name);
const wd = (g, runs = 0) => g.ball(runs, { extra: 'wd', boundary: undefined });
const nb = (g, runs = 0) => g.ball(runs, { extra: 'nb', nbOff: 'bat' });
const runOut = (g, who, runs = 0) => g.ev({ t: 'ball', runs, wicket: { type: 'run out', out: g.sum().batters.find((b) => b.name === who).pid, fielder: null } });
// the same play on the team list of another state (Undo leaves a typed-in player in the list)
const sumWith = (m, teams, i = 0) => E.summarize({ ...m, teams }, i);
const ALL = { lastMan: true, retireAt: 10, retireBack: true, wideCounts: true, nbCounts: true, maxOverBalls: 8, firstBallSafe: true };

// ---------------------------------------------------------------- the rules themselves
test('no rules: cleanRules gives every rule off, whatever it is handed', () => {
  for (const raw of [undefined, null, [], 'yes', 7, {}]) assert.deepEqual(L.cleanRules(raw), L.NO_RULES);
  assert.deepEqual(L.cleanRules({ lastMan: 'true', retireAt: '30', maxOverBalls: 5, wideCounts: 1 }), L.NO_RULES);
  assert.deepEqual(L.cleanRules({ retireBack: true }), L.NO_RULES, 'coming back means nothing without a limit');
  assert.equal(L.cleanRules({ maxOverBalls: 6 }, 8).maxOverBalls, 0, 'an over cannot be capped below its own length');
  assert.equal(L.cleanRules({ retireAt: 30.5 }).retireAt, 0);
  assert.deepEqual(L.cleanRules(ALL), ALL);
});

test('a normal match lists no local rule; switching the free hit off is one', () => {
  assert.deepEqual(L.activeRules(E.defaultConfig('T20')), []);
  assert.deepEqual(L.rulesEnglish({ ...E.defaultConfig('T20'), freeHit: false }), ['No free hit']);
  assert.deepEqual(L.activeRules({ ...E.defaultConfig('T20'), rules: ALL }).map((r) => r.key), ['lastMan', 'retireBack', 'wideCounts', 'nbCounts', 'maxOverBalls', 'firstBallSafe']);
  assert.deepEqual(L.rulesEnglish({ freeHit: true, rules: { retireAt: 30, maxOverBalls: 8 } }), ['Retire at 30 runs', 'At most 8 balls an over']);
});

// ---------------------------------------------------------------- 1. last man stands
test('last man stands: the last batter bats on alone and the innings ends when ALL are out', () => {
  const g = game({ pps: 3, overs: 5, rules: { lastMan: true } }).open('A', 'B', 'X');
  g.out(); g.batter('C'); // A out, C in on strike
  g.out(); // C out: only B is left
  let s = g.sum();
  assert.equal(s.wickets, 2);
  assert.equal(s.complete, false);
  assert.equal(s.needs, null, 'nobody to wait for: he bats alone');
  assert.equal(s.alone, true);
  assert.deepEqual(names(g), { striker: 'B', non: null });
  assert.equal(s.wicketsMax, 3);

  g.ball(1); assert.deepEqual(names(g), { striker: 'B', non: null }, 'odd runs: no change of strike');
  g.ball(3); g.ball(2); g.ball(4);
  s = g.sum();
  assert.equal(s.completedOvers.length, 1);
  assert.deepEqual(names(g), { striker: 'B', non: null }, 'end of the over: he still faces');
  assert.equal(s.needs, 'bowler');
  g.bowler('Y').ev({ t: 'swap' });
  assert.deepEqual(names(g), { striker: 'B', non: null }, 'Swap does nothing with one batter');
  g.ball(6);
  assert.equal(bat(g, 'B').runs, 16);
  g.out();
  s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.reason, 'allout');
  assert.equal(s.wickets, 3);
  assert.equal(s.runs, 16);
  assert.equal(s.batters.every((b) => b.status === 'out'), true);
});

test('without the rule the same side is all out one wicket earlier', () => {
  const g = game({ pps: 3, overs: 5 }).open('A', 'B', 'X');
  g.out(); g.batter('C'); g.out();
  assert.equal(g.sum().complete, true);
  assert.equal(g.sum().wickets, 2);
  assert.equal(g.sum().wicketsMax, 2);
  assert.equal(g.sum().alone, false);
});

test('last man stands: a wicket on the last ball of an over leaves the other batter facing', () => {
  const g = game({ pps: 3, overs: 5, rules: { lastMan: true } }).open('A', 'B', 'X');
  g.out(); g.batter('C');
  g.seq([0, 0, 0, 0]); // C faces; B at the other end
  g.out(); // 6th ball: C out, over ends
  assert.equal(g.sum().completedOvers.length, 1);
  assert.deepEqual(names(g), { striker: 'B', non: null });
  g.bowler('Y').ball(1).ball(1);
  assert.equal(bat(g, 'B').runs, 2);
  assert.equal(bat(g, 'B').balls, 2);
});

test('last man stands: the lone batter can be run out with the run counted, and Undo brings the pair back', () => {
  const g = game({ pps: 3, overs: 5, rules: { lastMan: true } }).open('A', 'B', 'X');
  g.out(); g.batter('C'); g.ball(1); // B on strike
  const pair = g.m;
  runOut(g, 'C'); // the non-striker is out: B alone
  assert.equal(g.sum().alone, true);
  const lone = g.m;
  runOut(g, 'B', 1);
  assert.equal(g.sum().complete, true);
  assert.equal(g.sum().wickets, 3);
  assert.equal(g.sum().runs, 2);
  g.m = E.undo(g.m);
  assert.deepEqual(E.summarize(g.m, 0), sumWith(lone, g.m.teams));
  g.m = E.undo(g.m);
  assert.deepEqual(E.summarize(g.m, 0), sumWith(pair, g.m.teams));
  assert.equal(g.sum().alone, false);
});

test('last man stands: a chase is won by every wicket still standing', () => {
  const g = game({ pps: 3, overs: 2, rules: { lastMan: true } }).open('A', 'B', 'X');
  g.seq([1, 1, 1, 0, 0, 0]).bowler('Y').seq([0, 0, 0, 0, 0, 0]); // 3
  g.next().open('P', 'Q', 'A');
  g.out(); g.batter('R'); g.out(); // two down, Q alone
  assert.equal(g.sum().alone, true);
  const before = chaseInputs(g.m, E.summarize);
  assert.equal(before.wickets, 1);
  assert.equal(before.wicketsTotal, 3);
  assert.equal(winSplit(before).decided, false, 'one wicket in hand: the match is still open');
  g.ball(4);
  const res = E.matchResult(g.m);
  assert.equal(res.winner, 1);
  assert.match(res.text, /won by 1 wicket/);
  assert.equal(liveSnapshot(g.m).result.n, 1);
  assert.equal(winSplit(chaseInputs(g.m, E.summarize)).chasing, 100);
});

// ---------------------------------------------------------------- 2. retire at N runs
test('retire at N: the batter goes off not out after the ball that takes him there', () => {
  const g = game({ pps: 4, overs: 5, rules: { retireAt: 10 } }).open('A', 'B', 'X');
  g.ball(4).ball(4);
  assert.equal(g.sum().needs, null);
  g.ball(2);
  let s = g.sum();
  assert.equal(bat(g, 'A').status, 'retired');
  assert.equal(bat(g, 'A').how, 'retired (limit)');
  assert.equal(bat(g, 'A').runs, 10);
  assert.equal(s.wickets, 0);
  assert.equal(s.fow.length, 0);
  assert.equal(s.needs, 'batter', 'the app asks for the next batter');
  assert.equal(s.available.some((p) => p.name === 'A'), false, 'he is not offered again');
  const stuck = g.m;
  g.batter('A'); // typed by name: not allowed back
  assert.deepEqual(E.summarize(g.m, 0).needs, 'batter');
  g.m = stuck;
  g.batter('C');
  s = g.sum();
  assert.deepEqual(names(g), { striker: 'C', non: 'B' }, 'the new batter takes his end');
  assert.equal(s.partnerships.length, 1);
  assert.equal(s.partnerships[0].runs, 10);
  g.ball(1);
  assert.equal(g.sum().runs, 11);
});

test('retire at N: a six that passes the limit retires him too, and Undo puts him back at the crease', () => {
  const g = game({ pps: 4, overs: 5, rules: { retireAt: 10 } }).open('A', 'B', 'X');
  g.ball(4).ball(4);
  const before = g.m;
  g.ball(6).batter('C');
  assert.equal(bat(g, 'A').runs, 14);
  assert.equal(bat(g, 'A').status, 'retired');
  g.m = E.undo(g.m); // takes the new batter and the ball away together
  assert.deepEqual(g.m.innings[0].events, before.innings[0].events);
  assert.deepEqual(E.summarize(g.m, 0), sumWith(before, g.m.teams));
  assert.equal(bat(g, 'A').status, 'batting');
});

test('retire at N: the ball that ends the innings retires nobody', () => {
  const g = game({ pps: 4, overs: 1, rules: { retireAt: 10 } }).open('A', 'B', 'X');
  g.seq([0, 0, 0, 2, 2, 6]);
  assert.equal(g.sum().complete, true);
  assert.equal(g.sum().reason, 'overs');
  assert.equal(bat(g, 'A').status, 'batting', 'not out, not retired');
  g.next().open('P', 'Q', 'A');
  g.ball(6).ball(4).ball(1); // 11 = target reached by P on 10+... P has 10 after two balls
  assert.equal(E.summarize(g.m, 1).batters.find((b) => b.name === 'P').status, 'retired', 'two balls in he was at the limit');
});

test('retire at N: reaching the target on the limit ball leaves him not out', () => {
  const g = game({ pps: 4, overs: 1, rules: { retireAt: 10 } }).open('A', 'B', 'X');
  g.seq([1, 1, 1, 1, 1, 4]); // 9
  g.next().open('P', 'Q', 'A');
  g.ball(4).ball(6);
  const s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.reason, 'target');
  assert.equal(s.batters[0].status, 'batting');
});

test('retire at N, no coming back: with nobody left to come in the innings is over', () => {
  const g = game({ pps: 3, overs: 5, rules: { retireAt: 10 } }).open('A', 'B', 'X');
  g.ball(4).ball(6).batter('C'); // A retired on 10, C in
  g.out(); // C out: B alone, A may not come back
  const s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.reason, 'allout');
  assert.equal(s.wickets, 1);
  assert.equal(bat(g, 'A').how, 'retired (limit)');
});

test('retire at N: the last pair is not broken up when nobody could take his place', () => {
  const g = game({ pps: 3, overs: 5, rules: { retireAt: 10 } }).open('A', 'B', 'X');
  g.out(); g.batter('C'); // A out; C and B are the last pair
  g.ball(4).ball(6).ball(2);
  assert.equal(bat(g, 'C').status, 'batting');
  assert.equal(bat(g, 'C').runs, 12);
  assert.equal(g.sum().needs, null);
});

test('retire at N with coming back: retired batters return in the order they went, and bat on with no limit', () => {
  const g = game({ pps: 4, overs: 10, rules: { retireAt: 10, retireBack: true } }).open('A', 'B', 'X');
  g.ball(4).ball(6).batter('C'); // A off on 10; C on strike
  g.ball(1); // B on strike
  g.ball(6).ball(4).batter('D'); // B off on 10; D on strike
  g.ball(0); // sixth ball: over, C faces the next one
  let s = g.sum();
  assert.equal(s.needs, 'bowler');
  g.bowler('Y');
  assert.deepEqual(s.available.map((p) => p.name), ['A'], 'nobody new is left: A is next in, B waits behind him');
  assert.deepEqual(names(g), { striker: 'C', non: 'D' });
  g.out(); // C out
  s = g.sum();
  assert.equal(s.needs, 'batter');
  assert.deepEqual(s.available.map((p) => p.name), ['A'], 'first off, first back');
  const here = g.m;
  g.batter('B');
  assert.equal(g.sum().needs, 'batter', 'B has to wait for his turn');
  g.m = here;
  g.batter('A');
  assert.equal(bat(g, 'A').status, 'batting');
  assert.equal(bat(g, 'A').how, '');
  g.ball(6).ball(6);
  assert.equal(bat(g, 'A').runs, 22);
  assert.equal(bat(g, 'A').status, 'batting', 'no second retirement');
  g.out(); // A out: wicket 2
  assert.deepEqual(g.sum().available.map((p) => p.name), ['B']);
  g.batter('B');
  g.out(); // B out: wicket 3 of 3
  s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.wickets, 3);
  assert.equal(s.batters.reduce((n, b) => n + b.runs, 0) + s.extrasTotal, s.runs);
});

test('retire at N: a batter retired hurt may still come back at any time', () => {
  const g = game({ pps: 4, overs: 5, rules: { retireAt: 10 } }).open('A', 'B', 'X');
  g.retire('A', true).batter('C');
  g.ball(4).ball(6); // C off at the limit
  assert.deepEqual(g.sum().available.map((p) => p.name), ['A']);
  g.batter('A');
  assert.equal(bat(g, 'A').status, 'batting');
  assert.equal(g.sum().needs, null);
});

// ---------------------------------------------------------------- 3. wide / no-ball not bowled again
test('wide not bowled again: the run is given and the ball counts in the over', () => {
  const g = game({ overs: 3, rules: { wideCounts: true } }).open('A', 'B', 'X');
  g.ball(1); wd(g); g.ball(0).ball(0).ball(0);
  assert.equal(g.sum().overs, '0.5');
  assert.equal(g.sum().completedOvers.length, 0);
  g.ball(0);
  const s = g.sum();
  assert.equal(s.completedOvers.length, 1, 'six deliveries, one of them a wide');
  assert.equal(s.overs, '1.0');
  assert.equal(s.runs, 2);
  assert.equal(s.extras.wd, 1);
  assert.equal(bowl(g, 'X').overs, '1.0');
  assert.equal(bowl(g, 'X').wd, 1);
  assert.equal(bowl(g, 'X').runs, 2);
  assert.equal(bowl(g, 'X').maidens, 0);
  assert.equal(bat(g, 'A').balls + bat(g, 'B').balls, 5, 'a wide is still not a ball faced');
  assert.equal(s.completedOvers[0].chips.length, 6);
});

test('wide not bowled again: a no-ball still is, unless its own switch is on', () => {
  const g = game({ overs: 3, rules: { wideCounts: true } }).open('A', 'B', 'X');
  nb(g);
  assert.equal(g.sum().overs, '0.0');
  assert.equal(g.sum().freeHit, true, 'the free hit is a separate switch');
  const h = game({ overs: 3, rules: { nbCounts: true } }).open('A', 'B', 'X');
  nb(h, 4);
  assert.equal(h.sum().overs, '0.1');
  assert.equal(h.sum().runs, 5);
  assert.equal(h.sum().freeHit, true);
  wd(h);
  assert.equal(h.sum().overs, '0.1', 'wides are bowled again in this match');
});

test('not bowled again does not apply in the last over of the innings', () => {
  const g = game({ overs: 2, rules: { wideCounts: true, nbCounts: true } }).open('A', 'B', 'X');
  wd(g); nb(g); g.seq([0, 0, 0, 0]);
  assert.equal(g.sum().overs, '1.0');
  g.bowler('Y');
  wd(g); nb(g);
  assert.equal(g.sum().overs, '1.0', 'last over: both are bowled again');
  g.seq([0, 0, 0, 0, 0, 0]);
  const s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.overs, '2.0');
  assert.equal(s.completedOvers[1].chips.length, 8);
  assert.equal(s.runs, 4);
});

test('not bowled again in a rain-shortened chase: the last over is the last of the NEW overs', () => {
  const g = game({ overs: 4, rules: { wideCounts: true } }).open('A', 'B', 'X');
  g.seq(Array(24).fill(1)); // 24
  g.next().open('P', 'Q', 'A');
  wd(g); g.seq([0, 0, 0, 0, 0]); // over 1: the wide counted
  assert.equal(g.sum().overs, '1.0');
  g.m = E.reviseTarget(g.m, E.suggestTarget(g.m, 2), 2); // rain: 2 overs, 13 to win
  assert.equal(g.sum().target, 13);
  assert.equal(g.sum().ballsLeft, 6);
  g.bowler('B');
  wd(g);
  assert.equal(g.sum().overs, '1.0', 'now the last over: the wide is bowled again');
  assert.equal(g.sum().ballsLeft, 6);
  g.seq([1, 1, 1, 1, 1, 1]);
  const s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.runs, 8);
  assert.match(E.matchResult(g.m).text, /Asad won by 4 runs/);
});

// ---------------------------------------------------------------- 4. no free hit
test('no free hit after a no-ball when the switch is off', () => {
  const g = game({ overs: 2, freeHit: false }).open('A', 'B', 'X');
  nb(g);
  assert.equal(g.sum().freeHit, false);
  assert.equal(liveSnapshot(g.m).now.free_hit, false);
  assert.deepEqual(liveSnapshot(g.m).rules, ['No free hit']);
  const h = game({ overs: 2 }).open('A', 'B', 'X');
  nb(h);
  assert.equal(h.sum().freeHit, true);
});

// ---------------------------------------------------------------- 5. most balls in an over
test('most balls in an over: the over ends after N deliveries and still counts as one over', () => {
  const g = game({ overs: 2, rules: { maxOverBalls: 8 } }).open('A', 'B', 'X');
  wd(g); wd(g); nb(g); g.ball(1).ball(0).ball(0).ball(0);
  assert.equal(g.sum().overs, '0.4');
  assert.equal(g.sum().completedOvers.length, 0);
  const before = g.m;
  g.ball(2); // the 8th delivery, only the 5th legal ball
  let s = g.sum();
  assert.equal(s.completedOvers.length, 1);
  assert.equal(s.overs, '1.0', 'never "0.5" with the over finished');
  assert.equal(s.legal, 6);
  assert.equal(s.ballsLeft, 6);
  assert.equal(s.needs, 'bowler');
  assert.equal(s.runs, 6);
  assert.equal(s.completedOvers[0].runs, 6);
  assert.equal(s.completedOvers[0].chips.length, 8);
  assert.equal(bowl(g, 'X').overs, '1.0');
  assert.equal(bat(g, 'A').balls + bat(g, 'B').balls, 6, 'the batters faced 5 legal balls and the no-ball');
  assert.deepEqual(names(g), { striker: 'A', non: 'B' }, 'ends change at the end of the over (A took a single, B ran 2)');
  g.m = E.undo(g.m);
  assert.deepEqual(E.summarize(g.m, 0), sumWith(before, g.m.teams));
  g.ball(2).bowler('Y').seq([1, 1, 1, 1, 1, 1]);
  s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.reason, 'overs');
  assert.equal(s.overs, '2.0');
  assert.equal(s.runs, 12);
});

test('most balls in an over: an over of six fair balls is untouched, and the bowler limit still counts overs', () => {
  const g = game({ overs: 3, maxBowlerOvers: 1, rules: { maxOverBalls: 7 } }).open('A', 'B', 'X');
  g.seq([0, 0, 0, 0, 0, 0]);
  assert.equal(bowl(g, 'X').maidens, 1);
  g.bowler('Y');
  for (let k = 0; k < 7; k++) wd(g); // seven wides: the over is gone
  const s = g.sum();
  assert.equal(s.completedOvers.length, 2);
  assert.equal(s.overs, '2.0');
  assert.equal(s.runs, 7);
  assert.equal(bowl(g, 'Y').overs, '1.0');
  assert.equal(s.bowlerOptions.find((p) => p.name === 'Y').blocked, 'bowled the last over');
  assert.equal(s.bowlerOptions.find((p) => p.name === 'X').blocked, 'quota finished');
});

// ---------------------------------------------------------------- 6. first-ball out does not count
test('first ball: a batter is not out on the first ball faced; the ball counts with no run', () => {
  const g = game({ overs: 2, rules: { firstBallSafe: true } }).open('A', 'B', 'X');
  g.out('bowled');
  let s = g.sum();
  assert.equal(s.wickets, 0);
  assert.equal(s.overs, '0.1');
  assert.equal(bat(g, 'A').status, 'batting');
  assert.equal(bat(g, 'A').balls, 1);
  assert.equal(bowl(g, 'X').wk, 0);
  assert.equal(bowl(g, 'X').dots, 1);
  assert.deepEqual(s.currentChips, [{ t: 'dot', label: '•' }]);
  assert.equal(s.needs, null);
  g.out('bowled'); // his second ball
  s = g.sum();
  assert.equal(s.wickets, 1);
  assert.equal(bat(g, 'A').status, 'out');
  assert.equal(bowl(g, 'X').wk, 1);
});

test('first ball: a run-out with runs gives no run and no change of ends; the other batter is not protected', () => {
  const g = game({ overs: 2, rules: { firstBallSafe: true } }).open('A', 'B', 'X');
  runOut(g, 'A', 1);
  assert.equal(g.sum().runs, 0);
  assert.equal(g.sum().wickets, 0);
  assert.deepEqual(names(g), { striker: 'A', non: 'B' });
  const h = game({ overs: 2, rules: { firstBallSafe: true } }).open('A', 'B', 'X');
  runOut(h, 'B', 1); // the non-striker is out on A's first ball: that stands
  assert.equal(h.sum().wickets, 1);
  assert.equal(h.sum().runs, 1);
  assert.equal(bat(h, 'B').status, 'out');
});

test('first ball: every new batter gets it once, and a wide is not a ball faced', () => {
  const g = game({ overs: 3, rules: { firstBallSafe: true } }).open('A', 'B', 'X');
  g.ball(0);
  g.out(); g.batter('C');
  g.out('bowled'); // C's first ball
  assert.equal(g.sum().wickets, 1);
  assert.equal(bat(g, 'C').status, 'batting');
  g.out('bowled');
  assert.equal(g.sum().wickets, 2);
  g.batter('D');
  g.ev({ t: 'ball', runs: 0, extra: 'wd', wicket: { type: 'stumped', out: null, fielder: null } });
  assert.equal(g.sum().wickets, 2, 'stumped off a wide before facing a ball: not out');
  assert.equal(g.sum().extras.wd, 1);
  assert.equal(bat(g, 'D').balls, 0);
});

// ---------------------------------------------------------------- combinations
test('1 + 2: retired batters come back before the last man is left alone', () => {
  const g = game({ pps: 3, overs: 10, rules: { lastMan: true, retireAt: 10, retireBack: true } }).open('A', 'B', 'X');
  g.ball(4).ball(6).batter('C'); // A off on 10
  g.out(); // C out (wicket 1): A comes back, B is not alone
  let s = g.sum();
  assert.equal(s.alone, false);
  assert.equal(s.needs, 'batter');
  assert.deepEqual(s.available.map((p) => p.name), ['A']);
  g.batter('A');
  g.out(); // A out (wicket 2): now B is the last man
  s = g.sum();
  assert.equal(s.alone, true);
  assert.equal(s.needs, null);
  g.ball(1).ball(1);
  g.seq([6, 6]); // past the limit, alone: he stays
  assert.equal(bat(g, 'B').runs, 14);
  assert.equal(bat(g, 'B').status, 'batting');
  g.bowler('Y').out();
  s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.wickets, 3);
  assert.equal(s.runs, 24);
});

test('1 + 2 without coming back: the batter left at the crease bats alone, the retired ones stay off', () => {
  const g = game({ pps: 3, overs: 10, rules: { lastMan: true, retireAt: 10 } }).open('A', 'B', 'X');
  g.ball(4).ball(6).batter('C');
  g.out(); // C out, A may not return: B alone with only one wicket down
  let s = g.sum();
  assert.equal(s.complete, false);
  assert.equal(s.alone, true);
  assert.equal(s.wickets, 1);
  g.ball(3).ball(6).ball(6);
  assert.equal(bat(g, 'B').status, 'batting');
  assert.equal(bat(g, 'B').runs, 15);
  g.bowler('Y').out();
  s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.reason, 'allout');
  assert.equal(s.wickets, 2);
  assert.equal(bat(g, 'A').how, 'retired (limit)');
});

test('3 + 5: counted wides and the ball limit together', () => {
  const g = game({ overs: 3, rules: { wideCounts: true, maxOverBalls: 7 } }).open('A', 'B', 'X');
  wd(g); nb(g); nb(g); g.seq([0, 0, 0]);
  assert.equal(g.sum().overs, '0.4', 'one wide and three fair balls count; the no-balls do not');
  g.ball(1); // the 7th delivery
  let s = g.sum();
  assert.equal(s.completedOvers.length, 1);
  assert.equal(s.overs, '1.0');
  assert.equal(s.runs, 4);
  g.bowler('Y').seq([0, 0, 0, 0, 0, 0]).bowler('X');
  // last over: wides are bowled again, but the limit of seven deliveries still ends it
  for (let k = 0; k < 6; k++) wd(g);
  assert.equal(g.sum().overs, '2.0');
  assert.equal(g.sum().complete, false);
  g.ball(4);
  s = g.sum();
  assert.equal(s.complete, true);
  assert.equal(s.reason, 'overs');
  assert.equal(s.overs, '3.0');
  assert.equal(s.runs, 14);
});

// ---------------------------------------------------------------- everything that reads summarize()
// A whole match with every rule on, built ball by ball from a fixed pseudo-random script.
function wildMatch(rules, seed = 7) {
  let x = seed;
  const rnd = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return x % n; };
  const g = game({ pps: 5, overs: 4, freeHit: false, rules });
  const states = [];
  for (let inn = 0; inn < 2; inn++) {
    if (inn) g.next();
    g.open(`S${inn}`, `N${inn}`, `B${inn}a`);
    let n = 0;
    let guard = 0;
    while (!g.sum().complete && guard++ < 400) {
      const s = g.sum();
      if (s.needs === 'batter') {
        if (s.available.length) g.ev({ t: 'bat', pid: s.available[0].pid }); else g.batter(`T${inn}${n++}`);
        continue;
      }
      if (s.needs === 'bowler') { g.bowler(s.bowlerOptions.find((p) => p.name === `B${inn}a`)?.blocked ? `B${inn}b` : `B${inn}a`); continue; }
      states.push(g.m);
      const k = rnd(20);
      if (k < 2) wd(g, rnd(2));
      else if (k < 4) nb(g, [0, 1, 4][rnd(3)]);
      else if (k < 7) g.out(['bowled', 'caught', 'lbw'][rnd(3)]);
      else if (k === 7) g.ball(1, { extra: 'lb', boundary: undefined });
      else g.ball([0, 1, 1, 2, 4, 6, 3][rnd(7)]);
    }
    assert.equal(g.sum().complete, true, 'the innings comes to an end');
  }
  return { g, states };
}

test('every rule on: the books still balance in every innings', () => {
  for (const seed of [1, 7, 23, 99, 2026]) {
    const { g } = wildMatch(ALL, seed);
    const m = g.m;
    m.innings.forEach((_, i) => {
      const s = E.summarize(m, i);
      assert.equal(s.batters.reduce((n, b) => n + b.runs, 0) + s.extrasTotal, s.runs, 'batters + extras = total');
      assert.equal(s.bowlers.reduce((n, b) => n + b.legal, 0), s.legal, 'the bowlers bowled the innings');
      assert.equal(s.fow.length, s.batters.filter((b) => b.status === 'out').length);
      assert.equal(s.wickets, s.fow.length);
      assert.ok(s.wickets <= s.wicketsMax);
      assert.ok(s.legal <= 24);
      assert.equal(s.completedOvers.length, Math.floor(s.legal / 6), 'every finished over is a whole over');
      s.completedOvers.forEach((o) => assert.ok(o.chips.length <= 8, 'never more than 8 deliveries'));
      assert.ok(s.batters.filter((b) => b.status === 'batting').length <= 2);
      // charts read the same numbers
      const c = inningsChart(m, i);
      assert.equal(c.worm[c.worm.length - 1].runs, s.runs);
      assert.equal(c.overs.reduce((n, o) => n + o.runs, 0) + c.penalty, s.runs);
      assert.equal(c.overs.reduce((n, o) => n + o.balls, 0), s.legal);
      assert.equal(c.overs.reduce((n, o) => n + o.wickets, 0), s.wickets);
      assert.ok(Math.abs(c.worm[c.worm.length - 1].x - s.legal / 6) < 1e-9);
      assert.equal(E.progression(m, i).points.at(-1).runs, s.runs);
    });
    assert.equal(E.nextStep(m).kind, 'done');
    assert.equal(matchCharts(m).innings.length, 2);
  }
});

test('every rule on: Undo always gives back exactly the state before the entry', () => {
  const { g, states } = wildMatch(ALL, 5);
  let m = g.m;
  // walk the whole second innings back, entry by entry
  const want = states.filter((st) => st.innings.length === 2).reverse();
  for (const st of want) {
    while (JSON.stringify(m.innings[1].events) !== JSON.stringify(st.innings[1].events) && m.innings[1].events.length > st.innings[1].events.length) m = E.undo(m);
    // Undo also takes away the batter / bowler picked after the ball; the summary of the play is the same
    const a = E.summarize(m, 1);
    const b = E.summarize({ ...st, teams: m.teams, innings: st.innings.map((inn, k) => (k === 1 ? { ...inn, events: m.innings[1].events } : inn)) }, 1);
    assert.deepEqual(a, b);
    assert.ok(m.innings[1].events.length <= st.innings[1].events.length);
  }
});

test('every rule on: story, live snapshot, win bar, voice and milestones all work off the same match', () => {
  const { g, states } = wildMatch(ALL, 7);
  const m = g.m;
  const story = buildStory(m);
  assert.ok(story.slides.length >= 3);
  assert.equal(story.slides.at(-1).result, E.matchResult(m).text);

  const snap = liveSnapshot(m);
  assert.deepEqual(snap.rules, L.rulesEnglish(m.config));
  assert.equal(snap.rules.length, 7);
  assert.equal(snap.status, 'done');
  snap.innings.forEach((c, i) => {
    const s = E.summarize(m, i);
    assert.equal(c.runs, s.runs);
    assert.equal(c.overs, s.overs);
    assert.equal(c.wkts, s.wickets);
    assert.ok(c.bat.every((b) => ['batting', 'out', 'retired'].includes(b.status)));
  });
  assert.ok(new TextEncoder().encode(JSON.stringify(snap)).length < 60000);

  // ball by ball through the chase: the bar never breaks and stays inside 0..100
  let prev = null;
  for (const st of [...states, m]) {
    if (st.innings.length === 2) {
      const input = chaseInputs(st, E.summarize);
      assert.ok(input, 'a chase always has a bar');
      const split = winSplit(input);
      assert.equal(split.chasing + split.defending, 100);
      assert.ok(input.wickets >= 0 && input.wickets <= input.wicketsTotal);
      assert.equal(input.wicketsTotal, 5, 'last man stands: five wickets for five players');
    }
    if (prev && prev.innings.length === st.innings.length) {
      assert.equal(typeof matchLine(prev, st, 'en'), 'string');
      assert.equal(typeof matchLine(prev, st, 'hi'), 'string');
      const k = st.innings.length - 1;
      assert.ok(Array.isArray(milestones(E.summarize(prev, k), E.summarize(st, k))));
    }
    prev = st;
  }
  const end = chaseInputs(m, E.summarize);
  const res = E.matchResult(m);
  if (res.type === 'win') assert.equal(winSplit(end).chasing, res.winner === m.innings[1].team ? 100 : 0);
});

test('voice: the limit retirement, the first-ball let-off and a capped over are said', () => {
  const g = game({ pps: 4, overs: 3, rules: { retireAt: 10, firstBallSafe: true, maxOverBalls: 7 } }).open('Asad', 'Bilal', 'X');
  let was = g.m;
  g.out('bowled');
  assert.equal(matchLine(was, g.m, 'en'), 'First ball, not out.');
  assert.equal(matchLine(was, g.m, 'hi'), 'पहली गेंद, नॉट आउट।');
  g.ball(4);
  was = g.m;
  g.ball(6);
  assert.equal(matchLine(was, g.m, 'en'), 'Six! Asad retires on 10.');
  g.batter('Chand');
  wd(g); wd(g); wd(g);
  was = g.m;
  wd(g); // the 7th delivery: over
  assert.equal(matchLine(was, g.m, 'en'), 'Wide. End of over 1. Hamid 14 for 0.'.replace('Hamid', 'Asad'));
});

test('voice: a win with the last man standing counts his wicket', () => {
  const g = game({ pps: 3, overs: 1, rules: { lastMan: true } }).open('A', 'B', 'X');
  g.seq([1, 0, 0, 0, 0, 0]);
  g.next().open('P', 'Q', 'A');
  g.out(); g.batter('R'); g.out();
  const was = g.m;
  g.ball(2);
  assert.equal(matchLine(was, g.m, 'en'), 'Two runs. Hamid won by 1 wicket.');
});

test('wagon wheel: a shot by the lone last man is his, and a first-ball let-off draws nothing wrong', () => {
  const g = game({ pps: 3, overs: 5, rules: { lastMan: true, firstBallSafe: true } }).open('A', 'B', 'X');
  g.out(); // A's first ball: not out
  g.out(); g.batter('C'); runOut(g, 'C'); // A out, C run out without facing... C is striker: first ball, safe
  assert.equal(g.sum().wickets, 1);
  runOut(g, 'C'); // second ball: out. B alone
  assert.equal(g.sum().alone, true);
  g.ball(4);
  const at = g.m.innings[0].events.length - 1;
  g.m = withShot(g.m, 0, at, { a: 90, d: 1 });
  const shots = inningsShots(g.m, 0);
  assert.equal(shots.length, 1);
  assert.equal(shots[0].pid, g.sum().striker);
  assert.equal(shots[0].runs, 4);
});

// ---------------------------------------------------------------- match files, presets, old matches
test('match files: well-formed rules pass, anything else is refused, old files have none', () => {
  const row = (rules) => {
    const g = game({ overs: 1, ...(rules === undefined ? {} : { rules }) }).open('A', 'B', 'X').ball(1);
    return { id: 'abc123xyz', archived: false, created_at: '2026-12-25T10:00:00.000Z', updated_at: '2026-12-25T10:00:00.000Z', state: g.m };
  };
  assert.equal(H.validRow(row(undefined)), true, 'a file from before local rules');
  assert.equal(H.validRow(row(null)), true);
  assert.equal(H.validRow(row({})), true);
  assert.equal(H.validRow(row(ALL)), true);
  assert.equal(H.validRow(row({ retireAt: 0, maxOverBalls: null })), true, 'off is fine');
  for (const bad of [[], 'all', 5, { lastMan: 'yes' }, { lastMan: 1 }, { retireAt: -1 }, { retireAt: 1000 }, { retireAt: '30' }, { retireAt: 2.5 },
    { maxOverBalls: 5 }, { maxOverBalls: 21 }, { maxOverBalls: true }, { firstBallSafe: null }, { wideCounts: {} }, { nbCounts: 'true' }, { retireBack: 0 }]) {
    assert.equal(H.validRow(row(bad)), false, JSON.stringify(bad));
  }
  const text = H.matchFileText(row(ALL));
  assert.deepEqual(H.readMatchFile(text).rows[0].state.config.rules, ALL);
  assert.throws(() => H.readMatchFile(H.matchFileText(row({ retireAt: 1e9 }))), (e) => e.code === 'broken');
});

test("my club's rules: only a well-formed saved set is offered again", () => {
  const cfg = { ...E.defaultConfig('T20'), freeHit: false, rules: { retireAt: 30, lastMan: true, junk: 'x' } };
  const text = JSON.stringify(L.presetOf(cfg));
  const back = L.readPreset(text);
  assert.deepEqual(back, { rules: { ...L.NO_RULES, retireAt: 30, lastMan: true }, freeHit: false });
  assert.equal(L.samePreset(cfg, back), true);
  assert.equal(L.samePreset(E.defaultConfig('T20'), back), false);
  for (const bad of ['', 'null', '{', '[]', '{"rules":{"retireAt":"30"},"freeHit":true}', '{"rules":{"lastMan":true}}', JSON.stringify(L.presetOf(E.defaultConfig('T20')))]) {
    assert.equal(L.readPreset(bad), null, bad);
  }
  assert.equal(L.savedRules(), null, 'no storage here: nothing saved, nothing thrown');
  assert.equal(L.saveRules(cfg), false);
  assert.equal(L.rulesError({ retireAt: 30, maxOverBalls: 8 }), null);
  assert.equal(L.rulesError({ retireAt: 1000 }), 'retire');
  assert.equal(L.rulesError({ maxOverBalls: 5 }), 'over');
  assert.equal(L.rulesError({}), null);
});

test('a match with no rules summarizes the same with config.rules missing, empty or all off', () => {
  const g = game({ pps: 4, overs: 2 }).open('A', 'B', 'X');
  wd(g); nb(g, 4); g.seq([1, 'W', 6, 6, 4, 2, 'W', 1, 0, 'W', 1, 1, 1]);
  const play = (extra) => E.summarize({ ...g.m, config: { ...g.m.config, ...extra } }, 0);
  const plain = play({});
  assert.equal(plain.complete, true);
  assert.deepEqual(play({ rules: {} }), plain);
  assert.deepEqual(play({ rules: { ...L.NO_RULES } }), plain);
  assert.deepEqual(play({ rules: 'nonsense' }), plain);
  assert.deepEqual(play({ rules: { retireAt: 0, maxOverBalls: 3, lastMan: 'no' } }), plain);
  assert.equal(plain.wicketsMax, 3);
  assert.equal(plain.alone, false);
  assert.equal('rules' in liveSnapshot(game({ overs: 2 }).open('A', 'B', 'X').m), false, 'a normal match sends no rules field');
});

// ---------------------------------------------------------------- the scorecard PDF
test('PDF: one "Local rules:" line per row of rules, only when a rule is on, and nothing else moves', async () => {
  const { buildPdf } = await import('../src/pdf.js');
  const play = (extra) => {
    const g = game({ pps: 4, overs: 1, ...extra }).open('Asad', 'Faraaz', 'Hamid');
    g.ball(4).ball(6);
    if (g.sum().needs === 'batter') g.batter('Raza');
    g.seq([1, 0, 2, 1]);
    return g.m;
  };
  // the text a PDF reader sees: every piece jsPDF wrote, in order
  const text = (m) => [...buildPdf(m).output().matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((x) => x[1].replace(/\\(.)/g, '$1'));
  const plain = text(play({}));
  assert.equal(plain.some((ln) => ln.includes('Local rules')), false, 'a normal match prints no such line');

  const withRules = text(play({ freeHit: false, rules: ALL }));
  const lines = withRules.filter((ln) => ln.includes('Local rules'));
  assert.ok(lines.length >= 1);
  assert.ok(lines.every((ln) => ln.startsWith('Local rules: ')), 'every line of it starts the same way');
  assert.deepEqual(lines.join('; ').replaceAll('Local rules: ', '').split('; '), L.rulesEnglish({ freeHit: false, rules: ALL }));
  assert.ok(withRules.includes('retired (limit)'), 'the batter who reached 10');
  // the rules come after the scorecard: every line of it is still there, in the same order
  const head = withRules.slice(0, withRules.findIndex((ln) => ln.startsWith('Local rules')));
  assert.ok(head.includes('Bowler') && head.includes('Batsman'));
  assert.equal(withRules.indexOf(lines[0]) > withRules.lastIndexOf('Bowler'), true);

  const one = text(play({ rules: { maxOverBalls: 8 } }));
  assert.deepEqual(one.filter((ln) => ln.includes('Local rules')), ['Local rules: At most 8 balls an over']);
  const words = (list) => list.filter((ln) => ln && !ln.includes('Local rules'));
  assert.deepEqual(words(one), words(plain), 'the rest of the PDF is the same text');
});
