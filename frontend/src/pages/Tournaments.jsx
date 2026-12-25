import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ListOrdered, CalendarDays, Clock, MapPin, Info, ArrowRight, Trophy, ChevronDown, Users } from 'lucide-react';
import { api, cached } from '../api';
import { SkeletonRows, EmptyState } from '../components/Feedback';
import PointsTable from '../components/PointsTable';
import ShareButton from '../components/ShareButton';
import { useClub, clubName } from '../club';
import { t, tx, formatDate } from '../i18n';
import './tournaments.css';

const RESULTS_SHOWN = 8;
const digits = (v) => (/^\d{1,9}$/.test(v || '') ? Number(v) : 0);

// One finished game: both sides with their score lines, the winner lit up.
function GameRow({ g, index }) {
  const aWon = g.result === 'A';
  const bWon = g.result === 'B';
  const outcome = aWon ? t('k_tt_team_won', { team: g.name_a }) : bWon ? t('k_tt_team_won', { team: g.name_b }) : tx(g.result === 'Tie' ? 'Tied' : 'No Result');
  const body = (
    <>
      <span className="tg-date"><CalendarDays size={12} aria-hidden="true" />{formatDate(g.date)}</span>
      <span className={`tg-side ${aWon ? 'won' : ''}`}>
        <strong dir="auto">{g.name_a}</strong>
        <span dir="ltr">{g.score_a || '-'}</span>
      </span>
      <span className={`tg-side ${bWon ? 'won' : ''}`}>
        <strong dir="auto">{g.name_b}</strong>
        <span dir="ltr">{g.score_b || '-'}</span>
      </span>
      <span className={`tg-out ${aWon || bWon ? '' : 'flat'}`}>{outcome}</span>
    </>
  );
  return g.match_id
    ? <Link to={`/matches/${g.match_id}`} className="tg-row link" style={{ '--i': index }} data-reveal>{body}<ArrowRight className="tg-go" size={15} aria-hidden="true" /></Link>
    : <div className="tg-row" style={{ '--i': index }} data-reveal>{body}</div>;
}

// "How net run rate works", with the club's own numbers as the worked example.
function HowNRR({ data }) {
  const club = (data.rows || []).find((r) => r.club);
  const example = club && (club.runs_for > 0 || club.runs_against > 0);
  return (
    <details className="tt-how" data-reveal>
      <summary><Info size={17} aria-hidden="true" /><span>{t('k_tt_how_title')}</span><ChevronDown className="tt-how-arrow" size={18} aria-hidden="true" /></summary>
      <div className="tt-how-body">
        <p>{t('k_tt_how_1')}</p>
        <ul>
          <li>{t('k_tt_how_2')}</li>
          <li>{t('k_tt_how_3')}</li>
          <li>{t('k_tt_how_4')}</li>
          <li>{t('k_tt_how_5')}</li>
        </ul>
        {example && (
          <p className="tt-how-ex">
            <span>{t('k_tt_how_example', { team: club.name, rf: club.runs_for, of: club.overs_for, ra: club.runs_against, oa: club.overs_against })}</span>
            <b dir="ltr" className={club.nrr > 0 ? 'pos' : club.nrr < 0 ? 'neg' : ''}>{club.nrr_text}</b>
          </p>
        )}
      </div>
    </details>
  );
}

