import { useCallback, useEffect, useRef, useState } from 'react';
import { Radio, Share2, Copy, Square } from 'lucide-react';
import { matchTitle, nextStep } from './engine';
import { liveSnapshot } from './livesnap';
import { createPusher, jobSig } from './livesync';
import { liveLink, liveRecord, saveLiveRecord, dropLiveRecord, noteSent, savedCode, forgetCode, startLive, sendJob } from './live';
import { shareMessage } from './share';
import { Sheet } from './SendDialogs';
import { useDialog } from './Dialog';
import { t } from './i18n';
import './live.css';

// Live score link for the scoring screen. useLive() keeps the website up to date in the
// background (see livesync.js: scoring never waits for the network); LiveDot is the small
// "LIVE" mark in the top bar; LiveDialog is More > "Go live" / "Live score link".
//
// state.on     this match is live from this phone
// state.net    'live' | 'retry' (no connection: the newest score is sent when it is back)
// state.note   'gone' when the website ended it (stale, removed by the admin, code switched off)
export function useLive(matchId, match) {
  const [rec, setRec] = useState(() => liveRecord(matchId));
  const [net, setNet] = useState('live');
  const [note, setNote] = useState('');
  const pusher = useRef(null);
  const recId = rec?.id ?? null;

  // one queue per live match
  useEffect(() => {
    if (!rec) return undefined;
    let closing = false;
    const p = createPusher({
      send: async (job) => {
        const outcome = await sendJob(rec, job, closing);
        if (outcome === 'ok' && job.stop) { dropLiveRecord(matchId); if (!closing) setRec(null); return 'gone'; }
        if (outcome === 'ok') noteSent(matchId, job.sig);
        return outcome;
      },
      onState: (s) => {
        if (s === 'gone') {
          const mine = liveRecord(matchId);
          if (mine && !mine.stopping) setNote('gone');
          dropLiveRecord(matchId);
          setRec(null);
          setNet('live');
        } else setNet(s);
      },
    });
    pusher.current = p;
    const kick = () => { if (document.visibilityState !== 'hidden') p.kick(); };
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', kick);
    return () => {
      window.removeEventListener('online', kick);
      document.removeEventListener('visibilitychange', kick);
      closing = true;
      p.close(); // leaving the screen: the last ball still goes out
      pusher.current = null;
    };
  }, [recId, matchId]);

  // after every ball, undo or edit: the newest snapshot joins the queue (it never blocks scoring)
  useEffect(() => {
    const p = pusher.current;
    if (!rec || !p) return;
    if (rec.stopping) { p.push({ stop: true }); return; }
    try {
      const snap = liveSnapshot(match);
      const body = JSON.stringify(snap);
      const end = snap.status === 'done';
      const sig = jobSig(body, end);
      if (sig === liveRecord(matchId)?.sig && !p.waiting()) return; // the website already has exactly this
      p.push({ body, end, sig });
    } catch { /* a snapshot that cannot be made must never disturb scoring */ }
  }, [match, recId, rec?.stopping, matchId]);

  const start = useCallback(async (code) => {
    const made = await startLive(code, match, matchId);
    setNote('');
    setNet('live');
    setRec(made);
    return made;
  }, [match, matchId]);

  const stop = useCallback(() => {
    const mine = liveRecord(matchId);
    if (!mine) { setRec(null); return; }
    const next = { ...mine, stopping: true };
    saveLiveRecord(matchId, next);
    setRec(next);
  }, [matchId]);

  return { on: !!rec && !rec.stopping, stopping: !!rec?.stopping, id: recId, net, note, clearNote: () => setNote(''), start, stop };
}

// The small mark in the top bar. It sits next to the title and takes its room from the title only.
export function LiveDot({ live, onOpen }) {
  if (!live.on) return null;
  const retry = live.net === 'retry';
  return (
    <button type="button" className={`lv-dot ${retry ? 'retry' : ''}`} onClick={onOpen}
      aria-label={t(retry ? 'k_sc_live_dot_retry' : 'k_sc_live_dot_live')} title={t(retry ? 'k_sc_live_dot_retry' : 'k_sc_live_dot_live')}>
      <i aria-hidden="true" /><span>{t('k_sc_live_badge')}</span>
    </button>
  );
}

const ERRORS = { code: 'k_sc_live_err_code', wait: 'k_sc_live_err_wait', full: 'k_sc_live_err_full', net: 'k_sc_live_err_net' };

