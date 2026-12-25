import { CalendarDays, Clock, MapPin, Trophy } from 'lucide-react';
import { daysAway, formatDay, formatTime } from '../fixtures';
import { FixtureChip, WhatsAppIcon, shareLink, useNow } from './NextMatch';
import { t } from '../i18n';
import AvailabilityButton from './Availability';
import './fixtures.css';

// Matches page: the fixtures still to be played, soonest first, above the results.
export default function UpcomingMatches({ fixtures, teamName = 'The Challengers' }) {
  const now = useNow(60000);
  if (!fixtures || fixtures.length === 0) return null;
  // what is still to come first; fixtures whose day has passed (result awaited) go last
  const coming = fixtures.filter((m) => daysAway(m, now) >= 0);
  const past = fixtures.filter((m) => daysAway(m, now) < 0);
  return (
    <section className="fx-section">
      <h3 data-reveal>{t('k_upcoming')}</h3>
      <div className="fx-grid">
        {[...coming, ...past].map((m) => (
          <article key={m.id} className="fx-card" data-reveal>
            <div className="fx-card-top">
              <FixtureChip match={m} now={now} />
              {m.tournament_name && <span className="fx-tour"><Trophy size={13} aria-hidden="true" />{m.tournament_name}</span>}
            </div>
            <strong className="fx-opp">{t('k_vs_name', { name: m.opponent })}</strong>
            <div className="fx-meta">
              <span><CalendarDays size={14} aria-hidden="true" />{formatDay(m, now)}</span>
              {m.match_time && <span><Clock size={14} aria-hidden="true" />{formatTime(m.match_time)}</span>}
              <span><MapPin size={14} aria-hidden="true" />{m.venue || t('k_venue_tbd')}</span>
            </div>
            <AvailabilityButton match={m} now={now} />
            <a className="fx-share" href={shareLink(m, teamName)} target="_blank" rel="noopener noreferrer" aria-label={t('k_fx_share_btn')}>
              <WhatsAppIcon size={17} /> {t('k_fx_share_short')}
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
