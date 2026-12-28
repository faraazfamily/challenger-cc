// Live score link: this phone's side of it (storage + the calls to the club server).
//
// What is kept on the phone (localStorage):
//   cs_live_code        the club's live scoring code, only after the server accepted it
//   cs_live_<matchId>   { id, token, sig?, stopping? } for a match that is live:
//                       id = the number in the public link, token = the secret that lets THIS
//                       phone update it (shown to nobody, never put in a link or a file).
// The token is deliberately NOT inside the match itself: backups and "send this match to another
// phone" files carry the match only. So the live link stays with the phone that started it; a
// phone that takes the match over can go live again and gets a new link.
import { API } from './i18n';
import { matchTitle } from './engine.js';
import { clip, LIVE_MAX } from './livesnap.js';
import { pushOutcome } from './livesync.js';

export const LIVE_SITE = 'https://challenger-cc.vercel.app';
export const liveLink = (id) => `${LIVE_SITE}/live/${id}`;

const CODE = 'cs_live_code';
const REC = (matchId) => `cs_live_${matchId}`;
const TIMEOUT_MS = 15000;

function read(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function remove(key) {
  try { localStorage.removeItem(key); } catch { /* already gone */ }
}

export const savedCode = () => { const c = read(CODE); return typeof c === 'string' ? c : ''; };
export const forgetCode = () => remove(CODE);

export function liveRecord(matchId) {
  const r = read(REC(matchId));
  return r && Number.isInteger(r.id) && /^[0-9a-f]{64}$/.test(r.token || '') ? r : null;
}
export const saveLiveRecord = (matchId, rec) => write(REC(matchId), rec);
export const dropLiveRecord = (matchId) => remove(REC(matchId));
// Remembers the fingerprint of what the server has, so the same snapshot is not sent twice.
export function noteSent(matchId, sig) {
  const r = liveRecord(matchId);
  if (r) write(REC(matchId), { ...r, sig });
}

// Live records of matches that were deleted from this phone are cleared out.
function tidy() {
  try {
    const dead = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith('cs_live_') && k !== CODE && localStorage.getItem(`cs_match_${k.slice(8)}`) === null) dead.push(k);
    }
    dead.forEach(remove);
  } catch { /* storage blocked */ }
}

async function call(method, path, { token, body, keepalive } = {}) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
  try {
    return await fetch(`${API}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Live-Token': token } : {}) },
      body,
      signal: ctl?.signal,
      keepalive: !!keepalive,
      cache: 'no-store',
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Puts the match live. Resolves to { id, token }; rejects with an Error whose .why is
// 'code' | 'wait' | 'full' | 'net' | 'other'. Without a code it is an open link: anyone who has
// the link can follow. With the club's code it also shows on the club's home page; the code is
// kept only when the server took it.
export async function startLive(code, match, matchId) {
  const fail = (why) => Object.assign(new Error(why), { why });
  let res;
  try {
    res = await call('POST', '/api/live', {
      body: JSON.stringify({
        code: String(code).trim(),
        title: clip(matchTitle(match), LIVE_MAX.title),
        teams: match.teams.map((tm) => clip(tm.name, LIVE_MAX.name) || '?'),
      }),
    });
  } catch { throw fail('net'); }
  if (res.status === 403) { if (savedCode() === String(code).trim()) forgetCode(); throw fail('code'); }
  if (res.status === 429) throw fail('wait');
  if (res.status === 409) throw fail('full');
  if (!res.ok) throw fail('other');
  const data = await res.json().catch(() => null);
  if (!data || !Number.isInteger(data.id) || !/^[0-9a-f]{64}$/.test(data.token || '')) throw fail('other');
  if (String(code).trim()) write(CODE, String(code).trim());
  tidy();
  const rec = { id: data.id, token: data.token };
  if (!saveLiveRecord(matchId, rec)) throw fail('other'); // the phone is full: without the token nothing could be sent
  return rec;
}

// One job of the queue (see livesync.js): { body, end } sends a snapshot (and marks the match
// finished), { stop: true } ends the live score. Resolves to 'ok' | 'drop' | 'gone' | 'retry'.
export async function sendJob(rec, job, last = false) {
  const opts = { token: rec.token, keepalive: last };
  try {
    if (!job.stop) {
      const res = await call('PUT', `/api/live/${rec.id}`, { ...opts, body: job.body, keepalive: last && job.body.length < 30000 });
      const outcome = pushOutcome(res.status);
      if (outcome !== 'ok' || !job.end) return outcome;
    }
    const res = await call('POST', `/api/live/${rec.id}/end`, opts);
    return pushOutcome(res.status);
  } catch {
    return 'retry';
  }
}
