import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { api, cached } from '../api';
import { SkeletonRows, EmptyState } from '../components/Feedback';
import UpcomingMatches from '../components/UpcomingMatches';
import { splitMatches } from '../fixtures';
import { t, tx, formatDate } from '../i18n';
import './matches.css';

function badgeClass(result) {
  if (result === 'Won') return 'badge badge-won';
  if (result === 'Lost') return 'badge badge-lost';
  return 'badge badge-upcoming';
}

export default function Matches() {
  const [matches, setMatches] = useState(() => cached('/api/matches')); // null = still loading

  useEffect(() => { api.getMatches().then(setMatches).catch(() => setMatches((m) => m || [])); }, []);

  // Fixtures still to be played get their own section; the table below holds results only.
  const { upcoming, played } = splitMatches(matches);

  return (
    <div className="container section">
      <h2 data-reveal>{t('k_matches')}</h2>
      {matches === null ? <SkeletonRows /> : matches.length === 0 ? (
        <EmptyState icon={CalendarDays} title={t('k_no_matches_yet')}>{t('k_no_matches_msg')}</EmptyState>
      ) : (
        <>
        <UpcomingMatches fixtures={upcoming} />
        {upcoming.length > 0 && played.length > 0 && <h3 className="fx-results-title" data-reveal>{t('k_fx_results')}</h3>}
        {played.length > 0 && (
        <div className="card">
          <table className="match-table">
            <thead>
              <tr><th>{t('k_date')}</th><th>{t('k_opponent')}</th><th>{t('k_tournament')}</th><th>{t('k_score')}</th><th>{t('k_result')}</th></tr>
            </thead>
            <tbody>
              {played.map((m) => (
                <tr key={m.id} className={m.result === 'Won' ? 'won' : m.result === 'Lost' ? 'lost' : undefined} data-reveal>
                  <td className="mt-date">{formatDate(m.match_date)}</td>
                  <td className="mt-opp"><Link to={`/matches/${m.id}`}>{m.opponent}</Link></td>
                  <td className="mt-tour">{m.tournament_name || '-'}</td>
                  <td className="mt-score">{m.our_score || '-'} {m.opponent_score ? `${t('k_vs')} ${m.opponent_score}` : ''}</td>
                  <td className="mt-res">
                    <span className={badgeClass(m.result)}>{tx(m.result)}</span>
                    {m.in_records === false && <span className="badge badge-upcoming" style={{ marginInlineStart: 6 }}>{t('k_not_counted')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
        </>
      )}
    </div>
  );
}
