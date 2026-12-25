// The result picture: both sides, the result, each side's best batter and bowler, date and ground,
// drawn on a 1080 x 1350 canvas (the tall shape WhatsApp and Instagram show whole).
// cardData() is plain numbers and names (tested); drawCard() only paints them.
import { summarize, matchResult, scoreString, situation } from './engine.js';

export const CARD_W = 1080;
export const CARD_H = 1350;

const bestBatter = (rows) => rows.filter((b) => b.balls || b.runs)
  .sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
const bestBowler = (rows) => rows.filter((b) => b.legal || b.wd || b.nb)
  .sort((a, b) => b.wk - a.wk || a.runs - b.runs || b.legal - a.legal)[0] || null;

export function cardData(match) {
  const sums = match.innings.map((_, i) => summarize(match, i));
  const res = matchResult(match);
  const sides = match.teams.map((team, k) => {
    const bat = bestBatter(sums.filter((s) => s.team === k).flatMap((s) => s.batters));
    const bowl = bestBowler(sums.filter((s) => s.team !== k).flatMap((s) => s.bowlers));
    return {
      name: team.name,
      score: scoreString(match, k) || null, // null: did not bat
      won: !!res.done && res.type === 'win' && res.winner === k,
      batter: bat ? { name: bat.name, figures: `${bat.runs}${bat.status === 'out' ? '' : '*'} (${bat.balls})` } : null,
      bowler: bowl ? { name: bowl.name, figures: `${bowl.wk}/${bowl.runs} (${bowl.overs})` } : null,
    };
  });
  return {
    sides,
    done: !!res.done,
    result: res.done ? res.text : situation(match) || '',
    date: match.meta?.date || '',
    venue: match.meta?.venue || '',
    format: match.config?.format || '',
    overs: match.config?.overs || null,
  };
}

export function cardName(match) {
  const name = match.teams.map((x) => x.name).join(' vs ').replace(/[^\w ]+/g, '').replace(/\s+/g, ' ').trim();
  return `${/[A-Za-z0-9]/.test(name) ? name : 'result'}.png`;
}

