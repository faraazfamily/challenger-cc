// Works out what an AI dashboard shows. A widget (made by backend-go/ai, checked in spec.py) only
// names a table, columns, filters and an order; every number comes from the tables here, so the AI
// cannot invent a score and a saved dashboard follows the match. Plain data in, plain data out.
// The scorer app and the website each have a copy of this file: keep them the same.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const low = (v) => String(v ?? '').trim().toLowerCase();

function passes(cell, op, value) {
  if (op === 'in') return String(value).split('|').some((v) => low(v) === low(cell));
  if (op === 'contains') return low(cell).includes(low(value));
  const n = Number(value);
  const [a, b] = isNum(cell) && String(value).trim() !== '' && Number.isFinite(n) ? [cell, n] : [low(cell), low(value)];
  switch (op) {
    case 'eq': return a === b;
    case 'ne': return a !== b;
    case 'gt': return a > b;
    case 'ge': return a >= b;
    case 'lt': return a < b;
    case 'le': return a <= b;
    default: return false;
  }
}

// Numbers before texts, blanks last whichever way the list runs.
function compare(a, b, desc) {
  const blankA = a === null || a === undefined || a === '';
  const blankB = b === null || b === undefined || b === '';
  if (blankA || blankB) return blankA - blankB;
  const by = isNum(a) && isNum(b) ? a - b : String(a).localeCompare(String(b));
  return desc ? -by : by;
}

function fold(values, agg) {
  if (agg === 'count') return values.length;
  const nums = values.filter(isNum);
  if (!nums.length) return null;
  if (agg === 'max') return Math.max(...nums);
  if (agg === 'min') return Math.min(...nums);
  const sum = nums.reduce((x, y) => x + y, 0);
  return agg === 'avg' ? sum / nums.length : sum;
}

export const round = (v) => (isNum(v) ? Math.round(v * 100) / 100 : v);

// The rows of a widget as objects, filtered; null when the table or a column is not here (a saved
// match dashboard opened where there is no match).
function rowsOf(w, tables) {
  const table = tables?.[w.table];
  if (!table) return null;
  const needed = [...w.y, ...(w.x ? [w.x] : []), ...(w.split ? [w.split] : []), ...w.where.map((f) => f.col)];
  if (needed.some((c) => !table.columns.includes(c))) return null;
  return table.rows
    .map((r) => Object.fromEntries(table.columns.map((c, k) => [c, r[k]])))
    .filter((r) => w.where.every((f) => passes(r[f.col], f.op, f.value)));
}

// kind stat:  { value, who }
// kind bar / line: { labels, series: [{ name, col, values }] }   name '' when there is one series per column
// kind table: { columns, rows }
export function computeWidget(w, tables) {
  let rows = rowsOf(w, tables);
  if (!rows || !rows.length) return null;

  if (w.kind === 'stat') {
    if (w.agg === 'none') {
      const top = w.sort ? [...rows].sort((a, b) => compare(a[w.sort], b[w.sort], w.desc))[0] : rows[0];
      return { value: round(top[w.y[0]]), who: w.x ? String(top[w.x] ?? '') : '' };
    }
    const value = fold(rows.map((r) => (w.y.length ? r[w.y[0]] : 1)), w.agg);
    if (value === null) return null;
    const best = w.x && (w.agg === 'max' || w.agg === 'min') ? rows.find((r) => r[w.y[0]] === value) : null;
    return { value: round(value), who: best ? String(best[w.x] ?? '') : '' };
  }

  if (w.kind === 'table') {
    const columns = w.x && !w.y.includes(w.x) ? [w.x, ...w.y] : w.y;
    if (w.sort) rows = [...rows].sort((a, b) => compare(a[w.sort], b[w.sort], w.desc));
    return { columns, rows: rows.slice(0, w.limit).map((r) => columns.map((c) => round(r[c]))) };
  }

  if (w.split) { // one series per value of the split column, lined up on the same labels
    const labels = [...new Set(rows.map((r) => r[w.x]))].sort((a, b) => compare(a, b, w.sort === w.x && w.desc)).slice(0, w.limit);
    const names = [...new Set(rows.map((r) => r[w.split]))].slice(0, 4);
    const agg = w.agg === 'none' ? 'sum' : w.agg;
    return {
      labels,
      series: names.map((name) => ({
        name: String(name ?? ''), col: w.y[0],
        values: labels.map((l) => {
          const at = rows.filter((r) => r[w.split] === name && r[w.x] === l);
          return at.length ? round(fold(at.map((r) => r[w.y[0]]), agg)) : null;
        }),
      })),
    };
  }

  if (w.agg !== 'none') {
    const groups = new Map();
    rows.forEach((r) => { if (!groups.has(r[w.x])) groups.set(r[w.x], []); groups.get(r[w.x]).push(r); });
    rows = [...groups].map(([x, list]) => ({ [w.x]: x, ...Object.fromEntries(w.y.filter((c) => c !== w.x).map((c) => [c, fold(list.map((r) => r[c]), w.agg)])) }));
  }
  if (w.sort) rows = [...rows].sort((a, b) => compare(a[w.sort], b[w.sort], w.desc));
  rows = rows.slice(0, w.limit);
  return { labels: rows.map((r) => r[w.x]), series: w.y.map((c) => ({ name: '', col: c, values: rows.map((r) => (isNum(r[c]) ? round(r[c]) : null)) })) };
}

export const canShow = (widgets, tables) => widgets.some((w) => computeWidget(w, tables));

// The dashboard and the answer as text, to share or copy.
export function boardText(answer, title, cards, word) {
  const lines = [title, answer].filter(Boolean);
  cards.forEach(({ title: name, data }) => {
    if (data.value !== undefined) lines.push(`${name}: ${data.value}${data.who ? ` (${data.who})` : ''}`);
    else if (data.labels && data.labels.length <= 12) lines.push(`${name}: ${data.labels.map((l, k) => `${l} ${data.series.map((s) => s.values[k] ?? '-').join(' / ')}`).join(', ')}`);
    else if (data.rows) lines.push(name, data.columns.map(word).join(' | '), ...data.rows.map((r) => r.map((v) => v ?? '-').join(' | ')));
  });
  return lines.join('\n');
}
