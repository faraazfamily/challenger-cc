// Achievement badges, worked out in the browser from numbers the API already sends:
// the profile's match log (GET /api/players/:id -> match_log) or the squad list's small
// "totals" block (GET /api/players). No React in here, so it is easy to test and reuse.

// Career numbers out of the match log rows (one row per innings batted or bowled, newest first).
export function totalsFromLog(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const sum = {
    matches: new Set(list.map((r) => r.match_id)).size,
    runs: 0, wickets: 0, sixes: 0, highest: 0, best_wickets: 0,
    thirties: 0, fifties: 0, hundreds: 0, ducks: 0,
    top: null,      // the innings with the highest score: { runs, out, opponent, match_id }
    bestBowl: null, // the best spell: most wickets, then fewest runs: { wickets, runs, opponent, match_id }
  };
  list.forEach((row) => {
    const { bat, bowl } = row;
    if (bat) {
      sum.runs += bat.runs;
      sum.sixes += bat.sixes;
      if (bat.runs >= 100) sum.hundreds += 1;
      else if (bat.runs >= 50) sum.fifties += 1;
      else if (bat.runs >= 30) sum.thirties += 1;
      if (bat.runs === 0 && bat.out) sum.ducks += 1;
      // same score: the not-out one is the better innings
      if (!sum.top || bat.runs > sum.top.runs || (bat.runs === sum.top.runs && sum.top.out && !bat.out)) {
        sum.top = { runs: bat.runs, out: bat.out, opponent: row.opponent, match_id: row.match_id };
      }
    }
    if (bowl) {
      sum.wickets += bowl.wickets;
      if (!sum.bestBowl || bowl.wickets > sum.bestBowl.wickets
        || (bowl.wickets === sum.bestBowl.wickets && bowl.runs < sum.bestBowl.runs)) {
        sum.bestBowl = { wickets: bowl.wickets, runs: bowl.runs, opponent: row.opponent, match_id: row.match_id };
      }
    }
  });
  sum.highest = sum.top ? sum.top.runs : 0;
  sum.best_wickets = sum.bestBowl ? sum.bestBowl.wickets : 0;
  return sum;
}

// The last few batting innings, newest first: [{ runs, out, match_id, opponent }]
export function recentForm(rows, count = 5) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r.bat).slice(0, count)
    .map((r) => ({ runs: r.bat.runs, out: r.bat.out, match_id: r.match_id, opponent: r.opponent, inn: r.inn }));
}

// One line per badge. stat: which total it looks at; at: the number to reach.
// once: a single-innings feat (the "needed" text shows the target, not what is left to add).
// rank: which badge is the better one to show when only one fits (squad cards).
const DEFS = [
  { id: 'century', stat: 'highest', at: 100, once: true, rank: 100, tier: 'gold', icon: 'crown', label: 'k_bdg_century', need: 'k_bdg_need_score' },
  { id: 'five_wkts', stat: 'best_wickets', at: 5, once: true, rank: 95, tier: 'gold', icon: 'flame', label: 'k_bdg_five_wkts', need: 'k_bdg_need_haul' },
  { id: 'runs_1000', stat: 'runs', at: 1000, rank: 90, tier: 'legend', icon: 'trophy', label: 'k_bdg_runs', need: 'k_bdg_need_runs' },
  { id: 'wkts_50', stat: 'wickets', at: 50, rank: 85, tier: 'gold', icon: 'award', label: 'k_bdg_wkts', need: 'k_bdg_need_wkts' },
  { id: 'runs_500', stat: 'runs', at: 500, rank: 80, tier: 'gold', icon: 'trophy', label: 'k_bdg_runs', need: 'k_bdg_need_runs' },
  { id: 'sixes_50', stat: 'sixes', at: 50, rank: 75, tier: 'gold', icon: 'zap', label: 'k_bdg_sixes', need: 'k_bdg_need_sixes' },
  { id: 'fifty', stat: 'highest', at: 50, once: true, rank: 70, tier: 'silver', icon: 'star', label: 'k_bdg_fifty', need: 'k_bdg_need_score' },
  { id: 'three_wkts', stat: 'best_wickets', at: 3, once: true, rank: 65, tier: 'silver', icon: 'target', label: 'k_bdg_three_wkts', need: 'k_bdg_need_haul' },
  { id: 'wkts_25', stat: 'wickets', at: 25, rank: 60, tier: 'silver', icon: 'award', label: 'k_bdg_wkts', need: 'k_bdg_need_wkts' },
  { id: 'runs_250', stat: 'runs', at: 250, rank: 55, tier: 'silver', icon: 'trophy', label: 'k_bdg_runs', need: 'k_bdg_need_runs' },
  { id: 'matches_25', stat: 'matches', at: 25, rank: 50, tier: 'silver', icon: 'medal', label: 'k_bdg_matches', need: 'k_bdg_need_matches' },
  { id: 'wkts_10', stat: 'wickets', at: 10, rank: 40, tier: 'bronze', icon: 'award', label: 'k_bdg_wkts', need: 'k_bdg_need_wkts' },
  { id: 'runs_100', stat: 'runs', at: 100, rank: 35, tier: 'bronze', icon: 'trophy', label: 'k_bdg_runs', need: 'k_bdg_need_runs' },
  { id: 'matches_10', stat: 'matches', at: 10, rank: 30, tier: 'bronze', icon: 'medal', label: 'k_bdg_matches', need: 'k_bdg_need_matches' },
];

// How the profile lists them: batting, bowling, then appearances.
const ORDER = ['fifty', 'century', 'runs_100', 'runs_250', 'runs_500', 'runs_1000', 'sixes_50',
  'three_wkts', 'five_wkts', 'wkts_10', 'wkts_25', 'wkts_50', 'matches_10', 'matches_25'];

export function joinedYear(joined) {
  const year = Number(String(joined || '').slice(0, 4));
  return year > 1900 ? year : null;
}

// Every badge for one player, earned or not:
// { id, earned, tier, icon, rank, label, labelVars, need, needVars }  (label / need are translation keys)
export function badgesFor(totals, joined) {
  const have = totals || {};
  const list = ORDER.map((id) => {
    const def = DEFS.find((d) => d.id === id);
    const value = Number(have[def.stat]) || 0;
    const earned = value >= def.at;
    return {
      id: def.id, earned, tier: def.tier, icon: def.icon, rank: def.rank,
      label: def.label, labelVars: { n: def.at },
      need: earned ? null : def.need,
      needVars: earned ? null : { n: def.once ? def.at : def.at - value },
    };
  });
  const year = joinedYear(joined);
  if (year) {
    list.push({ id: 'since', earned: true, tier: 'club', icon: 'calendar', rank: 1, label: 'k_bdg_since', labelVars: { year }, need: null, needVars: null });
  }
  return list;
}

// The one badge worth showing when there is room for a single one; null when none is earned.
export function bestBadge(totals, joined) {
  return badgesFor(totals, joined).filter((b) => b.earned).sort((a, b) => b.rank - a.rank)[0] || null;
}
