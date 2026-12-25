// The speaking scorer: what to SAY after an entry. Pure sentence building, no browser here
// (the speaking itself is in useVoice.js).
//
//   ballLine(before, after, ev, lang, ctx) -> text
//     before / after: the innings summary (engine summarize) before and after the entry,
//     ev: the entry itself, lang: 'en' | 'hi', ctx: { result, chaseNext } (see matchLine).
//   matchLine(prevMatch, match, lang) -> text       the same, straight from two match states
//
// The spoken language is the scorer's own choice (English or Hindi), not the language of the
// screen, so the sentences live here and not in the translations table: they are never shown,
// and they must be there with no network.
import * as E from './engine.js';
import { milestones } from './milestones.js';
import { fixStamp } from './editball.js';

const EN_NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const HI_NUM = ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पांच', 'छह'];
const enN = (n) => EN_NUM[n] || String(n);
const hiN = (n) => HI_NUM[n] || String(n);
const s = (n) => (n === 1 ? '' : 's');

const WORDS = {
  en: {
    sample: 'Voice on.',
    runs: (n, boundary) => (boundary === 4 ? 'Four!' : boundary === 6 ? 'Six!' : n === 0 ? 'Dot ball.' : `${enN(n)} run${s(n)}.`),
    wide: (n) => (n ? `Wide, and ${enN(n).toLowerCase()} more.` : 'Wide.'),
    noBall: (n, boundary) => (boundary === 4 ? 'No ball, and four!' : boundary === 6 ? 'No ball, and six!' : n ? `No ball, and ${enN(n).toLowerCase()} run${s(n)}.` : 'No ball.'),
    noBallByes: (n, leg) => `No ball, and ${enN(n).toLowerCase()} ${leg ? 'leg bye' : 'bye'}${s(n)}.`,
    byes: (n, leg) => `${enN(n)} ${leg ? 'leg bye' : 'bye'}${s(n)}.`,
    how: {
      bowled: () => 'bowled', caught: (f) => (f ? `caught by ${f}` : 'caught'), lbw: () => 'L B W', stumped: () => 'stumped',
      'run out': () => 'run out', 'hit wicket': () => 'hit wicket', obstructing: () => 'obstructing the field',
      handled: () => 'handled the ball', 'hit twice': () => 'hit the ball twice',
    },
    wicket: (name, how, runs) => `Out! ${name}, ${how}, for ${runs}.`,
    freeHit: 'Free hit.',
    fifty: (name) => `Fifty for ${name}!`,
    hundred: (name) => `A hundred for ${name}!`,
    hatTrick: (name) => `Hat-trick for ${name}!`,
    score: (team, runs, wk) => `${team} ${runs} for ${wk}.`,
    overEnd: (n) => `End of over ${n}.`,
    need: (runs, balls) => (balls === null ? `${runs} needed.` : `${runs} needed from ${balls} ball${s(balls)}.`),
    inningsEnd: 'End of the innings.',
    allOut: (team, runs) => `${team} all out for ${runs}.`,
    declared: 'Innings declared.',
    chase: (team, target) => `${team} need ${target} to win.`,
    penalty: (n) => `${n} penalty run${s(n)}.`,
    retiredHurt: (name) => `${name} retired hurt.`,
    retiredOut: (name) => `${name} retired out.`,
    retiredLimit: (name, runs) => `${name} retires on ${runs}.`,
    firstBall: 'First ball, not out.',
    wonRuns: (team, n) => `${team} won by ${n} run${s(n)}.`,
    wonWickets: (team, n) => `${team} won by ${n} wicket${s(n)}.`,
    won: (team) => `${team} won.`,
    tie: 'Match tied.',
    draw: 'Match drawn.',
    noResult: 'No result.',
  },
  hi: {
    sample: 'आवाज़ चालू।',
    runs: (n, boundary) => (boundary === 4 ? 'चौका!' : boundary === 6 ? 'छक्का!' : n === 0 ? 'कोई रन नहीं।' : `${hiN(n)} रन।`),
    wide: (n) => (n ? `वाइड, और ${hiN(n)} रन।` : 'वाइड।'),
    noBall: (n, boundary) => (boundary === 4 ? 'नो बॉल, और चौका!' : boundary === 6 ? 'नो बॉल, और छक्का!' : n ? `नो बॉल, और ${hiN(n)} रन।` : 'नो बॉल।'),
    noBallByes: (n, leg) => `नो बॉल, और ${hiN(n)} ${leg ? 'लेग बाई' : 'बाई'}।`,
    byes: (n, leg) => `${hiN(n)} ${leg ? 'लेग बाई' : 'बाई'}।`,
    how: {
      bowled: () => 'बोल्ड', caught: (f) => (f ? `कैच आउट, कैच ${f} ने लिया` : 'कैच आउट'), lbw: () => 'एल बी डब्ल्यू', stumped: () => 'स्टंप आउट',
      'run out': () => 'रन आउट', 'hit wicket': () => 'हिट विकेट', obstructing: () => 'फील्डिंग में बाधा',
      handled: () => 'गेंद हाथ से रोकी', 'hit twice': () => 'गेंद को दो बार मारा',
    },
    wicket: (name, how, runs) => `आउट! ${name}, ${how}, ${runs} रन बनाकर।`,
    freeHit: 'फ्री हिट।',
    fifty: (name) => `${name} का अर्धशतक!`,
    hundred: (name) => `${name} का शतक!`,
    hatTrick: (name) => `${name} की हैट्रिक!`,
    score: (team, runs, wk) => `${team}, ${wk} विकेट पर ${runs} रन।`,
    overEnd: (n) => `ओवर ${n} समाप्त।`,
    need: (runs, balls) => (balls === null ? `जीत के लिए ${runs} रन चाहिए।` : `${balls} गेंदों में ${runs} रन चाहिए।`),
    inningsEnd: 'पारी समाप्त।',
    allOut: (team, runs) => `${team} ${runs} रन पर ऑल आउट।`,
    declared: 'पारी घोषित।',
    chase: (team, target) => `${team} को जीत के लिए ${target} रन चाहिए।`,
    penalty: (n) => `${n} पेनल्टी रन।`,
    retiredHurt: (name) => `${name} रिटायर्ड हर्ट।`,
    retiredOut: (name) => `${name} रिटायर्ड आउट।`,
    retiredLimit: (name, runs) => `${name} ${runs} रन बनाकर रिटायर।`,
    firstBall: 'पहली गेंद, नॉट आउट।',
    wonRuns: (team, n) => `${team} ${n} रन से जीत गए।`,
    wonWickets: (team, n) => `${team} ${n} विकेट से जीत गए।`,
    won: (team) => `${team} जीत गए।`,
    tie: 'मैच टाई।',
    draw: 'मैच ड्रॉ।',
    noResult: 'कोई नतीजा नहीं।',
  },
};

