import { useEffect, useState } from 'react';
import { useDialog } from './Dialog';
import { Plus, Pencil, Trash2, ListOrdered } from 'lucide-react';
import { api } from '../api';
import { SkeletonRows } from './Feedback';
import AdminPointsTable from './AdminPointsTable';
import { t, tx } from '../i18n';

const BLANK = { name: '', year: '', start_date: '', end_date: '' };

function toPayload(form) {
  return {
    name: form.name,
    year: form.year === '' ? null : Number(form.year),
    start_date: form.start_date || '',
    end_date: form.end_date || '',
  };
}

export default function AdminTournaments() {
  const { confirm, prompt: ask, toast } = useDialog();
  const [tournaments, setTournaments] = useState(null); // null = still loading
  const [form, setForm] = useState(BLANK);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [nameFilter, setNameFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [error, setError] = useState('');
  const [tableFor, setTableFor] = useState(null); // the tournament whose points table is being edited

  function load() { api.getTournaments().then(setTournaments).catch(() => setTournaments((list) => list || [])); }
  useEffect(load, []);

  function startAdd() {
    setEditingId(null);
    setForm(BLANK);
    setShowForm(true);
    setError('');
  }

  function startEdit(tr) {
    setEditingId(tr.id);
    setForm({
      name: tr.name || '',
      year: tr.year || '',
      start_date: tr.start_date || '',
      end_date: tr.end_date || '',
    });
    setShowForm(true);
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    try {
      if (editingId) await api.updateTournament(editingId, toPayload(form));
      else await api.createTournament(toPayload(form));
      setForm(BLANK);
      setEditingId(null);
      setShowForm(false);
      load();
    } catch (err) {
      setError(tx(err.message));
    }
  }

  async function handleDelete(id) {
    if (!await confirm({ title: t('k_delete_tournament_q'), message: t('k_delete_tournament_msg'), confirmLabel: t('k_delete'), danger: true })) return;
    try {
      await api.deleteTournament(id);
      setTableFor((cur) => (cur?.id === id ? null : cur));
      toast(t('k_tournament_deleted'), 'success');
    } catch (e) {
      toast(tx(e.message), 'error');
    }
    load();
  }

  const years = [...new Set((tournaments || []).map((tr) => tr.year).filter(Boolean))].sort((a, b) => b - a);
  const filtered = (tournaments || []).filter((tr) => {
    const nameOk = tr.name.toLowerCase().includes(nameFilter.trim().toLowerCase());
    const yearOk = !yearFilter || String(tr.year) === String(yearFilter);
    return nameOk && yearOk;
  });

  return (
    <div>
      <div className="filter-bar">
        <div className="form-group">
          <label>{t('k_name')}</label>
          <input placeholder={t('k_search_by_name')} value={nameFilter} onChange={(e) => setNameFilter(e.target.value)} />
        </div>
        <div className="form-group">
          <label>{t('k_year')}</label>
          <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
            <option value="">{t('k_all_years')}</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <button className="btn btn-primary btn-icon" type="button" onClick={startAdd}><Plus size={17} aria-hidden="true" /> {t('k_add')}</button>
      </div>

      {showForm && (
        <div className="card" style={{ padding: 24, marginBottom: 28 }}>
          <h3>{t(editingId ? 'k_edit_tournament' : 'k_add_tournament')}</h3>
          <form onSubmit={handleSubmit}>
            <div className="form-row">
              <div className="form-group">
                <label>{t('k_name')}</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>{t('k_year')}</label>
                <input type="number" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>{t('k_start_date')}</label>
                <input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
              </div>
              <div className="form-group">
                <label>{t('k_end_date')}</label>
                <input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} />
              </div>
            </div>
            {error && <div className="error-text">{error}</div>}
            <button className="btn btn-primary" type="submit">{t(editingId ? 'k_save' : 'k_add_tournament')}</button>
            <button type="button" className="btn btn-secondary" style={{ marginInlineStart: 8 }} onClick={() => { setShowForm(false); setEditingId(null); }}>{t('k_cancel')}</button>
          </form>
        </div>
      )}

      {tableFor && <AdminPointsTable key={tableFor.id} tournament={tableFor} onClose={() => setTableFor(null)} />}

      {tournaments === null ? <SkeletonRows rows={3} /> : filtered.length === 0 ? (
        <div className="empty-state">{t(tournaments.length === 0 ? 'k_no_tournaments' : 'k_no_tournaments_filter')}</div>
      ) : (
        <div className="tournament-grid">
          {filtered.map((tr) => (
            <div className="card tournament-card" key={tr.id} data-reveal>
              <h3>{tr.name}</h3>
              <div style={{ color: 'var(--accent-text)', fontWeight: 700, marginBottom: 8 }}>{tr.year || t('k_year_not_set')}</div>
              <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginBottom: 14 }}>
                <bdi dir="ltr">{tr.start_date || '—'} → {tr.end_date || '—'}</bdi>
              </div>
              <button className="btn btn-primary btn-sm btn-icon" style={{ marginBottom: 8 }} onClick={() => { setTableFor(tr); window.scrollTo({ top: document.querySelector('.admin-tabs')?.offsetTop || 0, behavior: 'smooth' }); }}><ListOrdered size={14} aria-hidden="true" /> {t('k_tt_title')}</button><br />
              <button className="btn btn-secondary btn-sm btn-icon" onClick={() => startEdit(tr)}><Pencil size={14} aria-hidden="true" /> {t('k_edit')}</button>{' '}
              <button className="btn btn-danger btn-sm btn-icon" onClick={() => handleDelete(tr.id)}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
