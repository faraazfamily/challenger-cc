import { useMemo, useState } from 'react';
import { Undo2, Wrench, ArrowRight } from 'lucide-react';
import * as E from './engine';
import { t } from './i18n';
import PlayerInput from './PlayerInput';
import { inningsBalls, ballsByOver, specOf, blankSpec, planFix, applyFix, fixNotes } from './editball';
import { wantsShot, validShot } from './wagon';
import './fixball.css';

// Fix an earlier ball: the sheet a tapped ball opens (FixSheet), the ball-by-ball list of the
// scoreboard (BallsView) and the list of corrections made (Corrections). All the cricket is in
// editball.js; nothing here changes the match until "Confirm the fix".

const chipLabel = (c) => (c.label === '•' ? '0' : c.label);
const Chip = ({ chip }) => <span className={`sc-kball sc-${chip.t}`} dir="ltr">{chipLabel(chip)}</span>;
const Ltr = ({ children }) => <span dir="ltr" className="fx-ltr">{children}</span>;
const EXTRAS = [['', 'k_sc_fx_none'], ['wd', 'k_sc_wide'], ['nb', 'k_sc_no_ball'], ['b', 'k_sc_byes'], ['lb', 'k_sc_leg_byes']];
const NB_FROM = [['bat', 'k_sc_fx_off_bat'], ['b', 'k_sc_byes'], ['lb', 'k_sc_leg_byes']];

function Sheet({ title, onClose, children }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card sc-modal fx-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t('k_sc_close')}</button>
        </div>
        {children}
      </div>
    </div>
  );
}

const errorText = (e, spec) => (e.code === 'need_fielder'
  ? t(spec.wicket?.type === 'stumped' ? 'k_sc_err_pick_keeper' : 'k_sc_err_pick_catcher')
  : t(`k_sc_fx_err_${e.code}`, e.vars));

