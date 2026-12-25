import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useDialog } from './Dialog';
import { SkeletonRows } from './Feedback';
import { t, tx } from '../i18n';
import './matcheditor.css';

// Check and fix: one screen to correct everything saved for a match — its details, and every
// batting and bowling row. Opened from "Edit" in Admin > Matches, and from "Check and fix" right
// after a scorecard upload; then `unmatched` holds the scorecard lines the import could not place
// (name not on the squad) and they are listed on top to be given to a player or left out.
// Built as stacked blocks, not a wide table, so it works on a 320px phone.

const RESULTS = ['Won', 'Lost', 'Tied', 'Draw', 'No Result'];
let seq = 0;
const newKey = () => `row${++seq}`;
const text = (v) => (v === null || v === undefined ? '' : String(v));

const whole = (v) => /^\d{1,4}$/.test(String(v).trim() || '0');           // 0, 7, 120
const oversOk = (v) => /^\d{1,3}(\.[0-5])?$/.test(String(v).trim() || '0'); // 4, 3.4 — never 3.6
const number = (v) => Number(String(v).trim() || 0);

// The same checks the server makes (backend checkStats), so the admin sees which row is wrong.
// Returns null when all is fine, else { message, bad: keys of the rows to mark }.
export function checkRows(batting, bowling) {
  const fail = (key, rows) => ({ message: t(key), bad: new Set(rows.map((r) => r.key)) });
  const all = [...batting, ...bowling];
  const noPlayer = all.filter((r) => !r.player_id);
  if (noPlayer.length) return fail('k_err_stats_player', noPlayer);
  const badBat = batting.filter((r) => ![r.runs, r.balls_faced, r.fours, r.sixes].every(whole));
  const badBowl = bowling.filter((r) => ![r.maidens, r.runs_conceded, r.wickets].every(whole));
  if (badBat.length || badBowl.length) return fail('k_err_stats_whole', [...badBat, ...badBowl]);
  const badOvers = bowling.filter((r) => !oversOk(r.overs));
  if (badOvers.length) return fail('k_err_stats_overs', badOvers);
  for (const [rows, key] of [[batting, 'k_err_stats_dup_bat'], [bowling, 'k_err_stats_dup_bowl']]) {
    const seen = new Map();
    for (const r of rows) {
      const id = `${r.player_id}/${r.innings_no}`;
      if (seen.has(id)) return fail(key, [seen.get(id), r]);
      seen.set(id, r);
    }
  }
  return null;
}

