import { useEffect, useState } from 'react';
import { setSeo } from '../seo';
import { useParams, Link } from 'react-router-dom';
import { api, cached } from '../api';
import { UserX, Trophy, ArrowRight, Swords } from 'lucide-react';
import PlayerStage from '../components/PlayerStage';
import PlayerLog from '../components/PlayerLog';
import ShareButton from '../components/ShareButton';
import PowerCard from '../components/PowerCard';
import { useClub, clubName } from '../club';
import { SkeletonStage, EmptyState } from '../components/Feedback';
import { t, tx } from '../i18n';
import './playerprofile.css';

export default function PlayerProfile() {
  const { id } = useParams();
  const [player, setPlayer] = useState(() => cached(`/api/players/${id}`));
  const [error, setError] = useState('');
  const club = useClub();

  useEffect(() => {
    setPlayer(cached(`/api/players/${id}`));
    api.getPlayer(id).then(setPlayer).catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (player?.name) setSeo(`${player.name} - Player Profile`, `${player.name} of The Challengers Cricket Club: batting and bowling career stats, matches and form.`, `/players/${id}`);
  }, [id, player?.name]);
  if (error && !player) return <div className="container section"><EmptyState icon={UserX} title={t('k_player_not_found')}>{error}</EmptyState></div>;
  if (!player) return <SkeletonStage />;

  return (
    <div className="container section">
      <PlayerStage player={player} />
      <div className="share-row pp-actions">
        <ShareButton fileName={`player-${player.id}.png`}
          card={() => ({ kind: 'player', player, clubName: clubName(club) })}
          text={() => t('k_sh_player_text', { name: player.name, team: clubName(club) })} />
        <Link to={`/leaderboard?player=${player.id}`} className="section-link pp-action"><Trophy size={15} aria-hidden="true" /> {t('k_lb_see_rank')} <ArrowRight size={15} aria-hidden="true" /></Link>
        <Link to={`/compare?a=${player.id}`} className="section-link pp-action"><Swords size={15} aria-hidden="true" /> {t('k_cmp_with')} <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>

      <PowerCard player={player} clubName={clubName(club)} />

      <h2 data-reveal>{t('k_career_batting')}</h2>
      <div className="card career-card">
        <table className="career-table">
          <thead>
            <tr><th>{t('k_innings')}</th><th>{t('k_runs')}</th><th>{t('k_highest')}</th><th>{t('k_average')}</th><th>{t('k_strike_rate')}</th><th>{t('k_fours')}</th><th>{t('k_sixes')}</th></tr>
          </thead>
          <tbody>
            <tr>
              <td data-label={t('k_innings')}>{player.career.batting.innings}</td>
              <td className="key" data-label={t('k_runs')}>{player.career.batting.runs}</td>
              <td data-label={t('k_highest')}>{player.career.batting.highestScore}</td>
              <td data-label={t('k_average')}>{tx(player.career.batting.average)}</td>
              <td data-label={t('k_strike_rate')}>{player.career.batting.strikeRate}</td>
              <td data-label={t('k_fours')}>{player.career.batting.fours}</td>
              <td data-label={t('k_sixes')}>{player.career.batting.sixes}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 data-reveal>{t('k_career_bowling')}</h2>
      <div className="card career-card">
        <table className="career-table">
          <thead>
            <tr><th>{t('k_innings')}</th><th>{t('k_overs')}</th><th>{t('k_wickets')}</th><th>{t('k_average')}</th><th>{t('k_economy')}</th><th>{t('k_maidens')}</th></tr>
          </thead>
          <tbody>
            <tr>
              <td data-label={t('k_innings')}>{player.career.bowling.innings}</td>
              <td data-label={t('k_overs')}>{player.career.bowling.overs}</td>
              <td className="key" data-label={t('k_wickets')}>{player.career.bowling.wickets}</td>
              <td data-label={t('k_average')}>{tx(player.career.bowling.average)}</td>
              <td data-label={t('k_economy')}>{player.career.bowling.economy}</td>
              <td data-label={t('k_maidens')}>{player.career.bowling.maidens}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {Array.isArray(player.match_log) && <PlayerLog player={player} />}
    </div>
  );
}
