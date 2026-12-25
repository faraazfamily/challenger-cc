import { useMemo, useState } from 'react';
import { inningsLabel } from './engine';
import { matchCharts, axisTicks, oversLabel } from './charts';
import { t } from './i18n';
import './graphs.css';

// "Graphs" on the scoreboard: worm, run rate, Manhattan and partnerships, drawn as light inline
// SVG from charts.js. Same colours as the Analysis screen: the side named first is orange, the
// other blue; a side's second innings (Test) is dashed. The charts always read left to right;
// every chart has a legend, a spoken summary (aria-label) and its numbers in a small table.
export const TEAM_COLORS = ['#f59e0b', '#3bb6dc'];
const WICKET = '#dc2626';
const W = 340;
const H = 214;
const L = 32;
const R = 10;
const T = 14;
const B = 40;

// Shared frame: grid, numbers on both axes, "Overs" under the bottom one.
function Frame({ maxX, yTicks, xTicks, label, slotted = false, dark = false, children }) {
  const yMax = yTicks[yTicks.length - 1] || 1;
  const x = (v) => L + (v / (maxX || 1)) * (W - L - R);
  const y = (v) => H - B - (v / yMax) * (H - B - T);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`sc-chart gr-svg ${dark ? 'dark' : ''}`} role="img" aria-label={label}>
      {yTicks.map((v) => (
        <g key={`y${v}`}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="sc-grid gr-grid" />
          <text x={L - 5} y={y(v) + 4} textAnchor="end" className="gr-tick">{v}</text>
        </g>
      ))}
      {xTicks.map((v) => <text key={`x${v}`} x={slotted ? x(v - 0.5) : x(v)} y={H - B + 15} textAnchor="middle" className="gr-tick">{v}</text>)}
      <line x1={L} x2={W - R} y1={H - B} y2={H - B} className="sc-axis gr-axis" />
      <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" className="gr-cap">{t('k_sc_overs')}</text>
      {children({ x, y })}
    </svg>
  );
}

const xTicksFor = (maxX, from = 0) => axisTicks(maxX, 6).filter((v) => v >= from && v <= maxX);

