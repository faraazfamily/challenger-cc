import { useSyncExternalStore } from 'react';
import { api, cached } from './api';
import { daysAway, formatDay, formatTime } from './fixtures';
import { t } from './i18n';

// "Who is coming?": each squad player answers in / maybe / out for a fixture.
// There are no player accounts: the phone only remembers which player its owner is.

export const STATUSES = ['in', 'maybe', 'out'];

// The words for a list of players (third person): Coming / Maybe / Not coming / No answer yet.
export const LIST_LABEL = { in: 'k_av_coming', maybe: 'k_av_list_maybe', out: 'k_av_list_out', none: 'k_av_waiting' };
// The words on a player's own buttons (first person): I'm in / Not sure / Can't come.
export const MY_LABEL = { in: 'k_av_in', maybe: 'k_av_maybe', out: 'k_av_out' };

// ---------------------------------------------------------------- who am I (this phone)

const ME = 'cc_me'; // localStorage: the player id picked on this phone

export function getMe() {
  try {
    const id = Number(localStorage.getItem(ME));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null; // private mode: pick the name each visit
  }
}

export function setMe(id) {
  try { localStorage.setItem(ME, String(id)); } catch { /* lasts for this visit only */ }
}

export function forgetMe() {
  try { localStorage.removeItem(ME); } catch { /* nothing was saved */ }
}

// ---------------------------------------------------------------- rules and lists

// A player can answer until the match day ends on their own calendar.
export function canAnswer(match, now = new Date()) {
  return match?.result === 'Upcoming' && daysAway(match, now) >= 0;
}

// players: [{ id, name, photo_url, status }] in the order they answered -> one list per answer.
export function groupAnswers(players) {
  const groups = { in: [], maybe: [], out: [], none: [] };
  (players || []).forEach((p) => (groups[p.status] || groups.none).push(p));
  return groups;
}

export function countAnswers(players) {
  const g = groupAnswers(players);
  return { in: g.in.length, maybe: g.maybe.length, out: g.out.length, none: g.none.length };
}

// The text the admin pastes into the team's WhatsApp group, in the site's current language:
// match, day and time, ground, then the lists. *stars* are WhatsApp's bold.
export function whatsappList({ match, teamName, players }) {
  const groups = groupAnswers(players);
  const lines = [`*${t('k_av_wa_match', { team: teamName, name: match.opponent })}*`];
  lines.push(formatDay(match) + (match.match_time ? `, ${formatTime(match.match_time)}` : ''));
  if (match.venue) lines.push(t('k_av_wa_ground', { ground: match.venue }));
  [...STATUSES, 'none'].forEach((status) => {
    const list = groups[status];
    if (list.length === 0) return;
    lines.push('', `*${t('k_av_wa_head', { label: t(LIST_LABEL[status]), n: list.length })}*`);
    list.forEach((p, i) => lines.push(`${i + 1}. ${p.name}`));
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------- counts of every fixture

// GET /api/availability, fetched once per visit and shared by every card that shows a count
// (last visit's copy is shown straight away, like the club details).
const PATH = '/api/availability';
let summary = cached(PATH) || [];
let asked = false;
const listeners = new Set();

function show(next) {
  summary = Array.isArray(next) ? next : [];
  listeners.forEach((l) => l());
}

export function loadSummary(force = false) {
  if (asked && !force) return;
  asked = true;
  api.getAvailabilitySummary().then(show).catch(() => { asked = false; }); // try again on the next page
}

// After an answer is saved the server sends that match's fresh counts: show them at once.
export function setCounts(matchId, counts) {
  if (!counts) return;
  const row = { match_id: matchId, in: counts.in || 0, maybe: counts.maybe || 0, out: counts.out || 0, none: counts.none || 0 };
  show([...summary.filter((r) => r.match_id !== matchId), row]);
}

function subscribe(l) {
  listeners.add(l);
  loadSummary();
  return () => listeners.delete(l);
}

// { in, maybe, out, none } for one fixture, or null while nothing is known yet.
export function useAvailabilityCounts(matchId) {
  const rows = useSyncExternalStore(subscribe, () => summary);
  return rows.find((r) => r.match_id === matchId) || null;
}
