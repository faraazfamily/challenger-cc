// The AI on the phone gives the same answers as the one in Python (backend-go/ai/test_ai.py writes
// ai-cases.json), and works from a real match. Run: npm test (in scorer/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { game } from './_game.js';
import { answer } from '../src/ai/mind.js';
import { matchTables, matchInfo, filled } from '../src/aidata.js';
import { computeWidget } from '../src/aiboard.js';

const { tables, infos, cases } = JSON.parse(readFileSync(new URL('./ai-cases.json', import.meta.url), 'utf8'));

test('the same answers as in Python', () => {
  assert.ok(cases.length > 150);
  cases.forEach((c) => assert.deepEqual(answer(c.q, tables[c.tables], infos[c.info], c.lang, c.before), c.out, `${c.q} (${c.tables}, ${c.info})`));
});

test('a real match: report, estimate and dashboard', () => {
  const g = game().open('A', 'B', 'X');
  g.seq([1, 0, 4, 'W', 0, 2]);
  g.seq([6, 6, 0, 0]);
  const tb = filled(matchTables(g.m));
  const info = matchInfo(g.m);
  assert.equal(info.innings[0].runs, 19);
  assert.equal(info.result, null);
  assert.match(answer('match report', tb, info).answer, /19\/1/);
  const board = answer('dashboard', tb, info);
  assert.ok(board.widgets.length >= 5);
  board.widgets.forEach((w) => assert.ok(computeWidget(w, tb), w.title_key));
  assert.ok(answer('kaun jeetega', tb, info).answer);
});
