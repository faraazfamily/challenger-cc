import { useMemo } from 'react';
import { t } from './i18n';
import { Ground } from './WagonSheet';
import { ZONES, shotKind, shotPoint, wagonData, zoneTotals } from './wagon';
import './wagon.css';

const KINDS = [['run', 'k_sc_ww_leg_runs'], ['four', 'k_sc_ww_leg_four'], ['six', 'k_sc_ww_leg_six']];
const ZONE_DEG = 360 / ZONES;
const polar = (deg, r) => ({ x: Math.sin((deg * Math.PI) / 180) * r, y: -Math.cos((deg * Math.PI) / 180) * r });

// One wheel: a line from the batter for every shot (boundaries reach the rope), the runs made
// in each of the eight zones round the outside, and a small legend with the counts.
export function Wheel({ name, shots, big }) {
  const tot = useMemo(() => zoneTotals(shots), [shots]);
  if (!tot.shots) return null;
  const best = Math.max(...tot.zones.map((z) => z.runs));
  return (
    <figure className={`ww-fig ${big ? 'big' : ''}`}>
      <figcaption className="ww-name">{name}</figcaption>
      <Ground role="img" aria-label={t('k_sc_ww_sum', { runs: tot.runs, n: tot.shots })}>
        {Array.from({ length: ZONES }, (_, z) => {
          const p = polar(z * ZONE_DEG, 97);
          return <line key={`d${z}`} x1="0" y1="0" x2={p.x} y2={p.y} className="ww-div" />;
        })}
        {shots.map((s, k) => {
          const kind = shotKind(s.runs);
          // a four or a six went to the rope wherever the scorer tapped; a short tap still shows
          const p = shotPoint({ a: s.a, d: kind === 'run' ? Math.max(0.16, s.d) : 1 }, 97);
          return <line key={k} x1="0" y1="0" x2={p.x} y2={p.y} pathLength="1" className={`ww-line ww-${kind}`} style={{ animationDelay: `${Math.min(k, 30) * 25}ms` }} />;
        })}
        <circle r="4" className="ww-batter" />
        {tot.zones.map((z, k) => {
          if (!z.runs) return null;
          const p = polar((k + 0.5) * ZONE_DEG, 74);
          return (
            <g key={`z${k}`} className={`ww-zone ${z.runs === best ? 'best' : ''}`}>
              <circle cx={p.x} cy={p.y} r="13" />
              <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central">{z.runs}</text>
            </g>
          );
        })}
      </Ground>
      <div className="ww-legend">
        {KINDS.map(([kind, key]) => (
          <span key={kind} className="ww-key"><i className={`ww-dot ww-${kind}`} />{t(key)} <bdi dir="ltr">{tot.kinds[kind]}</bdi></span>
        ))}
      </div>
      <div className="ww-sum">{t('k_sc_ww_sum', { runs: tot.runs, n: tot.shots })}</div>
    </figure>
  );
}

// Scoreboard block for one innings: the team's wheel, then one per batter who has shots.
// Nothing at all when no shot was saved in the innings (shot map off, or an older match).
export default function WagonSection({ match, i }) {
  const hasAny = match.innings[i].events.some((e) => e.shot);
  const data = useMemo(() => (hasAny ? wagonData(match, i) : null), [match, i, hasAny]);
  if (!data || !data.all.length) return null;
  const players = match.teams[match.innings[i].team];
  const nameOf = (pid) => players.players.find((p) => p.pid === pid)?.name || '?';
  return (
    <div className="ww-block">
      <div className="ww-title">{t('k_sc_ww_heading')}</div>
      <p className="ww-note">{t('k_sc_ww_zone_note')}</p>
      <Wheel big name={players.name} shots={data.all} />
      <div className="ww-grid">
        {data.batters.map((b) => <Wheel key={b.pid} name={nameOf(b.pid)} shots={b.shots} />)}
      </div>
    </div>
  );
}
