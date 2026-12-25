import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, Crown, Target, Star, Zap, ShieldHalf, Flame, Trophy, CircleDot, Medal, CalendarDays, ArrowRight, Info } from 'lucide-react';
import { api, cached } from '../api';
import { SkeletonCards, EmptyState } from '../components/Feedback';
import { PlayerAvatar } from '../components/PlayerCard';
import StatNumber from '../components/StatNumber';
import { t, formatDate } from '../i18n';
import './awards.css';

const fixed2 = (v) => (typeof v === 'number' ? v.toFixed(2) : v);
const digits = (v) => (/^\d{4}$/.test(v || '') && Number(v) > 0 ? String(Number(v)) : '');

// How each award from GET /api/stats/awards is shown. figure: the winner's number; unit: the word
// after it; lines: small "label: value" facts; min: the fair minimum (the number comes with the
// award); match: the award is for one innings, so it links to that match. tone: the card's colour.
const KINDS = {
  orange_cap: { label: 'k_aw_orange_cap', sub: 'k_most_runs', icon: Crown, tone: 'orange', figure: (w) => w.runs, unit: 'k_runs', lines: (w) => [['k_innings', w.innings]] },
  purple_cap: { label: 'k_aw_purple_cap', sub: 'k_most_wickets', icon: Target, tone: 'purple', figure: (w) => w.wickets, unit: 'k_wickets', lines: (w) => [['k_innings', w.innings]] },
  mvp: { label: 'k_aw_mvp', sub: 'k_aw_mvp_sub', icon: Star, tone: 'gold', figure: (w) => w.points, unit: 'k_points', lines: (w) => [['k_matches', w.matches]] },
  best_strike_rate: { label: 'k_best_sr', icon: Zap, tone: 'sky', figure: (w) => fixed2(w.rate), lines: (w) => [['k_runs', w.runs], ['k_balls', w.balls]], min: 'k_aw_min_faced' },
  best_economy: { label: 'k_best_economy', icon: ShieldHalf, tone: 'green', figure: (w) => fixed2(w.rate), lines: (w) => [['k_overs', w.overs], ['k_runs', w.runs]], min: 'k_aw_min_bowled' },
  most_sixes: { label: 'k_most_sixes', icon: Flame, tone: 'red', figure: (w) => w.sixes, unit: 'k_sixes', lines: (w) => [['k_innings', w.innings]] },
  best_innings: { label: 'k_aw_best_innings', sub: 'k_aw_best_innings_sub', icon: Trophy, tone: 'gold', figure: (w) => `${w.runs}${w.not_out ? '*' : ''}`, lines: (w) => [['k_balls', w.balls]], match: true },
  best_bowling: { label: 'k_aw_best_spell', sub: 'k_aw_best_spell_sub', icon: CircleDot, tone: 'purple', figure: (w) => `${w.wickets}/${w.runs}`, lines: (w) => [['k_overs', w.overs]], match: true },
  most_potm: { label: 'k_aw_most_potm', icon: Medal, tone: 'sky', figure: (w) => w.awards, unit: 'k_aw_unit_awards' },
};
const SHOW_WINNERS = 4; // a shared award lists this many names, then "+n more"
const SHOW_RUNNERS = 2;

function MatchLink({ row }) {
  return (
    <Link to={`/matches/${row.match_id}`} className="aw-match">
      <span>{t('k_vs_name', { name: row.opponent })}</span>
      <small><CalendarDays size={12} aria-hidden="true" />{formatDate(row.date)}</small>
    </Link>
  );
}

