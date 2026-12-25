import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Swords, ArrowRight, Trophy, Target, Zap, ShieldHalf, Star, Crown, CircleDot, Scale, Flame, ChevronsRight, Info, CalendarRange } from 'lucide-react';
import { api, cached } from '../api';
import { SkeletonRows, EmptyState } from '../components/Feedback';
import { PlayerAvatar } from '../components/PlayerCard';
import StatNumber from '../components/StatNumber';
import { reducedMotion } from '../motion';
import { t, formatDate } from '../i18n';
import './leaderboard.css';

const fixed2 = (v) => (typeof v === 'number' ? v.toFixed(2) : v);
const runs = ['k_runs', (r) => r.runs];
const innings = ['k_innings', (r) => r.innings];

// One entry per table. main = the number the table is ranked on (also shown on the podium),
// cols = the columns after it, rule = the fair minimum printed under the table,
// match = each row is one innings, so it also says which match it was.
const TABS = [
  { key: 'mostRuns', label: 'k_most_runs', icon: Trophy, main: runs, cols: [innings] },
  { key: 'mostWickets', label: 'k_most_wickets', icon: Target, main: ['k_wickets', (r) => r.wickets], cols: [innings] },
  { key: 'mvp', label: 'k_mvp', icon: Star, main: ['k_points', (r) => r.points], cols: [['k_batting', (r) => r.bat_points], ['k_bowling', (r) => r.bowl_points], ['k_matches', (r) => r.matches]] },
  { key: 'highestScore', label: 'k_highest_score', icon: Crown, main: ['k_score', (r) => `${r.runs}${r.not_out ? '*' : ''}`], cols: [['k_balls', (r) => r.balls]], match: true },
  { key: 'bestBowling', label: 'k_best_bowling', icon: CircleDot, main: ['k_lb_figures', (r) => `${r.wickets}/${r.runs_conceded}`], cols: [['k_overs', (r) => r.overs]], match: true },
  { key: 'bestAverage', label: 'k_best_average', icon: Scale, main: ['k_average', (r) => fixed2(r.average)], cols: [runs, innings], rule: ['k_lb_rule_avg', 'min_innings', 3] },
  { key: 'bestStrikeRate', label: 'k_best_sr', icon: Zap, main: ['k_sr', (r) => fixed2(r.strike_rate)], cols: [runs, ['k_balls', (r) => r.balls]], rule: ['k_lb_rule_sr', 'min_balls_faced', 30] },
  { key: 'bestEconomy', label: 'k_best_economy', icon: ShieldHalf, main: ['k_economy', (r) => fixed2(r.economy)], cols: [['k_overs', (r) => r.overs], ['k_runs', (r) => r.runs_conceded]], rule: ['k_lb_rule_eco', 'min_balls_bowled', 30] },
  { key: 'mostSixes', label: 'k_most_sixes', icon: Flame, main: ['k_sixes', (r) => r.sixes], cols: [innings] },
  { key: 'mostFours', label: 'k_most_fours', icon: ChevronsRight, main: ['k_fours', (r) => r.fours], cols: [innings] },
];

const digits = (v) => (/^\d{1,9}$/.test(v || '') ? v : '');

// Top three on a podium: 2nd, 1st (raised), 3rd. Photos come from the cached squad list.
function Podium({ rows, value, label }) {
  const squad = cached('/api/players') || [];
  const withPhoto = (r) => ({ ...squad.find((p) => p.id === r.id), ...r });
  const order = [rows[1], rows[0], rows[2]];
  return (
    <div className="podium">
      <span className="podium-lights" aria-hidden="true" />
      {order.map((r, k) => {
        if (!r) return <div key={k} className="podium-spot empty" />;
        const place = k === 1 ? 1 : k === 0 ? 2 : 3;
        return (
          <Link key={r.id} to={`/players/${r.id}`} className={`podium-spot p${place}`} style={{ '--k': k }}>
            <span className="podium-photo">
              {place === 1 && <Crown className="podium-crown" size={22} aria-hidden="true" />}
              <PlayerAvatar player={withPhoto(r)} className="podium-avatar" size={200} />
              <span className={`lb-rank r${place}`}>{place}</span>
            </span>
            <strong>{r.name}</strong>
            <span className="podium-value"><StatNumber value={value(r)} /></span>
            <span className="podium-label">{label}</span>
            <span className="podium-block" aria-hidden="true" />
          </Link>
        );
      })}
    </div>
  );
}

