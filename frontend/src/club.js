import { useSyncExternalStore } from 'react';
import { api, cached } from './api';

// Club details, notices and sponsors from GET /api/club, fetched once per visit and shared by
// every component that needs them (last visit's copy is shown straight away).
// Until the admin fills something in, the site's own wording below is used.
export const CLUB_NAME = 'The Challengers';
export const CLUB_TAGLINE = 'Play Hard. Play Fair. Challenge Everything.';

const PATH = '/api/club';
let club = cached(PATH);
let asked = false;
const listeners = new Set();

function show(next) {
  club = next;
  listeners.forEach((l) => l());
}

export function loadClub(force = false) {
  if (asked && !force) return;
  asked = true;
  api.getClub().then(show).catch(() => { asked = false; }); // try again on the next page
}

// The admin's Club tab calls this after a save, so the open site shows the change at once.
export function setClub(next) {
  try { localStorage.setItem(`cc_cache:${PATH}`, JSON.stringify(next)); } catch { /* cache is optional */ }
  show(next);
}

function subscribe(l) {
  listeners.add(l);
  loadClub();
  return () => listeners.delete(l);
}

export function useClub() {
  return useSyncExternalStore(subscribe, () => club) || {};
}

export const clubName = (c) => c?.name || CLUB_NAME;

// Links typed by the admin are checked by the server; this is the second lock on the same door.
export const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);

// The admin's own map link, or a Google Maps search for the address.
export function mapsLink(c) {
  const own = safeUrl(c?.maps_url);
  if (own) return own;
  return c?.ground_address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.ground_address)}` : null;
}

export const whatsappLink = (c) => (/^\d{8,15}$/.test(c?.whatsapp || '') ? `https://wa.me/${c.whatsapp}` : null);

// Today on the visitor's own calendar, as 2026-12-24 (not UTC: at 1 am in India UTC is still yesterday).
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const noticeIsLive = (n, today = localDay()) => !!n?.ends_on && n.ends_on >= today;

// Notices a visitor closed stay closed on that phone. Only ids of notices that still exist
// are kept, so the list never grows.
const HIDDEN = 'cc_notices_hidden';

export function hiddenNotices() {
  try {
    const list = JSON.parse(localStorage.getItem(HIDDEN));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function hideNotice(id, liveIds = []) {
  const next = [...new Set([...hiddenNotices(), id])].filter((x) => x === id || liveIds.includes(x));
  try { localStorage.setItem(HIDDEN, JSON.stringify(next)); } catch { /* private mode: hidden for this visit only */ }
  return next;
}
