import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Download, Upload } from 'lucide-react';
import { useQuery } from './useQuery';
import { useDialog } from './Dialog';
import { historyItem, teamRecords, playerStats } from './stats';
import * as store from './store';
import ScorerSetup from './ScorerSetup';
import ScorerLive from './ScorerLive';

const num = (v, d = 2) => (v === null || v === undefined ? '-' : v.toFixed(d));

function History({ items, archived, setArchived, onOpen, onArchive, onDelete }) {
  return (
    <>
      <div className="sc-hist-bar">
        <label className="sc-check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived</label>
      </div>
      {items.length === 0 ? (
        <div className="empty-state">{archived ? 'No archived matches.' : 'No matches yet. Tap "New match" to start scoring.'}</div>
      ) : items.map((h) => (
        <div className="card sc-hist" key={h.id}>
          <button type="button" className="sc-hist-main" onClick={() => onOpen(h)}>
            <div className="sc-hist-top">
              <span className="sc-small">{h.date}{h.venue ? ` · ${h.venue}` : ''}</span>
              <span className={`sc-badge ${h.done ? 'saved' : 'live'}`}>{h.done ? 'Completed' : 'Live'}</span>
              <span className="role-tag">{h.format}</span>
            </div>
            {h.scores.map((t) => (
              <div className="sc-hist-team" key={t.name}><span>{t.name}</span><strong>{t.score}</strong></div>
            ))}
            <div className="sc-hist-result">{h.result}</div>
          </button>
          <div className="sc-hist-actions">
            <button className="btn btn-primary btn-sm" onClick={() => onOpen(h)}>{h.done ? 'View' : 'Resume'}</button>
            <button className="btn btn-secondary btn-sm" onClick={() => onArchive(h, !archived)}>{archived ? 'Unarchive' : 'Archive'}</button>
            <button className="btn btn-danger btn-sm" onClick={() => onDelete(h)}>Delete</button>
          </div>
        </div>
      ))}
    </>
  );
}

