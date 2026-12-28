import { useRef, useState } from 'react';
import { Mic, Send, Sparkles, Share2, BookmarkPlus, Trash2, LayoutDashboard } from 'lucide-react';
import { computeWidget, boardText, canShow } from '../aiboard';
import { useListen } from '../useListen';
import { t } from '../i18n';
import './ai.css';

// Ask by voice or text; the answer is text plus a dashboard drawn from `tables` (see aiboard.js).
// The scorer app and the website each have a copy of this file: only P, the key prefix, differs.
const P = 'k_ai_';
const w = (key, vars) => t(P + key, vars);
const MAX_SAVED = 12;
const MAX_SHOWN = 6;
const COLORS = ['#4cc3e6', '#f7b23b', '#b79bff', '#5fd39a'];

const column = (c) => { const text = w(`c_${c}`); return text.startsWith('k_') ? c.replace(/_/g, ' ') : text; };
const titleOf = (x) => x.title || (x.title_key ? w(`w_${x.title_key}`) : '') || column(x.y[0] || x.table);
const seriesName = (s) => s.name || column(s.col);

function Legend({ series }) {
  if (series.length < 2) return null;
  return <div className="ai-legend">{series.map((s, k) => <span key={k}><i style={{ background: COLORS[k] }} /><bdi>{seriesName(s)}</bdi></span>)}</div>;
}