export const VOICE_LANGS = ['en', 'hi'];
const words = (lang) => WORDS[lang] || WORDS.en;
export const sampleLine = (lang) => words(lang).sample;

export function resultLine(result, lang) {
  const w = words(lang);
  if (!result) return '';
  if (result.type === 'tie') return w.tie;
  if (result.type === 'draw') return w.draw;
  if (result.type !== 'win' || !result.winner) return w.noResult;
  if (result.by?.kind === 'runs' && result.by.n > 0) return w.wonRuns(result.winner, result.by.n);
  if (result.by?.kind === 'wickets' && result.by.n > 0) return w.wonWickets(result.winner, result.by.n);
  return w.won(result.winner);
}

// The ball itself: extras, runs, then the wicket.
function deliveryLines(before, after, ev, w) {
  const out = [];
  const n = Number(ev.runs) || 0;
  const leg = ev.extra === 'lb' || ev.nbOff === 'lb';
  // local rule "first-ball out does not count": the wicket was tapped, the engine gave a dot
  if (ev.wicket && after.wickets === before.wickets) {
    if (ev.extra === 'wd') out.push(w.wide(0)); else if (ev.extra === 'nb') out.push(w.noBall(0));
    out.push(w.firstBall);
    return out;
  }
  if (ev.extra === 'wd') out.push(w.wide(n));
  else if (ev.extra === 'nb') out.push(ev.nbOff && ev.nbOff !== 'bat' && n ? w.noBallByes(n, leg) : w.noBall(n, ev.boundary));
  else if ((ev.extra === 'b' || ev.extra === 'lb') && (n || !ev.wicket)) out.push(w.byes(n, leg));
  else if (!ev.wicket || n) out.push(w.runs(n, ev.boundary));

  if (ev.wicket && after.wickets > before.wickets) {
    const pid = ev.wicket.out || before.striker;
    const batter = after.batters.find((b) => b.pid === pid);
    const fielder = ev.wicket.type === 'caught' && ev.wicket.fielder && ev.wicket.fielder !== before.bowler
      ? after.fieldingPlayers?.find((p) => p.pid === ev.wicket.fielder)?.name : '';
    const how = (w.how[ev.wicket.type] || w.how.bowled)(fielder || '');
    out.push(w.wicket(batter?.name || '', how, batter?.runs ?? 0));
  }
  return out;
}

