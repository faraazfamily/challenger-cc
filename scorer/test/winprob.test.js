// Win chance meter. Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { winChance, winSplit, chaseInputs } from '../src/winprob.js';

const base = { need: 80, ballsLeft: 60, wickets: 7, firstRate: 8, bpo: 6, wicketsTotal: 10 };
const p = (over) => winChance({ ...base, ...over }).chance;

test('an even chase starts close to fifty-fifty', () => {
  // 160 made in 20 overs; 161 to win from 120 balls with all ten wickets
  const start = p({ need: 161, ballsLeft: 120, wickets: 10 });
  assert.ok(start > 0.4 && start < 0.55, String(start));
});

test('more runs needed never raises the chance', () => {
  for (const ballsLeft of [1, 6, 30, 120, 300]) {
    for (const wickets of [1, 3, 10]) {
      let last = 2;
      for (let need = 1; need <= 400; need++) {
        const now = p({ need, ballsLeft, wickets });
        assert.ok(now <= last, `need ${need}, balls ${ballsLeft}, wkts ${wickets}`);
        last = now;
      }
    }
  }
});

test('more balls left never lowers the chance', () => {
  for (const need of [1, 5, 20, 60, 150, 300]) {
    for (const wickets of [1, 2, 5, 10]) {
      for (const firstRate of [3, 6, 9, 14]) {
        let last = -1;
        for (let ballsLeft = 1; ballsLeft <= 300; ballsLeft++) {
          const now = p({ need, ballsLeft, wickets, firstRate });
          assert.ok(now >= last, `need ${need}, balls ${ballsLeft}, wkts ${wickets}, rate ${firstRate}`);
          last = now;
        }
      }
    }
  }
});

test('more wickets in hand never lowers the chance', () => {
  for (const need of [1, 10, 50, 150]) {
    for (const ballsLeft of [1, 12, 60, 300]) {
      let last = -1;
      for (let wickets = 1; wickets <= 10; wickets++) {
        const now = p({ need, ballsLeft, wickets });
        assert.ok(now >= last, `need ${need}, balls ${ballsLeft}, wkts ${wickets}`);
        last = now;
      }
    }
  }
  assert.ok(p({ wickets: 9 }) > p({ wickets: 2 }));
});

test('a quicker first innings makes the same chase look easier', () => {
  assert.ok(p({ firstRate: 10 }) > p({ firstRate: 6 }));
});

test('0% and 100% only when the match is decided', () => {
  assert.deepEqual(winSplit({ ...base, need: 0 }), { chasing: 100, defending: 0, decided: true, tie: false });
  assert.deepEqual(winSplit({ ...base, need: 12, ballsLeft: 0 }), { chasing: 0, defending: 100, decided: true, tie: false });
  assert.deepEqual(winSplit({ ...base, need: 12, wickets: 0 }), { chasing: 0, defending: 100, decided: true, tie: false });
  assert.deepEqual(winSplit({ ...base, need: 12, over: true }), { chasing: 0, defending: 100, decided: true, tie: false });
  // hopeless and certain, but still open
  const hopeless = winSplit({ ...base, need: 300, ballsLeft: 1, wickets: 1 });
  assert.deepEqual([hopeless.chasing, hopeless.defending, hopeless.decided], [1, 99, false]);
  const certain = winSplit({ ...base, need: 1, ballsLeft: 300, wickets: 10 });
  assert.deepEqual([certain.chasing, certain.defending, certain.decided], [99, 1, false]);
});

test('scores level with nothing left is a tie: fifty-fifty', () => {
  assert.deepEqual(winSplit({ ...base, need: 1, ballsLeft: 0 }), { chasing: 50, defending: 50, decided: true, tie: true });
  assert.deepEqual(winSplit({ ...base, need: 1, wickets: 0 }), { chasing: 50, defending: 50, decided: true, tie: true });
});

test('never NaN, whatever comes in', () => {
  const odd = [undefined, null, NaN, Infinity, -Infinity, -5, 0, '', 'x', 1e9];
  for (const need of odd) for (const ballsLeft of odd) for (const wickets of odd) for (const firstRate of odd) {
    const s = winSplit({ need, ballsLeft, wickets, firstRate, bpo: firstRate, wicketsTotal: wickets });
    assert.ok(Number.isInteger(s.chasing) && s.chasing >= 0 && s.chasing <= 100, JSON.stringify({ need, ballsLeft, wickets, firstRate }));
    assert.equal(s.chasing + s.defending, 100);
  }
  assert.equal(winSplit().chasing, 100); // nothing needed
  assert.ok(Number.isFinite(winChance({ need: 10, ballsLeft: 10, wickets: 5 }).chance)); // no first-innings rate
});

