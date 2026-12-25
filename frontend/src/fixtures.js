import { LANGS } from './i18n';

// Fixtures: matches still to be played (result 'Upcoming'), with a date and an optional start
// time "HH:MM". Everything here is plain date arithmetic on the visitor's own clock.

const DAY = 86400000;

const parts = (isoDate) => String(isoDate || '').slice(0, 10).split('-').map(Number);

// The match day at midnight, local time ("2026-12-30" must not slide to the 29th in the evening).
export function fixtureDay(m) {
  const [y, mo, d] = parts(m.match_date);
  return new Date(y, (mo || 1) - 1, d || 1);
}

// The moment play starts; midnight of the match day when no time was given.
export function fixtureStart(m) {
  const day = fixtureDay(m);
  const [h, min] = String(m.match_time || '').split(':').map(Number);
  if (Number.isFinite(h) && Number.isFinite(min)) day.setHours(h, min, 0, 0);
  return day;
}

// Whole calendar days from today to the match day: 0 today, 1 tomorrow, -1 yesterday.
export function daysAway(m, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((fixtureDay(m) - today) / DAY);
}

// Where a fixture stands right now:
//   soon      still to start: days (and hours, minutes when it has a start time) to go
//   today     it is match day (a timed match: play has started)
//   yesterday the match day was yesterday
//   awaited   the match day passed more than a day ago and no result was entered yet
export function fixtureState(m, now = new Date()) {
  const away = daysAway(m, now);
  const timed = /^\d{1,2}:\d{2}$/.test(m.match_time || '');
  if (timed) {
    const ms = fixtureStart(m) - now;
    if (ms > 0) {
      const mins = Math.ceil(ms / 60000);
      return { state: 'soon', timed, away, days: Math.floor(mins / 1440), hours: Math.floor((mins % 1440) / 60), minutes: mins % 60 };
    }
  } else if (away > 0) {
    return { state: 'soon', timed, away, days: away, hours: 0, minutes: 0 };
  }
  if (away >= 0) return { state: 'today', timed, away };
  return { state: away === -1 ? 'yesterday' : 'awaited', timed, away };
}

// Upcoming matches, soonest first, and the played ones in the order the API gave them.
export function splitMatches(matches) {
  const upcoming = [];
  const played = [];
  (matches || []).forEach((m) => (m.result === 'Upcoming' ? upcoming : played).push(m));
  upcoming.sort((a, b) => fixtureStart(a) - fixtureStart(b) || a.id - b.id);
  return { upcoming, played };
}

// The fixture for the home page: the next one still to come (or being played today). When every
// fixture is in the past, the latest of them, which then shows as yesterday / result awaited.
export function nextFixture(matches, now = new Date()) {
  const { upcoming } = splitMatches(matches);
  if (upcoming.length === 0) return null;
  const live = upcoming.find((m) => ['soon', 'today'].includes(fixtureState(m, now).state));
  return live || upcoming[upcoming.length - 1];
}

const locale = () => LANGS.find((l) => l.code === document.documentElement.lang)?.locale;

// "Wed, 30 Dec" in the visitor's language (with the year when it is not this year).
export function formatDay(m, now = new Date()) {
  const day = fixtureDay(m);
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (day.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return day.toLocaleDateString(locale(), opts);
}

// "16:30" -> "4:30 PM" (or the visitor's own way of writing a time).
export function formatTime(hhmm) {
  const [h, min] = String(hhmm || '').split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return '';
  return new Date(2000, 0, 1, h, min).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
}

// Today as "2026-12-24" on the visitor's own calendar (not UTC), for date inputs.
export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