// ---------- painting ----------
// words: { title, batter, bowler, dnb, vs, footer, meta[] } already in the app's language.
// fonts: { display, body } CSS font-family lists; rtl flips the layout (Arabic, Urdu).
export function drawCard(ctx, data, { words, fonts, rtl = false, crest = null }) {
  const W = CARD_W;
  const H = CARD_H;
  const P = 70;
  const sky = '#3bb6dc';
  const skyLight = '#67d4f0';
  const startX = rtl ? W - P : P;
  const endX = rtl ? P : W - P;
  const font = (weight, size, family) => `${weight} ${size}px ${family}`;

  // text in the reading direction of the app; shrinks, then trims, to stay inside maxW
  function text(str, x, y, { weight = 600, size = 40, family = fonts.body, color = '#fff', align = 'start', maxW = W - 2 * P, min = 0.6 } = {}) {
    let s = String(str ?? '');
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = align;
    ctx.fillStyle = color;
    let px = size;
    ctx.font = font(weight, px, family);
    while (ctx.measureText(s).width > maxW && px > size * min) { px -= 2; ctx.font = font(weight, px, family); }
    while (s.length > 1 && ctx.measureText(s).width > maxW) s = `${s.slice(0, -2).trimEnd()}…`;
    ctx.fillText(s, x, y);
    return ctx.measureText(s).width;
  }
  // scores and figures always read left to right ("154/6 (20.0)"), sitting at the far edge
  function figures(str, y, { weight = 700, size = 40, family = fonts.body, color = '#fff', maxW = 400 } = {}) {
    ctx.direction = 'ltr';
    ctx.textAlign = rtl ? 'left' : 'right';
    ctx.fillStyle = color;
    let px = size;
    ctx.font = font(weight, px, family);
    while (ctx.measureText(str).width > maxW && px > size * 0.5) { px -= 2; ctx.font = font(weight, px, family); }
    ctx.fillText(str, endX, y);
    return ctx.measureText(str).width;
  }
  function box(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // background: the app's navy, a sky-blue wash from the top and the jersey stripe. Only
  // top-to-bottom shading (every pixel row is one colour), which keeps the PNG small to send.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1b3a56');
  bg.addColorStop(0.22, '#16213a');
  bg.addColorStop(1, '#0d1018');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.strokeStyle = skyLight;
  ctx.lineWidth = 46;
  for (let k = -2; k < 9; k++) { ctx.beginPath(); ctx.moveTo(k * 210, H); ctx.lineTo(k * 210 + 520, H - 900); ctx.stroke(); }
  ctx.restore();
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, 14);
  ctx.fillRect(0, H - 14, W, 14);

  // header: crest, title, date and ground
  const crestSize = 112;
  let headX = startX;
  if (crest) {
    try {
      ctx.drawImage(crest, rtl ? W - P - crestSize : P, 62, crestSize, crestSize);
      headX = rtl ? W - P - crestSize - 26 : P + crestSize + 26;
    } catch { /* no crest: the title starts at the edge */ }
  }
  const headW = W - 2 * P - (crest ? crestSize + 26 : 0);
  // each part keeps its own reading direction (an Arabic date next to an English ground)
  text(words.title, headX, 112, { weight: 800, size: 58, family: fonts.display, color: skyLight, maxW: headW });
  text(words.meta.filter(Boolean).map((part) => `\u2068${part}\u2069`).join('  ·  '), headX, 160, { weight: 500, size: 31, color: '#b9c7de', maxW: headW });

  // the two sides
  let y = 236;
  data.sides.forEach((side, k) => {
    const h = 372;
    box(P - 26, y, W - 2 * (P - 26), h, 30);
    ctx.fillStyle = side.won ? 'rgba(59,182,220,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.lineWidth = side.won ? 4 : 2;
    ctx.strokeStyle = side.won ? sky : 'rgba(255,255,255,0.14)';
    ctx.stroke();

    const scoreW = figures(side.score || words.dnb, y + 104, { weight: 800, size: side.score ? 86 : 44, family: fonts.display, color: side.won ? skyLight : '#fff', maxW: 520 });
    text(side.name, startX, y + 100, { weight: 800, size: 74, family: fonts.display, maxW: W - 2 * P - scoreW - 36, min: 0.55 });

    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(P, y + 140, W - 2 * P, 2);

    [[words.batter, side.batter], [words.bowler, side.bowler]].forEach(([label, row], n) => {
      const ry = y + 196 + n * 104;
      text(label, startX, ry, { weight: 700, size: 26, color: sky });
      if (row) {
        const fw = figures(row.figures, ry + 52, { weight: 700, size: 44, color: '#fff', maxW: 380 });
        text(row.name, startX, ry + 52, { weight: 600, size: 44, color: '#eef4fb', maxW: W - 2 * P - fw - 30 });
      } else {
        text('—', startX, ry + 52, { weight: 600, size: 44, color: '#8fa3bb' });
      }
    });
    y += h + (k === 0 ? 62 : 0);
    if (k === 0) text(words.vs, W / 2, y - 16, { weight: 800, size: 34, family: fonts.display, color: '#8fa3bb', align: 'center' });
  });

  // the result, in a band of the club's blue
  y += 34;
  const lines = wrap(ctx, data.result || words.title, font(800, 54, fonts.display), W - 2 * P - 40, 2);
  const bandH = lines.length > 1 ? 178 : 124;
  box(P - 26, y, W - 2 * (P - 26), bandH, 26);
  const band = ctx.createLinearGradient(0, y, 0, y + bandH);
  band.addColorStop(0, skyLight);
  band.addColorStop(1, sky);
  ctx.fillStyle = band;
  ctx.fill();
  lines.forEach((line, n) => text(line, W / 2, y + (lines.length > 1 ? 72 : 80) + n * 62, { weight: 800, size: 54, family: fonts.display, color: '#071018', align: 'center', maxW: W - 2 * P - 40 }));

  text(words.footer, W / 2, H - 46, { weight: 600, size: 28, color: '#8fa3bb', align: 'center' });
}

// Breaks a sentence over at most `max` lines of the given width (the last one is trimmed by text()).
function wrap(ctx, str, fontStr, maxW, max) {
  ctx.font = fontStr;
  const words = String(str).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const tryLine = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(tryLine).width > maxW && lines.length < max - 1) { lines.push(line); line = w; } else line = tryLine;
  }
  if (line) lines.push(line);
  return lines;
}
