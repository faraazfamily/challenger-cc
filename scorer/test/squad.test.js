// Club squad list, the "use English letters" check, "Same teams again" and the result card's
// numbers. Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { squadNames, savedSquad, loadSquad, otherScript, rematchSeed } from '../src/squad.js';
import { cardData, cardName } from '../src/resultcard.js';

const memory = (init = {}) => {
  const data = { ...init };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
};
const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

test('squad names: the website spelling, trimmed, no doubles, junk skipped', () => {
  const list = [{ id: 1, name: '  Faraaz   Khan ' }, { id: 2, name: 'faraaz khan' }, { id: 3, name: '' }, null, { id: 4 }, { id: 5, name: 'Asad' }, 'Hamid'];
  assert.deepEqual(squadNames(list), ['Faraaz Khan', 'Asad', 'Hamid']);
  assert.deepEqual(squadNames({ error: 'x' }), []);
  assert.deepEqual(squadNames(null), []);
  assert.equal(squadNames(Array.from({ length: 500 }, (_, k) => ({ name: `P${k}` }))).length, 300);
});

test('squad: loaded once, saved with the date, read back with no network', async () => {
  const storage = memory();
  assert.equal(savedSquad(storage), null);
  const calls = [];
  const fetcher = async (url) => { calls.push(url); return { ok: true, json: async () => [{ name: 'Asad' }, { name: 'Hamid' }] }; };
  const got = await loadSquad('https://club.example', { fetcher, storage, now: () => new Date('2026-12-24T10:00:00Z') });
  assert.deepEqual(calls, ['https://club.example/api/players']);
  assert.deepEqual(got, { names: ['Asad', 'Hamid'], at: '2026-12-24T10:00:00.000Z' });
  assert.deepEqual(savedSquad(storage), got); // offline from here on
});

test('squad: a failed or empty load says why and keeps the copy already on the phone', async () => {
  const storage = memory();
  await loadSquad('', { fetcher: reply([{ name: 'Asad' }]), storage });
  const before = storage.data.cs_squad;
  await assert.rejects(loadSquad('', { fetcher: reply({}, false), storage }), (e) => e.code === 'network');
  await assert.rejects(loadSquad('', { fetcher: async () => { throw new TypeError('offline'); }, storage }), (e) => e.code === 'network');
  await assert.rejects(loadSquad('', { fetcher: reply([]), storage }), (e) => e.code === 'empty');
  await assert.rejects(loadSquad('', { fetcher: reply('<html>'), storage }), (e) => e.code === 'empty');
  assert.equal(storage.data.cs_squad, before);
});

