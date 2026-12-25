// Shot map (wagon wheel): zones, totals, who hit what, and that a shot never changes the score.
// Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import * as W from '../src/wagon.js';
import * as H from '../src/handover.js';

// A 2-over match; the openers are S and N, the bowlers X then Y.
function start() {
  let m = E.createMatch({
    config: { ...E.defaultConfig('Custom'), format: 'Custom', overs: 2, maxBowlerOvers: null, playersPerSide: 11 },
    teams: [{ name: 'Asad XI', players: [] }, { name: 'Hamid XI', players: [] }],
    toss: { winner: 0, elected: 'bat' },
    meta: { date: '2026-11-16', venue: '' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const ids = { S: pid(0, 'S'), N: pid(0, 'N'), X: pid(1, 'X'), Y: pid(1, 'Y') };
  m = E.addEvent(m, { t: 'open', striker: ids.S, nonStriker: ids.N, bowler: ids.X });
  return { m, ids };
}
const ball = (runs, more = {}) => ({ t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined, ...more });
const score = (m) => { const s = E.summarize(m, 0); return { runs: s.runs, wickets: s.wickets, overs: s.overs, batters: s.batters, bowlers: s.bowlers, extras: s.extras, striker: s.striker }; };

test('zoneOf: eight zones of 45 degrees, clockwise from the top', () => {
  assert.equal(W.zoneOf(0), 0);
  assert.equal(W.zoneOf(44), 0);
  assert.equal(W.zoneOf(45), 1);
  assert.equal(W.zoneOf(90), 2);
  assert.equal(W.zoneOf(179.9), 3);
  assert.equal(W.zoneOf(180), 4);
  assert.equal(W.zoneOf(359), 7);
  assert.equal(W.zoneOf(360), 0);
  assert.equal(W.zoneOf(-1), 7);
  assert.equal(W.zoneOf(725), 0);
  assert.equal(W.zoneOf(NaN), null);
  assert.equal(W.zoneOf('90'), null);
});

test('pointToShot: screen offsets become a direction and a distance', () => {
  assert.deepEqual(W.pointToShot(0, -50, 100), { a: 0, d: 0.5 }); // up
  assert.deepEqual(W.pointToShot(100, 0, 100), { a: 90, d: 1 }); // right
  assert.deepEqual(W.pointToShot(0, 25, 100), { a: 180, d: 0.25 }); // down
  assert.deepEqual(W.pointToShot(-30, 0, 100), { a: 270, d: 0.3 }); // left
  assert.deepEqual(W.pointToShot(0, 0, 100), { a: 0, d: 0 }); // on the batter
  assert.deepEqual(W.pointToShot(300, -300, 100), { a: 45, d: 1 }); // outside the rope: on it
  assert.equal(W.pointToShot(-0.001, -80, 100).a, 0); // 359.999 rounds to 0, never 360
  assert.equal(W.pointToShot(1, 1, 0), null);
  assert.equal(W.pointToShot(NaN, 1, 100), null);
  for (const [x, y] of [[13, -77], [-91, 4], [-2, 60], [55, 55]]) assert.ok(W.validShot(W.pointToShot(x, y, 100)));
});

test('shotPoint is the way back from pointToShot', () => {
  const p = W.shotPoint(W.pointToShot(60, -80, 100), 100);
  assert.ok(Math.abs(p.x - 60) < 1.5 && Math.abs(p.y + 80) < 1.5);
  const q = W.shotPoint({ a: 270, d: 0.5 }, 200);
  assert.ok(Math.abs(q.x + 100) < 1e-9 && Math.abs(q.y) < 1e-9);
});

test('validShot / okShotField: only numbers in range', () => {
  assert.ok(W.validShot({ a: 0, d: 0 }));
  assert.ok(W.validShot({ a: 359, d: 1 }));
  for (const bad of [null, undefined, 5, 'x', [], {}, { a: 360, d: 0.5 }, { a: -1, d: 0.5 }, { a: 10, d: 1.01 }, { a: 10, d: -0.1 },
    { a: '10', d: 0.5 }, { a: 10, d: '0.5' }, { a: NaN, d: 0.5 }, { a: 10, d: Infinity }, { a: 10 }, { d: 0.5 }]) assert.equal(W.validShot(bad), false, JSON.stringify(bad));
  assert.ok(W.okShotField(undefined));
  assert.ok(W.okShotField(null));
  assert.ok(W.okShotField({ a: 12, d: 0.4 }));
  assert.equal(W.okShotField({ a: 400, d: 0.4 }), false);
  assert.equal(W.okShotField('up'), false);
});

test('wantsShot: only runs off the bat, no wicket', () => {
  assert.ok(W.wantsShot(ball(1)));
  assert.ok(W.wantsShot(ball(4)));
  assert.ok(W.wantsShot(ball(6)));
  assert.ok(W.wantsShot(ball(2, { extra: 'nb', nbOff: 'bat' })));
  assert.ok(W.wantsShot(ball(2, { extra: 'nb' }))); // older no-balls: off the bat
  assert.equal(W.wantsShot(ball(0)), false);
  assert.equal(W.wantsShot(ball(1, { extra: 'wd' })), false);
  assert.equal(W.wantsShot(ball(2, { extra: 'b' })), false);
  assert.equal(W.wantsShot(ball(1, { extra: 'lb' })), false);
  assert.equal(W.wantsShot(ball(1, { extra: 'nb', nbOff: 'b' })), false);
  assert.equal(W.wantsShot(ball(1, { wicket: { type: 'run out' } })), false);
  assert.equal(W.wantsShot({ t: 'swap' }), false);
  assert.equal(W.wantsShot(null), false);
});

test('a shot never changes the score, and Undo removes it with its ball', () => {
  const { m: m0 } = start();
  let plain = m0;
  let mapped = m0;
  const shots = [{ a: 10, d: 0.4 }, null, { a: 200, d: 1 }, { a: 95, d: 0.7 }, null, { a: 300, d: 0.2 }];
  [1, 0, 4, 2, 3, 6].forEach((runs, k) => {
    plain = E.addEvent(plain, ball(runs));
    mapped = E.addEvent(mapped, ball(runs));
    if (shots[k]) mapped = W.withShot(mapped, 0, mapped.innings[0].events.length - 1, shots[k]);
  });
  assert.deepEqual(score(mapped), score(plain));
  assert.equal(mapped.innings[0].events.filter((e) => e.shot).length, 4);
  assert.deepEqual(mapped.innings[0].events.at(-1).shot, { a: 300, d: 0.2 });
  const back = E.undo(mapped); // the six goes, and its shot with it
  assert.equal(back.innings[0].events.filter((e) => e.shot).length, 3);
  assert.deepEqual(score(back), score(E.undo(plain)));
  assert.equal(W.inningsShots(back, 0).length, 3);
});

test('withShot: only on a scoring ball, only a good shot, and never mutates', () => {
  const { m: m0 } = start();
  let m = E.addEvent(m0, ball(0));
  m = E.addEvent(m, ball(2));
  m = E.addEvent(m, ball(1, { extra: 'wd' }));
  const frozen = JSON.stringify(m);
  assert.equal(W.withShot(m, 0, 1, { a: 0, d: 0 }), m); // event 1 is the dot ball (0 is "open")
  assert.equal(W.withShot(m, 0, 3, { a: 0, d: 0.5 }), m); // a wide
  assert.equal(W.withShot(m, 0, 0, { a: 0, d: 0.5 }), m); // not a ball
  assert.equal(W.withShot(m, 0, 99, { a: 0, d: 0.5 }), m); // no such event
  assert.equal(W.withShot(m, 5, 2, { a: 0, d: 0.5 }), m); // no such innings
  assert.equal(W.withShot(m, 0, 2, { a: 999, d: 0.5 }), m); // bad shot
  const done = W.withShot(m, 0, 2, { a: 33, d: 0.5, extra: 'dropped' });
  assert.deepEqual(done.innings[0].events[2].shot, { a: 33, d: 0.5 });
  assert.equal(JSON.stringify(m), frozen);
});

test('inningsShots: the batter on strike gets the shot; balls without a shot are ignored', () => {
  const { m: m0, ids } = start();
  let m = m0;
  const add = (ev, shot) => { m = E.addEvent(m, ev); if (shot) m = W.withShot(m, 0, m.innings[0].events.length - 1, shot); };
  add(ball(1), { a: 20, d: 0.5 }); // S, then N on strike
  add(ball(4), { a: 100, d: 0.9 }); // N
  add(ball(2)); // N, no shot saved
  add(ball(0)); // N, dot
  add({ t: 'swap' }); // S on strike
  add(ball(6), { a: 190, d: 1 }); // S
  add(ball(3, { extra: 'nb', nbOff: 'bat' }), { a: 280, d: 0.6 }); // S, then N
  const shots = W.inningsShots(m, 0);
  assert.deepEqual(shots, [
    { pid: ids.S, a: 20, d: 0.5, runs: 1 },
    { pid: ids.N, a: 100, d: 0.9, runs: 4 },
    { pid: ids.S, a: 190, d: 1, runs: 6 },
    { pid: ids.S, a: 280, d: 0.6, runs: 3 },
  ]);
  const data = W.wagonData(m, 0);
  assert.equal(data.all.length, 4);
  assert.deepEqual(data.batters.map((b) => [b.pid, b.shots.length]), [[ids.S, 3], [ids.N, 1]]);
  assert.deepEqual(W.inningsShots(m, 7), []); // no such innings
});

test('inningsShots: a broken shot, or one on the wrong kind of ball, is not drawn', () => {
  const { m: m0 } = start();
  let m = E.addEvent(m0, { ...ball(2), shot: { a: 500, d: 2 } }); // out of range
  m = E.addEvent(m, { ...ball(1, { extra: 'lb' }), shot: { a: 10, d: 0.5 } }); // not off the bat
  m = E.addEvent(m, { ...ball(0), shot: { a: 10, d: 0.5 } }); // a dot
  m = E.addEvent(m, { ...ball(1), shot: 'north' });
  assert.deepEqual(W.inningsShots(m, 0), []);
  assert.equal(E.summarize(m, 0).runs, 4); // and the score is still right
});

test('zoneTotals: runs and shots per zone, counts per colour, bad rows skipped', () => {
  const tot = W.zoneTotals([
    { a: 0, d: 0.5, runs: 1 }, { a: 30, d: 0.5, runs: 2 }, // zone 0: 3 runs, 2 shots
    { a: 45, d: 1, runs: 4 }, // zone 1
    { a: 200, d: 1, runs: 6 }, { a: 224, d: 0.3, runs: 3 }, // zone 4
    { a: 359, d: 0.3, runs: 5 }, // zone 7 (a five is a plain "run")
    { a: 700, d: 0.3, runs: 4 }, { a: 10, d: 0.3 }, null, // skipped
  ]);
  assert.deepEqual(tot.zones.map((z) => z.runs), [3, 4, 0, 0, 9, 0, 0, 5]);
  assert.deepEqual(tot.zones.map((z) => z.shots), [2, 1, 0, 0, 2, 0, 0, 1]);
  assert.deepEqual(tot.kinds, { run: 4, four: 1, six: 1 });
  assert.equal(tot.runs, 21);
  assert.equal(tot.shots, 6);
  assert.deepEqual(W.zoneTotals([]).zones.length, 8);
  assert.equal(W.zoneTotals(undefined).shots, 0);
  assert.equal(W.shotKind(6), 'six');
  assert.equal(W.shotKind(4), 'four');
  assert.equal(W.shotKind(2), 'run');
});

test('match files: old ones without shots still open; a shot must be well-formed', () => {
  const { m: m0 } = start();
  const plain = E.addEvent(E.addEvent(m0, ball(1)), ball(4));
  const row = (state) => ({ id: 'abcd1234', archived: false, created_at: '2026-11-16T10:00:00.000Z', updated_at: '2026-11-16T10:05:00.000Z', state });
  const withLastShot = (shot) => ({ ...plain, innings: plain.innings.map((inn) => ({ ...inn, events: inn.events.map((e, k) => (k === inn.events.length - 1 ? { ...e, shot } : e)) })) });

  assert.ok(H.validRow(row(plain))); // no shot anywhere
  assert.ok(H.validRow(row(withLastShot({ a: 120, d: 0.8 }))));
  assert.ok(H.validRow(row(withLastShot(null))));
  for (const bad of [{ a: 360, d: 0.5 }, { a: 10, d: 1.5 }, { a: '10', d: 0.5 }, { a: 10 }, 'up', 7, [], {}]) {
    assert.equal(H.validRow(row(withLastShot(bad))), false, JSON.stringify(bad));
  }

  // a hand-over file keeps the shot; a broken one is refused
  const good = row(withLastShot({ a: 120, d: 0.8 }));
  const read = H.readMatchFile(H.matchFileText(good));
  assert.deepEqual(read.rows[0].state.innings[0].events.at(-1).shot, { a: 120, d: 0.8 });
  assert.equal(W.inningsShots(read.rows[0].state, 0).length, 1);
  assert.throws(() => H.readMatchFile(H.matchFileText(row(withLastShot({ a: -5, d: 0.8 })))), (e) => e instanceof H.FileError && e.code === 'broken');
});
