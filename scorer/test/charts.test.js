// Match graphs (Manhattan, worm, run rate, partnerships). Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { game } from './_game.js';
import { inningsChart, matchCharts, bestPartnership, axisTicks, oversLabel } from '../src/charts.js';

test('runs, wickets, score and run rate per over, with the unfinished over last', () => {
  const g = game().open('A', 'B', 'X');
  g.seq([1, 0, 4, 'W', 0, 2]); // over 1: 7 runs, 1 wicket
  g.seq([6, 6, 0, 0, 'W', 'W']); // over 2: 12 runs, 2 wickets
  g.seq([1, 1]); // over 3 so far: 2 runs off 2 balls
  const d = inningsChart(g.m, 0);
  assert.deepEqual(d.overs.map((o) => [o.no, o.runs, o.balls, o.wickets, o.total, o.partial]), [
    [1, 7, 6, 1, 7, false], [2, 12, 6, 2, 19, false], [3, 2, 2, 0, 21, true],
  ]);
  assert.deepEqual(d.overs.map((o) => o.bowler), ['X', 'Y', 'X']);
  assert.equal(d.overs[0].rate, 7);
  assert.equal(d.overs[1].rate, 9.5);
  assert.equal(d.overs[2].rate, (21 * 6) / 14);
  assert.deepEqual(d.worm, [{ x: 0, runs: 0 }, { x: 1, runs: 7 }, { x: 2, runs: 19 }, { x: 14 / 6, runs: 21 }]);
  assert.deepEqual(d.falls.map((f) => [f.wkt, f.runs, oversLabel(f.x)]), [[1, 5, '0.4'], [2, 19, '1.5'], [3, 19, '2.0']]);
  assert.equal(d.runs, g.sum().runs);
});

test('wides and no-balls add runs but not balls; an over of only wides has no balls yet', () => {
  const g = game().open('A', 'B', 'X');
  g.ball(0, { extra: 'wd' }).ball(4, { extra: 'wd' });
  const d = inningsChart(g.m, 0);
  assert.deepEqual(d.overs.map((o) => [o.runs, o.balls, o.rate, o.partial]), [[6, 0, null, true]]);
  assert.deepEqual(d.worm, [{ x: 0, runs: 0 }, { x: 0, runs: 6 }]);
  g.ball(1, { extra: 'nb' }).seq([1, 1, 1, 1, 1, 1]);
  const e = inningsChart(g.m, 0);
  assert.deepEqual(e.overs.map((o) => [o.runs, o.balls, o.partial]), [[14, 6, false]]);
});

test('penalty runs belong to no over but the worm ends on the real score', () => {
  const g = game().open('A', 'B', 'X');
  g.seq([1, 1, 1, 1, 1, 1]).ev({ t: 'pen', runs: 5 }).seq([2, 2]);
  const d = inningsChart(g.m, 0);
  assert.equal(g.sum().runs, 15);
  assert.equal(d.penalty, 5);
  assert.deepEqual(d.overs.map((o) => o.runs), [6, 4]);
  assert.equal(d.worm[d.worm.length - 1].runs, 15);
  assert.equal(d.overs[1].total, 15);
});

test('a retired-out batter is a wicket in the over being bowled', () => {
  const g = game().open('A', 'B', 'X');
  g.seq([1, 1]).retire('A', false).batter('C').seq([0, 0, 0, 0]);
  const d = inningsChart(g.m, 0);
  assert.equal(g.sum().wickets, 1);
  assert.deepEqual(d.overs.map((o) => o.wickets), [1]);
  assert.equal(d.overs.reduce((n, o) => n + o.wickets, 0), g.sum().wickets);
});

test('partnerships: runs, balls, both names, the wicket they batted for, last one unbroken', () => {
  const g = game().open('A', 'B', 'X');
  g.seq([4, 2, 'W']).batter('C').seq([1, 1, 6, 'W']).batter('D').seq([2]);
  const d = inningsChart(g.m, 0);
  assert.deepEqual(d.partnerships.map((p) => [p.wkt, [p.a, p.b].sort().join('&'), p.runs, p.balls, p.unbroken]), [
    [1, 'A&B', 6, 3, false], [2, 'B&C', 8, 4, false], [3, 'C&D', 2, 1, true],
  ]);
  assert.equal(d.partnerships.reduce((n, p) => n + p.runs, 0), g.sum().runs);
  const best = bestPartnership([d]);
  assert.deepEqual([[best.a, best.b].sort().join('&'), best.runs, best.wkt], ['B&C', 8, 2]);
});

