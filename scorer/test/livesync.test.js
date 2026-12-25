// The queue that sends live snapshots: debounce, newest wins, retry with backoff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPusher, jobSig, pushOutcome, DEBOUNCE_MS, BACKOFF_MS } from '../src/livesync.js';

// Timers by hand: tick(ms) moves the clock and runs what is due.
function clock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    setTimer: (fn, ms) => { seq += 1; timers.set(seq, { fn, at: now + ms }); return seq; },
    clearTimer: (id) => timers.delete(id),
    waiting: () => [...timers.values()].map((x) => x.at - now),
    async tick(ms) {
      now += ms;
      for (const [id, x] of [...timers]) if (x.at <= now) { timers.delete(id); x.fn(); }
      for (let i = 0; i < 6; i += 1) await Promise.resolve(); // let the awaited send settle
    },
  };
}

function setup(answers) {
  const c = clock();
  const sent = [];
  const states = [];
  const p = createPusher({
    send: async (job) => { sent.push(job); const a = answers.length ? answers.shift() : 'ok'; if (a === 'throw') throw new Error('offline'); return a; },
    onState: (s) => states.push(s),
    setTimer: c.setTimer, clearTimer: c.clearTimer,
  });
  return { c, sent, states, p };
}

test('a push returns at once and goes out after the quiet spell; only the newest is sent', async () => {
  const { c, sent, states, p } = setup([]);
  p.push('ball 1');
  assert.deepEqual(sent, [], 'nothing is sent inside the tap');
  await c.tick(1000);
  p.push('ball 2'); // an undo or a quick second ball
  await c.tick(1000);
  assert.deepEqual(sent, [], 'the quiet spell started again');
  await c.tick(DEBOUNCE_MS);
  assert.deepEqual(sent, ['ball 2']);
  assert.deepEqual(states, ['live']);
  assert.equal(p.waiting(), false);
});

test('offline: tried again later and later, always with the newest snapshot', async () => {
  const { c, sent, states, p } = setup(['retry', 'throw', 'retry', 'ok']);
  p.push('a');
  await c.tick(DEBOUNCE_MS);
  assert.deepEqual(sent, ['a']);
  assert.deepEqual(states, ['retry']);
  assert.deepEqual(c.waiting(), [BACKOFF_MS[0]]);
  p.push('b'); // scoring goes on while offline
  assert.deepEqual(c.waiting(), [BACKOFF_MS[0]], 'a new ball does not restart the wait');
  await c.tick(BACKOFF_MS[0]);
  assert.deepEqual(sent, ['a', 'b']);
  assert.deepEqual(c.waiting(), [BACKOFF_MS[1]]);
  p.push('c');
  await c.tick(BACKOFF_MS[1]);
  assert.deepEqual(c.waiting(), [BACKOFF_MS[2]]);
  await c.tick(BACKOFF_MS[2]);
  assert.deepEqual(sent, ['a', 'b', 'c', 'c']);
  assert.deepEqual(states, ['retry', 'retry', 'retry', 'live']);
  assert.equal(p.waiting(), false);
  // after a success the next failure starts from the short wait again
  p.push('d');
  await c.tick(DEBOUNCE_MS);
  assert.deepEqual(sent.at(-1), 'd');
});

test('the wait never grows past the last step', async () => {
  const { c, p } = setup(Array(12).fill('retry'));
  p.push('a');
  await c.tick(DEBOUNCE_MS);
  for (let i = 0; i < 9; i += 1) await c.tick(c.waiting()[0]);
  assert.deepEqual(c.waiting(), [BACKOFF_MS.at(-1)]);
});

test('back online: kick() sends straight away', async () => {
  const { c, sent, p } = setup(['retry', 'ok']);
  p.push('a');
  await c.tick(DEBOUNCE_MS);
  p.kick();
  await c.tick(0);
  assert.deepEqual(sent, ['a', 'a']);
  p.kick(); // nothing waiting: nothing happens
  await c.tick(0);
  assert.equal(sent.length, 2);
});

test('a ball scored while one is on its way is sent next', async () => {
  const c = clock();
  const sent = [];
  let release;
  const p = createPusher({
    send: (job) => { sent.push(job); return new Promise((r) => { release = () => r('ok'); }); },
    setTimer: c.setTimer, clearTimer: c.clearTimer,
  });
  p.push('a');
  await c.tick(DEBOUNCE_MS);
  p.push('b');
  p.push('c');
  assert.deepEqual(sent, ['a']);
  release();
  await c.tick(0);
  await c.tick(0);
  assert.deepEqual(sent, ['a', 'c']);
});

test('the server says the live match is gone: everything stops', async () => {
  const { c, sent, states, p } = setup(['gone']);
  p.push('a');
  await c.tick(DEBOUNCE_MS);
  p.push('b');
  await c.tick(60000);
  assert.deepEqual(sent, ['a']);
  assert.deepEqual(states, ['gone']);
});

test('a snapshot the server refuses is not sent again, the next one is', async () => {
  const { c, sent, states, p } = setup(['drop', 'ok']);
  p.push('bad');
  await c.tick(DEBOUNCE_MS);
  await c.tick(60000);
  assert.deepEqual(sent, ['bad']);
  p.push('good');
  await c.tick(DEBOUNCE_MS);
  assert.deepEqual(sent, ['bad', 'good']);
  assert.deepEqual(states, ['live', 'live']);
});

test('close(): one last try for what is waiting, then silence', async () => {
  const { c, sent, p } = setup([]);
  p.push('last ball');
  p.close();
  assert.deepEqual(sent, ['last ball']);
  p.push('after');
  await c.tick(60000);
  assert.deepEqual(sent, ['last ball']);
});

test('what each answer of the server means', () => {
  assert.equal(pushOutcome(200), 'ok');
  for (const s of [403, 404, 410]) assert.equal(pushOutcome(s), 'gone');
  for (const s of [400, 413]) assert.equal(pushOutcome(s), 'drop');
  for (const s of [0, 409, 429, 500, 502, 503]) assert.equal(pushOutcome(s), 'retry');
});

test('the same snapshot has the same fingerprint; ending it does not', () => {
  assert.equal(jobSig('{"a":1}', false), jobSig('{"a":1}', false));
  assert.notEqual(jobSig('{"a":1}', false), jobSig('{"a":2}', false));
  assert.notEqual(jobSig('{"a":1}', false), jobSig('{"a":1}', true));
});