export default function MatchEditor({ matchId, unmatched, onClose, onSaved }) {
  const { confirm, toast } = useDialog();
  const [form, setForm] = useState(null); // null = still loading
  const [batting, setBatting] = useState([]);
  const [bowling, setBowling] = useState([]);
  const [pending, setPending] = useState(() => (unmatched || []).map((u) => ({ ...u, key: newKey() })));
  const [players, setPlayers] = useState([]);
  const [tournaments, setTournaments] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [bad, setBad] = useState(new Set());
  const [fresh, setFresh] = useState(''); // key of the row just added, for its highlight
  const [saving, setSaving] = useState(false);
  const dirty = useRef(false);
  const cardRef = useRef(null);

  useEffect(() => {
    let alive = true;
    Promise.all([api.getMatch(matchId), api.getPlayers()]).then(([m, squad]) => {
      if (!alive) return;
      setPlayers([...squad].sort((a, b) => a.name.localeCompare(b.name)));
      setBatting(m.batting.map((b) => ({
        key: newKey(), player_id: text(b.player_id), innings_no: text(b.innings_no || 1), runs: text(b.runs), balls_faced: text(b.balls_faced),
        fours: text(b.fours), sixes: text(b.sixes), not_out: !b.is_out, dismissal_type: text(b.dismissal_type),
      })));
      setBowling(m.bowling.map((b) => ({
        key: newKey(), player_id: text(b.player_id), innings_no: text(b.innings_no || 1), overs: text(b.overs),
        maidens: text(b.maidens), runs_conceded: text(b.runs_conceded), wickets: text(b.wickets),
      })));
      setForm({
        opponent: text(m.opponent), match_date: text(m.match_date), venue: text(m.venue), tournament_id: text(m.tournament_id),
        result: RESULTS.includes(m.result) ? m.result : '', result_note: text(m.result_note),
        our_score: text(m.our_score), opponent_score: text(m.opponent_score),
      });
    }).catch((e) => { if (alive) setLoadError(e.message || t('k_load_match_fail')); });
    api.getTournaments().then((list) => { if (alive) setTournaments(list); }).catch(() => {});
    return () => { alive = false; };
  }, [matchId]);

  const touch = () => { dirty.current = true; setError(''); setBad(new Set()); };
  const setField = (name, value) => { touch(); setForm((f) => ({ ...f, [name]: value })); };
  const editRow = (setRows, key, name, value) => { touch(); setRows((rows) => rows.map((r) => (r.key === key ? { ...r, [name]: value } : r))); };
  const dropRow = (setRows, key) => { touch(); setRows((rows) => rows.filter((r) => r.key !== key)); };

  function addBatting(from) {
    const key = newKey();
    touch();
    setBatting((rows) => [...rows, {
      key, player_id: '', innings_no: '1', runs: '0', balls_faced: '0', fours: '0', sixes: '0', not_out: false, dismissal_type: '', ...from,
    }]);
    setFresh(key);
  }

  function addBowling(from) {
    const key = newKey();
    touch();
    setBowling((rows) => [...rows, { key, player_id: '', innings_no: '1', overs: '0', maidens: '0', runs_conceded: '0', wickets: '0', ...from }]);
    setFresh(key);
  }

  // A scorecard line that was not saved: give it to a squad player and it becomes a normal row.
  function place(u, playerId) {
    if (!playerId) return;
    if (u.kind === 'batting') {
      addBatting({
        player_id: playerId, innings_no: text(u.innings || 1), runs: text(u.runs), balls_faced: text(u.balls),
        fours: text(u.fours), sixes: text(u.sixes), not_out: !!u.not_out, dismissal_type: text(u.dismissal),
      });
    } else {
      addBowling({
        player_id: playerId, innings_no: text(u.innings || 1), overs: text(u.overs), maidens: text(u.maidens),
        runs_conceded: text(u.runs_conceded), wickets: text(u.wickets),
      });
    }
    setPending((rows) => rows.filter((r) => r.key !== u.key));
  }

  function tickNotOut(row, on) {
    const wasNotOut = row.dismissal_type.trim().toLowerCase() === 'not out';
    editRow(setBatting, row.key, 'not_out', on);
    if (on && !row.dismissal_type.trim()) editRow(setBatting, row.key, 'dismissal_type', 'Not Out');
    if (!on && wasNotOut) editRow(setBatting, row.key, 'dismissal_type', '');
  }

  async function close() {
    if (saving) return;
    if (dirty.current && !await confirm({ title: t('k_me_discard_q'), message: t('k_me_discard_msg'), confirmLabel: t('k_me_discard'), danger: true })) return;
    onClose();
  }

  async function save(e) {
    e.preventDefault();
    if (saving) return;
    const need = !form.opponent.trim() ? 'k_err_opponent' : !form.match_date ? 'k_err_date' : !form.result ? 'k_err_result' : '';
    if (need) { setError(t(need)); cardRef.current?.querySelector(`[name="${{ k_err_opponent: 'opponent', k_err_date: 'match_date', k_err_result: 'result' }[need]}"]`)?.focus(); return; }
    const problem = checkRows(batting, bowling);
    if (problem) {
      setError(problem.message);
      setBad(problem.bad);
      const first = [...batting, ...bowling].find((r) => problem.bad.has(r.key));
      document.getElementById(`me-${first.key}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (pending.length > 0 && !await confirm({ title: t('k_me_pending_q'), message: t('k_me_pending_msg', { n: pending.length }), confirmLabel: t('k_me_pending_ok') })) return;
    setSaving(true);
    setError('');
    try {
      await api.updateMatch(matchId, {
        opponent: form.opponent.trim(), match_date: form.match_date, venue: form.venue.trim(),
        tournament_id: form.tournament_id ? Number(form.tournament_id) : null,
        result: form.result, result_note: form.result_note.trim(),
        our_score: form.our_score.trim(), opponent_score: form.opponent_score.trim(),
      });
      await api.saveMatchStats(matchId, {
        batting: batting.map((r) => ({
          player_id: Number(r.player_id), innings_no: Number(r.innings_no), runs: number(r.runs), balls_faced: number(r.balls_faced),
          fours: number(r.fours), sixes: number(r.sixes), is_out: !r.not_out, dismissal_type: r.dismissal_type.trim(),
        })),
        bowling: bowling.map((r) => ({
          player_id: Number(r.player_id), innings_no: Number(r.innings_no), overs: number(r.overs),
          maidens: number(r.maidens), runs_conceded: number(r.runs_conceded), wickets: number(r.wickets),
        })),
      });
      toast(t('k_me_saved'), 'success');
      dirty.current = false;
      await onSaved?.();
      onClose();
    } catch (err) {
      setError(tx(err.message));
    } finally {
      setSaving(false);
    }
  }

  const playerOptions = players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>);
  const numField = (setRows, row, name, label, decimal) => (
    <label className="me-num">
      <span>{label}</span>
      <input type="text" inputMode={decimal ? 'decimal' : 'numeric'} autoComplete="off" maxLength={decimal ? 5 : 4} value={row[name]}
        onFocus={(e) => e.target.select()} onChange={(e) => editRow(setRows, row.key, name, e.target.value.replace(decimal ? /[^\d.]/g : /\D/g, ''))} />
    </label>
  );
  const rowHead = (setRows, row) => (
    <div className="me-row-top">
      <select className="me-player" value={row.player_id} aria-label={t('k_player')} onChange={(e) => editRow(setRows, row.key, 'player_id', e.target.value)}>
        <option value="">{t('k_me_pick_player')}</option>
        {playerOptions}
      </select>
      <button type="button" className="me-remove" onClick={() => dropRow(setRows, row.key)} aria-label={t('k_me_remove_row')} title={t('k_me_remove_row')}>
        <Trash2 size={17} aria-hidden="true" />
      </button>
    </div>
  );
  const inningsField = (setRows, row) => (
    <label className="me-num">
      <span>{t('k_inn')}</span>
      <select value={row.innings_no} onChange={(e) => editRow(setRows, row.key, 'innings_no', e.target.value)}>
        <option value="1">1</option>
        <option value="2">2</option>
      </select>
    </label>
  );
  const rowClass = (row) => `me-row${bad.has(row.key) ? ' bad' : ''}${fresh === row.key ? ' fresh' : ''}`;

  return (
    <div className="modal-backdrop me-backdrop">
      <div className="modal-card me-card" role="dialog" aria-modal="true" aria-labelledby="me-title" ref={cardRef}>
        <div className="modal-head">
          <h3 id="me-title">{form ? t('k_me_title', { name: form.opponent }) : t('k_me_check_fix')}</h3>
          <button className="btn btn-secondary btn-sm me-close" type="button" onClick={close}>{t('k_close')}</button>
        </div>
        {loadError ? <div className="error-text">{loadError}</div> : !form ? <SkeletonRows rows={4} /> : (
          <form onSubmit={save} noValidate>
            {pending.length > 0 && (
              <section className="me-unsaved">
                <div className="me-unsaved-head"><AlertTriangle size={18} aria-hidden="true" /><strong>{t('k_me_unsaved_title')}</strong></div>
                <p>{t('k_me_unsaved_msg')}</p>
                {pending.map((u) => (
                  <div className="me-un-row" key={u.key}>
                    <div className="me-un-text">
                      <strong>{u.name}</strong>
                      <span>
                        {u.kind === 'batting'
                          ? `${t('k_batting')}: ${t('k_saved_bat', u)}${u.not_out ? ' *' : ''}`
                          : `${t('k_bowling')}: ${t('k_saved_bowl', u)}`}
                        {` · ${t('k_inn')} ${u.innings || 1}`}
                      </span>
                    </div>
                    <div className="me-un-acts">
                      <select value="" aria-label={t('k_me_pick_player')} onChange={(e) => place(u, e.target.value)}>
                        <option value="">{t('k_me_pick_player')}</option>
                        {playerOptions}
                      </select>
                      <button type="button" className="btn btn-sm me-leave" onClick={() => setPending((rows) => rows.filter((r) => r.key !== u.key))}>{t('k_me_leave_out')}</button>
                    </div>
                  </div>
                ))}
              </section>
            )}

            <section className="me-block">
              <h4>{t('k_me_match')}</h4>
              <div className="me-fields">
                <div className="form-group">
                  <label htmlFor="me-opp">{t('k_opponent')}</label>
                  <input id="me-opp" name="opponent" value={form.opponent} maxLength={150} onChange={(e) => setField('opponent', e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="me-date">{t('k_date')}</label>
                  <input id="me-date" name="match_date" type="date" value={form.match_date} onChange={(e) => setField('match_date', e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="me-venue">{t('k_fx_ground')}</label>
                  <input id="me-venue" value={form.venue} maxLength={150} onChange={(e) => setField('venue', e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="me-tour">{t('k_tournament')}</label>
                  <select id="me-tour" value={form.tournament_id} onChange={(e) => setField('tournament_id', e.target.value)}>
                    <option value="">{t('k_friendly')}</option>
                    {tournaments.map((x) => <option key={x.id} value={x.id}>{x.name}{x.year ? ` (${x.year})` : ''}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="me-result">{t('k_result')}</label>
                  <select id="me-result" name="result" value={form.result} onChange={(e) => setField('result', e.target.value)}>
                    {!form.result && <option value="">{t('k_select')}</option>}
                    {RESULTS.map((r) => <option key={r} value={r}>{tx(r)}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="me-note">{t('k_me_result_note')}</label>
                  <input id="me-note" value={form.result_note} maxLength={200} placeholder={t('k_me_result_note_eg')} onChange={(e) => setField('result_note', e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="me-ours">{t('k_me_our_score')}</label>
                  <input id="me-ours" value={form.our_score} maxLength={50} placeholder="142-6 (20.0)" dir="ltr" onChange={(e) => setField('our_score', e.target.value)} />
                </div>
                <div className="form-group">
                  <label htmlFor="me-theirs">{t('k_me_their_score')}</label>
                  <input id="me-theirs" value={form.opponent_score} maxLength={50} placeholder="138-9 (20.0)" dir="ltr" onChange={(e) => setField('opponent_score', e.target.value)} />
                </div>
              </div>
            </section>

            <section className="me-block">
              <h4>{t('k_batting')} <span className="me-count">{batting.length}</span></h4>
              {batting.length === 0 && <p className="me-empty">{t('k_no_batting')}</p>}
              {batting.map((row) => (
                <div className={rowClass(row)} id={`me-${row.key}`} key={row.key}>
                  {rowHead(setBatting, row)}
                  <div className="me-nums">
                    {inningsField(setBatting, row)}
                    {numField(setBatting, row, 'runs', t('k_runs'))}
                    {numField(setBatting, row, 'balls_faced', t('k_balls'))}
                    {numField(setBatting, row, 'fours', t('k_fours'))}
                    {numField(setBatting, row, 'sixes', t('k_sixes'))}
                  </div>
                  <div className="me-out">
                    <label className="me-tick">
                      <input type="checkbox" checked={row.not_out} onChange={(e) => tickNotOut(row, e.target.checked)} />
                      <span>{t('k_not_out')}</span>
                    </label>
                    <input className="me-how" value={row.dismissal_type} maxLength={50} placeholder={t('k_dismissal')} aria-label={t('k_dismissal')}
                      onChange={(e) => editRow(setBatting, row.key, 'dismissal_type', e.target.value)} />
                  </div>
                </div>
              ))}
              <button type="button" className="btn btn-secondary me-add" onClick={() => addBatting()}><Plus size={16} aria-hidden="true" /> {t('k_me_add_batting')}</button>
            </section>

            <section className="me-block">
              <h4>{t('k_bowling')} <span className="me-count">{bowling.length}</span></h4>
              {bowling.length === 0 && <p className="me-empty">{t('k_no_bowling')}</p>}
              {bowling.map((row) => (
                <div className={rowClass(row)} id={`me-${row.key}`} key={row.key}>
                  {rowHead(setBowling, row)}
                  <div className="me-nums">
                    {inningsField(setBowling, row)}
                    {numField(setBowling, row, 'overs', t('k_overs'), true)}
                    {numField(setBowling, row, 'maidens', t('k_maidens'))}
                    {numField(setBowling, row, 'runs_conceded', t('k_runs'))}
                    {numField(setBowling, row, 'wickets', t('k_wickets'))}
                  </div>
                </div>
              ))}
              <button type="button" className="btn btn-secondary me-add" onClick={() => addBowling()}><Plus size={16} aria-hidden="true" /> {t('k_me_add_bowling')}</button>
            </section>

            <div className="me-foot">
              {error && <div className="error-text me-error" role="alert">{error}</div>}
              <div className="me-foot-acts">
                <button type="button" className="btn btn-secondary" onClick={close} disabled={saving}>{t('k_cancel')}</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{t(saving ? 'k_saving' : 'k_save')}</button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
