import { useEffect, useState } from 'react';
import { setSeo } from '../seo';
import { useParams } from 'react-router-dom';
import { CalendarDays, MapPin, Trophy, SearchX } from 'lucide-react';
import { api, cached } from '../api';
import { SkeletonStage, EmptyState } from '../components/Feedback';
import { PotmBanner } from '../components/MatchStar';
import ShareButton from '../components/ShareButton';
import { useClub, clubName } from '../club';
import { t, tx, formatDate } from '../i18n';
import './matches.css';

export default function MatchDetail() {
  const { id } = useParams();
  const [match, setMatch] = useState(() => cached(`/api/matches/${id}`));
  const [error, setError] = useState('');
  const club = useClub();

  useEffect(() => {
    setMatch(cached(`/api/matches/${id}`));
    setError('');
    api.getMatch(id).then(setMatch).catch((e) => setError(e.message || t('k_load_match_fail')));
  }, [id]);

  useEffect(() => {
    if (match?.opponent) setSeo(`The Challengers vs ${match.opponent}`, `The Challengers vs ${match.opponent}: result and full scorecard of the match.`, `/matches/${id}`);
  }, [id, match?.opponent]);
  if (!match && error) return <div className="container section"><EmptyState icon={SearchX} title={t('k_match_not_found')}>{error}</EmptyState></div>;
  if (!match) return <SkeletonStage />;

  // Test matches have 2 innings per side, so show which innings a row belongs to.
  const multi = match.batting.some((b) => b.innings_no > 1) || match.bowling.some((b) => b.innings_no > 1);

  return (
    <div className="container section">
      {/* scoreboard header: both totals side by side, result and match details */}
      <section className="match-hero">
        <div className="match-hero-top">
          <span className={`badge ${match.result === 'Won' ? 'badge-won' : match.result === 'Lost' ? 'badge-lost' : 'badge-upcoming'}`}>{tx(match.result)}</span>
          <span className="match-meta"><CalendarDays size={15} aria-hidden="true" />{formatDate(match.match_date)}</span>
          <span className="match-meta"><MapPin size={15} aria-hidden="true" />{match.venue || t('k_venue_tbd')}</span>
          <span className="match-meta"><Trophy size={15} aria-hidden="true" />{match.tournament_name || t('k_friendly')}</span>
        </div>
        <div className="match-teams">
          <div className={`match-team ${match.result === 'Won' ? 'winner' : ''}`}>
            <span>{clubName(club)}</span>
            <strong>{match.our_score || '—'}</strong>
          </div>
          <div className="match-vs">VS</div>
          <div className={`match-team right ${match.result === 'Lost' ? 'winner' : ''}`}>
            <span>{match.opponent}</span>
            <strong>{match.opponent_score || '—'}</strong>
          </div>
        </div>
        {match.result_note && <p className="match-note">{match.result_note}</p>}
      </section>
      <div className="share-row match">
        <ShareButton fileName={`match-${match.id}.png`}
          card={() => ({ kind: 'match', match, clubName: clubName(club) })}
          text={() => t('k_sh_match_text', { team: clubName(club), name: match.opponent, result: match.result_note || tx(match.result) })} />
      </div>
      {match.in_records === false && (
        <div className="review-note">{t('k_not_in_records')}</div>
      )}

      <PotmBanner stars={match.potm} />

      <h3 data-reveal>{t('k_batting')}</h3>
      <div className="card md-card" style={{ marginBottom: 24 }}>
        <table className="md-table md-bat">
          <thead><tr><th>{t('k_player')}</th>{multi && <th>{t('k_inn')}</th>}<th>{t('k_runs')}</th><th>{t('k_balls')}</th><th>{t('k_fours')}</th><th>{t('k_sixes')}</th><th className="md-dis">{t('k_dismissal')}</th></tr></thead>
          <tbody>
            {match.batting.length === 0 ? (
              <tr><td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{t('k_no_batting')}</td></tr>
            ) : match.batting.map((b) => (
              <tr key={b.id}>
                <td>{b.player_name}<span className="md-how">{tx(b.dismissal_type || (b.is_out ? '-' : 'Not Out'))}</span></td>{multi && <td>{b.innings_no}</td>}<td className="md-key">{b.runs}{!b.is_out && '*'}</td><td>{b.balls_faced}</td>
                <td>{b.fours}</td><td>{b.sixes}</td><td className="md-dis">{tx(b.dismissal_type || (b.is_out ? '-' : 'Not Out'))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 data-reveal>{t('k_bowling')}</h3>
      <div className="card md-card">
        <table className="md-table md-bowl">
          <thead><tr><th>{t('k_player')}</th>{multi && <th>{t('k_inn')}</th>}<th>{t('k_overs')}</th><th>{t('k_maidens')}</th><th>{t('k_runs')}</th><th>{t('k_wickets')}</th></tr></thead>
          <tbody>
            {match.bowling.length === 0 ? (
              <tr><td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{t('k_no_bowling')}</td></tr>
            ) : match.bowling.map((b) => (
              <tr key={b.id}>
                <td>{b.player_name}</td>{multi && <td>{b.innings_no}</td>}<td>{b.overs}</td><td>{b.maidens}</td><td>{b.runs_conceded}</td><td className="md-key">{b.wickets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
