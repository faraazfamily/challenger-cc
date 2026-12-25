import { jsPDF } from 'jspdf';
import { summarize, matchResult, matchTitle, situation, tossText, inEnglish } from './engine.js';
import { drawChartPage } from './pdfcharts.js';
import { rulesEnglish } from './localrules.js';
import { correctionsEnglish } from './editball.js';

const NAVY = [18, 20, 28];
const NAVY_LIGHT = [30, 42, 74];
const SKY = [59, 182, 220];
const SKY_PALE = [220, 236, 243];
const INK = [26, 26, 26];
const MUTED = [107, 114, 128];
const LINE = [225, 230, 236];

// The scorecard PDF. The layout follows the usual phone-scorer scorecard, so a club website that
// reads those PDFs reads this one too:
//   "A v/s B" title, the result line ("X won by ..."), then per innings "Team 120-5 (20.0)",
//   a "Batsman R B 4s 6s SR" table where each batsman is three text lines (name, how out,
//   "R B 4s 6s SR"), "Extras", "Total", a "Bowler O M R W ER" table with one line per bowler.
// PDF readers only see a line break where the text has one, so every row ends with an explicit
// break (endLine), and numbers carry a leading space (invisible: they are right-aligned), which
// keeps a row like "45 32 4 2 140.62" readable instead of "45324214062".
export function buildPdf(match) {
  return inEnglish(() => build(match));
}

