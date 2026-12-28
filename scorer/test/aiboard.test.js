// AI dashboards: the numbers come from the match, never from the AI. Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { game } from './_game.js';
import { computeWidget, boardText, canShow } from '../src/aiboard.js';
import { matchTables, careerTables, matchInfo, filled } from '../src/aidata.js';

const w = (more) => ({ kind: 'bar', title: '', table: 'batting', x: 'player', y: ['runs'], split: '', where: [], sort: '', desc: true, limit: 10, agg: 'none', ...more });
function played() {
  const g = game().open('A', 'B', 'X');
  g.seq([1, 0, 4, 'W', 0, 2]);
  g.seq([6, 6, 0, 0]);
  return g.m;
}

test('match tables agree with the scorecard', () => {
  const m = played();
  const tb = matchTables(m);
  const sum = (name, col) => tb[name].rows.reduce((n, r) => n + r[tb[name].columns.indexOf(col)], 0);
  assert.equal(sum('batting', 'runs'), 19);
  assert.equal(sum('overs', 'runs'), 19);
  assert.equal(sum('batting', 'sixes'), 2);
  assert.equal(sum('bowling', 'wickets'), 1);
  Object.values(tb).forEach((x) => x.rows.forEach((r) => assert.equal(r.length, x.columns.length)));
  assert.equal(matchInfo(m).innings.map((n) => `${n.runs}/${n.wkts}`)[0], '19/1');
});

test('career tables have as many cells as columns, and empty tables are dropped', () => {
  const tb = careerTables([{ id: '1', state: { ...played(), resultOverride: { type: 'noresult' } } }]);
  assert.ok(tb.players.rows.length > 0);
  Object.values(tb).forEach((x) => x.rows.forEach((r) => assert.equal(r.length, x.columns.length)));
  assert.deepEqual(filled({ a: { rows: [] }, b: { rows: [1] } }), { b: { rows: [1] } });
});

const T = { batting: { columns: ['innings', 'player', 'runs', 'sixes'], rows: [['P', 'Asad', 10, 0], ['P', 'Zaid', 30, 2], ['Q', 'Asad', 25, null], ['Q', 'Omar', 100, 5]] } };

test('bars: sort, limit, filters and grouping', () => {
  assert.deepEqual(computeWidget(w({ sort: 'runs', limit: 2 }), T).labels, ['Omar', 'Zaid']);
  assert.deepEqual(computeWidget(w({ where: [{ col: 'runs', op: 'lt', value: '30' }] }), T).series[0].values, [10, 25]);
  assert.deepEqual(computeWidget(w({ where: [{ col: 'player', op: 'in', value: 'asad|OMAR' }], agg: 'sum', sort: 'runs' }), T), { labels: ['Omar', 'Asad'], series: [{ name: '', col: 'runs', values: [100, 35] }] });
  assert.equal(computeWidget(w({ sort: 'sixes', desc: false }), T).labels.at(-1), 'Asad'); // blanks last
});

test('stats and split series', () => {
  assert.deepEqual(computeWidget(w({ kind: 'stat', agg: 'max' }), T), { value: 100, who: 'Omar' });
  assert.deepEqual(computeWidget(w({ kind: 'stat', agg: 'avg', x: '' }), T), { value: 41.25, who: '' });
  assert.equal(computeWidget(w({ kind: 'stat', agg: 'count', y: [], x: '' }), T).value, 4);
  const d = computeWidget(w({ split: 'innings' }), T);
  assert.deepEqual(d.labels, ['Asad', 'Omar', 'Zaid']);
  assert.deepEqual(d.series.map((s) => [s.name, s.values]), [['P', [10, null, 30]], ['Q', [25, 100, null]]]);
});

test('a dashboard whose table or column is missing is not shown', () => {
  assert.equal(computeWidget(w({ table: 'overs' }), T), null);
  assert.equal(computeWidget(w({ y: ['economy'] }), T), null);
  assert.equal(canShow([w({ table: 'overs' })], T), false);
  assert.match(boardText('Good game', 'Mine', [{ title: 'Runs', data: { labels: ['A'], series: [{ values: [5] }] } }], (c) => c), /Mine\nGood game\nRuns: A 5/);
});

test('the website has the same copies', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const same = (s) => s.replaceAll('k_sc_ai_', 'k_ai_').replace(/'\.\.?\/(aiboard|useListen|i18n)'/g, "'$1'");
  assert.equal(read('../src/aiboard.js'), read('../../frontend/src/aiboard.js'));
  assert.equal(read('../src/useListen.js'), read('../../frontend/src/useListen.js'));
  assert.equal(read('../src/ai.css'), read('../../frontend/src/components/ai.css'));
  assert.equal(same(read('../src/AiPanel.jsx')), same(read('../../frontend/src/components/AiPanel.jsx')));
});
