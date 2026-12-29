import { useEffect, useMemo, useRef, useState } from 'react';
import { useDialog } from './Dialog';
import * as E from './engine';
import { saveMatch, knownPlayers, getMatch } from './store';
import ScorecardView, { shareScorecard } from './ScorecardView';
import Analysis from './Analysis';
import {
  ArrowLeft, LineChart, TableProperties, FileDown, Share2, Send, Image as ImageIcon, Repeat,
  ChevronRight, CirclePlus, UserMinus, RefreshCw, Flag, CloudRain, Target, Umbrella, Trophy, Wrench, Smartphone, Radio, PanelTop, PartyPopper, Crosshair, Sparkles,
} from 'lucide-react';
import PlayerInput from './PlayerInput';
import { t } from './i18n';
import { SendPdfDialog, HandoverDialog, UploadLink } from './SendDialogs';
import OverStrip, { stripWanted, setStripWanted } from './OverStrip';
import { liveScoreText } from './livetext';
import { shareMessage } from './share';
import { useWakeLock } from './safety';
import { milestones, progress } from './milestones';
import MilestoneBanner, { alertsWanted, setAlertsWanted, cheer } from './MilestoneBanner';
import ResultCardDialog from './CardDialog';
import { StoryButton } from './ScoreTabs';
import { savedSquad } from './squad';
import { useVoice } from './useVoice';
import VoiceRow from './VoiceRow';
import WinBar, { WinBarRow } from './WinBar';
import WagonSheet, { wagonWanted, setWagonWanted } from './WagonSheet';
import { wantsShot, withShot } from './wagon';
import { useLive, LiveDot, LiveDialog } from './LiveBits';
import { RulesChip, RulesList } from './RulesBits';
import AiDialog from './AiDialog';
import { useOnline } from './online';
import { cleanRules } from './localrules';
import { FixSheet } from './FixBall';
import { inningsBalls, undoFix, fixStamp } from './editball';
import './matchday.css';
import './scoring.css';

// `score`: the innings score in small, so a sheet never hides it (decoration of what the screen behind shows).
function Modal({ title, score, onClose, children }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card sc-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          {score && <bdi dir="ltr" className="sk-mini">{score}</bdi>}
          {onClose && <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t('k_sc_close')}</button>}
        </div>
        {children}
      </div>
    </div>
  );
}

const pickName = (pick, players) => (pick?.pid ? players.find((p) => p.pid === pick.pid)?.name : pick?.name) || '';
const pickKey = (pick, players) => (pick ? pickName(pick, players).toLowerCase() : '');

// One "Striker / Non-striker / Bowler" slot: the chosen name, or a type-or-pick box.
function Slot({ label, placeholder, pick, setPick, options, squad, players }) {
  return (
    <div className="form-group">
      <label>{label}</label>
      {pick ? (
        <div className="sc-chosen"><strong>{pickName(pick, players)}</strong><button type="button" className="sc-linkbtn" onClick={() => setPick(null)}>{t('k_sc_change')}</button></div>
      ) : (
        <PlayerInput options={options} squad={squad} onPick={setPick} placeholder={placeholder} />
      )}
    </div>
  );
}

function Openers({ sum, score, batSquad, bowlSquad, onStart, onBack }) {
  const bp = sum.battingPlayers;
  const fp = sum.fieldingPlayers;
  const [striker, setStriker] = useState(null);
  const [non, setNon] = useState(null);
  const [bowler, setBowler] = useState(null);
  const sk = pickKey(striker, bp);
  const nk = pickKey(non, bp);
  const ok = striker && non && bowler && sk !== nk;
  const notPicked = (...keys) => bp.filter((p) => !keys.includes(p.name.toLowerCase())).map((p) => ({ pid: p.pid, name: p.name }));
  return (
    <Modal title={t('k_sc_openers', { team: sum.teamName })} score={score}>
      <Slot label={t('k_sc_striker')} placeholder={t('k_sc_ph_striker')} pick={striker} setPick={setStriker} options={notPicked(nk)} squad={batSquad.filter((n) => n.toLowerCase() !== nk)} players={bp} />
      <Slot label={t('k_sc_non_striker')} placeholder={t('k_sc_ph_non_striker')} pick={non} setPick={setNon} options={notPicked(sk)} squad={batSquad.filter((n) => n.toLowerCase() !== sk)} players={bp} />
      <Slot label={t('k_sc_opening_bowler')} placeholder={t('k_sc_ph_opening_bowler')} pick={bowler} setPick={setBowler} options={fp.map((p) => ({ pid: p.pid, name: p.name }))} squad={bowlSquad} players={fp} />
      {striker && non && sk === nk && <div className="error-text">{t('k_sc_err_same_batters')}</div>}
      <div className="sk-actions">
        <button className="btn btn-primary sk-go" disabled={!ok} onClick={() => onStart(striker, non, bowler)}>{t('k_sc_start_innings')}</button>
        <button className="btn btn-secondary" onClick={onBack}>{t('k_sc_back')}</button>
      </div>
    </Modal>
  );
}

const EXTRA_BOXES = [['wd', 'k_sc_wide'], ['nb', 'k_sc_no_ball'], ['b', 'k_sc_byes'], ['lb', 'k_sc_leg_byes']];
// A short buzz on phones that support it, so a run tap feels like a native app.
const buzz = () => { try { navigator.vibrate?.(12); } catch { /* not supported */ } };
const NO_EXTRAS = { wd: false, nb: false, b: false, lb: false, w: false };