test('retired hurt ends a stand without using up a wicket number', () => {
  const g = game().open('A', 'B', 'X');
  g.seq([4, 4]).retire('A', true).batter('C').seq([1, 'W']).batter('D').seq([2]);
  const d = inningsChart(g.m, 0);
  assert.deepEqual(d.partnerships.map((p) => [p.wkt, [p.a, p.b].sort().join('&'), p.runs, p.retired, p.unbroken]), [
    [1, 'A&B', 8, true, false], [1, 'B&C', 1, false, false], [2, 'C&D', 2, false, true],
  ]);
});

test('a wicket first ball keeps its scoreless stand; no stand that scored means no best', () => {
  const g = game().open('A', 'B', 'X');
  g.out();
  const d = inningsChart(g.m, 0);
  assert.deepEqual(d.partnerships.map((p) => [p.wkt, p.runs, p.balls]), [[1, 0, 1]]);
  assert.equal(bestPartnership([d]), null);
});

test('both innings of a match, and nothing for an innings that has not started', () => {
  const g = game({ overs: 1 }).open('A', 'B', 'X');
  g.seq([1, 2, 3, 4, 0, 6]);
  let c = matchCharts(g.m);
  assert.equal(c.innings.length, 1);
  g.next();
  c = matchCharts(g.m);
  assert.equal(c.innings.length, 1); // the chase has no opening pair yet
  g.open('P', 'Q', 'A').seq([6, 6]);
  c = matchCharts(g.m);
  assert.deepEqual(c.innings.map((d) => [d.i, d.team, d.runs, d.nth]), [[0, 0, 16, 1], [1, 1, 12, 1]]);
  assert.equal(c.maxOvers, 1);
  assert.equal(c.maxRuns, 16);
  assert.equal(c.maxOverRuns, 16);
  assert.equal(c.hasBalls, true);
});

test('a match with no ball bowled has no charts and no NaN', () => {
  const g = game();
  let c = matchCharts(g.m);
  assert.deepEqual([c.innings.length, c.hasBalls, c.maxOvers, c.maxRuns, c.maxRate], [0, false, 0, 0, 0]);
  g.open('A', 'B', 'X');
  c = matchCharts(g.m);
  assert.deepEqual([c.innings.length, c.hasBalls, c.maxOvers], [1, false, 3]);
  assert.deepEqual(c.innings[0].worm, [{ x: 0, runs: 0 }]);
  assert.deepEqual(c.innings[0].partnerships.map((p) => [p.runs, p.balls, p.unbroken]), [[0, 0, true]]);
});

test('Test match: all four innings, a side\'s second innings is marked', () => {
  const g = game({ format: 'Test', pps: 3 }).open('A', 'B', 'X');
  g.seq([4, 'W', 'W']);
  g.next().open('P', 'Q', 'A').seq([1, 'W', 'W']);
  g.next().open('A', 'B', 'X').seq([2, 'W', 'W']);
  g.next().open('P', 'Q', 'A').seq([6]);
  const c = matchCharts(g.m);
  assert.deepEqual(c.innings.map((d) => [d.team, d.nth, d.runs, d.wickets]), [[0, 1, 4, 2], [1, 1, 1, 2], [0, 2, 2, 2], [1, 2, 6, 0]]);
  assert.equal(c.maxOvers, 1); // no overs limit: the longest innings
  c.innings.forEach((d) => assert.equal(d.overs.reduce((n, o) => n + o.runs, 0), d.runs));
});

test('axis ticks are round, start at 0 and reach the top', () => {
  assert.deepEqual(axisTicks(20, 5), [0, 5, 10, 15, 20]);
  assert.deepEqual(axisTicks(23, 5), [0, 5, 10, 15, 20, 25]);
  assert.deepEqual(axisTicks(3, 5), [0, 1, 2, 3]);
  assert.deepEqual(axisTicks(0, 5), [0, 1]);
  assert.deepEqual(axisTicks(187, 5), [0, 50, 100, 150, 200]);
  assert.deepEqual(axisTicks(7.4, 4, false), [0, 2, 4, 6, 8]);
  assert.ok(axisTicks(450, 5).length <= 7);
});

test('overs as a number go back to cricket notation', () => {
  assert.equal(oversLabel(3 + 4 / 6), '3.4');
  assert.equal(oversLabel(20), '20.0');
  assert.equal(oversLabel(0), '0.0');
});
