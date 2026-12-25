import { t } from './i18n';
import { backupFileText, matchFileText, matchFileName, readMatchFile, sortIncoming } from './handover';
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
  if (!writeJSON(KEY(id), state)) throw new Error(t('k_sc_no_room'));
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

// ---- backup file (every match) and hand-over file (one match): see handover.js ----
const LAST_BACKUP = 'cs_last_backup';
const allRows = () => listMatches(false).concat(listMatches(true));

// Every match, archived ones too, as one JSON text.
export function backupText() {
  return backupFileText(allRows());
}

// One match as a small file, to carry on scoring on another phone. null: not on this phone.
export function matchFile(id) {
  const row = getMatch(id);
  return row ? { text: matchFileText(row), name: matchFileName(row.state) } : null;
}

const FILE_ERRORS = { too_big: 'k_sc_file_too_big', newer: 'k_sc_file_newer', broken: 'k_sc_file_broken', not_backup: 'k_sc_not_backup' };

// Reads a picked backup or match file without changing anything on the phone.
// Returns { single, fresh, same, clashes }; throws (worded) when the file is not usable.
export function readBackup(text, size) {
  let file;
  try { file = readMatchFile(text, size); } catch (e) { throw new Error(t(FILE_ERRORS[e?.code] || 'k_sc_not_backup')); }
  return { single: file.single, ...sortIncoming(file.rows, getMatch) };
}

// Adds matches that are not on this phone yet. Returns how many; throws when the phone is full.
export function addRows(list) {
  const have = new Set(index().map((r) => String(r.id)));
  const rows = [...index()];
  let added = 0;
  for (const r of list) {
    if (have.has(String(r.id))) continue;
    if (!writeJSON(KEY(r.id), r.state)) {
      writeJSON(INDEX, rows); // keep the ones that did fit
      throw new Error(t('k_sc_no_room_after', { n: added }));
    }
    rows.push({ id: String(r.id), archived: !!r.archived, created_at: r.created_at, updated_at: r.updated_at });
    have.add(String(r.id));
    added += 1;
  }
  writeJSON(INDEX, rows);
  return added;
}

// Puts the incoming copy in place of the match on this phone (only ever after the scorer said yes).
export function replaceMatch(row) {
  if (!index().some((r) => String(r.id) === String(row.id))) return addRows([row]) === 1;
  if (!writeJSON(KEY(row.id), row.state)) return false;
  writeJSON(INDEX, index().map((r) => (String(r.id) === String(row.id) ? { ...r, archived: false, updated_at: row.updated_at } : r)));
  return true;
}

// Adds the matches from a backup file. A match already on this phone is left as it is.
// Returns how many were added; throws if the file is not a backup.
export function restoreText(text) {
  return addRows(readBackup(text).fresh);
}

// ---- when the last backup was taken, for the reminder on the home screen ----
export function noteBackup() {
  writeJSON(LAST_BACKUP, { at: new Date().toISOString(), count: index().length });
}

// { at, days, fresh, total }: at null = never backed up; fresh = matches started since then.
export function backupInfo(now = Date.now()) {
  const last = readJSON(LAST_BACKUP, null);
  const rows = index();
  const at = last && !Number.isNaN(Date.parse(last.at)) ? last.at : null;
  if (!at) return { at: null, days: null, fresh: rows.length, total: rows.length };
  const days = Math.max(0, Math.floor((now - Date.parse(at)) / 86400000));
  return { at, days, fresh: rows.filter((r) => String(r.created_at) > at).length, total: rows.length };
}
