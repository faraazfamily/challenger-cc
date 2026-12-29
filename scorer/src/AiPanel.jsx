import { useEffect, useRef, useState } from 'react';
import { Mic, Send, Sparkles, Share2, BookmarkPlus, Trash2, LayoutDashboard, Plus, History, ArrowLeft, Archive, ArchiveRestore, MessageSquare } from 'lucide-react';
import { computeWidget, boardText, canShow } from './aiboard';
import { useListen } from './useListen';
import { t } from './i18n';
import './ai.css';

// The AI helper as a chat (see AiPanel below).
// The scorer app and the website each have a copy of this file: only P, the key prefix, differs.
const P = 'k_sc_ai_';
const w = (key, vars) => t(P + key, vars);
const MAX_SAVED = 12;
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

// Chats: [{ id, title, at, archived, msgs: [{ q, answer, title, widgets, tables? }] }], newest first.
const MAX_CHATS = 40;
const MAX_MSGS = 60;
const MAX_TOLD = 6; // earlier questions and answers sent along with a new one
const MAX_TABLES = 60000; // characters of the tables kept with one answer (the website's)
function readChats(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list.filter((c) => c && typeof c.id === 'string' && Array.isArray(c.msgs) && c.msgs.every((m) => m && Array.isArray(m.widgets))) : [];
  } catch { return []; }
}
// When the storage is full the oldest chats go first; the one being written stays.
function writeChats(key, list) {
  let keep = list.slice(0, MAX_CHATS);
  while (keep.length) {
    try { localStorage.setItem(key, JSON.stringify(keep)); return keep; } catch { if (keep.length === 1) break; keep = keep.slice(0, -1); }
  }
  return list;
}
const day = (at, lang) => { try { return new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'short' }); } catch { return ''; } };

function Toggle({ on, onChange, label }) {
  return (
    <button type="button" className="ai-switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span>{label}</span><i aria-hidden="true" />
    </button>
  );
}

