// The speaking scorer: sentence building. Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { ballLine, matchLine, isUndo, pickVoice, spokenLang, sampleLine, resultLine } from '../src/voice.js';

function game(cfg = {}) {
  let m = E.createMatch({
    config: { ...E.defaultConfig('Custom'), overs: 20, maxBowlerOvers: null, playersPerSide: 11, ...cfg },
    teams: [{ name: 'Challengers', players: [] }, { name: 'Rivals', players: [] }],
    toss: { winner: 0, elected: 'bat' }, meta: { date: '2026-12-25', venue: '' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const bat = () => m.innings[m.innings.length - 1].team;
  const sum = () => E.summarize(m, m.innings.length - 1);
  let lang = 'en';
  // every entry returns what would be said
  const step = (fn) => { const before = m; fn(); return matchLine(before, m, lang); };
  const add = (ev) => step(() => { m = E.addEvent(m, ev); });
  const g = {
    get m() { return m; },
    set lang(v) { lang = v; },
    sum,
    open: (s = 'Asad', n = 'Bilal', b = 'Xavier') => add({ t: 'open', striker: pid(bat(), s), nonStriker: pid(bat(), n), bowler: pid(1 - bat(), b) }),
    ball: (runs = 0, extra = {}) => add({ t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined, ...extra }),
    out: (type, o = {}) => add({ t: 'ball', runs: o.runs || 0, extra: o.extra, wicket: { type, out: o.out ? pid(bat(), o.out) : null, fielder: o.fielder ? pid(1 - bat(), o.fielder) : null } }),
    batter: (name) => add({ t: 'bat', pid: pid(bat(), name) }),
    bowler: (name) => add({ t: 'bowler', pid: pid(1 - bat(), name) }),
    add,
    undo: () => step(() => { m = E.undo(m); }),
    next: () => step(() => { m = E.startNext(m); }),
    set: (fn) => step(() => { m = fn(m); }),
  };
  return g;
}

test('runs: short natural lines', () => {
  const g = game();
  assert.equal(g.open(), ''); // picking the openers says nothing
  assert.equal(g.ball(0), 'Dot ball.');
  assert.equal(g.ball(1), 'One run.');
  assert.equal(g.ball(2), 'Two runs.');
  assert.equal(g.ball(3), 'Three runs.');
  assert.equal(g.ball(4), 'Four!');
  assert.equal(g.add({ t: 'ball', runs: 4 }), 'Four runs. End of over 1. Challengers 14 for 0.'); // all run: not a boundary
});

test('a six, and the end of the over with the score', () => {
  const g = game();
  g.open();
  for (let k = 0; k < 5; k++) g.ball(1);
  assert.equal(g.ball(6), 'Six! End of over 1. Challengers 11 for 0.');
  assert.equal(g.bowler('Yusuf'), ''); // choosing a bowler says nothing
  assert.equal(g.ball(0), 'Dot ball.');
});

test('extras', () => {
  const g = game();
  g.open();
  assert.equal(g.ball(0, { extra: 'wd' }), 'Wide.');
  assert.equal(g.ball(2, { extra: 'wd' }), 'Wide, and two more.');
  assert.equal(g.ball(1, { extra: 'b' }), 'One bye.');
  assert.equal(g.ball(2, { extra: 'lb' }), 'Two leg byes.');
  assert.equal(g.ball(4, { extra: 'b' }), 'Four byes.');
  assert.equal(g.ball(0, { extra: 'nb', nbOff: 'bat' }), 'No ball. Free hit.');
  assert.equal(g.ball(4, { extra: 'nb', nbOff: 'bat' }), 'No ball, and four!'); // already a free hit: not said twice
  assert.equal(g.ball(2, { extra: 'nb', nbOff: 'lb' }), 'No ball, and two leg byes.');
  assert.equal(g.add({ t: 'pen', runs: 5 }), '5 penalty runs.');
});

test('no free hit line when the match has no free hits', () => {
  const g = game({ freeHit: false });
  g.open();
  assert.equal(g.ball(0, { extra: 'nb', nbOff: 'bat' }), 'No ball.');
});

test('wickets: the batter, how out and the score', () => {
  const g = game();
  g.open();
  g.ball(4);
  assert.equal(g.out('bowled'), 'Out! Asad, bowled, for 4.');
  assert.equal(g.batter('Chand'), '');
  assert.equal(g.out('caught', { fielder: 'Zed' }), 'Out! Chand, caught by Zed, for 0.');
  g.batter('Dev');
  assert.equal(g.out('caught', { fielder: 'Xavier' }), 'Out! Dev, caught, for 0. Hat-trick for Xavier!'); // caught and bowled, his third in three balls
  g.batter('Eshan');
  assert.equal(g.out('lbw'), 'Out! Eshan, L B W, for 0.');
  g.batter('Faiz');
  assert.equal(g.out('stumped', { extra: 'wd', fielder: 'Zed' }), 'Wide. Out! Faiz, stumped, for 0.');
  g.batter('Gul');
  assert.equal(g.out('run out', { runs: 1, out: 'Bilal' }), 'One run. Out! Bilal, run out, for 0. End of over 1. Challengers 6 for 6.');
});

test('retiring a batter', () => {
  const g = game();
  g.open();
  const asad = g.sum().striker;
  assert.equal(g.add({ t: 'retire', pid: asad, hurt: true }), 'Asad retired hurt.');
});

test('fifty and hundred for the batter', () => {
  const g = game();
  g.open();
  const said = [];
  // Asad keeps the strike: five sixes and a single each over
  for (let over = 0; over < 4; over++) {
    if (over) g.bowler(over % 2 ? 'Yusuf' : 'Xavier');
    for (const r of [6, 6, 6, 6, 6, 1]) said.push(g.ball(r));
  }
  assert.equal(said.filter((x) => x.includes('Fifty for Asad!')).length, 1);
  assert.equal(said.filter((x) => x.includes('A hundred for Asad!')).length, 1);
  assert.equal(said[9], 'Six! Fifty for Asad!'); // 31 + 6 + 6 + 6 + 6 = 55 on the 10th ball
});

test('end of the first innings names the target; the chase ends with the result', () => {
  const g = game({ overs: 1 });
  g.open();
  for (let k = 0; k < 5; k++) g.ball(1);
  assert.equal(g.ball(1), 'One run. End of the innings. Challengers 6 for 0. Rivals need 7 to win.');
  assert.equal(g.next(), '');
  assert.equal(g.open('Raza', 'Sami', 'Omar'), '');
  assert.equal(g.ball(6), 'Six!');
  assert.equal(g.ball(1), 'One run. Rivals won by 10 wickets.');
});

test('over end in a chase says what is still needed', () => {
  const g = game({ overs: 2 });
  g.open();
  for (let k = 0; k < 12; k++) { if (k === 6) g.bowler('Yusuf'); g.ball(2); }
  g.next(); g.open('Raza', 'Sami', 'Omar');
  for (let k = 0; k < 5; k++) g.ball(1);
  assert.equal(g.ball(1), 'One run. End of over 1. Rivals 6 for 0. 19 needed from 6 balls.');
});

test('defending side wins by runs; a tie; all out', () => {
  const g = game({ overs: 1 });
  g.open();
  for (let k = 0; k < 6; k++) g.ball(2);
  g.next(); g.open('Raza', 'Sami', 'Omar');
  for (let k = 0; k < 5; k++) g.ball(1);
  assert.equal(g.ball(0), 'Dot ball. Challengers won by 7 runs.');
  g.undo();
  assert.equal(g.ball(0), 'Dot ball. Challengers won by 7 runs.'); // entered again after an Undo: said again

  const tie = game({ overs: 1 });
  tie.open();
  for (let k = 0; k < 6; k++) tie.ball(1);
  tie.next(); tie.open('Raza', 'Sami', 'Omar');
  for (let k = 0; k < 5; k++) tie.ball(1);
  assert.equal(tie.ball(1), 'One run. Match tied.');

  const out = game({ playersPerSide: 2 });
  out.open();
  assert.equal(out.out('bowled'), 'Out! Asad, bowled, for 0. End of the innings. Challengers all out for 0. Rivals need 1 to win.');
});

test('"End match" from the More menu says the result; a declaration is announced', () => {
  const g = game();
  g.open(); g.ball(1);
  assert.equal(g.set((m) => E.setOverride(m, { type: 'win', winner: 1, text: null })), 'Rivals won.');
  assert.equal(g.set((m) => E.setOverride(m, null)), ''); // cancelling it is an Undo
  assert.equal(g.set((m) => E.setOverride(m, { type: 'noresult', winner: null, text: null })), 'No result.');

  const test2 = game({ inningsPerSide: 2, overs: null });
  test2.open(); test2.ball(4);
  assert.equal(test2.add({ t: 'declare' }), 'Innings declared. Challengers 4 for 0.');
});

test('nothing on Undo, on a rename, on a swap or with no change', () => {
  const g = game();
  g.open();
  g.ball(4);
  const before = g.m;
  assert.equal(g.undo(), '');
  assert.ok(isUndo(before, g.m));
  assert.ok(!isUndo(g.m, before));
  assert.equal(g.add({ t: 'swap' }), '');
  assert.equal(g.set((m) => E.renamePlayer(m, 0, g.sum().striker, 'Asad Khan')), '');
  assert.equal(matchLine(g.m, g.m, 'en'), '');
  assert.equal(matchLine(null, g.m, 'en'), '');
  // going back from the second innings to the first is an Undo too
  const h = game({ overs: 1 });
  h.open();
  for (let k = 0; k < 6; k++) h.ball(1);
  const atBreak = h.m;
  h.next();
  assert.ok(isUndo(h.m, atBreak));
});

test('an entry changed in place (a shot added to the last ball) is not read again', () => {
  const g = game();
  g.open(); g.ball(4);
  const said = g.set((m) => {
    const k = m.innings.length - 1;
    const events = m.innings[k].events.slice();
    events[events.length - 1] = { ...events[events.length - 1], shot: { zone: 3 } };
    return { ...m, innings: m.innings.map((inn, i) => (i === k ? { ...inn, events } : inn)) };
  });
  assert.equal(said, '');
});

test('Hindi lines', () => {
  const g = game({ overs: 1 });
  g.lang = 'hi';
  g.open();
  assert.equal(g.ball(4), 'चौका!');
  assert.equal(g.ball(6), 'छक्का!');
  assert.equal(g.ball(0), 'कोई रन नहीं।');
  assert.equal(g.ball(2), 'दो रन।');
  assert.equal(g.ball(0, { extra: 'wd' }), 'वाइड।');
  assert.equal(g.out('bowled'), 'आउट! Asad, बोल्ड, 12 रन बनाकर।');
  g.batter('Chand');
  assert.equal(g.ball(1), 'एक रन। पारी समाप्त। Challengers, 1 विकेट पर 14 रन। Rivals को जीत के लिए 15 रन चाहिए।');
  assert.equal(resultLine({ type: 'win', winner: 'Rivals', by: { kind: 'wickets', n: 4 } }, 'hi'), 'Rivals 4 विकेट से जीत गए।');
  assert.equal(resultLine({ type: 'tie', winner: '' }, 'hi'), 'मैच टाई।');
  assert.notEqual(sampleLine('hi'), sampleLine('en'));
  assert.equal(sampleLine('xx'), sampleLine('en')); // an unknown language speaks English
});

test('ballLine is safe with nothing to compare', () => {
  assert.equal(ballLine(null, null, { t: 'ball', runs: 4 }, 'en'), '');
  const g = game();
  g.open();
  const s = g.sum();
  assert.equal(ballLine(s, s, { t: 'ball', runs: 4, boundary: 4 }, 'en'), ''); // the engine did not count it
  assert.equal(ballLine(s, s, null, 'en'), '');
});

test('picking the voice', () => {
  const v = (lang, name, localService = true) => ({ lang, name, localService });
  const list = [v('en-US', 'US'), v('fr-FR', 'French'), v('en_IN', 'India online', false), v('en-GB', 'UK'), v('hi-IN', 'Hindi')];
  assert.equal(pickVoice(list, 'hi').name, 'Hindi');
  assert.equal(pickVoice(list, 'en').name, 'India online'); // Indian English first, even written en_IN
  assert.equal(pickVoice([v('en-US', 'US'), v('en-GB', 'UK')], 'en').name, 'UK');
  assert.equal(pickVoice([v('en-IN', 'online', false), v('en-IN', 'on the phone')], 'en').name, 'on the phone');
  assert.equal(pickVoice([v('fr-FR', 'French')], 'hi'), null);
  assert.equal(pickVoice(undefined, 'en'), null);
  assert.equal(pickVoice([v('en-ZA', 'South Africa')], 'en').name, 'South Africa');
});

test('no Hindi voice: English, said once by the caller', () => {
  const en = [{ lang: 'en-GB' }];
  assert.deepEqual(spokenLang(en, 'hi'), { lang: 'en', fellBack: true });
  assert.deepEqual(spokenLang([...en, { lang: 'hi-IN' }], 'hi'), { lang: 'hi', fellBack: false });
  assert.deepEqual(spokenLang([], 'hi'), { lang: 'hi', fellBack: false }); // the phone has not listed its voices yet
  assert.deepEqual(spokenLang(en, 'en'), { lang: 'en', fellBack: false });
  assert.deepEqual(spokenLang(en, 'off'), { lang: 'en', fellBack: false });
});