// The before / after of one planned fix.
export function Preview({ plan, answers, setAnswers }) {
  const p = plan.preview;
  const score = (x) => <Ltr>{x.runs}/{x.wickets} ({x.overs})</Ltr>;
  const batCell = (b, after) => (b ? (
    <><Ltr>{b.runs} ({b.balls})</Ltr><div className="sc-how">{b.status === 'batting' ? t('k_sc_not_out') : b.how}</div></>
  ) : <span className="fx-nil">{t(after ? 'k_sc_fx_gone' : 'k_sc_fx_new_here')}</span>);
  const bowlCell = (b) => (b ? <Ltr>{b.overs}-{b.maidens}-{b.runs}-{b.wk}</Ltr> : <span className="fx-nil">-</span>);
  const res = p.result;
  return (
    <div className="fx-prev">
      {plan.decided.map((d) => (d.kind === 'batter' ? (
        <div key={d.key} className="sx-note fx-decided">
          <div>{t('k_sc_fx_came_in', { pos: `\u2066${d.after}\u2069`, name: d.name })}</div>
          {d.canSwap && (
            <div className="fx-strike">
              <strong>{t('k_sc_fx_strike', { name: d.strike })}</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnswers({ ...answers, [d.key]: { ...answers[d.key], swap: !d.swap } })}>{t('k_sc_fx_strike_other', { name: d.other })}</button>
            </div>
          )}
        </div>
      ) : (
        <div key={d.key} className="sx-note fx-decided">{t('k_sc_fx_bowled_over', { n: d.over, name: d.name })}</div>
      )))}
      {plan.decided.length > 0 && <button type="button" className="sc-linkbtn fx-again" onClick={() => setAnswers({})}>{t('k_sc_fx_answers_again')}</button>}

      {p.innings.map((inn) => (
        <div key={inn.i} className="fx-inn">
          <table className="sc-mtable fx-table">
            <thead><tr><th>{inn.label}</th><th>{t('k_sc_fx_before')}</th><th>{t('k_sc_fx_after')}</th></tr></thead>
            <tbody>
              <tr className="fx-row-score"><td>{t('k_sc_score')}</td>
                <td>{score(inn.before)}<div className="sc-how">{t(inn.before.complete ? 'k_sc_fx_inn_over' : 'k_sc_fx_inn_on')}</div></td>
                <td><strong>{score(inn.after)}</strong><div className="sc-how">{t(inn.after.complete ? 'k_sc_fx_inn_over' : 'k_sc_fx_inn_on')}</div></td></tr>
              {(inn.before.target !== null || inn.after.target !== null) && inn.before.target !== inn.after.target && (
                <tr className="fx-row-score"><td>{t('k_sc_fx_target')}</td><td><Ltr>{inn.before.target ?? '-'}</Ltr></td><td><strong><Ltr>{inn.after.target ?? '-'}</Ltr></strong></td></tr>
              )}
              {inn.batters.map((b) => <tr key={`b${b.name}`}><td>{b.name}</td><td>{batCell(b.before, false)}</td><td>{batCell(b.after, true)}</td></tr>)}
              {inn.bowlers.map((b) => <tr key={`o${b.name}`} className="fx-row-bowl"><td>{b.name}<div className="sc-how">{t('k_sc_bowler')} · O-M-R-W</div></td><td>{bowlCell(b.before)}</td><td>{bowlCell(b.after)}</td></tr>)}
            </tbody>
          </table>
        </div>
      ))}

      {res.before.text !== res.after.text && (
        <div className="sx-note fx-result">
          <strong>{t('k_sc_fx_result')}</strong>
          <div className="fx-result-row"><span>{res.before.text || '-'}</span><ArrowRight size={16} aria-hidden="true" className="fx-arrow" /><strong>{res.after.text || '-'}</strong></div>
        </div>
      )}
      {res.before.done && !res.after.done && <div className="sx-note warn">{t('k_sc_fx_match_on')}</div>}
      {!res.before.done && res.after.done && <div className="sx-note warn">{t('k_sc_fx_match_over')}</div>}
      {p.dropped.length > 0 && (
        <div className="sx-note warn fx-dropped">
          <div>{t('k_sc_fx_dropped')}</div>
          <div className="fx-dropped-list">
            {p.dropped.map((d, k) => <span key={k} className="fx-dropped-ball"><Ltr>{d.label}</Ltr>{d.t === 'ball' ? <span className="sc-kball" dir="ltr">{d.chip}</span> : null}</span>)}
          </div>
        </div>
      )}
      {p.closed && <div className="sx-note warn">{t('k_sc_fx_closed', { overs: `\u2066${p.closed.overs}\u2069` })}</div>}
      {p.handTarget && <div className="sx-note warn">{t('k_sc_fx_hand_target', { n: p.innings.find((x) => x.after.target !== null)?.after.target ?? '' })}</div>}
      {p.needs === 'batter' && <div className="sx-note">{t('k_sc_fx_will_ask_batter')}</div>}
      {p.needs === 'bowler' && <div className="sx-note">{t('k_sc_fx_will_ask_bowler')}</div>}
    </div>
  );
}

