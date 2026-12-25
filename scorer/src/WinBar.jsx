import { useMemo, useSyncExternalStore } from 'react';
import { Percent } from 'lucide-react';
import * as E from './engine';
import { useDialog } from './Dialog';
import { t } from './i18n';
import { chaseInputs, winSplit } from './winprob';
import './voicebar.css';

// On unless switched off in the More menu (localStorage cs_winbar: '1' | '0').
const KEY = 'cs_winbar';
function saved() { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } }
let wanted = saved();
const listeners = new Set();
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const winBarWanted = () => wanted;
export function setWinBarWanted(on) {
  wanted = !!on;
  try { localStorage.setItem(KEY, wanted ? '1' : '0'); } catch { /* lasts for this visit only */ }
  listeners.forEach((l) => l());
}
export const useWinBar = () => useSyncExternalStore(subscribe, winBarWanted);

// Win chance in the chase of a limited-overs match: "Team A 64% - Team B 36%", moving with
// every ball. A thin pill that rides on the bottom edge of the score card: its slot has no
// height, so nothing on the scoring screen moves or changes size when it shows.
// Tapping it says what the figure is (an estimate, not a prediction).
export default function WinBar({ match }) {
  const on = useWinBar();
  const { toast } = useDialog();
  const input = useMemo(() => (on ? chaseInputs(match, E.summarize) : null), [match, on]);
  if (!input) return null;
  const split = winSplit(input);
  const about = t('k_sc_wp_about');
  return (
    <div className="wp-slot">
      <button type="button" className={`wp-bar ${split.decided ? 'decided' : ''}`} title={about}
        aria-label={`${t('k_sc_wp_label', { a: input.chasing, pa: split.chasing, b: input.defending, pb: split.defending })}. ${about}`}
        onClick={() => toast(about, 'info', 6000)}>
        <span className="wp-fill" style={{ width: `${split.chasing}%` }} aria-hidden="true" />
        <span className="wp-side" aria-hidden="true">
          <span className="wp-name">{input.chasing}</span>
          <bdi dir="ltr" className="wp-pct" key={split.chasing}>{split.chasing}%</bdi>
        </span>
        <span className="wp-side end" aria-hidden="true">
          <bdi dir="ltr" className="wp-pct" key={split.defending}>{split.defending}%</bdi>
          <span className="wp-name">{input.defending}</span>
        </span>
      </button>
    </div>
  );
}

// More menu row; only offered in matches that can have the bar.
export function WinBarRow({ config }) {
  const on = useWinBar();
  if ((config?.inningsPerSide || 1) !== 1 || !config?.overs) return null;
  return (
    <button type="button" className="sc-pick vb-row" role="switch" aria-checked={on} onClick={() => setWinBarWanted(!on)}>
      <span className="vb-row-name"><Percent size={17} aria-hidden="true" /><span>{t('k_sc_wp_setting')}</span></span>
      <span className={`sx-switch ${on ? 'on' : ''}`}>{t(on ? 'k_sc_on' : 'k_sc_off')}</span>
    </button>
  );
}
