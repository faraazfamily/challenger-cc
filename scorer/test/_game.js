// A tiny match builder shared by the chart and story tests (no tests of its own).
import * as E from '../src/engine.js';

export function game({ format = 'Custom', overs = 3, pps = 11, ...cfg } = {}) {
  const base = E.defaultConfig(format);
  let m = E.createMatch({
    config: { ...base, format, ...(format === 'Test' ? {} : { overs, maxBowlerOvers: null }), playersPerSide: pps, ...cfg },
    teams: [{ name: 'Asad', players: [] }, { name: 'Hamid', players: [] }],
    toss: { winner: 0, elected: 'bat' },
    meta: { date: '2026-12-25', venue: 'Eidgah' },
  });
  const pid = (team, name) => { const r = E.withPlayer(m, team, { name }); m = r.m; return r.pid; };
  const bat = () => m.innings[m.innings.length - 1].team;
  const sum = () => E.summarize(m, m.innings.length - 1);
  const g = {
    get m() { return m; },
    set m(v) { m = v; },
    sum,
    ev(e) { m = E.addEvent(m, e); return g; },
    open: (s, n, b) => g.ev({ t: 'open', striker: pid(bat(), s), nonStriker: pid(bat(), n), bowler: pid(1 - bat(), b) }),
    ball: (runs = 0, extra = {}) => g.ev({ t: 'ball', runs, boundary: runs === 4 || runs === 6 ? runs : undefined, ...extra }),
    out: (type = 'bowled', extra = {}) => g.ev({ t: 'ball', runs: extra.runs || 0, extra: extra.extra, wicket: { type, out: null, fielder: null } }),
    batter: (name) => g.ev({ t: 'bat', pid: pid(bat(), name) }),
    bowler: (name) => g.ev({ t: 'bowler', pid: pid(1 - bat(), name) }),
    retire: (name, hurt) => g.ev({ t: 'retire', pid: pid(bat(), name), hurt }),
    next: () => { m = E.startNext(m); return g; },
    // these runs ball after ball; 'W' is a wicket (bowled) and brings the next batter in
    seq(list) {
      let n = sum().batters.length;
      for (const r of list) {
        if (sum().complete) break;
        if (sum().needs === 'batter') g.batter(`N${n++}`);
        if (sum().needs === 'bowler') g.bowler(sum().lastBowler === pid(1 - bat(), 'X') ? 'Y' : 'X');
        if (r === 'W') g.out(); else g.ball(r);
      }
      return g;
    },
  };
  return g;
}
