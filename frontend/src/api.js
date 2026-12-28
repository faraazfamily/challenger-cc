import { tx } from './i18n';

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

// Photos are served by the API server (/uploads/...), not by the website host,
// so they need the API address in front when the two live on different domains.
// width (96 / 200 / 400 / 800) asks the API for a small JPEG of a photo instead of the
// full camera file; leave it out for the original (PDFs, videos, downloads).
export function assetUrl(path, width) {
  if (path && path.startsWith('/uploads/')) return `${BASE}${path}${width ? `?w=${width}` : ''}`;
  return path;
}

function authHeaders() {
  const token = localStorage.getItem('cc_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// The admin token lasts a fixed time (see backend auth.go). When the server says it is no
// longer valid, drop it and send the admin to the login page instead of showing raw errors.
const TOKEN_ERRORS = new Set(['Invalid or expired token', 'Missing or invalid Authorization header']);

async function handle(res) {
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && TOKEN_ERRORS.has(data.error) && localStorage.getItem('cc_token')) {
    localStorage.removeItem('cc_token');
    if (!window.location.pathname.startsWith('/login')) window.location.assign('/login?expired=1');
    throw new Error(tx('Your login has expired. Please log in again.'));
  }
  if (!res.ok) throw new Error(tx(data.error || 'Request failed'));
  return data;
}

// Public pages keep the last answer of each GET in localStorage. They paint that straight away
// and swap in the fresh answer when it arrives, so a slow (cold) server never shows an empty page.
const CACHE = 'cc_cache:';

export function cached(path) {
  try {
    return JSON.parse(localStorage.getItem(CACHE + path));
  } catch {
    return null;
  }
}

// Public reads retry once after a short pause on a network error or a 5xx, so a single
// hiccup (cold server, dropped connection) does not show up as an error on the page.
async function getWithRetry(path) {
  try {
    const res = await fetch(`${BASE}${path}`, { headers: authHeaders() });
    if (res.status < 500) return res;
  } catch { /* network error: try once more below */ }
  await new Promise((r) => setTimeout(r, 600));
  return fetch(`${BASE}${path}`, { headers: authHeaders() });
}

function getCached(path) {
  return getWithRetry(path).then(handle).then((data) => {
    try { localStorage.setItem(CACHE + path, JSON.stringify(data)); } catch { /* storage full: just skip the cache */ }
    return data;
  });
}

export const api = {
  // Auth
  login: (username, password) =>
    fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ username, password }),
    }).then(handle),

  changeCredentials: (payload) =>
    fetch(`${BASE}/api/auth/credentials`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),


  // AI helper: rejects with an Error whose .why is 'wait' | 'busy' | 'net' | 'off'
  askAI: async (body) => {
    const fail = (why) => { throw Object.assign(new Error(why), { why }); };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 115000); // a sleeping server needs up to a minute to wake
    try {
      const res = await fetch(`${BASE}/api/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, app: 'web' }), signal: ctl.signal }).catch(() => fail('net'));
      if (res.status === 429) fail('wait');
      if (!res.ok) fail((await res.json().catch(() => ({}))).error === 'busy' ? 'busy' : 'off');
      return await res.json().catch(() => fail('off'));
    } finally { clearTimeout(timer); }
  },

  // Languages
  getTranslations: (lang) => getCached(`/api/translations/${lang}`),

  // Team
  getTeam: () => getCached('/api/team'),
  updateTeam: (formData) =>
    fetch(`${BASE}/api/team`, { method: 'PUT', headers: { ...authHeaders() }, body: formData }).then(handle),

  // Club desk: details, notices and sponsors (one small answer for the public pages)
  getClub: () => getCached('/api/club'),
  saveClub: (payload) =>
    fetch(`${BASE}/api/club`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),
  getClubNotices: () => fetch(`${BASE}/api/club/notices`, { headers: authHeaders() }).then(handle),
  addClubNotice: (payload) =>
    fetch(`${BASE}/api/club/notices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),
  deleteClubNotice: (id) =>
    fetch(`${BASE}/api/club/notices/${id}`, { method: 'DELETE', headers: { ...authHeaders() } }).then(handle),
  addClubSponsor: (formData) =>
    fetch(`${BASE}/api/club/sponsors`, { method: 'POST', headers: { ...authHeaders() }, body: formData }).then(handle),
  updateClubSponsor: (id, formData) =>
    fetch(`${BASE}/api/club/sponsors/${id}`, { method: 'PUT', headers: { ...authHeaders() }, body: formData }).then(handle),
  deleteClubSponsor: (id) =>
    fetch(`${BASE}/api/club/sponsors/${id}`, { method: 'DELETE', headers: { ...authHeaders() } }).then(handle),

  // Players
  getPlayers: () => getCached('/api/players'),
  getPlayer: (id) => getCached(`/api/players/${id}`),
  createPlayer: (formData) =>
    fetch(`${BASE}/api/players`, { method: 'POST', headers: { ...authHeaders() }, body: formData }).then(handle),
  updatePlayer: (id, formData) =>
    fetch(`${BASE}/api/players/${id}`, { method: 'PUT', headers: { ...authHeaders() }, body: formData }).then(handle),
  deletePlayer: (id) =>
    fetch(`${BASE}/api/players/${id}`, { method: 'DELETE', headers: { ...authHeaders() } }).then(handle),

  setMatchInRecords: (id, inRecords) =>
    fetch(`${BASE}/api/matches/${id}/in-records`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ in_records: inRecords }),
    }).then(handle),

  // Tournaments
  getTournaments: () => fetch(`${BASE}/api/tournaments`, { headers: authHeaders() }).then(handle),
  createTournament: (payload) =>
    fetch(`${BASE}/api/tournaments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),
  updateTournament: (id, payload) =>
    fetch(`${BASE}/api/tournaments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),
  deleteTournament: (id) =>
    fetch(`${BASE}/api/tournaments/${id}`, { method: 'DELETE', headers: { ...authHeaders() } }).then(handle),

  // Tournament points table (pages/Tournaments.jsx, components/AdminPointsTable.jsx)
  getTournamentTables: () => getCached('/api/tournament-tables'),
  getTournamentTable: (id) => getCached(`/api/tournaments/${id}/table`),
  getTournamentTableFresh: (id) => fetch(`${BASE}/api/tournaments/${id}/table`, { cache: 'no-store' }).then(handle),
  ttWrite: (method, path, payload) =>
    fetch(`${BASE}/api/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    }).then(handle),

  // Matches
  getMatches: () => getCached('/api/matches'),
  getMatch: (id) => getCached(`/api/matches/${id}`),
  createMatch: (payload) =>
    fetch(`${BASE}/api/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),
  updateMatch: (id, payload) =>
    fetch(`${BASE}/api/matches/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),
  deleteMatch: (id) =>
    fetch(`${BASE}/api/matches/${id}`, { method: 'DELETE', headers: { ...authHeaders() } }).then(handle),
  saveMatchStats: (id, payload) =>
    fetch(`${BASE}/api/matches/${id}/stats`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(payload),
    }).then(handle),

  // Who is coming? (availability.js). The public answer needs no login; the admin one does.
  getAvailabilitySummary: () => getCached('/api/availability'),
  getAvailability: (matchId) => getWithRetry(`/api/matches/${matchId}/availability`).then(handle),
  setAvailability: (matchId, playerId, status) =>
    fetch(`${BASE}/api/matches/${matchId}/availability`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ player_id: playerId, status }),
    }).then(handle),
  adminSetAvailability: (matchId, playerId, status) =>
    fetch(`${BASE}/api/matches/${matchId}/availability/admin`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ player_id: playerId, status }),
    }).then(handle),

  // Scorecards
  importScorecard: (formData) =>
    fetch(`${BASE}/api/scorecards/upload`, { method: 'POST', headers: { ...authHeaders() }, body: formData }).then(handle),
  rereadScorecards: () =>
    fetch(`${BASE}/api/scorecards/reread`, { method: 'POST', headers: { ...authHeaders() } }).then(handle),
  uploadScorecard: (matchId, formData) =>
    fetch(`${BASE}/api/scorecards/${matchId}/upload`, { method: 'POST', headers: { ...authHeaders() }, body: formData }).then(handle),

  // Live score link (pages/Live.jsx polls it: never cached, never retried here)
  getLiveMatches: () => fetch(`${BASE}/api/live`, { cache: 'no-store' }).then(handle),
  getLiveMatch: (id, rev) => fetch(`${BASE}/api/live/${id}${rev ? `?rev=${rev}` : ''}`, { cache: 'no-store' }),
  getLiveAdmin: () => fetch(`${BASE}/api/live-admin`, { headers: authHeaders(), cache: 'no-store' }).then(handle),
  setLiveCode: (code) =>
    fetch(`${BASE}/api/live-admin/code`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ code }),
    }).then(handle),
  deleteLiveMatch: (id) =>
    fetch(`${BASE}/api/live/${id}`, { method: 'DELETE', headers: { ...authHeaders() } }).then(handle),

  // Stats
  // query: '' or '?tournament=1&year=2026&player=4' (see pages/Leaderboard.jsx)
  getLeaderboard: (query = '') => getCached(`/api/stats/leaderboard${query}`),
  getMvp: (query = '') => getCached(`/api/stats/mvp${query}`),
  getRecords: () => getCached('/api/stats/records'),
  getRatings: () => getCached('/api/stats/ratings'),
  getAwards: (year = '') => getCached(`/api/stats/awards${year ? `?year=${year}` : ''}`),
  getTeamRecord: () => getCached('/api/stats/team-record'),
  getMilestones: () => getCached('/api/stats/milestones'),
};

// Reads the expiry inside the token, so an expired login goes to the login page right away.
export function isLoggedIn() {
  const token = localStorage.getItem('cc_token');
  if (!token) return false;
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (exp && exp * 1000 <= Date.now()) return false;
  } catch { /* not a JWT we can read: let the server decide */ }
  return true;
}
