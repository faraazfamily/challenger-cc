// Fix an earlier ball. The match is a list of events per innings and every number is worked out
// by replaying them (engine.js summarize), so a correction is: build the corrected list, replay
// it, and take it only when the replay makes sense. Nothing here touches the screen or storage:
// the rules are tested in test/editball.test.js.
//
// What a corrected list must keep true:
//   - every ball is bowled to a batter who is in, by a bowler who may bowl that over;
//   - the picks that only ANSWER the app's questions move with the question: the next batter
//     comes in when his wicket falls, the next over's bowler starts when the over really ends
//     (an over that is now one ball longer takes that ball from the next one);
//   - a ball that no longer fits (the innings now ends earlier) is REPORTED, never lost quietly;
//   - what cannot be known (who came in after a wicket that was added) is ASKED.
//
// A fix:   { inn, at, sig?, kind: 'edit' | 'delete' | 'insert', ball?, swap?, bowler? }
//   at      the ball's place in innings[inn].events (see inningsBalls); sig: that event as JSON,
//           so a fix made for another state of the match is refused ('stale')
//   ball    { runs, boundary, extra: '' | 'wd' | 'nb' | 'b' | 'lb', nbOff: 'bat' | 'b' | 'lb',
//             wicket: null | { type, who: 'S' | 'N', fielder: pick | null, crossed }, shot: 'keep' | 'clear' }
//   swap    (edit) the two batters change ends from this ball on
//   bowler  (edit) pick: who really bowled this over
// A pick is { pid } or { name } (a typed name makes a new player, as everywhere in the app).
import { summarize, matchResult, allowedWickets, WICKET_TYPES, withPlayer, nextStep, situation, inEnglish, inningsLabel } from './engine.js';
import { wantsShot, validShot } from './wagon.js';

export const MAX_NOTES = 30; // corrections listed for one match (the oldest fall off)
export const MAX_UNDO = 10; // of those, the newest that can still be taken back
export const MAX_UNDO_BYTES = 300 * 1024; // all "take back" data of one match together
const EXTRAS = ['wd', 'nb', 'b', 'lb'];

