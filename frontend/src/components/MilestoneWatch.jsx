import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Target, Zap, CircleDot, BadgeCheck, TrendingUp } from 'lucide-react';
import { api, cached } from '../api';
import { t } from '../i18n';
import './milestones.css';

const KIND_ICON = { runs: TrendingUp, wickets: CircleDot, sixes: Zap };
const KINDS = ['runs', 'wickets', 'sixes'];
const usable = (list) => (Array.isArray(list) ? list.filter((m) => KINDS.includes(m.kind)) : []);

// Home page: who is close to a round career number ("Coming up", with a bar that fills when
// it scrolls into view) and who crossed one in the latest two matches ("Just reached").
// Each line opens the player. Draws nothing at all while there is nothing to say.
export default function MilestoneWatch() {
  const [data, setData] = useState(() => cached('/api/stats/milestones'));
  useEffect(() => { api.getMilestones().then(setData).catch(() => {}); }, []);

  const upcoming = usable(data?.upcoming);
  const reached = usable(data?.reached);
  if (upcoming.length === 0 && reached.length === 0) return null;

  return (
    <section className="ms-block">
      <div className="section-head" data-reveal>
        <h2>{t('k_ms_title')}</h2>
      </div>
      <div className={`ms-cols ${upcoming.length && reached.length ? 'two' : ''}`}>
        {upcoming.length > 0 && (
          <div className="ms-panel" data-reveal>
            <h3 className="ms-sub"><Target size={16} aria-hidden="true" /> {t('k_ms_coming')}</h3>
            <ul className="ms-list">
              {upcoming.map((m, i) => {
                const Icon = KIND_ICON[m.kind];
                const share = Math.max(0, Math.min(100, Math.round((m.current / m.target) * 100)));
                return (
                  <li key={`${m.id}-${m.kind}`} style={{ '--i': i }}>
                    <Link to={`/players/${m.id}`} className="ms-line">
                      <span className="ms-icon"><Icon size={17} aria-hidden="true" /></span>
                      <span className="ms-text">{t(`k_ms_need_${m.kind}`, { name: m.name, n: m.need, target: m.target })}</span>
                      <span className="ms-num" dir="ltr" aria-hidden="true">{m.current} / {m.target}</span>
                      <span className="ms-bar" aria-hidden="true"><span className="ms-fill" style={{ '--p': `${share}%` }} /></span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {reached.length > 0 && (
          <div className="ms-panel done" data-reveal>
            <h3 className="ms-sub"><BadgeCheck size={16} aria-hidden="true" /> {t('k_ms_reached')}</h3>
            <ul className="ms-list">
              {reached.map((m, i) => (
                <li key={`${m.id}-${m.kind}`} style={{ '--i': i }}>
                  <Link to={`/players/${m.id}`} className="ms-line done">
                    <span className="ms-icon"><BadgeCheck size={17} aria-hidden="true" /></span>
                    <span className="ms-text">{t(`k_ms_done_${m.kind}`, { name: m.name, target: m.target })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
