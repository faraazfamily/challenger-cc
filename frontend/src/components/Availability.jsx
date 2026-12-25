import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CircleHelp, LoaderCircle, Search, UserCheck, X } from 'lucide-react';
import { api } from '../api';
import { useDialog } from './Dialog';
import { PlayerAvatar } from './PlayerCard';
import { CountUp } from '../motion';
import { formatDay, formatTime } from '../fixtures';
import {
  LIST_LABEL, MY_LABEL, STATUSES, canAnswer, forgetMe, getMe, groupAnswers, setCounts, setMe, useAvailabilityCounts,
} from '../availability';
import { t } from '../i18n';
import './availability.css';

export const STATUS_ICON = { in: Check, maybe: CircleHelp, out: X };
const SAVED = { in: 'k_av_saved_in', maybe: 'k_av_saved_maybe', out: 'k_av_saved_out' };
const SEARCH_FROM = 9; // a squad this big gets a search box above the names

// Loads one fixture's answers and keeps them fresh while its sheet is open: again every 20
// seconds and whenever the phone comes back to the page.
export function useAvailability(matchId) {
  const [data, setData] = useState(null); // null = still loading
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const seq = useRef(0); // an answer that started before a newer one never overwrites it

  const show = useCallback((next) => {
    if (!alive.current) return;
    seq.current += 1;
    setData(next);
    setFailed(false);
    setCounts(matchId, next.upcoming ? next.counts : null);
  }, [matchId]);

  const load = useCallback(() => {
    const mine = ++seq.current;
    api.getAvailability(matchId).then((next) => { if (mine === seq.current) show(next); }).catch(() => { if (alive.current) setFailed(true); });
  }, [matchId, show]);

  useEffect(() => {
    alive.current = true;
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 20000);
    const onShow = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', onShow); };
  }, [load]);

  return { data, failed, load, show };
}

// Closes on Escape, puts the keyboard inside the sheet, and gives it back on close.
export function useSheet(onClose) {
  const ref = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    ref.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, [onClose]);
  return ref;
}

// "vs Hamid" with the day, time and ground under it.
export function MatchLine({ match }) {
  return (
    <p className="av-match">
      <strong>{t('k_vs_name', { name: match.opponent })}</strong>
      <span>{formatDay(match)}{match.match_time ? ` · ${formatTime(match.match_time)}` : ''} · {match.venue || t('k_venue_tbd')}</span>
    </p>
  );
}

// Three numbers and a bar that slides to the new split whenever somebody answers.
export function Counts({ counts }) {
  const total = counts.in + counts.maybe + counts.out + counts.none;
  return (
    <div className="av-counts">
      <div className="av-tiles">
        {STATUSES.map((s) => (
          <div key={s} className={`av-tile ${s}`}>
            <strong dir="ltr"><CountUp value={counts[s]} /></strong>
            <span>{t(LIST_LABEL[s])}</span>
          </div>
        ))}
      </div>
      {total > 0 && (
        <div className="av-bar" aria-hidden="true">
          {[...STATUSES, 'none'].map((s) => <span key={s} className={s} style={{ flexGrow: counts[s] }} />)}
        </div>
      )}
    </div>
  );
}

