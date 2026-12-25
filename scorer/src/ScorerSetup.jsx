import { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useQuery } from './useQuery';
import { defaultConfig, createMatch, newPid } from './engine';
import { knownPlayers, knownTeams } from './store';
import { t, formatName } from './i18n';
import { useSquad, SquadCard, SquadTicks, ScriptHint } from './SquadTools';
import { otherScript } from './squad';
import { LocalRulesCard, PresetButton, usePreset } from './RulesBits';
import { activeRules, anyRule, cleanRules, rulesError } from './localrules';
import './home.css';

// today on this phone's calendar (toISOString would give the UTC date: yesterday before 5:30 am in India)
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const blankTeam = () => ({ name: '', players: [] });

// The match types on the first screen. Overs typed by hand pick the type that fits them.
const TYPES = [
  ['T20', 'k_sc_type_t20'],
  ['ODI', 'k_sc_type_odi'],
  ['Test', 'k_sc_type_test'],
  ['Custom', 'k_sc_type_custom'],
];
const typeForOvers = (o) => ({ 20: 'T20', 50: 'ODI' }[o] || 'Custom');

// Optional: players in batting order before the match. Names from this team's earlier
// matches on this phone are offered first.
function TeamPicker({ label, team, setTeam, squad, otherTeam }) {
  const [name, setName] = useState('');
  const earlier = useMemo(() => knownPlayers(team.name), [team.name]);
  const taken = new Set(team.players.map((p) => p.name.toLowerCase()));
  const free = earlier.filter((n) => !taken.has(n.toLowerCase()));
  const other = new Set(otherTeam.players.map((p) => p.name.toLowerCase()));
  const drop = (n) => setTeam({ ...team, players: team.players.filter((p) => p.name.toLowerCase() !== n.toLowerCase()) });
  const oddNames = team.players.some((p) => otherScript(p.name));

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
        <label>{t('k_sc_batting_order', { n: team.players.length })}</label>
        {team.players.length === 0 && <div className="sc-small">{t('k_sc_no_players_yet')}</div>}
        <ol className="sc-order">
          {team.players.map((p, i) => (
            <li key={p.pid}>
              <span>{p.name}</span>
              <span className="sc-order-btns">
                <button type="button" className="btn btn-secondary btn-sm" aria-label={t('k_sc_move_up', { name: p.name })} onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                <button type="button" className="btn btn-secondary btn-sm" aria-label={t('k_sc_move_down', { name: p.name })} onClick={() => move(i, 1)} disabled={i === team.players.length - 1}>↓</button>
                <button type="button" className="btn btn-danger btn-sm" aria-label={t('k_sc_remove_name', { name: p.name })} onClick={() => remove(i)}>✕</button>
              </span>
            </li>
          ))}
        </ol>
        {oddNames && !otherScript(name) && <ScriptHint name={team.players.find((p) => otherScript(p.name)).name} />}
      </div>
      <SquadTicks squad={squad} taken={taken} other={other} onAdd={add} onRemove={drop} open={/challenger/i.test(team.name)} />
      {free.length > 0 && (
        <div className="form-group">
          <select value="" onChange={(e) => add(e.target.value)}>
            <option value="">{t('k_sc_add_earlier')}</option>
            {free.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      )}
      <div className="form-group sc-inline">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('k_sc_player_name')} aria-label={t('k_sc_player_name')}
          list={squad ? 'sc-squad-names' : undefined} autoComplete="off"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(name); } }} />
        <button type="button" className="btn btn-secondary" onClick={() => add(name)}>{t('k_sc_add')}</button>
      </div>
      <ScriptHint name={name} />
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

