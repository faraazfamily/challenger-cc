import { t } from './i18n';

// The share picture of a tournament's points table (kind 'table' in share.js, which hands over
// its drawing kit "k"): position, team, played, points and net run rate, the club's row lit up.
// card: { kind: 'table', clubName, title, table: rows from GET /api/tournaments/:id/table }

const W = 1080;
const SKY_LIGHT = '#67d4f0';
const MUTED = '#a9bbd1';
const MAX_ROWS = 8;

// The rows that fit: the top ones, and the club's own row in the last place when it is lower.
export function tableShareRows(rows, max = MAX_ROWS) {
  const list = Array.isArray(rows) ? rows : [];
  if (list.length <= max) return list;
  const top = list.slice(0, max);
  const club = list.find((r) => r.club);
  if (club && !top.includes(club)) top[max - 1] = club;
  return top;
}

export function drawTable(k, ctx, { table, clubName, title }, crest) {
  k.background();
  k.header(crest, clubName);
  k.line(title || t('k_tt_title'), W / 2, 396, { size: 66, min: 36, weight: 800, color: SKY_LIGHT, max: W - 200 });

  const rows = tableShareRows(table);
  const left = 70;
  const right = W - 70;
  const h = 82;
  const gap = 10;
  // columns from the far edge inwards: NRR, points, played (mirrored for Arabic and Urdu)
  const colW = [190, 120, 100];
  const edge = (n) => { // the far edge of far column n, 0 = the one at the very edge
    const off = colW.slice(0, n).reduce((a, b) => a + b, 0) + 24;
    return k.rtl ? left + off : right - off;
  };
  const farAlign = k.rtl ? 'left' : 'right';
  const near = k.rtl ? right - 24 : left + 24;
  const nameX = k.rtl ? near - 78 : near + 78;
  const nameRoom = right - left - 24 - 78 - colW.reduce((a, b) => a + b, 0) - 40;

  const headY = 462;
  k.line(t('k_tt_team'), nameX, headY, { size: 26, weight: 700, family: 'body', color: MUTED, max: nameRoom, align: 'start' });
  [t('k_tt_col_nrr'), t('k_tt_col_pts'), t('k_tt_col_p')].forEach((label, n) => {
    k.line(label, edge(n), headY, { size: 26, weight: 700, family: 'body', color: MUTED, max: colW[n] - 20, align: farAlign });
  });

  rows.forEach((r, i) => {
    const y = 482 + i * (h + gap);
    k.box(left, y, right - left, h, 20, r.club ? 'rgba(59,182,220,0.24)' : 'rgba(255,255,255,0.06)', r.club ? SKY_LIGHT : 'rgba(103,212,240,0.2)');
    const base = y + 56;
    k.line(r.rank, k.rtl ? near - 30 : near + 30, base, { size: 40, weight: 800, color: r.qualifies ? '#7be3ad' : MUTED, max: 60, ltr: true });
    k.line(r.name, nameX, base, { size: 40, min: 22, weight: 700, color: '#fff', max: nameRoom, align: 'start' });
    k.line(r.nrr_text, edge(0), base, { size: 36, weight: 700, color: r.nrr > 0 ? '#7be3ad' : r.nrr < 0 ? '#ff9d91' : MUTED, max: colW[0] - 20, align: farAlign, ltr: true });
    k.line(r.points, edge(1), base, { size: 46, weight: 800, color: SKY_LIGHT, max: colW[1] - 20, align: farAlign, ltr: true });
    k.line(r.played, edge(2), base, { size: 36, weight: 700, color: '#fff', max: colW[2] - 20, align: farAlign, ltr: true });
  });
  if (rows.length === 0) k.line(t('k_tt_no_games'), W / 2, 620, { size: 40, weight: 600, family: 'body', color: MUTED, max: W - 200 });
  k.footer();
}
