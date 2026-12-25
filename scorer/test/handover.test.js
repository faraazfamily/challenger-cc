// Match hand-over files, restore rules and the shared score text. Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../src/engine.js';
import * as H from '../src/handover.js';
import { liveScoreText } from '../src/livetext.js';

const en = JSON.parse(readFileSync(new URL('../src/en.json', import.meta.url), 'utf8'));
const tr = (key, vars) => (en[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m));

// A 2-over match with named players; `balls` are runs off the bat, bowlers alternate each over.
function play(balls) {
  let m = E.createMatch({
    config: { ...E.defaultConfig('Custom'), format: 'Custom', overs: 2, maxBowlerOvers: null, playersPerSide: 11 },
    teams: [{ name: 'Asad XI', players: [] }, { name: 'Hamid XI', players: [] }],
    toss: { winner: 0, elected: 'bat' },
    meta: { date: '2026-11-16', venue: '' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const open = () => {
    const bat = m.innings[m.innings.length - 1].team;
    const ev = { t: 'open', striker: pid(bat, `S${bat}`), nonStriker: pid(bat, `N${bat}`), bowler: pid(1 - bat, `X${bat}`) };
    m = E.addEvent(m, ev);
  };
  open();
  for (const runs of balls) {
    let s = E.summarize(m, m.innings.length - 1);
    if (s.complete) { m = E.startNext(m); open(); s = E.summarize(m, m.innings.length - 1); }
    if (s.needs === 'bowler') { const ev = { t: 'bowler', pid: pid(1 - s.team, s.completedOvers.length % 2 ? `Y${s.team}` : `X${s.team}`) }; m = E.addEvent(m, ev); }
    m = E.addEvent(m, runs === 4 || runs === 6 ? { t: 'ball', runs, boundary: runs } : { t: 'ball', runs });
  }
  return m;
}
const row = (state, extra = {}) => ({ id: 'abc123xyz', archived: false, created_at: '2026-11-16T10:00:00.000Z', updated_at: '2026-11-16T11:00:00.000Z', state, ...extra });

test('a match file carries one match in the backup shape, and reads back the same', () => {
  const m = play([1, 0, 4, 2, 0, 6, 1]);
  const text = H.matchFileText(row(m, { archived: true }));
  const data = JSON.parse(text);
  assert.equal(data.kind, H.BACKUP_KIND);
  assert.equal(data.version, H.BACKUP_VERSION);
  assert.equal(data.single, true);
  assert.equal(data.matches.length, 1);
  const got = H.readMatchFile(text);
  assert.equal(got.single, true);
  assert.equal(got.rows[0].id, 'abc123xyz');
  assert.equal(got.rows[0].archived, false); // the other phone must see it in History
  assert.equal(got.rows[0].updated_at, '2026-11-16T11:00:00.000Z');
  assert.deepEqual(got.rows[0].state, m);
  assert.ok(text.length < 20000, 'a short match is a small file');
});

test('an old-style backup (no "single") still reads, and skips a match that cannot be opened', () => {
  const m = play([1, 2, 3]);
  const text = JSON.stringify({ kind: H.BACKUP_KIND, version: 1, saved_at: 'x', matches: [row(m), { id: 'broken01', state: { innings: [], teams: [] } }, row(m)] });
  const got = H.readMatchFile(text);
  assert.equal(got.single, false);
  assert.equal(got.rows.length, 1); // the broken one and the repeated id are left out
  assert.equal(H.readMatchFile(H.backupFileText([])).rows.length, 0);
});

test('bad files are refused with a reason', () => {
  const m = play([1]);
  const code = (fn) => { try { fn(); return 'ok'; } catch (e) { assert.ok(e instanceof H.FileError); return e.code; } };
  assert.equal(code(() => H.readMatchFile('not json at all')), 'not_backup');
  assert.equal(code(() => H.readMatchFile('[1,2,3]')), 'not_backup');
  assert.equal(code(() => H.readMatchFile(JSON.stringify({ kind: 'something-else', version: 1, matches: [] }))), 'not_backup');
  assert.equal(code(() => H.readMatchFile(JSON.stringify({ kind: H.BACKUP_KIND, matches: [row(m)] }))), 'not_backup'); // no version
  assert.equal(code(() => H.readMatchFile(JSON.stringify({ kind: H.BACKUP_KIND, version: 2, single: true, matches: [row(m)] }))), 'newer');
  const good = H.matchFileText(row(m));
  assert.equal(code(() => H.readMatchFile(good, H.MAX_MATCH_FILE + 1)), 'too_big');
  assert.equal(code(() => H.readMatchFile(good, H.MAX_MATCH_FILE)), 'ok');
  assert.equal(code(() => H.readMatchFile(H.backupFileText([row(m)]), H.MAX_MATCH_FILE + 1)), 'ok'); // a whole backup may be bigger
  assert.equal(code(() => H.readMatchFile(H.backupFileText([row(m)]), H.MAX_BACKUP_FILE + 1)), 'too_big');
  const two = JSON.stringify({ kind: H.BACKUP_KIND, version: 1, single: true, matches: [row(m), row(m, { id: 'other999' })] });
  assert.equal(code(() => H.readMatchFile(two)), 'broken');
  const bad = (change) => { const r = JSON.parse(JSON.stringify(row(m))); change(r); return JSON.stringify({ kind: H.BACKUP_KIND, version: 1, single: true, matches: [r] }); };
  assert.equal(code(() => H.readMatchFile(bad((r) => { r.id = '../../etc'; }))), 'broken');
  assert.equal(code(() => H.readMatchFile(bad((r) => { delete r.state.config; }))), 'broken');
  assert.equal(code(() => H.readMatchFile(bad((r) => { r.state.teams.pop(); }))), 'broken');
  assert.equal(code(() => H.readMatchFile(bad((r) => { r.state.innings[0].events = 'x'; }))), 'broken');
  assert.equal(code(() => H.readMatchFile(bad((r) => { r.state.innings = []; }))), 'broken');
  assert.equal(code(() => H.readMatchFile(bad((r) => { r.state = null; }))), 'broken');
});

test('incoming matches: new ones are added, identical ones ignored, different ones asked about', () => {
  const mine = play([1, 0, 4]);
  const further = play([1, 0, 4, 2, 0, 6, 1]);
  const phone = { abc123xyz: row(mine) };
  const existing = (id) => phone[id] || null;
  const a = H.sortIncoming([row(mine)], existing);
  assert.deepEqual([a.fresh.length, a.same.length, a.clashes.length], [0, 1, 0]);
  const b = H.sortIncoming([row(further), row(further, { id: 'newone77' })], existing);
  assert.deepEqual([b.fresh.length, b.same.length, b.clashes.length], [1, 0, 1]);
  assert.equal(b.fresh[0].id, 'newone77');
  assert.equal(b.clashes[0].existing.state, mine);
  assert.equal(b.clashes[0].incoming.state, further);
});

test('the two copies are described by score, overs and number of entries', () => {
  const m = play([1, 0, 4, 2, 0, 6, 1]);
  const brief = H.matchBrief(m);
  assert.deepEqual(brief.innings, [{ team: 'Asad XI', score: '14/0', overs: '1.1' }]);
  assert.equal(brief.events, 9); // open + 7 balls + the 2nd over's bowler
});

test('file name: plain letters, both teams and the date', () => {
  assert.equal(H.matchFileName(play([1])), 'match-asad-xi-v-hamid-xi-2026-11-16');
  assert.equal(H.matchFileName({ teams: [{ name: 'चैलेंजर्स' }, { name: 'اسد' }], meta: {} }), 'match');
});

test('score message at the end of an over lists that over, the score and the run rate', () => {
  const m = play([1, 0, 4, 2, 0, 6]);
  const text = liveScoreText(m, tr, { overNo: 1 });
  assert.equal(text, ['Asad XI v/s Hamid XI', 'End of over 1: 1 0 4 2 0 6', 'Asad XI 13/0 (1.0 ov)', 'S0 1* (1), N0 12 (5)', 'Run rate 13.00'].join('\n'));
});

test('score message mid-over in a chase: this over, both rates and what is needed', () => {
  const m = play([1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 4, 0]); // 18 all told, then 4/0 after 0.2 chasing 19
  const lines = liveScoreText(m, tr).split('\n');
  assert.equal(lines[1], 'Hamid XI 4/0 (0.2 ov)');
  assert.ok(lines.includes('This over: 4 0'));
  assert.ok(lines.some((l) => l.startsWith('Run rate 12.00 · Required rate 9.00')));
  assert.equal(lines.at(-1), 'Hamid XI need 15 runs from 10 balls');
});

test('score message for a finished match ends with the result', () => {
  const m = play([1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 6, 6, 6, 4]);
  const lines = liveScoreText(m, tr).split('\n');
  assert.equal(lines[1], 'Hamid XI 22/0 (0.4 ov)');
  assert.match(lines.at(-1), /Hamid XI won by 10 wickets/);
  assert.equal(lines.length, 3);
});