// seed: "Same teams again" (rematchSeed of a finished match): the same sides, players, rules and ground.
export default function ScorerSetup({ onStart, onCancel, seed = null }) {
  const [format, setFormat] = useState(seed?.format || 'T20');
  const [cfg, setCfg] = useState(() => (seed ? { ...defaultConfig(seed.format), ...seed.config } : defaultConfig('T20')));
  const [teams, setTeams] = useState(() => (seed
    ? seed.teams.map((x) => ({ name: x.name, players: x.players.map((p) => ({ pid: newPid(p.playerId ? 'p' : 'g'), playerId: p.playerId, name: p.name })) }))
    : [blankTeam(), blankTeam()]));
  const [tossWinner, setTossWinner] = useState(0);
  const [elected, setElected] = useState('bat');
  const [date, setDate] = useState(today());
  const [venue, setVenue] = useState(seed?.venue || '');
  const club = useSquad();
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
  const preset = usePreset(cfg, setCfg); // "my club's rules", saved on this phone
  const localCount = activeRules(cfg).length;

  function pickType(f) {
    setFormat(f);
    const base = defaultConfig(f);
    // Custom keeps the overs already typed; every type keeps the side size and extras rules.
    const keep = { playersPerSide: cfg.playersPerSide, wideRuns: cfg.wideRuns, noBallRuns: cfg.noBallRuns, freeHit: cfg.freeHit, rules: cfg.rules };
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
  const label = (i) => teams[i].name.trim() || t(i === 0 ? 'k_sc_host_team' : 'k_sc_visitor_team');

  function start(e) {
    e.preventDefault();
    const names = teams.map((t) => t.name.trim());
    if (!names[0] || !names[1]) return setError(t('k_sc_err_names'));
    if (names[0].toLowerCase() === names[1].toLowerCase()) return setError(t('k_sc_err_same'));
    if (!test && !(cfg.overs > 0)) return setError(t('k_sc_err_overs'));
    if (!(cfg.playersPerSide >= 2)) return setError(t('k_sc_err_pps'));
    const badRule = rulesError(cfg.rules);
    if (badRule) return setError(t(badRule === 'retire' ? 'k_sc_lr_err_retire' : 'k_sc_lr_err_over'));
    // local rules: kept in the match only when one is on, so a normal match is saved as it always was
    const { rules: typedRules, ...plain } = cfg;
    const rules = cleanRules(typedRules, cfg.ballsPerOver || 6);
    const match = createMatch({
      config: { ...plain, format, ...(anyRule(rules) ? { rules: { ...rules } } : {}) },
      teams: teams.map((t, i) => ({ name: names[i], players: t.players })),
      toss: { winner: Number(tossWinner), elected },
      meta: { date, venue: venue.trim() },
    });
    setError('');
    try {
      onStart(match);
    } catch (err) {
      setError(t('k_sc_err_start', { error: err.message }));
    }
  }

  return (
    <form onSubmit={start} className={`sc-quick ${advanced ? 'sc-quick-wide' : ''}`}>
      <datalist id="sc-team-names">{teamNames.map((n) => <option key={n} value={n} />)}</datalist>
      {club.squad && <datalist id="sc-squad-names">{club.squad.names.map((n) => <option key={n} value={n} />)}</datalist>}
      {!advanced && (
      <>
      <h3 className="sc-title">{t('k_sc_new_match')}</h3>
      <div className="sc-qlabel">{t('k_sc_teams')}</div>
      <div className="card sc-panel">
        <div className="form-group"><input list="sc-team-names" value={teams[0].name} onChange={(e) => setName(0, e.target.value)} placeholder={t('k_sc_host_team')} aria-label={t('k_sc_host_team_name')} /></div>
        <div className="form-group" style={{ marginBottom: 0 }}><input list="sc-team-names" value={teams[1].name} onChange={(e) => setName(1, e.target.value)} placeholder={t('k_sc_visitor_team')} aria-label={t('k_sc_visitor_team_name')} /></div>
        <ScriptHint name={otherScript(teams[0].name) ? teams[0].name : teams[1].name} />
      </div>

      <div className="sc-qlabel">{t('k_sc_toss_won_by')}</div>
      <div className="card sc-panel"><Radio name="toss" value={tossWinner} onChange={setTossWinner} options={[[0, label(0)], [1, label(1)]]} /></div>

      <div className="sc-qlabel">{t('k_sc_opted_to')}</div>
      <div className="card sc-panel"><Radio name="elected" value={elected} onChange={setElected} options={[['bat', t('k_sc_bat')], ['bowl', t('k_sc_bowl')]]} /></div>

      <div className="sc-qlabel">{t('k_sc_match_type')}</div>
      <div className="sc-types4" role="radiogroup" aria-label={t('k_sc_match_type')}>
        {TYPES.map(([f, sub]) => (
          <button key={f} type="button" role="radio" aria-checked={format === f} className={`sc-type ${format === f ? 'on' : ''}`} onClick={() => pickType(f)}>
            <strong>{formatName(f)}</strong><span>{t(sub)}</span>
          </button>
        ))}
      </div>

      {test ? (
        <div className="card sc-panel sc-testnote">
          {cfg.followOnLead ? t('k_sc_test_note', { n: cfg.followOnLead }) : t('k_sc_test_note_nofo')}
        </div>
      ) : (
        <>
          <div className="sc-qlabel">{t('k_sc_overs_q')}</div>
          <div className="card sc-panel"><input className="su-overs" type="number" inputMode="numeric" min="1" value={cfg.overs ?? ''} onChange={(e) => setOvers(e.target.value)} placeholder="20" aria-label={t('k_sc_overs')} /></div>
        </>
      )}

      <button type="button" className="card sc-advrow" onClick={() => setAdvanced(true)}>
        <span className="sc-advicon" aria-hidden="true">⚙</span>
        <span className="sc-advtext">
          <strong>{t('k_sc_advanced')}</strong>
          <span>{[t('k_sc_players_a_side', { n: cfg.playersPerSide }), t('k_sc_wide_n', { n: cfg.wideRuns }), t('k_sc_noball_n', { n: cfg.noBallRuns }), cfg.maxBowlerOvers && t('k_sc_ov_a_bowler', { n: cfg.maxBowlerOvers }), localCount > 0 && t('k_sc_lr_count', { n: localCount }), venue.trim()].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="sc-advchev" aria-hidden="true">›</span>
      </button>
      <PresetButton preset={preset} className="lr-use-quick" />

      {error && <div className="error-text" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="sc-qactions">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>{t('k_sc_cancel')}</button>
        <button className="btn btn-primary" type="submit">{t('k_sc_start_match')}</button>
      </div>
      <div className="sc-small sc-qhint">{t('k_sc_add_while_scoring')}</div>
      </>
      )}

      {advanced && (
      <>
      <div className="sc-advhead">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdvanced(false)}><ArrowLeft size={15} aria-hidden="true" /> {t('k_sc_back')}</button>
        <h3>{t('k_sc_advanced')}</h3>
      </div>
      <div className="card sc-panel">
        <h3>{t('k_sc_rules')}</h3>
        <div className="form-row">
          <div className="form-group">
            <label>{t('k_sc_pps')}</label>
            <input type="number" inputMode="numeric" min="2" value={cfg.playersPerSide ?? ''} onChange={(e) => setNum('playersPerSide', e.target.value, true)} />
          </div>
          {!test && (
            <div className="form-group">
              <label>{t('k_sc_max_overs')}</label>
              <input type="number" inputMode="numeric" min="1" value={cfg.maxBowlerOvers ?? ''} onChange={(e) => setNum('maxBowlerOvers', e.target.value, true)} />
            </div>
          )}
          {two && (
            <div className="form-group">
              <label>{t('k_sc_fo_lead')}</label>
              <select value={cfg.followOnLead} onChange={(e) => setNum('followOnLead', e.target.value)}>
                <option value={200}>{t('k_sc_fo_200')}</option>
                <option value={150}>{t('k_sc_fo_150')}</option>
                <option value={100}>{t('k_sc_fo_100')}</option>
                <option value={0}>{t('k_sc_no_fo')}</option>
              </select>
            </div>
          )}
        </div>
        <div className="form-row">
          <div className="form-group">
            <label>{t('k_sc_runs_wide')}</label>
            <input type="number" inputMode="numeric" min="0" value={cfg.wideRuns} onChange={(e) => setNum('wideRuns', e.target.value)} />
          </div>
          <div className="form-group">
            <label>{t('k_sc_runs_noball')}</label>
            <input type="number" inputMode="numeric" min="0" value={cfg.noBallRuns} onChange={(e) => setNum('noBallRuns', e.target.value)} />
          </div>
          <div className="form-group">
            <label>{t('k_sc_free_hit')}</label>
            <select value={cfg.freeHit ? 'yes' : 'no'} onChange={(e) => setCfg({ ...cfg, freeHit: e.target.value === 'yes' })}>
              <option value="yes">{t('k_sc_yes')}</option>
              <option value="no">{t('k_sc_no')}</option>
            </select>
          </div>
        </div>
      </div>

      <LocalRulesCard cfg={cfg} setCfg={setCfg} preset={preset} />

      <div className="card sc-panel">
        <h3>{t('k_sc_match_details')}</h3>
        <div className="form-row">
          <div className="form-group"><label>{t('k_sc_date')}</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="form-group"><label>{t('k_sc_venue')}</label><input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder={t('k_sc_optional')} /></div>
        </div>
      </div>

      <div className="review-note">{t('k_sc_optional_players')}</div>
      <SquadCard {...club} />
      <div className="sc-two">
        <TeamPicker label={label(0)} team={teams[0]} setTeam={setTeam(0)} squad={club.squad} otherTeam={teams[1]} />
        <TeamPicker label={label(1)} team={teams[1]} setTeam={setTeam(1)} squad={club.squad} otherTeam={teams[0]} />
      </div>
      {error && <div className="error-text" style={{ margin: '12px 0' }}>{error}</div>}
      <div className="sc-qactions sc-advdone">
        <button type="button" className="btn btn-primary" onClick={() => setAdvanced(false)}>{t('k_sc_done')}</button>
      </div>
      </>
      )}
    </form>
  );
}
