import { useMemo, useState } from 'react';
import { useQuery } from './useQuery';
import { defaultConfig, createMatch, newPid } from './engine';
import { knownPlayers, knownTeams } from './store';

// today on this phone's calendar (toISOString would give the UTC date: yesterday before 5:30 am in India)
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const blankTeam = () => ({ name: '', players: [] });

// The match types on the first screen. Overs typed by hand pick the type that fits them.
const TYPES = [
  ['T20', '20 overs'],
  ['ODI', '50 overs'],
  ['Test', '2 innings each'],
  ['Custom', 'Your overs'],
];
const typeForOvers = (o) => ({ 20: 'T20', 50: 'ODI' }[o] || 'Custom');

// Optional: players in batting order before the match. Names from this team's earlier
// matches on this phone are offered first.
function TeamPicker({ label, team, setTeam }) {
  const [name, setName] = useState('');
  const earlier = useMemo(() => knownPlayers(team.name), [team.name]);
  const taken = new Set(team.players.map((p) => p.name.toLowerCase()));
  const free = earlier.filter((n) => !taken.has(n.toLowerCase()));

  function add(raw) {
    const n = String(raw || '').trim();
    if (!n || taken.has(n.toLowerCase())) return;
    setTeam({ ...team, players: [...team.players, { pid: newPid('g'), playerId: null, name: n }] });
    setName('');
  }
  function move(i, d) {
    const arr = [...team.players];
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setTeam({ ...team, players: arr });
  }
  const remove = (i) => setTeam({ ...team, players: team.players.filter((_, k) => k !== i) });

  return (
    <div className="card sc-panel">
      <h3>{label}</h3>
      <div className="form-group">
        <label>Players in batting order ({team.players.length})</label>
        {team.players.length === 0 && <div className="sc-small">No players yet.</div>}
        <ol className="sc-order">
          {team.players.map((p, i) => (
            <li key={p.pid}>
              <span>{p.name}</span>
              <span className="sc-order-btns">
                <button type="button" className="btn btn-secondary btn-sm" aria-label={`Move ${p.name} up`} onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                <button type="button" className="btn btn-secondary btn-sm" aria-label={`Move ${p.name} down`} onClick={() => move(i, 1)} disabled={i === team.players.length - 1}>↓</button>
                <button type="button" className="btn btn-danger btn-sm" aria-label={`Remove ${p.name}`} onClick={() => remove(i)}>✕</button>
              </span>
            </li>
          ))}
        </ol>
      </div>
      {free.length > 0 && (
        <div className="form-group">
          <select value="" onChange={(e) => add(e.target.value)}>
            <option value="">+ Add a player from earlier matches...</option>
            {free.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      )}
      <div className="form-group sc-inline">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Player name"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(name); } }} />
        <button type="button" className="btn btn-secondary" onClick={() => add(name)}>Add</button>
      </div>
    </div>
  );
}

function Radio({ name, value, options, onChange }) {
  return (
    <div className="sc-radios">
      {options.map(([v, label]) => (
        <label key={v} className="sc-radio">
          <input type="radio" name={name} checked={String(value) === String(v)} onChange={() => onChange(v)} /> {label}
        </label>
      ))}
    </div>
  );
}

export default function ScorerSetup({ onStart, onCancel }) {
  const [format, setFormat] = useState('T20');
  const [cfg, setCfg] = useState(defaultConfig('T20'));
  const [teams, setTeams] = useState([blankTeam(), blankTeam()]);
  const [tossWinner, setTossWinner] = useState(0);
  const [elected, setElected] = useState('bat');
  const [date, setDate] = useState(today());
  const [venue, setVenue] = useState('');
  const teamNames = useMemo(() => knownTeams(), []);
  // Advanced settings is its own screen (?adv=1), so the phone's back button closes it.
  // Both screens live in this one form, so nothing typed is lost when switching.
  const [params, setParams] = useQuery();
  const advanced = params.get('adv') === '1';
  const setAdvanced = (on) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (on) next.set('adv', '1'); else next.delete('adv');
    return next;
  }, { replace: !on });
  const [error, setError] = useState('');

  function pickType(f) {
    setFormat(f);
    const base = defaultConfig(f);
    // Custom keeps the overs already typed; every type keeps the side size and extras rules.
    const keep = { playersPerSide: cfg.playersPerSide, wideRuns: cfg.wideRuns, noBallRuns: cfg.noBallRuns, freeHit: cfg.freeHit };
    if (f === 'Custom') setCfg({ ...base, ...keep, overs: cfg.overs || base.overs, maxBowlerOvers: cfg.overs ? Math.ceil(cfg.overs / 5) : base.maxBowlerOvers });
    else setCfg({ ...base, ...keep });
  }
  function setOvers(v) {
    const o = v === '' ? null : Number(v);
    if (o) setFormat(typeForOvers(o));
    setCfg({ ...cfg, overs: o, inningsPerSide: 1, followOnLead: 0, maxBowlerOvers: o ? Math.ceil(o / 5) : cfg.maxBowlerOvers });
  }
  const setNum = (key, v, allowEmpty) => setCfg({ ...cfg, [key]: v === '' ? (allowEmpty ? null : 0) : Number(v) });
  const setTeam = (i) => (t) => setTeams(teams.map((x, k) => (k === i ? t : x)));
  const setName = (i, name) => setTeams(teams.map((x, k) => (k === i ? { ...x, name } : x)));
  const test = format === 'Test';
  const two = cfg.inningsPerSide === 2;
  const label = (i) => teams[i].name.trim() || (i === 0 ? 'Host Team' : 'Visitor Team');

  function start(e) {
    e.preventDefault();
    const names = teams.map((t) => t.name.trim());
    if (!names[0] || !names[1]) return setError('Give both teams a name.');
    if (names[0].toLowerCase() === names[1].toLowerCase()) return setError('The two teams need different names.');
    if (!test && !(cfg.overs > 0)) return setError('Enter the number of overs.');
    if (!(cfg.playersPerSide >= 2)) return setError('Players per team must be at least 2.');
    const match = createMatch({
      config: { ...cfg, format },
      teams: teams.map((t, i) => ({ name: names[i], players: t.players })),
      toss: { winner: Number(tossWinner), elected },
      meta: { date, venue: venue.trim() },
    });
    setError('');
    try {
      onStart(match);
    } catch (err) {
      setError(`Could not start the match: ${err.message}`);
    }
  }

  return (
    <form onSubmit={start} className={`sc-quick ${advanced ? 'sc-quick-wide' : ''}`}>
      <datalist id="sc-team-names">{teamNames.map((n) => <option key={n} value={n} />)}</datalist>
      {!advanced && (
      <>
      <h3 className="sc-title">New match</h3>
      <div className="sc-qlabel">Teams</div>
      <div className="card sc-panel">
        <div className="form-group"><input list="sc-team-names" value={teams[0].name} onChange={(e) => setName(0, e.target.value)} placeholder="Host Team" aria-label="Host team name" /></div>
        <div className="form-group" style={{ marginBottom: 0 }}><input list="sc-team-names" value={teams[1].name} onChange={(e) => setName(1, e.target.value)} placeholder="Visitor Team" aria-label="Visitor team name" /></div>
      </div>

      <div className="sc-qlabel">Toss won by?</div>
      <div className="card sc-panel"><Radio name="toss" value={tossWinner} onChange={setTossWinner} options={[[0, label(0)], [1, label(1)]]} /></div>

      <div className="sc-qlabel">Opted to?</div>
      <div className="card sc-panel"><Radio name="elected" value={elected} onChange={setElected} options={[['bat', 'Bat'], ['bowl', 'Bowl']]} /></div>

      <div className="sc-qlabel">Match type?</div>
      <div className="sc-types4" role="radiogroup" aria-label="Match type">
        {TYPES.map(([f, sub]) => (
          <button key={f} type="button" role="radio" aria-checked={format === f} className={`sc-type ${format === f ? 'on' : ''}`} onClick={() => pickType(f)}>
            <strong>{f}</strong><span>{sub}</span>
          </button>
        ))}
      </div>

      {test ? (
        <div className="card sc-panel sc-testnote">
          2 innings per side, no over limit. Declare, follow-on (lead of {cfg.followOnLead || 'no'} runs), innings wins and draws are all handled.
        </div>
      ) : (
        <>
          <div className="sc-qlabel">Overs?</div>
          <div className="card sc-panel"><input type="number" inputMode="numeric" min="1" value={cfg.overs ?? ''} onChange={(e) => setOvers(e.target.value)} placeholder="20" aria-label="Overs" /></div>
        </>
      )}

      <button type="button" className="card sc-advrow" onClick={() => setAdvanced(true)}>
        <span className="sc-advicon" aria-hidden="true">⚙</span>
        <span className="sc-advtext">
          <strong>Advanced settings</strong>
          <span>{cfg.playersPerSide} players a side · wide {cfg.wideRuns}, no-ball {cfg.noBallRuns}{cfg.maxBowlerOvers ? ` · ${cfg.maxBowlerOvers} ov a bowler` : ''}{venue.trim() ? ` · ${venue.trim()}` : ''}</span>
        </span>
        <span className="sc-advchev" aria-hidden="true">›</span>
      </button>

      {error && <div className="error-text" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="sc-qactions">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" type="submit">Start match</button>
      </div>
      <div className="sc-small sc-qhint">Players are added while scoring: just type their names when asked.</div>
      </>
      )}

      {advanced && (
      <>
      <div className="sc-advhead">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdvanced(false)}>← Back</button>
        <h3>Advanced settings</h3>
      </div>
      <div className="card sc-panel">
        <h3>Rules</h3>
        <div className="form-row">
          <div className="form-group">
            <label>Players per team</label>
            <input type="number" inputMode="numeric" min="2" value={cfg.playersPerSide ?? ''} onChange={(e) => setNum('playersPerSide', e.target.value, true)} />
          </div>
          {!test && (
            <div className="form-group">
              <label>Max overs per bowler (blank = no limit)</label>
              <input type="number" inputMode="numeric" min="1" value={cfg.maxBowlerOvers ?? ''} onChange={(e) => setNum('maxBowlerOvers', e.target.value, true)} />
            </div>
          )}
          {two && (
            <div className="form-group">
              <label>Follow-on lead</label>
              <select value={cfg.followOnLead} onChange={(e) => setNum('followOnLead', e.target.value)}>
                <option value={200}>200 runs (5-day Test)</option>
                <option value={150}>150 runs (3 / 4-day)</option>
                <option value={100}>100 runs (2-day)</option>
                <option value={0}>No follow-on</option>
              </select>
            </div>
          )}
        </div>
        <div className="form-row">
          <div className="form-group">
            <label>Runs for a wide</label>
            <input type="number" inputMode="numeric" min="0" value={cfg.wideRuns} onChange={(e) => setNum('wideRuns', e.target.value)} />
          </div>
          <div className="form-group">
            <label>Runs for a no-ball</label>
            <input type="number" inputMode="numeric" min="0" value={cfg.noBallRuns} onChange={(e) => setNum('noBallRuns', e.target.value)} />
          </div>
          <div className="form-group">
            <label>Free hit after no-ball</label>
            <select value={cfg.freeHit ? 'yes' : 'no'} onChange={(e) => setCfg({ ...cfg, freeHit: e.target.value === 'yes' })}>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
        </div>
      </div>

      <div className="card sc-panel">
        <h3>Match details</h3>
        <div className="form-row">
          <div className="form-group"><label>Date</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="form-group"><label>Venue</label><input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Optional" /></div>
        </div>
      </div>

      <div className="review-note">Optional: add players before the match (batting order). You can skip this and add players while scoring.</div>
      <div className="sc-two">
        <TeamPicker label={label(0)} team={teams[0]} setTeam={setTeam(0)} />
        <TeamPicker label={label(1)} team={teams[1]} setTeam={setTeam(1)} />
      </div>
      {error && <div className="error-text" style={{ margin: '12px 0' }}>{error}</div>}
      <div className="sc-qactions sc-advdone">
        <button type="button" className="btn btn-primary" onClick={() => setAdvanced(false)}>Done</button>
      </div>
      </>
      )}
    </form>
  );
}
