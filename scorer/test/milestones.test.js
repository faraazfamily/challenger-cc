// Milestone alerts (50 / 100, 3 / 5 wickets, hat-trick, partnerships). Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { milestones, progress } from '../src/milestones.js';

function game(cfg = {}) {
  let m = E.createMatch({
    config: { ...E.defaultConfig('Custom'), overs: 50, maxBowlerOvers: null, playersPerSide: 11, ...cfg },
    teams: [{ name: 'Asad', players: [] }, { name: 'Hamid', players: [] }],
    toss: { winner: 0, elected: 'bat' },
    meta: { date: '2026-12-24', venue: '' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const bat = () => m.innings[m.innings.length - 1].team;
  const sum = () => E.summarize(m, m.innings.length - 1);
  // every entry returns what it fired
  const step = (fn) => { const before = sum(); fn(); return milestones(before, sum()); };
  const add = (ev) => step(() => { m = E.addEvent(m, ev); });
  const g = {
    get m() { return m; },
    sum,
    open: (s, n, b) => add({ t: 'open', striker: pid(bat(), s), nonStriker: pid(bat(), n), bowler: pid(1 - bat(), b) }),
    ball: (runs = 0, extra = {}) => add({ t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined, ...extra }),
    out: (type, extra = {}) => add({ t: 'ball', runs: extra.runs || 0, extra: extra.extra, wicket: { type, out: extra.out || null, fielder: extra.fielder ? pid(1 - bat(), extra.fielder) : null } }),
    batter: (name) => add({ t: 'bat', pid: pid(bat(), name) }),
    bowler: (name) => add({ t: 'bowler', pid: pid(1 - bat(), name) }),
    undo: () => step(() => { m = E.undo(m); }),
    next: () => step(() => { m = E.startNext(m); }),
    // these balls one after another, changing bowler when an over ends; returns everything fired
    seq(list) {
      const fired = [];
      for (const runs of list) {
        if (sum().needs === 'bowler') g.bowler(sum().lastBowler === pid(1 - bat(), 'X') ? 'Y' : 'X');
        fired.push(...g.ball(runs));
      }
      return fired;
    },
    run: (n, runs = 0) => g.seq(Array(n).fill(runs)),
  };
  return g;
}
const kinds = (list) => list.map((x) => x.kind);
// One batter facing every ball: five sixes and a single off the last ball of the over keep the strike.
const OVER31 = [6, 6, 6, 6, 6, 1];
const KEEP = [...OVER31, 6, 6, 4]; // 47 to the striker (and to the stand) in 9 balls

test('a batter reaching 50 fires once, on the ball that takes him there', () => {
  const g = game();
  g.open('A', 'B', 'X');
  assert.deepEqual(kinds(g.seq(KEEP)), []); // A 47 off 9 balls, still on strike
  const a = g.sum().batters.find((b) => b.name === 'A');
  assert.equal(a.runs, 47);
  const fired = g.ball(4);
  assert.ok(kinds(fired).includes('bat50'));
  const hit = fired.find((x) => x.kind === 'bat50');
  assert.deepEqual([hit.name, hit.runs, hit.balls], ['A', 51, 10]);
  assert.ok(!kinds(g.ball(6)).includes('bat50')); // already past it
});

test('100 is announced as a hundred, not as a second fifty', () => {
  const g = game();
  g.open('A', 'B', 'X');
  const all = g.seq([...OVER31, ...OVER31, ...OVER31, 6, 6]); // 31, 62, 93, 99, 105
  assert.deepEqual(kinds(all).filter((k) => k.startsWith('bat')), ['bat50', 'bat100']);
  assert.equal(all.find((x) => x.kind === 'bat100').runs, 105);
  assert.deepEqual(kinds(all).filter((k) => k.startsWith('stand')), ['stand50', 'stand100']);
});

test('partnership of 50 and 100, extras included, each said once', () => {
  const g = game();
  g.open('A', 'B', 'X');
  const all = [];
  for (let k = 0; k < 12; k++) all.push(...g.ball(4, { extra: 'wd', boundary: undefined })); // 12 x 5 wides: no batter runs
  assert.deepEqual(kinds(all), ['stand50']);
  assert.equal(all[0].runs, 50);
  assert.deepEqual([all[0].a, all[0].b], ['A', 'B']);
  const more = [];
  for (let k = 0; k < 10; k++) more.push(...g.ball(4, { extra: 'wd', boundary: undefined }));
  assert.deepEqual(kinds(more), ['stand100']);
});

test('a stand that reaches 50 on the ball that ends it (run out after the run) still counts', () => {
  const g = game();
  g.open('A', 'B', 'X');
  g.seq([...KEEP, 1]);
  assert.equal(g.sum().partnership.runs, 48);
  const fired = g.out('run out', { runs: 2, fielder: 'F' });
  assert.ok(kinds(fired).includes('stand50'));
  assert.equal(g.sum().partnership, null);
  // the next pair starts from nothing: nothing fires for them
  assert.deepEqual(kinds(g.batter('C')), []);
  assert.deepEqual(kinds(g.ball(1)), []);
});

test('third and fifth wicket for a bowler; run outs are not his', () => {
  const g = game();
  g.open('A', 'B', 'X');
  assert.deepEqual(kinds(g.out('bowled')), []);
  g.batter('C'); g.ball(0);
  assert.deepEqual(kinds(g.out('run out', { fielder: 'F' })), []);
  g.batter('D');
  assert.deepEqual(kinds(g.out('lbw')), []);
  g.batter('E'); g.ball(0);
  const third = g.out('caught', { fielder: 'F' });
  assert.deepEqual(kinds(third), ['bowl3']);
  assert.deepEqual([third[0].name, third[0].wk], ['X', 3]);
  g.batter('G'); g.bowler('Y'); g.run(6); g.bowler('X');
  assert.deepEqual(kinds(g.out('bowled')), []); // the 4th
  g.batter('H'); g.ball(0);
  assert.deepEqual(kinds(g.out('bowled')), ['bowl5']);
});

test('hat-trick: fired on the third ball, with the 3-wicket alert, and not again on a fourth', () => {
  const g = game();
  g.open('A', 'B', 'X');
  g.out('bowled'); g.batter('C');
  g.out('bowled'); g.batter('D');
  assert.deepEqual(kinds(g.out('bowled')), ['hattrick', 'bowl3']);
  g.batter('E');
  assert.deepEqual(kinds(g.out('bowled')), []);
});

test('undo fires nothing; entering the ball again fires it again, once', () => {
  const g = game();
  g.open('A', 'B', 'X');
  g.seq(KEEP);
  assert.deepEqual(kinds(g.ball(6)), ['bat50', 'stand50']);
  assert.deepEqual(kinds(g.undo()), []);
  assert.deepEqual(kinds(g.ball(1)), []); // a different ball this time: 48
  assert.deepEqual(kinds(g.undo()), []);
  assert.deepEqual(kinds(g.ball(6)), ['bat50', 'stand50']);
  // undoing a hat-trick ball and bowling a dot instead: no hat-trick
  const h = game();
  h.open('A', 'B', 'X');
  h.out('bowled'); h.batter('C'); h.out('bowled'); h.batter('D');
  assert.deepEqual(kinds(h.out('bowled')), ['hattrick', 'bowl3']);
  assert.deepEqual(kinds(h.undo()), []);
  assert.deepEqual(kinds(h.ball(0)), []);
});

test('nothing fires without a "before", across innings, or when nothing changed', () => {
  const g = game({ overs: 2 });
  g.open('A', 'B', 'X');
  g.run(9, 6);
  const s = g.sum();
  assert.deepEqual(milestones(null, s), []); // a saved match being opened
  assert.deepEqual(milestones(s, s), []); // a redraw
  g.run(3, 6);
  assert.equal(g.sum().complete, true);
  assert.deepEqual(kinds(g.next()), []); // new innings: other team's numbers are not "progress"
  assert.deepEqual(kinds(g.open('P', 'Q', 'A1')), []);
});

test('progress goes up with every entry and down with undo', () => {
  const g = game();
  g.open('A', 'B', 'X');
  const p0 = progress(g.sum());
  g.ball(0);
  const p1 = progress(g.sum());
  g.ball(4, { extra: 'wd', boundary: undefined });
  const p2 = progress(g.sum());
  assert.ok(p1 > p0 && p2 > p1);
  g.undo();
  assert.equal(progress(g.sum()), p1);
});
