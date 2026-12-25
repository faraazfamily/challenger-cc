import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, ArrowRight, Info, CalendarDays } from 'lucide-react';
import { api, cached } from '../api';
import { PlayerAvatar } from './PlayerCard';
import { CountUp } from '../motion';
import { t, formatDate } from '../i18n';
import './matchstar.css';

// Scorecard shorthand, always left to right: 57* (41) with the bat, 3/15 (4) with the ball.
function Figures({ p }) {
  return (
    <span className="star-figs">
      {p.bat && <span className="star-fig"><em>{t('k_batting')}</em><b dir="ltr">{p.bat.runs}{p.bat.not_out ? '*' : ''} ({p.bat.balls})</b></span>}
      {p.bowl && <span className="star-fig"><em>{t('k_bowling')}</em><b dir="ltr">{p.bowl.wickets}/{p.bowl.runs} ({p.bowl.overs})</b></span>}
    </span>
  );
}

function StarMain({ p, kicker, children }) {
  return (
    <div className="potm-main">
      <Link to={`/players/${p.id}`} className="potm-photo" aria-label={p.name}>
        <PlayerAvatar player={p} className="potm-avatar" size={200} />
        <span className="potm-medal" aria-hidden="true"><Award size={16} /></span>
      </Link>
      <div className="potm-info">
        <span className="potm-kicker"><Award size={14} aria-hidden="true" />{kicker}</span>
        <Link to={`/players/${p.id}`} className="potm-name">{p.name}</Link>
        <Figures p={p} />
        {children}
      </div>
      <div className="potm-points">
        <strong><CountUp value={p.points} /></strong>
        <span>{t('k_points')}</span>
      </div>
    </div>
  );
}

// Match page: the player with the most points in this match, then the next two.
// stars comes with GET /api/matches/:id (best first); nothing is drawn without a scorecard.
export function PotmBanner({ stars }) {
  if (!Array.isArray(stars) || stars.length === 0) return null;
  const [best, ...rest] = stars;
  return (
    <section className="potm" data-reveal>
      <StarMain p={best} kicker={t('k_potm')} />
      {rest.length > 0 && (
        <div className="potm-rest">
          <span className="potm-sub">{t('k_potm_next')}</span>
          {rest.map((p, i) => (
            <Link key={p.id} to={`/players/${p.id}`} className="potm-row" style={{ '--i': i }}>
              <PlayerAvatar player={p} className="potm-mini" size={96} />
              <span className="potm-row-text">
                <strong>{p.name}</strong>
                <Figures p={p} />
              </span>
              <span className="potm-pts">{t('k_pts', { n: p.points })}</span>
            </Link>
          ))}
        </div>
      )}
      <p className="potm-note"><Info size={14} aria-hidden="true" /><span>{t('k_potm_note')}</span></p>
    </section>
  );
}

// Home page: the same winner for the newest match that has a scorecard. Draws nothing until
// there is one.
export default function LastMatchStar() {
  const [data, setData] = useState(() => cached('/api/stats/mvp'));
  useEffect(() => { api.getMvp().then(setData).catch(() => {}); }, []);

  const star = data?.star;
  if (!star?.player) return null;
  return (
    <section className="star-block">
      <div className="section-head" data-reveal>
        <h2>{t('k_star_last')}</h2>
        <Link to="/leaderboard?tab=mvp" className="section-link">{t('k_mvp')} <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>
      <div className="potm home" data-reveal>
        <StarMain p={star.player} kicker={t('k_potm')}>
          <Link to={`/matches/${star.match_id}`} className="potm-match">
            <span>{t('k_vs_name', { name: star.opponent })}</span>
            <small><CalendarDays size={13} aria-hidden="true" />{formatDate(star.date)}</small>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </StarMain>
      </div>
    </section>
  );
}
