// Which widgets go with what was understood: the same as backend-go/ai/boards.py (and the clean-up
// of spec.py). See nlu.js.
export const has = (tables, name, ...columns) => !!tables[name] && columns.every((c) => tables[name].columns.includes(c));
const pick = (tables, names, ...columns) => names.find((n) => has(tables, n, ...columns)) || null;
const widget = (kind, key, table, x = '', y = [], more = {}) => ({ kind, title: '', title_key: key, table, x, y, desc: true, ...more });

export const RANKED = {
  runs: ['top_runs', 'runs', false], sixes: ['sixes', 'sixes', false], fours: ['fours', 'fours', false], strike: ['strike_rate', 'strike_rate', false],
  wickets: ['top_wickets', 'wickets', false], economy: ['economy', 'economy', true], catches: ['catches', 'catches', false],
};
export const MIN_BALLS = 6;

function order(tables, topic, career) {
  const match = topic === 'wickets' || topic === 'economy' ? 'bowling' : 'batting';
  return career || ['batting', 'bowling'].some((n) => has(tables, n, 'date')) ? ['players', match] : [match, 'players'];
}

export function ranked(tables, topic, career = false, limit = 5, filters = []) {
  const [key, column, least] = RANKED[topic];
  const name = pick(tables, order(tables, topic, career), 'player', column);
  if (!name) return null;
  const where = [...filters];
  if (topic === 'strike' && has(tables, name, 'balls') && !where.some((f) => f.col === 'player')) where.push({ col: 'balls', op: 'ge', value: String(MIN_BALLS) });
  const agg = has(tables, name, 'date') ? (least ? 'min' : 'max') : 'none';
  return widget('bar', key, name, 'player', [column], { sort: column, desc: !least, limit, where, agg });
}

function stat(tables, key, names, column, agg, where = []) {
  const name = pick(tables, names, column);
  return name && widget('stat', key, name, agg === 'max' && has(tables, name, 'player') ? 'player' : '', [column], { agg, where });
}

function flow(tables) {
  if (!has(tables, 'overs')) return [];
  const same = { split: 'innings', sort: 'over', desc: false, limit: 120 };
  return [widget('line', 'run_flow', 'overs', 'over', ['total'], same), widget('bar', 'over_runs', 'overs', 'over', ['runs'], same)];
}
const partners = (tables, limit = 5) => (has(tables, 'partnerships') ? [widget('bar', 'partnerships', 'partnerships', 'pair', ['runs'], { sort: 'runs', limit })] : []);
const wins = (tables) => (has(tables, 'teams') ? [widget('bar', 'team_wins', 'teams', 'team', ['won', 'lost'], { sort: 'won', limit: 10 })] : []);
const results = (tables) => (has(tables, 'matches') ? [widget('table', 'results', 'matches', '', [], { limit: 10 })] : []);

function choose(meant, tables, oneMatch) {
  const { intent, career, limit, names } = meant;
  const who = names.length ? [{ col: 'player', op: 'in', value: names.join('|') }] : [];
  if (intent === 'topic') {
    return meant.topics.flatMap((k) => {
      if (RANKED[k]) {
        const out = [ranked(tables, k, career, limit, who)];
        if (k === 'wickets' && has(tables, 'bowling', 'innings') && !career) out.push(widget('table', 'bowling_card', 'bowling', '', ['player', 'overs', 'maidens', 'runs', 'wickets', 'economy'], { sort: 'wickets', where: who }));
        if (k === 'runs' && has(tables, 'batting', 'innings') && !career) out.push(widget('table', 'batting_card', 'batting', '', ['player', 'runs', 'balls', 'fours', 'sixes', 'strike_rate'], { sort: 'runs', limit: 11, where: who }));
        return out;
      }
      if (k === 'partner') return partners(tables, limit);
      if (k === 'overs') return flow(tables);
      if (k === 'teams') return wins(tables).length ? wins(tables) : results(tables);
      return results(tables);
    });
  }
  const bat = order(tables, 'runs', career);
  const bowl = order(tables, 'wickets', career);
  if (intent === 'player') return [stat(tables, 'total_runs', bat, 'runs', 'sum', who), stat(tables, 'total_wickets', bowl, 'wickets', 'sum', who), stat(tables, 'total_sixes', bat, 'sixes', 'sum', who)];
  if (intent === 'compare') return ['runs', 'wickets', 'strike', 'sixes'].map((k) => ranked(tables, k, career, 4, who));
  if (intent === 'report') {
    if (oneMatch.length) return [widget('bar', 'top_runs', 'batting', 'player', ['runs'], { sort: 'runs', limit: 5, where: oneMatch }), widget('bar', 'top_wickets', 'bowling', 'player', ['wickets'], { sort: 'wickets', limit: 5, where: oneMatch })];
    return [...flow(tables).slice(0, 1), ranked(tables, 'runs'), ranked(tables, 'wickets')];
  }
  if (intent === 'predict' || intent === 'score') return flow(tables).slice(0, 1);
  if (intent === 'tips') return [ranked(tables, 'economy')];
  if (intent === 'best') return [ranked(tables, 'runs', career, 3), ranked(tables, 'wickets', career, 3)];
  if (intent === 'dashboard' || intent === null) {
    const out = [
      career || !tables.batting ? stat(tables, 'best_score', ['players'], 'highest', 'max') : stat(tables, 'best_score', ['batting'], 'runs', 'max'),
      stat(tables, 'total_sixes', bat, 'sixes', 'sum'), stat(tables, 'total_wickets', bowl, 'wickets', 'sum'),
      ...(career ? [] : flow(tables)), ranked(tables, 'runs', career), ranked(tables, 'wickets', career),
    ];
    return career || !has(tables, 'overs') ? [...out, ...wins(tables), ...results(tables)] : [...out, ...partners(tables)];
  }
  return [];
}

const MAX_WIDGETS = 8;
function tidy(w, tables) { // spec.py clean_widget
  if (!w || !tables[w.table]) return null;
  const { columns, rows } = tables[w.table];
  const numeric = (c) => { const v = rows.map((r) => r[columns.indexOf(c)]).filter((x) => x !== null && x !== undefined); return v.length > 0 && v.every((x) => typeof x === 'number'); };
  const x = columns.includes(w.x) ? w.x : '';
  let y = w.y.filter((c) => columns.includes(c));
  if (w.kind !== 'table') y = y.filter(numeric);
  if (w.kind === 'bar' || w.kind === 'line') { if (!x || !y.length) return null; y = y.slice(0, 3); }
  else if (w.kind === 'stat') { if (!y.length) return null; y = y.slice(0, 1); }
  else if (!y.length) y = columns.filter((c) => c !== x);
  const split = w.split && columns.includes(w.split) ? w.split : '';
  return {
    kind: w.kind, title: '', table: w.table, x, y: y.slice(0, 10), split, where: w.where || [], sort: columns.includes(w.sort) ? w.sort : '', desc: !!w.desc,
    limit: Math.min(w.limit || 10, w.kind === 'line' || split ? 120 : 30), agg: w.agg || 'none', title_key: w.title_key,
  };
}

export const make = (meant, tables, oneMatch = []) => choose(meant, tables, oneMatch).map((w) => tidy(w, tables)).filter(Boolean).slice(0, MAX_WIDGETS);