test('squad: a server that never answers is given up on, and reported as slow', async () => {
  const fetcher = (url, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted'))); });
  await assert.rejects(loadSquad('', { fetcher, storage: memory(), wait: 20 }), (e) => e.code === 'slow');
});

test('squad: broken saved data is treated as nothing saved', () => {
  assert.equal(savedSquad(memory({ cs_squad: '{oops' })), null);
  assert.equal(savedSquad(memory({ cs_squad: '{"names":[]}' })), null);
  assert.equal(savedSquad(memory({ cs_squad: '"text"' })), null);
  assert.equal(savedSquad({ getItem() { throw new Error('blocked'); } }), null);
});

test('names in Devanagari, Arabic or Urdu letters are noticed; English ones are not', () => {
  for (const n of ['असद', 'फ़राज़ Khan', 'أسد', 'فراز', 'ٹیپو']) assert.equal(otherScript(n), true, n);
  for (const n of ['Asad', "O'Brien", 'José', 'M. S. Dhoni-2', '', null, undefined]) assert.equal(otherScript(n), false, String(n));
});

// ---- a finished 1-over match to work with ----
function finished() {
  let m = E.createMatch({
    config: { ...E.defaultConfig('Custom'), overs: 1, maxBowlerOvers: 1, playersPerSide: 6, wideRuns: 2 },
    teams: [{ name: 'The Challengers', players: [{ pid: 'c1', playerId: 7, name: 'Asad' }] }, { name: 'Hamid XI', players: [] }],
    toss: { winner: 0, elected: 'bat' },
    meta: { date: '2026-12-24', venue: 'Azad Maidan' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const add = (ev) => { m = E.addEvent(m, ev); };
  const ball = (runs, wicket) => add({ t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined, wicket });
  add({ t: 'open', striker: pid(0, 'Asad'), nonStriker: pid(0, 'Bilal'), bowler: pid(1, 'Xavier') });
  [6, 4, 1, 0, 2].forEach((r) => ball(r));
  ball(0, { type: 'bowled', out: null, fielder: null });
  m = E.startNext(m);
  add({ t: 'open', striker: pid(1, 'Pervez'), nonStriker: pid(1, 'Qasim'), bowler: pid(0, 'Bilal') });
  [4, 0, 1, 1, 0, 2].forEach((r) => ball(r));
  return m;
}

test('"Same teams again": both sides, players, rules and ground; nothing of the old play', () => {
  const m = finished();
  m.innings[0].revised = { target: null, overs: 1, maxBowlerOvers: 1 };
  const seed = rematchSeed(m);
  assert.equal(seed.format, 'Custom');
  assert.equal(seed.venue, 'Azad Maidan');
  assert.deepEqual(seed.teams.map((x) => x.name), ['The Challengers', 'Hamid XI']);
  assert.deepEqual(seed.teams[0].players, [{ playerId: 7, name: 'Asad' }, { playerId: null, name: 'Bilal' }]);
  assert.deepEqual(seed.teams[1].players.map((p) => p.name), ['Xavier', 'Pervez', 'Qasim']);
  assert.deepEqual([seed.config.overs, seed.config.playersPerSide, seed.config.wideRuns], [1, 6, 2]);
  assert.equal('innings' in seed, false);
  assert.equal('date' in seed, false); // the new match is today's
  seed.config.overs = 99;
  assert.equal(m.config.overs, 1); // a copy: the finished match is not touched
  assert.equal(rematchSeed(null), null);
  assert.equal(rematchSeed({ teams: [] }), null);
});

test('result card: scores, result, best batter and bowler of each side, date and ground', () => {
  const m = finished();
  const d = cardData(m);
  assert.equal(d.done, true);
  assert.equal(d.result, 'The Challengers won by 5 runs');
  assert.deepEqual([d.date, d.venue], ['2026-12-24', 'Azad Maidan']);
  const [a, b] = d.sides;
  assert.deepEqual([a.name, a.score, a.won], ['The Challengers', '13/1 (1.0)', true]);
  assert.deepEqual([b.name, b.score, b.won], ['Hamid XI', '8/0 (1.0)', false]);
  assert.deepEqual(a.batter, { name: 'Asad', figures: '11* (3)' });
  assert.deepEqual(a.bowler, { name: 'Bilal', figures: '0/8 (1.0)' });
  assert.deepEqual(b.batter, { name: 'Pervez', figures: '7* (5)' });
  assert.deepEqual(b.bowler, { name: 'Xavier', figures: '1/13 (1.0)' });
  assert.equal(cardName(m), 'The Challengers vs Hamid XI.png');
});

test('result card: a side that never batted, and a match with no play, still make a card', () => {
  let m = E.createMatch({
    config: { ...E.defaultConfig('Custom'), overs: 1 },
    teams: [{ name: 'असद', players: [] }, { name: 'B', players: [] }],
    toss: { winner: 0, elected: 'bat' },
    meta: { date: '2026-12-24', venue: '' },
  });
  m = E.setOverride(m, { type: 'noresult', winner: null, text: null });
  const d = cardData(m);
  assert.equal(d.result, 'No result');
  assert.deepEqual(d.sides.map((s) => [s.score, s.batter, s.bowler, s.won]), [['0/0 (0.0)', null, null, false], [null, null, null, false]]);
  assert.match(cardName(m), /^[\w ]+\.png$/);
});
