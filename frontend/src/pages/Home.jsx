import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, CircleX, Users, ArrowRight, CalendarDays } from 'lucide-react';
import { api, cached } from '../api';
import PlayerCard from '../components/PlayerCard';
import NextMatch from '../components/NextMatch';
import MilestoneWatch from '../components/MilestoneWatch';
import LastMatchStar from '../components/MatchStar';
import { HomePointsTable } from '../components/PointsTable';
import { NoticeStrip, ClubContact, SponsorStrip } from '../components/ClubStrips';
import LiveStrip from '../components/LiveStrip';
import { SkeletonCards, EmptyState } from '../components/Feedback';
import { CountUp } from '../motion';
import { t, tx, formatDate } from '../i18n';
import './home.css';

const resultClass = (r) => (r === 'Won' ? 'won' : r === 'Lost' ? 'lost' : 'other');

export default function Home() {
  // Last visit's data first (instant), then the fresh copy from the server. null = still loading.
  const [team, setTeam] = useState(() => cached('/api/team'));
  const [players, setPlayers] = useState(() => cached('/api/players'));
  const [record, setRecord] = useState(() => cached('/api/stats/team-record') || []);
  const [matches, setMatches] = useState(() => cached('/api/matches'));

  useEffect(() => {
    api.getTeam().then(setTeam).catch(() => {});
    api.getPlayers().then(setPlayers).catch(() => setPlayers((p) => p || []));
    api.getTeamRecord().then(setRecord).catch(() => {});
    api.getMatches().then(setMatches).catch(() => setMatches((m) => m || []));
  }, []);

  const recordFor = (r) => record.find((x) => x.result === r)?.count || 0;
  const squad = players || [];
  const recent = (matches || []).filter((m) => m.result !== 'Upcoming').slice(0, 3);
  const stats = [
    ['won', Trophy, recordFor('Won'), t('k_matches_won')],
    ['lost', CircleX, recordFor('Lost'), t('k_matches_lost')],
    ['squad', Users, squad.length, t('k_squad_members')],
  ];

  return (
    <div className="home">
      <LiveStrip />
      <NoticeStrip />
      <div className="hero home-hero">
        {/* decoration only: two floodlight rigs with their beams, and the lit ground the tiles stand on */}
        <span className="hh-beams" aria-hidden="true" />
        <span className="hh-lamp l" aria-hidden="true" />
        <span className="hh-lamp r" aria-hidden="true" />
        <span className="hh-pitch" aria-hidden="true" />
        <div className="container">
          <div className="hero-crest">
            <span className="hh-ring" aria-hidden="true" />
            <span className="hero-halo" aria-hidden="true" />
            <img className="hero-logo" src="/crest.webp" width="148" height="148" alt="The Challengers crest" fetchpriority="high" />
            <span className="hero-shine" aria-hidden="true" />
          </div>
          <h1 className="hero-title">{team?.name || 'The Challengers'}</h1>
          <p className="hero-tagline">{tx(team?.tagline || 'Play Hard. Play Fair. Challenge Everything.')}</p>
          <div className="hero-actions">
            <Link to="/players" className="btn btn-primary">{t('k_meet_squad')} <ArrowRight size={17} aria-hidden="true" /></Link>
            <Link to="/matches" className="btn btn-ghost"><CalendarDays size={17} aria-hidden="true" /> {t('k_matches')}</Link>
            <Link to="/leaderboard" className="btn btn-ghost"><Trophy size={17} aria-hidden="true" /> {t('k_leaderboard')}</Link>
          </div>
        </div>
      </div>

      <div className="container section">
        <div className="stat-row">
          {stats.map(([key, Icon, value, label]) => (
            <div key={key} className={`card stat-tile ${key}`} data-reveal>
              <span className="stat-icon"><Icon size={20} aria-hidden="true" /></span>
              <h2><CountUp value={value} /></h2>
              <span>{label}</span>
            </div>
          ))}
        </div>

        <NextMatch matches={matches} team={team} />

        {recent.length > 0 && (
          <>
            <div className="section-head" data-reveal>
              <h2>{t('k_recent_results')}</h2>
              <Link to="/matches" className="section-link">{t('k_all_matches')} <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
            <div className="result-grid">
              {recent.map((m) => (
                <Link key={m.id} to={`/matches/${m.id}`} className={`card result-card sheen ${resultClass(m.result)}`} data-reveal>
                  <div className="result-top">
                    <span className={`badge ${m.result === 'Won' ? 'badge-won' : m.result === 'Lost' ? 'badge-lost' : 'badge-upcoming'}`}>{tx(m.result)}</span>
                    <span className="result-date"><CalendarDays size={13} aria-hidden="true" />{formatDate(m.match_date)}</span>
                  </div>
                  <strong className="result-opp">{t('k_vs_name', { name: m.opponent })}</strong>
                  <div className="result-score">
                    <span>{m.our_score || '—'}</span>
                    <em>{t('k_vs')}</em>
                    <span>{m.opponent_score || '—'}</span>
                  </div>
                  {m.tournament_name && <span className="result-tour">{m.tournament_name}</span>}
                </Link>
              ))}
            </div>
          </>
        )}

        <HomePointsTable />

        <LastMatchStar />

        <MilestoneWatch />

        {team?.about && (
          <div className="about-block">
            <h2 data-reveal>{t('k_about_club')}</h2>
            <p data-reveal>{team.about}</p>
          </div>
        )}

        <ClubContact />

        <div className="section-head" data-reveal>
          <h2>{t('k_squad_highlights')}</h2>
          <Link to="/players" className="section-link">{t('k_full_squad')} <ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
        {players === null ? <SkeletonCards /> : squad.length === 0 ? (
          <EmptyState icon={Users} title={t('k_no_players_yet')}>{t('k_no_players_yet_msg')}</EmptyState>
        ) : (
          <div className="grid grid-3">
            {squad.map((p) => <PlayerCard key={p.id} player={p} />)}
          </div>
        )}

        <SponsorStrip />

        {/* the closing panel: the club's line once more and the three ways on */}
        <section className="home-finale" data-reveal aria-label={team?.name || 'The Challengers'}>
          <span className="hf-sweep" aria-hidden="true" />
          <img className="hf-crest" src="/crest-sm.webp" alt="" width="76" height="76" loading="lazy" decoding="async" />
          <p className="hf-line">{tx(team?.tagline || 'Play Hard. Play Fair. Challenge Everything.')}</p>
          <div className="hf-actions">
            <Link to="/players" className="btn btn-primary">{t('k_full_squad')} <ArrowRight size={17} aria-hidden="true" /></Link>
            <Link to="/matches" className="btn btn-ghost"><CalendarDays size={17} aria-hidden="true" /> {t('k_all_matches')}</Link>
            <Link to="/leaderboard" className="btn btn-ghost"><Trophy size={17} aria-hidden="true" /> {t('k_leaderboard')}</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
