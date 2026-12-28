// Writing the answer from the sentences in brain.json: the same as backend-go/ai/write.py, without
// the parts only the website uses. See nlu.js.
import { RANKED, MIN_BALLS, has, ranked } from './boards.js';
import { BRAIN } from './nlu.js';

const rowsOf = (tables, name) => (tables[name] ? tables[name].rows.map((r) => Object.fromEntries(tables[name].columns.map((c, k) => [c, r[k]]))) : []);
const show = (v) => (typeof v === 'number' ? String(Math.floor(v * 100 + 0.5) / 100) : String(v));
const number = (v) => (typeof v === 'number' ? v : 0);
const sum = (list, key) => list.reduce((n, x) => n + number(x[key]), 0);
// the first row that no other beats; better(a, b): a beats b
const best = (list, better) => list.reduce((top, x) => (top === null || better(x, top) ? x : top), null);

export function write(meant, lang, tables, info) {
  const p = BRAIN.phrases[lang];
  const stop = { hi: '।', ur: '۔' }[lang] || '.';
  const comma = lang === 'ar' || lang === 'ur' ? '، ' : ', ';
  const say = (key, values = {}) => Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, () => show(v)), p[key]);
  const { intent, career, names } = meant;

  function ranking(topic, limit) {
    const w = ranked(tables, topic, career);
    if (!w) return [];
    const [, column, least] = RANKED[topic];
    const top = new Map();
    rowsOf(tables, w.table).forEach((r) => {
      const v = r[column];
      if (typeof v !== 'number' || (names.length && !names.includes(r.player))) return;
      if (topic === 'strike' && !names.length && number(r.balls ?? 99) < MIN_BALLS) return;
      if (!top.has(r.player) || (least ? v < top.get(r.player) : v > top.get(r.player))) top.set(r.player, v);
    });
    return [...top].sort((a, b) => (least ? a[1] - b[1] : b[1] - a[1])).slice(0, limit);
  }
  function topOf(topic, limit) {
    const ranks = ranking(topic, limit);
    if (!ranks.length) return [];
    const title = p[`n_${topic}`];
    if (ranks[0][1] === 0 && topic !== 'economy' && topic !== 'strike') return [`${title}: ${p.nobody}`];
    const first = ranks.filter(([, v]) => v === ranks[0][1]).map(([n]) => n);
    const rest = ranks.slice(first.length).filter(([, v]) => v || topic === 'economy').map(([n, v]) => `${n} ${show(v)}`).slice(0, 4);
    return [`${title}: ${first.join(comma)} (${show(ranks[0][1])})${stop}${rest.length ? ` ${say('next', { list: rest.join(comma) })}` : ''}`];
  }
  function bestBat(label) {
    const b = best(rowsOf(tables, 'batting').filter((x) => x.innings === label), (x, y) => number(x.runs) > number(y.runs) || (number(x.runs) === number(y.runs) && number(x.balls) < number(y.balls)));
    return b && number(b.runs) ? [say('batting', { name: b.player, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes })] : [];
  }
  function bestBowl(label) {
    const b = best(rowsOf(tables, 'bowling').filter((x) => x.innings === label), (x, y) => number(x.wickets) > number(y.wickets) || (number(x.wickets) === number(y.wickets) && number(x.runs) < number(y.runs)));
    return b && number(b.wickets) ? [say('bowling', { name: b.player, wkts: b.wickets, runs: b.runs, overs: b.overs })] : [];
  }
  function pair() {
    const b = best(rowsOf(tables, 'partnerships'), (x, y) => number(x.runs) > number(y.runs));
    return b && number(b.runs) ? [say('pair', { pair: b.pair, runs: b.runs, balls: b.balls })] : [];
  }
  function bigOver() {
    const o = best(rowsOf(tables, 'overs'), (x, y) => number(x.runs) > number(y.runs));
    return o && number(o.runs) ? [say('over', { no: o.over, team: o.innings, runs: o.runs, bowler: o.bowler || '-' })] : [];
  }
  const now = info?.innings.at(-1);
  const scores = () => (info ? info.innings.map((n) => say('innings', { team: n.label, runs: n.runs, wkts: n.wkts, overs: n.overs })) : []);
  function outcome() {
    if (!info) return [];
    const r = info.result;
    if (r) {
      if (r.note) return [r.note];
      if (r.type === 'win' && r.winner !== null) return [say(['runs', 'wickets', 'innings'].includes(r.by) ? `win_${r.by}` : 'win', { team: info.teams[r.winner], n: r.n })];
      return [say(r.type === 'tie' || r.type === 'draw' ? r.type : 'noresult')];
    }
    if (!info.need || !now) return [];
    const team = info.teams[now.team];
    return [info.balls_left ? say('need', { team, n: info.need, b: info.balls_left }) : say('need_runs', { team, n: info.need })];
  }
  function star(key) {
    const total = new Map();
    const why = new Map();
    const add = (name, pts, k, n) => {
      total.set(name, (total.get(name) || 0) + pts);
      if (!why.has(name)) why.set(name, [0, 0]);
      why.get(name)[k] += n;
    };
    const all = key === 'star_all' && has(tables, 'players', 'runs', 'wickets') ? rowsOf(tables, 'players') : null;
    (all || rowsOf(tables, 'batting')).forEach((b) => add(b.player, number(b.runs) + number(b.fours) + 2 * number(b.sixes), 0, number(b.runs)));
    (all || rowsOf(tables, 'bowling')).forEach((b) => add(b.player, 20 * number(b.wickets), 1, number(b.wickets)));
    const top = best([...total], (x, y) => x[1] > y[1]);
    if (!top || top[1] <= 0) return null;
    return { name: top[0], why: why.get(top[0]).map((v, k) => (v ? `${show(v)} ${p[['w_runs', 'w_wickets'][k]]}` : '')).filter(Boolean).join(comma) };
  }
  function lastLine() {
    const r = rowsOf(tables, 'matches')[0];
    return r ? [say('last', { date: r.date, a: r.team1, sa: r.score1 || '-', b: r.team2, sb: r.score2 || '-', result: r.result })] : [];
  }
  function rates() { // runs an over: [needed, now]
    if (!info || info.result || !info.need || !info.balls_left) return null;
    return [(info.need * info.bpo) / info.balls_left, now.balls ? (now.runs * info.bpo) / now.balls : 0];
  }

  function report() {
    if (!info) return lastLine();
    const s = star('star');
    return [
      ...(info.toss ? [say(info.toss.bat ? 'toss_bat' : 'toss_bowl', { team: info.teams[info.toss.winner] })] : []),
      ...scores().map((line, k) => [line, ...bestBat(info.innings[k].label), ...bestBowl(info.innings[k].label)].join(' ')),
      ...pair(), ...bigOver(), ...outcome(), ...(s ? [say('star', s)] : []),
    ];
  }
  function caption() {
    if (!info) return lastLine();
    const s = star('star');
    return [`🏏 ${info.teams[0]} vs ${info.teams[1]}`, ...info.innings.map((n) => `${n.label} ${show(n.runs)}/${show(n.wkts)} (${n.overs})`),
      ...outcome().map((x) => `${info.result ? '🏆' : '🎯'} ${x}`), ...(s ? [`⭐ ${s.name}: ${s.why}`] : []), '#Cricket'];
  }
  function predict() {
    if (!info) return [say('no_live')];
    if (info.result) return outcome();
    if (!now) return [say('too_early')];
    const r = rates();
    const out = [];
    if (info.win) out.push(say('chance', { a: info.teams[now.team], pa: info.win.chasing, b: info.teams[1 - now.team], pb: info.win.defending }));
    out.push(...outcome());
    if (r) out.push(say('rates', { r: r[0], c: r[1] }));
    else if (!info.need && info.overs && now.balls >= info.bpo) {
      const left = Math.max(0, info.overs * info.bpo - now.balls);
      const more = ((left * now.runs) / now.balls) * (1 - 0.1 * Math.floor(now.wkts / 3));
      out.push(say('projected', { team: info.teams[now.team], n: Math.floor(now.runs + more + 0.5) }));
    }
    return out.length ? out : [say('too_early')];
  }
  function tips() {
    if (!info) return [say('no_live')];
    if (info.result) return outcome();
    const out = [say('tips')];
    const r = rates();
    if (r) out.push(`- ${say('rates', { r: r[0], c: r[1] })} ${say(r[0] > r[1] ? 't_attack' : 't_calm')}`);
    const bowl = rowsOf(tables, 'bowling').filter((b) => b.innings === now?.label && typeof b.economy === 'number').sort((a, b) => a.economy - b.economy);
    if (bowl.length > 1) out.push(`- ${say('t_bowler', { name: bowl[0].player, e: bowl[0].economy })}`, `- ${say('t_target', { name: bowl.at(-1).player, e: bowl.at(-1).economy })}`);
    return [...out, `- ${say('t_extras')}`];
  }
  function player(name) {
    const mine = (table) => rowsOf(tables, table).filter((b) => b.player === name);
    const [bat, bowl, all] = [mine('batting'), mine('bowling'), mine('players')];
    return [
      ...(bat.length ? [say('p_bat', { name, runs: sum(bat, 'runs'), balls: sum(bat, 'balls'), fours: sum(bat, 'fours'), sixes: sum(bat, 'sixes') })] : []),
      ...(bowl.length ? [say('p_bowl', { name, wkts: sum(bowl, 'wickets'), runs: sum(bowl, 'runs') })] : []),
      ...all.map((x) => say('p_all', { name, m: x.matches, runs: x.runs, hs: x.highest, wkts: x.wickets })),
    ];
  }
  function compare() {
    const out = [];
    const won = new Map();
    let played = 0;
    [['runs', 'w_runs'], ['wickets', 'w_wickets'], ['strike', 'w_strike'], ['sixes', 'w_sixes']].forEach(([topic, word]) => {
      const ranks = ranking(topic, 4);
      if (ranks.length < 2) return;
      out.push(`${p[word]}: ${ranks.map(([n, v]) => `${n} ${show(v)}`).join(comma)}`);
      if (ranks[0][1] > ranks[1][1]) { won.set(ranks[0][0], (won.get(ranks[0][0]) || 0) + 1); played += 1; }
    });
    if (!out.length) return names.flatMap(player);
    const order = [...won].sort((a, b) => b[1] - a[1]);
    return [...out, order.length && (order.length === 1 || order[0][1] > order[1][1]) ? say('c_ahead', { name: order[0][0], k: order[0][1], n: played }) : say('c_level')];
  }
  function topicLines(topic) {
    if (RANKED[topic]) return topOf(topic, meant.limit);
    if (topic === 'partner') return pair();
    if (topic === 'overs') return bigOver();
    if (topic === 'teams') {
      const r = rowsOf(tables, 'teams').filter((x) => number(x.won)).sort((a, b) => b.won - a.won)[0];
      if (r) return [`${p.n_teams}: ${r.team} (${show(r.won)}/${show(r.matches)})${stop}`];
    }
    return lastLine();
  }

  let out;
  if (intent === 'hello') return [say('hello'), say('law_list')];
  if (intent === 'rule') { // a cricket Law, in our own short words
    const law = BRAIN.laws.find((x) => x.id === meant.law);
    if (!law) return [say('law_list')];
    return [(law.law ? `${say('law_head', { n: law.law })} ` : '') + law.text[lang], say('law_note')];
  }
  if (intent === null) return [say(Object.keys(tables).length ? 'unsure' : 'no_data')];
  if (intent === 'topic') out = meant.topics.flatMap(topicLines);
  else if (intent === 'player') out = names.flatMap(player);
  else if (intent === 'compare') out = compare();
  else if (intent === 'best') { const key = career || !info ? 'star_all' : 'star'; const s = star(key); out = s ? [say(key, s)] : []; }
  else if (intent === 'score') out = info ? [...scores(), ...outcome()] : lastLine();
  else if (intent === 'dashboard') {
    const head = info && !career ? [...scores(), ...outcome()] : tables.matches ? [say('played', { n: tables.matches.rows.length })] : [];
    out = [...head, ...topOf('runs', 1), ...topOf('wickets', 1)]; // a dashboard never has names: that is 'player'
  } else out = { report, caption, predict, tips }[intent]();
  return out.length ? [...new Set(out)] : [say('no_data')];
}