// Lines for every innings on one chart. series: [{ key, color, dashed, points: [{x, y}], marks: [{x, y, title}] }]
export function LineChart({ series, maxX, maxY, whole = true, label, dark = false }) {
  const yTicks = axisTicks(maxY, 5, whole);
  return (
    <Frame maxX={maxX} yTicks={yTicks} xTicks={xTicksFor(maxX)} label={label} dark={dark}>
      {({ x, y }) => series.map((s, k) => (
        <g key={s.key}>
          {s.points.length > 1 && (
            <polyline className={s.dashed ? 'gr-line dashed' : 'gr-line'} pathLength={s.dashed ? undefined : 1} style={{ animationDelay: `${k * 0.18}s` }}
              fill="none" stroke={s.color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"
              points={s.points.map((p) => `${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')} />
          )}
          {s.points.length > 1 && !s.dashed && (
            <polygon className="gr-area" style={{ animationDelay: `${0.25 + k * 0.18}s` }} fill={s.color} stroke="none"
              points={`${s.points.map((p) => `${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')} ${x(s.points[s.points.length - 1].x).toFixed(1)},${H - B} ${x(s.points[0].x).toFixed(1)},${H - B}`} />
          )}
          {s.points.length === 1 && <circle className="gr-mark" cx={x(s.points[0].x)} cy={y(s.points[0].y)} r="3" fill={s.color} />}
          {s.points.length > 1 && (
            <circle className="gr-mark gr-head" style={{ animationDelay: `${0.85 + k * 0.18}s` }} cx={x(s.points[s.points.length - 1].x)} cy={y(s.points[s.points.length - 1].y)} r="3" fill={s.color} />
          )}
          {s.marks.map((p, n) => (
            <circle key={n} className="gr-mark" style={{ animationDelay: `${0.5 + k * 0.18 + n * 0.04}s` }} cx={x(p.x)} cy={y(p.y)} r="3.6"
              fill={dark ? '#12141c' : '#fff'} stroke={s.color} strokeWidth="2"><title>{p.title}</title></circle>
          ))}
        </g>
      ))}
    </Frame>
  );
}

function Legend({ items, note }) {
  return (
    <div className="sc-legend gr-legend">
      {items.map((d) => (
        <span key={d.key} className="gr-key"><i className={d.dashed ? 'dashed' : ''} style={{ background: d.color, color: d.color }} />{d.label}</span>
      ))}
      {note && <span className="sc-small">{note}</span>}
    </div>
  );
}

// The numbers behind a chart, for screen readers and for anyone who prefers a table.
function Numbers({ head, rows }) {
  return (
    <details className="gr-numbers">
      <summary>{t('k_sc_gr_table')}</summary>
      <div className="gr-scroll">
        <table className="sc-sb gr-table">
          <thead><tr>{head.map((h, k) => <th key={k} scope="col">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, n) => <td key={n} dir="ltr">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

function Manhattan({ d, color, maxOverRuns }) {
  const count = Math.max(d.overs.length, 1);
  const yTicks = axisTicks(Math.max(maxOverRuns, 6), 4);
  const best = d.overs.reduce((a, o) => (!a || o.runs > a.runs ? o : a), null);
  const label = t('k_sc_gr_bars_alt', { label: d.label, runs: best?.runs ?? 0, n: best?.no ?? 0 });
  return (
    <Frame maxX={count} yTicks={yTicks} xTicks={xTicksFor(count, 1)} slotted label={label}>
      {({ x, y }) => {
        const slot = x(1) - x(0);
        const bw = Math.max(1.5, Math.min(slot * 0.72, 22));
        return d.overs.map((o, k) => {
          const cx = x(k + 0.5);
          const top = y(o.runs);
          const delay = `${Math.min(k * 0.03, 0.9)}s`;
          return (
            <g key={o.no}>
              <rect className="gr-bar" style={{ animationDelay: delay }} x={cx - bw / 2} y={top} width={bw} height={Math.max(H - B - top, 0)} rx={Math.min(2, bw / 3)}
                fill={color} opacity={o.partial ? 0.5 : 1}><title>{t('k_sc_over_runs', { label: d.label, n: o.no, runs: o.runs })}</title></rect>
              {Array.from({ length: Math.min(o.wickets, 5) }).map((_, w) => (
                <circle key={w} className="gr-mark gr-wkt" style={{ animationDelay: `calc(${delay} + 0.35s)` }} cx={cx} cy={Math.max(top - 5 - w * 7, 4)} r={Math.max(1.6, Math.min(3, bw / 2))} fill={WICKET} />
              ))}
            </g>
          );
        });
      }}
    </Frame>
  );
}

function Partnerships({ d, color }) {
  const top = Math.max(1, ...d.partnerships.map((p) => p.runs));
  return (
    <ol className="gr-parts">
      {d.partnerships.map((p, k) => (
        <li key={k} className="gr-part" style={{ animationDelay: `${Math.min(k * 0.05, 0.6)}s` }}>
          <div className="gr-part-top">
            <span className="gr-part-names">{p.a} &amp; {p.b}{p.unbroken ? ' *' : ''}</span>
            <span className="gr-part-figs" dir="ltr"><strong>{p.runs}</strong> ({p.balls})</span>
          </div>
          <div className="gr-part-track"><span className="gr-part-bar" style={{ width: `${Math.max((p.runs / top) * 100, p.runs ? 3 : 0)}%`, background: color, animationDelay: `${Math.min(k * 0.05, 0.6)}s` }} /></div>
          <div className="gr-part-sub">{t('k_sc_gr_wkt_n', { n: p.wkt })}{p.unbroken ? ` · ${t('k_sc_gr_unbroken')}` : p.retired ? ` · ${t('k_sc_e_how_rh')}` : ''}</div>
        </li>
      ))}
    </ol>
  );
}

export default function Graphs({ match }) {
  const charts = useMemo(() => matchCharts(match), [match]);
  const [pick, setPick] = useState(null); // innings shown in the per-innings charts; null: the latest
  const inns = charts.innings.map((d) => ({ ...d, key: d.i, label: inningsLabel(match, d.i), color: TEAM_COLORS[d.team], dashed: d.nth > 1 }));
  if (!charts.hasBalls) return <div className="card sc-panel gr-empty">{t('k_sc_charts_empty')}</div>;

  const bpo = inns[0].bpo;
  const withBalls = inns.filter((d) => d.overs.length);
  const one = withBalls.find((d) => d.i === pick) || withBalls[withBalls.length - 1];
  const maxX = Math.max(1, charts.maxOvers, ...inns.map((d) => d.worm[d.worm.length - 1].x));
  const anyDashed = inns.some((d) => d.dashed);
  const overTitle = (x) => t('k_sc_e_ov', { overs: oversLabel(x, bpo) });

  const worm = inns.map((d) => ({
    ...d,
    points: d.worm.map((p) => ({ x: p.x, y: p.runs })),
    marks: d.falls.map((f) => ({ x: f.x, y: f.runs, title: t('k_sc_wicket_at', { runs: f.runs, over: overTitle(f.x) }) })),
  }));
  const rate = inns.map((d) => {
    let balls = 0;
    const points = [];
    d.overs.forEach((o) => { balls += o.balls; if (o.rate !== null) points.push({ x: balls / bpo, y: o.rate }); });
    return { ...d, points, marks: [], last: points.length ? points[points.length - 1].y : null };
  });

  const rows = Math.max(...inns.map((d) => d.overs.length));
  const cell = (d, k, fn) => (d.overs[k] ? fn(d.overs[k]) : '');
  const overRows = (fn) => Array.from({ length: rows }, (_, k) => [k + 1, ...inns.map((d) => cell(d, k, fn))]);
  const head = [t('k_sc_over'), ...inns.map((d) => d.label)];
  const scoreList = inns.map((d) => `${d.label} ${d.runs}/${d.wickets} (${d.oversText})`).join(', ');
  const rateList = rate.filter((d) => d.last !== null).map((d) => `${d.label} ${d.last.toFixed(2)}`).join(', ');
  const dashNote = anyDashed ? t('k_sc_gr_dashed') : '';

  return (
    <div className="gr-wrap">
      <section className="card gr-card">
        <h3>{t('k_sc_worm')}</h3>
        <p className="sc-small gr-sub">{t('k_sc_gr_worm_sub')}</p>
        <LineChart series={worm} maxX={maxX} maxY={Math.max(charts.maxRuns, 10)} label={t('k_sc_gr_worm_alt', { list: scoreList })} />
        <Legend items={inns} note={[t('k_sc_circles'), dashNote].filter(Boolean).join(' · ')} />
        <Numbers head={head} rows={overRows((o) => o.total)} />
      </section>

      <section className="card gr-card">
        <h3>{t('k_sc_run_rate')}</h3>
        <p className="sc-small gr-sub">{t('k_sc_gr_rate_sub')}</p>
        <LineChart series={rate} maxX={maxX} maxY={Math.max(charts.maxRate, 6)} whole={false} label={t('k_sc_gr_rate_alt', { list: rateList })} />
        <Legend items={inns} note={dashNote} />
        <Numbers head={head} rows={overRows((o) => (o.rate === null ? '-' : o.rate.toFixed(2)))} />
      </section>

      {withBalls.length > 1 && (
        <div className="gr-pick" role="group" aria-label={t('k_sc_gr_innings')}>
          {withBalls.map((d) => (
            <button key={d.key} type="button" className={d.i === one.i ? 'on' : ''} aria-pressed={d.i === one.i} onClick={() => setPick(d.i)}>
              <i style={{ background: d.color }} aria-hidden="true" />{d.label}
            </button>
          ))}
        </div>
      )}

      <section className="card gr-card" key={`m${one.i}`}>
        <h3>{t('k_sc_manhattan')}</h3>
        <p className="sc-small gr-sub">{t('k_sc_gr_bars_sub')}</p>
        <Manhattan d={one} color={one.color} maxOverRuns={charts.maxOverRuns} />
        <Legend items={[one]} note={[t('k_sc_red_dots'), one.overs.some((o) => o.partial) ? t('k_sc_gr_partial') : ''].filter(Boolean).join(' · ')} />
        <Numbers head={[t('k_sc_over'), t('k_sc_runs'), t('k_sc_gr_wickets'), t('k_sc_score')]} rows={one.overs.map((o) => [o.no, o.runs, o.wickets, o.total])} />
      </section>

      {one.partnerships.some((p) => p.runs > 0 || p.balls > 0) && (
        <section className="card gr-card" key={`p${one.i}`}>
          <h3>{t('k_sc_partnerships')}</h3>
          <p className="sc-small gr-sub">{one.label} · {t('k_sc_gr_parts_sub')}</p>
          <Partnerships d={{ ...one, partnerships: one.partnerships.filter((p) => p.runs > 0 || p.balls > 0) }} color={one.color} />
        </section>
      )}
    </div>
  );
}