// /tournaments and /tournaments/:id: the points table of one tournament, its results and its
// fixtures. Without an id the newest tournament that has a table is shown; tabs switch between them.
export default function Tournaments() {
  const params = useParams();
  const club = useClub();
  const [list, setList] = useState(() => cached('/api/tournament-tables'));
  const [listFailed, setListFailed] = useState(false);
  useEffect(() => { api.getTournamentTables().then(setList).catch(() => setListFailed(true)); }, []);

  const asked = digits(params.id);
  const id = asked || (Array.isArray(list) && list.length > 0 ? list[0].id : 0);
  const path = `/api/tournaments/${id}/table`;
  const [data, setData] = useState(() => (id ? cached(path) : null));
  const [error, setError] = useState('');
  const [allResults, setAllResults] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    setData(cached(path));
    setError('');
    setAllResults(false);
    api.getTournamentTable(id).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(e.message || 'failed'); });
    return () => { live = false; };
  }, [id, path]);

  const tabs = Array.isArray(list) ? list : [];
  const fresh = data && data.tournament?.id === id;
  const waitingForList = !id && list === null && !listFailed;
  const games = fresh ? data.games || [] : [];
  const fixtures = fresh ? data.fixtures || [] : [];
  const shownGames = allResults ? games : games.slice(0, RESULTS_SHOWN);
  const rules = fresh ? data.rules : null;
  const name = fresh ? data.tournament.name : '';

  return (
    <div className="container section">
      <div className="share-head">
        <h2 data-reveal>{t('k_tt_title')}</h2>
        {fresh && data.has_table && (
          <ShareButton fileName="points-table.png"
            card={() => ({ kind: 'table', table: data.rows, title: name, clubName: clubName(club) })}
            text={() => t('k_tt_share_text', { name })} />
        )}
      </div>

      {tabs.length > 1 && (
        <div className="stat-tabs tt-tabs" role="group" aria-label={t('k_tournaments')}>
          {tabs.map((tr) => (
            <Link key={tr.id} to={`/tournaments/${tr.id}`} className={`stat-tab ${tr.id === id ? 'active' : ''}`} aria-current={tr.id === id ? 'page' : undefined}>
              <Trophy size={15} aria-hidden="true" /><span dir="auto">{tr.name}</span>
            </Link>
          ))}
        </div>
      )}

      {waitingForList || (id && !fresh && !error) ? <SkeletonRows rows={6} /> : !id ? (
        <EmptyState icon={ListOrdered} title={t('k_tt_empty')}>{t('k_tt_empty_msg')}</EmptyState>
      ) : !fresh ? (
        <EmptyState icon={ListOrdered} title={t('k_tt_load_fail')}>{error === 'failed' ? '' : tx(error)}</EmptyState>
      ) : !data.has_table ? (
        <>
          <h3 className="tt-name-head" dir="auto">{name}</h3>
          <EmptyState icon={ListOrdered} title={t('k_tt_empty')}>{t('k_tt_empty_msg')}</EmptyState>
        </>
      ) : (
        <div key={id}>
          <div className="tt-head" data-reveal>
            <h3 className="tt-name-head" dir="auto">{name}</h3>
            <ul className="tt-chips">
              {data.tournament.year ? <li><CalendarDays size={13} aria-hidden="true" /><span dir="ltr">{data.tournament.year}</span></li> : null}
              <li><Users size={13} aria-hidden="true" />{t('k_tt_teams_n', { n: data.rows.length })}</li>
              {data.overs ? <li><Clock size={13} aria-hidden="true" />{t('k_tt_overs_each', { n: data.overs })}</li> : null}
              <li className="wide">{t('k_tt_rules', { win: rules.win, tie: rules.tie, nr: rules.no_result, loss: rules.loss })}</li>
            </ul>
          </div>

          <PointsTable data={data} />
          <HowNRR data={data} />

          {fixtures.length > 0 && (
            <>
              <h3 className="tt-sec" data-reveal>{t('k_fx_upcoming_matches')}</h3>
              <div className="tg-list">
                {fixtures.map((f, i) => (
                  <Link key={f.id} to="/matches" className="tg-row link fixture" style={{ '--i': i }} data-reveal>
                    <span className="tg-date">
                      <CalendarDays size={12} aria-hidden="true" />{formatDate(f.match_date)}
                      {f.match_time && <><Clock size={12} aria-hidden="true" /><span dir="ltr">{f.match_time}</span></>}
                    </span>
                    <span className="tg-side won"><strong dir="auto">{t('k_vs_name', { name: f.opponent })}</strong></span>
                    {f.venue && <span className="tg-venue"><MapPin size={12} aria-hidden="true" /><span dir="auto">{f.venue}</span></span>}
                    <ArrowRight className="tg-go" size={15} aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </>
          )}

          <h3 className="tt-sec" data-reveal>{t('k_fx_results')}</h3>
          {games.length === 0 ? <p className="tt-none" data-reveal>{t('k_tt_no_games')}</p> : (
            <div className="tg-list">
              {shownGames.map((g, i) => <GameRow key={`${g.kind}-${g.id}`} g={g} index={i} />)}
            </div>
          )}
          {games.length > shownGames.length && (
            <p className="tt-more-row"><button type="button" className="btn btn-ghost" onClick={() => setAllResults(true)}>{t('k_tt_show_all', { n: games.length })}</button></p>
          )}

          <p className="tt-links">
            <Link to="/matches" className="section-link"><CalendarDays size={15} aria-hidden="true" /> {t('k_all_matches')} <ArrowRight size={15} aria-hidden="true" /></Link>
            <Link to={`/leaderboard?tournament=${id}`} className="section-link"><Trophy size={15} aria-hidden="true" /> {t('k_leaderboard')} <ArrowRight size={15} aria-hidden="true" /></Link>
          </p>
        </div>
      )}
    </div>
  );
}