// at: { inn, at, sig } from inningsBalls. squads: names from earlier matches, per team.
// onDone(match) gets the corrected match.
export function FixSheet({ match, at, squads = [[], []], onClose, onDone }) {
  const ball = useMemo(() => inningsBalls(match, at.inn).find((b) => b.at === at.at && b.sig === at.sig), [match, at]);
  const [mode, setMode] = useState('edit'); // 'edit' | 'insert' | 'delete'
  const [spec, setSpec] = useState(() => (ball ? specOf(ball) : blankSpec()));
  const [swap, setSwap] = useState(false);
  const [bowler, setBowler] = useState(null); // a pick, when the over's bowler is changed
  const [choosing, setChoosing] = useState(''); // 'bowler' | 'fielder': the name box that is open
  const [answers, setAnswers] = useState({});
  const [step, setStep] = useState('form');
  const [err, setErr] = useState('');

  const fix = ball ? { inn: at.inn, at: at.at, sig: at.sig, kind: mode, ball: spec, swap: mode === 'edit' && swap, bowler: mode === 'edit' ? bowler : null } : null;
  const plan = useMemo(() => (step === 'preview' && fix ? planFix(match, fix, answers) : null), [step, match, mode, spec, swap, bowler, answers]);

  if (!ball) return <Sheet title={t('k_sc_fx_title')} onClose={onClose}><div className="error-text">{t('k_sc_fx_err_stale')}</div></Sheet>;

  const batTeam = match.innings[at.inn].team;
  const fielders = match.teams[1 - batTeam].players;
  const nameOf = (pick) => (pick?.pid ? fielders.find((p) => p.pid === pick.pid)?.name : pick?.name) || '';
  const flipped = mode === 'edit' && swap;
  const facing = flipped && ball.nonStriker !== null ? ball.nonStrikerName : ball.strikerName;
  const other = flipped ? ball.strikerName : ball.nonStrikerName;
  const allowed = E.allowedWickets(spec.extra || undefined, ball.free);
  const def = spec.wicket ? E.WICKET_TYPES.find((w) => w.key === spec.wicket.type) : null;
  const noSix = spec.extra === 'wd' || spec.extra === 'b' || spec.extra === 'lb';
  const noZero = (spec.extra === 'b' || spec.extra === 'lb') && !spec.wicket;
  const runsOff = !!def && !def.runs; // only a run out keeps runs with a wicket
  const change = (next) => { setSpec(next); setErr(''); };

  const setExtra = (x) => {
    const next = { ...spec, extra: x };
    if ((x === 'wd' || x === 'b' || x === 'lb') && next.runs === 6) Object.assign(next, { runs: 0, boundary: false });
    const ok = E.allowedWickets(x || undefined, ball.free);
    if (next.wicket && !ok.some((w) => w.key === next.wicket.type)) next.wicket = { type: ok[0].key, who: 'S', fielder: null, crossed: false };
    change(next);
  };
  const toPreview = (m) => {
    if (m !== 'delete' && def && (def.key === 'caught' || def.key === 'stumped') && !spec.wicket.fielder) { setErr(errorText({ code: 'need_fielder' }, spec)); return; }
    setErr(''); setAnswers({}); setMode(m); setStep('preview');
  };
  const backToForm = () => { setStep('form'); setAnswers({}); if (mode === 'delete') setMode('edit'); };
  const startInsert = () => { setMode('insert'); setSpec(blankSpec()); setSwap(false); setBowler(null); setChoosing(''); setErr(''); };
  const confirm = () => {
    const now = planFix(match, fix, answers); // against the match as it is this moment
    if (now.ok && now.match) onDone(applyFix(match, now));
  };

  const title = t(step === 'preview' ? 'k_sc_fx_title_preview' : mode === 'insert' ? 'k_sc_fx_title_new' : 'k_sc_fx_title');
  const where = (
    <div className="fx-where">
      <span>{mode === 'insert' ? t('k_sc_fx_where_new', { pos: `\u2066${ball.label}\u2069` }) : t('k_sc_fx_where', { pos: `\u2066${ball.label}\u2069`, bowler: ball.bowlerName, batter: ball.strikerName })}</span>
      {mode !== 'insert' && <span className="fx-where-now">{t('k_sc_fx_scored_as')} <Chip chip={ball.chip} /></span>}
    </div>
  );

  if (step === 'preview') {
    const ask = plan?.ok ? plan.ask : null;
    return (
      <Sheet title={title} onClose={onClose}>
        {where}
        {plan && !plan.ok && <div className="error-text fx-err">{errorText(plan.error, spec)}</div>}
        {ask && (
          <div className="fx-ask">
            <label>{ask.kind === 'batter' ? t('k_sc_fx_ask_batter', { pos: `\u2066${ask.after}\u2069` }) : t('k_sc_fx_ask_bowler', { n: ask.over })}</label>
            <PlayerInput alwaysOpen squad={squads[ask.kind === 'batter' ? batTeam : 1 - batTeam] || []}
              placeholder={t(ask.kind === 'batter' ? 'k_sc_ph_batsman' : 'k_sc_ph_bowler')}
              options={ask.options.map((o) => (ask.kind === 'batter'
                ? { pid: o.pid, name: o.name, note: o.back ? t('k_sc_returning') : '' }
                : { pid: o.pid, name: o.name, disabled: !!o.blocked, note: o.blocked ? t(o.blocked === 'quota finished' ? 'k_sc_note_quota' : 'k_sc_note_bowled_last') : t('k_sc_bowler_note', { o: o.overs, r: o.runs, w: o.wk }) }))}
              onPick={(pick) => setAnswers({ ...answers, [ask.key]: { pick } })} />
          </div>
        )}
        {plan?.ok && plan.match && <Preview plan={plan} answers={answers} setAnswers={setAnswers} />}
        <div className="fx-actions">
          {plan?.ok && plan.match && <button type="button" className={`btn ${mode === 'delete' ? 'btn-danger' : 'btn-primary'} fx-go`} onClick={confirm}>{t('k_sc_fx_confirm')}</button>}
          <button type="button" className="btn btn-secondary" onClick={backToForm}>{t('k_sc_back')}</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={title} onClose={onClose}>
      {where}
      <p className="sc-small fx-hint">{t('k_sc_fx_hint')}</p>
      {ball.free && <div className="sc-kfree fx-free">{t('k_sc_free_hit_note')}</div>}

      <div className="form-group"><label>{t('k_sc_fx_extra')}</label>
        <div className="sc-seg fx-seg">{EXTRAS.map(([k, label]) => <button key={k || 'none'} type="button" className={spec.extra === k ? 'on' : ''} aria-pressed={spec.extra === k} onClick={() => setExtra(k)}>{t(label)}</button>)}</div>
      </div>
      {spec.extra === 'nb' && (
        <div className="form-group fx-in"><label>{t('k_sc_fx_nb_from')}</label>
          <div className="sc-seg fx-seg">{NB_FROM.map(([k, label]) => <button key={k} type="button" className={spec.nbOff === k ? 'on' : ''} aria-pressed={spec.nbOff === k} onClick={() => change({ ...spec, nbOff: k })}>{t(label)}</button>)}</div>
        </div>
      )}

      <label className="sc-check fx-check"><input type="checkbox" checked={!!spec.wicket}
        onChange={(e) => change({ ...spec, boundary: e.target.checked ? false : spec.boundary, wicket: e.target.checked ? { type: allowed[0].key, who: 'S', fielder: null, crossed: false } : null })} /> {t('k_sc_fx_wicket')}</label>
      {spec.wicket && (
        <div className="fx-wicket fx-in">
          <div className="sc-types">
            {allowed.map((w) => <button key={w.key} type="button" className={`stat-tab ${spec.wicket.type === w.key ? 'active' : ''}`} onClick={() => change({ ...spec, wicket: { ...spec.wicket, type: w.key, who: 'S' } })}>{t(`k_sc_w_${w.key.replace(' ', '_')}`)}</button>)}
          </div>
          {def?.either && ball.nonStriker !== null && (
            <div className="form-group"><label>{t('k_sc_who_out')}</label>
              <select value={spec.wicket.who} onChange={(e) => change({ ...spec, wicket: { ...spec.wicket, who: e.target.value } })}>
                <option value="S">{t('k_sc_name_striker', { name: facing })}</option>
                <option value="N">{t('k_sc_name_non_striker', { name: other })}</option>
              </select></div>
          )}
          {def?.fielder && (
            <div className="form-group">
              <label>{t(def.key === 'stumped' ? 'k_sc_wicketkeeper' : def.key === 'run out' ? 'k_sc_fielder_optional' : 'k_sc_fielder')}</label>
              {spec.wicket.fielder && choosing !== 'fielder' ? (
                <div className="sc-chosen"><strong>{nameOf(spec.wicket.fielder)}</strong><button type="button" className="sc-linkbtn" onClick={() => setChoosing('fielder')}>{t('k_sc_change')}</button></div>
              ) : (
                <PlayerInput squad={squads[1 - batTeam] || []} placeholder={t(def.key === 'stumped' ? 'k_sc_ph_keeper' : 'k_sc_ph_fielder')}
                  options={fielders.map((p) => ({ pid: p.pid, name: p.name, note: p.pid === ball.bowler ? t('k_sc_note_bowler') : '' }))}
                  onPick={(pick) => { change({ ...spec, wicket: { ...spec.wicket, fielder: pick } }); setChoosing(''); }} />
              )}
            </div>
          )}
          {def?.key === 'caught' && (
            <label className="sc-check"><input type="checkbox" checked={!!spec.wicket.crossed} onChange={(e) => change({ ...spec, wicket: { ...spec.wicket, crossed: e.target.checked } })} /> {t('k_sc_crossed')}</label>
          )}
        </div>
      )}

      {!runsOff && (
        <div className="form-group"><label>{t(def?.runs ? 'k_sc_runs_before_ro' : 'k_sc_runs')}</label>
          <div className="sc-seg fx-seg fx-runs">
            {[...new Set([0, 1, 2, 3, 4, 5, 6, spec.runs])].sort((a, b) => a - b).map((n) => (
              <button key={n} type="button" className={spec.runs === n ? 'on' : ''} aria-pressed={spec.runs === n} disabled={(noZero && n === 0) || (noSix && n === 6)}
                onClick={() => change({ ...spec, runs: n, boundary: !spec.wicket && (n === 4 || n === 6) })}>{n}</button>
            ))}
          </div>
          {!spec.wicket && (spec.runs === 4 || (spec.runs === 6 && !noSix)) && (
            <label className="sc-check fx-in"><input type="checkbox" checked={!!spec.boundary} onChange={(e) => change({ ...spec, boundary: e.target.checked })} /> {t('k_sc_fx_boundary')}</label>
          )}
        </div>
      )}

      {mode === 'edit' && validShot(ball.ev.shot) && (
        !wantsShot({ t: 'ball', runs: runsOff ? 0 : spec.runs, extra: spec.extra || undefined, nbOff: spec.nbOff, wicket: spec.wicket || undefined }) ? (
          <div className="sx-note warn fx-in">{t('k_sc_fx_shot_gone')}</div>
        ) : (
          <div className="form-group"><label>{t('k_sc_fx_shot')}</label>
            <div className="sc-seg fx-seg">{[['keep', 'k_sc_fx_keep'], ['clear', 'k_sc_fx_clear']].map(([k, label]) => <button key={k} type="button" className={spec.shot === k ? 'on' : ''} aria-pressed={spec.shot === k} onClick={() => change({ ...spec, shot: k })}>{t(label)}</button>)}</div>
          </div>
        )
      )}

      {mode === 'edit' && (
        <>
          <div className="form-group"><label>{t('k_sc_fx_bowler')}</label>
            {choosing !== 'bowler' ? (
              <div className="sc-chosen"><strong>{bowler ? nameOf(bowler) : ball.bowlerName}</strong><button type="button" className="sc-linkbtn" onClick={() => setChoosing('bowler')}>{t('k_sc_change')}</button></div>
            ) : (
              <PlayerInput squad={squads[1 - batTeam] || []} placeholder={t('k_sc_ph_bowler')} options={fielders.map((p) => ({ pid: p.pid, name: p.name }))}
                onPick={(pick) => { setBowler(pick.pid === ball.bowler ? null : pick); setChoosing(''); setErr(''); }} />
            )}
          </div>
          {ball.nonStriker !== null && (
            <label className="sc-check fx-check"><input type="checkbox" checked={swap} onChange={(e) => { setSwap(e.target.checked); setErr(''); }} /> {t('k_sc_fx_swap')}</label>
          )}
        </>
      )}

      {err && <div className="error-text fx-err">{err}</div>}
      <div className="fx-actions">
        <button type="button" className="btn btn-primary fx-go" onClick={() => toPreview(mode)}>{t('k_sc_fx_preview')}</button>
        {mode === 'insert' && <button type="button" className="btn btn-secondary" onClick={() => { setMode('edit'); setSpec(specOf(ball)); setErr(''); }}>{t('k_sc_back')}</button>}
      </div>
      {mode === 'edit' && (
        <div className="fx-actions fx-more">
          <button type="button" className="btn btn-secondary" onClick={startInsert}>{t('k_sc_fx_insert')}</button>
          <button type="button" className="btn btn-danger" onClick={() => toPreview('delete')}>{t('k_sc_fx_delete')}</button>
        </div>
      )}
    </Sheet>
  );
}

// Every ball of the match, an innings at a time, grouped by over, newest first. With onPick a
// tap on a ball opens the fix sheet; without it the list is only for reading.
export function BallsView({ match, onPick }) {
  const count = match.innings.length;
  const [inn, setInn] = useState(count - 1);
  const i = Math.min(inn, count - 1);
  const overs = useMemo(() => ballsByOver(match, i), [match, i]);
  return (
    <div className="card fx-balls">
      {count > 1 && (
        <div className="fx-inn-tabs" role="group">
          {match.innings.map((_, k) => <button key={k} type="button" className={`stat-tab ${k === i ? 'active' : ''}`} aria-pressed={k === i} onClick={() => setInn(k)}>{E.inningsLabel(match, k)}</button>)}
        </div>
      )}
      <p className="sc-small fx-balls-hint">{t(onPick ? 'k_sc_fx_tab_hint' : 'k_sc_fx_tab_read')}</p>
      {overs.length === 0 && <p className="sc-small fx-balls-hint">{t('k_sc_fx_no_balls')}</p>}
      {overs.map((o) => (
        <div key={o.over} className="fx-over">
          <div className="fx-over-head"><strong>{t('k_sc_fx_over_n', { n: o.over + 1 })}</strong><span>{o.bowlerName}</span></div>
          <div className="fx-over-balls">
            {o.balls.map((b) => (onPick ? (
              <button key={b.at} type="button" className="fx-ball" aria-label={t('k_sc_fx_chip_aria', { pos: b.label, what: chipLabel(b.chip) })} onClick={() => onPick({ inn: b.inn, at: b.at, sig: b.sig })}>
                <Chip chip={b.chip} /><small dir="ltr">{b.label}</small>
              </button>
            ) : (
              <span key={b.at} className="fx-ball"><Chip chip={b.chip} /><small dir="ltr">{b.label}</small></span>
            )))}
          </div>
        </div>
      ))}
    </div>
  );
}

const clock = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try { return new Intl.DateTimeFormat(document.documentElement.lang || 'en', { hour: '2-digit', minute: '2-digit' }).format(d); } catch { return ''; }
};

