// Match story: which slides a finished match gets, and the facts on them. Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { game } from './_game.js';
import { buildStory, storyName } from '../src/story.js';

const kinds = (story) => story.slides.map((s) => s.kind);
const slide = (story, kind) => story.slides.find((s) => s.kind === kind);
// every value on every slide is a real fact: no NaN, no undefined, no empty name
function sound(story) {
  const walk = (v, path) => {
    if (v === undefined || (typeof v === 'number' && !Number.isFinite(v))) assert.fail(`bad value at ${path}`);
    if (Array.isArray(v)) v.forEach((x, k) => walk(x, `${path}[${k}]`));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, `${path}.${k}`));
  };
  walk(story.slides, 'slides');
  story.slides.forEach((s) => ['name', 'a', 'b', 'result'].forEach((k) => { if (k in s) assert.ok(String(s[k]).trim(), `${s.kind}.${k} is empty`); }));
}

// Asad 31/3 in 2 overs, Hamid chase 20/2: Asad win by 11 runs.
function finished() {
  const g = game({ overs: 2 }).open('A', 'B', 'X');
  g.seq([4, 6, 1, 1, 'W', 2]); // 14 for 1
  g.seq([6, 6, 'W', 'W', 4, 1]); // 17 for 2
  g.next().open('P', 'Q', 'A');
  g.seq([1, 1, 4, 0, 0, 2]); // 8
  g.seq([6, 'W', 2, 2, 'W', 2]); // 12
  return g;
}

test('a match still being played has no story', () => {
  const g = game({ overs: 2 }).open('A', 'B', 'X');
  g.seq([1, 2, 3]);
  assert.equal(buildStory(g.m), null);
});

test('a finished match gets all seven slides, in order, with true facts', () => {
  const g = finished();
  const story = buildStory(g.m);
  assert.deepEqual(kinds(story), ['teams', 'batter', 'bowler', 'stand', 'turn', 'worm', 'final']);
  sound(story);
  const teams = slide(story, 'teams');
  assert.deepEqual(teams.teams.map((x) => [x.name, x.score, x.won]), [['Asad', '31/3 (2.0)', true], ['Hamid', '20/2 (2.0)', false]]);
  assert.equal(teams.result, 'Asad won by 11 runs');
  // top scorer and best bowler agree with the scorecard
  const sums = [0, 1].map((i) => E.summarize(g.m, i));
  const top = sums.flatMap((s) => s.batters).sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bat = slide(story, 'batter');
  assert.deepEqual([bat.name, bat.runs, bat.balls, bat.notOut], [top.name, top.runs, top.balls, top.status !== 'out']);
  assert.equal(bat.strikeRate, (top.runs * 100) / top.balls);
  const bowl = slide(story, 'bowler');
  assert.deepEqual([bowl.name, bowl.wickets, bowl.runs, bowl.overs, bowl.byEconomy], ['X', 2, 12, '1.0', false]); // 2/12 beats 2/17
  assert.equal(bowl.team, 'Asad');
  // the 2nd over of the first innings lost two wickets: the turning point
  assert.deepEqual([slide(story, 'turn').by, slide(story, 'turn').over, slide(story, 'turn').wickets, slide(story, 'turn').runs, slide(story, 'turn').team], ['wickets', 2, 2, 12, 'Hamid']); // two overs lost two wickets: the cheaper one
  const worm = slide(story, 'worm');
  assert.deepEqual(worm.series.map((s) => [s.label, s.runs, s.points.length]), [['Asad', 31, 3], ['Hamid', 20, 3]]);
  assert.deepEqual([worm.maxX, worm.maxY], [2, 31]);
  assert.deepEqual([slide(story, 'final').result, slide(story, 'final').winner], ['Asad won by 11 runs', 'Asad']);
  const stand = slide(story, 'stand');
  const best = sums.flatMap((s) => s.partnerships).sort((a, b) => b.runs - a.runs)[0];
  assert.equal(stand.runs, best.runs);
});

test('no wicket fell: the best bowler is the tightest one and the turning point is the biggest over', () => {
  const g = game({ overs: 2 }).open('A', 'B', 'X');
  g.seq([1, 1, 1, 1, 1, 1, 4, 4, 4, 0, 0, 0]); // X 6 runs, Y 12
  g.next().open('P', 'Q', 'A').seq([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 2]); // A 1 run, then 2
  const story = buildStory(g.m);
  sound(story);
  assert.deepEqual(kinds(story), ['teams', 'batter', 'bowler', 'stand', 'turn', 'worm', 'final']);
  const bowl = slide(story, 'bowler');
  assert.deepEqual([bowl.name, bowl.wickets, bowl.runs, bowl.byEconomy, bowl.economy], ['A', 0, 1, true, 1]);
  const turn = slide(story, 'turn');
  assert.deepEqual([turn.by, turn.over, turn.runs, turn.team], ['runs', 2, 12, 'Asad']);
  assert.equal(slide(story, 'stand').unbroken, true);
});

test('one over with a single wicket is not called a collapse', () => {
  const g = game({ overs: 1 }).open('A', 'B', 'X');
  g.seq([1, 'W', 0, 0, 0, 6]);
  g.next().open('P', 'Q', 'A').seq([0, 0, 0, 0, 0, 0]);
  const turn = slide(buildStory(g.m), 'turn');
  assert.deepEqual([turn.by, turn.runs, turn.wickets], ['runs', 7, 1]);
});

