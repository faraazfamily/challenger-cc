// The club squad, fetched ONCE from the club website's API and kept on the phone, so names are
// picked with the website's exact spelling (the uploaded scorecard then matches every player).
// Nothing here needs the network after the first load, and nothing here can hold up a match.
const KEY = 'cs_squad';
const MAX_NAMES = 300;
const WAIT_MS = 75000; // the free server sleeps: waking it can take about a minute

// The API's player list -> clean, unique names in the website's spelling and order.
export function squadNames(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const names = [];
  for (const p of list) {
    const name = String((p && typeof p === 'object' ? p.name : p) ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const k = name.toLowerCase();
    if (!name || seen.has(k)) continue;
    seen.add(k);
    names.push(name);
    if (names.length >= MAX_NAMES) break;
  }
  return names;
}

// What is on the phone: { names, at } (at = ISO time of the load) or null.
export function savedSquad(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage.getItem(KEY) || 'null');
    const names = squadNames(v?.names);
    return names.length ? { names, at: typeof v.at === 'string' ? v.at : null } : null;
  } catch {
    return null;
  }
}

// Fetches and saves. Resolves { names, at }; rejects with .code 'slow' | 'empty' | 'network'.
export async function loadSquad(base, { fetcher = globalThis.fetch, storage = globalThis.localStorage, wait = WAIT_MS, now = () => new Date() } = {}) {
  const fail = (code) => Object.assign(new Error(code), { code });
  const stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => stop?.abort(), wait);
  let list;
  try {
    const res = await fetcher(`${base}/api/players`, { signal: stop?.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw fail('network');
    list = await res.json();
  } catch (e) {
    throw fail(stop?.signal.aborted ? 'slow' : 'network');
  } finally {
    clearTimeout(timer);
  }
  const names = squadNames(list);
  if (!names.length) throw fail('empty');
  const saved = { names, at: now().toISOString() };
  try { storage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage full: good for this visit */ }
  return saved;
}

// Devanagari (Hindi, Marathi) or Arabic-script (Arabic, Urdu) letters in a name: the scorecard
// PDF's font cannot print them and the website matches names in English letters.
export const otherScript = (name) => /[\u0900-\u097F\uA8E0-\uA8FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(name || ''));

// "Same teams again": a finished match's sides, rules and ground as the start of a new one.
// Players keep their names (and club ids); everything about the old match's play is left behind.
export function rematchSeed(state) {
  if (!state || !Array.isArray(state.teams) || state.teams.length !== 2) return null;
  const { config = {}, meta = {} } = state;
  return {
    format: config.format || 'Custom',
    config: { ...config },
    venue: String(meta.venue || ''),
    teams: state.teams.map((team) => ({
      name: String(team.name || ''),
      players: (team.players || []).filter((p) => String(p.name || '').trim()).map((p) => ({ playerId: p.playerId || null, name: String(p.name).trim() })),
    })),
  };
}
