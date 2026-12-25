import { useState } from 'react';
import { CalendarPlus, ClipboardCheck, Pencil, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useDialog } from './Dialog';
import { FixtureChip, useNow } from './NextMatch';
import { formatDay, formatTime, todayISO } from '../fixtures';
import { t, tx } from '../i18n';
import AvailabilityLine from './AdminAvailability';
import './fixtures.css';

const EMPTY = { opponent: '', match_date: '', match_time: '', venue: '', tournament_id: '' };

// Admin > Matches: the fixtures (matches still to be played). Add one, change it, delete it, or
// enter its result by hand when there is no scorecard PDF. With a PDF, the Upload Scorecard tab
// asks which fixture the scorecard belongs to.
export default function AdminFixtures({ fixtures, tournaments, onChanged, onEnterResult }) {
  const { confirm, toast } = useDialog();
  const now = useNow(60000);
  const [form, setForm] = useState(null); // null = closed
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function openNew() {
    setEditingId(null);
    setForm({ ...EMPTY, match_date: todayISO() });
    setError('');
  }

  function openEdit(m) {
    setEditingId(m.id);
    setForm({
      opponent: m.opponent || '', match_date: m.match_date || '', match_time: m.match_time || '',
      venue: m.venue || '', tournament_id: m.tournament_id ? String(m.tournament_id) : '',
    });
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving) return;
    if (!form.opponent.trim()) { setError(t('k_err_opponent')); return; }
    if (!form.match_date) { setError(t('k_err_date')); return; }
    setSaving(true);
    setError('');
    const payload = {
      opponent: form.opponent.trim(), match_date: form.match_date, match_time: form.match_time,
      venue: form.venue.trim(), tournament_id: form.tournament_id ? Number(form.tournament_id) : null,
    };
    try {
      if (editingId) await api.updateMatch(editingId, payload);
      else await api.createMatch(payload);
      toast(t(editingId ? 'k_fx_updated' : 'k_fx_added'), 'success');
      setForm(null);
      onChanged();
    } catch (err) {
      setError(tx(err.message));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(m) {
    if (!await confirm({ title: t('k_fx_delete_q', { name: m.opponent }), message: t('k_fx_delete_msg'), confirmLabel: t('k_delete'), danger: true })) return;
    try {
      await api.deleteMatch(m.id);
      toast(t('k_fx_deleted'), 'success');
    } catch (e) {
      toast(tx(e.message), 'error');
    }
    onChanged();
  }

  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });

  return (
    <div className="fx-admin">
      <div className="fx-admin-head">
        <h3>{t('k_fx_upcoming_matches')}</h3>
        <button type="button" className="btn btn-primary" onClick={openNew}><CalendarPlus size={17} aria-hidden="true" /> {t('k_fx_add')}</button>
      </div>
      {fixtures.length === 0 ? (
        <p className="fx-none">{t('k_fx_none')}</p>
      ) : (
        <div className="card fx-rows">
          {fixtures.map((m, i) => (
            <div className="fx-row" key={m.id} style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
              <div className="fx-row-main">
                <strong>{t('k_vs_name', { name: m.opponent })} <FixtureChip match={m} now={now} /></strong>
                <span>{formatDay(m, now)}{m.match_time ? ` · ${formatTime(m.match_time)}` : ''} · {m.venue || t('k_venue_tbd')}</span>
                {m.tournament_name && <span>{m.tournament_name}</span>}
                <AvailabilityLine match={m} />
              </div>
              <div className="fx-row-acts">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(m)} aria-label={t('k_edit_name', { name: m.opponent })}><Pencil size={14} aria-hidden="true" /> {t('k_edit')}</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEnterResult(m)}><ClipboardCheck size={14} aria-hidden="true" /> {t('k_fx_enter_result')}</button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(m)} aria-label={t('k_delete_name', { name: m.opponent })}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {form && (
        <div className="modal-backdrop">
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="fx-form-title" style={{ width: 'min(520px, 100%)' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 id="fx-form-title">{t(editingId ? 'k_fx_edit' : 'k_fx_add')}</h3>
              <button className="btn btn-secondary btn-sm" type="button" onClick={() => setForm(null)}>{t('k_close')}</button>
            </div>
            <form onSubmit={handleSubmit} noValidate>
              <div className="form-group">
                <label htmlFor="fx-opp">{t('k_opponent')}</label>
                <input id="fx-opp" value={form.opponent} maxLength={150} onChange={set('opponent')} autoFocus={!editingId} />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="fx-date">{t('k_date')}</label>
                  <input id="fx-date" type="date" value={form.match_date} onChange={set('match_date')} />
                </div>
                <div className="form-group">
                  <label htmlFor="fx-time">{t('k_fx_time_optional')}</label>
                  <input id="fx-time" type="time" value={form.match_time} onChange={set('match_time')} />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="fx-venue">{t('k_fx_ground')}</label>
                <input id="fx-venue" value={form.venue} maxLength={150} onChange={set('venue')} />
              </div>
              <div className="form-group">
                <label htmlFor="fx-tour">{t('k_fx_tournament_optional')}</label>
                <select id="fx-tour" value={form.tournament_id} onChange={set('tournament_id')}>
                  <option value="">{t('k_friendly')}</option>
                  {tournaments.map((x) => <option key={x.id} value={x.id}>{x.name}{x.year ? ` (${x.year})` : ''}</option>)}
                </select>
              </div>
              <p className="fx-form-note">{t('k_fx_form_note')}</p>
              {error && <div className="error-text" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
              <div className="fx-form-acts">
                <button type="button" className="btn btn-secondary" onClick={() => setForm(null)} disabled={saving}>{t('k_cancel')}</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{t(saving ? 'k_saving' : 'k_save')}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
