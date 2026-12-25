import { useEffect, useState } from 'react';
import { Users, RefreshCw, Languages } from 'lucide-react';
import { savedSquad, loadSquad, otherScript } from './squad';
import { API, t } from './i18n';
import { useDialog } from './Dialog';
import './extras.css';
import './matchday.css';

// One load at a time, and it carries on (and saves) even if the scorer leaves the screen or
// starts the match before the club server has woken up.
let inflight = null;
function fetchSquad() {
  if (!inflight) inflight = loadSquad(API).finally(() => { inflight = null; });
  return inflight;
}

// { squad, loading, problem, load }: the squad on this phone and the state of a load in progress.
export function useSquad() {
  const { toast } = useDialog();
  const [squad, setSquad] = useState(savedSquad);
  const [loading, setLoading] = useState(!!inflight);
  const [problem, setProblem] = useState('');

  function follow(promise) {
    let live = true;
    setLoading(true);
    setProblem('');
    promise
      .then((got) => { if (live) { setSquad(got); toast(t('k_sc_squad_done', { n: got.names.length }), 'success'); } })
      .catch((e) => { if (live) setProblem({ slow: 'k_sc_squad_slow', empty: 'k_sc_squad_empty' }[e?.code] || 'k_sc_squad_fail'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }
  // a load started earlier (the scorer went back and forth) is picked up again
  useEffect(() => (inflight ? follow(inflight) : undefined), []);

  return { squad, loading, problem, load: () => { follow(fetchSquad()); } };
}

const day = (iso) => {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '-';
  try { return d.toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return d.toLocaleDateString(); }
};

// The card in Advanced settings: one button, and what is on the phone.
export function SquadCard({ squad, loading, problem, load }) {
  return (
    <div className="card sc-panel md-squad">
      <div className="md-squad-head"><Users size={18} aria-hidden="true" /><h3>{t('k_sc_squad_title')}</h3></div>
      <p className="sc-small md-squad-about">{squad ? t('k_sc_squad_saved', { n: squad.names.length, date: day(squad.at) }) : t('k_sc_squad_about')}</p>
      <button type="button" className={`btn ${squad ? 'btn-secondary' : 'btn-primary'} btn-icon sx-tap`} onClick={load} disabled={loading}>
        {loading ? <span className="sx-spin" aria-hidden="true" /> : squad ? <RefreshCw size={16} aria-hidden="true" /> : <Users size={16} aria-hidden="true" />}
        {t(squad ? 'k_sc_squad_refresh' : 'k_sc_squad_load')}
      </button>
      {loading && <div className="sx-note" role="status">{t('k_sc_squad_waking')}</div>}
      {problem && !loading && <div className="sx-note warn" role="alert">{t(problem)}</div>}
    </div>
  );
}

// The tick list inside a team's card. taken / other: lower-case names in this team / the other one.
export function SquadTicks({ squad, taken, other, onAdd, onRemove, open }) {
  if (!squad) return null;
  return (
    <details className="md-ticks" open={open || undefined}>
      <summary>{t('k_sc_squad_pick', { n: squad.names.length })}</summary>
      <div className="md-tick-grid">
        {squad.names.map((n) => {
          const k = n.toLowerCase();
          const away = other.has(k) && !taken.has(k);
          return (
            <label key={n} className={`md-tick ${taken.has(k) ? 'on' : ''} ${away ? 'away' : ''}`}>
              <input type="checkbox" checked={taken.has(k)} disabled={away} onChange={(e) => (e.target.checked ? onAdd(n) : onRemove(n))} />
              <span>{n}{away && <em>{t('k_sc_squad_other')}</em>}</span>
            </label>
          );
        })}
      </div>
    </details>
  );
}

// "Use English letters…" under a name typed in Devanagari / Arabic / Urdu letters. Never blocks.
export function ScriptHint({ name }) {
  if (!otherScript(name)) return null;
  return <div className="md-script" role="note"><Languages size={15} aria-hidden="true" /><span>{t('k_sc_use_english')}</span></div>;
}
