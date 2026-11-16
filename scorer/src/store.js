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

// ---- backup file (to move matches to another phone) ----
const BACKUP_KIND = 'challengers-scorer-backup';

// Every match, archived ones too, as one JSON text.
export function backupText() {
  const rows = listMatches(false).concat(listMatches(true));
  return JSON.stringify({ kind: BACKUP_KIND, version: 1, saved_at: new Date().toISOString(), matches: rows });
}

// Adds the matches from a backup file. A match already on this phone is left as it is.
// Returns how many were added; throws if the file is not a backup.
export function restoreText(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not a scorer backup.'); }
  if (data?.kind !== BACKUP_KIND || !Array.isArray(data.matches)) throw new Error('That file is not a scorer backup.');
  const have = new Set(index().map((r) => String(r.id)));
  const rows = [...index()];
  let added = 0;
  for (const r of data.matches) {
    const ok = r && /^[a-z0-9]{4,40}$/i.test(String(r.id)) && r.state && Array.isArray(r.state.innings) && Array.isArray(r.state.teams);
    if (!ok || have.has(String(r.id))) continue;
    if (!writeJSON(KEY(r.id), r.state)) {
      writeJSON(INDEX, rows); // keep the ones that did fit
      throw new Error(`This phone ran out of room after ${added} matches.`);
    }
    rows.push({ id: String(r.id), archived: !!r.archived, created_at: r.created_at || new Date().toISOString(), updated_at: r.updated_at || r.created_at || new Date().toISOString() });
    have.add(String(r.id));
    added += 1;
  }
  writeJSON(INDEX, rows);
  return added;
}
