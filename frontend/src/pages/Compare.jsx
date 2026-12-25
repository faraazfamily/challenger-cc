import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, RotateCw, Swords, Share2, UserX, Users } from 'lucide-react';
import { api, cached } from '../api';
import PlayerPicker from '../components/PlayerPicker';
import { PlayerAvatar } from '../components/PlayerCard';
import { SkeletonRows, EmptyState } from '../components/Feedback';
import { useDialog } from '../components/Dialog';
import { CountUp } from '../motion';
import { totalsFromLog } from '../badges';
import { SUB_LABELS, isRated, tierOf } from '../ratings';
import { sendCard } from '../share';
import { t, tx } from '../i18n';
import '../components/powercard.css'; // the tier colours of the small rating on each photo
import './compare.css';

const bat = (p) => p.career?.batting || {};
const bowl = (p) => p.career?.bowling || {};
const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const digits = (v) => (/^\d{1,9}$/.test(v || '') ? String(Number(v)) : '');

// Matches played, boundaries and the best single innings / spell. The server sends them as
// "card_totals"; an older answer (from the cache) has them worked out from the match log.
function numbers(p) {
  if (p.card_totals) return p.card_totals;
  const log = totalsFromLog(p.match_log);
  return {
    matches: log.matches, fours: bat(p).fours ?? 0, sixes: bat(p).sixes ?? 0,
    highest: log.highest, highest_not_out: !!log.top && !log.top.out,
    best_bowling: log.bestBowl && log.bestBowl.wickets > 0 ? { wickets: log.bestBowl.wickets, runs: log.bestBowl.runs } : null,
  };
}
const subValue = (p, key) => (isRated(p.rating) ? p.rating.subs?.find((s) => s.key === key)?.value ?? null : null);

// Counting stats (runs, wickets, highest) compare as they are: 0 is a real total.
// Rate stats only mean something when the player has actually batted / bowled, so they
// need both players to have data; otherwise nobody gets the point and a short reason is shown.
// (A player who never bowled has economy 0.00 in the data, which used to "win".)
const ROWS = [
  { key: 'matches', label: 'k_matches', higher: true, pick: (p) => numbers(p).matches },
  { key: 'runs', label: 'k_runs', higher: true, pick: (p) => bat(p).runs },
  { key: 'batAvg', label: 'k_batting_avg', higher: true, rate: true, pick: (p) => bat(p).average, has: (p) => bat(p).innings > 0 && num(bat(p).average) !== null, none: (p) => (bat(p).innings > 0 ? 'k_not_out' : 'k_did_not_bat') },
  { key: 'sr', label: 'k_strike_rate', higher: true, rate: true, pick: (p) => bat(p).strikeRate, has: (p) => bat(p).innings > 0, none: () => 'k_did_not_bat' },
  { key: 'hs', label: 'k_highest_score', higher: true, pick: (p) => bat(p).highestScore, show: (p) => `${bat(p).highestScore ?? 0}${numbers(p).highest_not_out && bat(p).innings > 0 ? '*' : ''}` },
  { key: 'fours', label: 'k_fours', higher: true, pick: (p) => numbers(p).fours },
  { key: 'sixes', label: 'k_sixes', higher: true, pick: (p) => numbers(p).sixes },
  { key: 'wkts', label: 'k_wickets', higher: true, pick: (p) => bowl(p).wickets },
  { key: 'econ', label: 'k_economy', higher: false, rate: true, pick: (p) => bowl(p).economy, has: (p) => bowl(p).innings > 0 && num(bowl(p).overs) > 0, none: () => 'k_did_not_bowl' },
  // most wickets first, then fewest runs: 3/14 is better than 3/20 and than 2/5
  { key: 'best', label: 'k_best_bowling', higher: true, rate: true, pick: (p) => { const b = numbers(p).best_bowling; return b ? b.wickets * 1000 - Math.min(999, b.runs) : null; }, has: (p) => !!numbers(p).best_bowling, show: (p) => `${numbers(p).best_bowling.wickets}/${numbers(p).best_bowling.runs}`, none: (p) => (bowl(p).innings > 0 ? 'k_no_wickets' : 'k_did_not_bowl') },
  { key: 'bowlAvg', label: 'k_bowling_avg', higher: false, rate: true, pick: (p) => bowl(p).average, has: (p) => bowl(p).wickets > 0, none: (p) => (bowl(p).innings > 0 ? 'k_no_wickets' : 'k_did_not_bowl') },
  { key: 'field', label: 'k_fielding', higher: true, rate: true, pick: (p) => fieldingLevel(p.fielding_notes).rank, has: (p) => fieldingLevel(p.fielding_notes).rank > 0, show: (p) => fieldingLevel(p.fielding_notes).label, none: () => 'k_not_rated' },
];

