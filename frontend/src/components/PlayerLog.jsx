import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ClipboardList } from 'lucide-react';
import { CountUp } from '../motion';
import { EmptyState } from './Feedback';
import { Medal } from './Medal';
import { totalsFromLog, recentForm, badgesFor } from '../badges';
import { t, formatDate } from '../i18n';
import './playerlog.css';

const FIRST_ROWS = 8;
const score = (bat) => `${bat.runs}${bat.out ? '' : '*'}`;
const formClass = (inn) => (inn.runs >= 50 ? 'big' : inn.runs >= 30 ? 'good' : inn.runs === 0 && inn.out ? 'duck' : '');

// Everything under the career tables on a player's profile: highlight tiles, achievement
// medals, the recent form strip and the match-by-match list. All of it is worked out from
// player.match_log, which arrives inside the profile response itself (no second request).
export default function PlayerLog({ player }) {
  const rows = Array.isArray(player.match_log) ? player.match_log : [];
  const [showAll, setShowAll] = useState(false);
  const totals = useMemo(() => totalsFromLog(rows), [player.match_log]);
  const badges = useMemo(() => badgesFor(totals, player.joined_date), [totals, player.joined_date]);
  const form = useMemo(() => recentForm(rows), [player.match_log]);

  const earned = badges.filter((b) => b.earned);
  const ordered = [...earned, ...badges.filter((b) => !b.earned)];
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);
  const { top, bestBowl } = totals;

  const tiles = [
    ['k_matches_played', totals.matches],
    ['k_thirties', totals.thirties],
    ['k_fifties', totals.fifties],
    ['k_hundreds', totals.hundreds],
    ['k_ducks', totals.ducks],
  ];

  return (
    <>
      <h2 data-reveal className="plog-head">{t('k_career_highlights')}</h2>
      <div className="hl-grid">
        {tiles.map(([label, value], i) => (
          <div key={label} className="hl-slot" data-reveal>
            <div className="hl-tile" style={{ '--i': i }}>
              <strong><CountUp value={value} /></strong>
              <span>{t(label)}</span>
            </div>
          </div>
        ))}
        <div className="hl-slot wide" data-reveal>
          {top ? (
            <Link to={`/matches/${top.match_id}`} className="hl-tile link">
              <strong dir="ltr">{score(top)}</strong>
              <span>{t('k_highest_score')}</span>
              <em>{t('k_vs_name', { name: top.opponent })}</em>
            </Link>
          ) : (
            <div className="hl-tile"><strong>-</strong><span>{t('k_highest_score')}</span></div>
          )}
        </div>
        <div className="hl-slot wide" data-reveal>
          {bestBowl ? (
            <Link to={`/matches/${bestBowl.match_id}`} className="hl-tile link">
              <strong dir="ltr">{bestBowl.wickets}/{bestBowl.runs}</strong>
              <span>{t('k_best_bowling')}</span>
              <em>{t('k_vs_name', { name: bestBowl.opponent })}</em>
            </Link>
          ) : (
            <div className="hl-tile"><strong>-</strong><span>{t('k_best_bowling')}</span></div>
          )}
        </div>
      </div>

      <h2 data-reveal className="plog-head">{t('k_achievements')}</h2>
      <p className="medal-count" data-reveal>{t('k_badges_count', { n: earned.length, total: badges.length })}</p>
      <ul className="medal-grid">
        {ordered.map((b) => <Medal key={b.id} badge={b} />)}
      </ul>

      {form.length > 0 && (
        <>
          <h2 data-reveal className="plog-head">{t('k_recent_form')}</h2>
          <div className="form-strip" data-reveal>
            <ol className="form-chips" aria-label={t('k_recent_form_hint', { n: form.length })}>
              {form.map((inn, i) => (
                <li key={`${inn.match_id}-${inn.inn}`} style={{ '--i': i }}>
                  <Link to={`/matches/${inn.match_id}`} className={`form-chip ${formClass(inn)}`} title={t('k_vs_name', { name: inn.opponent })} dir="ltr">
                    {score(inn)}
                  </Link>
                </li>
              ))}
            </ol>
            <span className="form-hint">{t('k_recent_form_hint', { n: form.length })}</span>
          </div>
        </>
      )}

      <h2 data-reveal className="plog-head">{t('k_match_log')}</h2>
      {rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title={t('k_no_log')}>{t('k_no_log_msg')}</EmptyState>
      ) : (
        <div className="card mlog-card" data-reveal>
          <div className="mlog-row mlog-headrow" aria-hidden="true">
            <span>{t('k_date')}</span><span>{t('k_opponent')}</span><span>{t('k_batting')}</span><span>{t('k_bowling')}</span>
          </div>
          <ul className="mlog">
            {shown.map((row, i) => (
              <li key={`${row.match_id}-${row.inn}`} className={i >= FIRST_ROWS ? 'more' : ''} style={{ '--i': i - FIRST_ROWS }}>
                <Link to={`/matches/${row.match_id}`} className="mlog-row">
                  <span className="mlog-date">{formatDate(row.date)}</span>
                  <span className="mlog-opp">
                    <b>{t('k_vs_name', { name: row.opponent })}</b>
                    {row.two && <i>{t('k_innings_n', { n: row.inn })}</i>}
                  </span>
                  <span className="mlog-bat" data-label={t('k_batting')}>
                    {row.bat ? <><b dir="ltr" className={formClass(row.bat)}>{score(row.bat)}</b> <small dir="ltr">({row.bat.balls})</small></> : <small>-</small>}
                  </span>
                  <span className="mlog-bowl" data-label={t('k_bowling')}>
                    {row.bowl
                      ? <b dir="ltr">{row.bowl.overs}-{row.bowl.maidens}-{row.bowl.runs}-{row.bowl.wickets}</b>
                      : <small>-</small>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mlog-legend">{t('k_bowl_legend')}</p>
          {rows.length > FIRST_ROWS && (
            <button type="button" className={`mlog-more ${showAll ? 'open' : ''}`} onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
              {t(showAll ? 'k_show_less' : 'k_show_more')}
              {!showAll && ` (${rows.length - FIRST_ROWS})`}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </>
  );
}
