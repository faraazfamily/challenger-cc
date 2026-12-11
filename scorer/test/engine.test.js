// Cricket rules for the scoring engine. Run: npm test (in scorer/).
// Every rule a scorer can get wrong lives here, so a fix stays fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { playerStats, teamRecords } from '../src/stats.js';

// ---- a tiny match builder ----
function match({ format = 'Custom', overs = 2, pps = 11, tossWinner = 0, elected = 'bat', ...cfg } = {}) {
  const base = E.defaultConfig(format);
  const config = { ...base, format, ...(format === 'Test' ? {} : { overs, maxBowlerOvers: null }), playersPerSide: pps, ...cfg };
  return new Game(E.createMatch({
    config,
    teams: [{ name: 'Asad', players: [] }, { name: 'Hamid', players: [] }],
    toss: { winner: tossWinner, elected },
    meta: { date: '2026-11-16', venue: '' },
  }));
}

class Game {
  constructor(m) { this.m = m; }
  pid(team, name) { const r = E.withPlayer(this.m, team, { name }); this.m = r.m; return r.pid; }
  get inn() { return this.m.innings.length - 1; }
  get bat() { return this.m.innings[this.inn].team; }
  get s() { return E.summarize(this.m, this.inn); }
  ev(e) { this.m = E.addEvent(this.m, e); return this; }
  open(striker, non, bowler) {
    return this.ev({ t: 'open', striker: this.pid(this.bat, striker), nonStriker: this.pid(this.bat, non), bowler: this.pid(1 - this.bat, bowler) });
  }
  bowler(name) { return this.ev({ t: 'bowler', pid: this.pid(1 - this.bat, name) }); }
  batter(name) { return this.ev({ t: 'bat', pid: this.pid(this.bat, name) }); }
  // runs off the bat; 4 and 6 count as boundaries
  ball(runs = 0, extra) { return this.ev({ t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined, ...extra }); }
  balls(...list) { list.forEach((r) => this.ball(r)); return this; }
  wd(runs = 0) { return this.ball(runs, { extra: 'wd' }); }
  nb(runs = 0, nbOff = 'bat') { return this.ball(runs, { extra: 'nb', nbOff }); }
  bye(runs) { return this.ball(runs, { extra: 'b', boundary: undefined }); }
  legbye(runs) { return this.ball(runs, { extra: 'lb', boundary: undefined }); }
  out(type, extra = {}) {
    const { fielder, runs = 0, who, ...rest } = extra;
    const w = { type, out: who ? this.s.batters.find((b) => b.name === who).pid : null, fielder: fielder ? this.pid(1 - this.bat, fielder) : null };
    return this.ev({ t: 'ball', runs, wicket: w, ...rest });
  }
  next(followOn = false) { this.m = E.startNext(this.m, followOn); return this; }
  name(pid) { return this.s.batters.find((b) => b.pid === pid)?.name; }
  get striker() { return this.name(this.s.striker); }
  get nonStriker() { return this.name(this.s.nonStriker); }
  batterRow(n) { return this.s.batters.find((b) => b.name === n); }
  bowlerRow(n) { return this.s.bowlers.find((b) => b.name === n); }
}

// ---------------------------------------------------------------- strike
test('odd runs change ends, even runs and boundaries do not', () => {
  const g = match().open('A', 'B', 'X');
  g.ball(1); assert.equal(g.striker, 'B');
  g.ball(2); assert.equal(g.striker, 'B');
  g.ball(4); assert.equal(g.striker, 'B');
  g.ball(3); assert.equal(g.striker, 'A');
  g.ball(6); assert.equal(g.striker, 'A');
});

test('ends change at the end of the over, and a new bowler is needed', () => {
  const g = match().open('A', 'B', 'X').balls(0, 0, 0, 0, 0, 1);
  // single off the 6th ball: A and B crossed (B on strike), then the over ended (A on strike)
  assert.equal(g.striker, 'A');
  assert.equal(g.s.needs, 'bowler');
});

test('the same bowler cannot bowl two overs in a row; the quota is enforced', () => {
  const g = match({ overs: 10, maxBowlerOvers: 1 }).open('A', 'B', 'X').balls(0, 0, 0, 0, 0, 0);
  assert.match(g.s.bowlerOptions.find((p) => p.name === 'X').blocked, /last over/);
  g.bowler('Y').balls(0, 0, 0, 0, 0, 0);
  const x = g.s.bowlerOptions.find((p) => p.name === 'X');
  assert.match(x.blocked, /quota/);
});