export function LiveDialog({ live, match, onClose }) {
  const { confirm, toast } = useDialog();
  const [code, setCode] = useState('');
  const [askCode, setAskCode] = useState(false); // the club's code is optional: without it, an open link
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const done = nextStep(match).kind === 'done';
  const link = live.id ? liveLink(live.id) : '';

  async function go(e) {
    e?.preventDefault();
    if (busy) return;
    const use = askCode ? code.trim() : savedCode();
    setBusy(true);
    setError('');
    try {
      await live.start(use);
      setCode('');
      toast(t('k_sc_live_started'), 'success', 4000);
    } catch (err) {
      if (err?.why === 'code') setAskCode(true);
      setError(t(ERRORS[err?.why] || 'k_sc_live_err'));
    }
    setBusy(false);
  }

  const share = () => {
    shareMessage(`${t('k_sc_live_share_text', { title: matchTitle(match) })}\n${link}`).then((how) => { if (how === 'failed') setError(t('k_sc_share_fail')); });
  };
  async function copy() {
    try { await navigator.clipboard.writeText(link); toast(t('k_sc_live_copied'), 'success'); } catch { setError(t('k_sc_share_fail')); }
  }
  async function stop() {
    if (!(await confirm({ title: t('k_sc_live_stop_q'), message: t('k_sc_live_stop_msg'), confirmLabel: t('k_sc_live_stop'), danger: true }))) return;
    live.stop();
    toast(t('k_sc_live_stopped'), 'info');
  }

  return (
    <Sheet title={t(live.on ? 'k_sc_live_manage' : 'k_sc_live_go')} onClose={onClose}>
      <p className="sx-lead">{matchTitle(match)}</p>

      {live.on && (
        <>
          <div className={`lv-state ${live.net === 'retry' ? 'retry' : ''}`} role="status">
            <span className="lv-pulse" aria-hidden="true" />
            <span>{t(live.net === 'retry' ? 'k_sc_live_retry' : done ? 'k_sc_live_finished' : 'k_sc_live_on')}</span>
          </div>
          <a className="lv-link" href={link} target="_blank" rel="noopener noreferrer" dir="ltr">{link}</a>
          <div className="sx-actions">
            <button type="button" className="btn btn-primary btn-icon sx-tap" onClick={share}><Share2 size={17} aria-hidden="true" /> {t('k_sc_live_share')}</button>
            <button type="button" className="btn btn-secondary btn-icon sx-tap" onClick={copy}><Copy size={16} aria-hidden="true" /> {t('k_sc_live_copy')}</button>
          </div>
          <p className="sc-small lv-gap">{t('k_sc_live_one_phone')}</p>
          <button type="button" className="btn btn-danger btn-icon sx-tap lv-stop" onClick={stop}><Square size={15} aria-hidden="true" /> {t('k_sc_live_stop')}</button>
        </>
      )}

      {live.stopping && <div className="sx-making"><span className="sx-spin" aria-hidden="true" /> {t('k_sc_live_stopping')}</div>}

      {!live.on && !live.stopping && (
        <form onSubmit={go}>
          {live.note === 'gone' && <div className="sx-note warn lv-gap">{t('k_sc_live_gone')}</div>}
          <p className="sc-small lv-gap">{t('k_sc_live_about')}</p>
          <div className="sx-note lv-gap">{t('k_sc_live_sends')}</div>
          {askCode ? (
            <div className="form-group">
              <label htmlFor="lv-code">{t('k_sc_live_code')}</label>
              <input id="lv-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={64} dir="ltr"
                autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
              <p className="sc-small">{t('k_sc_live_code_hint')}</p>
            </div>
          ) : (
            <p className="sc-small lv-gap">
              {savedCode() && <>{t('k_sc_live_code_saved')}{' '}</>}
              <button type="button" className="sc-linkbtn lv-change" onClick={() => { forgetCode(); setAskCode(true); }}>{t(savedCode() ? 'k_sc_live_code_change' : 'k_sc_live_code_have')}</button>
            </p>
          )}
          {error && <div className="error-text lv-gap" role="alert">{error}</div>}
          <button type="submit" className="btn btn-primary btn-icon sx-tap" disabled={busy || (askCode && code.trim().length > 0 && code.trim().length < 6)}>
            <Radio size={17} aria-hidden="true" /> {t(busy ? 'k_sc_live_starting' : 'k_sc_live_start')}
          </button>
        </form>
      )}
      {live.on && error && <div className="error-text lv-gap" role="alert">{error}</div>}
    </Sheet>
  );
}