export function ballLine(before, after, ev, lang = 'en', ctx = {}) {
  if (!before || !after || before.i !== after.i) return '';
  const w = words(lang);
  const out = [];

  if (ev?.t === 'ball') {
    // a ball the engine did not count (innings over, nobody to bowl) is not read out
    const counted = after.legal !== before.legal || after.runs !== before.runs || after.wickets !== before.wickets || after.extrasTotal !== before.extrasTotal
      || after.currentChips.length !== before.currentChips.length || after.completedOvers.length !== before.completedOvers.length;
    if (!counted) return '';
    out.push(...deliveryLines(before, after, ev, w));
    for (const m of milestones(before, after)) {
      if (m.kind === 'bat50') out.push(w.fifty(m.name));
      else if (m.kind === 'bat100') out.push(w.hundred(m.name));
      else if (m.kind === 'hattrick') out.push(w.hatTrick(m.name));
    }
    // local rule "retire at N runs": this ball took a batter to the limit
    for (const b of after.batters) {
      if (b.status === 'retired' && b.limit && before.batters.find((x) => x.pid === b.pid)?.status === 'batting') out.push(w.retiredLimit(b.name, b.runs));
    }
  } else if (ev?.t === 'pen') out.push(w.penalty(Number(ev.runs) || 0));
  else if (ev?.t === 'retire') {
    const name = after.batters.find((b) => b.pid === ev.pid)?.name;
    if (name) out.push(ev.hurt ? w.retiredHurt(name) : w.retiredOut(name));
  }

  const ended = after.complete && !before.complete;
  if (ended) {
    if (ctx.result) out.push(resultLine(ctx.result, lang));
    else {
      out.push(after.reason === 'declared' ? w.declared : w.inningsEnd);
      out.push(after.reason === 'allout' ? w.allOut(after.teamName, after.runs) : w.score(after.teamName, after.runs, after.wickets));
      if (ctx.chaseNext) out.push(w.chase(ctx.chaseNext.team, ctx.chaseNext.target));
    }
  } else if (ctx.result) out.push(resultLine(ctx.result, lang)); // "End match" from the More menu
  else if (ev?.t === 'ball' && after.completedOvers.length === before.completedOvers.length + 1) {
    out.push(w.overEnd(after.completedOvers.length), w.score(after.teamName, after.runs, after.wickets));
    if (after.need > 0) out.push(w.need(after.need, after.ballsLeft));
  } else if (ev?.t === 'ball' && after.freeHit && !before.freeHit) out.push(w.freeHit);

  return out.filter(Boolean).join(' ');
}

// The result with its margin as plain numbers, so it can be said in either language.
function resultOf(match) {
  const step = E.nextStep(match);
  if (step.kind !== 'done') return null;
  const r = step.result;
  const out = { type: r.type, winner: r.winner === null || r.winner === undefined ? '' : match.teams[r.winner]?.name || '', by: null };
  if (r.type !== 'win' || match.resultOverride) return out;
  const k = match.innings.length - 1;
  const sum = E.summarize(match, k);
  if (sum.target === null) return out; // innings win in a Test: just "X won"
  if (r.winner === sum.team) {
    out.by = { kind: 'wickets', n: sum.wicketsMax - sum.wickets };
  } else out.by = { kind: 'runs', n: sum.target - 1 - sum.runs };
  return out;
}

// True when the newer state is an Undo of the older one: nothing is said, speech stops.
export function isUndo(prev, match) {
  if (!prev || !match) return false;
  if (prev.resultOverride && !match.resultOverride) return true;
  const a = prev.innings.length;
  const b = match.innings.length;
  if (b !== a) return b < a;
  return match.innings[b - 1].events.length < prev.innings[a - 1].events.length;
}

export function matchLine(prev, match, lang = 'en') {
  if (!prev || !match || prev === match || isUndo(prev, match)) return '';
  if (fixStamp(prev) !== fixStamp(match)) return ''; // an earlier ball was fixed (or the fix taken back): nothing new happened
  const k = match.innings.length - 1;
  if (prev.innings.length !== match.innings.length) return ''; // a new innings: the openers are being picked
  const was = prev.innings[k].events;
  const now = match.innings[k].events;
  const ev = now.length === was.length + 1 ? now[now.length - 1] : null;
  if (!ev && now.length !== was.length) return '';

  const result = resultOf(match);
  const fresh = result && !resultOf(prev) ? result : null;
  const before = E.summarize(prev, k);
  const after = E.summarize(match, k);
  if (!ev && !fresh && !(after.complete && !before.complete)) return ''; // a rename, a new target...

  let chaseNext = null;
  if (!fresh && after.complete && !before.complete && (match.config.inningsPerSide || 1) === 1 && k === 0) {
    chaseNext = { team: match.teams[1 - after.team].name, target: after.runs + 1 };
  }
  return ballLine(before, after, ev, lang, { result: fresh, chaseNext });
}

// The installed voice to use for a language, or null. English prefers an Indian voice, then
// British; a voice that works with no network comes first.
const tag = (v) => String(v?.lang || '').replace('_', '-').toLowerCase();
const EN_ORDER = ['en-in', 'en-gb', 'en-au', 'en-us'];
export function pickVoice(voices, lang) {
  const list = Array.from(voices || []).filter((v) => tag(v) === lang || tag(v).startsWith(`${lang}-`));
  if (!list.length) return null;
  const rank = (v) => {
    const place = lang === 'en' ? EN_ORDER.indexOf(tag(v)) : 0;
    return (place < 0 ? EN_ORDER.length : place) * 2 + (v.localService === false ? 1 : 0);
  };
  return list.reduce((best, v) => (rank(v) < rank(best) ? v : best));
}

// Which language will really be spoken. With voices listed and no Hindi one among them:
// English, and the scorer is told (fellBack). An empty list means the phone has not said yet.
export function spokenLang(voices, wanted) {
  const lang = VOICE_LANGS.includes(wanted) ? wanted : 'en';
  if (lang === 'hi' && voices && voices.length && !pickVoice(voices, 'hi')) return { lang: 'en', fellBack: true };
  return { lang, fellBack: false };
}
