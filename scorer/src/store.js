// Every match lives on this device only (localStorage), like a phone scoring app: no account,
// no server, works with no network. One key per match keeps each save small, and an index
// lists them for History.
const INDEX = 'cs_matches';
const KEY = (id) => `cs_match_${id}`;

function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage full or blocked (private mode)
  }
}

const index = () => readJSON(INDEX, []);

// History rows, newest first: { id, archived, created_at, updated_at, state }.
export function listMatches(archived = false) {
  return index()
    .filter((r) => !!r.archived === archived)
    .map((r) => ({ ...r, state: readJSON(KEY(r.id), null) }))
    .filter((r) => r.state)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}

export function getMatch(id) {
  const row = index().find((r) => String(r.id) === String(id));
  const state = readJSON(KEY(id), null);
  return row && state ? { ...row, state } : null;
}

export function createMatch(state) {
  const now = new Date().toISOString();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  if (!writeJSON(KEY(id), state)) throw new Error('This phone has no room left to save the match.');
  writeJSON(INDEX, [...index(), { id, archived: false, created_at: now, updated_at: now }]);
  return id;
}

// Returns false when the phone could not save (storage full).
export function saveMatch(id, state) {
  if (!writeJSON(KEY(id), state)) return false;
  const now = new Date().toISOString();
  writeJSON(INDEX, index().map((r) => (String(r.id) === String(id) ? { ...r, updated_at: now } : r)));
  return true;
}

export function archiveMatch(id, archived) {
  writeJSON(INDEX, index().map((r) => (String(r.id) === String(id) ? { ...r, archived } : r)));
}

export function deleteMatch(id) {
  writeJSON(INDEX, index().filter((r) => String(r.id) !== String(id)));
  try { localStorage.removeItem(KEY(id)); } catch { /* already gone */ }
}

// Names typed in earlier matches for a team, so the same players are one tap away next time.
export function knownPlayers(teamName) {
  const want = String(teamName || '').trim().toLowerCase();
  if (!want) return [];
  const names = new Map();
  for (const r of listMatches(false).concat(listMatches(true))) {
    for (const t of r.state.teams || []) {
      if (t.name.trim().toLowerCase() !== want) continue;
      for (const p of t.players) {
        const k = p.name.trim().toLowerCase();
        if (k && !names.has(k)) names.set(k, p.name.trim());
      }
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

// Team names used before, for the New match boxes.
export function knownTeams() {
  const names = new Map();
  for (const r of listMatches(false).concat(listMatches(true))) {
    for (const t of r.state.teams || []) {
      const k = t.name.trim().toLowerCase();
      if (k && !names.has(k)) names.set(k, t.name.trim());
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}
