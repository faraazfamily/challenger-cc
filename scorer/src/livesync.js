// The queue between scoring and the network for a live match. Scoring never waits for it:
// push() only remembers the newest job and returns at once. A job goes out after a short quiet
// spell (1.5 s), only the newest one is ever sent, and a failed send is tried again later and
// later (2 s ... 30 s) until it gets through. No storage and no fetch here (both are handed in),
// so the rules are tested in test/livesync.test.js.
//
//   send(job) resolves to:  'ok'     the server has it
//                           'drop'   the server refused THIS job (do not send it again)
//                           'gone'   the live match no longer exists / is not ours: stop for good
//                           'retry'  no network or a busy server: try again later
//   onState(state):         'live' | 'retry' | 'gone'
export const DEBOUNCE_MS = 1500;
export const BACKOFF_MS = [2000, 5000, 10000, 20000, 30000];

export function createPusher({ send, onState = () => {}, debounce = DEBOUNCE_MS, backoff = BACKOFF_MS, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let pending = null; // the newest job not yet accepted
  let busy = false;
  let timer = null;
  let fails = 0;
  let stopped = false;
  let closing = false; // closed while a send was on its way: what waits behind it still goes out

  const schedule = (ms) => {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(run, ms);
  };

  async function run() {
    timer = null;
    if (busy || stopped || pending === null) return;
    const job = pending;
    busy = true;
    let outcome;
    try { outcome = await send(job); } catch { outcome = 'retry'; }
    busy = false;
    if (stopped) {
      if (closing && pending !== null && pending !== job && outcome !== 'gone') {
        const last = pending;
        pending = null;
        try { Promise.resolve(send(last)).catch(() => {}); } catch { /* nothing to do */ }
      }
      return;
    }
    if (outcome === 'gone') {
      stopped = true;
      pending = null;
      onState('gone');
      return;
    }
    if (outcome === 'ok' || outcome === 'drop') {
      fails = 0;
      if (pending === job) pending = null;
      else schedule(0); // a newer one arrived meanwhile
      onState('live');
      return;
    }
    fails += 1;
    onState('retry');
    schedule(backoff[Math.min(fails, backoff.length) - 1]);
  }

  return {
    // The newest job replaces any that is still waiting.
    push(job) {
      if (stopped) return;
      pending = job;
      if (busy) return; // run() sends it when the one on the way is done
      if (fails > 0 && timer !== null) return; // waiting to retry: keep that wait, send the newest then
      schedule(debounce);
    },
    // The network is back (or the app came to the front): do not wait out the retry pause.
    kick() {
      if (!stopped && !busy && pending !== null) schedule(0);
    },
    // Leaving the screen: one last try for what is waiting, then nothing more.
    close() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      if (!stopped && busy) { closing = true; stopped = true; return; }
      const job = !stopped ? pending : null;
      stopped = true;
      pending = null;
      if (job !== null) { try { Promise.resolve(send(job)).catch(() => {}); } catch { /* nothing to do */ } }
    },
    waiting: () => pending !== null,
  };
}

// A short fingerprint of a job, so the same snapshot is not sent twice.
export function jobSig(body, end) {
  let h = 5381;
  for (let i = 0; i < body.length; i += 1) h = ((h * 33) ^ body.charCodeAt(i)) >>> 0;
  return `${body.length}.${h.toString(36)}${end ? '.e' : ''}`;
}

// What an HTTP status of a push means for the queue.
export function pushOutcome(status) {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 403 || status === 404 || status === 410) return 'gone';
  if (status === 400 || status === 413) return 'drop';
  return 'retry'; // 409 (too many live), 429, 5xx
}