// ---------------------------------------------------------------- extras
test('wide: one run to extras and the bowler, not a ball faced, over not advanced', () => {
  const g = match().open('A', 'B', 'X').wd();
  assert.equal(g.s.runs, 1);
  assert.equal(g.s.legal, 0);
  assert.equal(g.batterRow('A').balls, 0);
  assert.equal(g.bowlerRow('X').runs, 1);
  assert.equal(g.s.extras.wd, 1);
});

test('wide with a run taken: 2 to extras, batters change ends', () => {
  const g = match().open('A', 'B', 'X').wd(1);
  assert.equal(g.s.runs, 2);
  assert.equal(g.s.extras.wd, 2);
  assert.equal(g.striker, 'B');
  assert.equal(g.batterRow('A').runs, 0);
});

test('wide to the boundary: 5 wides, no change of ends', () => {
  const g = match().open('A', 'B', 'X').wd(4);
  assert.equal(g.s.runs, 5);
  assert.equal(g.striker, 'A');
  assert.equal(g.batterRow('A').fours, 0);
});

test('no-ball: 1 extra, runs off the bat to the batter, ball faced, not a legal ball, free hit next', () => {
  const g = match().open('A', 'B', 'X').nb(4);
  assert.equal(g.s.runs, 5);
  assert.equal(g.s.extras.nb, 1);
  assert.equal(g.batterRow('A').runs, 4);
  assert.equal(g.batterRow('A').fours, 1);
  assert.equal(g.batterRow('A').balls, 1);
  assert.equal(g.s.legal, 0);
  assert.equal(g.bowlerRow('X').runs, 5);
  assert.equal(g.s.freeHit, true);
});

test('no-ball with byes: byes go to extras, the bowler is charged only the no-ball', () => {
  const g = match().open('A', 'B', 'X').nb(2, 'b');
  assert.equal(g.s.runs, 3);
  assert.equal(g.s.extras.b, 2);
  assert.equal(g.batterRow('A').runs, 0);
  assert.equal(g.bowlerRow('X').runs, 1);
});

test('free hit carries over a wide, ends after a legal ball', () => {
  const g = match().open('A', 'B', 'X').nb(0);
  g.wd(); assert.equal(g.s.freeHit, true);
  g.ball(0); assert.equal(g.s.freeHit, false);
});

test('on a free hit only run-out type dismissals are allowed', () => {
  const keys = E.allowedWickets(undefined, true).map((w) => w.key);
  assert.ok(keys.includes('run out'));
  assert.ok(!keys.includes('bowled'));
  assert.ok(!keys.includes('caught'));
  const wide = E.allowedWickets('wd', false).map((w) => w.key);
  assert.ok(wide.includes('stumped') && !wide.includes('lbw'));
});

test('byes and leg byes: to extras, not the bowler, ball faced, count as dot balls for the bowler', () => {
  const g = match().open('A', 'B', 'X').bye(1).legbye(2);
  assert.equal(g.s.runs, 3);
  assert.equal(g.s.extras.b, 1);
  assert.equal(g.s.extras.lb, 2);
  assert.equal(g.bowlerRow('X').runs, 0);
  assert.equal(g.bowlerRow('X').dots, 2);
  assert.equal(g.batterRow('A').balls, 1);
  assert.equal(g.batterRow('B').balls, 1);
});

test('a maiden: no runs charged to the bowler in a 6-ball over (byes do not spoil it)', () => {
  const g = match().open('A', 'B', 'X').balls(0, 0, 0, 0).bye(1).ball(0);
  assert.equal(g.bowlerRow('X').maidens, 1);
  const h = match().open('A', 'B', 'X').balls(0, 0, 0, 0).wd().balls(0, 0);
  assert.equal(h.bowlerRow('X').maidens, 0);
});

test('bowler wides and no-balls are counted per delivery', () => {
  const g = match().open('A', 'B', 'X').wd(2).wd().nb(1);
  assert.equal(g.bowlerRow('X').wd, 2);
  assert.equal(g.bowlerRow('X').nb, 1);
  assert.equal(g.s.extras.wd, 4);
});

test('penalty runs go to the batting side as extras', () => {
  const g = match().open('A', 'B', 'X').ev({ t: 'pen', runs: 5 });
  assert.equal(g.s.runs, 5);
  assert.equal(g.s.extras.pen, 5);
});

