// Understanding a question. The same as backend-go/ai/nlu.py (which explains it), so that the
// scorer app answers with no internet. What it knows is in brain.json, the same file on both sides;
// test/ai.test.js checks that both give the same answers.
import BRAIN from './brain.json' with { type: 'json' };

export { BRAIN };
const { topics: TOPICS, intents: INTENTS, examples: EXAMPLES, letters: LETTERS } = BRAIN;
const HINGLISH = new Set(BRAIN.hinglish);
const ENGLISH = new Set(BRAIN.english);
const has = (pattern, text) => new RegExp(pattern).test(text);

export const plain = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}_\u0900-\u097f]+/gu, ' ').trim();
const wordsOf = (text) => plain(text).split(' ').filter(Boolean);

function grams(text) {
  const s = `  ${plain(text)} `;
  const out = new Map();
  for (let k = 0; k < s.length - 2; k += 1) out.set(s.slice(k, k + 3), (out.get(s.slice(k, k + 3)) || 0) + 1);
  return out;
}

const rows = Object.entries(EXAMPLES).flatMap(([label, qs]) => qs.map((q) => [label, grams(q)]));
const seen = new Map();
rows.forEach(([, c]) => c.forEach((_, g) => seen.set(g, (seen.get(g) || 0) + 1)));
const idf = new Map([...seen].map(([g, n]) => [g, Math.log((1 + rows.length) / (1 + n)) + 1]));
function vector(counts) {
  const v = new Map([...counts].map(([g, n]) => [g, (1 + Math.log(n)) * (idf.get(g) ?? 5)]));
  const size = Math.sqrt([...v.values()].reduce((a, x) => a + x * x, 0)) || 1;
  return new Map([...v].map(([g, x]) => [g, x / size]));
}
const learned = rows.map(([label, c]) => [label, vector(c)]);

export function guess(text) {
  const v = vector(grams(text));
  const near = new Map();
  learned.forEach(([label, row]) => {
    let sum = 0;
    v.forEach((x, g) => { if (row.has(g)) sum += x * row.get(g); });
    near.set(label, [...(near.get(label) || []), sum]);
  });
  let best = '';
  let score = -1;
  near.forEach((list, label) => {
    const s = [...list].sort((a, b) => b - a);
    const total = s[0] + 0.25 * (s[1] || 0);
    if (total > score) { best = label; score = total; }
  });
  return [best, Math.min(1, score)];
}

export function language(question, app) {
  if (/[\u0900-\u097f]/.test(question)) return app === 'mr' || has(BRAIN.marathi, question) ? 'mr' : 'hi';
  if (/[\u0600-\u06ff]/.test(question)) return has(BRAIN.urdu, question) || (app === 'ur' && !question.includes('ال')) ? 'ur' : 'ar';
  const words = wordsOf(question);
  const hindi = words.filter((w) => HINGLISH.has(w)).length;
  const english = words.filter((w) => ENGLISH.has(w)).length;
  if (hindi > english || (hindi && hindi === english)) return 'hx';
  return english || app === 'en' ? 'en' : app;
}

const SAME = { q: 'k', z: 'j', w: 'v', x: 'ks' };
const NOT_NAMES = new Set([...Object.values(EXAMPLES).flat().flatMap(wordsOf), ...HINGLISH, ...ENGLISH, 'team', 'match', 'player', 'players', 'khiladi', 'top', 'runs', 'run']);
const ascii = (w) => /^[\x00-\x7f]*$/.test(w); // eslint-disable-line no-control-regex

export function skeleton(word) {
  let w = word.toLowerCase();
  const first = /^[aeiou\u0905-\u0914اعأإآ]/.test(w) ? 'a' : '';
  w = w.replace(/ph/g, 'f').replace(/([bcdgjklprst])h/g, '$1');
  const out = [...w].map((c) => (ascii(c) ? SAME[c] || c : LETTERS[c] || '')).join('').replace(/[aeiouyv]/g, '');
  return first + out.replace(/(.)\1+/g, '$1');
}