function AwardCard({ award, index }) {
  const kind = KINDS[award.kind];
  const winners = award.winners || [];
  const runners = award.runners_up || [];
  const shared = winners.length > 1;
  const hero = winners[0];
  const lines = kind.lines ? kind.lines(hero) : [];
  return (
    <article className={`aw-card tone-${kind.tone} ${shared ? 'shared' : ''}`} data-reveal style={{ '--i': index }}>
      <span className="aw-rays" aria-hidden="true" />
      <header className="aw-top">
        <span className="aw-icon"><kind.icon size={20} aria-hidden="true" /></span>
        <div className="aw-title">
          <h3>{t(kind.label)}</h3>
          {kind.sub && <span>{t(kind.sub)}</span>}
        </div>
        {shared && <span className="aw-shared">{t('k_aw_shared')}</span>}
      </header>

      {shared ? (
        <>
          <div className="aw-figure">
            <strong dir="ltr"><StatNumber value={kind.figure(hero)} /></strong>
            {kind.unit && <span>{t(kind.unit)}</span>}
          </div>
          <ul className="aw-winners">
            {winners.slice(0, SHOW_WINNERS).map((w) => (
              <li key={w.id}>
                <Link to={`/players/${w.id}`} className="aw-who">
                  <PlayerAvatar player={w} className="aw-avatar sm" size={96} />
                  <strong>{w.name}</strong>
                </Link>
                {kind.match && <MatchLink row={w} />}
              </li>
            ))}
            {winners.length > SHOW_WINNERS && <li className="aw-more">{t('k_aw_more', { n: winners.length - SHOW_WINNERS })}</li>}
          </ul>
        </>
      ) : (
        <div className="aw-hero">
          <Link to={`/players/${hero.id}`} className="aw-hero-photo" aria-label={hero.name}>
            <PlayerAvatar player={hero} className="aw-avatar" size={200} />
          </Link>
          <div className="aw-hero-text">
            <div className="aw-figure">
              <strong dir="ltr"><StatNumber value={kind.figure(hero)} /></strong>
              {kind.unit && <span>{t(kind.unit)}</span>}
            </div>
            <Link to={`/players/${hero.id}`} className="aw-name">{hero.name}</Link>
          </div>
        </div>
      )}

      {((!shared && lines.length > 0) || (kind.min && award.min_balls)) && (
        <ul className="aw-lines">
          {!shared && lines.map(([label, value]) => <li key={label}>{t(label)}: <b dir="ltr">{value}</b></li>)}
          {kind.min && award.min_balls ? <li className="aw-min"><Info size={12} aria-hidden="true" />{t(kind.min, { n: award.min_balls })}</li> : null}
        </ul>
      )}
      {!shared && kind.match && <MatchLink row={hero} />}

      {runners.length > 0 && (
        <div className="aw-runner">
          <span className="aw-runner-label">{t('k_aw_runner_up')}</span>
          <div className="aw-runner-list">
            {runners.slice(0, SHOW_RUNNERS).map((r) => (
              <Link key={r.id} to={`/players/${r.id}`} className="aw-runner-who">
                <PlayerAvatar player={r} className="aw-avatar xs" size={96} />
                <span>{r.name}</span>
                <b dir="ltr">{kind.figure(r)}</b>
              </Link>
            ))}
            {runners.length > SHOW_RUNNERS && <span className="aw-more">{t('k_aw_more', { n: runners.length - SHOW_RUNNERS })}</span>}
          </div>
        </div>
      )}
    </article>
  );
}

// Season awards and the all-time hall of fame: one trophy card per award that has a winner.
export default function Awards() {
  // the season lives in the address (/awards?year=2026), so a season's page can be shared
  const [params, setParams] = useSearchParams();
  const year = digits(params.get('year'));
  const path = `/api/stats/awards${year ? `?year=${year}` : ''}`;
  const [data, setData] = useState(() => cached(path));
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setData(cached(path));
    setError('');
    api.getAwards(year).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(e.message || 'failed'); });
    return () => { live = false; };
  }, [path, year]);

  const pick = (y) => setParams(y ? { year: String(y) } : {}, { replace: true });
  // the choices come with every answer; the all-time answer of the last visit fills in until then
  const years = data?.years || cached('/api/stats/awards')?.years || [];
  const shownYears = year && !years.some((y) => String(y) === year) ? [Number(year), ...years] : years;
  const fresh = data && String(data.year || '') === year;
  const awards = (fresh ? data.awards || [] : []).filter((a) => KINDS[a.kind] && a.winners?.length > 0);

  return (
    <div className="container section">
      <h2 data-reveal>{year ? `${t('k_aw_title')} ${year}` : t('k_aw_hall')}</h2>
      <p className="aw-intro" data-reveal>{t('k_aw_intro')}</p>

      <div className="stat-tabs aw-years" role="group" aria-label={t('k_aw_season')}>
        <button type="button" className={`stat-tab ${year ? '' : 'active'}`} aria-pressed={!year} onClick={() => pick('')}>
          <Trophy size={16} aria-hidden="true" />{t('k_lb_all_time')}
        </button>
        {shownYears.map((y) => (
          <button type="button" key={y} className={`stat-tab ${String(y) === year ? 'active' : ''}`} aria-pressed={String(y) === year} onClick={() => pick(y)}>
            <span dir="ltr">{y}</span>
          </button>
        ))}
      </div>

      {!fresh && !error ? <SkeletonCards count={6} /> : !fresh ? (
        <EmptyState icon={Award} title={t('k_aw_load_fail')}>{error === 'failed' ? '' : error}</EmptyState>
      ) : awards.length === 0 ? (
        <EmptyState icon={Award} title={t('k_aw_empty')}>{t('k_aw_empty_msg')}</EmptyState>
      ) : (
        <div className="aw-grid" key={year || 'all'}>
          {awards.map((a, i) => <AwardCard key={a.kind} award={a} index={i} />)}
        </div>
      )}
      <p className="aw-links">
        <Link to="/records" className="section-link"><Award size={15} aria-hidden="true" /> {t('k_records')} <ArrowRight size={15} aria-hidden="true" /></Link>
        <Link to={year ? `/leaderboard?year=${year}` : '/leaderboard'} className="section-link"><Trophy size={15} aria-hidden="true" /> {t('k_leaderboard')} <ArrowRight size={15} aria-hidden="true" /></Link>
      </p>
    </div>
  );
}