// The power-card ratings, out of 99. A rating the player does not have yet is not compared.
const RATING_ROWS = [
  { key: 'overall', label: 'k_pc_overall', higher: true, rate: true, pick: (p) => (isRated(p.rating) ? p.rating.overall : null), has: (p) => isRated(p.rating), none: () => 'k_pc_not_rated' },
  ...Object.keys(SUB_LABELS).map((key) => ({
    key: `r_${key}`, label: SUB_LABELS[key], higher: true, rate: true, pick: (p) => subValue(p, key), has: (p) => subValue(p, key) !== null,
    none: (p) => (!isRated(p.rating) ? 'k_pc_not_rated' : key === 'bowling' || key === 'control' ? 'k_did_not_bowl' : 'k_did_not_bat'),
  })),
];

function fieldingLevel(notes) {
  const text = (notes || '').toLowerCase();
  if (!text) return { label: t('k_not_rated'), rank: 0 };
  if (/best|excellent|outstanding/.test(text)) return { label: t('k_excellent'), rank: 4 };
  if (/good|strong|safe/.test(text)) return { label: t('k_good'), rank: 3 };
  if (/average|decent|okay/.test(text)) return { label: t('k_fair'), rank: 2 };
  if (/poor|weak|bad/.test(text)) return { label: t('k_poor'), rank: 1 };
  return { label: notes, rank: 2 };
}

// One row: who leads ('a' | 'b' | null), what to show, and how wide each side of the bar is.
function compareRow(row, a, b) {
  const okA = row.has ? row.has(a) : true;
  const okB = row.has ? row.has(b) : true;
  const va = num(row.pick(a)) ?? 0;
  const vb = num(row.pick(b)) ?? 0;
  const label = (p, ok) => (!ok ? t(row.none(p)) : row.show ? row.show(p) : tx(row.pick(p)) ?? 0);
  const out = { showA: label(a, okA), showB: label(b, okB), lead: null, share: 50, gap: 0, compared: okA && okB };
  if (!out.compared) return out;
  if (va !== vb) out.lead = (row.higher ? va > vb : va < vb) ? 'a' : 'b';
  const sa = Math.max(0, row.higher ? va : vb); // lower is better: the other player's number is this side's "strength"
  const sb = Math.max(0, row.higher ? vb : va);
  out.share = sa + sb > 0 ? Math.round((sa / (sa + sb)) * 100) : 50;
  out.gap = Math.abs(out.share - 50);
  return out;
}

// The one-line verdict, built from the rows: who is ahead, by how many, and where the gap is widest.
function verdictLine(rows, me, other) {
  const aWins = rows.filter((r) => r.lead === 'a').length;
  const bWins = rows.filter((r) => r.lead === 'b').length;
  if (numbers(me).matches === 0 && numbers(other).matches === 0) return { aWins, bWins, line: t('k_cmp_verdict_none') };
  if (aWins === bWins) return { aWins, bWins, line: t('k_cmp_verdict_level', { x: aWins, y: bWins }) };
  const side = aWins > bWins ? 'a' : 'b';
  const widest = rows.filter((r) => r.lead === side).sort((x, y) => y.gap - x.gap)[0];
  return {
    aWins, bWins,
    line: t('k_cmp_verdict_lead', { name: side === 'a' ? me.name : other.name, x: Math.max(aWins, bWins), y: Math.min(aWins, bWins), stat: t(widest.label) }),
  };
}

