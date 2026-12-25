// The graphs page of the scorecard PDF: a Manhattan (runs per over) for every innings and the
// worm (score by over), drawn with jsPDF's own lines and rectangles on a page of their own after
// the scorecard. English only, like the rest of the PDF.
//
// The club website READS the text of this PDF (backend-go/internal/pdfparser), so the words here
// are kept to a minimum on purpose: a heading, one short title per chart with the innings NUMBER,
// and whole numbers on the axes. No team or player name, no decimal number, nothing shaped like
// "Name 4.0 0 23 2 5.75": a chart label can never be taken for a batting or bowling row.
import { matchCharts, axisTicks } from './charts.js';

const TEAM = [[245, 158, 11], [59, 182, 220]];
const RED = [220, 38, 38];
const INK = [26, 26, 26];
const MUTED = [107, 114, 128];
const GRID = [225, 230, 236];
const light = (c) => c.map((v) => Math.round(v + (255 - v) * 0.55));

// Returns true when a page was added.
export function drawChartPage(doc, match) {
  const charts = matchCharts(match);
  const inns = charts.innings.filter((d) => d.overs.length);
  if (!inns.length) return false;
  const W = 210;
  const M = 12;
  doc.addPage();

  // every label is its own text line (the empty second line writes the break)
  const label = (str, x, y, align) => {
    if (align) { doc.text(String(str), x, y, { align }); doc.text(['', ''], x, y); } else doc.text([String(str), ''], x, y);
  };
  const font = (style, size, color) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };

  function frame(x, y, w, h, maxX, yTicks, xTicks, slotted) {
    const x0 = x + 9;
    const x1 = x + w - 2;
    const y0 = y + 2;
    const y1 = y + h - 7;
    const top = yTicks[yTicks.length - 1] || 1;
    const px = (v) => x0 + (v / (maxX || 1)) * (x1 - x0);
    const py = (v) => y1 - (v / top) * (y1 - y0);
    doc.setLineDashPattern([], 0);
    doc.setLineWidth(0.15);
    font('normal', 7, MUTED);
    yTicks.forEach((v) => {
      doc.setDrawColor(...GRID); doc.line(x0, py(v), x1, py(v));
      label(v, x0 - 1.5, py(v) + 0.9, 'right');
    });
    xTicks.forEach((v) => label(v, slotted ? px(v - 0.5) : px(v), y1 + 3.6, 'center'));
    doc.setDrawColor(...MUTED); doc.setLineWidth(0.25); doc.line(x0, y1, x1, y1);
    return { px, py, y1, x0, x1 };
  }

  let y = 18;
  font('bold', 14, INK); label('Match graphs', M, y);
  y += 5;
  font('normal', 8, MUTED); label('Red dots mark wickets. The innings are numbered in scorecard order.', M, y);
  y += 8;

  // ---- Manhattan: one panel per innings, two across
  const cols = inns.length > 1 ? 2 : 1;
  const gap = 8;
  const pw = (W - 2 * M - (cols - 1) * gap) / cols;
  const ph = inns.length > 2 ? 58 : 66;
  const yTicks = axisTicks(Math.max(charts.maxOverRuns, 6), 4);
  inns.forEach((d, k) => {
    const col = k % cols;
    const px0 = M + col * (pw + gap);
    const py0 = y + Math.floor(k / cols) * (ph + 12);
    font('bold', 9.5, INK); label(`Runs per over, innings ${d.i + 1}`, px0, py0);
    const count = Math.max(d.overs.length, 1);
    const f = frame(px0, py0 + 3, pw, ph, count, yTicks, axisTicks(count, 8).filter((v) => v >= 1 && v <= count), true);
    const slot = f.px(1) - f.px(0);
    const bw = Math.max(0.35, Math.min(slot * 0.72, 5));
    const color = TEAM[d.team];
    d.overs.forEach((o, n) => {
      const cx = f.px(n + 0.5);
      const top = f.py(o.runs);
      doc.setFillColor(...(o.partial ? light(color) : color));
      if (f.y1 - top > 0.05) doc.rect(cx - bw / 2, top, bw, f.y1 - top, 'F');
      doc.setFillColor(...RED);
      for (let w = 0; w < Math.min(o.wickets, 5); w++) doc.circle(cx, Math.max(top - 1.3 - w * 1.9, py0 + 3.5), Math.max(0.35, Math.min(0.8, bw / 2)), 'F');
    });
  });
  y += Math.ceil(inns.length / cols) * (ph + 12) + 2;

  // ---- worm: every innings on one chart
  const wh = inns.length > 2 ? 78 : 92;
  font('bold', 9.5, INK); label('Score by over', M, y);
  let lx = M + 40;
  inns.forEach((d) => {
    const color = d.nth > 1 ? light(TEAM[d.team]) : TEAM[d.team];
    doc.setFillColor(...color); doc.rect(lx, y - 2.4, 5, 2.4, 'F');
    font('normal', 8, MUTED); label(`Innings ${d.i + 1}`, lx + 6.5, y - 0.2);
    lx += 30;
  });
  const maxX = Math.max(1, ...inns.map((d) => d.worm[d.worm.length - 1].x));
  const wTicks = axisTicks(Math.max(charts.maxRuns, 10), 5);
  const f = frame(M, y + 3, W - 2 * M, wh, maxX, wTicks, axisTicks(maxX, 10).filter((v) => v <= maxX), false);
  inns.forEach((d) => {
    const color = TEAM[d.team];
    doc.setDrawColor(...color);
    doc.setLineWidth(0.7);
    doc.setLineDashPattern(d.nth > 1 ? [1.8, 1.2] : [], 0);
    for (let k = 1; k < d.worm.length; k++) doc.line(f.px(d.worm[k - 1].x), f.py(d.worm[k - 1].runs), f.px(d.worm[k].x), f.py(d.worm[k].runs));
    doc.setLineDashPattern([], 0);
    doc.setFillColor(255, 255, 255);
    doc.setLineWidth(0.5);
    d.falls.forEach((w) => doc.circle(f.px(w.x), f.py(w.runs), 0.95, 'FD'));
  });
  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.2);
  return true;
}
