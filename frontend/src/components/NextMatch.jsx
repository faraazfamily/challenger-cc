import { useEffect, useState } from 'react';
import { CalendarDays, Clock, MapPin, MessageCircle, Trophy } from 'lucide-react';
import { fixtureState, nextFixture, formatDay, formatTime } from '../fixtures';
import { t } from '../i18n';
import AvailabilityButton from './Availability';
import './fixtures.css';

// The clock, refreshed a few times a minute (and when the phone comes back to the page),
// so the countdown stays right without a timer running every second.
export function useNow(ms = 15000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [ms]);
  return now;
}

// "In 6 days" / "Tomorrow" / "Today" / "Yesterday" / "Result awaited"
export function FixtureChip({ match, now }) {
  const { state, away } = fixtureState(match, now);
  const label = state === 'awaited' ? t('k_fx_awaited')
    : away === -1 ? t('k_fx_yesterday')
      : away === 0 ? t('k_fx_today')
        : away === 1 ? t('k_fx_tomorrow') : t('k_fx_in_days', { days: away });
  return <span className={`fx-chip ${state}`}>{label}</span>;
}

// The message a player forwards to the team group, ending with the site's address.
export function shareLink(match, teamName) {
  const when = formatDay(match) + (match.match_time ? `, ${formatTime(match.match_time)}` : '');
  const vars = { team: teamName, name: match.opponent, when, ground: match.venue };
  const text = `${t(match.venue ? 'k_fx_share' : 'k_fx_share_no_ground', vars)}\n${window.location.origin}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// Chat bubble for the WhatsApp buttons (lucide carries no brand marks).
export function WhatsAppIcon({ size = 18 }) {
  return <MessageCircle size={size} aria-hidden="true" />;
}

function Unit({ value, one, many }) {
  return (
    <div className="nm-unit">
      {/* the key restarts the little flip each time the number changes */}
      <strong key={value}>{String(value).padStart(2, '0')}</strong>
      <span>{t(value === 1 ? one : many)}</span>
    </div>
  );
}

// Home page: the next fixture with a live countdown and a WhatsApp share button.
// Shows nothing while there is no fixture, so a club that never adds one sees no empty box.
export default function NextMatch({ matches, team }) {
  const now = useNow();
  const match = nextFixture(matches, now);
  if (!match) return null;
  const s = fixtureState(match, now);
  const teamName = team?.name || 'The Challengers';

  return (
    <section className={`next-match ${s.state}`} data-reveal aria-label={t('k_fx_next_match')}>
      <span className="nm-glow" aria-hidden="true" />
      <div className="nm-top">
        <span className="nm-kicker"><span className="nm-dot" aria-hidden="true" />{t('k_fx_next_match')}</span>
        {match.tournament_name && <span className="nm-tour"><Trophy size={14} aria-hidden="true" />{match.tournament_name}</span>}
      </div>
      <div className="nm-main">
        <div className="nm-teams">
          <span className="nm-us">{teamName}</span>
          <em>{t('k_vs')}</em>
          <strong className="nm-opp">{match.opponent}</strong>
        </div>
        <div className="nm-meta">
          <span><CalendarDays size={15} aria-hidden="true" />{formatDay(match, now)}</span>
          {match.match_time && <span><Clock size={15} aria-hidden="true" />{formatTime(match.match_time)}</span>}
          <span><MapPin size={15} aria-hidden="true" />{match.venue || t('k_venue_tbd')}</span>
        </div>
      </div>
      <div className="nm-side">
        {s.state === 'soon' ? (
          <div className="nm-count" role="timer" aria-label={t('k_fx_starts_in')}>
            <span className="nm-count-label">{t('k_fx_starts_in')}</span>
            <div className="nm-units">
              <Unit value={s.days} one="k_fx_day" many="k_fx_days" />
              {s.timed && <Unit value={s.hours} one="k_fx_hour" many="k_fx_hours" />}
              {s.timed && <Unit value={s.minutes} one="k_fx_minute" many="k_fx_minutes" />}
            </div>
          </div>
        ) : (
          <div className={`nm-state ${s.state}`}>
            {t(s.state === 'today' ? 'k_fx_match_day' : s.state === 'yesterday' ? 'k_fx_yesterday' : 'k_fx_awaited')}
          </div>
        )}
        <AvailabilityButton match={match} now={now} />
        {s.state !== 'awaited' && s.state !== 'yesterday' && (
          <a className="btn nm-share" href={shareLink(match, teamName)} target="_blank" rel="noopener noreferrer">
            <WhatsAppIcon /> {t('k_fx_share_btn')}
          </a>
        )}
      </div>
    </section>
  );
}