function DuelRows({ rows, from = 0 }) {
  return rows.map((r, i) => (
    <div key={r.key} className={`duel-row ${r.compared ? '' : 'off'}`} style={{ '--i': from + i, '--share': `${r.share}%` }}>
      <div className="duel-values">
        <span className={r.lead === 'a' ? 'win' : ''}>{r.showA}</span>
        <em>{t(r.label)}</em>
        <span className={r.lead === 'b' ? 'win' : ''}>{r.showB}</span>
      </div>
      <div className="duel-bar" aria-hidden="true">
        <span className={`a ${r.lead === 'a' ? 'win' : ''}`} />
        <span className={`b ${r.lead === 'b' ? 'win' : ''}`} />
      </div>
      {!r.compared && <div className="duel-note">{t('k_not_compared')}</div>}
    </div>
  ));
}

function DuelPlayer({ player, ahead, right }) {
  const rated = isRated(player.rating);
  return (
    <Link to={`/players/${player.id}`} className={`duel-player ${right ? 'right' : ''} ${ahead ? 'ahead' : ''}`}>
      <span className="cmp-photo">
        <PlayerAvatar player={player} className="duel-avatar" />
        {rated && <b className={`cmp-ovr tier-${tierOf(player.rating)}`} dir="ltr" title={t('k_pc_badge', { n: player.rating.overall })}>{player.rating.overall}</b>}
      </span>
      <strong>{player.name}</strong>
      <span>{tx(player.role)}</span>
    </Link>
  );
}

function Duel({ me, other }) {
  const rows = ROWS.map((r) => ({ ...r, ...compareRow(r, me, other) }));
  const ratingRows = me.rating || other.rating ? RATING_ROWS.map((r) => ({ ...r, ...compareRow(r, me, other) })) : [];
  const { aWins, bWins, line } = verdictLine([...rows, ...ratingRows], me, other);
  const verdict = aWins === bWins ? t('k_level_overall') : t('k_is_ahead', { name: aWins > bWins ? me.name : other.name });
  return (
    <div className="duel" key={`${me.id}-${other.id}`}>
      <div className="duel-head">
        <DuelPlayer player={me} ahead={aWins > bWins} />
        <div className="duel-score">
          <span className="duel-points" dir="ltr"><b><CountUp value={aWins} /></b><i>–</i><b><CountUp value={bWins} /></b></span>
          <span className="duel-verdict">{verdict}</span>
        </div>
        <DuelPlayer player={other} ahead={bWins > aWins} right />
      </div>
      <p className="cmp-verdict" role="status">{line}</p>

      <div className="duel-rows">
        <div className="cmp-group">{t('k_cmp_numbers')}</div>
        <DuelRows rows={rows} />
        {ratingRows.length > 0 && (
          <>
            <div className="cmp-group">{t('k_cmp_ratings')}</div>
            <DuelRows rows={ratingRows} from={rows.length} />
          </>
        )}
      </div>
      <p className="duel-foot">{t('k_duel_foot')}</p>
    </div>
  );
}

// Sends the page's own address (it carries both players) to the share sheet, or copies it.
function ShareLink({ me, other }) {
  const { toast } = useDialog();
  async function share() {
    const outcome = await sendCard({ blob: null, text: t('k_cmp_share_text', { a: me.name, b: other.name }), link: window.location.href, fileName: '', lastTry: true });
    if (outcome === 'copied') toast(t('k_link_copied'), 'success');
    if (outcome === 'failed') toast(t('k_sh_copy_fail'), 'error');
  }
  return (
    <div className="cmp-share">
      <button type="button" className="btn share-btn" onClick={share}><Share2 size={17} aria-hidden="true" /><span>{t('k_cmp_share')}</span></button>
    </div>
  );
}