// "How points work": the formula lives in the database (fn_mvp_points); these lines describe it.
function PointsHelp() {
  return (
    <details className="lb-how">
      <summary><Info size={16} aria-hidden="true" />{t('k_mvp_how')}</summary>
      <ul>
        {['k_mvp_bat', 'k_mvp_bat_bonus', 'k_mvp_bowl', 'k_mvp_bowl_bonus'].map((key, i) => <li key={key} style={{ '--i': i }}>{t(key)}</li>)}
      </ul>
      <p>{t('k_mvp_note')}</p>
    </details>
  );
}

export default function Leaderboard() {
  const [params, setParams] = useSearchParams();
  const tournament = digits(params.get('tournament'));
  const year = tournament ? '' : digits(params.get('year'));
  const player = Number(digits(params.get('player'))) || 0;
  const query = [tournament && `tournament=${tournament}`, year && `year=${year}`, player && `player=${player}`].filter(Boolean).join('&');
  const qs = query ? `?${query}` : '';

  // Last visit's answer first. A link with ?player= has usually not been opened before, so the
  // same tables without that player fill in until the real answer lands.
  const plain = qs.replace(/[?&]player=\d+$/, '');
  const remembered = (path) => cached(`${path}${qs}`) || cached(`${path}${plain}`);

  const [boards, setBoards] = useState(() => remembered('/api/stats/leaderboard'));
  const [mvp, setMvp] = useState(() => remembered('/api/stats/mvp'));
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState('');
  const mine = useRef(null);

  useEffect(() => {
    let live = true;
    setBoards(remembered('/api/stats/leaderboard'));
    setMvp(remembered('/api/stats/mvp'));
    setFailed(false);
    api.getLeaderboard(qs).then((d) => { if (live) setBoards(d); }).catch(() => { if (live) setFailed(true); });
    api.getMvp(qs).then((d) => { if (live) setMvp(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [qs]);

  const rowsOf = (key) => (key === 'mvp' ? mvp?.players : boards?.[key]) || [];

  // Which table: the one in the address, else the one tapped, else (coming from a player's
  // profile) the first table that player is in, else Most Runs.
  const fromUrl = TABS.find((x) => x.key === params.get('tab'))?.key;
  const firstWithPlayer = player ? TABS.find((x) => rowsOf(x.key).some((r) => r.id === player))?.key : '';
  const tab = fromUrl || picked || firstWithPlayer || 'mostRuns';
  const active = TABS.find((x) => x.key === tab);
  const rows = rowsOf(tab);
  const loading = (tab === 'mvp' ? !mvp : !boards) && !failed;

  const change = (edit) => setParams((old) => { const next = new URLSearchParams(old); edit(next); return next; }, { replace: true });
  const pickTab = (key) => { setPicked(key); change((p) => p.set('tab', key)); };
  const pickPeriod = (value) => change((p) => {
    p.delete('tournament');
    p.delete('year');
    if (value.startsWith('t')) p.set('tournament', value.slice(1));
    if (value.startsWith('y')) p.set('year', value.slice(1));
  });

  // Bring the highlighted player's row into view once its table is on screen.
  const mineShown = rows.some((r) => r.id === player);
  useEffect(() => {
    if (!mineShown || !mine.current) return undefined;
    const timer = setTimeout(() => mine.current?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }), 350);
    return () => clearTimeout(timer);
  }, [mineShown, tab, qs]);

  // The choices come with every answer; the unfiltered answer from the last visit fills in until then.
  const filters = boards?.filters || cached('/api/stats/leaderboard')?.filters || { tournaments: [], years: [] };
  const period = tournament ? `t${tournament}` : year ? `y${year}` : '';
  const showPeriod = period !== '' || filters.tournaments.length > 0 || filters.years.length > 0;
  const rule = active.rule ? t(active.rule[0], { n: boards?.rules?.[active.rule[1]] ?? active.rule[2] }) : '';
  const anyNumbers = TABS.some((x) => rowsOf(x.key).length > 0);

  return (
    <div className="container section">
      <div className="lb-head">
        <h2 data-reveal>{t('k_leaderboard')}</h2>
        {showPeriod && (
          <label className="lb-period" data-reveal>
            <CalendarRange size={16} aria-hidden="true" />
            <select value={period} onChange={(e) => pickPeriod(e.target.value)} aria-label={t('k_lb_period')}>
              <option value="">{t('k_lb_all_time')}</option>
              {/* a filter from an old link that is no longer on offer still shows as chosen */}
              {tournament && !filters.tournaments.some((x) => String(x.id) === tournament) && <option value={period}>{t('k_tournament')}</option>}
              {year && !filters.years.some((y) => String(y) === year) && <option value={period}>{year}</option>}
              {filters.tournaments.length > 0 && (
                <optgroup label={t('k_lb_by_tournament')}>
                  {filters.tournaments.map((x) => <option key={x.id} value={`t${x.id}`}>{x.name}</option>)}
                </optgroup>
              )}
              {filters.years.length > 0 && (
                <optgroup label={t('k_lb_by_year')}>
                  {filters.years.map((y) => <option key={y} value={`y${y}`}>{y}</option>)}
                </optgroup>
              )}
            </select>
          </label>
        )}
      </div>
      <div className="stat-tabs">
        {TABS.map((tb) => (
          <button type="button" key={tb.key} className={`stat-tab ${tab === tb.key ? 'active' : ''}`} aria-pressed={tab === tb.key} onClick={() => pickTab(tb.key)}>
            <tb.icon size={16} aria-hidden="true" />{t(tb.label)}
          </button>
        ))}
      </div>
      {loading ? <><div className="podium-skel" aria-hidden="true" /><SkeletonRows /></> : rows.length === 0 ? (
        active.rule && anyNumbers
          ? <EmptyState icon={active.icon} title={t('k_lb_none_min')}>{rule}</EmptyState>
          : anyNumbers || period
            ? <EmptyState icon={active.icon} title={t('k_lb_none_here')}>{t('k_lb_none_here_msg')}</EmptyState>
            : <EmptyState icon={Trophy} title={t('k_no_numbers')}>{t('k_no_numbers_msg')}</EmptyState>
      ) : (
        <>
        <Podium key={`${tab}${qs}`} rows={rows} value={active.main[1]} label={t(active.main[0])} />
        <div className="card lb-card">
          <table className="lb-table">
            <thead>
              <tr>
                <th>#</th><th>{t('k_player')}</th>
                <th>{t(active.main[0])}</th>
                {active.cols.map(([label]) => <th key={label}>{t(label)}</th>)}
                {active.match && <th>{t('k_lb_match')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const rank = r.rank ?? i + 1;
                const me = r.id === player;
                return (
                  // keyed by tab, so switching tabs re-plays the row reveal
                  <tr key={`${tab}${qs}-${r.id}`} ref={me ? mine : undefined} data-reveal className={`lb-row ${rank <= 3 ? 'lb-top' : ''} ${me ? 'lb-me' : ''}`}>
                    <td><span className={`lb-rank r${rank}`}>{rank}</span></td>
                    <td><Link to={`/players/${r.id}`} aria-current={me ? 'true' : undefined}>{r.name}</Link></td>
                    <td className="lb-main"><span className="lb-num" dir="ltr">{active.main[1](r)}</span></td>
                    {active.cols.map(([label, cell]) => <td key={label}>{cell(r)}</td>)}
                    {active.match && (
                      <td>
                        <Link to={`/matches/${r.match_id}`} className="lb-match">
                          <span>{t('k_vs_name', { name: r.opponent })}</span>
                          <small>{formatDate(r.date)}</small>
                        </Link>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
      {!loading && rows.length > 0 && rule && <p className="lb-note" data-reveal><Info size={15} aria-hidden="true" /><span>{rule}</span></p>}
      {!loading && tab === 'mvp' && <PointsHelp />}
      <p className="cmp-cta"><Link to={player ? `/compare?a=${player}` : '/compare'} className="section-link"><Swords size={15} aria-hidden="true" /> {t('k_cmp_two')} <ArrowRight size={15} aria-hidden="true" /></Link></p>
    </div>
  );
}
