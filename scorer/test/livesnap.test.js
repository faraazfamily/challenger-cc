// The live score snapshot (what the phone sends to the club website). Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import * as E from '../src/engine.js';
import { liveSnapshot, fitSnapshot, clip, LIVE_MAX } from '../src/livesnap.js';

function start({ format = 'Custom', overs = 2, pps = 11, names = ['Asad XI', 'Hamid XI'] } = {}) {
  const base = E.defaultConfig(format);
  let m = E.createMatch({
    config: { ...base, format, ...(format === 'Test' ? {} : { overs, maxBowlerOvers: null }), playersPerSide: pps },
    teams: [{ name: names[0], players: [] }, { name: names[1], players: [] }],
    toss: { winner: 0, elected: 'bat' },
    meta: { date: '2026-12-25', venue: 'Secret Ground' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const bat = () => m.innings[m.innings.length - 1].team;
  const sum = () => E.summarize(m, m.innings.length - 1);
  const g = {
    get m() { return m; },
    set m(v) { m = v; },
    sum,
    ev(e) { m = E.addEvent(m, e); return g; },
    open: (s = 'Asad', n = 'Bilal', b = 'Hamid') => g.ev({ t: 'open', striker: pid(bat(), s), nonStriker: pid(bat(), n), bowler: pid(1 - bat(), b) }),
    ball: (runs = 0, more = {}) => g.ev({ t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined, ...more }),
    caught: (by) => g.ev({ t: 'ball', runs: 0, wicket: { type: 'caught', out: null, fielder: pid(1 - bat(), by) } }),
    batter: (name) => g.ev({ t: 'bat', pid: pid(bat(), name) }),
    bowler: (name) => g.ev({ t: 'bowler', pid: pid(1 - bat(), name) }),
    next: () => { m = E.startNext(m); return g; },
  };
  return g;
}

test('a match in play: score, batters, bowler, this over, last wicket', () => {
  const g = start().open().ball(4).ball(1).ball(0, { extra: 'wd' }).caught('Imran').batter('Chand').ball(2);
  const s = liveSnapshot(g.m);
  assert.equal(s.v, 1);
  assert.equal(s.title, 'Asad XI v/s Hamid XI');
  assert.deepEqual(s.teams, ['Asad XI', 'Hamid XI']);
  assert.equal(s.status, 'live');
  assert.equal(s.overs, 2);
  assert.equal(s.bpo, 6);
  assert.deepEqual(s.toss, { winner: 0, elected: 'bat' });
  assert.equal(s.innings.length, 1);
  const inn = s.innings[0];
  assert.deepEqual([inn.team, inn.no, inn.runs, inn.wkts, inn.balls, inn.overs], [0, 1, 8, 1, 4, '0.4']);
  assert.deepEqual(inn.extras, { wd: 1, nb: 0, b: 0, lb: 0, pen: 0 });
  assert.deepEqual(inn.bat.map((b) => [b.name, b.runs, b.balls, b.status]), [['Asad', 5, 2, 'batting'], ['Bilal', 0, 1, 'out'], ['Chand', 2, 1, 'batting']]);
  assert.equal(inn.bat[1].how, 'c Imran b Hamid');
  assert.deepEqual(inn.fow, [{ wkt: 1, score: 6, name: 'Bilal', over: '0.3' }]);
  assert.deepEqual(inn.bowl, [{ name: 'Hamid', overs: '0.4', balls: 4, maidens: 0, runs: 8, wkts: 1, wd: 1, nb: 0 }]);
  // who is on strike: after the catch the new batter took strike and hit 2
  assert.equal(s.now.striker.name, 'Chand');
  assert.equal(s.now.non_striker.name, 'Asad');
  assert.deepEqual([s.now.striker.runs, s.now.striker.balls, s.now.striker.fours], [2, 1, 0]);
  assert.equal(s.now.bowler.name, 'Hamid');
  assert.deepEqual(s.now.over.map((c) => c.label), ['4', '1', 'Wd', 'W', '2']);
  assert.deepEqual(s.now.over.map((c) => c.t), ['four', 'run', 'x', 'w', 'run']);
  assert.deepEqual(s.now.recent, s.now.over);
  assert.deepEqual(s.now.last_wicket, { name: 'Bilal', runs: 0, balls: 1, how: 'c Imran b Hamid', score: 6, wkt: 1, over: '0.3' });
  assert.deepEqual(s.now.partnership, { runs: 2, balls: 1 });
  assert.equal(s.now.target, null);
  assert.equal(s.now.balls_left, 8);
  assert.equal(s.result, null);
});

test('dismissals stay in English notation whatever language the app is in', () => {
  E.setSay((k) => `[${k}]`);
  try {
    const g = start().open().caught('Imran');
    assert.equal(liveSnapshot(g.m).innings[0].bat[0].how, 'c Imran b Hamid');
    assert.equal(E.summarize(g.m, 0).batters[0].how, '[how_c]'); // and the app's own language is back afterwards
  } finally { E.setSay(null); }
});

test('the last 12 balls run across overs; the over just ended leaves "this over" empty', () => {
  const g = start({ overs: 5 }).open();
  for (const r of [1, 0, 2, 0, 4, 0]) g.ball(r);
  let s = liveSnapshot(g.m);
  assert.deepEqual(s.now.over, []);
  assert.equal(s.now.recent.length, 6);
  assert.equal(s.now.bowler.name, 'Hamid', 'the bowler who has just finished stays until the next is chosen');
  g.bowler('Imran');
  for (const r of [6, 0, 0, 1, 0, 0]) g.ball(r);
  g.bowler('Hamid').ball(3);
  s = liveSnapshot(g.m);
  assert.deepEqual(s.now.over.map((c) => c.label), ['3']);
  assert.equal(s.now.recent.length, 12);
  assert.deepEqual(s.now.recent.map((c) => c.label), ['0', '2', '0', '4', '0', '6', '0', '0', '1', '0', '0', '3'].map((l) => (l === '0' ? '•' : l)));
});

test('a chase: target, runs needed, balls left; then the result as data', () => {
  const g = start({ overs: 1 }).open();
  for (const r of [1, 1, 1, 1, 1, 1]) g.ball(r);
  let s = liveSnapshot(g.m);
  assert.equal(s.status, 'break');
  assert.equal(s.innings[0].complete, true);
  assert.equal(s.now.striker, null);
  g.next().open('Hamid', 'Imran', 'Asad').ball(4);
  s = liveSnapshot(g.m);
  assert.equal(s.status, 'live');
  assert.equal(s.innings.length, 2);
  assert.deepEqual([s.now.target, s.now.need, s.now.balls_left], [7, 3, 5]);
  g.ball(4);
  s = liveSnapshot(g.m);
  assert.equal(s.status, 'done');
  assert.deepEqual(s.result, { type: 'win', winner: 1, by: 'wickets', n: 10, balls: 4, note: '' });
  assert.equal(s.now.striker, null);
  assert.deepEqual(s.now.over, []);
});

test('defended totals, ties and results typed by hand', () => {
  const chase = (balls) => {
    const g = start({ overs: 1 }).open();
    for (const r of [2, 2, 2, 2, 2, 2]) g.ball(r);
    g.next().open('Hamid', 'Imran', 'Asad');
    for (const r of balls) g.ball(r);
    return g;
  };
  assert.deepEqual(liveSnapshot(chase([1, 1, 1, 1, 1, 1]).m).result, { type: 'win', winner: 0, by: 'runs', n: 6, balls: 0, note: '' });
  assert.deepEqual(liveSnapshot(chase([2, 2, 2, 2, 2, 2]).m).result, { type: 'tie', winner: null, by: '', n: 0, balls: 0, note: '' });
  const rain = E.setOverride(chase([1]).m, { type: 'noresult', winner: null, text: '  Abandoned:\nrain  ' });
  assert.deepEqual(liveSnapshot(rain).result, { type: 'noresult', winner: null, by: '', n: 0, balls: 0, note: 'Abandoned: rain' });
  assert.equal(liveSnapshot(rain).status, 'done');
  const given = E.setOverride(chase([1]).m, { type: 'win', winner: 1, text: null });
  assert.deepEqual(liveSnapshot(given).result, { type: 'win', winner: 1, by: '', n: 0, balls: 0, note: '' });
});

test('a Test match: four innings, each side\'s 1st and 2nd, an innings win', () => {
  const g = start({ format: 'Test', pps: 2 });
  g.open('A1', 'A2', 'H1');
  for (let i = 0; i < 5; i += 1) g.ball(6);
  g.ev({ t: 'declare' });
  g.next().open('H1', 'H2', 'A1').ball(1).ev({ t: 'ball', runs: 0, wicket: { type: 'bowled', out: null, fielder: null } });
  g.m = E.startNext(g.m, true); // follow-on
  g.open('H1', 'H2', 'A1').ev({ t: 'ball', runs: 0, wicket: { type: 'bowled', out: null, fielder: null } });
  const s = liveSnapshot(g.m);
  assert.deepEqual(s.innings.map((c) => [c.team, c.no]), [[0, 1], [1, 1], [1, 2]]);
  assert.equal(s.innings[0].declared, true);
  assert.equal(s.overs, null);
  assert.equal(s.format, 'Test');
  assert.deepEqual(s.result, { type: 'win', winner: 0, by: 'innings', n: 29, balls: 0, note: '' });
});

test('before the openers are picked there is a score of 0 and nothing else', () => {
  const s = liveSnapshot(start().m);
  assert.equal(s.now, null);
  assert.deepEqual([s.innings[0].runs, s.innings[0].overs, s.innings[0].bat.length], [0, '0.0', 0]);
  assert.equal(s.status, 'live');
});

test('only match data leaves the phone: no ids, venue, date or settings', () => {
  const g = start().open().ball(1);
  const text = JSON.stringify(liveSnapshot(g.m));
  assert.ok(!text.includes('Secret Ground'));
  assert.ok(!text.includes('2026-12-25'));
  assert.ok(!/"pid"|"playerId"|"meta"|"config"|"events"/.test(text));
  assert.deepEqual(Object.keys(liveSnapshot(g.m)).sort(), ['bpo', 'format', 'innings', 'now', 'overs', 'result', 'status', 'teams', 'title', 'toss', 'v']);
});

test('long and odd names are cut to what the server takes', () => {
  assert.equal(clip('  a\tb\n c\u0000d ', 10), 'a b c d');
  assert.equal(Array.from(clip('क'.repeat(80), 60)).length, 60);
  assert.equal(Array.from(clip('😀'.repeat(80), 60)).length, 60);
  const long = 'N'.repeat(200);
  const g = start({ names: [long, '   '] }).open(long, 'B', long);
  const s = liveSnapshot(g.m);
  assert.equal(s.teams[0].length, LIVE_MAX.name);
  assert.equal(s.teams[1], '?');
  assert.ok(s.title.length <= LIVE_MAX.title);
  assert.equal(s.innings[0].bat[0].name.length, LIVE_MAX.name);
  assert.equal(s.now.bowler.name.length, LIVE_MAX.name);
});

test('a snapshot always fits the size limit: big cards are cut, the score stays', () => {
  const g = start({ overs: 50, pps: 60 }).open('क'.repeat(60), 'ख'.repeat(60), 'ग'.repeat(60));
  for (let i = 0; i < 45; i += 1) {
    g.ev({ t: 'ball', runs: 0, wicket: { type: 'caught', out: null, fielder: g.sum().bowler } });
    g.batter(`${'क'.repeat(50)}${i}`);
    if (g.sum().needs === 'bowler') g.bowler(`${'ग'.repeat(50)}${i}`);
  }
  const s = liveSnapshot(g.m);
  assert.ok(new TextEncoder().encode(JSON.stringify(s)).length <= LIVE_MAX.bytes);
  assert.equal(s.innings[0].wkts, 45);
  assert.ok(s.innings[0].bat.length <= LIVE_MAX.rows);
  const tiny = fitSnapshot(s, 3000);
  assert.ok(new TextEncoder().encode(JSON.stringify(tiny)).length <= 3000);
  assert.equal(tiny.innings[0].wkts, 45);
  assert.ok(tiny.now.striker);
});

// A sample for trying the server by hand: LIVE_SAMPLE=path npm test
if (process.env.LIVE_SAMPLE) {
  const g = start().open().ball(4).ball(1).caught('Imran').batter('Chand').ball(2);
  writeFileSync(process.env.LIVE_SAMPLE, JSON.stringify(liveSnapshot(g.m)));
}
