import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Download, Upload, Send, Smartphone, MonitorDown, ShieldCheck, ShieldAlert, Repeat, Sparkles } from 'lucide-react';
import { useQuery } from './useQuery';
import { useDialog } from './Dialog';
import { historyItem, teamRecords, playerStats } from './stats';
import * as store from './store';
import ScorerSetup from './ScorerSetup';
import ScorerLive from './ScorerLive';
import { t, useWords, formatName } from './i18n';
import { SendPdfDialog, HandoverDialog, ClashDialog } from './SendDialogs';
import MovedNotice, { atOldAddress } from './MovedNotice';
import { useInstall, installApp, keepStorage } from './safety';
import { MAX_BACKUP_FILE } from './handover';
import { rematchSeed } from './squad';
import { liveRecord, dropLiveRecord, sendJob } from './live';
import { StoryButton } from './ScoreTabs';
import AiDialog from './AiDialog';
import { useOnline } from './online';
import './ai.css';
import './home.css';

const num = (v, d = 2) => (v === null || v === undefined ? '-' : v.toFixed(d));

function History({ items, archived, setArchived, onOpen, onArchive, onDelete, onPdf, onHandover, onAgain }) {
  return (
    <>
      <div className="sc-hist-bar">
        <button type="button" className="sc-toggle" role="switch" aria-checked={archived} onClick={() => setArchived(!archived)}><span>{t('k_sc_show_archived')}</span><i aria-hidden="true" /></button>
      </div>
      {items.length === 0 ? (
        <div className="empty-state">{t(archived ? 'k_sc_no_archived' : 'k_sc_no_matches')}</div>
      ) : items.map((h) => (
        <div className="card sc-hist" key={h.id}>
          <button type="button" className="sc-hist-main" onClick={() => onOpen(h)}>
            <div className="sc-hist-top">
              <span className="sc-small">{h.date}{h.venue ? ` · ${h.venue}` : ''}</span>
              <span className={`sc-badge ${h.done ? 'saved' : 'live'}`}>{t(h.done ? 'k_sc_completed' : 'k_sc_live')}</span>
              <span className="role-tag">{formatName(h.format)}</span>
            </div>
            {h.scores.map((sc) => (
              <div className="sc-hist-team" key={sc.name}><span>{sc.name}</span><strong>{sc.score ?? t('k_sc_yet_to_bat')}</strong></div>
            ))}
            <div className="sc-hist-result">{h.result ?? t(h.done ? 'k_sc_match_over' : 'k_sc_in_progress')}</div>
          </button>
          <div className="sc-hist-actions sx-hist-actions">
            <button className="btn btn-primary btn-sm" onClick={() => onOpen(h)}>{t(h.done ? 'k_sc_view' : 'k_sc_resume')}</button>
            <button className="btn btn-secondary btn-sm btn-icon" onClick={() => onPdf(h)}><Send size={14} aria-hidden="true" /> {t('k_sc_send_pdf')}</button>
            <button className="btn btn-secondary btn-sm btn-icon" onClick={() => onHandover(h)} title={t('k_sc_handover')}><Smartphone size={14} aria-hidden="true" /> {t('k_sc_handover_short')}</button>
            {h.done && <button className="btn btn-secondary btn-sm btn-icon" onClick={() => onAgain(h)}><Repeat size={14} aria-hidden="true" /> {t('k_sc_same_teams')}</button>}
            {h.done && <StoryButton match={h.row.state} done />}
            <button className="btn btn-secondary btn-sm" onClick={() => onArchive(h, !archived)}>{t(archived ? 'k_sc_unarchive' : 'k_sc_archive')}</button>
            <button className="btn btn-danger btn-sm" onClick={() => onDelete(h)}>{t('k_sc_delete')}</button>
          </div>
        </div>
      ))}
    </>
  );
}

