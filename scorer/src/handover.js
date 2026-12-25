// Match files: the backup file (every match) and the hand-over file (ONE match, to carry on
// scoring on another phone). Both use the same shape, so Restore reads either:
//   { kind, version, saved_at, single?, matches: [{ id, archived, created_at, updated_at, state }] }
// Nothing here touches storage or wording, so the rules are tested in test/handover.test.js.
import { summarize } from './engine.js';
import { okShotField } from './wagon.js';
import { okRules } from './localrules.js';
import { okFixes } from './editball.js';

export const BACKUP_KIND = 'challengers-scorer-backup';
export const BACKUP_VERSION = 1;
export const MAX_MATCH_FILE = 2 * 1024 * 1024; // one match is a few KB; 2 MB is far beyond a Test
export const MAX_BACKUP_FILE = 12 * 1024 * 1024; // a phone's whole storage is smaller than this

// The reasons a file is refused. The screen turns the code into a sentence.
export class FileError extends Error {
  constructor(code) { super(code); this.code = code; }
}

// Player ids are used as keys, so a file may only bring plain ones.
const RESERVED = ['__proto__', 'constructor', 'prototype'];
const okPid = (v) => v == null || (typeof v === 'string' && !RESERVED.includes(v));
const okEvent = (e) => isObj(e) && [e.pid, e.striker, e.nonStriker, e.bowler, e.wicket?.out, e.wicket?.fielder].every(okPid)
  && (e.nbOff == null || ['bat', 'b', 'lb'].includes(e.nbOff))
  && okShotField(e.shot); // shot map: no shot, or direction and distance in range
const okPlayer = (p) => isObj(p) && typeof p.pid === 'string' && okPid(p.pid) && typeof p.name === 'string';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// A match row that the app can open: checked by working its score out, the same way History does.
export function validRow(r) {
  if (!isObj(r) || !/^[a-z0-9]{4,40}$/i.test(String(r.id))) return false;
  const s = r.state;
  if (!isObj(s) || !isObj(s.config) || !isObj(s.toss)) return false;
  if (!okRules(s.config.rules)) return false; // local rules: none (older files), or switches and numbers in range
  if (s.meta != null && (!isObj(s.meta) || ![s.meta.date, s.meta.venue].every((v) => v == null || typeof v === 'string'))) return false;
  if (!Array.isArray(s.teams) || s.teams.length !== 2) return false;
  if (!s.teams.every((tm) => isObj(tm) && typeof tm.name === 'string' && Array.isArray(tm.players) && tm.players.every(okPlayer))) return false;
  if (!Array.isArray(s.innings) || !s.innings.length) return false;
  if (!s.innings.every((inn) => isObj(inn) && (inn.team === 0 || inn.team === 1) && Array.isArray(inn.events) && inn.events.every(okEvent))) return false;
  if (!okFixes(s.fixes, okEvent, okPid)) return false; // corrections: none (older files), or a short checked list
  try { matchBrief(s); } catch { return false; }
  return true;
}

const cleanRow = (r) => {
  const now = new Date().toISOString();
  const created = typeof r.created_at === 'string' && r.created_at ? r.created_at : now;
  return { id: String(r.id), archived: !!r.archived, created_at: created, updated_at: typeof r.updated_at === 'string' && r.updated_at ? r.updated_at : created, state: r.state };
};

export function backupFileText(rows) {
  return JSON.stringify({ kind: BACKUP_KIND, version: BACKUP_VERSION, saved_at: new Date().toISOString(), matches: rows });
}

// One match, never archived on the way out (the other phone should see it in History).
export function matchFileText(row) {
  return JSON.stringify({
    kind: BACKUP_KIND, version: BACKUP_VERSION, saved_at: new Date().toISOString(), single: true,
    matches: [{ id: row.id, archived: false, created_at: row.created_at, updated_at: row.updated_at, state: row.state }],
  });
}

// Reads a picked file. `size` is the file's size in bytes (the text's length when not given).
// Returns { single, rows }; throws FileError('too_big' | 'not_backup' | 'newer' | 'broken').
export function readMatchFile(text, size = String(text).length) {
  if (size > MAX_BACKUP_FILE) throw new FileError('too_big');
  let data;
  try { data = JSON.parse(text); } catch { throw new FileError('not_backup'); }
  if (!isObj(data) || data.kind !== BACKUP_KIND || !Array.isArray(data.matches)) throw new FileError('not_backup');
  if (!Number.isInteger(data.version) || data.version < 1) throw new FileError('not_backup');
  if (data.version > BACKUP_VERSION) throw new FileError('newer');
  const single = data.single === true;
  if (single) {
    if (size > MAX_MATCH_FILE) throw new FileError('too_big');
    if (data.matches.length !== 1 || !validRow(data.matches[0])) throw new FileError('broken');
    return { single, rows: [cleanRow(data.matches[0])] };
  }
  // a backup: a match that cannot be opened is left out, the rest still come back
  const seen = new Set();
  const rows = [];
  for (const r of data.matches) {
    if (!validRow(r) || seen.has(String(r.id))) continue;
    seen.add(String(r.id));
    rows.push(cleanRow(r));
  }
  if (data.matches.length && !rows.length) throw new FileError('broken');
  return { single, rows };
}

// Splits incoming rows by what this phone already has. `existing(id)` gives the phone's row or null.
//   fresh: not here yet;  same: here and identical;  clashes: here but different ({ incoming, existing }).
export function sortIncoming(rows, existing) {
  const out = { fresh: [], same: [], clashes: [] };
  for (const r of rows) {
    const mine = existing(r.id);
    if (!mine) out.fresh.push(r);
    else if (JSON.stringify(mine.state) === JSON.stringify(r.state)) out.same.push(r);
    else out.clashes.push({ incoming: r, existing: mine });
  }
  return out;
}

// What the "which copy?" question shows for one copy of a match.
export function matchBrief(state) {
  const innings = state.innings.map((_, i) => {
    const s = summarize(state, i);
    return { team: s.teamName, score: `${s.runs}/${s.wickets}${s.declared ? 'd' : ''}`, overs: s.overs };
  });
  const events = state.innings.reduce((n, inn) => n + inn.events.length, 0);
  return { innings, events };
}

// "match-asad-v-hamid-2026-11-16": plain letters only, so every phone and chat app keeps the name.
export function matchFileName(state) {
  const part = (s) => String(s || '').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 20);
  const teams = [part(state.teams?.[0]?.name), part(state.teams?.[1]?.name)].filter(Boolean).join('-v-');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(state.meta?.date || '') ? state.meta.date : '';
  return ['match', teams, date].filter(Boolean).join('-');
}