function Teams({ teams, onPick }) {
  if (!teams.length) return <div className="empty-state">Teams appear here once a match is over.</div>;
  return (
    <div className="card sc-scroll">
      <table className="sc-sb sc-stats">
        <thead><tr><th>Team</th><th>M</th><th>W</th><th>L</th><th>T</th><th>D</th><th>NR</th><th>Win %</th></tr></thead>
        <tbody>
          {teams.map((t) => (
            <tr key={t.key} className="sc-clickrow" onClick={() => onPick(t)} title="See this team's players">
              <td><strong>{t.name}</strong></td><td>{t.m}</td><td>{t.w}</td><td>{t.l}</td><td>{t.t}</td><td>{t.d}</td><td>{t.nr}</td><td>{t.pct.toFixed(0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STAT_TABS = [['bat', 'Batting'], ['bowl', 'Bowling'], ['field', 'Fielding']];

function Players({ players, team, setTeam }) {
  const [tab, setTab] = useState('bat');
  const [q, setQ] = useState('');
  const teams = [...new Map(players.map((p) => [p.teamKey, { key: p.teamKey, name: p.team }])).values()]
    .sort((a, b) => a.name.localeCompare(b.name));
  const list = players
    .filter((p) => !team || p.teamKey === team)
    .filter((p) => !q || p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .filter((p) => (tab === 'bat' ? p.bat.inns : tab === 'bowl' ? p.bowl.inns : p.field.total))
    .sort((a, b) => (tab === 'bat' ? b.bat.runs - a.bat.runs || a.bat.balls - b.bat.balls
      : tab === 'bowl' ? b.bowl.wk - a.bowl.wk || a.bowl.runs - b.bowl.runs
        : b.field.total - a.field.total));
  const who = (p) => <td><strong>{p.name}</strong><div className="sc-how">{p.team}</div></td>;

  return (
    <>
      <div className="sc-atabs sc-stattabs">
        {STAT_TABS.map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div className="sc-filters">
        <input placeholder="Search player" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">All teams</option>
          {teams.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
        </select>
      </div>
      {list.length === 0 ? <div className="empty-state">No {tab === 'bat' ? 'batting' : tab === 'bowl' ? 'bowling' : 'fielding'} records yet.</div> : (
        <div className="card sc-scroll">
          {tab === 'bat' && (
            <table className="sc-sb sc-stats">
              <thead><tr><th>Player</th><th>M</th><th>Inn</th><th>NO</th><th>Runs</th><th>HS</th><th>Avg</th><th>SR</th><th>30s</th><th>50s</th><th>100s</th><th>4s</th><th>6s</th><th>Ducks</th></tr></thead>
              <tbody>
                {list.map((p) => { const b = p.bat; return (
                  <tr key={p.key}>{who(p)}<td>{p.matches}</td><td>{b.inns}</td><td>{b.no}</td><td><strong>{b.runs}</strong></td><td>{b.hsText}</td><td>{num(b.avg)}</td><td>{b.sr.toFixed(2)}</td><td>{b.thirties}</td><td>{b.fifties}</td><td>{b.hundreds}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.ducks}</td></tr>
                ); })}
              </tbody>
            </table>
          )}
          {tab === 'bowl' && (
            <table className="sc-sb sc-stats">
              <thead><tr><th>Player</th><th>M</th><th>Inn</th><th>Overs</th><th>Mdns</th><th>Runs</th><th>Wkts</th><th>Best</th><th>Avg</th><th>Econ</th><th>SR</th><th>3W</th><th>5W</th><th>Dots</th><th>Wd</th><th>Nb</th></tr></thead>
              <tbody>
                {list.map((p) => { const b = p.bowl; return (
                  <tr key={p.key}>{who(p)}<td>{p.matches}</td><td>{b.inns}</td><td>{b.overs}</td><td>{b.maidens}</td><td>{b.runs}</td><td><strong>{b.wk}</strong></td><td>{b.bestText}</td><td>{num(b.avg)}</td><td>{b.econ.toFixed(2)}</td><td>{num(b.sr, 1)}</td><td>{b.three}</td><td>{b.five}</td><td>{b.dots}</td><td>{b.wd}</td><td>{b.nb}</td></tr>
                ); })}
              </tbody>
            </table>
          )}
          {tab === 'field' && (
            <table className="sc-sb sc-stats">
              <thead><tr><th>Player</th><th>M</th><th>Catches</th><th>Stumpings</th><th>Run outs</th><th>Total</th></tr></thead>
              <tbody>
                {list.map((p) => { const f = p.field; return (
                  <tr key={p.key}>{who(p)}<td>{p.matches}</td><td>{f.catches}</td><td>{f.stumpings}</td><td>{f.runOuts}</td><td><strong>{f.total}</strong></td></tr>
                ); })}
              </tbody>
            </table>
          )}
        </div>
      )}
      <p className="sc-small">Worked out from the matches on this phone (archived matches left out).</p>
    </>
  );
}

const HOME_TABS = [['history', 'History'], ['teams', 'Teams'], ['players', 'Players']];

export default function Home() {
  const { confirm, toast } = useDialog();
  // The open screen lives in the URL, so a refresh (or the phone's back button) lands on the
  // same place: sc = home tab, new = setup, match = the match being scored or viewed.
  const [params, setParams] = useQuery();
  const go = (patch, replace = false) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    Object.entries(patch).forEach(([k, v]) => (v === null || v === undefined ? next.delete(k) : next.set(k, String(v))));
    return next;
  }, { replace });
  const tab = HOME_TABS.some(([k]) => k === params.get('sc')) ? params.get('sc') : 'history';
  const setTab = (k) => go({ sc: k }, true);
  const isNew = params.get('new') === '1';
  const matchId = params.get('match');
  const home = !isNew && !matchId;
  const [version, setVersion] = useState(0); // bump to re-read storage
  const [showArchived, setShowArchived] = useState(false);
  const [teamFilter, setTeamFilter] = useState('');

  useEffect(() => { if (home) setVersion((v) => v + 1); }, [home]);

  // A match whose saved state is broken should not take the whole screen down.
  const safe = (fn, list) => list.flatMap((r) => { try { return [fn(r)]; } catch { return []; } });
  const rows = useMemo(() => store.listMatches(false), [version]);
  const archivedRows = useMemo(() => (showArchived ? store.listMatches(true) : []), [version, showArchived]);
  const items = useMemo(() => safe(historyItem, showArchived ? archivedRows : rows), [rows, archivedRows, showArchived]);
  const good = useMemo(() => safe((r) => (historyItem(r), r), rows), [rows]);
  const teams = useMemo(() => teamRecords(good), [good]);
  const players = useMemo(() => playerStats(good), [good]);
  const current = useMemo(() => (matchId ? store.getMatch(matchId) : null), [matchId]);

  // Throws so the setup screen can show the problem (and stay filled in).
  function start(match) {
    const id = store.createMatch(match);
    go({ new: null, adv: null, match: id }, true);
  }

  function archive(h, on) {
    store.archiveMatch(h.id, on);
    setVersion((v) => v + 1);
    toast(on ? 'Match archived' : 'Match back in History', 'success');
  }

  async function discard(h) {
    if (!await confirm({ title: `Delete ${h.title}?`, message: 'The match and its scorecard are removed from this phone. This cannot be undone.', confirmLabel: 'Delete', danger: true })) return;
    store.deleteMatch(h.id);
    setVersion((v) => v + 1);
    toast('Match deleted', 'success');
  }

  const exit = () => go({ new: null, adv: null, match: null }, true);

  // Backup / restore: matches live on this phone only, so a file moves them to another phone.
  const fileRef = useRef(null);
  function backup() {
    const blob = new Blob([store.backupText()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `scorer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Backup file saved. Keep it in Drive or WhatsApp to move matches to another phone.', 'success', 5000);
  }
  async function restore(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const n = store.restoreText(await file.text());
      setVersion((v) => v + 1);
      toast(n ? `${n} match${n === 1 ? '' : 'es'} added from the backup` : 'Every match in that backup is already on this phone', 'success');
    } catch (err) {
      toast(err.message, 'error', 5000);
    }
  }

  if (isNew) return <ScorerSetup onStart={start} onCancel={exit} />;
  if (matchId) {
    return current
      ? <ScorerLive key={matchId} initial={current.state} matchId={matchId} onExit={exit} />
      : (
        <div className="empty-state">
          <p>This match is not on this phone.</p>
          <button className="btn btn-secondary" onClick={exit}>Back to History</button>
        </div>
      );
  }

  return (
    <div className="sc-home">
      <div className="squad-toolbar">
        <h3>{showArchived && tab === 'history' ? 'Archived matches' : 'My matches'}</h3>
        <button className="btn btn-primary btn-icon" onClick={() => go({ new: 1 })}><Plus size={17} aria-hidden="true" /> New match</button>
      </div>
      <div className="sc-atabs sc-hometabs">
        {HOME_TABS.map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'history' && (
        <History items={items} archived={showArchived} setArchived={setShowArchived} onOpen={(h) => go({ match: h.id })} onArchive={archive} onDelete={discard} />
      )}
      {tab === 'teams' && <Teams teams={teams} onPick={(t) => { setTeamFilter(t.key); setTab('players'); }} />}
      {tab === 'players' && <Players players={players} team={teamFilter} setTeam={setTeamFilter} />}
      <div className="sc-backup">
        <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={backup} disabled={!rows.length && !showArchived}><Download size={15} aria-hidden="true" /> Backup</button>
        <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={() => fileRef.current?.click()}><Upload size={15} aria-hidden="true" /> Restore</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={restore} />
      </div>
      <p className="sc-small sc-foot">Matches are saved on this phone only. Use Backup to keep a copy or move them to another phone.</p>
    </div>
  );
}
