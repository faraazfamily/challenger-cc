import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { api } from '../api';
import MatchEditor from './MatchEditor';
import { splitMatches, formatDay, formatTime } from '../fixtures';
import { t, tx, formatDate } from '../i18n';
import './fixtures.css';
import './matcheditor.css';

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
  const [fixtures, setFixtures] = useState([]); // matches still to be played
  const [fixtureId, setFixtureId] = useState(''); // '' = a new match (never picked for the admin)
  const [fixing, setFixing] = useState(false); // the match editor is open on the uploaded match

  const loadFixtures = () => api.getMatches().then((list) => setFixtures(splitMatches(list).upcoming)).catch(() => {});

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
    // Only when the admin chose a fixture; left out, the scorecard is saved as a new match.
    if (fixtureId && fixtures.some((f) => String(f.id) === fixtureId)) fd.append('fixture_id', fixtureId);
    try {
      const saved = await api.importScorecard(fd);
      const tournament = tournaments.find((x) => x.id === saved.tournament_id);
      setResult({ ...saved, tournament_name: tournament?.name || '' });
      setAsked(!!tournament); // a fixture that already sits in a tournament needs no question
      setTournamentId('');
      setFile(null);
      setFixtureId('');
      loadFixtures();
    } catch (err) {
      setError(tx(err.message));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    api.getTournaments().then(setTournaments).catch(() => {});
    loadFixtures();
  }, []);

  // After "Check and fix" was saved: show the match as it is now.
  async function afterFix() {
    try {
      const m = await api.getMatch(result.match_id);
      setResult((r) => ({
        ...r, opponent: m.opponent, result: m.result, result_note: m.result_note, our_score: m.our_score, opponent_score: m.opponent_score,
        match_date: m.match_date, venue: m.venue, tournament_name: m.tournament_name || '', checked: true,
        saved: [
          ...m.batting.map((b) => ({ name: b.player_name, kind: 'batting', runs: b.runs, balls: b.balls_faced, not_out: !b.is_out, innings: b.innings_no })),
          ...m.bowling.map((b) => ({ name: b.player_name, kind: 'bowling', overs: b.overs, wickets: b.wickets, innings: b.innings_no })),
        ],
      }));
      setAsked(true);
    } catch { /* the card keeps what the upload said */ }
  }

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
      // Only the tournament is sent; the server leaves every other field of the match alone.
      await api.updateMatch(result.match_id, { tournament_id: Number(tournamentId) });
      setResult({ ...result, tournament_name: chosen?.name || '' });
      setAsked(true);
    } catch (err) {
      setError(tx(err.message));
    }
  }

  // A two-innings match saves a line per innings: say which is which.
  const twoInnings = (result?.saved || []).some((row) => row.innings > 1);
  const unmatched = result?.unmatched || [];

  return (
    <div>
      <div className="card" style={{ padding: 24, marginBottom: 20 }}>
        <h3>{t('k_scorecard_pdf')}</h3>
        <p style={{ color: 'var(--text-2)', marginTop: 0 }}>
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
          {fixtures.length > 0 && (
            <fieldset className="fx-choose">
              <legend>{t('k_fx_which_match')}</legend>
              <label className={`fx-choice ${fixtureId === '' ? 'on' : ''}`}>
                <input type="radio" name="fixture" checked={fixtureId === ''} onChange={() => setFixtureId('')} />
                <span>{t('k_fx_new_match')}</span>
              </label>
              {fixtures.map((f) => (
                <label key={f.id} className={`fx-choice ${fixtureId === String(f.id) ? 'on' : ''}`}>
                  <input type="radio" name="fixture" checked={fixtureId === String(f.id)} onChange={() => setFixtureId(String(f.id))} />
                  <span>{t('k_fx_is_fixture', { name: f.opponent, date: formatDay(f) + (f.match_time ? `, ${formatTime(f.match_time)}` : '') })}</span>
                </label>
              ))}
            </fieldset>
          )}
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
          <p style={{ color: 'var(--text-2)' }}>{formatDate(result.match_date)} · {result.venue || t('k_venue_tbd')}</p>
          {result.result_note && <p style={{ color: 'var(--text-2)' }}>{result.result_note}</p>}
          {result.linked_fixture && <p style={{ color: 'var(--text-2)' }}>{t('k_fx_filled')}</p>}
          {unmatched.length > 0 && !result.checked ? (
            <div className="fix-note">
              <p>{t('k_me_unsaved_count', { count: unmatched.length })}</p>
              <button className="btn fix-btn" type="button" onClick={() => setFixing(true)}><ClipboardCheck size={17} aria-hidden="true" /> {t('k_me_check_fix')}</button>
            </div>
          ) : (
            <p><button className="btn btn-secondary fix-btn" type="button" onClick={() => setFixing(true)}><ClipboardCheck size={17} aria-hidden="true" /> {t('k_me_check_fix')}</button></p>
          )}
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
      {fixing && result && (
        <MatchEditor matchId={result.match_id} unmatched={result.checked ? [] : unmatched} onClose={() => setFixing(false)} onSaved={afterFix} />
      )}
      <div className="card" style={{ padding: 24, marginTop: 20 }}>
        <h3 style={{ marginTop: 0 }}>{t('k_reread_title')}</h3>
        <p style={{ color: 'var(--text-2)', marginTop: 0 }}>{t('k_reread_msg')}</p>
        <button className="btn btn-secondary" type="button" onClick={handleReread} disabled={rereading}>
          {t(rereading ? 'k_reread_busy' : 'k_reread_btn')}
        </button>
        {rereadError && <div className="error-text" style={{ marginTop: 12 }}>{rereadError}</div>}
        {reread && <p style={{ marginBottom: 0 }}>{t('k_reread_done', reread)}</p>}
        {reread?.skipped?.length > 0 && (
          <p style={{ color: 'var(--text-2)', marginBottom: 0 }}>{t('k_reread_kept', { names: reread.skipped.map((m) => `${m.opponent} (${formatDate(m.match_date)})`).join(', ') })}</p>
        )}
      </div>
    </div>
  );
}
