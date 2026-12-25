import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ListOrdered, Users, Plus, Pencil, Trash2, X, SlidersHorizontal, Swords, AlertTriangle, ExternalLink, Link2, Save } from 'lucide-react';
import { useDialog } from './Dialog';
import { api } from '../api';
import { SkeletonRows } from './Feedback';
import PointsTable from './PointsTable';
import { localDay } from '../club';
import { t, tx, formatDate } from '../i18n';
import './club.css';
import './adminpointstable.css';

// Admin: everything a tournament's points table needs on top of the club's own matches.
// Other teams (with other spellings of their names), the points rules, and the games between
// two other teams. Reads GET /api/tournaments/:id/table without the cache after every change.

const SCORE_EXAMPLE = '120-4 (20.0)';
const BLANK_RESULT = { id: null, team_a: '', team_b: '', date: '', score_a: '', score_b: '', result: '' };
const numOrNull = (v) => (v === '' || v == null ? null : Number(v));

function Teams({ tid, data, run }) {
  const { confirm, prompt: ask } = useDialog();
  const [name, setName] = useState('');
  const typed = data.teams.filter((x) => !x.club && !x.implicit);
  const loose = data.teams.filter((x) => x.implicit);
  const club = data.teams.find((x) => x.club);

  async function add(e) {
    e.preventDefault();
    if (await run(() => api.ttWrite('POST', `tournaments/${tid}/teams`, { name }))) setName('');
  }
  async function rename(team) {
    const next = await ask({ title: t('k_tt_ad_rename_q', { name: team.name }), label: t('k_tt_ad_team_name'), value: team.name });
    if (next && next !== team.name) run(() => api.ttWrite('PUT', `tournament-teams/${team.id}`, { name: next }));
  }
  async function alias(team) {
    const next = await ask({ title: t('k_tt_ad_alias_q', { name: team.name }), message: t('k_tt_ad_alias_msg'), label: t('k_tt_ad_alias') });
    if (next) run(() => api.ttWrite('POST', `tournament-teams/${team.id}/aliases`, { name: next }));
  }
  async function remove(team) {
    if (!await confirm({ title: t('k_tt_ad_team_delete_q', { name: team.name }), confirmLabel: t('k_delete'), danger: true })) return;
    run(() => api.ttWrite('DELETE', `tournament-teams/${team.id}`), t('k_tt_ad_deleted'));
  }

  return (
    <div className="card cd-card" style={{ '--i': 0 }}>
      <h3><Users size={20} aria-hidden="true" />{t('k_tt_ad_teams')}</h3>
      <p className="cd-note">{t('k_tt_ad_note')}</p>
      <form onSubmit={add} className="tta-add">
        <div className="form-group">
          <label htmlFor="tta-team">{t('k_tt_ad_team_name')}</label>
          <input id="tta-team" value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} maxLength={60} dir="auto" required />
        </div>
        <button className="btn btn-primary btn-icon" type="submit" disabled={!name.trim()}><Plus size={16} aria-hidden="true" /> {t('k_tt_ad_add_team')}</button>
      </form>

      {loose.length > 0 && (
        <div className="tta-loose">
          <strong><AlertTriangle size={16} aria-hidden="true" />{t('k_tt_ad_suggest')}</strong>
          <p>{t('k_tt_ad_suggest_note')}</p>
          {loose.map((x) => (
            <div className="tta-loose-row" key={x.id}>
              <b dir="auto">{x.name}</b>
              <button type="button" className="btn btn-primary btn-sm btn-icon" onClick={() => run(() => api.ttWrite('POST', `tournaments/${tid}/teams`, { name: x.name }))}>
                <Plus size={14} aria-hidden="true" /> {t('k_tt_ad_add_team')}
              </button>
              {typed.length > 0 && (
                <select aria-label={t('k_tt_ad_same_as')} value="" onChange={(e) => { if (e.target.value) run(() => api.ttWrite('POST', `tournament-teams/${e.target.value}/aliases`, { name: x.name })); }}>
                  <option value="">{t('k_tt_ad_same_as')}</option>
                  {typed.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                </select>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="cd-list">
        {club && (
          <div className="cd-row">
            <div className="cd-row-main">
              <strong dir="auto">{club.name}</strong>
              <span><span className="cd-chip">{t('k_tt_us')}</span>{t('k_tt_ad_always')}</span>
            </div>
          </div>
        )}
        {typed.map((team, i) => (
          <div className="cd-row" key={team.id} style={{ '--i': i }}>
            <div className="cd-row-main">
              <strong dir="auto">{team.name}</strong>
              {team.aliases.length > 0 && (
                <span className="tta-aliases">
                  {team.aliases.map((a) => (
                    <span className="tta-alias" key={a.id}>
                      <Link2 size={12} aria-hidden="true" /><span dir="auto">{a.name}</span>
                      <button type="button" aria-label={t('k_tt_ad_alias_remove', { name: a.name })} title={t('k_tt_ad_alias_remove', { name: a.name })}
                        onClick={() => run(() => api.ttWrite('DELETE', `tournament-aliases/${a.id}`), t('k_tt_ad_deleted'))}><X size={13} aria-hidden="true" /></button>
                    </span>
                  ))}
                </span>
              )}
            </div>
            <div className="cd-row-acts">
              <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={() => rename(team)}><Pencil size={14} aria-hidden="true" /> {t('k_tt_ad_rename')}</button>
              <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={() => alias(team)}><Link2 size={14} aria-hidden="true" /> {t('k_tt_ad_alias')}</button>
              <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => remove(team)}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Rules({ tid, data, run }) {
  const fromData = () => ({
    win: data.rules.win, tie: data.rules.tie, no_result: data.rules.no_result, loss: data.rules.loss,
    overs: data.overs ?? '', qualify: data.qualify ?? '',
  });
  const [form, setForm] = useState(fromData);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    await run(() => api.ttWrite('PUT', `tournaments/${tid}/table-settings`, {
      win: numOrNull(form.win), tie: numOrNull(form.tie), no_result: numOrNull(form.no_result), loss: numOrNull(form.loss),
      overs: numOrNull(form.overs), qualify: numOrNull(form.qualify),
    }));
    setSaving(false);
  }
  const points = [['win', 'k_tt_ad_pts_win'], ['tie', 'k_tt_ad_pts_tie'], ['no_result', 'k_tt_ad_pts_nr'], ['loss', 'k_tt_ad_pts_loss']];
  return (
    <div className="card cd-card" style={{ '--i': 1 }}>
      <h3><SlidersHorizontal size={20} aria-hidden="true" />{t('k_tt_ad_rules')}</h3>
      <form onSubmit={save}>
        <div className="tta-grid four">
          {points.map(([key, label]) => (
            <div className="form-group" key={key}>
              <label htmlFor={`tta-${key}`}>{t(label)}</label>
              <input id={`tta-${key}`} type="number" inputMode="numeric" min="0" max="10" step="1" value={form[key]} onChange={set(key)} required dir="ltr" />
            </div>
          ))}
        </div>
        <div className="tta-grid">
          <div className="form-group">
            <label htmlFor="tta-overs">{t('k_tt_ad_overs')}</label>
            <input id="tta-overs" type="number" inputMode="numeric" min="1" max="100" step="1" value={form.overs} onChange={set('overs')} dir="ltr" />
            <p className="cd-hint">{t('k_tt_ad_overs_hint')}</p>
          </div>
          <div className="form-group">
            <label htmlFor="tta-qualify">{t('k_tt_ad_qualify')}</label>
            <input id="tta-qualify" type="number" inputMode="numeric" min="1" max="30" step="1" value={form.qualify} onChange={set('qualify')} dir="ltr" />
            <p className="cd-hint">{t('k_tt_ad_qualify_hint')}</p>
          </div>
        </div>
        <div className="cd-acts">
          <button className="btn btn-primary btn-icon" type="submit" disabled={saving}><Save size={16} aria-hidden="true" /> {t('k_save')}</button>
        </div>
      </form>
    </div>
  );
}

function Results({ tid, data, run }) {
  const { confirm } = useDialog();
  const [form, setForm] = useState({ ...BLANK_RESULT, date: localDay() });
  const [saving, setSaving] = useState(false);
  const typed = data.teams.filter((x) => !x.club && !x.implicit);
  const nameOf = (id) => typed.find((x) => String(x.id) === String(id))?.name;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const reset = () => setForm({ ...BLANK_RESULT, date: localDay() });

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    const payload = {
      team_a: Number(form.team_a) || 0, team_b: Number(form.team_b) || 0, date: form.date,
      score_a: form.score_a, score_b: form.score_b, result: form.result,
    };
    const ok = await run(() => (form.id
      ? api.ttWrite('PUT', `tournament-results/${form.id}`, payload)
      : api.ttWrite('POST', `tournaments/${tid}/results`, payload)));
    setSaving(false);
    if (ok) reset();
  }
  function edit(g) {
    setForm({ id: g.id, team_a: String(g.team_a), team_b: String(g.team_b), date: g.date, score_a: g.score_a || '', score_b: g.score_b || '', result: g.result });
    document.getElementById('tta-result-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  async function remove(g) {
    if (!await confirm({ title: t('k_tt_ad_result_delete_q'), message: `${g.name_a} ${t('k_vs')} ${g.name_b}`, confirmLabel: t('k_delete'), danger: true })) return;
    if (form.id === g.id) reset();
    run(() => api.ttWrite('DELETE', `tournament-results/${g.id}`), t('k_tt_ad_deleted'));
  }
  const outcome = (g) => (g.result === 'A' ? t('k_tt_team_won', { team: g.name_a }) : g.result === 'B' ? t('k_tt_team_won', { team: g.name_b }) : t(g.result === 'Tie' ? 'k_tied' : 'k_no_result'));
  const teamOptions = typed.map((team) => <option key={team.id} value={team.id}>{team.name}</option>);

  return (
    <div className="card cd-card" style={{ '--i': 2 }}>
      <h3><Swords size={20} aria-hidden="true" />{t('k_tt_ad_results')}</h3>
      <p className="cd-note">{t('k_tt_ad_results_note')}</p>
      {typed.length < 2 ? <p className="cd-none">{t('k_tt_ad_need_two')}</p> : (
        <form onSubmit={save} id="tta-result-form" className={`cd-sponsor-form tta-result-form ${form.id ? 'editing' : ''}`}>
          <h4>{t(form.id ? 'k_tt_ad_edit_result' : 'k_tt_ad_add_result')}</h4>
          <div className="tta-grid">
            <div className="form-group">
              <label htmlFor="tta-a">{t('k_tt_ad_team_a')}</label>
              <select id="tta-a" value={form.team_a} onChange={set('team_a')} required>
                <option value="">{t('k_tt_ad_choose')}</option>
                {teamOptions}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="tta-sa">{t('k_tt_ad_score_a')}</label>
              <input id="tta-sa" value={form.score_a} onChange={set('score_a')} maxLength={50} placeholder={SCORE_EXAMPLE} dir="ltr" autoComplete="off" />
            </div>
            <div className="form-group">
              <label htmlFor="tta-b">{t('k_tt_ad_team_b')}</label>
              <select id="tta-b" value={form.team_b} onChange={set('team_b')} required>
                <option value="">{t('k_tt_ad_choose')}</option>
                {teamOptions}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="tta-sb">{t('k_tt_ad_score_b')}</label>
              <input id="tta-sb" value={form.score_b} onChange={set('score_b')} maxLength={50} placeholder={SCORE_EXAMPLE} dir="ltr" autoComplete="off" />
            </div>
            <div className="form-group">
              <label htmlFor="tta-date">{t('k_date')}</label>
              <input id="tta-date" type="date" value={form.date} onChange={set('date')} required />
            </div>
            <div className="form-group">
              <label htmlFor="tta-res">{t('k_result')}</label>
              <select id="tta-res" value={form.result} onChange={set('result')} required>
                <option value="">{t('k_result')}</option>
                <option value="A">{nameOf(form.team_a) ? t('k_tt_team_won', { team: nameOf(form.team_a) }) : t('k_tt_ad_team_a_won')}</option>
                <option value="B">{nameOf(form.team_b) ? t('k_tt_team_won', { team: nameOf(form.team_b) }) : t('k_tt_ad_team_b_won')}</option>
                <option value="Tie">{t('k_tied')}</option>
                <option value="NR">{t('k_no_result')}</option>
              </select>
            </div>
          </div>
          <div className="cd-acts">
            {form.id && <button type="button" className="btn btn-secondary" onClick={reset}>{t('k_cancel')}</button>}
            <button className="btn btn-primary btn-icon" type="submit" disabled={saving}>
              {form.id ? <Save size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />} {t(form.id ? 'k_save' : 'k_tt_ad_add_result')}
            </button>
          </div>
        </form>
      )}

      <h4 className="tta-sub">{t('k_tt_ad_games')} <span dir="ltr">({data.games.length})</span></h4>
      {data.games.length === 0 ? <p className="cd-none">{t('k_tt_ad_no_results')}</p> : (
        <div className="cd-list">
          {data.games.map((g, i) => (
            <div className="cd-row" key={`${g.kind}-${g.id}`} style={{ '--i': Math.min(i, 10) }}>
              <div className="cd-row-main">
                <strong>
                  <span dir="auto">{g.name_a}</span> <bdi dir="ltr" className="tta-score">{g.score_a || '-'}</bdi>
                  <em> {t('k_vs')} </em>
                  <span dir="auto">{g.name_b}</span> <bdi dir="ltr" className="tta-score">{g.score_b || '-'}</bdi>
                </strong>
                <span>
                  <span className={`cd-chip ${g.result === 'A' || g.result === 'B' ? '' : 'ended'}`}>{outcome(g)}</span>
                  {formatDate(g.date)}
                  {g.kind === 'club' && <> · <Link to={`/matches/${g.match_id}`} className="tta-own">{t('k_tt_ad_from_matches')}</Link></>}
                </span>
                {g.status === 'unreadable' && <span className="tta-warn"><AlertTriangle size={14} aria-hidden="true" />{t('k_tt_ad_unread')}</span>}
              </div>
              {g.kind === 'other' && (
                <div className="cd-row-acts">
                  <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={() => edit(g)}><Pencil size={14} aria-hidden="true" /> {t('k_edit')}</button>
                  <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => remove(g)}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AdminPointsTable({ tournament, onClose }) {
  const { toast } = useDialog();
  const tid = tournament.id;
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState('');

  const load = useCallback(() => api.getTournamentTableFresh(tid)
    .then((d) => { setData(d); setFailed(''); })
    .catch((e) => setFailed(tx(e.message) || t('k_tt_load_fail'))), [tid]);
  useEffect(() => { setData(null); load(); }, [load]);

  // Runs one write, says how it went, and reads the table again. Resolves true when it worked.
  const run = useCallback(async (write, done) => {
    let ok = true;
    try {
      await write();
      toast(done || t('k_tt_ad_saved'), 'success');
    } catch (e) {
      ok = false;
      toast(tx(e.message), 'error');
    }
    await load();
    return ok;
  }, [load, toast]);

  return (
    <section className="tta" aria-label={t('k_tt_ad_for', { name: tournament.name })}>
      <div className="tta-head">
        <h3><ListOrdered size={20} aria-hidden="true" /><span dir="auto">{t('k_tt_ad_for', { name: tournament.name })}</span></h3>
        <div className="tta-head-acts">
          <Link to={`/tournaments/${tid}`} className="btn btn-ghost btn-sm btn-icon"><ExternalLink size={14} aria-hidden="true" /> {t('k_tt_ad_view')}</Link>
          <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={onClose}><X size={14} aria-hidden="true" /> {t('k_close')}</button>
        </div>
      </div>
      {!data ? (failed ? <div className="error-text" role="alert">{failed}</div> : <SkeletonRows rows={4} />) : (
        <div className="tta-stack">
          <Teams tid={tid} data={data} run={run} />
          <Rules key={`${data.rules.win}-${data.rules.tie}-${data.rules.no_result}-${data.rules.loss}-${data.overs}-${data.qualify}`} tid={tid} data={data} run={run} />
          <Results tid={tid} data={data} run={run} />
          <div className="tta-preview">
            <h4>{t('k_tt_ad_preview')}</h4>
            <PointsTable data={data} />
          </div>
        </div>
      )}
    </section>
  );
}
