import { useEffect } from 'react';
import { Share2, X } from 'lucide-react';
import { t } from './i18n';
import './extras.css';

const KEY = 'cs_over_strip';
export const stripWanted = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
export const setStripWanted = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* lasts for this visit only */ } };

// The thin "end of over" line. It floats at the very top of the screen (over the app's title
// bar), so it never sits on the run buttons and stays readable while the next bowler is picked.
// Gone by itself after 8 seconds.
export default function OverStrip({ over, sum, onShare, onClose }) {
  useEffect(() => {
    const id = setTimeout(onClose, 8000);
    return () => clearTimeout(id);
  }, [over.no, over.inn]);

  return (
    <div className="sx-strip" role="status">
      <div className="sx-strip-main">
        <div className="sx-strip-over">
          <strong>{t('k_sc_over_n', { n: over.no })}</strong>
          {over.chips.map((c, k) => <span key={k} className={`sc-kball sc-${c.t}`}>{c.label === '•' ? '0' : c.label}</span>)}
        </div>
        <div className="sx-strip-score">
          <bdi dir="ltr"><strong>{sum.runs}/{sum.wickets}</strong> <span>({sum.overs})</span></bdi>
          <span className="sx-dot">CRR {sum.crr.toFixed(2)}</span>
          {sum.need > 0 && !sum.complete && (
            <span className="sx-dot sx-need">{sum.ballsLeft === null ? t('k_sc_strip_need', { runs: sum.need }) : t('k_sc_strip_need_from', { runs: sum.need, balls: sum.ballsLeft })}</span>
          )}
        </div>
      </div>
      <button type="button" className="sx-strip-btn share" onClick={onShare} aria-label={t('k_sc_share')} title={t('k_sc_share')}><Share2 size={19} aria-hidden="true" /></button>
      <button type="button" className="sx-strip-btn" onClick={onClose} aria-label={t('k_sc_close')}><X size={19} aria-hidden="true" /></button>
    </div>
  );
}