// ---------------------------------------------------------------- wickets
test('bowled: wicket to the bowler, new batter needed, fall of wicket recorded', () => {
  const g = match().open('A', 'B', 'X').ball(2).out('bowled');
  assert.equal(g.bowlerRow('X').wk, 1);
  assert.equal(g.batterRow('A').how, 'b X');
  assert.equal(g.s.needs, 'batter');
  assert.deepEqual(g.s.fow.map((f) => [f.wkt, f.score, f.name, f.over]), [[1, 2, 'A', '0.2']]);
});

test('caught: the new batter takes strike (Law 18.11)', () => {
  const g = match().open('A', 'B', 'X').out('caught', { fielder: 'Y' }).batter('C');
  assert.equal(g.striker, 'C');
  assert.equal(g.batterRow('A').how, 'c Y b X');
});

test('caught and bowled', () => {
  const g = match().open('A', 'B', 'X').out('caught', { fielder: 'X' });
  assert.equal(g.batterRow('A').how, 'c & b X');
});

test('wicket on the last ball of the over: the new batter goes to the non-striker end', () => {
  const g = match().open('A', 'B', 'X').balls(0, 0, 0, 0, 0).out('bowled').batter('C');
  assert.equal(g.striker, 'B');
  assert.equal(g.nonStriker, 'C');
});

test('run out of the non-striker after a completed run: run counts, not the bowler\'s wicket', () => {
  const g = match().open('A', 'B', 'X').out('run out', { who: 'B', runs: 1, fielder: 'Y' });
  assert.equal(g.s.runs, 1);
  assert.equal(g.batterRow('A').runs, 1);
  assert.equal(g.batterRow('B').status, 'out');
  assert.equal(g.bowlerRow('X').wk, 0);
  assert.equal(g.s.legal, 1);
});

test('stumped off a wide: wide run counts and the bowler gets the wicket', () => {
  const g = match().open('A', 'B', 'X').out('stumped', { extra: 'wd', fielder: 'K' });
  assert.equal(g.s.runs, 1);
  assert.equal(g.s.wickets, 1);
  assert.equal(g.bowlerRow('X').wk, 1);
  assert.equal(g.s.legal, 0);
});

test('fielding: catches, stumpings and run outs are credited', () => {
  const g = match().open('A', 'B', 'X').out('caught', { fielder: 'Y' }).batter('C').out('stumped', { fielder: 'K' }).batter('D').out('run out', { fielder: 'Y' });
  const f = Object.fromEntries(g.s.fielding.map((x) => [g.s.fieldingPlayers.find((p) => p.pid === x.pid).name, x]));
  assert.equal(f.Y.catches, 1);
  assert.equal(f.Y.runOuts, 1);
  assert.equal(f.K.stumpings, 1);
});

test('retired hurt can come back; retired out is a wicket', () => {
  const g = match().open('A', 'B', 'X').ball(2);
  const a = g.s.striker;
  g.ev({ t: 'retire', pid: a, hurt: true }).batter('C');
  assert.equal(g.s.wickets, 0);
  g.out('bowled');
  g.ev({ t: 'bat', pid: a });
  assert.equal(g.batterRow('A').status, 'batting');
  assert.equal(g.batterRow('A').runs, 2);
  g.ev({ t: 'retire', pid: a, hurt: false });
  assert.equal(g.s.wickets, 2);
});

test('all out after (players a side - 1) wickets', () => {
  const g = match({ pps: 3 }).open('A', 'B', 'X').out('bowled').batter('C').out('bowled');
  assert.equal(g.s.complete, true);
  assert.equal(g.s.reason, 'allout');
});

// ---------------------------------------------------------------- results (limited overs)
function chaseTo(g, plan) { g.next().open('P', 'Q', 'A1'); plan(g); return E.matchResult(g.m); }

test('innings ends when the overs run out', () => {
  const g = match({ overs: 1 }).open('A', 'B', 'X').balls(1, 1, 1, 1, 1, 1);
  assert.equal(g.s.complete, true);
  assert.equal(g.s.reason, 'overs');
  assert.equal(E.nextStep(g.m).kind, 'next');
});

test('chase won mid-over: by wickets, with balls left', () => {
  const g = match({ overs: 1 }).open('A', 'B', 'X').balls(4, 0, 0, 0, 0, 0);
  const r = chaseTo(g, (h) => h.balls(4, 1));
  assert.equal(r.text, 'Hamid won by 10 wickets (4 balls left)');
  assert.equal(r.winner, 1);
});

