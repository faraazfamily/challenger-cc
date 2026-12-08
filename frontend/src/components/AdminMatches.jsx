import { useEffect, useState } from 'react';
import { useDialog } from './Dialog';
import { Trash2 } from 'lucide-react';
import { api } from '../api';
import { SkeletonRows } from './Feedback';
import { t, tx, formatDate } from '../i18n';

export default function AdminMatches() {
  const { confirm, prompt: ask, toast } = useDialog();
  const [matches, setMatches] = useState(null); // null = still loading

  useEffect(() => {
    api.getMatches().then(setMatches).catch(() => setMatches((m) => m || []));
  }, []);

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
    api.getMatches().then(setMatches).catch(() => setMatches((m) => m || []));
  }

  async function handleDelete(m) {
    if (!await confirm({ title: t('k_delete_match_q', { name: m.opponent }), message: t('k_delete_match_msg'), confirmLabel: t('k_delete'), danger: true })) return;
    try {
      await api.deleteMatch(m.id);
      toast(t('k_match_deleted'), 'success');
    } catch (e) {
      toast(tx(e.message), 'error');
    }
    api.getMatches().then(setMatches).catch(() => setMatches((m) => m || []));
  }

  return (
    <div>
      <div className="review-note">{t('k_matches_note')}</div>
      <h3>{t('k_all_matches')}</h3>
      {matches === null ? <SkeletonRows /> : matches.length === 0 ? (
        <div className="empty-state">{t('k_no_matches_yet')}</div>
      ) : (
        <div className="card">
          <table className="admin-match-table">
            <thead><tr><th>{t('k_date')}</th><th>{t('k_opponent')}</th><th>{t('k_score')}</th><th>{t('k_result')}</th><th>{t('k_in_records')}</th><th></th></tr></thead>
            <tbody>
              {matches.map((m) => (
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
                  <td className="am-del"><button className="btn btn-danger btn-sm btn-icon" onClick={() => handleDelete(m)}><Trash2 size={14} aria-hidden="true" /> {t('k_delete')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
