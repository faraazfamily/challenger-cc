import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api } from '../api';
import { t } from '../i18n';
import './livestrip.css';

// Home page, very top: "LIVE now" for each match the scorer app has put live, linking to its
// live page. Draws nothing when no match is live. Asked again every 30 seconds while the tab
// is visible, so the strip appears (and goes) without a reload.
const EVERY_MS = 30000;

export default function LiveStrip() {
  const [list, setList] = useState([]);
  useEffect(() => {
    let alive = true;
    let timer = null;
    const load = () => {
      clearTimeout(timer);
      api.getLiveMatches()
        .then((rows) => { if (alive) setList(Array.isArray(rows) ? rows : []); })
        .catch(() => {}) // the strip is an extra: no error on the home page
        .finally(() => { if (alive && document.visibilityState !== 'hidden') timer = setTimeout(load, EVERY_MS); });
    };
    const onVisible = () => { if (document.visibilityState === 'hidden') clearTimeout(timer); else load(); };
    document.addEventListener('visibilitychange', onVisible);
    load();
    return () => { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  if (list.length === 0) return null;
  return (
    <aside className="ls-strip" aria-label={t('k_live_now')}>
      <span className="ls-sweep" aria-hidden="true" />
      <div className="container">
        {list.map((m, i) => {
          const teams = Array.isArray(m.teams) ? m.teams : ['', ''];
          const scores = Array.isArray(m.scores) ? m.scores : ['', ''];
          return (
            <Link key={m.id} to={`/live/${m.id}`} className="ls-row" style={{ '--i': i }}>
              <span className="ls-badge"><i aria-hidden="true" />{t('k_live_now')}</span>
              <span className="ls-match">
                {[0, 1].map((k) => (
                  <span key={k} className={`ls-team ${m.batting === k ? 'batting' : ''}`}>
                    <span dir="auto">{teams[k]}</span>
                    {scores[k] && <strong dir="ltr">{scores[k]}{m.batting === k && m.overs ? <em> ({m.overs})</em> : null}</strong>}
                  </span>
                ))}
              </span>
              <span className="ls-go">{t('k_live_watch')} <ArrowRight size={16} aria-hidden="true" /></span>
            </Link>
          );
        })}
      </div>
    </aside>
  );
}