const NOT_FOUND = 'Player not found'; // what the API answers for an id that is not in the squad

export default function Compare() {
  // The two players live in the URL (/compare?a=3&b=7), so a comparison survives a refresh and can be shared.
  const [params, setParams] = useSearchParams();
  const rawA = params.get('a') || '';
  const rawB = params.get('b') || '';
  const aId = digits(rawA);
  const bId = digits(rawB);
  const same = aId !== '' && aId === bId;
  const [squad, setSquad] = useState(() => cached('/api/players') || []);
  const [pair, setPair] = useState(null); // { a, b }: full player records, or null for an id that does not exist
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => { api.getPlayers().then(setSquad).catch(() => {}); }, []);

  useEffect(() => {
    setError('');
    if (!aId || !bId || same) {
      setPair(null);
      return undefined;
    }
    let cancelled = false;
    // an id that is not in the squad is an answer (null), not a failure of the whole page
    const one = (id) => api.getPlayer(id).catch((e) => { if (e.message === tx(NOT_FOUND)) return null; throw e; });
    Promise.all([one(aId), one(bId)])
      .then(([a, b]) => { if (!cancelled) setPair({ a, b, ids: `${aId}|${bId}` }); })
      .catch((e) => { if (!cancelled) { setPair(null); setError(e.message || t('k_load_players_fail')); } });
    return () => { cancelled = true; };
  }, [aId, bId, same, retry]);

  const setPlayer = (key, id) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    next.set(key, id);
    return next;
  }, { replace: true });
  const swap = () => setParams({ ...(bId && { a: bId }), ...(aId && { b: aId }) }, { replace: true });

  const loaded = pair && pair.ids === `${aId}|${bId}`;
  // letters in the address, or a player who has left the squad
  const unknown = (rawA !== '' && !aId) || (rawB !== '' && !bId) || (loaded && (!pair.a || !pair.b));
  const ready = loaded && pair.a && pair.b;

  let body;
  if (same) body = <EmptyState icon={Users} title={t('k_cmp_same')}>{t('k_cmp_same_msg')}</EmptyState>;
  else if (unknown) body = <EmptyState icon={UserX} title={t('k_player_not_found')}>{t('k_cmp_unknown_msg')}</EmptyState>;
  else if (error) body = null;
  else if (ready) body = <><Duel me={pair.a} other={pair.b} /><ShareLink me={pair.a} other={pair.b} /></>;
  else if (aId && bId) body = <SkeletonRows rows={4} />;
  else body = <EmptyState icon={Swords} title={t('k_pick_two')}>{t('k_pick_two_msg')}</EmptyState>;

  return (
    <div className="container section">
      <h2 data-reveal>{t('k_comparison')}</h2>
      <p className="compare-intro">{t('k_compare_intro')}</p>

      <div className="compare-pickers">
        <PlayerPicker label={t('k_player_1')} players={squad} value={aId} disabledId={bId} onChange={(id) => setPlayer('a', id)} />
        <button type="button" className="compare-swap" onClick={swap} disabled={!aId && !bId} aria-label={t('k_swap_players')}><ArrowLeftRight size={18} /></button>
        <PlayerPicker label={t('k_player_2')} players={squad} value={bId} disabledId={aId} onChange={(id) => setPlayer('b', id)} />
      </div>

      {error && !same && !unknown && (
        <div className="inline-error" role="alert">
          <span>{error}. {t('k_check_conn')}</span>
          <button type="button" className="btn btn-secondary btn-sm btn-icon" onClick={() => setRetry((n) => n + 1)}><RotateCw size={14} aria-hidden="true" /> {t('k_try_again')}</button>
        </div>
      )}
      {body}
    </div>
  );
}