function typos(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i += 1) {
    let last = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const next = Math.min(row[j] + 1, row[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = row[j];
      row[j] = next;
    }
  }
  return row[b.length];
}

function people(tables) {
  const out = [];
  ['batting', 'bowling', 'players'].forEach((name) => {
    const k = tables[name]?.columns.indexOf('player') ?? -1;
    if (k >= 0) tables[name].rows.forEach((r) => { if (r[k]) out.push(String(r[k])); });
  });
  return [...new Set(out)];
}

export function namesIn(question, tables) {
  const words = wordsOf(question);
  const text = ` ${words.join(' ')} `;
  let exact = [];
  const close = [];
  people(tables).forEach((who) => {
    const parts = wordsOf(who);
    if (!parts.length) return;
    if (text.includes(` ${parts.join(' ')} `) || parts.some((p) => p.length > 2 && words.includes(p) && !NOT_NAMES.has(p))) { exact.push(who); return; }
    const near = words.some((w) => {
      if (NOT_NAMES.has(w) || w.length < 3) return false;
      if (ascii(w)) return parts.some((p) => p.length > 3 && w.length > 3 && w[0] === p[0] && typos(w, p) <= (p.length < 7 ? 1 : 2));
      return parts.some((p) => skeleton(p).length >= 3 && skeleton(p) === skeleton(w));
    });
    if (near) close.push(who);
  });
  const whole = exact.filter((w) => text.includes(` ${plain(w)} `) && wordsOf(w).length > 1);
  if (whole.length) {
    const covered = new Set(whole.flatMap(wordsOf));
    exact = exact.filter((w) => whole.includes(w) || wordsOf(w).some((p) => words.includes(p) && !covered.has(p)));
  }
  return [...exact, ...close].slice(0, 4);
}

// The id of the cricket Law a question is about, '' for the Laws in general, null for neither.
function lawOf(q) {
  const cue = has(BRAIN.law_cue, q);
  const law = BRAIN.laws.find((x) => (x.sure || cue) && has(x.words, q));
  if (law) return law.id;
  return has(BRAIN.law_strong, q) ? '' : null;
}

const topicsOf = (text) => Object.keys(TOPICS).filter((k) => has(TOPICS[k], text));

export function understand(question, tables, before = '') {
  const q = question.toLowerCase();
  let names = namesIn(question, tables);
  if (!names.length && before && has(BRAIN.them, q)) names = namesIn(before, tables);
  const number = /\b([1-9]|1\d|20)\b/.exec(q);
  const topics = topicsOf(q);
  const out = { names, limit: number && !topics.includes('overs') ? Number(number[1]) : 5, career: has(BRAIN.career, q), topics };

  const law = lawOf(q);
  if (law !== null) return { ...out, intent: 'rule', law };
  if (has(BRAIN.compare, q) && names.length > 1) return { ...out, intent: 'compare' };
  const said = INTENTS.find(([, words]) => has(words, q))?.[0];
  if (said) return { ...out, intent: names.length && (said === 'report' || said === 'best') ? 'player' : said };
  if (has(BRAIN.hello, q)) return { ...out, intent: 'hello' };
  if (has(BRAIN.dash, q)) return { ...out, intent: names.length ? 'player' : 'dashboard' };
  if (names.length && (!topics.length || topics.join() === 'runs' || names.length > 1)) return { ...out, intent: names.length > 1 ? 'compare' : 'player' };
  if (has(BRAIN.score, q) && !topics.some((k) => k !== 'runs' && k !== 'results')) return { ...out, intent: 'score' };
  if (before && number && !topics.length) { // "top 10 dikhao" after a question about sixes
    const old = topicsOf(before.toLowerCase());
    if (old.length) return { ...out, intent: 'topic', topics: old };
  }
  const [label, sure] = guess(question);
  if (sure >= BRAIN.clear && !TOPICS[label]) return { ...out, intent: label };
  if (topics.length) return { ...out, intent: 'topic' };
  if (sure >= BRAIN.sure) return TOPICS[label] ? { ...out, intent: 'topic', topics: [label] } : { ...out, intent: label };
  return { ...out, intent: null };
}
