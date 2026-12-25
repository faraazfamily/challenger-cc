// One slide of the match story as a picture, 1080 x 1350 like the result card (resultcard.js),
// in the same navy and sky blue. MatchStory.jsx turns a slide's facts into a small "page"
// (pageOf: words already in the app's language) and this only paints that page:
//   { kicker, title, big, lines[], teams[{ name, score, won }], chart, club, footer }
// Everything is centred, so right-to-left languages need no mirrored layout; each text keeps its
// own reading direction and figures are always painted left to right.
export const STORY_W = 1080;
export const STORY_H = 1350;
export const SERIES_COLORS = ['#f59e0b', '#3bb6dc'];

export function drawSlide(ctx, page, { fonts, rtl = false, crest = null }) {
  const W = STORY_W;
  const H = STORY_H;
  const P = 80;
  const sky = '#3bb6dc';
  const skyLight = '#67d4f0';
  const font = (weight, size, family) => `${weight} ${size}px ${family}`;

  function fit(str, weight, size, family, maxW, min = 0.6) {
    let s = String(str ?? '');
    let px = size;
    ctx.font = font(weight, px, family);
    while (ctx.measureText(s).width > maxW && px > size * min) { px -= 2; ctx.font = font(weight, px, family); }
    while (s.length > 1 && ctx.measureText(s).width > maxW) s = `${s.slice(0, -2).trimEnd()}…`;
    return s;
  }
  function text(str, x, y, { weight = 600, size = 44, family = fonts.body, color = '#fff', align = 'center', maxW = W - 2 * P, min = 0.6, ltr = false } = {}) {
    ctx.direction = ltr ? 'ltr' : rtl ? 'rtl' : 'ltr';
    const s = fit(str, weight, size, family, maxW, min);
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
    return ctx.measureText(s).width;
  }
  function wrap(str, weight, size, family, maxW, max) {
    ctx.font = font(weight, size, family);
    const lines = [];
    let line = '';
    for (const w of String(str ?? '').split(/\s+/).filter(Boolean)) {
      const tryLine = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(tryLine).width > maxW && lines.length < max - 1) { lines.push(line); line = w; } else line = tryLine;
    }
    if (line) lines.push(line);
    return lines;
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

  // background: the result card's navy, sky wash and jersey stripes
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

  let y = 70;
  if (crest) {
    try { ctx.drawImage(crest, W / 2 - 65, y, 130, 130); y += 150; } catch { /* no crest: the words start higher */ }
  }
  y += 62;
  if (page.kicker) { text(page.kicker, W / 2, y, { weight: 800, size: 44, family: fonts.display, color: skyLight }); y += 34; }

  // how tall the rest is, so it sits in the middle of what is left
  const titleLines = page.title ? wrap(page.title, 800, 86, fonts.display, W - 2 * P, 2) : [];
  const teams = page.teams || [];
  const lines = (page.lines || []).filter(Boolean);
  const chartH = page.chart ? 470 : 0;
  const need = titleLines.length * 96 + (page.big ? 250 : 0) + teams.length * 150 + lines.length * 66 + chartH + (page.chart ? page.chart.series.length * 56 + 20 : 0);
  const floor = H - 150;
  y += Math.max(40, (floor - y - need) / 2);

  titleLines.forEach((line) => { y += 84; text(line, W / 2, y, { weight: 800, size: 86, family: fonts.display, min: 0.5 }); y += 12; });
  if (page.big) { y += 214; text(page.big, W / 2, y, { weight: 800, size: 230, family: fonts.display, color: skyLight, ltr: true, min: 0.35 }); y += 36; }

  teams.forEach((side) => {
    y += 18;
    box(P - 20, y, W - 2 * (P - 20), 118, 26);
    ctx.fillStyle = side.won ? 'rgba(59,182,220,0.18)' : 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.lineWidth = side.won ? 4 : 2;
    ctx.strokeStyle = side.won ? sky : 'rgba(255,255,255,0.16)';
    ctx.stroke();
    const farX = rtl ? P + 10 : W - P - 10;
    ctx.direction = 'ltr';
    const score = fit(side.score, 800, 62, fonts.display, 440, 0.5);
    ctx.textAlign = rtl ? 'left' : 'right';
    ctx.fillStyle = side.won ? skyLight : '#fff';
    ctx.fillText(score, farX, y + 80);
    const scoreW = ctx.measureText(score).width;
    text(side.name, rtl ? W - P - 10 : P + 10, y + 78, { weight: 800, size: 58, family: fonts.display, align: 'start', maxW: W - 2 * P - 20 - scoreW - 30, min: 0.5 });
    y += 132;
  });

  if (page.chart) {
    const c = page.chart;
    const x0 = P + 50;
    const x1 = W - P;
    const y0 = y + 30;
    const y1 = y + chartH - 50;
    const px = (v) => x0 + (v / c.maxX) * (x1 - x0);
    const py = (v) => y1 - (v / c.maxY) * (y1 - y0);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.direction = 'ltr';
    c.yTicks.forEach((v) => {
      ctx.beginPath(); ctx.moveTo(x0, py(v)); ctx.lineTo(x1, py(v)); ctx.stroke();
      ctx.font = font(500, 26, fonts.body); ctx.textAlign = 'right'; ctx.fillStyle = '#b9c7de'; ctx.fillText(String(v), x0 - 12, py(v) + 9);
    });
    c.xTicks.forEach((v) => { ctx.font = font(500, 26, fonts.body); ctx.textAlign = 'center'; ctx.fillStyle = '#b9c7de'; ctx.fillText(String(v), px(v), y1 + 36); });
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); ctx.stroke();
    c.series.forEach((s) => {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash(s.dashed ? [18, 14] : []);
      ctx.beginPath();
      s.points.forEach((p, k) => (k ? ctx.lineTo(px(p.x), py(p.y)) : ctx.moveTo(px(p.x), py(p.y))));
      ctx.stroke();
      ctx.setLineDash([]);
      s.marks.forEach((p) => {
        ctx.beginPath(); ctx.arc(px(p.x), py(p.y), 10, 0, Math.PI * 2);
        ctx.fillStyle = '#12141c'; ctx.fill(); ctx.lineWidth = 5; ctx.stroke();
      });
    });
    y += chartH + 20;
    c.series.forEach((s) => {
      // swatch, then "Team 154/6 (20.0)" as one centred line
      const label = fit(s.text, 600, 38, fonts.body, W - 2 * P - 60);
      ctx.direction = rtl ? 'rtl' : 'ltr';
      const w = ctx.measureText(label).width;
      const sx = rtl ? W / 2 + w / 2 + 18 : W / 2 - w / 2 - 46;
      ctx.fillStyle = s.color;
      ctx.fillRect(sx, y + 14, 28, s.dashed ? 8 : 28);
      ctx.textAlign = 'center'; ctx.fillStyle = '#eef4fb';
      ctx.fillText(label, W / 2 + (rtl ? -23 : 23), y + 40);
      y += 56;
    });
  }

  lines.forEach((line) => { y += 58; text(line, W / 2, y, { weight: 600, size: 44, color: '#dbe6f3', min: 0.55 }); y += 8; });

  if (page.club) text(page.club, W / 2, H - 96, { weight: 800, size: 46, family: fonts.display, color: skyLight });
  text(page.footer, W / 2, H - 44, { weight: 600, size: 28, color: '#8fa3bb' });
}
