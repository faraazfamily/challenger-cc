import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api, cached } from '../api';

const resultClass = (r) => (r === 'Won' ? 'won' : r === 'Lost' ? 'lost' : 'other');

export default function Home() {
  // Last visit's data first (instant), then the fresh copy from the server.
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
  const won = recordFor('Won');
  const lost = recordFor('Lost');
  const recent = (matches || []).filter((m) => m.result !== 'Upcoming').slice(0, 5);

  return (
    <div>
      <header className="hero">
        <div className="container">
          <img className="hero-logo" src="/crest.webp" width="132" height="132" alt="The Challengers crest" fetchpriority="high" />
          <h1 className="hero-title">{team?.name || 'The Challengers'}</h1>
          <p className="hero-tagline">{team?.tagline || 'Play Hard. Play Fair. Challenge Everything.'}</p>
          <p className="hero-record">
            <strong>{won}</strong> won · <strong>{lost}</strong> lost
            {players && <> · <Link to="/players"><strong>{players.length}</strong> players</Link></>}
          </p>
        </div>
      </header>

      <div className="container section">
        {recent.length > 0 && (
          <section className="home-block">
            <div className="section-head">
              <h2>Recent results</h2>
              <Link to="/matches" className="section-link">All matches <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
            <ul className="result-list">
              {recent.map((m) => (
                <li key={m.id}>
                  <Link to={`/matches/${m.id}`} className="result-row">
                    <span className={`result-word ${resultClass(m.result)}`}>{m.result}</span>
                    <span className="result-opp">vs {m.opponent}</span>
                    <span className="result-score">{m.our_score || '—'} <em>v</em> {m.opponent_score || '—'}</span>
                    <span className="result-date">{new Date(m.match_date).toLocaleDateString()}{m.tournament_name ? ` · ${m.tournament_name}` : ''}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {team?.about && (
          <section className="home-block about-block">
            <h2>About the club</h2>
            <p>{team.about}</p>
          </section>
        )}
      </div>
    </div>
  );
}
