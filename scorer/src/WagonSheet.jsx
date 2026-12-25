import { useEffect, useRef } from 'react';
import { t } from './i18n';
import { pointToShot } from './wagon';
import './wagon.css';

// "Shot map" switch: this phone's choice, off until the scorer turns it on (More menu).
const KEY = 'cs_wagon';
export const wagonWanted = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setWagonWanted = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* lasts for this visit only */ } };

// The ground, seen from above: the batter in the middle, the bowler's end at the top.
// It is a picture of the real ground, so it is never mirrored for right-to-left languages.
export function Ground({ children, className = '', ...rest }) {
  return (
    <svg viewBox="-110 -110 220 220" className={`ww-ground ${className}`} direction="ltr" {...rest}>
      <circle r="100" className="ww-rope" />
      <circle r="97" className="ww-grass" />
      <circle r="46" className="ww-ring" />
      <rect x="-5" y="-34" width="10" height="40" rx="2" className="ww-pitch" />
      {children}
    </svg>
  );
}

// One tap on the ground gives the shot; Skip (or a tap outside, or Esc) gives none.
// The ball itself is already scored before this opens, so closing it any way is safe.
export default function WagonSheet({ runs, onPick }) {
  const opened = useRef(Date.now());
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onPick(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function pick(e) {
    // the second half of a double tap on the run button must not land as a shot
    if (Date.now() - opened.current < 300) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    // the drawing is 220 units wide and the rope has a radius of 100 of them
    const radius = (box.width / 220) * 100;
    const shot = pointToShot(e.clientX - (box.left + box.width / 2), e.clientY - (box.top + box.height / 2), radius);
    if (shot) onPick(shot);
  }

  return (
    <div className="modal-backdrop ww-backdrop" onClick={() => onPick(null)}>
      <div className="modal-card sc-modal ww-sheet" role="dialog" aria-modal="true" aria-labelledby="ww-title" onClick={(e) => e.stopPropagation()}>
        <div className="ww-head">
          <span className={`sc-kball ww-chip ${runs === 6 ? 'sc-six' : runs === 4 ? 'sc-four' : ''}`} dir="ltr">{runs}</span>
          <h3 id="ww-title">{t('k_sc_ww_title')}</h3>
        </div>
        <p className="ww-hint">{t('k_sc_ww_hint')}</p>
        <Ground className="ww-tap" role="img" aria-label={t('k_sc_ww_ground')} onClick={pick}>
          <circle r="100" className="ww-pulse" />
          <circle r="5" className="ww-batter" />
        </Ground>
        <button type="button" className="btn btn-secondary ww-skip" autoFocus onClick={() => onPick(null)}>{t('k_sc_ww_skip')}</button>
      </div>
    </div>
  );
}
