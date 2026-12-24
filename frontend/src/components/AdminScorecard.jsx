import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { t, tx, formatDate } from '../i18n';

export default function AdminScorecard() {
  const [file, setFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [tournaments, setTournaments] = useState([]);
  const [tournamentId, setTournamentId] = useState('');
  const [asked, setAsked] = useState(false);
  const [rereading, setRereading] = useState(false);
  const [reread, setReread] = useState(null);
  const [rereadError, setRereadError] = useState('');

  async function handleReread() {
    if (rereading) return;
    setRereadError('');
    setReread(null);
    setRereading(true);
    try {
      setReread(await api.rereadScorecards());
    } catch (err) {
      setRereadError(tx(err.message));
    } finally {
      setRereading(false);
    }
  }

  async function handleUpload(e) {
    e.preventDefault();
    setError('');
    setResult(null);
    if (!file) {
      setError(t('k_choose_pdf_first'));
      return;
    }
    setLoading(true);
    const fd = new FormData();
    fd.append('scorecard', file);
    try {
      setResult(await api.importScorecard(fd));
      setAsked(false);
      setTournamentId('');
      setFile(null);
    } catch (err) {
      setError(tx(err.message));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    api.getTournaments().then(setTournaments).catch(() => {});
  }, []);

  async function markFriendly() {
    setAsked(true);
  }

  async function linkTournament(e) {
    e.preventDefault();
    if (!tournamentId) {
      setError(t('k_pick_tournament'));
      return;
    }
    const chosen = tournaments.find((x) => String(x.id) === String(tournamentId));
    try {
      await api.updateMatch(result.match_id, {
        opponent: result.opponent,
        match_date: result.match_date,
        our_score: result.our_score || '',
        opponent_score: result.opponent_score || '',
        result: result.result,
        tournament_id: Number(tournamentId),
        venue: result.venue || '',
      });
      setResult({ ...result, tournament_name: chosen?.name || '' });
      setAsked(true);
    } catch (err) {
      setError(tx(err.message));
    }
  }

  // A two-innings match saves a line per innings: say which is which.
  const twoInnings = (result?.saved || []).some((row) => row.innings > 1);

  return (
    <div>
      <div className="card" style={{ padding: 24, marginBottom: 20 }}>
        <h3>{t('k_scorecard_pdf')}</h3>
        <p style={{ color: '#4b5563', marginTop: 0 }}>
          {t('k_scorecard_msg')}
        </p>
        <form onSubmit={handleUpload}>
          <div
            className={`upload-panel ${dragOver ? 'hot' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) setFile(dropped);
            }}
          >
            <div className="upload-mark">PDF</div>
            <div className="upload-copy">
              <strong>{file ? file.name : t('k_no_scorecard')}</strong>
              <p>{t('k_drop_pdf')}</p>
            </div>
            <button className="btn btn-secondary" type="button" onClick={() => fileInput.current?.click()}>{t('k_choose_pdf')}</button>
            <input ref={fileInput} type="file" accept="application/pdf" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading || !file} style={{ marginTop: 16 }}>
            {t(loading ? 'k_reading_pdf' : 'k_save_scorecard')}
          </button>
        </form>
      </div>
      {error && <div className="error-text" style={{ marginBottom: 12 }}>{error}</div>}
      {result && (
        <div className="card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>{result.our_team} {t('k_vs')} {result.opponent}</h3>
          <p><span className={`badge ${result.result === 'Won' ? 'badge-won' : result.result === 'Lost' ? 'badge-lost' : 'badge-upcoming'}`}>{tx(result.result)}</span></p>
          <p>{result.our_score || '—'} {t('k_vs')} {result.opponent_score || '—'}</p>
          <p style={{ color: '#4b5563' }}>{formatDate(result.match_date)} · {result.venue || t('k_venue_tbd')}</p>
          {result.result_note && <p style={{ color: '#4b5563' }}>{result.result_note}</p>}
          {!asked && (
            <form onSubmit={linkTournament} className="tournament-ask">
              <p>{t('k_part_of_tournament')}</p>
              <select value={tournamentId} onChange={(e) => setTournamentId(e.target.value)}>
                <option value="">{t('k_select_tournament')}</option>
                {tournaments.map((x) => <option key={x.id} value={x.id}>{x.name}{x.year ? ` (${x.year})` : ''}</option>)}
              </select>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="btn btn-primary" type="submit">{t('k_yes_tournament')}</button>
                <button className="btn btn-secondary" type="button" onClick={markFriendly}>{t('k_no_friendly')}</button>
              </div>
            </form>
          )}
          {asked && <p>{result.tournament_name ? t('k_saved_under', { name: result.tournament_name }) : t('k_saved_friendly')}</p>}
          <ul className="saved-list">
            {(result.saved || []).map((row, i) => (
              <li key={i}>
                <strong>{row.name}</strong>
                {row.kind === 'batting' ? ` — ${t('k_saved_bat', row)}${row.not_out ? ' *' : ''}` : ` — ${t('k_saved_bowl', row)}`}
                {twoInnings && ` · ${t('k_inn')} ${row.innings}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="card" style={{ padding: 24, marginTop: 20 }}>
        <h3 style={{ marginTop: 0 }}>{t('k_reread_title')}</h3>
        <p style={{ color: '#4b5563', marginTop: 0 }}>{t('k_reread_msg')}</p>
        <button className="btn btn-secondary" type="button" onClick={handleReread} disabled={rereading}>
          {t(rereading ? 'k_reread_busy' : 'k_reread_btn')}
        </button>
        {rereadError && <div className="error-text" style={{ marginTop: 12 }}>{rereadError}</div>}
        {reread && <p style={{ marginBottom: 0 }}>{t('k_reread_done', reread)}</p>}
        {reread?.skipped?.length > 0 && (
          <p style={{ color: '#4b5563', marginBottom: 0 }}>{t('k_reread_kept', { names: reread.skipped.map((m) => `${m.opponent} (${formatDate(m.match_date)})`).join(', ') })}</p>
        )}
      </div>
    </div>
  );
}