// The corrections made in this match, newest first. onUndo (optional) takes the newest back.
export function Corrections({ match, onUndo }) {
  const notes = fixNotes(match);
  if (!notes.length) return null;
  return (
    <div className="card fx-fixes">
      <div className="fx-fixes-head"><Wrench size={16} aria-hidden="true" /><strong>{t('k_sc_fx_corrections')}</strong></div>
      <ul>
        {notes.map((n) => {
          const what = [];
          if (n.kind === 'delete') what.push(<span key="d">{t('k_sc_fx_note_delete')} <Ltr>({n.was || '0'})</Ltr></span>);
          else if (n.kind === 'insert') what.push(<span key="i">{t('k_sc_fx_note_insert')} <Ltr>({n.now || '0'})</Ltr></span>);
          else if (n.was !== n.now) what.push(<Ltr key="e">{n.was || '0'} → {n.now || '0'}</Ltr>);
          if (n.bowler) what.push(<span key="b">{t('k_sc_fx_note_bowler')}: <Ltr>{n.bowler[0]} → {n.bowler[1]}</Ltr></span>);
          if (n.swap) what.push(<span key="s">{t('k_sc_fx_note_swap')}</span>);
          if (!what.length) what.push(<span key="x">{t('k_sc_fx_note_details')}</span>);
          return (
            <li key={n.id}>
              <div className="fx-fix-top">
                <span className="fx-fix-pos" dir="ltr">{n.pos}</span>
                <span className="fx-fix-inn">{match.innings[n.inn] ? E.inningsLabel(match, n.inn) : ''}</span>
                <span className="fx-fix-time" dir="ltr">{clock(n.time)}</span>
              </div>
              <div className="fx-fix-what">{what}</div>
              {n.newest && onUndo && (
                <button type="button" className="btn btn-secondary btn-sm btn-icon fx-undo" onClick={onUndo}><Undo2 size={15} aria-hidden="true" /> {t('k_sc_fx_undo')}</button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
