// Milestones worth a cheer while scoring: a batter's 50 / 100, a bowler's 3rd / 5th wicket,
// a hat-trick, a 50 / 100 partnership.
//
// Worked out by comparing the innings summary BEFORE an entry with the one AFTER it, so:
//   - opening a saved match fires nothing (there is no "before"),
//   - Undo fires nothing (numbers only go down),
//   - entering the ball again after an Undo fires once more, as it should.
// Pure: no screen, no storage. Returns [{ kind, ... }] in the order they should be read out.

const crossed = (was, now, mark) => was < mark && now >= mark;
const top = (was, now, marks) => marks.filter((m) => crossed(was, now, m)).pop() || null; // 49 -> 104 is a hundred, said once

export function milestones(before, after) {
  if (!before || !after || before.i !== after.i) return [];
  const out = [];

  const batBefore = new Map(before.batters.map((b) => [b.pid, b]));
  for (const b of after.batters) {
    const mark = top(batBefore.get(b.pid)?.runs || 0, b.runs, [50, 100]);
    if (mark) out.push({ kind: mark === 100 ? 'bat100' : 'bat50', name: b.name, runs: b.runs, balls: b.balls });
  }

  const bowlBefore = new Map(before.bowlers.map((b) => [b.pid, b]));
  for (const b of after.bowlers) {
    const was = bowlBefore.get(b.pid);
    if ((b.hatTricks || 0) > (was?.hatTricks || 0)) out.push({ kind: 'hattrick', name: b.name, wk: b.wk, runs: b.runs });
    const mark = top(was?.wk || 0, b.wk, [3, 5]);
    if (mark) out.push({ kind: mark === 5 ? 'bowl5' : 'bowl3', name: b.name, wk: b.wk, runs: b.runs });
  }

  // The stand that was open before this entry: still open now, or just closed by this very ball.
  const k = before.partnerships.length;
  const stand = after.partnerships.length > k ? after.partnerships[k] : after.partnership;
  if (stand && after.partnerships.length <= k + 1) {
    const same = !before.partnership || (before.partnership.a === stand.a && before.partnership.b === stand.b);
    const mark = same ? top(before.partnership?.runs || 0, stand.runs, [50, 100]) : null;
    if (mark) {
      const nameOf = (pid) => after.batters.find((b) => b.pid === pid)?.name || '?';
      out.push({ kind: mark === 100 ? 'stand100' : 'stand50', a: nameOf(stand.a), b: nameOf(stand.b), runs: stand.runs, balls: stand.balls });
    }
  }
  return out;
}

// How far the innings has got, to tell a new entry from an Undo.
export const progress = (s) => s.legal * 1000 + s.runs + s.wickets;
