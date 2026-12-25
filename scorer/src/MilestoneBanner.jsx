import { useEffect } from 'react';
import { Trophy, Flame, Handshake } from 'lucide-react';
import { t } from './i18n';
import './extras.css';
import './matchday.css';

const KEY = 'cs_alerts';
export const alertsWanted = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
export const setAlertsWanted = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* lasts for this visit only */ } };

// A short double buzz, where the phone has one.
export const cheer = () => { try { navigator.vibrate?.([70, 50, 110]); } catch { /* not supported */ } };

const ICON = { bat50: Trophy, bat100: Trophy, bowl3: Flame, bowl5: Flame, hattrick: Flame, stand50: Handshake, stand100: Handshake };
const BIG = new Set(['bat100', 'bowl5', 'hattrick', 'stand100']);

// A thin line at the top edge for about three seconds (under the over-end strip when that is
// showing), never on the run buttons. It only tells; nothing has to be tapped.
export default function MilestoneBanner({ items, stamp, low, onDone }) {
  useEffect(() => {
    const id = setTimeout(onDone, 3200);
    return () => clearTimeout(id);
  }, [stamp]);

  return (
    <div className={`md-cheer ${low ? 'low' : ''} ${items.some((x) => BIG.has(x.kind)) ? 'big' : ''}`} role="status" key={stamp} onClick={onDone}>
      {items.slice(0, 3).map((x, k) => {
        const Icon = ICON[x.kind] || Trophy;
        return <div className="md-cheer-line" key={k}><Icon size={17} aria-hidden="true" /><span>{t(`k_sc_ms_${x.kind}`, x)}</span></div>;
      })}
    </div>
  );
}