test('defending side wins by runs', () => {
  const g = match({ overs: 1 }).open('A', 'B', 'X').balls(6, 0, 0, 0, 0, 0);
  const r = chaseTo(g, (h) => h.balls(1, 0, 0, 0, 0, 0));
  assert.equal(r.text, 'Asad won by 5 runs');
});

test('scores level when the chase ends: tie', () => {
  const g = match({ overs: 1 }).open('A', 'B', 'X').balls(4, 0, 0, 0, 0, 0);
  const r = chaseTo(g, (h) => h.balls(4, 0, 0, 0, 0, 0));
  assert.equal(r.type, 'tie');
});

test('chasing side all out short: the other side wins by runs', () => {
  const g = match({ overs: 2, pps: 3 }).open('A', 'B', 'X').balls(6, 0, 0, 0, 0, 0);
  const r = chaseTo(g, (h) => h.out('bowled').batter('R').out('bowled'));
  assert.equal(r.text, 'Asad won by 6 runs');
});

test('a chase stopped early (rain / time) is not given to the fielding side', () => {
  const g = match({ overs: 2 }).open('A', 'B', 'X').balls(6, 0, 0, 0, 0, 0);
  const r = chaseTo(g, (h) => h.ball(1).ev({ t: 'end' }));
  assert.notEqual(r.type, 'win');
});

test('revised target and overs (rain): the chase is judged on the new numbers', () => {
  const g = match({ overs: 2 }).open('A', 'B', 'X').balls(6, 6, 6, 0, 0, 0).bowler('Y').balls(0, 0, 0, 0, 0, 0);
  g.next().open('P', 'Q', 'A1');
  g.m = E.reviseTarget(g.m, 10, 1);
  g.balls(4, 4, 2);
  assert.equal(E.matchResult(g.m).winner, 1);
});

test('a ball after the target is reached is ignored by the summary', () => {
  const g = match({ overs: 1 }).open('A', 'B', 'X').balls(1, 0, 0, 0, 0, 0);
  g.next().open('P', 'Q', 'A1').balls(4, 6);
  assert.equal(g.s.runs, 4);
  assert.equal(g.s.legal, 1);
});

test('undo removes the last ball, and the batter who came in after a wicket', () => {
  const g = match().open('A', 'B', 'X').ball(1).out('bowled').batter('C');
  g.m = E.undo(g.m);
  assert.equal(g.s.wickets, 0);
  assert.equal(g.s.runs, 1);
  assert.equal(g.s.legal, 1);
  g.m = E.undo(g.m);
  assert.equal(g.s.runs, 0);
});

test('undo at the start of an innings goes back to the previous innings', () => {
  const g = match({ overs: 1 }).open('A', 'B', 'X').balls(1, 1, 1, 1, 1, 1).next();
  g.m = E.undo(g.m);
  assert.equal(g.m.innings.length, 1);
  g.m = E.undo(g.m);
  assert.equal(g.s.legal, 5);
});

// ---------------------------------------------------------------- Test matches
function testMatch(lead = 200) { return match({ format: 'Test', pps: 3, followOnLead: lead }); }
// a quick innings: n runs then two wickets (3 a side)
function inns(g, runs, names) {
  g.open(names[0], names[1], names[2]);
  if (runs) g.ball(runs > 6 ? 6 : runs);
  let left = runs - (runs > 6 ? 6 : runs);
  while (left > 0) { const r = Math.min(6, left); g.ball(r); left -= r; }
  g.out('bowled');
  if (g.s.needs === 'batter') g.batter(names[3]);
  g.out('bowled');
  return g;
}

test('Test: no over limit, two innings a side, lead / trail line', () => {
  const g = testMatch();
  inns(g, 12, ['A', 'B', 'X', 'C']);
  assert.equal(g.s.limit, null);
  assert.equal(E.nextStep(g.m).kind, 'next');
  g.next(); inns(g, 6, ['P', 'Q', 'A1', 'R']);
  g.next().open('A', 'B', 'X');
  assert.match(E.situation(g.m), /Asad lead by 6/);
});

test('Test: follow-on offered with a big enough lead, and the innings win', () => {
  const g = testMatch(10);
  inns(g, 30, ['A', 'B', 'X', 'C']);
  g.next(); inns(g, 6, ['P', 'Q', 'A1', 'R']);
  assert.equal(E.nextStep(g.m).kind, 'followon');
  g.next(true);
  assert.equal(g.m.innings[2].team, 1); // Hamid bat again
  inns(g, 4, ['P', 'Q', 'A1', 'R']);
  const r = E.matchResult(g.m);
  assert.equal(r.winner, 0);
  assert.equal(r.text, 'Asad won by an innings and 20 runs');
});