// A chat with the helper: ask by voice or text, then ask more about the same thing. Every answer
// is text plus a dashboard drawn from `tables` (see aiboard.js). Chats are kept on this device:
// History opens, archives and deletes them.
// ask(body) resolves to the answer or rejects with an Error whose .why is
// 'wait' | 'busy' | 'net' | 'off'. online: false switches asking off. tables: this app's own numbers (the website gets its tables
// with each answer instead). onShare(text) opens the share sheet. saveKey: where kept boards
// live; the chats live under saveKey + '_chats'.
export default function AiPanel({ lang, tables, ideas, ask, onShare, saveKey, online = true }) {
  const chatKey = `${saveKey}_chats`;
  const [text, setText] = useState('');
  const [chats, setChats] = useState(() => readChats(chatKey));
  const [chatId, setChatId] = useState(null); // null: a new chat, saved with its first answer
  const [view, setView] = useState('chat'); // 'chat' | 'history'
  const [showArchived, setShowArchived] = useState(false);
  const [asking, setAsking] = useState(''); // the question being answered
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(() => read(saveKey));
  const [kept, setKept] = useState([]);
  const [sure, setSure] = useState(null); // the chat about to be deleted
  const running = useRef(false);
  const newest = useRef(null);
  const busy = !!asking;
  const chat = chats.find((c) => c.id === chatId) || null;
  const msgs = chat ? chat.msgs : [];

  useEffect(() => { newest.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [msgs.length, asking, chatId]);

  const put = (list) => setChats(writeChats(chatKey, list));
  function add(msg) {
    if (chat) {
      put([{ ...chat, at: Date.now(), archived: false, msgs: [...chat.msgs, msg].slice(-MAX_MSGS) }, ...chats.filter((c) => c.id !== chat.id)]);
    } else {
      const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
      put([{ id, title: msg.q.slice(0, 60), at: Date.now(), archived: false, msgs: [msg] }, ...chats]);
      setChatId(id);
    }
  }

  async function send(raw) {
    const question = String(raw).trim().slice(0, 500);
    if (!question || running.current || !online) return;
    running.current = true;
    setAsking(question); setError(''); setText('');
    const timer = setTimeout(() => setSlow(true), 7000);
    const said = msgs.filter((m) => !m.saved).slice(-MAX_TOLD); // the chat so far, so a follow-up is understood
    try {
      const got = await ask({ question, lang, previous: said.length ? { question: said.at(-1).q } : undefined, history: said.map((m) => ({ q: m.q, a: (m.answer || '').slice(0, 1200), shown: m.widgets.length > 0 })) });
      const small = got.tables && JSON.stringify(got.tables).length <= MAX_TABLES;
      add({ q: question, answer: got.answer || '', title: got.title || '', widgets: got.widgets || [], ...(small ? { tables: got.tables } : {}) });
    } catch (err) {
      setText(question);
      setError(w(`err_${['wait', 'busy', 'net'].includes(err?.why) ? err.why : 'off'}`));
    }
    clearTimeout(timer);
    running.current = false;
    setAsking(''); setSlow(false);
  }

  const mic = useListen({
    lang,
    onText: (words) => setText(words), // only written into the box: the send button sends it
    onError: (why) => setError(w({ blocked: 'mic_blocked', net: 'mic_net' }[why] || 'mic_nothing')),
  });

  function store(list) {
    setSaved(list);
    try { localStorage.setItem(saveKey, JSON.stringify(list)); return true; } catch { return false; }
  }
  function keep(m, k) {
    const board = { id: `${Date.now()}`, title: (m.title || m.q).slice(0, 60), widgets: m.widgets, ...(m.tables ? { tables: m.tables } : {}) };
    if (!store([board, ...saved].slice(0, MAX_SAVED))) { setError(w('save_failed')); return; }
    setKept((list) => [...list, `${chatId}:${k}`]);
  }
  const openBoard = (b) => { add({ q: b.title, answer: '', title: b.title, widgets: b.widgets, ...(b.tables ? { tables: b.tables } : {}), saved: true }); setView('chat'); };
  const openChat = (id) => { setChatId(id); setView('chat'); setError(''); setSure(null); };
  const newChat = () => openChat(null);
  const archive = (c, on) => { put(chats.map((x) => (x.id === c.id ? { ...x, archived: on } : x))); if (on && c.id === chatId) setChatId(null); };
  const remove = (c) => { put(chats.filter((x) => x.id !== c.id)); if (c.id === chatId) setChatId(null); setSure(null); };

  const shown = msgs.map((m) => ({ ...m, cards: cardsOf(m.widgets, m.tables || tables || {}) })); // not kept: titles follow the language
  const boards = saved.filter((b) => canShow(b.widgets, b.tables || tables || {}));
  const asked = new Set(msgs.map((m) => m.q));
  const next = ideas.map((k) => w(k)).filter((q) => !asked.has(q)).slice(0, msgs.length ? 4 : ideas.length);
  const listed = chats.filter((c) => !!c.archived === showArchived);

  if (view === 'history') {
    return (
      <div className="ai">
        <div className="ai-top">
          <button type="button" className="ai-chip" onClick={() => setView('chat')}><ArrowLeft size={17} aria-hidden="true" /> {w('back')}</button>
          <button type="button" className="ai-chip go" onClick={newChat}><Plus size={17} aria-hidden="true" /> {w('new_chat')}</button>
        </div>
        <div className="ai-hist-head">
          <h4>{w(showArchived ? 'archived_chats' : 'history')}</h4>
          <Toggle on={showArchived} onChange={(on) => { setShowArchived(on); setSure(null); }} label={w('show_archived')} />
        </div>
        {listed.length === 0 && <p className="ai-note">{w(showArchived ? 'no_archived' : 'no_chats')}</p>}
        {listed.map((c) => (
          <div className="ai-chat-row" key={c.id}>
            <button type="button" className="ai-open" onClick={() => openChat(c.id)}>
              <MessageSquare size={17} aria-hidden="true" />
              <span><bdi>{c.title}</bdi><small>{day(c.at, lang)} · {w('questions', { n: c.msgs.length })}</small></span>
            </button>
            {sure === c.id ? (
              <span className="ai-sure" role="alert">
                <b>{w('delete_sure')}</b>
                <button type="button" className="ai-chip bad" onClick={() => remove(c)}>{w('delete')}</button>
                <button type="button" className="ai-chip" onClick={() => setSure(null)}>{w('cancel')}</button>
              </span>
            ) : (
              <span className="ai-row-acts">
                <button type="button" className="ai-del ok" onClick={() => archive(c, !c.archived)} aria-label={`${w(c.archived ? 'unarchive' : 'archive')}: ${c.title}`} title={w(c.archived ? 'unarchive' : 'archive')}>{c.archived ? <ArchiveRestore size={17} aria-hidden="true" /> : <Archive size={17} aria-hidden="true" />}</button>
                <button type="button" className="ai-del" onClick={() => setSure(c.id)} aria-label={`${w('delete')}: ${c.title}`} title={w('delete')}><Trash2 size={17} aria-hidden="true" /></button>
              </span>
            )}
          </div>
        ))}
        {boards.length > 0 && (
          <section className="ai-saved">
            <h4>{w('my_boards')}</h4>
            {boards.map((b) => (
              <div key={b.id}>
                <button type="button" className="ai-open" onClick={() => openBoard(b)}><LayoutDashboard size={17} aria-hidden="true" /> <bdi>{b.title}</bdi></button>
                <button type="button" className="ai-del" onClick={() => store(saved.filter((y) => y.id !== b.id))} aria-label={w('delete_board', { name: b.title })}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
            ))}
          </section>
        )}
        <p className="ai-privacy">{w('kept_here')}</p>
      </div>
    );
  }

  return (
    <div className="ai">
      <div className="ai-top">
        <button type="button" className="ai-chip" disabled={busy} onClick={() => { setView('history'); setError(''); }}><History size={17} aria-hidden="true" /> {w('history')}{chats.length > 0 && <em>{chats.filter((c) => !c.archived).length}</em>}</button>
        <button type="button" className="ai-chip go" onClick={newChat} disabled={busy || (!chat && !text)}><Plus size={17} aria-hidden="true" /> {w('new_chat')}</button>
      </div>

      {shown.length === 0 && !busy && (
        <div className="ai-hello">
          <Sparkles size={26} aria-hidden="true" />
          <p>{w('hello')}</p>
        </div>
      )}
      {shown.map((x, k) => (
        <div className="ai-turn" key={k} ref={k === shown.length - 1 && !busy ? newest : null}>
          {!x.saved && <p className="ai-q" dir="auto">{x.q}</p>}
          <section className="ai-item">
            {(x.title || x.saved) && <h4><bdi>{x.title || x.q}</bdi></h4>}
            {x.answer && <div className="ai-answer" dir="auto">{x.answer}</div>}
            {!x.answer && x.cards.length === 0 && <p className="ai-note">{w('no_data')}</p>}
            {x.cards.length > 0 && <Board cards={x.cards} />}
            {(x.answer || x.cards.length > 0) && (
              <div className="ai-actions">
                <button type="button" onClick={() => onShare(boardText(x.answer, x.title || x.q, x.cards, column))}><Share2 size={16} aria-hidden="true" /> {w('share')}</button>
                {x.cards.length > 0 && !x.saved && <button type="button" disabled={kept.includes(`${chatId}:${k}`)} onClick={() => keep(x, k)}><BookmarkPlus size={16} aria-hidden="true" /> {w(kept.includes(`${chatId}:${k}`) ? 'saved' : 'save')}</button>}
              </div>
            )}
          </section>
        </div>
      ))}
      {busy && (
        <div className="ai-turn" ref={newest}>
          <p className="ai-q" dir="auto">{asking}</p>
          <p className="ai-busy" role="status"><Sparkles size={18} aria-hidden="true" /> {w(slow ? 'waking' : 'thinking')}</p>
        </div>
      )}
      {error && <p className="ai-error" role="alert">{error}</p>}
      {!online && <p className="ai-error" role="status">{w('offline')}</p>}

      {next.length > 0 && (
        <div className="ai-ideas" aria-label={w(msgs.length ? 'ask_next' : 'ask')}>
          {msgs.length > 0 && <span className="ai-next">{w('ask_next')}</span>}
          {next.map((q) => <button type="button" key={q} disabled={busy || !online} onClick={() => send(q)}>{q}</button>)}
        </div>
      )}
      <form className="ai-ask" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <label className="ai-label" htmlFor="ai-q">{w(msgs.length ? 'ask_more' : 'ask')}</label>
        <div className="ai-line">
          <input id="ai-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoComplete="off" enterKeyHint="send" placeholder={w(mic.on ? 'listening' : msgs.length ? 'placeholder_more' : 'placeholder')} />
          {mic.supported && (
            <button type="button" className={`ai-round ${mic.on ? 'on' : ''}`} onClick={() => { setError(''); if (mic.on) mic.stop(); else mic.start(); }} disabled={busy} aria-pressed={mic.on} aria-label={w(mic.on ? 'mic_stop' : 'mic')} title={w(mic.on ? 'mic_stop' : 'mic')}><Mic size={20} aria-hidden="true" /></button>
          )}
          <button type="submit" className="ai-round go" disabled={busy || !online || !text.trim()} aria-label={w('send')} title={w('send')}><Send size={19} aria-hidden="true" /></button>
        </div>
      </form>
      <p className="ai-privacy">{w('privacy')}</p>
    </div>
  );
}
