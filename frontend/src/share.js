import { assetUrl } from './api';
import { t, tx, formatDate } from './i18n';
import { drawPower } from './sharePower';
import { drawTable } from './shareTable';

// Share cards: a 1080 x 1350 picture (the size WhatsApp and Instagram show without cropping)
// drawn on a canvas in the club's colours, for a player, a match or the record book.
// Nothing here talks to the server except to fetch the player's photo.

export const CARD_W = 1080;
export const CARD_H = 1350;

const INK = '#0b0d14';
const NAVY = '#1b2a48';
const SKY = '#3bb6dc';
const SKY_LIGHT = '#67d4f0';
const MUTED = '#a9bbd1';
const WON = '#2fbf7a';
const LOST = '#e4604f';

const hasText = (v) => v != null && String(v).trim() !== '' && v !== 'null' && v !== 'undefined';

// An image that never rejects: null when it is missing, blocked or too slow.
// cors asks the API host for a copy the canvas is allowed to read back.
function loadImage(src, cors, ms = 7000) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    if (cors) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    setTimeout(() => finish(null), ms);
    img.src = src;
  });
}

// The page's own fonts (they change with the language), loaded before anything is drawn so
// Hindi, Marathi, Arabic and Urdu come out in the right letters and not as boxes.
async function pageFonts(sample) {
  const css = getComputedStyle(document.documentElement);
  const display = css.getPropertyValue('--font-display').trim() || 'sans-serif';
  const body = css.getPropertyValue('--font-body').trim() || 'sans-serif';
  if (document.fonts?.load) {
    const wait = Promise.all([
      document.fonts.load(`700 60px ${display}`, sample),
      document.fonts.load(`800 60px ${display}`, sample),
      document.fonts.load(`600 30px ${body}`, sample),
    ]).then(() => document.fonts.ready).catch(() => {});
    await Promise.race([wait, new Promise((r) => setTimeout(r, 3000))]);
  }
  return { display, body };
}