const withInn = (m, k, events) => ({ ...m, innings: m.innings.map((x, j) => (j === k ? { ...x, events } : x)) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fail = (code, vars = {}) => ({ ok: false, error: { code, vars } });
const chipText = (c) => (!c ? '' : c.label === '•' ? '0' : c.label);

// ---------- reading an innings ----------

// The replay of one innings, event by event. items: every event the replay used, in order.
//   kind 'ball'   a delivery (role: who its wicket took, free: was it a free hit)
//        'bat'    the batter who came in for a wicket / retirement (listed under that cause too)
//        'over'   the bowler picked to start an over
//        'other'  everything else (opening, swap, penalty, retire, a bowler change in the over...)
function analyse(m, inn) {
  const trace = [];
  const sum = summarize(m, inn, trace);
  const events = m.innings[inn].events;
  const items = [];
  let cause = null;
  for (const tr of trace) {
    const it = { ev: events[tr.at], at: tr.at, kind: 'other', tr };
    if (tr.t === 'ball') {
      Object.assign(it, { kind: 'ball', role: tr.role, free: tr.free, answers: [], label: `${tr.over}.${tr.k}` });
      cause = it;
    } else if (tr.t === 'retire') { it.role = tr.role; it.answers = []; cause = it; }
    else if (tr.t === 'bat' && cause && tr.vacancy) { it.kind = 'bat'; cause.answers.push(it); }
    else if (tr.t === 'bowler' && tr.fresh) { it.kind = 'over'; it.blocked = tr.blocked; }
    items.push(it);
  }
  return { sum, trace, items };
}

// Every ball of an innings, oldest first, with a stable place (`at`) to hand back in a fix.
//   over: 0-based, k: which legal ball of the over it was (or would have been), label: "3.4"
export function inningsBalls(m, i) {
  if (!m?.innings?.[i]) return [];
  const trace = [];
  const sum = summarize(m, i, trace);
  const events = m.innings[i].events;
  const bat = (pid) => sum.battingPlayers.find((p) => p.pid === pid)?.name || '?';
  const bowl = (pid) => sum.fieldingPlayers.find((p) => p.pid === pid)?.name || '?';
  return trace.filter((tr) => tr.t === 'ball').map((tr) => ({
    inn: i, at: tr.at, sig: JSON.stringify(events[tr.at]), ev: events[tr.at],
    over: tr.over, k: tr.k, n: tr.n, label: `${tr.over}.${tr.k}`, chip: tr.chip, free: tr.free, safe: tr.safe,
    striker: tr.S, nonStriker: tr.N, bowler: tr.bowler,
    strikerName: bat(tr.S), nonStrikerName: tr.N === null ? '' : bat(tr.N), bowlerName: bowl(tr.bowler),
  }));
}

// The balls grouped by over, newest over first and newest ball first inside it.
export function ballsByOver(m, i) {
  const overs = [];
  for (const b of inningsBalls(m, i)) {
    if (!overs.length || overs[overs.length - 1].over !== b.over) overs.push({ over: b.over, bowlerName: b.bowlerName, balls: [] });
    const o = overs[overs.length - 1];
    o.balls.push(b);
    o.bowlerName = b.bowlerName;
  }
  overs.forEach((o) => o.balls.reverse());
  return overs.reverse();
}

// What the form starts from: the ball as it stands.
export function specOf(ball) {
  const ev = ball.ev;
  const w = ev.wicket;
  return {
    runs: Number(ev.runs) || 0,
    boundary: ev.boundary === 4 || ev.boundary === 6,
    extra: EXTRAS.includes(ev.extra) ? ev.extra : '',
    nbOff: ev.extra === 'nb' ? ev.nbOff || 'bat' : 'bat',
    wicket: w ? { type: w.type, who: ball.nonStriker !== null && w.out === ball.nonStriker ? 'N' : 'S', fielder: w.fielder ? { pid: w.fielder } : null, crossed: !!w.crossed } : null,
    shot: 'keep',
  };
}
export const blankSpec = () => ({ runs: 0, boundary: false, extra: '', nbOff: 'bat', wicket: null, shot: 'keep' });

// The ball event a spec stands for (the wicket's `out` is filled in during the replay), or an error code.
function makeBall(spec, old, fielderPid) {
  const extra = EXTRAS.includes(spec?.extra) ? spec.extra : undefined;
  let runs = Number(spec?.runs);
  if (!Number.isInteger(runs) || runs < 0 || runs > 99) return { code: 'bad_ball' };
  let w = null;
  if (spec.wicket) {
    const def = WICKET_TYPES.find((x) => x.key === spec.wicket.type);
    if (!def) return { code: 'bad_ball' };
    if ((def.key === 'caught' || def.key === 'stumped') && !fielderPid) return { code: 'need_fielder' };
    if (!def.runs) runs = 0; // only a run out keeps the runs that were completed
    w = { type: def.key, out: null, fielder: def.fielder ? fielderPid || null : null, crossed: def.key === 'caught' && !!spec.wicket.crossed };
  }
  if ((extra === 'b' || extra === 'lb') && runs === 0 && !w) return { code: 'byes_zero' };
  const six = runs === 6 && (extra === 'wd' || extra === 'b' || extra === 'lb');
  const boundary = spec.boundary && !w && !six && (runs === 4 || runs === 6) ? runs : undefined;
  const ev = { t: 'ball', runs, boundary, extra, nbOff: extra === 'nb' ? (['b', 'lb'].includes(spec.nbOff) ? spec.nbOff : 'bat') : undefined };
  if (w) ev.wicket = w;
  // the shot-map point stays only while the ball is still a scoring shot
  if (old && validShot(old.shot) && spec.shot !== 'clear' && wantsShot(ev)) ev.shot = old.shot;
  return { ev: JSON.parse(JSON.stringify(ev)) }; // no undefined keys: the same shape a saved match has
}

// A pick as a player of that team (a typed name joins the team), or null when it names nobody.
function resolve(w, team, pick) {
  if (pick?.pid) return w.teams[team].players.some((p) => p.pid === pick.pid) ? { m: w, pid: pick.pid } : null;
  const name = String(pick?.name || '').trim();
  return name ? withPlayer(w, team, { name, playerId: pick.playerId }) : null;
}

// ---------- the replay with repairs ----------

function rebuild(m0, inn, items, first, answers) {
  let w = m0;
  const out = [];
  const left = [];
  const decided = [];
  const bat = m0.innings[inn].team;
  const fld = 1 - bat;
  const sumOf = () => summarize(withInn(w, inn, out), inn);
  const nameOf = (team, pid) => w.teams[team].players.find((p) => p.pid === pid)?.name || '?';
  const err = (code, vars) => ({ error: { code, vars: vars || {} } });
  const laterBall = (from) => items.some((it, k) => k >= from && !it.used && it.kind === 'ball');
  const bowlErr = (opt, over) => err(opt.blocked === 'quota finished' ? 'bowler_quota' : 'bowler_last', { name: opt.name, over });

  let lastCause = null;
  for (let k = 0; k < first; k++) {
    items[k].used = true;
    out.push(items[k].ev);
    if (items[k].answers) lastCause = items[k];
  }
  let s = sumOf();

  // The crease has an empty end: the batter recorded for this wicket comes in; a new wicket asks.
  const fill = (cause, from) => {
    while (!s.complete && s.needs === 'batter') {
      const cand = cause?.answers?.find((a) => !a.used);
      if (cand) {
        cand.used = true;
        out.push(cand.ev);
        const s2 = sumOf();
        const wasIn = s.striker === cand.ev.pid || s.nonStriker === cand.ev.pid;
        if (!wasIn && (s2.striker === cand.ev.pid || s2.nonStriker === cand.ev.pid)) s = s2;
        else out.pop(); // he is out by now, or already in: he cannot come in here
        continue;
      }
      const key = `bat:${out.length}`;
      const a = answers[key];
      if (!a) {
        if (!laterBall(from)) return null; // nothing follows: the scoring screen asks, as always
        return { ask: { kind: 'batter', key, after: cause?.label || '', options: s.available.map((p) => ({ pid: p.pid, name: p.name, back: s.batters.some((b) => b.pid === p.pid) })) } };
      }
      const r = resolve(w, bat, a.pick);
      if (!r) return err('batter_unavailable', { name: '?' });
      if (r.m === w && !s.available.some((p) => p.pid === r.pid)) return err('batter_unavailable', { name: nameOf(bat, r.pid) });
      w = r.m;
      out.push({ t: 'bat', pid: r.pid });
      let s2 = sumOf();
      if (s2.striker !== r.pid && s2.nonStriker !== r.pid) return err('batter_unavailable', { name: nameOf(bat, r.pid) });
      const canSwap = s2.striker !== null && s2.nonStriker !== null && !s2.alone;
      if (a.swap && canSwap) { out.push({ t: 'swap' }); s2 = sumOf(); }
      s = s2;
      decided.push({ key, kind: 'batter', after: cause?.label || '', name: nameOf(bat, r.pid), canSwap, swap: !!a.swap && canSwap, strike: s.striker === null ? '' : nameOf(bat, s.striker), other: s.nonStriker === null ? '' : nameOf(bat, s.nonStriker) });
    }
    return null;
  };
  const takeOver = (it) => {
    const opt = s.bowlerOptions.find((p) => p.pid === it.ev.pid);
    if (opt?.blocked && !it.blocked) return bowlErr(opt, s.completedOvers.length + 1);
    it.used = true;
    out.push(it.ev);
    s = sumOf();
    return null;
  };

  const pre = fill(lastCause, first);
  if (pre) return pre;

  for (let k = first; k < items.length; k++) {
    const it = items[k];
    if (it.used) continue;
    if (s.complete) {
      // the innings is over before this event: it is reported, not replayed
      it.used = true;
      if (it.kind === 'ball' || (it.kind === 'other' && (it.ev.t === 'pen' || it.ev.t === 'retire'))) left.push(it);
      continue;
    }
    if (it.kind === 'bat') continue; // comes in when his wicket falls (fill)
    if (it.kind === 'over') {
      if (s.needs === 'bowler') { const e = takeOver(it); if (e) return e; }
      continue; // else: taken when an over really ends
    }
    if (it.kind === 'ball') {
      if (s.needs === 'bowler') {
        const nx = items.find((x) => !x.used && x.kind === 'over');
        if (nx) { const e = takeOver(nx); if (e) return e; } else {
          const key = `bowl:${out.length}`;
          const a = answers[key];
          const over = s.completedOvers.length + 1;
          if (!a) return { ask: { kind: 'bowler', key, over, options: s.bowlerOptions.map((p) => ({ pid: p.pid, name: p.name, overs: p.overs, runs: p.runs, wk: p.wk, blocked: p.blocked })) } };
          const r = resolve(w, fld, a.pick);
          if (!r) return err('clash', { ball: it.label || '' });
          const opt = r.m === w ? s.bowlerOptions.find((p) => p.pid === r.pid) : null;
          if (opt?.blocked) return bowlErr(opt, over);
          w = r.m;
          out.push({ t: 'bowler', pid: r.pid });
          s = sumOf();
          decided.push({ key, kind: 'bowler', over, name: nameOf(fld, r.pid) });
        }
      }
      if (s.needs) return err('clash', { ball: it.label || '' });
      let ev = it.ev;
      if (ev.wicket) {
        if ((it.edited || s.freeHit !== it.free) && !allowedWickets(ev.extra, s.freeHit).some((x) => x.key === ev.wicket.type)) {
          return err(it.edited ? 'wicket_not_allowed' : 'free_hit_clash', { ball: it.label || '' });
        }
        if (it.role === 'S' || it.role === 'N') {
          const pid = it.role === 'N' ? s.nonStriker : s.striker;
          if (pid == null) return err(it.edited ? 'no_partner' : 'clash', { ball: it.label || '' });
          const asIs = !it.edited && it.role === 'S' && ev.wicket.out == null; // older matches: "the striker"
          if (!asIs && ev.wicket.out !== pid) ev = { ...ev, wicket: { ...ev.wicket, out: pid } };
        }
      }
      out.push(ev);
      it.used = true;
      it.outEv = ev;
      s = sumOf();
      const e = fill(it, k + 1);
      if (e) return e;
      continue;
    }
    let ev = it.ev;
    if (ev.t === 'retire' && (it.role === 'S' || it.role === 'N')) {
      const pid = it.role === 'N' ? s.nonStriker : s.striker;
      if (pid == null) { it.used = true; left.push(it); continue; }
      if (pid !== ev.pid) ev = { ...ev, pid };
    }
    out.push(ev);
    it.used = true;
    s = sumOf();
    if (ev.t === 'retire') { const e = fill(it, k + 1); if (e) return e; }
  }
  return { w, out, left, decided, sum: s };
}

// Runs the replay-with-repairs over an innings with nothing changed. For an innings scored in
// the app this gives back the very same events (tested): the proof that a fix changes only
// what it was asked to.
export function reflow(m, inn) {
  const { items } = analyse(m, inn);
  const r = rebuild(m, inn, items, 0, {});
  return r.out ? withInn(r.w, inn, r.out) : m;
}

// ---------- planning a fix ----------

const brief = (s) => ({ runs: s.runs, wickets: s.wickets, overs: s.overs, complete: s.complete, reason: s.reason, target: s.target });
const batBrief = (b) => (b ? { runs: b.runs, balls: b.balls, status: b.status, how: b.how } : null);
const bowlBrief = (b) => (b ? { overs: b.overs, maidens: b.maidens, runs: b.runs, wk: b.wk } : null);
const state = (m) => {
  const step = nextStep(m);
  return step.kind === 'done' ? { done: true, text: step.result.text } : { done: false, text: situation(m) };
};
const shotsOf = (m) => m.innings.map((x) => x.events.map((e) => e.shot || 0));

// Works a fix out against the match. Nothing is changed. Returns one of
//   { ok: false, error: { code, vars } }             it cannot be done (the screen words the code)
//   { ok: true, ask, decided }                       one more thing must be decided first:
//        ask { kind: 'batter', key, after, options } | { kind: 'bowler', key, over, options }
//        -> call again with answers[key] = { pick, swap? }
//   { ok: true, match, preview, decided, note }      ready: applyFix(m, plan) makes it real
// codes: stale, same, bad_ball, byes_zero, need_fielder, wicket_not_allowed, no_partner,
//        bowler_last, bowler_quota, batter_unavailable, free_hit_clash, clash
export function planFix(m, fix, answers = {}) {
  const inn = fix?.inn;
  if (!m?.innings?.[inn]) return fail('stale');
  const { items } = analyse(m, inn);
  const idx = items.findIndex((it) => it.kind === 'ball' && it.at === fix.at);
  if (idx < 0 || (fix.sig && fix.sig !== JSON.stringify(items[idx].ev))) return fail('stale');
  const target = items[idx];
  const fld = 1 - m.innings[inn].team;
  let w = m;
  let first = idx;
  const note = { inn, pos: target.label, kind: fix.kind, was: fix.kind === 'insert' ? '' : chipText(target.tr.chip), now: '' };
  let edited = null;

  if (fix.kind === 'edit' || fix.kind === 'insert') {
    let fielder = null;
    if (fix.ball?.wicket?.fielder) {
      const r = resolve(w, fld, fix.ball.wicket.fielder);
      if (r) { w = r.m; fielder = r.pid; }
    }
    const made = makeBall(fix.ball, fix.kind === 'edit' ? target.ev : null, fielder);
    if (!made.ev) return fail(made.code);
    const role = made.ev.wicket ? (fix.ball.wicket.who === 'N' && WICKET_TYPES.find((x) => x.key === made.ev.wicket.type).either ? 'N' : 'S') : '';
    if (fix.kind === 'edit') {
      Object.assign(target, { ev: made.ev, role, edited: true });
      edited = target;
      if (fix.swap) {
        // the swap goes in front of the ball; one already standing there is taken away instead
        let p = idx - 1;
        while (p >= 0 && (items[p].kind === 'bat' || items[p].kind === 'over')) p -= 1;
        if (p >= 0 && items[p].kind === 'other' && items[p].ev.t === 'swap') { items.splice(p, 1); first = p; } else items.splice(idx, 0, { ev: { t: 'swap' }, at: null, kind: 'other' });
        note.swap = true;
      }
      if (fix.bowler) {
        const r = resolve(w, fld, fix.bowler);
        const src = items.find((it) => it.at === target.tr.bowlerAt);
        const was = src ? (src.ev.t === 'open' ? src.ev.bowler : src.ev.pid) : null;
        if (r && src && was !== r.pid) {
          w = r.m;
          src.ev = src.ev.t === 'open' ? { ...src.ev, bowler: r.pid } : { ...src.ev, pid: r.pid };
          src.blocked = ''; // he must be free to bowl this over
          first = Math.min(first, items.indexOf(src));
          const nm = (pid) => w.teams[fld].players.find((p) => p.pid === pid)?.name || '?';
          note.bowler = [nm(was), nm(r.pid)];
        }
      }
    } else {
      edited = { ev: made.ev, at: null, kind: 'ball', role, edited: true, answers: [], free: null, label: target.label };
      items.splice(idx, 0, edited);
    }
  } else if (fix.kind === 'delete') {
    items.splice(idx, 1);
  } else return fail('bad_ball');

  const r = rebuild(w, inn, items, first, answers || {});
  if (r.error) return { ok: false, error: r.error };
  if (r.ask) return { ok: true, ask: r.ask, decided: [] };

  const last = m.innings.length - 1;
  const dropped = r.left.map((it) => ({ inn, label: it.label || '', chip: it.kind === 'ball' ? chipText(it.tr?.chip) : '', t: it.ev.t }));
  let out = r.out;
  // An earlier innings stays closed: one that is now short of its overs ends where it stands.
  const closed = inn < last && !r.sum.complete;
  if (closed) out = [...out, { t: 'end' }];
  let next = withInn(r.w, inn, out);

  // Later innings: a chase that now reaches its (new) target earlier loses the balls after it.
  for (let j = inn + 1; j < next.innings.length; j++) {
    const now = [];
    summarize(next, j, now);
    const evs = next.innings[j].events;
    if (now.length === evs.length) continue;
    const was = [];
    summarize(m, j, was);
    const wasAt = new Map(was.map((x) => [x.at, x]));
    const nowAt = new Set(now.map((x) => x.at));
    evs.forEach((ev, at) => {
      const tr = wasAt.get(at);
      if (tr && !nowAt.has(at) && (ev.t === 'ball' || ev.t === 'pen' || ev.t === 'retire')) dropped.push({ inn: j, label: tr.t === 'ball' ? `${tr.over}.${tr.k}` : '', chip: chipText(tr.chip), t: ev.t });
    });
    next = withInn(next, j, evs.filter((_, at) => nowAt.has(at) || !wasAt.has(at)));
  }

  // An innings that should no longer exist (a Test now won by an innings): undo that innings first.
  for (let q = Math.max(inn + 1, 3); q < next.innings.length; q++) {
    if (matchResult({ ...next, resultOverride: null, innings: next.innings.slice(0, q) }).done) return fail('clash', { ball: target.label });
  }

  const before = m.innings.map((_, k) => summarize(m, k));
  const after = next.innings.map((_, k) => summarize(next, k));
  if (same(before, after) && same(shotsOf(m), shotsOf(next))) return fail('same');

  if (edited?.outEv) {
    const tr = [];
    summarize(next, inn, tr);
    note.now = chipText(tr.find((x) => next.innings[inn].events[x.at] === edited.outEv)?.chip);
  }

  const innings = [];
  before.forEach((b, k) => {
    const a = after[k];
    if (same(b, a)) return;
    const pids = [...new Set([...b.batters, ...a.batters].map((x) => x.pid))];
    const bowl = [...new Set([...b.bowlers, ...a.bowlers].map((x) => x.pid))];
    const pair = (list, pid) => list.find((x) => x.pid === pid);
    innings.push({
      i: k, label: inningsLabel(next, k), before: brief(b), after: brief(a),
      batters: pids.map((pid) => ({ name: (pair(a.batters, pid) || pair(b.batters, pid)).name, before: batBrief(pair(b.batters, pid)), after: batBrief(pair(a.batters, pid)) })).filter((x) => !same(x.before, x.after)),
      bowlers: bowl.map((pid) => ({ name: (pair(a.bowlers, pid) || pair(b.bowlers, pid)).name, before: bowlBrief(pair(b.bowlers, pid)), after: bowlBrief(pair(a.bowlers, pid)) })).filter((x) => !same(x.before, x.after)),
    });
  });
  const lastSum = after[last];
  const preview = {
    innings,
    result: { before: state(m), after: state(next) },
    dropped, // balls that no longer fit: they are taken out when the fix is applied
    closed: closed ? { inn, overs: r.sum.overs } : null, // the earlier innings now ends short of its overs
    // a target typed by hand (rain) does not follow the first innings
    handTarget: inn < last && !!next.innings[last].revised?.target && before[inn].runs !== after[inn].runs,
    // what the scoring screen will ask next because of this fix (not what it was asking anyway)
    needs: lastSum.complete || lastSum.needs === (before[last].complete ? null : before[last].needs) ? null : lastSum.needs,
  };
  return { ok: true, match: next, preview, decided: r.decided, note };
}

// ---------- applying, noting, taking back ----------

// A short fingerprint of an event list (FNV-1a), to know a list is still the one a fix left.
function mark(events) {
  const text = JSON.stringify(events);
  let h = 0x811c9dc5;
  for (let k = 0; k < text.length; k++) { h ^= text.charCodeAt(k); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

// The smallest "put it back" for one innings: where the lists start to differ, how many new
// events stand there, and the old events that stood there.
function diff(old, now) {
  const key = (e) => JSON.stringify(e);
  let from = 0;
  while (from < old.length && from < now.length && key(old[from]) === key(now[from])) from += 1;
  let tail = 0;
  while (tail < old.length - from && tail < now.length - from && key(old[old.length - 1 - tail]) === key(now[now.length - 1 - tail])) tail += 1;
  return { from, n: now.length - tail - from, old: old.slice(from, old.length - tail), len: now.length, mark: mark(now) };
}

// Makes a planned fix real. The correction is noted in match.fixes together with what is needed
// to take it back; the list is bounded (MAX_NOTES / MAX_UNDO / MAX_UNDO_BYTES).
export function applyFix(m, plan, time = new Date().toISOString()) {
  if (!plan?.ok || !plan.match) return m;
  const next = plan.match;
  const lists = {};
  next.innings.forEach((x, k) => { if (!same(m.innings[k].events, x.events)) lists[k] = diff(m.innings[k].events, x.events); });
  const had = [0, 1].map((team) => new Set(m.teams[team].players.map((p) => p.pid)));
  const added = [];
  [0, 1].forEach((team) => next.teams[team].players.forEach((p) => { if (!had[team].has(p.pid)) added.push([team, p.pid]); }));
  const rec = { ...plan.note, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, time, undo: { lists, added } };
  let fixes = [...(Array.isArray(m.fixes) ? m.fixes : []), rec].slice(-MAX_NOTES);
  // only the newest keep their undo, and never more than the size allows
  let bytes = 0;
  fixes = fixes.map((f, k) => (k < fixes.length - MAX_UNDO && f.undo ? { ...f, undo: undefined } : f)).reverse().map((f) => {
    if (!f.undo) return f;
    bytes += JSON.stringify(f.undo).length;
    return bytes > MAX_UNDO_BYTES ? { ...f, undo: undefined } : f;
  }).reverse();
  return { ...next, fixes: JSON.parse(JSON.stringify(fixes)) };
}

// Can the newest correction be taken back right now?  '' = yes, else why not:
//   'none' nothing to take back, 'old' its undo is no longer kept, 'changed' the match was changed since
//   in a way that does not go with it (an Undo that went back past the fix).
// Balls scored AFTER the fix are fine as long as they still fit once it is taken back ('moved').
export function undoBlock(m) {
  const r = undoFix(m);
  return r.ok ? '' : r.code;
}

// Takes the newest correction back: the event lists are exactly as they were before it (balls
// scored since then stay, if they still fit). Returns { ok, match } or { ok: false, code }.
export function undoFix(m) {
  const fixes = Array.isArray(m?.fixes) ? m.fixes : [];
  const f = fixes[fixes.length - 1];
  if (!f) return { ok: false, code: 'none' };
  if (!f.undo || !f.undo.lists) return { ok: false, code: 'old' };
  let next = m;
  for (const [key, d] of Object.entries(f.undo.lists)) {
    const k = Number(key);
    const cur = m.innings[k]?.events;
    if (!cur || cur.length < d.from + d.n) return { ok: false, code: 'changed' };
    const grown = cur.length !== d.len;
    if (mark(grown ? cur.slice(0, d.len) : cur) !== d.mark) return { ok: false, code: 'changed' };
    const events = [...cur.slice(0, d.from), ...d.old, ...cur.slice(d.from + d.n)];
    next = withInn(next, k, events);
    if (grown) {
      // balls scored since: every one of them must still count once the fix is gone
      const tr = [];
      summarize(next, k, tr);
      const used = new Set(tr.map((x) => x.at));
      const start = events.length - (cur.length - d.len);
      for (let at = start; at < events.length; at++) if (!used.has(at)) return { ok: false, code: 'moved' };
      // ... and still be the same ball: same over, same bowler, a bowler pick still opening its over
      const trNow = [];
      summarize(m, k, trNow);
      const nowAt = new Map(trNow.map((x) => [x.at, x]));
      const shift = events.length - cur.length;
      for (const x of tr) {
        if (x.at < start) continue;
        const y = nowAt.get(x.at - shift);
        if (!y || x.over !== y.over || x.bowler !== y.bowler || !!x.fresh !== !!y.fresh) return { ok: false, code: 'moved' };
      }
    }
  }
  // the other innings must still stand as they are: nothing scored there may fall away,
  // and an innings that was followed by another must still be finished
  for (let j = 0; j < next.innings.length; j++) {
    if (j < next.innings.length - 1 && !summarize(next, j).complete) return { ok: false, code: 'moved' };
    if (Object.prototype.hasOwnProperty.call(f.undo.lists, String(j))) continue;
    const a = [];
    const b = [];
    summarize(m, j, a);
    summarize(next, j, b);
    if (b.length < a.length) return { ok: false, code: 'moved' };
  }
  // players the fix brought in go again, unless something still names them
  const added = Array.isArray(f.undo.added) ? f.undo.added : [];
  if (added.length) {
    const namedNow = new Set();
    next.innings.forEach((x) => x.events.forEach((e) => [e.pid, e.striker, e.nonStriker, e.bowler, e.wicket?.out, e.wicket?.fielder].forEach((p) => p && namedNow.add(p))));
    const gone = (team) => new Set(added.filter(([tm, pid]) => tm === team && !namedNow.has(pid)).map(([, pid]) => pid));
    next = { ...next, teams: next.teams.map((tm, k) => ({ ...tm, players: tm.players.filter((p) => !gone(k).has(p.pid)) })) };
  }
  const rest = fixes.slice(0, -1);
  next = { ...next, fixes: rest };
  if (!rest.length) delete next.fixes;
  return { ok: true, match: next };
}

// The corrections of a match for the "Corrections" list, newest first.
export function fixNotes(m) {
  const fixes = Array.isArray(m?.fixes) ? m.fixes : [];
  return fixes.map((f, k) => ({ id: f.id || String(k), time: f.time, inn: f.inn, pos: f.pos, kind: f.kind, was: f.was || '', now: f.now || '', swap: !!f.swap, bowler: Array.isArray(f.bowler) ? f.bowler : null, newest: k === fixes.length - 1 })).reverse();
}

// Changes whenever a correction is made or taken back: the voice, the milestone cheer and the
// over strip stay quiet for a match that only differs by this.
export const fixStamp = (m) => {
  const fixes = Array.isArray(m?.fixes) ? m.fixes : [];
  return fixes.length ? `${fixes.length}:${fixes[fixes.length - 1].id || fixes[fixes.length - 1].time}` : '';
};

// The same list in plain English for the PDF, oldest first: "1st inns 3.4: W to 1 (14:05)".
// (Each printed line starts with "Corrections: ", so the club website's PDF reader cannot take
// one for a batting or bowling row.)
export function correctionsEnglish(m) {
  return inEnglish(() => fixNotes(m).reverse().map((f) => {
    const two = (m.config?.inningsPerSide || 1) === 2;
    const where = m.innings[f.inn] ? (two ? inningsLabel(m, f.inn) : `${m.teams[m.innings[f.inn].team].name} innings`) : `innings ${f.inn + 1}`;
    const what = [];
    if (f.kind === 'delete') what.push(`ball removed (was ${f.was || '0'})`);
    else if (f.kind === 'insert') what.push(`ball added (${f.now || '0'})`);
    else if (f.was !== f.now) what.push(`${f.was || '0'} changed to ${f.now || '0'}`);
    if (f.bowler) what.push(`bowler ${f.bowler[0]} changed to ${f.bowler[1]}`);
    if (f.swap) what.push('batters swapped');
    if (!what.length) what.push('details changed');
    const d = new Date(f.time);
    const hm = Number.isNaN(d.getTime()) ? '' : ` at ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `${where}, ball ${f.pos}: ${what.join(', ')}${hm}`;
  }));
}

// ---------- match files ----------

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => typeof v === 'string' && v.length <= max;
const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

// What a match file may bring as `fixes`: nothing (older files), or a short list of notes whose
// undo data holds only events the app would accept anyway. okEvent / okPid come from handover.js.
export function okFixes(v, okEvent, okPid) {
  if (v === undefined || v === null) return true;
  if (!Array.isArray(v) || v.length > MAX_NOTES) return false;
  let bytes = 0;
  let undos = 0;
  for (const f of v) {
    if (!isObj(f) || !str(f.time, 40) || !int(f.inn, 3) || !str(f.pos, 12)) return false;
    if (!['edit', 'delete', 'insert'].includes(f.kind) || !str(f.was ?? '', 16) || !str(f.now ?? '', 16)) return false;
    if (f.id != null && !str(f.id, 40)) return false;
    if (f.swap != null && typeof f.swap !== 'boolean') return false;
    if (f.bowler != null && !(Array.isArray(f.bowler) && f.bowler.length === 2 && f.bowler.every((x) => str(x, 80)))) return false;
    if (f.undo == null) continue;
    undos += 1;
    if (!isObj(f.undo) || !isObj(f.undo.lists)) return false;
    for (const [k, d] of Object.entries(f.undo.lists)) {
      if (!['0', '1', '2', '3'].includes(k) || !isObj(d)) return false;
      if (!int(d.from, 100000) || !int(d.n, 100000) || !int(d.len, 100000) || !str(d.mark, 20)) return false;
      if (!Array.isArray(d.old) || d.old.length > 100000 || !d.old.every(okEvent)) return false;
    }
    const added = f.undo.added;
    if (added != null && !(Array.isArray(added) && added.length <= 60 && added.every((x) => Array.isArray(x) && x.length === 2 && (x[0] === 0 || x[0] === 1) && typeof x[1] === 'string' && okPid(x[1])))) return false;
    bytes += JSON.stringify(f.undo).length;
  }
  return undos <= MAX_UNDO && bytes <= MAX_UNDO_BYTES;
}
