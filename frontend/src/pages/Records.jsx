import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Crown, CircleDot, Flame, Zap, ShieldHalf, Users, Trophy, ArrowRight, CalendarDays } from 'lucide-react';
import { api, cached } from '../api';
import { SkeletonCards, EmptyState } from '../components/Feedback';
import { PlayerAvatar } from '../components/PlayerCard';
import StatNumber from '../components/StatNumber';
import { t, formatDate } from '../i18n';
import ShareButton from '../components/ShareButton';
import { useClub, clubName } from '../club';
import './records.css';

const score = (r) => `${r.runs}${r.not_out ? '*' : ''}`;
const fixed2 = (v) => (typeof v === 'number' ? v.toFixed(2) : v);

// How each kind of record from GET /api/stats/records is shown: the big figure, an optional
// word after it, and small "label: value" lines under it. A kind not listed here is skipped.
const KINDS = {
  highest_score: { label: 'k_highest_score', icon: Crown, figure: score, lines: (r) => [['k_balls', r.balls]] },
  best_bowling: { label: 'k_best_bowling', icon: CircleDot, figure: (r) => `${r.wickets}/${r.runs}`, lines: (r) => [['k_overs', r.overs]] },
  most_sixes: { label: 'k_rec_most_sixes', icon: Flame, figure: (r) => r.sixes, unit: 'k_sixes', lines: (r) => [['k_score', `${score(r)} (${r.balls})`]] },
  best_strike_rate: { label: 'k_rec_best_sr', icon: Zap, figure: (r) => fixed2(r.rate), lines: (r) => [['k_score', `${score(r)} (${r.balls})`]] },
  best_economy: { label: 'k_rec_best_eco', icon: ShieldHalf, figure: (r) => fixed2(r.rate), lines: (r) => [['k_lb_figures', `${r.wickets}/${r.runs}`], ['k_overs', r.overs]] },
  highest_total: { label: 'k_rec_highest_total', icon: Users, figure: (r) => r.score || r.n },
  win_runs: { label: 'k_rec_win_runs', icon: Trophy, figure: (r) => r.n, unit: 'k_runs' },
  win_wickets: { label: 'k_rec_win_wickets', icon: Trophy, figure: (r) => r.n, unit: 'k_wickets' },
};

function RecordCard({ rec, index }) {
  const kind = KINDS[rec.kind];
  const raw = kind.figure(rec);
  const figure = String(raw);
  const lines = kind.lines ? kind.lines(rec) : [];
  return (
    <article className={`rec-card ${rec.player ? '' : 'team'}`} data-reveal style={{ '--i': index }}>
      <kind.icon className="rec-ghost" size={132} strokeWidth={1.4} aria-hidden="true" />
      <header className="rec-top">
        <span className="rec-icon"><kind.icon size={18} aria-hidden="true" /></span>
        <h3>{t(kind.label)}</h3>
      </header>
      <div className="rec-figure">
        <strong dir="ltr" className={figure.length > 6 ? 'long' : ''}><StatNumber value={raw} /></strong>
        {kind.unit && <span>{t(kind.unit)}</span>}
      </div>
      {(lines.length > 0 || rec.min_balls) && (
        <ul className="rec-lines">
          {lines.map(([label, value]) => <li key={label}>{t(label)}: <b dir="ltr">{value}</b></li>)}
          {rec.min_balls ? <li className="rec-min">{t('k_rec_min_balls', { n: rec.min_balls })}</li> : null}
        </ul>
      )}
      {rec.player ? (
        <Link to={`/players/${rec.player.id}`} className="rec-who">
          <PlayerAvatar player={rec.player} className="rec-avatar" size={96} />
          <strong>{rec.player.name}</strong>
        </Link>
      ) : (
        <div className="rec-who">
          <img className="rec-avatar crest" src="/crest-sm.webp" width="44" height="44" alt="" loading="lazy" />
          <strong>The Challengers</strong>
        </div>
      )}
      <Link to={`/matches/${rec.match_id}`} className="rec-match" aria-label={`${t('k_rec_view_match')}: ${t('k_vs_name', { name: rec.opponent })}`}>
        <span className="rec-match-text">
          <span>{t('k_vs_name', { name: rec.opponent })}</span>
          <small><CalendarDays size={13} aria-hidden="true" />{formatDate(rec.date)}</small>
        </span>
        <ArrowRight size={17} aria-hidden="true" />
      </Link>
    </article>
  );
}

// The club record book: one card per record that exists, nothing for the ones that do not.
export default function Records() {
  const [data, setData] = useState(() => cached('/api/stats/records'));
  const [error, setError] = useState('');

  useEffect(() => { api.getRecords().then(setData).catch((e) => setError(e.message || 'failed')); }, []);

  const records = (data?.records || []).filter((r) => KINDS[r.kind]);
  const club = useClub();
  // the first five records, worded here, for the share picture (share.js)
  const shareRows = () => records.slice(0, 5).map((r) => {
    const kind = KINDS[r.kind];
    return {
      label: t(kind.label),
      figure: `${kind.figure(r)}${kind.unit ? ` ${t(kind.unit)}` : ''}`,
      who: r.player ? r.player.name : clubName(club),
      vs: t('k_vs_name', { name: r.opponent }),
    };
  });

  return (
    <div className="container section">
      <div className="share-head">
        <h2 data-reveal>{t('k_records_title')}</h2>
        {records.length > 0 && (
          <ShareButton fileName="club-records.png"
            card={() => ({ kind: 'records', rows: shareRows(), clubName: clubName(club) })}
            text={() => t('k_sh_records_text', { team: clubName(club) })} />
        )}
      </div>
      {!data && !error ? <SkeletonCards count={6} /> : !data ? (
        <EmptyState icon={Award} title={t('k_rec_load_fail')}>{error === 'failed' ? '' : error}</EmptyState>
      ) : records.length === 0 ? (
        <EmptyState icon={Award} title={t('k_rec_empty')}>{t('k_rec_empty_msg')}</EmptyState>
      ) : (
        <>
          <p className="rec-intro" data-reveal>{t('k_records_intro')}</p>
          <div className="rec-grid">
            {records.map((rec, i) => <RecordCard key={rec.kind} rec={rec} index={i} />)}
          </div>
        </>
      )}
    </div>
  );
}