// A small drawing kit bound to one canvas.
function kit(ctx, fonts) {
  const rtl = document.documentElement.dir === 'rtl';
  const font = (weight, size, family) => `${weight} ${size}px ${family === 'body' ? fonts.body : fonts.display}`;

  // Draws one line, shrinking the letters until it fits; "…" as the last resort.
  function line(text, x, y, o) {
    const { size, min = Math.round(size * 0.5), weight = 700, family = 'display', color = '#fff', max = CARD_W - 120, align = 'center', ltr = false } = o;
    let str = String(text);
    ctx.direction = ltr ? 'ltr' : (rtl ? 'rtl' : 'ltr');
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    let px = size;
    ctx.font = font(weight, px, family);
    while (px > min && ctx.measureText(str).width > max) {
      px -= 2;
      ctx.font = font(weight, px, family);
    }
    while (str.length > 2 && ctx.measureText(str).width > max) str = `${str.slice(0, -2).trimEnd()}…`;
    ctx.fillText(str, x, y);
    return px;
  }

  // Wraps on spaces into at most maxLines lines; returns the y after the last one.
  function wrapped(text, x, y, o) {
    const { size, weight = 600, family = 'body', max = CARD_W - 160, maxLines = 2, gap = 1.3 } = o;
    ctx.font = font(weight, size, family);
    const words = String(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    words.forEach((w) => {
      const next = cur ? `${cur} ${w}` : w;
      if (cur && ctx.measureText(next).width > max) { lines.push(cur); cur = w; } else cur = next;
    });
    if (cur) lines.push(cur);
    const shown = lines.slice(0, maxLines);
    if (lines.length > maxLines) shown[maxLines - 1] = `${shown[maxLines - 1]} …`;
    shown.forEach((l, i) => line(l, x, y + i * size * gap, { ...o, min: Math.round(size * 0.7) }));
    return y + shown.length * size * gap;
  }

  function box(x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  }

  // A pill sized to its text, centred on x.
  function pill(text, x, y, o) {
    const { size = 32, bg = SKY, color = '#071018', padX = 28, h = size + 28, weight = 800, family = 'body' } = o || {};
    ctx.font = font(weight, size, family);
    const w = Math.min(CARD_W - 160, ctx.measureText(String(text)).width + padX * 2);
    box(x - w / 2, y - h / 2, w, h, h / 2, bg);
    line(text, x, y + size * 0.36, { size, weight, family, color, max: w - padX * 2 });
  }

  // The picture cropped to a circle (cover), with the sky-blue ring of the player cards.
  function circle(img, cx, cy, r, contain) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#12141c';
    ctx.fill();
    ctx.clip();
    if (img) {
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const side = contain ? r * 1.5 : r * 2;
      const scale = contain ? Math.min(side / iw, side / ih) : Math.max(side / iw, side / ih);
      // faces sit in the upper part of a portrait photo: keep the top when cropping
      const dy = contain ? cy - (ih * scale) / 2 : Math.min(cy - r, cy - (ih * scale) / 2 + (ih * scale - side) * 0.15);
      ctx.drawImage(img, cx - (iw * scale) / 2, dy, iw * scale, ih * scale);
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.strokeStyle = SKY;
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 22, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(103,212,240,0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // The same night-sky background as the site's hero and match scoreboard.
  function background() {
    const g = ctx.createLinearGradient(0, 0, CARD_W * 0.6, CARD_H);
    g.addColorStop(0, INK);
    g.addColorStop(1, NAVY);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    const glow = ctx.createRadialGradient(CARD_W * 0.2, 0, 0, CARD_W * 0.2, 0, CARD_W * 0.9);
    glow.addColorStop(0, 'rgba(59,182,220,0.30)');
    glow.addColorStop(1, 'rgba(59,182,220,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    const low = ctx.createRadialGradient(CARD_W * 0.9, CARD_H, 0, CARD_W * 0.9, CARD_H, CARD_W * 0.8);
    low.addColorStop(0, 'rgba(59,182,220,0.22)');
    low.addColorStop(1, 'rgba(59,182,220,0)');
    ctx.fillStyle = low;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    // faint diagonal bands, like the jersey's shoulder panels
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#fff';
    for (let i = -2; i < 8; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * 220, 0);
      ctx.lineTo(i * 220 + 70, 0);
      ctx.lineTo(i * 220 - 330, CARD_H);
      ctx.lineTo(i * 220 - 400, CARD_H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    box(26, 26, CARD_W - 52, CARD_H - 52, 34, null, 'rgba(59,182,220,0.45)');
    // top accent, like the bar under the navbar
    const bar = ctx.createLinearGradient(0, 0, CARD_W, 0);
    bar.addColorStop(0, 'rgba(59,182,220,0)');
    bar.addColorStop(0.5, SKY_LIGHT);
    bar.addColorStop(1, 'rgba(59,182,220,0)');
    ctx.fillStyle = bar;
    ctx.fillRect(140, 26, CARD_W - 280, 5);
  }

  // Crest and club name at the top of every card. Returns the y where the content starts.
  function header(crest, clubName) {
    if (crest) {
      const s = 150;
      ctx.save();
      ctx.shadowColor = 'rgba(59,182,220,0.55)';
      ctx.shadowBlur = 30;
      const scale = Math.min(s / crest.naturalWidth, s / crest.naturalHeight);
      const w = crest.naturalWidth * scale;
      const h = crest.naturalHeight * scale;
      ctx.drawImage(crest, CARD_W / 2 - w / 2, 62 + (s - h) / 2, w, h);
      ctx.restore();
    }
    line(clubName, CARD_W / 2, 276, { size: 58, weight: 700, color: '#fff', max: CARD_W - 200 });
    ctx.fillStyle = SKY;
    ctx.fillRect(CARD_W / 2 - 60, 300, 120, 5);
    return 330;
  }

  function footer() {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(120, CARD_H - 104, CARD_W - 240, 2);
    line(window.location.host, CARD_W / 2, CARD_H - 58, { size: 30, weight: 600, family: 'body', color: '#93a6bd', ltr: true });
  }

  return { rtl, line, wrapped, box, pill, circle, background, header, footer };
}

// ---------------------------------------------------------------- what goes on each card

// The three numbers under a player's name: what that kind of player is known for.
export function playerHeadline(player) {
  const bat = player.career?.batting || {};
  const bowl = player.career?.bowling || {};
  const n = (v) => (hasText(v) ? String(v) : '0');
  const runs = ['k_runs', n(bat.runs)];
  const wickets = ['k_wickets', n(bowl.wickets)];
  const highest = ['k_highest', n(bat.highestScore)];
  if (player.role === 'Bowler') return [wickets, ['k_economy', n(bowl.economy)], runs];
  if (player.role === 'All-rounder') return [runs, wickets, highest];
  return [runs, highest, ['k_strike_rate', n(bat.strikeRate)]];
}

function drawPlayer(k, ctx, { player, clubName }, crest, photo) {
  k.background();
  k.header(crest, clubName);
  k.circle(photo || crest, CARD_W / 2, 560, 196, !photo);
  if (player.jersey_number != null && hasText(player.jersey_number)) {
    // jersey number on a badge at the lower edge of the photo, like the squad cards
    k.box(CARD_W / 2 + 96, 690, 108, 84, 20, SKY);
    k.line(player.jersey_number, CARD_W / 2 + 150, 752, { size: 58, weight: 800, color: '#071018', max: 92, ltr: true });
  }
  k.line(player.name, CARD_W / 2, 872, { size: 96, min: 46, weight: 800, color: '#fff', max: CARD_W - 140 });
  const role = [tx(player.role), player.is_captain ? t('k_captain') : player.is_vice_captain ? t('k_vice_captain') : ''].filter(Boolean).join(' · ');
  k.pill(role, CARD_W / 2, 932, { size: 30, bg: 'rgba(59,182,220,0.18)', color: SKY_LIGHT, weight: 700 });

  const tiles = playerHeadline(player);
  const w = 300;
  const gap = 30;
  const x0 = (CARD_W - (w * 3 + gap * 2)) / 2;
  tiles.forEach(([label, value], i) => {
    const x = x0 + (k.rtl ? 2 - i : i) * (w + gap);
    k.box(x, 1000, w, 210, 26, 'rgba(255,255,255,0.06)', 'rgba(103,212,240,0.32)');
    k.line(value, x + w / 2, 1118, { size: 100, min: 44, weight: 800, color: SKY_LIGHT, max: w - 36, ltr: true });
    k.line(t(label), x + w / 2, 1178, { size: 30, weight: 600, family: 'body', color: MUTED, max: w - 30 });
  });
  k.footer();
}

function drawMatch(k, ctx, { match, clubName }, crest) {
  k.background();
  k.header(crest, clubName);
  const won = match.result === 'Won';
  const lost = match.result === 'Lost';
  k.line(hasText(match.tournament_name) ? match.tournament_name : t('k_friendly'), CARD_W / 2, 378, { size: 34, weight: 700, family: 'body', color: SKY_LIGHT, max: CARD_W - 220 });
  k.pill(tx(match.result), CARD_W / 2, 436, { size: 32, bg: won ? WON : lost ? LOST : 'rgba(255,255,255,0.16)', color: won || lost ? '#071018' : '#eaf3fb' });

  const side = (name, score, y, winner) => {
    k.box(90, y, CARD_W - 180, 196, 26, winner ? 'rgba(59,182,220,0.14)' : 'rgba(255,255,255,0.05)', winner ? 'rgba(103,212,240,0.6)' : 'rgba(255,255,255,0.12)');
    k.line(name, CARD_W / 2, y + 66, { size: 50, min: 30, weight: 700, color: '#cfdceb', max: CARD_W - 260 });
    k.line(hasText(score) ? score : '—', CARD_W / 2, y + 164, { size: 92, min: 44, weight: 800, color: winner ? SKY_LIGHT : '#fff', max: CARD_W - 260, ltr: true });
  };
  side(clubName, match.our_score, 492, won);
  side(match.opponent, match.opponent_score, 736, lost);
  k.pill(t('k_vs'), CARD_W / 2, 712, { size: 28, bg: SKY, color: '#071018', h: 50 });

  let y = 1000;
  if (hasText(match.result_note)) y = k.wrapped(match.result_note, CARD_W / 2, y, { size: 40, weight: 700, color: SKY_LIGHT, maxLines: 2 }) + 6;
  else y += 4;
  const where = [formatDate(match.match_date), hasText(match.venue) ? match.venue : ''].filter(Boolean).join('  ·  ');
  k.line(where, CARD_W / 2, y + 8, { size: 32, weight: 600, family: 'body', color: MUTED, max: CARD_W - 200 });
  const star = Array.isArray(match.potm) ? match.potm[0] : null;
  if (star?.name) {
    const top = Math.min(y + 40, 1148);
    k.box(150, top, CARD_W - 300, 84, 42, 'rgba(59,182,220,0.14)', 'rgba(103,212,240,0.4)');
    k.line(`★ ${t('k_potm')}: ${star.name}`, CARD_W / 2, top + 54, { size: 34, min: 22, weight: 700, family: 'body', color: '#fff', max: CARD_W - 370 });
  }
  k.footer();
}

// rows: [{ label, figure, who, vs }] already worded by the records page (at most five fit).
function drawRecords(k, ctx, { rows, clubName }, crest) {
  k.background();
  k.header(crest, clubName);
  k.line(t('k_records_title'), CARD_W / 2, 400, { size: 76, weight: 800, color: SKY_LIGHT, max: CARD_W - 200 });
  const list = rows.slice(0, 5);
  const h = 140;
  const gap = 14;
  const left = 80;
  const right = CARD_W - 80;
  list.forEach((r, i) => {
    const y = 440 + i * (h + gap);
    k.box(left, y, right - left, h, 24, 'rgba(255,255,255,0.06)', 'rgba(103,212,240,0.28)');
    // the big figure sits at the far edge, the words at the near edge (mirrored for Arabic and Urdu)
    const near = k.rtl ? right - 34 : left + 34;
    const far = k.rtl ? left + 34 : right - 34;
    const figure = String(r.figure);
    k.line(figure, far, y + 94, { size: 72, min: 38, weight: 800, color: SKY_LIGHT, max: 330, align: k.rtl ? 'left' : 'right', ltr: true });
    const room = right - left - 68 - Math.min(330, ctx.measureText(figure).width) - 28; // the font line() settled on is still set
    k.line(r.label, near, y + 54, { size: 30, weight: 700, family: 'body', color: MUTED, max: room, align: 'start' });
    k.line([r.who, r.vs].filter(Boolean).join('  ·  '), near, y + 106, { size: 38, min: 24, weight: 700, color: '#fff', max: room, align: 'start' });
  });
  k.footer();
}

const DRAW = { player: drawPlayer, match: drawMatch, records: drawRecords, power: drawPower, table: drawTable };

// Every word that will be drawn, so the right font files are loaded for those letters.
function sampleText(card) {
  const bits = [card.clubName];
  if (card.player) bits.push(card.player.name, tx(card.player.role), t('k_runs'), t('k_wickets'), t('k_captain'));
  if (card.match) bits.push(card.match.opponent, card.match.result_note, card.match.venue, card.match.tournament_name, tx(card.match.result), t('k_potm'));
  if (card.rows) card.rows.forEach((r) => bits.push(r.label, r.who, r.vs));
  if (card.table) bits.push(card.title, t('k_tt_team'), t('k_tt_col_pts'), ...card.table.map((r) => r.name));
  return bits.filter(hasText).join(' ').slice(0, 400) || 'A';
}

function toBlob(canvas) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty picture'))), 'image/png');
    } catch (e) {
      reject(e); // a "tainted" canvas (a photo the browser will not let us read back)
    }
  });
}

// card: { kind: 'player' | 'match' | 'records', clubName, player | match | rows }
// Resolves to a PNG Blob. The photo comes from the API host with CORS; when it cannot be
// used (missing, blocked, slow) the club crest takes its place, so this never fails over a photo.
export async function renderCard(card) {
  const draw = DRAW[card.kind];
  if (!draw) throw new Error('unknown card');
  const photoUrl = (card.kind === 'player' || card.kind === 'power') && hasText(card.player.photo_url) ? assetUrl(card.player.photo_url, 800) : null;
  const [fonts, crest, photo] = await Promise.all([
    pageFonts(sampleText(card)),
    loadImage('/crest.webp', false),
    loadImage(photoUrl, true),
  ]);
  const paint = (withPhoto) => {
    const canvas = document.createElement('canvas');
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext('2d');
    draw(kit(ctx, fonts), ctx, card, crest, withPhoto ? photo : null);
    return toBlob(canvas);
  };
  try {
    return await paint(true);
  } catch (e) {
    if (!photo) throw e;
    return paint(false); // the photo spoiled the canvas: draw it again with the crest
  }
}

// ---------------------------------------------------------------- sending it

export async function copyLink(link) {
  try {
    await navigator.clipboard.writeText(link);
    return true;
  } catch { /* older browsers, or no clipboard permission: try the old way */ }
  try {
    const box = document.createElement('textarea');
    box.value = link;
    box.setAttribute('readonly', '');
    box.style.cssText = 'position:fixed;top:0;opacity:0;';
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  } catch {
    return false;
  }
}

// Hands the card to the phone's share sheet. Returns:
//   'shared'  the share sheet took it (or the visitor closed it: that is their choice)
//   'blocked' the browser refused because the tap was too long ago: ask for one more tap
//   'copied' / 'failed'  no share sheet on this device: the link went to the clipboard, or not
// The first thing this does is call navigator.share, so a tap that calls it directly still counts.
export async function sendCard({ blob, text, link, fileName, lastTry }) {
  const quiet = (e) => e?.name === 'AbortError';
  const refused = (e) => e?.name === 'NotAllowedError';
  if (blob && navigator.share && navigator.canShare) {
    let file = null;
    try { file = new File([blob], fileName, { type: 'image/png' }); } catch { /* very old browser */ }
    let can = false;
    try { can = !!file && navigator.canShare({ files: [file] }); } catch { /* treat as cannot */ }
    if (can) {
      try {
        // the link travels inside the text: several apps drop "url" when a file is attached
        await navigator.share({ files: [file], text: `${text}\n${link}` });
        return 'shared';
      } catch (e) {
        if (quiet(e)) return 'shared';
        if (refused(e) && !lastTry) return 'blocked';
        // anything else: fall through to sharing words only
      }
    }
  }
  if (navigator.share) {
    try {
      await navigator.share({ text, url: link });
      return 'shared';
    } catch (e) {
      if (quiet(e)) return 'shared';
      if (refused(e) && !lastTry) return 'blocked';
    }
  }
  return (await copyLink(link)) ? 'copied' : 'failed';
}
