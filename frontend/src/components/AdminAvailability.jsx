import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Minus, Share2, Users } from 'lucide-react';
import { api } from '../api';
import { useDialog } from './Dialog';
import { PlayerAvatar } from './PlayerCard';
import { Counts, MatchLine, STATUS_ICON, useAvailability, useSheet } from './Availability';
import { LIST_LABEL, STATUSES, useAvailabilityCounts, whatsappList } from '../availability';
import { CLUB_NAME, useClub } from '../club';
import { copyLink, sendCard } from '../share';
import { t } from '../i18n';
import './availability.css';

// The admin's list for one fixture: set or clear any player's answer (for those who said it
// by phone) and copy the whole list as a WhatsApp message in the site's current language.
function AdminAvailabilityDialog({ match, onClose }) {
  const { toast } = useDialog();
  const club = useClub();
  const { data, failed, load, show } = useAvailability(match.id);
  const [saving, setSaving] = useState(null); // "playerId:status" while one answer is being saved
  const ref = useSheet(onClose);
  const players = data?.players || [];
  // the squad in name order here: a row must not jump away under the admin's finger
  const rows = [...players].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);

  async function set(p, status) {
    if (saving || p.status === status) return;
    setSaving(`${p.id}:${status}`);
    try {
      show(await api.adminSetAvailability(match.id, p.id, status));
    } catch (e) {
      toast(e.message, 'error'); // already in the admin's language (api.js)
      load();
    } finally {
      setSaving(null);
    }
  }

  const message = () => whatsappList({ match, teamName: club.name || CLUB_NAME, players });

  async function copy() {
    const ok = await copyLink(message()); // the helper copies any text, not only links
    toast(t(ok ? 'k_av_copied' : 'k_av_copy_fail'), ok ? 'success' : 'error');
  }

  // The phone's share sheet (WhatsApp is in it). The names travel as text, never in an address.
  async function share() {
    const outcome = await sendCard({ blob: null, text: message(), link: window.location.origin, lastTry: true });
    if (outcome !== 'shared') copy();
  }

  return createPortal(
    <div className="modal-backdrop av-backdrop" onClick={onClose}>
      <div className="modal-card av-sheet av-admin" role="dialog" aria-modal="true" aria-labelledby="av-admin-title" tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id="av-admin-title">{t('k_av_title')}</h3>
          <button className="btn btn-secondary btn-sm" type="button" onClick={onClose}>{t('k_close')}</button>
        </div>
        <MatchLine match={match} />

        {!data && failed && (
          <div className="av-fail" role="alert">
            <p>{t('k_av_load_fail')}</p>
            <button type="button" className="btn btn-primary" onClick={load}>{t('k_try_again')}</button>
          </div>
        )}
        {!data && !failed && <div className="av-loading" aria-busy="true"><span /><span /><span /></div>}
        {data && players.length === 0 && <p className="av-note">{t(data.upcoming ? 'k_av_no_squad' : 'k_av_err_played')}</p>}

        {data && players.length > 0 && (
          <>
            <Counts counts={data.counts} />
            <p className="av-hint">{t('k_av_admin_note')}</p>
            <ul className="av-rows">
              {rows.map((p, i) => (
                <li key={p.id} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                  <PlayerAvatar player={p} className="av-face" size={96} />
                  <span className="av-row-name">{p.name}</span>
                  <div className="av-seg" role="group" aria-label={p.name}>
                    {[...STATUSES, ''].map((s) => {
                      const Icon = STATUS_ICON[s] || Minus;
                      const label = t(s ? LIST_LABEL[s] : 'k_av_clear');
                      return (
                        <button key={s || 'none'} type="button" className={`${s || 'none'} ${p.status === s ? 'on' : ''}`}
                          aria-pressed={p.status === s} aria-label={t('k_av_set_name', { name: p.name, answer: label })} title={label}
                          disabled={!!saving} onClick={() => set(p, s)}>
                          <Icon size={16} aria-hidden="true" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
            <div className="av-admin-acts">
              <button type="button" className="btn btn-primary" onClick={copy}><Copy size={16} aria-hidden="true" /> {t('k_av_copy')}</button>
              {typeof navigator !== 'undefined' && navigator.share && (
                <button type="button" className="btn av-wa" onClick={share}><Share2 size={16} aria-hidden="true" /> {t('k_fx_share_short')}</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

// Admin > fixtures: "8 in, 2 maybe, 1 out, 3 no answer" under a fixture; a tap opens the list.
export default function AvailabilityLine({ match }) {
  const [open, setOpen] = useState(false);
  const counts = useAvailabilityCounts(match.id);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className="av-line" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Users size={15} aria-hidden="true" />
        <span>{counts ? t('k_av_admin_line', counts) : t('k_av_title')}</span>
      </button>
      {open && <AdminAvailabilityDialog match={match} onClose={close} />}
    </>
  );
}