// Names or few things: bars lying down, with the number written at the end of each.
function Bars({ data }) {
  const top = Math.max(1e-9, ...data.series.flatMap((s) => s.values.map((v) => v ?? 0)));
  return (
    <div className="ai-bars">
      {data.labels.map((label, k) => (
        <div className="ai-bar-row" key={k}>
          <bdi className="ai-bar-name">{String(label ?? '-')}</bdi>
          <div className="ai-bar-set">
            {data.series.map((s, j) => (
              <div className="ai-bar" key={j}>
                <span style={{ width: `${Math.max(1.5, (Math.max(0, s.values[k] ?? 0) / top) * 100)}%`, background: COLORS[j] }} />
                <b>{s.values[k] ?? '-'}</b>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// Something along an axis (overs, dates): lines, or standing bars.
function Plot({ data, line, title }) {
  const W = 340; const H = 190; const L = 34; const B = 22; const T = 8;
  const n = data.labels.length;
  const raw = Math.max(1, ...data.series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 5000, 20000].find((s) => raw / s <= 4) || raw;
  const top = Math.ceil(raw / step) * step;
  const y = (v) => H - B - (v / top) * (H - B - T);
  const slot = (W - L - 6) / n;
  const x = (k) => L + slot * (k + 0.5);
  const every = Math.ceil(n / 8);
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const bar = Math.min(18, (slot * 0.78) / data.series.length);
  return (
    <svg className="ai-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} direction="ltr">
      {ticks.map((v) => <g key={v}><line x1={L} x2={W - 4} y1={y(v)} y2={y(v)} /><text x={L - 5} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
      {data.labels.map((l, k) => (k % every === 0 ? <text key={k} x={x(k)} y={H - 6} textAnchor="middle">{String(l ?? '').slice(0, 8)}</text> : null))}
      {data.series.map((s, j) => (line ? (
        <g key={j}>
          <polyline points={s.values.map((v, k) => (v === null ? null : `${x(k).toFixed(1)},${y(Math.max(0, v)).toFixed(1)}`)).filter(Boolean).join(' ')} style={{ stroke: COLORS[j] }} />
          {n <= 30 && s.values.map((v, k) => (v === null ? null : <circle key={k} cx={x(k)} cy={y(Math.max(0, v))} r="3" style={{ fill: COLORS[j] }}><title>{`${seriesName(s)}, ${data.labels[k]}: ${v}`}</title></circle>))}
        </g>
      ) : s.values.map((v, k) => (v ? (
        <rect key={`${j}-${k}`} x={x(k) + (j - data.series.length / 2) * bar + 0.5} width={Math.max(1, bar - 1)} y={y(Math.max(0, v))} height={Math.max(0, y(0) - y(Math.max(0, v)))} rx="2" style={{ fill: COLORS[j] }}>
          <title>{`${seriesName(s)}, ${data.labels[k]}: ${v}`}</title>
        </rect>
      ) : null))))}
    </svg>
  );
}

function Rows({ data }) {
  return (
    <div className="ai-scroll">
      <table>
        <thead><tr>{data.columns.map((c) => <th key={c}>{column(c)}</th>)}</tr></thead>
        <tbody>{data.rows.map((r, k) => <tr key={k}>{r.map((v, j) => <td key={j}><bdi>{v === null || v === '' ? '-' : String(v)}</bdi></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Board({ cards }) {
  const stats = cards.filter((c) => c.kind === 'stat');
  const rest = cards.filter((c) => c.kind !== 'stat');
  return (
    <div className="ai-board">
      {stats.length > 0 && (
        <div className="ai-stats">
          {stats.map((c, k) => <div className="ai-stat" key={k}><span>{c.title}</span><strong>{c.data.value}</strong>{c.data.who && <em><bdi>{c.data.who}</bdi></em>}</div>)}
        </div>
      )}
      {rest.map((c, k) => {
        const along = c.kind === 'line' || (c.data.labels && c.data.labels.every((l) => typeof l === 'number'));
        return (
          <figure className="ai-card" key={k}>
            <figcaption>{c.title}</figcaption>
            {c.kind === 'table' ? <Rows data={c.data} /> : (
              <>
                <Legend series={c.data.series} />
                {along ? <Plot data={c.data} line={c.kind === 'line'} title={c.title} /> : <Bars data={c.data} />}
              </>
            )}
          </figure>
        );
      })}
    </div>
  );
}

const cardsOf = (widgets, tables) => widgets.flatMap((x) => {
  const data = computeWidget(x, tables);
  return data ? [{ kind: x.kind, title: titleOf(x), data }] : [];
});

function read(key) {
  try { const list = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(list) ? list.filter((b) => b && Array.isArray(b.widgets)) : []; } catch { return []; }
}

// ask(body) resolves to the server's answer or rejects with an Error whose .why is
// 'wait' | 'busy' | 'net' | 'off'. tables: this app's own numbers (the website gets its tables
// with each answer instead). onShare(text) opens the share sheet. saveKey: where kept boards live.
export default function AiPanel({ lang, tables, ideas, ask, onShare, saveKey }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(() => read(saveKey));
  const running = useRef(false);
  const count = useRef(0);

  async function send(raw) {
    const question = String(raw).trim().slice(0, 500);
    if (!question || running.current) return;
    running.current = true;
    setBusy(true); setError('');
    const timer = setTimeout(() => setSlow(true), 7000);
    const last = items.find((x) => !x.saved);
    try {
      const got = await ask({ question, lang, previous: last ? { question: last.question, answer: last.answer.slice(0, 900), widgets: last.widgets } : undefined });
      count.current += 1;
      setItems((list) => [{ id: count.current, question, answer: got.answer || '', title: got.title || '', widgets: got.widgets || [], mode: got.mode, understood: got.understood, tables: got.tables }, ...list].slice(0, MAX_SHOWN));
      setText('');
    } catch (err) {
      setError(w(`err_${['wait', 'busy', 'net'].includes(err?.why) ? err.why : 'off'}`));
    }
    clearTimeout(timer);
    running.current = false;
    setBusy(false); setSlow(false);
  }

  const mic = useListen({
    lang,
    onText: (words, done) => { setText(words); if (done) send(words); },
    onError: (why) => setError(w(why === 'blocked' ? 'mic_blocked' : 'mic_nothing')),
  });

  function store(list) {
    setSaved(list);
    try { localStorage.setItem(saveKey, JSON.stringify(list)); return true; } catch { return false; }
  }
  function keep(item) {
    const title = (item.title || item.question).slice(0, 60);
    const board = { id: `${Date.now()}`, title, widgets: item.widgets, ...(item.tables ? { tables: item.tables } : {}) };
    if (!store([board, ...saved].slice(0, MAX_SAVED))) { setError(w('save_failed')); return; }
    setItems((list) => list.map((x) => (x.id === item.id ? { ...x, kept: true } : x)));
  }
  const open = (b) => { count.current += 1; setItems((list) => [{ id: count.current, question: b.title, answer: '', title: b.title, widgets: b.widgets, tables: b.tables, saved: true, kept: true, understood: true }, ...list].slice(0, MAX_SHOWN)); };

  const shown = items.map((x) => ({ ...x, cards: cardsOf(x.widgets, x.tables || tables || {}) })); // not kept: titles follow the language
  const boards = saved.filter((b) => canShow(b.widgets, b.tables || tables || {}));

  return (
    <div className="ai">
      <form className="ai-ask" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <label className="ai-label" htmlFor="ai-q">{w('ask')}</label>
        <div className="ai-line">
          <input id="ai-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoComplete="off" enterKeyHint="send" placeholder={w(mic.on ? 'listening' : 'placeholder')} />
          {mic.supported && (
            <button type="button" className={`ai-round ${mic.on ? 'on' : ''}`} onClick={() => { setError(''); if (mic.on) mic.stop(); else mic.start(); }} disabled={busy} aria-pressed={mic.on} aria-label={w(mic.on ? 'mic_stop' : 'mic')} title={w(mic.on ? 'mic_stop' : 'mic')}><Mic size={20} aria-hidden="true" /></button>
          )}
          <button type="submit" className="ai-round go" disabled={busy || !text.trim()} aria-label={w('send')} title={w('send')}><Send size={19} aria-hidden="true" /></button>
        </div>
      </form>
      <div className="ai-ideas">
        {ideas.map((k) => <button type="button" key={k} disabled={busy} onClick={() => send(w(k))}>{w(k)}</button>)}
      </div>
      {error && <p className="ai-error" role="alert">{error}</p>}
      {busy && <p className="ai-busy" role="status"><Sparkles size={18} aria-hidden="true" /> {w(slow ? 'waking' : 'thinking')}</p>}

      {shown.map((x) => (
        <section className="ai-item" key={x.id}>
          <h4><bdi>{x.title || x.question}</bdi></h4>
          {x.answer && <div className="ai-answer" dir="auto">{x.answer}</div>}
          {!x.answer && !x.saved && <p className="ai-note">{w(x.cards.length === 0 ? 'no_data' : x.understood ? 'basic_done' : 'basic_unsure')}</p>}
          {x.cards.length > 0 && <Board cards={x.cards} />}
          {(x.answer || x.cards.length > 0) && (
            <div className="ai-actions">
              <button type="button" onClick={() => onShare(boardText(x.answer, x.title || x.question, x.cards, column))}><Share2 size={16} aria-hidden="true" /> {w('share')}</button>
              {x.cards.length > 0 && !x.saved && <button type="button" disabled={x.kept} onClick={() => keep(x)}><BookmarkPlus size={16} aria-hidden="true" /> {w(x.kept ? 'saved' : 'save')}</button>}
            </div>
          )}
        </section>
      ))}

      {boards.length > 0 && (
        <section className="ai-saved">
          <h4>{w('my_boards')}</h4>
          {boards.map((b) => (
            <div key={b.id}>
              <button type="button" className="ai-open" onClick={() => open(b)}><LayoutDashboard size={17} aria-hidden="true" /> <bdi>{b.title}</bdi></button>
              <button type="button" className="ai-del" onClick={() => store(saved.filter((y) => y.id !== b.id))} aria-label={w('delete_board', { name: b.title })}><Trash2 size={16} aria-hidden="true" /></button>
            </div>
          ))}
        </section>
      )}
      <p className="ai-privacy">{w('privacy')}</p>
    </div>
  );
}