test('Test: 4th innings chase, and a draw when time runs out', () => {
  const g = testMatch();
  inns(g, 12, ['A', 'B', 'X', 'C']);
  g.next(); inns(g, 18, ['P', 'Q', 'A1', 'R']);
  g.next(); inns(g, 12, ['A', 'B', 'X', 'C']);
  g.next().open('P', 'Q', 'A1');
  assert.equal(g.s.target, 7);
  g.ball(2).ev({ t: 'end' });
  assert.equal(E.matchResult(g.m).type, 'draw');
});

test('Test: declaration closes the innings', () => {
  const g = testMatch();
  g.open('A', 'B', 'X').ball(4).ev({ t: 'declare' });
  assert.equal(g.s.complete, true);
  assert.equal(g.s.declared, true);
  assert.equal(E.scoreString(g.m, 0), '4/0d');
});

// ---------------------------------------------------------------- stats across matches
function finished() {
  const g = match({ overs: 1 }).open('A', 'B', 'X').balls(4, 0, 1, 0, 6, 0);
  g.next().open('P', 'Q', 'A').out('caught', { fielder: 'B' }).batter('R').balls(1, 0, 0, 0, 0);
  return g.m;
}

test('player and team stats count finished matches only', () => {
  const live = match().open('A', 'B', 'X').ball(6).m;
  const rows = [{ state: finished() }, { state: live }];
  const p = Object.fromEntries(playerStats(rows).map((x) => [`${x.team}:${x.name}`, x]));
  assert.equal(p['Asad:A'].bat.runs, 5); // 4, 0, 1 (the live match's 6 is left out)
  assert.equal(p['Asad:A'].matches, 1);
  assert.equal(p['Asad:A'].bowl.wk, 1);
  assert.equal(p['Asad:B'].field.catches, 1);
  const t = Object.fromEntries(teamRecords(rows).map((x) => [x.name, x]));
  assert.equal(t.Asad.w, 1);
  assert.equal(t.Hamid.l, 1);
});

test('batting average needs a dismissal; ducks and high score', () => {
  const rows = [{ state: finished() }];
  const p = Object.fromEntries(playerStats(rows).map((x) => [`${x.team}:${x.name}`, x]));
  assert.equal(p['Hamid:P'].bat.ducks, 1);
  assert.equal(p['Asad:A'].bat.avg, null);
  assert.equal(p['Asad:A'].bat.hsText, '5*');
});

test('a batter who is out (or at the crease) cannot be sent in again', () => {
  const g = match().open('A', 'B', 'X').out('bowled');
  const a = g.s.batters.find((b) => b.name === 'A').pid;
  const bPid = g.s.nonStriker;
  g.ev({ t: 'bat', pid: a });
  assert.equal(g.s.needs, 'batter');
  g.ev({ t: 'bat', pid: bPid });
  assert.equal(g.s.needs, 'batter');
  g.batter('C');
  assert.equal(g.s.needs, null);
});

test('engine words: every English sentence is in the translations, word for word', async () => {
  const { readFileSync } = await import('node:fs');
  const en = JSON.parse(readFileSync(new URL('../src/en.json', import.meta.url), 'utf8'));
  for (const [k, v] of Object.entries(E.ENGINE_EN)) assert.equal(en[`k_sc_e_${k}`], v, k);
});

test('the engine speaks the chosen language, and inEnglish() always gives English (for the PDF)', () => {
  const g = match({ overs: 1 }).open('A', 'B', 'X').out('bowled');
  E.setSay((k, v) => `[${k}]${v ? Object.values(v).join(',') : ''}`);
  try {
    assert.equal(g.batterRow('A').how, '[how_b]X');
    assert.equal(E.inEnglish(() => E.summarize(g.m, 0).batters[0].how), 'b X');
    assert.equal(E.inEnglish(() => E.tossText(g.m)), 'Asad won the toss and opted to Bat first.');
  } finally {
    E.setSay(null);
  }
});

test('a result picked by hand with no note is worded in the current language', () => {
  const g = match().open('A', 'B', 'X');
  g.m = E.setOverride(g.m, { type: 'win', winner: 1, text: null });
  assert.equal(E.matchResult(g.m).text, 'Hamid won');
  assert.equal(E.nextStep(g.m).result.text, 'Hamid won');
  g.m = E.setOverride(g.m, { type: 'noresult', winner: null, text: 'rain stopped play' });
  assert.equal(E.matchResult(g.m).text, 'rain stopped play');
});
