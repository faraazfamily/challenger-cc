import { useEffect, useState } from 'react';
import { useDialog } from './Dialog';
import { Pencil, Trash2 } from 'lucide-react';
import { api } from '../api';
import { SkeletonRows } from './Feedback';
import AdminFixtures from './AdminFixtures';
import MatchEditor from './MatchEditor';
import { splitMatches } from '../fixtures';
import { t, tx, formatDate } from '../i18n';

export default function AdminMatches() {
  const { confirm, prompt: ask, toast } = useDialog();
  const [matches, setMatches] = useState(null); // null = still loading
  const [tournaments, setTournaments] = useState([]);
  const [editing, setEditing] = useState(null); // id of the match open in the editor

  const reload = () => api.getMatches().then(setMatches).catch(() => setMatches((m) => m || []));

  useEffect(() => {
    reload();
    api.getTournaments().then(setTournaments).catch(() => {});
  }, []);

  // Fixtures (still to be played) have their own list; the table below holds played matches.
  const { upcoming, played } = splitMatches(matches);

  async function toggleRecords(m) {
    const next = !m.in_records;
    const ok = await confirm(next
      ? { title: t('k_count_again_q'), message: t('k_count_again_msg'), confirmLabel: t('k_count_it') }
      : { title: t('k_stop_count_q'), message: t('k_stop_count_msg'), confirmLabel: t('k_stop_count'), danger: true });
    if (!ok) return;
    try {
      await api.setMatchInRecords(m.id, next);
      toast(t(next ? 'k_counted_again' : 'k_no_longer_counted'), 'success');
    } catch (e) {
      toast(tx(e.message), 'error');
    }
    reload();
  }

  async function handleDelete(m) {
    if (!await confirm({ title: t('k_delete_match_q', { name: m.opponent }), message: t('k_delete_match_msg'), confirmLabel: t('k_delete'), danger: true })) return;
    try {
      await api.deleteMatch(m.id);
      toast(t('k_match_deleted'), 'success');
    } catch (e) {
      toast(tx(e.message), 'error');
    }
    reload();
  }

  return (
    <div>
      <div className="review-note">{t('k_matches_note')}</div>
      {matches !== null && (
        <AdminFixtures fixtures={upcoming} tournaments={tournaments} onChanged={reload} onEnterResult={(m) => setEditing(m.id)} />
      )}
      <h3>{t('k_all_matches')}</h3>
      {matches === null ? <SkeletonRows /> : played.length === 0 ? (
        <div className="empty-state">{t('k_no_matches_yet')}</div>
      ) : (
        <div className="card">
          <table className="admin-match-table has-edit">
            <thead><tr><th>{t('k_date')}</th><th>{t('k_opponent')}</th><th>{t('k_score')}</th><th>{t('k_result')}</th><th>{t('k_in_records')}</th><th></th></tr></thead>
            <tbody>
              {played.map((m) => (
                <tr key={m.id} data-reveal>
                  <td className="am-date">{formatDate(m.match_date)}</td>
                  <td className="am-opp"><strong>{m.opponent}</strong></td>
                  <td className="am-score">{m.our_score || '—'} {t('k_vs')} {m.opponent_score || '—'}</td>
                  <td className="am-res"><span className={`badge ${m.result === 'Won' ? 'badge-won' : m.result === 'Lost' ? 'badge-lost' : 'badge-upcoming'}`}>{tx(m.result)}</span></td>
                  <td className="am-rec">
                    {/* switch: counted in player stats / leaderboard or not */}
                    <button type="button" role="switch" aria-checked={!!m.in_records} className={`switch ${m.in_records ? 'on' : ''}`} onClick={() => toggleRecords(m)}>
                      <span className="switch-knob" />
                      <span className="switch-label">{t(m.in_records ? 'k_counted' : 'k_not_counted')}</span>
                    </button>
                  </td>
                  <td className="am-del">
                    <div className="am-acts">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(m.id)} aria-label={t('k_edit_name', { name: m.opponent })}><Pencil size={14} aria-hidden="true" /> {t('k_edit')}</button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(m)} aria-label={t('k_delete_name', { name: m.opponent })}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <MatchEditor matchId={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}