function Group({ status, players, me }) {
  const Icon = STATUS_ICON[status];
  return (
    <section className={`av-group ${status}`}>
      <h4>
        {Icon ? <span className="av-mark"><Icon size={13} aria-hidden="true" /></span> : <span className="av-mark" />}
        {t(LIST_LABEL[status])}
        <em dir="ltr">{players.length}</em>
      </h4>
      {players.length === 0 ? (
        <p className="av-empty">{t(status === 'none' ? 'k_av_all_answered' : 'k_av_nobody')}</p>
      ) : (
        <ul className="av-people">
          {players.map((p, i) => (
            <li key={p.id} className={p.id === me ? 'me' : ''} style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
              <PlayerAvatar player={p} className="av-face" size={96} />
              <span>{p.name}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// The sheet: say who you are (once), tap an answer, and see everybody's answers below.
function AvailabilitySheet({ match, onClose }) {
  const { toast } = useDialog();
  const { data, failed, load, show } = useAvailability(match.id);
  const [me, setMeState] = useState(getMe);
  const [saving, setSaving] = useState('');
  const [q, setQ] = useState('');
  const ref = useSheet(onClose);

  const players = data?.players || [];
  const mine = players.find((p) => p.id === me) || null;
  // the remembered player left the squad: ask again
  useEffect(() => {
    if (data && data.upcoming && me && !mine) { forgetMe(); setMeState(null); }
  }, [data, me, mine]);

  const open = !!data && data.open && canAnswer(match);
  const groups = groupAnswers(players);
  const needle = q.trim().toLowerCase();
  const names = players.filter((p) => !needle || p.name.toLowerCase().includes(needle));

  function pick(p) {
    setMe(p.id);
    setMeState(p.id);
    setQ('');
  }

  function notMe() {
    forgetMe();
    setMeState(null);
  }

  async function answer(status) {
    if (saving || !mine) return;
    setSaving(status);
    try {
      show(await api.setAvailability(match.id, mine.id, status));
      toast(t(SAVED[status]), 'success');
    } catch (e) {
      toast(e.message, 'error'); // already in the visitor's language (api.js)
      load();
    } finally {
      setSaving('');
    }
  }

  return createPortal(
    <div className="modal-backdrop av-backdrop" onClick={onClose}>
      <div className="modal-card av-sheet" role="dialog" aria-modal="true" aria-labelledby="av-title" tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id="av-title">{t('k_av_title')}</h3>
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
            {!open && <p className="av-note">{t('k_av_closed')}</p>}

            {open && !mine && (
              <div className="av-pick">
                <h4>{t('k_av_pick')}</h4>
                <p className="av-hint">{t('k_av_pick_note')}</p>
                {players.length >= SEARCH_FROM && (
                  <label className="search-box av-search">
                    <Search size={16} aria-hidden="true" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('k_search_player')} aria-label={t('k_search_player')} />
                  </label>
                )}
                <div className="av-names">
                  {names.length === 0 && <p className="av-empty">{t('k_no_player_found')}</p>}
                  {names.map((p) => (
                    <button key={p.id} type="button" className={`av-name ${p.status}`} onClick={() => pick(p)}>
                      <PlayerAvatar player={p} className="av-face" size={96} />
                      <span>{p.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {open && mine && (
              <div className="av-mine">
                <div className="av-me">
                  <PlayerAvatar player={mine} className="av-face big" size={96} />
                  <div>
                    <small>{t('k_av_answering_as')}</small>
                    <strong>{mine.name}</strong>
                  </div>
                  <button type="button" className="av-notme" onClick={notMe}>{t('k_av_not_you')}</button>
                </div>
                <div className="av-answers" role="group" aria-label={t('k_av_ask')}>
                  {STATUSES.map((s) => {
                    const Icon = saving === s ? LoaderCircle : STATUS_ICON[s];
                    return (
                      <button key={s} type="button" className={`av-answer ${s} ${mine.status === s ? 'on' : ''}`}
                        aria-pressed={mine.status === s} disabled={!!saving} onClick={() => answer(s)}>
                        <Icon size={19} aria-hidden="true" className={saving === s ? 'av-spin' : ''} />
                        <span>{t(MY_LABEL[s])}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="av-hint">{t('k_av_change_note')}</p>
              </div>
            )}

            <Counts counts={data.counts} />
            {STATUSES.map((s) => <Group key={s} status={s} players={groups[s]} me={me} />)}
            <Group status="none" players={groups.none} me={me} />
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

// The button on a fixture card: "Are you coming?" with how many are in so far.
// It is shown until the match day ends (by the visitor's clock); a played match shows nothing.
export default function AvailabilityButton({ match, now, className = '' }) {
  const [open, setOpen] = useState(false);
  const counts = useAvailabilityCounts(match.id);
  const close = useCallback(() => setOpen(false), []);
  if (!canAnswer(match, now)) return null;
  return (
    <>
      <button type="button" className={`av-btn ${className}`} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <UserCheck size={18} aria-hidden="true" />
        <span>{t('k_av_ask')}</span>
        {counts && counts.in > 0 && <em key={counts.in} className="av-btn-count">{t('k_av_n_in', { n: counts.in })}</em>}
      </button>
      {open && <AvailabilitySheet match={match} onClose={close} />}
    </>
  );
}
