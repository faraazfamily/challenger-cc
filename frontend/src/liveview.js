// Live score page: turns the snapshot the scorer app sent (data only) into what is shown.
// No React and no wording here except through tr (the site's t), so it is easy to check.

const n0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Cricket rates from runs and legal balls (never from "3.4" read as a decimal).
export const runRate = (runs, balls, bpo = 6) => (n0(balls) > 0 ? ((n0(runs) * bpo) / n0(balls)).toFixed(2) : '-');
export const strikeRate = (runs, balls) => (n0(balls) > 0 ? ((n0(runs) * 100) / n0(balls)).toFixed(1) : '-');

export const scoreText = (inn) => `${n0(inn.runs)}/${n0(inn.wkts)}${inn.declared ? 'd' : ''}`;

// Two innings a side (a Test): the innings carry "1st" / "2nd".
export const twoInnings = (snap) => snap.innings.length > 2 || snap.innings.some((i) => i.no === 2);

export function inningsLabel(snap, inn, tr) {
  const team = snap.teams[inn.team] || '';
  return twoInnings(snap) ? tr(inn.no === 2 ? 'k_live_inns_2' : 'k_live_inns_1', { team }) : team;
}

// The line under the score: what the chasing side needs, who leads, or the toss.
export function situation(snap, tr) {
  const last = snap.innings[snap.innings.length - 1];
  const team = snap.teams[last.team] || '';
  const now = snap.now;
  if (now && now.target != null) {
    if (now.need == null || now.need <= 0) return '';
    return now.balls_left != null ? tr('k_live_need', { runs: now.need, balls: now.balls_left }) : tr('k_live_need_runs', { runs: now.need });
  }
  if (twoInnings(snap) && snap.innings.length >= 2) {
    const total = [0, 0];
    snap.innings.forEach((i) => { total[i.team] += n0(i.runs); });
    const diff = total[last.team] - total[1 - last.team];
    if (diff > 0) return tr('k_live_lead', { team, n: diff });
    if (diff < 0) return tr('k_live_trail', { team, n: -diff });
    return tr('k_live_level');
  }
  if (snap.innings.length === 1 && snap.toss) {
    return tr(snap.toss.elected === 'bat' ? 'k_live_toss_bat' : 'k_live_toss_bowl', { team: snap.teams[snap.toss.winner] || '' });
  }
  return '';
}

// The result sentence. A note the scorer typed by hand is shown as it is.
export function resultText(snap, tr) {
  const r = snap.result;
  if (!r) return '';
  if (r.note) return r.note;
  if (r.type === 'tie') return tr('k_live_tied');
  if (r.type === 'draw') return tr('k_live_drawn');
  if (r.type !== 'win' || r.winner == null) return tr('k_live_no_result');
  const team = snap.teams[r.winner] || '';
  if (r.by === 'runs') return r.n === 1 ? tr('k_live_won_run1', { team }) : tr('k_live_won_runs', { team, n: r.n });
  if (r.by === 'innings') return tr('k_live_won_innings', { team, n: r.n });
  if (r.by === 'wickets') {
    const won = r.n === 1 ? tr('k_live_won_wkt1', { team }) : tr('k_live_won_wkts', { team, n: r.n });
    return r.balls > 0 ? `${won} (${tr('k_live_balls_left', { n: r.balls })})` : won;
  }
  return tr('k_live_won', { team });
}

export const extrasTotal = (e) => n0(e?.wd) + n0(e?.nb) + n0(e?.b) + n0(e?.lb) + n0(e?.pen);

// A ball as the scorer shows it: a dot is written 0.
export const ballLabel = (c) => (c.label === '•' ? '0' : c.label);

// How long to wait before asking again after `fails` failed tries in a row (5 s ... 60 s).
export const retryDelay = (fails) => Math.min(60000, 5000 * 2 ** Math.max(0, fails - 1));