// ---- from a real match state
function chase({ overs = 2, format = {} } = {}) {
  let m = E.createMatch({
    config: { ...E.defaultConfig('Custom'), overs, maxBowlerOvers: null, playersPerSide: 11, ...format },
    teams: [{ name: 'Challengers', players: [] }, { name: 'Rivals', players: [] }],
    toss: { winner: 0, elected: 'bat' }, meta: { date: '2026-12-25', venue: '' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const bat = () => m.innings[m.innings.length - 1].team;
  const g = {
    get m() { return m; },
    open: () => { m = E.addEvent(m, { t: 'open', striker: pid(bat(), `S${bat()}`), nonStriker: pid(bat(), `N${bat()}`), bowler: pid(1 - bat(), `X${bat()}`) }); },
    ball: (runs) => {
      if (E.summarize(m, m.innings.length - 1).needs === 'bowler') {
        const s = E.summarize(m, m.innings.length - 1);
        const x = pid(1 - bat(), `X${bat()}`);
        m = E.addEvent(m, { t: 'bowler', pid: s.lastBowler === x ? pid(1 - bat(), `Y${bat()}`) : x });
      }
      m = E.addEvent(m, { t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined });
    },
    next: () => { m = E.startNext(m); },
  };
  return g;
}

test('the bar is for the chase of a limited-overs match only', () => {
  const g = chase();
  g.open();
  assert.equal(chaseInputs(g.m, E.summarize), null); // first innings
  for (let k = 0; k < 12; k++) g.ball(1); // 12 from 2 overs
  assert.equal(chaseInputs(g.m, E.summarize), null); // innings break
  g.next();
  const start = chaseInputs(g.m, E.summarize);
  assert.deepEqual([start.need, start.ballsLeft, start.wickets, start.wicketsTotal, start.firstRate, start.over], [13, 12, 10, 10, 6, false]);
  assert.deepEqual([start.chasing, start.defending], ['Rivals', 'Challengers']);
  g.open();
  g.ball(6);
  const a = winSplit(chaseInputs(g.m, E.summarize));
  g.ball(0);
  const b = winSplit(chaseInputs(g.m, E.summarize));
  assert.ok(b.chasing < a.chasing); // a dot ball hurts the chase
  assert.ok(!a.decided && a.chasing > 0 && a.chasing < 100);
  g.ball(6); g.ball(1);
  assert.deepEqual(winSplit(chaseInputs(g.m, E.summarize)), { chasing: 100, defending: 0, decided: true, tie: false });
});

test('a tied chase shows 50 - 50; an ended or overridden match shows nothing', () => {
  const g = chase({ overs: 1 });
  g.open();
  for (let k = 0; k < 6; k++) g.ball(1);
  g.next(); g.open();
  for (let k = 0; k < 6; k++) g.ball(1);
  assert.deepEqual(winSplit(chaseInputs(g.m, E.summarize)), { chasing: 50, defending: 50, decided: true, tie: true });
  assert.equal(chaseInputs(E.setOverride(g.m, { type: 'noresult', winner: null, text: null }), E.summarize), null);

  const rain = chase();
  rain.open();
  for (let k = 0; k < 12; k++) rain.ball(1);
  rain.next(); rain.open(); rain.ball(1);
  assert.equal(chaseInputs(E.addEvent(rain.m, { t: 'end' }), E.summarize), null);
});

test('no bar in a two-innings match or with no overs limit', () => {
  const g = chase({ format: { inningsPerSide: 2 } });
  g.open();
  assert.equal(chaseInputs(g.m, E.summarize), null);
});

test('more than a six a ball needed: only the 1% floor is left', () => {
  assert.equal(winChance({ need: 7, ballsLeft: 1, wickets: 5, firstRate: 8 }).chance, 0.01);
  assert.equal(winChance({ need: 13, ballsLeft: 2, wickets: 5, firstRate: 8 }).chance, 0.01);
  assert.ok(winChance({ need: 6, ballsLeft: 1, wickets: 5, firstRate: 8 }).chance > 0.01);
});