test('two overs with the same wickets: the cheaper one, then the later one', () => {
  const g = game({ overs: 3 }).open('A', 'B', 'X');
  g.seq(['W', 'W', 4, 0, 0, 0]).seq(['W', 'W', 1, 0, 0, 0]).seq(['W', 'W', 1, 0, 0, 0]);
  g.next().open('P', 'Q', 'A').seq([6, 6]);
  const turn = slide(buildStory(g.m), 'turn');
  assert.deepEqual([turn.by, turn.over, turn.runs, turn.team], ['wickets', 3, 1, 'Asad']);
});

test('abandoned before a ball: only the teams and the result, nothing invented', () => {
  const g = game();
  g.m = E.setOverride(g.m, { type: 'noresult', winner: null, text: 'Rain: match abandoned' });
  const story = buildStory(g.m);
  sound(story);
  assert.deepEqual(kinds(story), ['teams', 'final']);
  assert.deepEqual(slide(story, 'teams').teams.map((x) => [x.score, x.won]), [[null, false], [null, false]]);
  assert.equal(slide(story, 'teams').result, 'Rain: match abandoned');
  assert.equal(slide(story, 'final').winner, null);
});

test('abandoned after an opening pair walked out but no ball: still nothing invented', () => {
  const g = game().open('A', 'B', 'X');
  g.m = E.setOverride(g.m, { type: 'noresult', winner: null, text: null });
  const story = buildStory(g.m);
  sound(story);
  assert.deepEqual(kinds(story), ['teams', 'final']);
  assert.equal(slide(story, 'final').result, 'No result');
});

test('one innings only (rain after the first): facts from that innings, no winner', () => {
  const g = game({ overs: 2 }).open('A', 'B', 'X');
  g.seq([4, 4, 'W', 1, 1, 1]);
  g.m = E.setOverride(g.m, { type: 'noresult', winner: null, text: null });
  const story = buildStory(g.m);
  sound(story);
  assert.deepEqual(kinds(story), ['teams', 'batter', 'bowler', 'stand', 'turn', 'worm', 'final']);
  assert.equal(slide(story, 'worm').series.length, 1);
  assert.deepEqual(slide(story, 'teams').teams.map((x) => x.score), ['11/1 (1.0)', null]);
  assert.deepEqual(story.slides.flatMap((s) => (s.teams || []).map((x) => x.won)), [false, false, false, false]);
  assert.equal(slide(story, 'turn').by, 'runs');
});

test('a tie has no winner on any slide', () => {
  const g = game({ overs: 1 }).open('A', 'B', 'X');
  g.seq([1, 1, 1, 1, 1, 1]);
  g.next().open('P', 'Q', 'A').seq([1, 1, 1, 1, 1, 1]);
  const story = buildStory(g.m);
  sound(story);
  assert.deepEqual([slide(story, 'final').type, slide(story, 'final').winner, slide(story, 'final').result], ['tie', null, 'Match tied']);
  assert.ok(story.slides.flatMap((s) => s.teams || []).every((x) => !x.won));
});

test('a scoreless match: no top scorer run is invented, no stand, no turning point', () => {
  const g = game({ overs: 1 }).open('A', 'B', 'X');
  g.seq([0, 0, 0, 0, 0, 0]);
  g.next().open('P', 'Q', 'A').seq([0, 0, 0, 0, 0, 0]);
  const story = buildStory(g.m);
  sound(story);
  assert.deepEqual(kinds(story), ['teams', 'batter', 'bowler', 'worm', 'final']);
  assert.deepEqual([slide(story, 'batter').runs, slide(story, 'batter').strikeRate], [0, 0]);
  assert.equal(slide(story, 'bowler').byEconomy, true);
});

test('Test match: four innings on the worm, the best single innings wins top scorer', () => {
  const g = game({ format: 'Test', pps: 3 }).open('A', 'B', 'X');
  g.seq([4, 'W', 'W']);
  g.next().open('P', 'Q', 'A').seq([1, 'W', 'W']);
  g.next().open('A', 'B', 'X').seq([2, 'W', 'W']);
  g.next().open('P', 'Q', 'A').seq([6]);
  const story = buildStory(g.m);
  sound(story);
  assert.equal(slide(story, 'worm').series.length, 4);
  assert.deepEqual(slide(story, 'worm').series.map((s) => s.nth), [1, 1, 2, 2]);
  assert.deepEqual([slide(story, 'batter').runs, slide(story, 'batter').team], [6, 'Hamid']);
  assert.equal(slide(story, 'final').winner, 'Hamid');
  assert.equal(slide(story, 'stand').innings, 'Hamid 2nd inns');
});

test('the picture file name is safe for any team name', () => {
  const g = finished();
  assert.equal(storyName(g.m, 2), 'Asad vs Hamid story 2.png');
  const odd = { ...g.m, teams: g.m.teams.map((x) => ({ ...x, name: '../<>' })) };
  assert.equal(storyName(odd, 1), 'match story 1.png');
});