export default function ScorerLive({ initial, matchId, onExit, onAgain }) {
  const { confirm, prompt: ask, toast } = useDialog();
  const [match, setMatch] = useState(initial);
  const [ex, setEx] = useState(NO_EXTRAS);
  const [shareNote, setShareNote] = useState('');
  const [modal, setModal] = useState(null);
  const [view, setView] = useState('score');
  const [saveState, setSaveState] = useState('');
  const [error, setError] = useState('');
  const [wk, setWk] = useState(null);
  const [more, setMore] = useState({ view: 'menu', pen: 5, rt: '', ro: '', note: '' });
  const first = useRef(true);
  const [send, setSend] = useState(null); // 'pdf' | 'hand': the Send PDF / other-phone sheets
  const online = useOnline(); // the AI helper is offered only with a connection
  const [strip, setStrip] = useState(null); // the over that has just ended, for the thin strip
  const [stripOn, setStripOn] = useState(stripWanted);
  const [alertsOn, setAlertsOn] = useState(alertsWanted);
  const [wagonOn, setWagonOn] = useState(wagonWanted); // shot map: off unless switched on
  const [shotFor, setShotFor] = useState(null); // { inn, at, runs }: the ball the shot sheet asks about
  const [cheerNow, setCheerNow] = useState(null); // { items, stamp }: the milestone line on screen
  const [fixAt, setFixAt] = useState(null); // { inn, at, sig }: the earlier ball the fix sheet is open for
  const [cardPane, setCardPane] = useState('card'); // the scoreboard tab to open on

  const last = match.innings.length - 1;
  const cfg = match.config;
  const sum = useMemo(() => E.summarize(match, last), [match]);
  const step = useMemo(() => E.nextStep(match), [match]);
  const tn = (t) => match.teams[t].name;
  const playable = step.kind === 'play' && !sum.needs;

  // The phone's screen stays on while this match is being scored.
  useWakeLock(step.kind !== 'done');
  // Speaking scorer: says each new entry aloud when switched on in the More menu.
  useVoice(match);
  const onAir = useLive(matchId, match); // live score link: pushes in the background, never blocks a tap

  // Over-end strip: shown when one more over has just been completed in this innings; taken
  // away again by the next ball, an undo or a new innings.
  const fixMark = fixStamp(match); // changes when an earlier ball is fixed: no strip, no cheer for old balls
  const seen = useRef({ inn: last, overs: sum.completedOvers.length, fix: fixMark });
  useEffect(() => {
    const was = seen.current;
    const n = sum.completedOvers.length;
    seen.current = { inn: last, overs: n, fix: fixMark };
    if (stripOn && was.fix === fixMark && was.inn === last && n === was.overs + 1) setStrip({ inn: last, no: n, legal: sum.legal, chips: sum.completedOvers[n - 1].chips });
    else setStrip((cur) => (cur && (cur.inn !== last || cur.legal !== sum.legal || cur.no !== n) ? null : cur));
  }, [match]);
  // Milestones (50, 100, 3 / 5 wickets, hat-trick, partnerships): the summary before an entry
  // against the one after it. Opening a saved match has no "before"; an Undo only takes the line away.
  const reached = useRef({ inn: last, sum, fix: fixMark });
  useEffect(() => {
    const was = reached.current;
    reached.current = { inn: last, sum, fix: fixMark };
    if (was.inn !== last || was.fix !== fixMark || progress(sum) < progress(was.sum)) { setCheerNow(null); return; }
    if (!alertsOn || progress(sum) === progress(was.sum)) return;
    const items = milestones(was.sum, sum);
    if (items.length) { cheer(); setCheerNow({ items, stamp: Date.now() }); }
  }, [match]);
  const shareScore = (overNo) => { shareMessage(liveScoreText(match, t, { overNo })).then((how) => { if (how === 'failed') setError(t('k_sc_share_fail')); }); };

  // ---- save to this phone after every change
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSaveState(saveMatch(matchId, match) ? 'saved' : 'full');
  }, [match]);

  // Names from this team's earlier matches on this phone, minus anyone already in this match.
  // The club's own side also gets the squad loaded from the club website (exact spelling).
  const earlier = useMemo(() => [0, 1].map((k) => {
    const name = initial.teams[k].name;
    const names = [...knownPlayers(name), ...(/challenger/i.test(name) ? savedSquad()?.names || [] : [])];
    const seenNames = new Set();
    return names.filter((n) => !seenNames.has(n.toLowerCase()) && seenNames.add(n.toLowerCase()));
  }), [initial]);
  const earlierFor = (t) => {
    const inMatch = new Set(match.teams[t].players.map((p) => p.name.toLowerCase()));
    return earlier[t].filter((n) => !inMatch.has(n.toLowerCase()));
  };

  const commit = (m) => setMatch(m);
  // Events build on the latest state (not this render's copy), so two quick taps both count.
  // A ball that arrives once the innings is over or waits for a bowler / batsman is dropped.
  const addTo = (m, ev) => {
    if (ev.t === 'ball') {
      const s = E.summarize(m, m.innings.length - 1);
      if (s.complete || s.needs) return m;
    }
    return E.addEvent(m, ev);
  };
  const push = (ev) => setMatch((m) => addTo(m, ev));
  // Add any typed-in players to their team first, then record the event with their pids.
  function pushWith(picks, makeEvent) {
    setMatch((cur) => {
      let m = cur;
      const pids = picks.map(([team, pick]) => {
        const r = E.withPlayer(m, team, pick);
        m = r.m;
        return r.pid;
      });
      return addTo(m, makeEvent(...pids));
    });
  }

  // Checkboxes: Wide / No Ball / Byes / Leg Byes / Wicket, then tap the runs.
  const extra = ex.wd ? 'wd' : ex.nb ? 'nb' : ex.b ? 'b' : ex.lb ? 'lb' : undefined;
  const nbOff = ex.nb ? (ex.b ? 'b' : ex.lb ? 'lb' : 'bat') : undefined;
  function toggle(k) {
    const on = !ex[k];
    const next = { ...ex, [k]: on };
    if (on && k === 'wd') Object.assign(next, { nb: false, b: false, lb: false });
    if (on && k === 'nb') next.wd = false;
    if (on && k === 'b') Object.assign(next, { lb: false, wd: false });
    if (on && k === 'lb') Object.assign(next, { b: false, wd: false });
    setEx(next);
  }
  function tap(runs, boundary) {
    buzz();
    if (ex.w) { openWicket(runs); return; }
    const ball = { t: 'ball', runs, boundary: boundary || undefined, extra, nbOff };
    push(ball);
    // shot map on: the ball is scored first, then one optional tap says where it went
    if (wagonOn && wantsShot(ball)) setShotFor({ inn: last, at: match.innings[last].events.length, runs });
    setEx(NO_EXTRAS);
  }
  function undo() {
    setEx(NO_EXTRAS);
    commit(match.resultOverride ? E.setOverride(match, null) : E.undo(match));
  }
  function openWicket(runs = 0) {
    const allowed = E.allowedWickets(extra, sum.freeHit);
    setWk({ type: allowed[0].key, out: sum.striker, fielder: null, runs, crossed: false });
    setModal('wicket');
  }
  function confirmWicket() {
    const def = E.WICKET_TYPES.find((w) => w.key === wk.type);
    if ((wk.type === 'caught' || wk.type === 'stumped') && !wk.fielder) { setError(t(wk.type === 'stumped' ? 'k_sc_err_pick_keeper' : 'k_sc_err_pick_catcher')); return; }
    setError('');
    // local rule "first-ball out does not count": the engine gives a dot, so the scorer is told why
    const outPid = def.either ? wk.out : sum.striker;
    if (cleanRules(cfg.rules).firstBallSafe && outPid === sum.striker && striker && striker.balls === 0) toast(t('k_sc_lr_first_ball_toast', { name: striker.name }), 'info', 5000);
    const picks = def.fielder && wk.fielder ? [[1 - sum.team, wk.fielder]] : [];
    pushWith(picks, (fielder) => ({
      t: 'ball', runs: def.runs ? wk.runs : 0, extra, nbOff,
      wicket: { type: wk.type, out: def.either ? wk.out : sum.striker, fielder: fielder || null, crossed: wk.type === 'caught' && wk.crossed },
    }));
    setEx(NO_EXTRAS); setModal(null);
  }
  async function rename(team, pid, current) {
    const n = await ask({ title: t('k_sc_rename_title'), value: current, confirmLabel: t('k_sc_rename') });
    if (n) commit(E.renamePlayer(match, team, pid, n));
  }
  // A typed name can match a player who is out / at the crease, or a bowler who may not bowl
  // this over: the list greys those out, so typing the name must not get round it.
  function pickBatter(pick) {
    const n = pickName(pick, sum.battingPlayers).toLowerCase();
    const b = sum.batters.find((x) => x.name.toLowerCase() === n);
    if (b && b.status !== 'retired') { setError(t(b.status === 'out' ? 'k_sc_already_out' : 'k_sc_already_batting', { name: b.name })); return; }
    // retired at the run limit (local rule) and not allowed back yet: the list leaves him out too
    if (b && !sum.available.some((p) => p.pid === b.pid)) { setError(t('k_sc_lr_not_yet', { name: b.name })); return; }
    setError('');
    pushWith([[sum.team, pick]], (pid) => ({ t: 'bat', pid }));
  }
  function pickBowler(pick) {
    const n = pickName(pick, sum.fieldingPlayers).toLowerCase();
    const o = sum.bowlerOptions.find((p) => p.name.toLowerCase() === n);
    if (o?.blocked) { setError(t(o.blocked === 'quota finished' ? 'k_sc_no_overs_left' : 'k_sc_bowled_last', { name: o.name })); return; }
    setError('');
    pushWith([[fieldTeam, pick]], (pid) => ({ t: 'bowler', pid }));
  }
  const openMore = () => { setMore({ view: 'menu', pen: 5, rt: sum.target ?? '', ro: sum.limit ?? '', note: '', rtTyped: !!match.innings[last]?.revised?.target }); setModal('more'); };
  // ---- rain: fewer overs (first innings: both innings; chase: with a target suggested by run rate)
  const bpo = cfg.ballsPerOver || 6;
  const rainMin = Math.max(1, Math.ceil(sum.legal / bpo));
  const rainOvers = E.usableOvers(match, more.ro); // null: cannot be used
  const firstRain = !!cfg.overs && cfg.inningsPerSide !== 2 && last === 0;
  const firstAllotted = last > 0 ? E.firstInningsOvers(match) : null;
  const suggested = modal === 'more' && more.view === 'revise' && rainOvers && rainOvers < Number(firstAllotted) ? E.suggestTarget(match, rainOvers) : null;
  // typing new overs fills the target with the run-rate figure, until the scorer types a target
  const typeChaseOvers = (v) => setMore((cur) => {
    const o = E.usableOvers(match, v);
    return { ...cur, ro: v, rt: cur.rtTyped || !o ? cur.rt : E.suggestTarget(match, o) ?? cur.rt };
  });
  function applyRain() {
    if (!rainOvers) return;
    commit(E.reduceOvers(match, rainOvers));
    toast(t(rainOvers === cfg.overs ? 'k_sc_rain_full' : 'k_sc_rain_done', { n: rainOvers }), 'success', 4500);
    closeModal();
  }
  const closeModal = () => { setModal(null); setError(''); };

  // ---- fix an earlier ball: the chips of "This over" and the scoreboard's Balls list open the sheet
  const overBalls = useMemo(() => (sum.currentChips.length ? inningsBalls(match, last).slice(-sum.currentChips.length) : []), [match]);
  const fixDone = (m) => { setFixAt(null); setEx(NO_EXTRAS); setShotFor(null); commit(m); toast(t('k_sc_fx_done'), 'success'); };
  function undoTheFix() {
    const r = undoFix(match);
    if (!r.ok) { toast(t({ changed: 'k_sc_fx_undo_changed', moved: 'k_sc_fx_undo_moved', old: 'k_sc_fx_undo_old' }[r.code] || 'k_sc_fx_undo_changed'), 'error', 5000); return; }
    setEx(NO_EXTRAS); setShotFor(null); commit(r.match); toast(t('k_sc_fx_undone'), 'success');
  }

  async function downloadPdf() {
    try {
      const { buildPdf } = await import('./pdf.js');
      buildPdf(match).save(`${E.matchTitle(match).replace(/[^\w ]+/g, '')}.pdf`);
    } catch {
      setError(t('k_sc_pdf_fail'));
    }
  }

  // ---------- pieces of UI ----------
  const prev = match.innings.slice(0, -1).map((_, k) => {
    const s = E.summarize(match, k);
    return `${s.teamName} ${s.runs}/${s.wickets}${s.declared ? 'd' : ''}`;
  });
  const striker = sum.batters.find((b) => b.pid === sum.striker);
  const non = sum.batters.find((b) => b.pid === sum.nonStriker);
  const bw = sum.bowlers.find((b) => b.pid === sum.bowler);
  const saveText = saveState === 'full' ? t('k_sc_storage_full') : '';
  const reasonText = sum.reason ? t(`k_sc_reason_${sum.reason}`) : '';
  const allowed = E.allowedWickets(extra, sum.freeHit);
  const wDef = wk ? E.WICKET_TYPES.find((w) => w.key === wk.type) : null;
  const noZero = (extra === 'b' || extra === 'lb') && !ex.w;
  const noSix = extra === 'wd' || extra === 'b' || extra === 'lb';
  const fieldTeam = 1 - sum.team;
  const bowlerChoices = (skip) => sum.bowlerOptions.filter((p) => p.pid !== skip)
    .map((p) => ({ pid: p.pid, name: p.name, disabled: !!p.blocked, note: p.blocked ? t(p.blocked === 'quota finished' ? 'k_sc_note_quota' : 'k_sc_note_bowled_last') : t('k_sc_bowler_note', { o: p.overs, r: p.runs, w: p.wk }) }));
  const hint = [
    ex.wd && t('k_sc_wide'), ex.nb && t('k_sc_no_ball'), ex.b && t('k_sc_byes'), ex.lb && t('k_sc_leg_byes'), ex.w && t('k_sc_wicket'),
  ].filter(Boolean).join(' + ');
  const parts = [...sum.partnerships, ...(sum.partnership ? [{ ...sum.partnership, open: true }] : [])];
  const batName = (pid) => sum.battingPlayers.find((p) => p.pid === pid)?.name || '?';

  // Limited overs: the match's innings (the chase is the 2nd). Test: this side's own 1st or 2nd innings.
  const innNo = cfg.inningsPerSide === 2 ? match.innings.slice(0, last + 1).filter((x) => x.team === sum.team).length : last + 1;
  const mini = `${sum.runs}-${sum.wickets} (${sum.overs})`; // the same figures as the score card, for the head of a sheet
  // More menu row: an icon in front, the same words, a chevron where the row opens another step
  const row = (Icon, text, go) => <><span className="sk-row-name"><Icon size={18} aria-hidden="true" /><span>{text}</span></span>{go && <ChevronRight size={18} className="sk-chev" aria-hidden="true" />}</>;
  const viewTitle = { card: t('k_sc_scoreboard'), analysis: t('k_sc_analysis') }[view] || E.matchTitle(match);

  return (
    <div className="sc-wrap">
      {/* app bar: back, title, Analysis + Scoreboard icons (KDM layout) */}
      <div className="sc-topbar">
        <button type="button" className="sc-iconbtn" aria-label={t(view === 'score' ? 'k_sc_back_matches' : 'k_sc_back_scoring')} onClick={view === 'score' ? onExit : () => setView('score')}><ArrowLeft size={22} /></button>
        <strong className="sc-toptitle">{viewTitle}</strong>
        <LiveDot live={onAir} onOpen={() => setSend('live')} />
        {view !== 'analysis' && <button type="button" className="sc-iconbtn" aria-label={t('k_sc_analysis')} title={t('k_sc_analysis')} onClick={() => setView('analysis')}><LineChart size={21} /></button>}
        {view !== 'card' && <button type="button" className="sc-iconbtn" aria-label={t('k_sc_scoreboard')} title={t('k_sc_scoreboard')} onClick={() => { setCardPane('card'); setView('card'); }}><TableProperties size={21} /></button>}
      </div>
      {saveState === 'full' && <div className="sc-savebad">{saveText}</div>}

      {view === 'card' && <ScorecardView match={match} startPane={cardPane} onFix={setFixAt} onUndoFix={undoTheFix} />}
      {view === 'analysis' && <Analysis match={match} />}

      {view === 'score' && (
        <div className="card sc-k sc-kscore">
          <div className="sc-kscore-main">
            <div className="sc-ksmall">{t(innNo === 1 ? 'k_sc_inning_1' : 'k_sc_inning_2', { team: sum.teamName })}<RulesChip config={cfg} onOpen={() => setModal('rules')} /></div>
            <div className="sc-kruns">{sum.runs} - {sum.wickets} <span>({sum.overs})</span></div>
          </div>
          <div className="sc-kstat"><span>CRR</span><strong>{sum.crr.toFixed(2)}</strong></div>
          {sum.target !== null && sum.rrr !== null && <div className="sc-kstat"><span>RRR</span><strong>{sum.rrr.toFixed(2)}</strong></div>}
          {(E.situation(match) && last > 0) && <div className="sc-ksit">{E.situation(match)}</div>}
          {prev.length > 0 && <div className="sc-kprev">{prev.join('  ·  ')}</div>}
        </div>
      )}
      {view === 'score' && <WinBar match={match} />}

      {view === 'score' && sum.opened && !sum.complete && (
        <>
          <div className="card sc-k">
            <table className="sc-ktable">
              <thead><tr><th>{t('k_sc_batsman')}</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
              <tbody>
                {[striker, non].map((b, k) => (b ? (
                  <tr key={b.pid}><td><span className="sc-kname" title={t('k_sc_tap_rename')} onClick={() => rename(sum.team, b.pid, b.name)}>{b.name}{k === 0 ? '*' : ''}</span></td><td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.sr.toFixed(2)}</td></tr>
                ) : null))}
              </tbody>
              <thead><tr><th>{t('k_sc_bowler')}</th><th>O</th><th>M</th><th>R</th><th>W</th><th>ER</th></tr></thead>
              <tbody>
                {bw && (
                  <tr><td><span className="sc-kname" title={t('k_sc_tap_rename')} onClick={() => rename(fieldTeam, bw.pid, bw.name)}>{bw.name}</span></td><td>{bw.overs}</td><td>{bw.maidens}</td><td>{bw.runs}</td><td>{bw.wk}</td><td>{bw.econ.toFixed(2)}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="card sc-k sc-kover">
            <span>{t('k_sc_this_over')}</span>
            {sum.currentChips.map((c, k) => {
              const b = overBalls[k];
              const label = c.label === '•' ? '0' : c.label;
              // same chip, same size; a tap only opens "Fix this ball" (nothing changes until it is confirmed)
              return b ? <button key={k} type="button" className={`sc-kball sc-${c.t} fx-chip`} aria-label={t('k_sc_fx_chip_aria', { pos: b.label, what: label })} onClick={() => setFixAt({ inn: b.inn, at: b.at, sig: b.sig })}>{label}</button>
                : <span key={k} className={`sc-kball sc-${c.t}`}>{label}</span>;
            })}
          </div>
        </>
      )}

      {view === 'score' && playable && (
        <>
          {/* extras checkboxes, Retire, Swap Batsman */}
          <div className="card sc-k sc-kextras">
            {sum.freeHit && <div className="sc-kfree">{t('k_sc_free_hit_note')}</div>}
            <div className="sc-kchecks" role="group" aria-label={t('k_sc_extras_for_ball')}>
              {[...EXTRA_BOXES, ['w', 'k_sc_wicket']].map(([k, l]) => (
                <label key={k} className={`sc-kcheck ${k === 'w' ? 'wkt' : ''}`}>
                  <input type="checkbox" checked={ex[k]} onChange={() => toggle(k)} /> {t(l)}
                </label>
              ))}
              <button type="button" className="sc-kbtn" onClick={() => { setMore({ ...more, view: 'retire' }); setModal('more'); }}>{t('k_sc_retire')}</button>
              <button type="button" className="sc-kbtn" onClick={() => push({ t: 'swap' })}>{t('k_sc_swap')}</button>
            </div>
            {hint && <div className="sc-kmode">{t(ex.w ? 'k_sc_tap_runs_w' : 'k_sc_tap_runs', { what: hint })}</div>}
          </div>
          {/* Undo / Partnerships / Extras on the left, run buttons on the right */}
          <div className="sc-kpad">
            <div className="card sc-k sc-kside">
              <button type="button" className="sc-kbtn" onClick={undo}>{t('k_sc_undo')}</button>
              <button type="button" className="sc-kbtn" onClick={() => setModal('parts')}>{t('k_sc_partnerships')}</button>
              <button type="button" className="sc-kbtn" onClick={() => setModal('extras')}>{t('k_sc_extras')}</button>
            </div>
            <div className="card sc-k sc-kruns-grid">
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <button key={n} type="button" className="sc-kround"
                  disabled={(noZero && n === 0) || (noSix && n === 6)}
                  onClick={() => tap(n, n === 4 || n === 6 ? n : undefined)}>{n}</button>
              ))}
              <button type="button" className="sc-kround" aria-label={t('k_sc_more_options')} onClick={openMore}>…</button>
            </div>
          </div>
        </>
      )}

      {view === 'score' && sum.complete && step.kind !== 'done' && (
        <div className="card sc-break sk-break">
          <h3>{t('k_sc_innings_complete')}{reasonText ? `: ${reasonText}` : ''}</h3>
          <p className="sk-break-score"><strong>{sum.teamName} {sum.runs}/{sum.wickets}</strong> {t('k_sc_in_overs', { n: sum.overs })}</p>
          {E.situation(match) && <p className="sk-sit">{E.situation(match)}</p>}
          {step.kind === 'followon' && (
            <>
              <p>{t('k_sc_can_follow_on', { team: tn(match.battingFirst), n: step.lead })}</p>
              <div className="sk-actions">
                <button className="btn btn-primary sk-go" onClick={() => commit(E.startNext(match, true))}>{t('k_sc_enforce', { team: tn(1 - match.battingFirst) })}</button>
                <button className="btn btn-secondary" onClick={() => commit(E.startNext(match, false))}>{t('k_sc_dont_enforce')}</button>
              </div>
            </>
          )}
          <div className="sk-actions">
            {step.kind === 'next' && (
              <button className="btn btn-primary sk-go" onClick={() => commit(E.startNext(match))}>
                {t('k_sc_start_innings_n', { n: step.index + 1, team: tn(E.battingTeamOf(match, step.index)) })}
              </button>
            )}
            <button className="btn btn-secondary" onClick={undo}>{t('k_sc_undo_last')}</button>
          </div>
        </div>
      )}

      {view === 'score' && step.kind === 'done' && (
        <div className="card sc-break sc-done sk-done">
          {step.result.type === 'win' && <span className="sk-trophy" aria-hidden="true"><Trophy size={24} /></span>}
          <h3>{step.result.text}</h3>
          <p className="sc-final">
            {[0, 1].map((side) => <span key={side} className={step.result.type === 'win' && step.result.winner === side ? 'sk-won' : undefined}><strong>{tn(side)}</strong> {E.scoreString(match, side) || t('k_sc_did_not_bat')}</span>)}
          </p>
          <div className="sc-done-actions">
            <button className="btn btn-primary btn-icon" onClick={downloadPdf}><FileDown size={17} aria-hidden="true" /> {t('k_sc_download_pdf')}</button>
            <button className="btn btn-secondary btn-icon" onClick={() => setSend('pdf')}><Send size={16} aria-hidden="true" /> {t('k_sc_send_pdf')}</button>
            <button className="btn btn-secondary btn-icon" onClick={async () => setShareNote(await shareScorecard(match))}><Share2 size={16} aria-hidden="true" /> {t('k_sc_share')}</button>
            <button className="btn btn-secondary btn-icon md-wide" onClick={() => setSend('card')}><ImageIcon size={16} aria-hidden="true" /> {t('k_sc_card_share')}</button>
            <button className="btn btn-secondary btn-icon md-wide" disabled={!online} onClick={() => setSend('ai')}><Sparkles size={16} aria-hidden="true" /> {t(online ? 'k_sc_ai_title' : 'k_sc_ai_offline')}</button>
            <StoryButton match={match} className="btn btn-secondary md-wide" />
            <button className="btn btn-secondary" onClick={() => setView('card')}>{t('k_sc_scoreboard')}</button>
            {onAgain && <button className="btn btn-secondary btn-icon md-again" onClick={onAgain}><Repeat size={16} aria-hidden="true" /> {t('k_sc_same_teams')}</button>}
            <button className="btn btn-secondary" onClick={undo}>{t(match.resultOverride ? 'k_sc_cancel_result' : 'k_sc_undo_last')}</button>
            <button className="btn btn-secondary" onClick={onExit}>{t('k_sc_back_matches')}</button>
          </div>
          <div className="sx-done-link"><UploadLink /></div>
        </div>
      )}
      {shareNote && view === 'score' && step.kind === 'done' && <div className="review-note">{shareNote}</div>}
      {error && !modal && <div className="error-text" style={{ margin: '12px 0' }}>{error}</div>}

      {/* ---- required pickers ---- */}
      {view === 'score' && step.kind === 'play' && sum.needs === 'open' && (
        <Openers sum={sum} score={mini} batSquad={earlierFor(sum.team)} bowlSquad={earlierFor(fieldTeam)} onBack={() => (last > 0 ? undo() : onExit())}
          onStart={(s, n, b) => pushWith([[sum.team, s], [sum.team, n], [fieldTeam, b]], (striker, nonStriker, bowler) => ({ t: 'open', striker, nonStriker, bowler }))} />
      )}
      {view === 'score' && step.kind === 'play' && sum.needs === 'batter' && (
        <Modal title={t('k_sc_new_batsman')} score={mini}>
          <PlayerInput alwaysOpen squad={earlierFor(sum.team)} placeholder={t('k_sc_ph_batsman')}
            options={sum.available.map((p) => ({ pid: p.pid, name: p.name, note: sum.batters.some((b) => b.pid === p.pid) ? t('k_sc_returning') : '' }))}
            onPick={pickBatter} />
          {error && <div className="error-text">{error}</div>}
          <button className="btn btn-secondary sk-wide" style={{ marginTop: 12 }} onClick={undo}>{t('k_sc_undo_last')}</button>
        </Modal>
      )}
      {view === 'score' && step.kind === 'play' && sum.needs === 'bowler' && (
        <Modal title={t('k_sc_choose_bowler', { n: Math.floor(sum.legal / (cfg.ballsPerOver || 6)) + 1 })} score={mini}>
          <PlayerInput alwaysOpen squad={earlierFor(fieldTeam)} placeholder={t('k_sc_ph_bowler')} options={bowlerChoices(null)}
            onPick={pickBowler} />
          {error && <div className="error-text">{error}</div>}
          <button className="btn btn-secondary sk-wide" style={{ marginTop: 12 }} onClick={undo}>{t('k_sc_undo_last')}</button>
        </Modal>
      )}

      {/* ---- partnerships, extras ---- */}
      {modal === 'parts' && (
        <Modal title={t('k_sc_partnerships')} score={mini} onClose={closeModal}>
          {parts.length === 0 ? <p className="sc-small">{t('k_sc_no_partnership')}</p> : (
            <table className="sc-mtable">
              <thead><tr><th>{t('k_sc_wkt')}</th><th>{t('k_sc_batsmen')}</th><th>{t('k_sc_runs')}</th><th>{t('k_sc_balls')}</th></tr></thead>
              <tbody>
                {parts.map((p, k) => (
                  <tr key={k}><td>{k + 1}</td><td>{batName(p.a)} &amp; {batName(p.b)}{p.open ? ' *' : ''}</td><td><strong>{p.runs}</strong></td><td>{p.balls}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Modal>
      )}
      {modal === 'extras' && (
        <Modal title={t('k_sc_extras')} score={mini} onClose={closeModal}>
          <table className="sc-mtable">
            <tbody>
              {[[t('k_sc_byes'), sum.extras.b], [t('k_sc_leg_byes_lc'), sum.extras.lb], [t('k_sc_wides'), sum.extras.wd], [t('k_sc_no_balls'), sum.extras.nb], [t('k_sc_penalty'), sum.extras.pen]].map(([l, v]) => (
                <tr key={l}><td>{l}</td><td>{v}</td></tr>
              ))}
              <tr><td><strong>{t('k_sc_total')}</strong></td><td><strong>{sum.extrasTotal}</strong></td></tr>
            </tbody>
          </table>
        </Modal>
      )}

      {/* ---- local rules that are on in this match ---- */}
      {modal === 'rules' && (
        <Modal title={t('k_sc_lr_title')} score={mini} onClose={closeModal}>
          <RulesList config={cfg} />
          {sum.alone && striker && <div className="sx-note lr-alone">{t('k_sc_lr_alone', { name: striker.name })}</div>}
        </Modal>
      )}

      {/* ---- wicket ---- */}
      {modal === 'wicket' && wk && (
        <Modal title={t('k_sc_wicket')} score={mini} onClose={closeModal}>
          <div className="sc-types">
            {allowed.map((w) => (
              <button key={w.key} type="button" className={`stat-tab ${wk.type === w.key ? 'active' : ''}`} onClick={() => setWk({ ...wk, type: w.key, out: sum.striker })}>{t(`k_sc_w_${w.key.replace(' ', '_')}`)}</button>
            ))}
          </div>
          {wDef.either && (
            <div className="form-group"><label>{t('k_sc_who_out')}</label>
              <select value={wk.out} onChange={(e) => setWk({ ...wk, out: e.target.value })}>
                <option value={sum.striker}>{t('k_sc_name_striker', { name: striker?.name })}</option>
                {non && <option value={sum.nonStriker}>{t('k_sc_name_non_striker', { name: non?.name })}</option>}
              </select></div>
          )}
          {wDef.fielder && (
            <Slot label={t(wk.type === 'stumped' ? 'k_sc_wicketkeeper' : wk.type === 'run out' ? 'k_sc_fielder_optional' : 'k_sc_fielder')} placeholder={t(wk.type === 'stumped' ? 'k_sc_ph_keeper' : 'k_sc_ph_fielder')}
              pick={wk.fielder} setPick={(f) => setWk({ ...wk, fielder: f })} squad={earlierFor(fieldTeam)} players={sum.fieldingPlayers}
              options={sum.fieldingPlayers.map((p) => ({ pid: p.pid, name: p.name, note: p.pid === sum.bowler ? t('k_sc_note_bowler') : '' }))} />
          )}
          {wDef.runs && (
            <div className="form-group"><label>{t('k_sc_runs_before_ro')}</label>
              <div className="sc-seg">{[...new Set([0, 1, 2, 3, wk.runs])].sort((a, b) => a - b).map((n) => <button key={n} type="button" className={wk.runs === n ? 'on' : ''} onClick={() => setWk({ ...wk, runs: n })}>{n}</button>)}</div></div>
          )}
          {wk.type === 'caught' && (
            <label className="sc-check"><input type="checkbox" checked={wk.crossed} onChange={(e) => setWk({ ...wk, crossed: e.target.checked })} /> {t('k_sc_crossed')}</label>
          )}
          {error && <div className="error-text">{error}</div>}
          <button className="btn btn-primary sk-go sk-wide" style={{ marginTop: 12 }} onClick={confirmWicket}>{t('k_sc_confirm_wicket')}</button>
        </Modal>
      )}

      {/* ---- more ---- */}
      {modal === 'more' && (
        <Modal title={t({ retire: 'k_sc_retire_batsman', rain: 'k_sc_rain_reduce' }[more.view] || 'k_sc_more')} score={mini} onClose={closeModal}>
          {more.view === 'menu' && (
            <div className="sc-list sk-menu">
              <button className="sc-pick sk-row" onClick={() => setMore({ ...more, view: 'pen' })}>{row(CirclePlus, t('k_sc_penalty_runs'), true)}</button>
              <button className="sc-pick sk-row" onClick={() => setMore({ ...more, view: 'retire' })}>{row(UserMinus, t('k_sc_retire_a_batter'), true)}</button>
              <button className="sc-pick sk-row" onClick={() => setMore({ ...more, view: 'bowler' })}>{row(RefreshCw, t('k_sc_change_bowler'), true)}</button>
              {cfg.inningsPerSide === 2 && last < 3 && (
                <button className="sc-pick sk-row" onClick={async () => { if (await confirm({ title: t('k_sc_declare_q'), confirmLabel: t('k_sc_declare') })) { push({ t: 'declare' }); closeModal(); } }}>{row(Flag, t('k_sc_declare_innings'))}</button>
              )}
              <button className="sc-pick sk-row sk-warn" onClick={async () => { if (await confirm({ title: t('k_sc_end_innings_q'), message: t(last === E.totalInnings(match) - 1 && cfg.inningsPerSide === 2 ? 'k_sc_end_draw_msg' : 'k_sc_end_rain_msg'), confirmLabel: t('k_sc_end_innings'), danger: true })) { push({ t: 'end' }); closeModal(); } }}>{row(CloudRain, t('k_sc_end_innings_rain'))}</button>
              {sum.target !== null && cfg.overs && <button className="sc-pick sk-row" onClick={() => setMore({ ...more, view: 'revise' })}>{row(Target, t('k_sc_revise_target'), true)}</button>}
              {firstRain && <button className="sc-pick sk-row" onClick={() => setMore({ ...more, view: 'rain' })}>{row(Umbrella, t('k_sc_rain_reduce'), true)}</button>}
              <button className="sc-pick sk-row sk-warn" onClick={() => setMore({ ...more, view: 'endmatch' })}>{row(Trophy, t('k_sc_end_match'), true)}</button>
              <button className="sc-pick sk-row" onClick={() => { closeModal(); setCardPane('balls'); setView('card'); }}>{row(Wrench, t('k_sc_fx_more'), true)}</button>
              <div className="sx-more-sep" />
              <button className="sc-pick sk-row" disabled={!online} title={online ? undefined : t('k_sc_ai_offline')} onClick={() => { closeModal(); setSend('ai'); }}>{row(Sparkles, t(online ? 'k_sc_ai_title' : 'k_sc_ai_offline'), true)}</button>
              <button className="sc-pick sk-row" onClick={() => { shareScore(); closeModal(); }}>{row(Share2, t('k_sc_share_score'))}</button>
              <button className="sc-pick sk-row" onClick={() => { closeModal(); setSend('pdf'); }}>{row(Send, t('k_sc_send_pdf'), true)}</button>
              <button className="sc-pick sk-row" onClick={() => { closeModal(); setSend('hand'); }}>{row(Smartphone, t('k_sc_handover'), true)}</button>
              <button className="sc-pick sk-row" onClick={() => { closeModal(); setSend('live'); }}>{row(Radio, t(onAir.on ? 'k_sc_live_manage' : 'k_sc_live_go'), true)}</button>
              <button className="sc-pick sk-row" role="switch" aria-checked={stripOn} onClick={() => { setStripWanted(!stripOn); setStripOn(!stripOn); if (stripOn) setStrip(null); }}>
                {row(PanelTop, t('k_sc_strip_setting'))} <span className={`sx-switch ${stripOn ? 'on' : ''}`}>{t(stripOn ? 'k_sc_on' : 'k_sc_off')}</span>
              </button>
              <button className="sc-pick sk-row" role="switch" aria-checked={alertsOn} onClick={() => { setAlertsWanted(!alertsOn); setAlertsOn(!alertsOn); if (alertsOn) setCheerNow(null); }}>
                {row(PartyPopper, t('k_sc_ms_setting'))} <span className={`sx-switch ${alertsOn ? 'on' : ''}`}>{t(alertsOn ? 'k_sc_on' : 'k_sc_off')}</span>
              </button>
              <VoiceRow />
              <WinBarRow config={cfg} />
              <button className="sc-pick sk-row" role="switch" aria-checked={wagonOn} onClick={() => { setWagonWanted(!wagonOn); setWagonOn(!wagonOn); }}>
                {row(Crosshair, t('k_sc_ww_setting'))} <span className={`sx-switch ${wagonOn ? 'on' : ''}`}>{t(wagonOn ? 'k_sc_on' : 'k_sc_off')}</span>
              </button>
            </div>
          )}
          {more.view === 'pen' && (
            <>
              <div className="form-group"><label>{t('k_sc_penalty_to', { team: sum.teamName })}</label>
                <input type="number" min="1" value={more.pen} onChange={(e) => setMore({ ...more, pen: e.target.value })} /></div>
              <button className="btn btn-primary sk-go sk-wide" onClick={() => { push({ t: 'pen', runs: Math.max(1, Number(more.pen) || 5) }); closeModal(); }}>{t('k_sc_add_penalty')}</button>
            </>
          )}
          {more.view === 'retire' && (
            <div className="sc-list">
              {[striker, non].map((b) => b && (
                <div key={b.pid} className="sc-retire">
                  <strong>{b.name}</strong>
                  <button className="btn btn-secondary btn-sm" onClick={() => { push({ t: 'retire', pid: b.pid, hurt: true }); closeModal(); }}>{t('k_sc_retired_hurt_btn')}</button>
                  <button className="btn btn-danger btn-sm" onClick={() => { push({ t: 'retire', pid: b.pid, hurt: false }); closeModal(); }}>{t('k_sc_retired_out_btn')}</button>
                </div>
              ))}
            </div>
          )}
          {more.view === 'bowler' && (
            <PlayerInput alwaysOpen squad={earlierFor(fieldTeam)} placeholder={t('k_sc_ph_bowler')} options={bowlerChoices(sum.bowler).map((p) => ({ ...p, disabled: false }))}
              onPick={(pick) => { pushWith([[fieldTeam, pick]], (pid) => ({ t: 'bowler', pid })); closeModal(); }} />
          )}
          {more.view === 'revise' && (
            <>
              <div className="form-row">
                <div className="form-group"><label>{t('k_sc_revised_target')}</label><input type="number" inputMode="numeric" min="1" value={more.rt} onChange={(e) => setMore({ ...more, rt: e.target.value, rtTyped: true })} /></div>
                <div className="form-group"><label>{t('k_sc_revised_overs')}</label><input type="number" inputMode="numeric" min={rainMin} max={cfg.overs} value={more.ro} onChange={(e) => typeChaseOvers(e.target.value)} /></div>
              </div>
              {suggested && (
                <div className="sx-note md-suggest">
                  <div className="md-suggest-top">
                    <strong>{t('k_sc_rain_suggest', { n: suggested })}</strong>
                    {String(more.rt) !== String(suggested) && (
                      <button type="button" className="btn btn-secondary btn-sm sx-tap" onClick={() => setMore({ ...more, rt: suggested, rtTyped: false })}>{t('k_sc_rain_use', { n: suggested })}</button>
                    )}
                  </div>
                  <div className="md-suggest-how">{t('k_sc_rain_how', { calc: `\u2066${E.summarize(match, 0).runs} ÷ ${firstAllotted} × ${rainOvers}\u2069` })}</div>
                </div>
              )}
              {rainOvers && rainOvers !== sum.limit && cfg.maxBowlerOvers ? <p className="sc-small md-rain-line">{t('k_sc_rain_quota', { n: E.scaledBowlerOvers(cfg, rainOvers) })}</p> : null}
              {!rainOvers && <div className="error-text md-rain-line">{t('k_sc_rain_err', { min: rainMin, max: cfg.overs })}</div>}
              <button className="btn btn-primary sx-tap sk-go sk-wide" disabled={!rainOvers} onClick={() => { commit(E.reviseTarget(match, more.rt, rainOvers)); closeModal(); }}>{t('k_sc_apply')}</button>
            </>
          )}
          {more.view === 'rain' && (
            <>
              <p className="sc-small md-rain-line">{t('k_sc_rain_bowled', { overs: sum.overs })}</p>
              <div className="form-group"><label>{t('k_sc_rain_new_overs')}</label>
                <input type="number" inputMode="numeric" min={rainMin} max={cfg.overs} value={more.ro} onChange={(e) => setMore({ ...more, ro: e.target.value })} /></div>
              {rainOvers ? (
                <div className="sx-note md-suggest">
                  <strong>{t('k_sc_rain_both', { n: rainOvers })}</strong>
                  {cfg.maxBowlerOvers ? <div>{t('k_sc_rain_quota', { n: E.scaledBowlerOvers(cfg, rainOvers) })}</div> : null}
                  {rainOvers * bpo === sum.legal && <div className="md-rain-warn">{t('k_sc_rain_closes')}</div>}
                </div>
              ) : <div className="error-text md-rain-line">{t('k_sc_rain_err', { min: rainMin, max: cfg.overs })}</div>}
              {rainOvers && rainOvers < cfg.overs ? <p className="sc-small md-rain-line">{t('k_sc_rain_back', { n: cfg.overs })}</p> : null}
              <button className="btn btn-primary sx-tap sk-go sk-wide" disabled={!rainOvers || rainOvers === sum.limit} onClick={applyRain}>{t('k_sc_apply')}</button>
            </>
          )}
          {more.view === 'endmatch' && (
            <>
              <div className="form-group"><label>{t('k_sc_result_note')}</label>
                <input value={more.note} onChange={(e) => setMore({ ...more, note: e.target.value })} /></div>
              <div className="sc-list">
                {/* no note: the result is worded when shown, in the language of the moment (and English in the PDF) */}
                {[0, 1].map((side) => (
                  <button key={side} className="sc-pick" onClick={() => { commit(E.setOverride(match, { type: 'win', winner: side, text: more.note.trim() || null })); closeModal(); }}>{t('k_sc_e_team_won', { team: tn(side) })}</button>
                ))}
                <button className="sc-pick" onClick={() => { commit(E.setOverride(match, { type: 'draw', winner: null, text: more.note.trim() || null })); closeModal(); }}>{t('k_sc_draw')}</button>
                <button className="sc-pick" onClick={() => { commit(E.setOverride(match, { type: 'tie', winner: null, text: more.note.trim() || null })); closeModal(); }}>{t('k_sc_tied')}</button>
                <button className="sc-pick" onClick={() => { commit(E.setOverride(match, { type: 'noresult', winner: null, text: more.note.trim() || null })); closeModal(); }}>{t('k_sc_abandoned')}</button>
              </div>
            </>
          )}
        </Modal>
      )}

      {/* ---- send PDF / hand the match to another phone / over-end strip ---- */}
      {send === 'pdf' && <SendPdfDialog match={match} onClose={() => setSend(null)} />}
      {send === 'ai' && <AiDialog match={match} onClose={() => setSend(null)} />}
      {send === 'live' && <LiveDialog live={onAir} match={match} onClose={() => setSend(null)} />}
      {send === 'hand' && <HandoverDialog row={{ ...(getMatch(matchId) || { id: matchId }), state: match }} onClose={() => setSend(null)} />}
      {strip && view === 'score' && (
        <OverStrip over={strip} sum={sum} onShare={() => shareScore(strip.no)} onClose={() => setStrip(null)} />
      )}
      {shotFor && view === 'score' && (
        <WagonSheet runs={shotFor.runs} onPick={(shot) => { if (shot) setMatch((m) => withShot(m, shotFor.inn, shotFor.at, shot)); setShotFor(null); }} />
      )}
      {send === 'card' && <ResultCardDialog match={match} onClose={() => setSend(null)} />}
      {fixAt && <FixSheet match={match} at={fixAt} squads={[earlierFor(0), earlierFor(1)]} onClose={() => setFixAt(null)} onDone={fixDone} />}
      {cheerNow && view === 'score' && (
        <MilestoneBanner items={cheerNow.items} stamp={cheerNow.stamp} low={!!strip} onDone={() => setCheerNow(null)} />
      )}
    </div>
  );
}