function Teams({ teams, onPick }) {
  if (!teams.length) return <div className="empty-state">{t('k_sc_teams_empty')}</div>;
  return (
    <div className="card sc-scroll">
      <table className="sc-sb sc-stats">
        <thead><tr><th>{t('k_sc_team')}</th><th>{t('k_sc_col_m')}</th><th>{t('k_sc_col_w')}</th><th>{t('k_sc_col_l')}</th><th>{t('k_sc_col_t')}</th><th>{t('k_sc_col_d')}</th><th>{t('k_sc_col_nr')}</th><th>{t('k_sc_col_win_pct')}</th></tr></thead>
        <tbody>
          {teams.map((tm) => (
            <tr key={tm.key} className="sc-clickrow" onClick={() => onPick(tm)} title={t('k_sc_see_team')}>
              <td><strong>{tm.name}</strong></td><td>{tm.m}</td><td>{tm.w}</td><td>{tm.l}</td><td>{tm.t}</td><td>{tm.d}</td><td>{tm.nr}</td><td>{tm.pct.toFixed(0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STAT_TABS = [['bat', 'k_sc_batting'], ['bowl', 'k_sc_bowling'], ['field', 'k_sc_fielding']];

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
        {STAT_TABS.map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(l)}</button>)}
      </div>
      <div className="sc-filters">
        <input placeholder={t('k_sc_search_player')} aria-label={t('k_sc_search_player')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">{t('k_sc_all_teams')}</option>
          {teams.map((tm) => <option key={tm.key} value={tm.key}>{tm.name}</option>)}
        </select>
      </div>
      {list.length === 0 ? <div className="empty-state">{t(tab === 'bat' ? 'k_sc_no_bat_records' : tab === 'bowl' ? 'k_sc_no_bowl_records' : 'k_sc_no_field_records')}</div> : (
        <div className="card sc-scroll">
          {tab === 'bat' && (
            <table className="sc-sb sc-stats">
              <thead><tr><th>{t('k_sc_player')}</th><th>{t('k_sc_col_m')}</th><th>{t('k_sc_col_inn')}</th><th>{t('k_sc_col_no')}</th><th>{t('k_sc_runs')}</th><th>{t('k_sc_col_hs')}</th><th>{t('k_sc_col_avg')}</th><th>SR</th><th>30s</th><th>50s</th><th>100s</th><th>4s</th><th>6s</th><th>{t('k_sc_col_ducks')}</th></tr></thead>
              <tbody>
                {list.map((p) => { const b = p.bat; return (
                  <tr key={p.key}>{who(p)}<td>{p.matches}</td><td>{b.inns}</td><td>{b.no}</td><td><strong>{b.runs}</strong></td><td>{b.hsText}</td><td>{num(b.avg)}</td><td>{b.sr.toFixed(2)}</td><td>{b.thirties}</td><td>{b.fifties}</td><td>{b.hundreds}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.ducks}</td></tr>
                ); })}
              </tbody>
            </table>
          )}
          {tab === 'bowl' && (
            <table className="sc-sb sc-stats">
              <thead><tr><th>{t('k_sc_player')}</th><th>{t('k_sc_col_m')}</th><th>{t('k_sc_col_inn')}</th><th>{t('k_sc_overs')}</th><th>{t('k_sc_col_mdns')}</th><th>{t('k_sc_runs')}</th><th>{t('k_sc_col_wkts')}</th><th>{t('k_sc_col_best')}</th><th>{t('k_sc_col_avg')}</th><th>{t('k_sc_col_econ')}</th><th>SR</th><th>3W</th><th>5W</th><th>{t('k_sc_col_dots')}</th><th>Wd</th><th>Nb</th></tr></thead>
              <tbody>
                {list.map((p) => { const b = p.bowl; return (
                  <tr key={p.key}>{who(p)}<td>{p.matches}</td><td>{b.inns}</td><td>{b.overs}</td><td>{b.maidens}</td><td>{b.runs}</td><td><strong>{b.wk}</strong></td><td>{b.bestText}</td><td>{num(b.avg)}</td><td>{b.econ.toFixed(2)}</td><td>{num(b.sr, 1)}</td><td>{b.three}</td><td>{b.five}</td><td>{b.dots}</td><td>{b.wd}</td><td>{b.nb}</td></tr>
                ); })}
              </tbody>
            </table>
          )}
          {tab === 'field' && (
            <table className="sc-sb sc-stats">
              <thead><tr><th>{t('k_sc_player')}</th><th>{t('k_sc_col_m')}</th><th>{t('k_sc_catches')}</th><th>{t('k_sc_stumpings')}</th><th>{t('k_sc_run_outs')}</th><th>{t('k_sc_total')}</th></tr></thead>
              <tbody>
                {list.map((p) => { const f = p.field; return (
                  <tr key={p.key}>{who(p)}<td>{p.matches}</td><td>{f.catches}</td><td>{f.stumpings}</td><td>{f.runOuts}</td><td><strong>{f.total}</strong></td></tr>
                ); })}
              </tbody>
            </table>
          )}
        </div>
      )}
      <p className="sc-small">{t('k_sc_stats_note')}</p>
    </>
  );
}

const HOME_TABS = [['history', 'k_sc_history'], ['teams', 'k_sc_teams'], ['players', 'k_sc_players']];

export default function Home() {
  const { confirm, toast } = useDialog();
  const words = useWords(); // history lines are worded in the chosen language: redo them when new words arrive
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
  const online = useOnline(); // the AI helper is offered only with a connection
  const [teamFilter, setTeamFilter] = useState('');

  useEffect(() => { if (home) setVersion((v) => v + 1); }, [home]);
  useEffect(() => { keepStorage(); }, []); // ask the browser, once, not to clear the saved matches

  const [send, setSend] = useState(null); // { kind: 'pdf' | 'hand', row }: a History card's send sheets
  const [clashes, setClashes] = useState([]); // matches in a picked file that differ from this phone's copy
  const install = useInstall();
  const bk = useMemo(() => store.backupInfo(), [version]);
  // a gentle nudge: a week since the last backup, or three matches that are in no backup yet
  const bkDue = bk.total > 0 && (bk.fresh >= 3 || (bk.at !== null && bk.days >= 7));
  const bkLast = bk.at === null ? t('k_sc_bk_never') : bk.days === 0 ? t('k_sc_bk_today') : bk.days === 1 ? t('k_sc_bk_1day') : t('k_sc_bk_days', { n: bk.days });
  const bkNew = bk.fresh === 0 ? t('k_sc_bk_new_0') : bk.fresh === 1 ? t('k_sc_bk_new_1') : t('k_sc_bk_new_n', { n: bk.fresh });

  // A match whose saved state is broken should not take the whole screen down.
  const safe = (fn, list) => list.flatMap((r) => { try { return [fn(r)]; } catch { return []; } });
  const rows = useMemo(() => store.listMatches(false), [version]);
  const archivedRows = useMemo(() => (showArchived ? store.listMatches(true) : []), [version, showArchived]);
  const items = useMemo(() => safe(historyItem, showArchived ? archivedRows : rows), [rows, archivedRows, showArchived, words]);
  const good = useMemo(() => safe((r) => (historyItem(r), r), rows), [rows]);
  const teams = useMemo(() => teamRecords(good), [good]);
  const players = useMemo(() => playerStats(good), [good]);
  const current = useMemo(() => (matchId ? store.getMatch(matchId) : null), [matchId]);

  // Throws so the setup screen can show the problem (and stay filled in).
  function start(match) {
    const id = store.createMatch(match);
    go({ new: null, adv: null, from: null, match: id }, true);
  }

  function archive(h, on) {
    store.archiveMatch(h.id, on);
    setVersion((v) => v + 1);
    toast(t(on ? 'k_sc_archived_toast' : 'k_sc_unarchived_toast'), 'success');
  }

  async function discard(h) {
    if (!await confirm({ title: t('k_sc_delete_q', { name: h.title }), message: t('k_sc_delete_msg'), confirmLabel: t('k_sc_delete'), danger: true })) return;
    const liveRec = liveRecord(h.id); // a match that is live: end it on the website too
    if (liveRec) { try { Promise.resolve(sendJob(liveRec, { stop: true }, true)).catch(() => {}); } catch { /* offline: it ends by itself */ } dropLiveRecord(h.id); }
    store.deleteMatch(h.id);
    setVersion((v) => v + 1);
    toast(t('k_sc_deleted_toast'), 'success');
  }

  const exit = () => go({ new: null, adv: null, match: null, from: null }, true);
  // "Same teams again": New match, filled in from a finished one (its id rides in the URL, so a
  // refresh keeps it; a match that is gone just gives the usual empty form).
  const again = (id) => go({ match: null, adv: null, new: 1, from: id });
  const seed = useMemo(() => (isNew && params.get('from') ? rematchSeed(store.getMatch(params.get('from'))?.state) : null), [isNew, params.get('from')]);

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
    store.noteBackup();
    setVersion((v) => v + 1);
    toast(t('k_sc_backup_saved'), 'success', 5000);
  }
  async function restore(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_FILE) throw new Error(t('k_sc_file_too_big')); // not read at all
      const got = store.readBackup(await file.text(), file.size);
      const n = store.addRows(got.fresh);
      setVersion((v) => v + 1);
      // A hand-over file whose match is already here in another state: never replaced silently,
      // the scorer sees both copies and decides. (A whole backup leaves this phone's matches alone.)
      if (got.single && got.clashes.length) { setClashes(got.clashes); return; }
      if (got.single) toast(t(n ? 'k_sc_ho_added' : 'k_sc_ho_same'), 'success', 5000);
      else toast(n ? t(n === 1 ? 'k_sc_restored_1' : 'k_sc_restored_n', { n }) : t('k_sc_restored_none'), 'success');
    } catch (err) {
      toast(err.message, 'error', 6000);
    }
  }
  function settleClash(replace) {
    const [now, ...rest] = clashes;
    setClashes(rest);
    if (!replace) { toast(t('k_sc_ho_kept'), 'info'); return; }
    if (store.replaceMatch(now.incoming)) toast(t('k_sc_ho_replaced'), 'success');
    else toast(t('k_sc_storage_full'), 'error', 5000);
    setVersion((v) => v + 1);
  }

  if (isNew) return <ScorerSetup key={params.get('from') || 'new'} onStart={start} onCancel={exit} seed={seed} />;
  if (matchId) {
    return current
      ? <ScorerLive key={matchId} initial={current.state} matchId={matchId} onExit={exit} onAgain={() => again(matchId)} />
      : (
        <div className="empty-state">
          <p>{t('k_sc_not_on_phone')}</p>
          <button className="btn btn-secondary" onClick={exit}>{t('k_sc_back_history')}</button>
        </div>
      );
  }

  return (
    <div className="sc-home">
      {atOldAddress() && <MovedNotice hasMatches={bk.total > 0} onBackup={backup} />}
      <div className="squad-toolbar">
        <h3>{t(showArchived && tab === 'history' ? 'k_sc_archived_matches' : 'k_sc_my_matches')}</h3>
        <button className="btn btn-primary btn-icon hm-new" onClick={() => go({ new: 1 })}><Plus size={17} aria-hidden="true" /> {t('k_sc_new_match')}</button>
      </div>
      <button type="button" className="ai-enter" disabled={!online} onClick={() => setSend({ kind: 'ai' })}><Sparkles size={24} aria-hidden="true" /><span><strong>{t('k_sc_ai_title')}</strong><span>{t(online ? 'k_sc_ai_enter' : 'k_sc_ai_offline')}</span></span></button>
      <div className="sc-atabs sc-hometabs">
        {HOME_TABS.map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(l)}</button>)}
      </div>
      {tab === 'history' && (
        <History items={items} archived={showArchived} setArchived={setShowArchived} onOpen={(h) => go({ match: h.id })} onArchive={archive} onDelete={discard}
          onPdf={(h) => setSend({ kind: 'pdf', row: h.row })} onHandover={(h) => setSend({ kind: 'hand', row: h.row })} onAgain={(h) => again(h.id)} />
      )}
      {tab === 'teams' && <Teams teams={teams} onPick={(t) => { setTeamFilter(t.key); setTab('players'); }} />}
      {tab === 'players' && <Players players={players} team={teamFilter} setTeam={setTeamFilter} />}
      <div className="hm-safe">
      <div className="sc-backup sx-backup">
        <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={backup} disabled={!rows.length && !showArchived}><Download size={15} aria-hidden="true" /> {t('k_sc_backup')}</button>
        <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={() => fileRef.current?.click()}><Upload size={15} aria-hidden="true" /> {t('k_sc_restore')}</button>
        <input ref={fileRef} type="file" accept="application/json,.json,text/plain,.txt" hidden onChange={restore} />
        {install.canPrompt && !atOldAddress() && (
          <button type="button" className="btn btn-primary btn-sm btn-icon" onClick={installApp}><MonitorDown size={15} aria-hidden="true" /> {t('k_sc_install')}</button>
        )}
      </div>
      {(bk.total > 0 || bk.at !== null) && (
        <div className={`sx-bkinfo ${bkDue ? 'due' : ''}`} role={bkDue ? 'status' : undefined}>
          {bkDue ? <ShieldAlert size={16} aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
          <span>{bkLast} · {bkNew}{bkDue && <><br />{t('k_sc_bk_remind')}</>}</span>
        </div>
      )}
      {install.iosHint && !install.canPrompt && !atOldAddress() && <p className="sx-ios">{t('k_sc_install_ios')}</p>}
      </div>
      {send?.kind === 'pdf' && <SendPdfDialog match={send.row.state} onClose={() => setSend(null)} />}
      {send?.kind === 'ai' && <AiDialog onClose={() => setSend(null)} />}
      {send?.kind === 'hand' && <HandoverDialog row={send.row} onClose={() => setSend(null)} />}
      {clashes.length > 0 && <ClashDialog key={clashes[0].incoming.id} clash={clashes[0]} onReplace={() => settleClash(true)} onKeep={() => settleClash(false)} />}
      <p className="sc-small sc-foot">{t('k_sc_foot')} <a href="/cricket-rules/">{t('k_sc_ai_i_rules')}</a></p>
    </div>
  );
}