function build(match) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const title = matchTitle(match);
  doc.setProperties({ title: `Scorecard of ${title}`, subject: `${title} scorecard`, creator: 'Challengers Scorer' });
  const W = 210;
  const M = 12;
  let y = 0;

  const room = (h) => { if (y + h > 282) { doc.addPage(); y = 16; } };
  const put = (t, x, opts = {}) => doc.text(String(t), x, y, opts);
  // The last piece of a text line. A left-aligned two-line text whose 2nd line is empty writes
  // the break; aligned text places each line separately (no break), so it gets an empty one after.
  const endLine = (t, x, opts = {}) => {
    if (opts.align) { doc.text(String(t), x, y, opts); doc.text(['', ''], x, y); } else doc.text([String(t), ''], x, y, opts);
  };
  const font = (style, size, color) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  const rule = () => { doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, y, W - M, y); };
  // numbers right-aligned in columns, one text line
  const cols = (values, xs) => values.forEach((v, k) => (k === values.length - 1 ? endLine : put)(` ${v}`, xs[k], { align: 'right' }));
  const headRow = (first, rest, xs) => {
    room(9);
    doc.setFillColor(...SKY_PALE); doc.rect(M, y - 4.6, W - 2 * M, 6.6, 'F');
    font('bold', 9, [44, 74, 90]);
    put(first, M + 2);
    rest.forEach((v, k) => (k === rest.length - 1 ? endLine : put)(v, xs[k], { align: 'right' }));
    y += 6;
  };

  // ---- title block
  doc.setFillColor(...NAVY); doc.rect(0, 0, W, 36, 'F');
  doc.setFillColor(...SKY); doc.rect(0, 36, W, 1.4, 'F');
  y = 14; font('bold', 19, [255, 255, 255]); endLine(title, W / 2, { align: 'center' });
  const c = match.config;
  y = 21; font('normal', 9.5, [200, 225, 240]);
  endLine(`${c.format}${c.overs ? ` · ${c.overs} overs` : ''} · ${match.meta.date}${match.meta.venue ? ` · ${match.meta.venue}` : ''}`, W / 2, { align: 'center' });
  y = 26.5; endLine(tossText(match), W / 2, { align: 'center' });
  const res = matchResult(match);
  y = 32.5; font('bold', 10.5, SKY);
  endLine(res.done ? res.text : situation(match) || 'Match in progress', W / 2, { align: 'center' });
  y = 47;

  const bx = [M + 2, 150, 163, 175, 186, 198]; // name, R, B, 4s, 6s, SR
  const ox = [M + 2, 128, 142, 156, 170, 198]; // name, O, M, R, W, ER

  match.innings.forEach((inn, i) => {
    const s = summarize(match, i);
    const two = (c.inningsPerSide || 1) === 2;
    room(40);
    if (two) {
      let nth = 0;
      for (let k = 0; k <= i; k++) if (match.innings[k].team === inn.team) nth += 1;
      font('bold', 8.5, MUTED); endLine(nth === 1 ? '1st innings' : '2nd innings', M + 1); y += 4;
    }
    // "Team 120-5 (20.0)": team name and score as one band
    doc.setFillColor(...NAVY_LIGHT); doc.rect(M, y - 5.5, W - 2 * M, 8.5, 'F');
    font('bold', 11.5, [255, 255, 255]); put(s.teamName, M + 2);
    endLine(` ${s.runs}-${s.wickets} (${s.overs})${s.declared ? ' dec' : ''}`, W - M - 2, { align: 'right' });
    y += 9;

    // batting: name, how out (smaller, under the name), then the numbers on the name's row
    headRow('Batsman', ['R', 'B', '4s', '6s', 'SR'], bx.slice(1));
    s.batters.forEach((b) => {
      room(11);
      const how = b.status === 'out' || b.status === 'retired' ? b.how : 'not out';
      font('bold', 9.5, INK); endLine(b.name, bx[0]);
      y += 4; font('normal', 8, MUTED); endLine(doc.splitTextToSize(how, 120)[0], bx[0]); y -= 4;
      font('normal', 9.5, INK); cols([b.runs, b.balls, b.fours, b.sixes, b.sr.toFixed(2)], bx.slice(1));
      y += 6.5; rule(); y += 4.2;
    });
    const e = s.extras;
    room(14);
    font('normal', 9.5, INK);
    put(`Extras (${s.extrasTotal})`, bx[0]);
    endLine(`b ${e.b}, lb ${e.lb}, wd ${e.wd}, nb ${e.nb}, p ${e.pen}`, W - M - 2, { align: 'right' });
    y += 5.6;
    font('bold', 9.5, INK);
    put(`Total ${s.runs}-${s.wickets} (${s.overs})`, bx[0]);
    endLine(`RR ${s.crr.toFixed(2)}`, W - M - 2, { align: 'right' });
    y += 5;
    if (s.didNotBat.length && s.batters.length) {
      room(6); font('italic', 8.5, MUTED);
      doc.splitTextToSize(`Did not bat: ${s.didNotBat.map((p) => p.name).join(', ')}`, W - 2 * M - 4).forEach((ln) => { endLine(ln, bx[0]); y += 4.2; });
    }
    y += 4;

    // bowling: one line per bowler
    headRow('Bowler', ['O', 'M', 'R', 'W', 'ER'], ox.slice(1));
    s.bowlers.forEach((b) => {
      room(7);
      font('normal', 9.5, INK); put(b.name, ox[0]);
      cols([b.overs, b.maidens, b.runs, b.wk, b.econ.toFixed(2)], ox.slice(1));
      y += 2.2; rule(); y += 4.4;
    });

    if (s.fow.length) {
      y += 1.5; room(10);
      font('bold', 9, INK); endLine('Fall of wickets', M + 2); y += 4.6;
      font('normal', 8.5, INK);
      const fowText = s.fow.map((f) => `${f.score}/${f.wkt} (${f.name}, ${f.over})`).join('   ');
      doc.splitTextToSize(fowText, W - 2 * M - 4).forEach((ln) => { room(5); endLine(ln, M + 2); y += 4.3; });
    }
    y += 8;
  });

  // Local rules that were on (nothing is printed for a match without any). Every line starts
  // with "Local rules:", so the website's PDF reader never takes one for a batting or bowling row.
  const local = rulesEnglish(c);
  if (local.length) {
    font('italic', 8.5, MUTED);
    const lead = 'Local rules: ';
    const lines = [];
    let line = '';
    local.forEach((r) => {
      const more = line ? `${line}; ${r}` : lead + r;
      if (line && doc.getTextWidth(more) > W - 2 * M - 4) { lines.push(line); line = lead + r; } else line = more;
    });
    lines.push(line);
    lines.forEach((ln) => { room(5); endLine(ln, M + 2); y += 4.3; });
    y += 4;
  }

  // Earlier balls that were fixed after they were scored (nothing is printed when there are none).
  // Every line starts with "Corrections:", so the website's PDF reader never takes one for a
  // batting or bowling row.
  const fixed = correctionsEnglish(match);
  if (fixed.length) {
    font('italic', 8.5, MUTED);
    fixed.forEach((note) => {
      doc.splitTextToSize(note, W - 2 * M - 4 - doc.getTextWidth('Corrections: ')).forEach((ln) => { room(5); endLine(`Corrections: ${ln}`, M + 2); y += 4.3; });
    });
    y += 4;
  }

  drawChartPage(doc, match); // Manhattan and worm on a page of their own; the scorecard above is untouched

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    font('normal', 8, MUTED);
    doc.text(`Challengers Scorer  -  page ${p} of ${pages}`, W / 2, 291, { align: 'center' });
  }
  return doc;
}
