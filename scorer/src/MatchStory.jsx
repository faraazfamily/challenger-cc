import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImageDown, Pause, Play, Send, Share2, X } from 'lucide-react';
import { buildStory, storyName } from './story';
import { axisTicks, oversLabel } from './charts';
import { drawSlide, STORY_W, STORY_H, SERIES_COLORS } from './storycard';
import { LineChart } from './Graphs';
import { asFile, canShareFile, saveFile, shareFile } from './share';
import { Sheet } from './SendDialogs';
import { useDialog } from './Dialog';
import { t, formatName, useWords } from './i18n';
import './extras.css';
import './matchday.css';
import './story.css';

// "Match story": a finished match told in a few full-screen slides, like the stories on a phone.
// The slides move on by themselves (a bar on top shows how far), a tap on the far side goes on,
// a tap on the near side goes back, holding a finger down pauses. The facts come from story.js
// (tested); pageOf() below only puts the app's words on them, for the screen and for the picture.
const SLIDE_MS = 5500;
const HOLD_MS = 220;

const prettyDate = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return String(iso || '');
  try { return new Date(y, m - 1, d).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return iso; }
};
const plural = (n, one, many) => t(n === 1 ? one : many, { n });

// A slide's facts as a page of words: { kicker, title, big, lines[], teams[], chart, club, footer }
export function pageOf(slide) {
  const footer = t('k_sc_card_footer');
  const sides = (teams) => teams.map((x) => ({ name: x.name, score: x.score || t('k_sc_did_not_bat'), won: x.won }));
  switch (slide.kind) {
    case 'teams':
      return {
        kicker: t('k_sc_st_open'), title: slide.result, teams: sides(slide.teams),
        lines: [[formatName(slide.format), prettyDate(slide.date)].filter(Boolean).join(' · '), slide.venue], footer,
      };
    case 'batter':
      return {
        kicker: t('k_sc_st_k_top'), title: slide.name, big: `${slide.runs}${slide.notOut ? '*' : ''}`,
        lines: [
          `${plural(slide.balls, 'k_sc_e_ball', 'k_sc_e_balls')} · ${t('k_sc_st_fours_sixes', { fours: slide.fours, sixes: slide.sixes })}`,
          slide.strikeRate === null ? '' : t('k_sc_st_sr', { sr: slide.strikeRate.toFixed(2) }),
          slide.team,
        ], footer,
      };
    case 'bowler':
      return {
        kicker: t(slide.byEconomy ? 'k_sc_st_k_tight' : 'k_sc_st_k_bowl'), title: slide.name, big: `${slide.wickets}/${slide.runs}`,
        lines: [
          `${t('k_sc_e_ov', { overs: slide.overs })} · ${t('k_sc_st_econ', { econ: slide.economy.toFixed(2) })}`,
          slide.maidens > 0 ? t('k_sc_st_maidens', { n: slide.maidens }) : '',
          slide.team,
        ], footer,
      };
    case 'stand':
      return {
        kicker: t('k_sc_st_k_stand'), title: `${slide.a} & ${slide.b}`, big: String(slide.runs),
        lines: [
          `${plural(slide.balls, 'k_sc_e_ball', 'k_sc_e_balls')} · ${t('k_sc_gr_wkt_n', { n: slide.wkt })}${slide.unbroken ? ` · ${t('k_sc_gr_unbroken')}` : ''}`,
          slide.innings,
        ], footer,
      };
    case 'turn':
      return {
        kicker: t('k_sc_st_k_turn'), title: `${slide.innings} · ${t('k_sc_over_n', { n: slide.over })}`,
        big: slide.by === 'wickets' ? `${slide.wickets} W` : String(slide.runs),
        lines: [
          slide.by === 'wickets'
            ? t('k_sc_st_turn_w', { wickets: slide.wickets, runs: plural(slide.runs, 'k_sc_e_run', 'k_sc_e_runs') })
            : t('k_sc_st_turn_r', { runs: plural(slide.runs, 'k_sc_e_run', 'k_sc_e_runs') }),
          slide.bowler ? t('k_sc_st_turn_bowler', { name: slide.bowler }) : '',
        ], footer,
      };
    case 'worm': {
      const bpo = slide.bpo || 6;
      return {
        kicker: t('k_sc_st_k_worm'), lines: [], footer,
        chart: {
          maxX: slide.maxX, maxY: axisTicks(Math.max(slide.maxY, 10), 5).slice(-1)[0],
          yTicks: axisTicks(Math.max(slide.maxY, 10), 5), xTicks: axisTicks(slide.maxX, 6).filter((v) => v <= slide.maxX),
          series: slide.series.map((s) => ({
            key: s.i, color: SERIES_COLORS[s.team], dashed: s.nth > 1, label: s.label, text: `\u2068${s.label}\u2069 \u2066${s.runs}/${s.wickets} (${s.overs})\u2069`,
            figures: `${s.runs}/${s.wickets} (${s.overs})`,
            points: s.points.map((p) => ({ x: p.x, y: p.runs })),
            marks: s.falls.map((f) => ({ x: f.x, y: f.runs, title: t('k_sc_wicket_at', { runs: f.runs, over: t('k_sc_e_ov', { overs: oversLabel(f.x, bpo) }) }) })),
          })),
        },
      };
    }
    default:
      return { kicker: t('k_sc_st_k_final'), title: slide.result, teams: sides(slide.teams), lines: [], club: t('k_sc_st_club'), footer };
  }
}

// What a screen reader hears for a slide: its words, top to bottom.
const spoken = (page) => [
  page.kicker, page.title, page.big, ...(page.teams || []).map((x) => `${x.name} ${x.score}`),
  ...(page.chart ? page.chart.series.map((s) => `${s.label} ${s.figures}`) : []), ...(page.lines || []), page.club,
].filter(Boolean).join('. ');

export function Slide({ page }) {
  return (
    <div className="st-slide">
      {page.kicker && <div className="st-kicker">{page.kicker}</div>}
      {page.title && <h2 className="st-title">{page.title}</h2>}
      {page.big && <div className="st-big" dir="ltr">{page.big}</div>}
      {page.teams && (
        <div className="st-teams">
          {page.teams.map((side, k) => (
            <div key={k} className={`st-team ${side.won ? 'won' : ''}`}>
              <span className="st-team-name">{side.name}</span>
              <strong dir="ltr">{side.score}</strong>
            </div>
          ))}
        </div>
      )}
      {page.chart && (
        <div className="st-chart">
          <LineChart dark series={page.chart.series} maxX={page.chart.maxX} maxY={page.chart.maxY} label={page.chart.series.map((s) => `${s.label} ${s.figures}`).join(', ')} />
          <div className="st-legend">
            {page.chart.series.map((s) => (
              <span key={s.key}><i className={s.dashed ? 'dashed' : ''} style={{ background: s.color, color: s.color }} /><span className="st-legend-name">{s.label}</span> <b dir="ltr">{s.figures}</b></span>
            ))}
          </div>
        </div>
      )}
      {(page.lines || []).filter(Boolean).map((line, k) => <p key={k} className="st-line">{line}</p>)}
      {page.club && <div className="st-club"><img src="/crest-sm.webp" width="44" height="44" alt="" /> <span>{page.club}</span></div>}
    </div>
  );
}

// ---------- the picture of one slide ----------
const soon = (promise, ms) => Promise.race([promise, new Promise((done) => { setTimeout(done, ms); })]).catch(() => {});
function loadCrest() {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = '/crest-sm.webp';
    setTimeout(() => done(null), 3000);
  });
}

async function makePicture(page, name) {
  const css = getComputedStyle(document.documentElement);
  const fonts = { display: css.getPropertyValue('--font-display').trim() || 'sans-serif', body: css.getPropertyValue('--font-body').trim() || 'sans-serif' };
  if (document.fonts) { // the page's own fonts (also the Hindi / Arabic ones) must be in before the first stroke
    const sample = spoken(page);
    await soon(Promise.all([
      document.fonts.load(`800 60px ${fonts.display}`, sample), document.fonts.load(`500 30px ${fonts.body}`, sample), document.fonts.load(`600 40px ${fonts.body}`, sample),
    ]), 4000);
    await soon(document.fonts.ready, 2000);
  }
  const crest = await loadCrest();
  const canvas = document.createElement('canvas');
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  drawSlide(ctx, page, { fonts, rtl: document.documentElement.dir === 'rtl', crest });
  const blob = await new Promise((done, fail) => {
    try { canvas.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'); } catch (e) { fail(e); }
  });
  return asFile([blob], name, 'image/png');
}

// The picture is drawn as soon as this opens, so the "Share now" tap goes straight to the phone's
// share sheet (same care as the result card and the PDF).
function SlideShare({ page, name, title, onClose }) {
  const { toast } = useDialog();
  const [card, setCard] = useState(null); // { file, url }
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    let url = '';
    makePicture(page, name)
      .then((file) => { if (!live) return; url = URL.createObjectURL(file); setCard({ file, url }); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [page, name]);

  const sharable = card && canShareFile(card.file);
  const download = () => { saveFile(card.file); toast(t('k_sc_card_saved'), 'success'); };
  async function share() {
    const how = await shareFile(card.file, title);
    if (how === 'failed') download(); // the phone refused: the picture is saved instead
    if (how === 'shared') onClose();
  }

  return (
    <Sheet title={t('k_sc_st_share')} onClose={onClose}>
      {failed && <div className="error-text">{t('k_sc_card_fail')}</div>}
      {!failed && !card && <div className="md-card-wait"><span className="sx-spin" aria-hidden="true" /> {t('k_sc_card_making')}</div>}
      {card && <img className="md-card-img" src={card.url} width={STORY_W} height={STORY_H} alt={t('k_sc_st_alt', { text: spoken(page) })} />}
      {card && !sharable && <p className="sc-small sx-gap">{t('k_sc_card_no_share')}</p>}
      <div className="sx-actions">
        {sharable && (
          <button type="button" className="btn btn-primary btn-icon sx-tap" onClick={share}><Send size={17} aria-hidden="true" /> {t('k_sc_share_now')}</button>
        )}
        <button type="button" className={`btn ${sharable ? 'btn-secondary' : 'btn-primary'} btn-icon sx-tap`} disabled={!card} onClick={download}>
          <ImageDown size={17} aria-hidden="true" /> {t('k_sc_card_download')}
        </button>
      </div>
    </Sheet>
  );
}

// ---------- the story ----------
export default function MatchStory({ match, onClose }) {
  const words = useWords(); // the pages are worded: redo them when new words arrive
  const story = useMemo(() => buildStory(match), [match, words]);
  const slides = story?.slides || [];
  const total = slides.length;
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false); // the pause button
  const [held, setHeld] = useState(false); // a finger held down
  const [sharing, setSharing] = useState(false);
  const fill = useRef(null);
  const spent = useRef(0);
  const press = useRef(null); // { timer, long }
  const closeBtn = useRef(null);
  const n = Math.min(at, Math.max(total - 1, 0));
  const page = useMemo(() => (slides[n] ? pageOf(slides[n]) : null), [slides, n]);
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  const running = total > 0 && !paused && !held && !sharing;

  const go = useCallback((step) => { spent.current = 0; setAt((k) => Math.max(0, Math.min(total - 1, k + step))); }, [total]);

  // the clock: one bar fills while its slide shows; the last slide stays
  useEffect(() => {
    if (fill.current) fill.current.style.transform = `scaleX(${Math.min(1, spent.current / SLIDE_MS)})`;
    if (!running) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      spent.current += Math.min(now - last, 100); // a phone that slept does not skip slides
      last = now;
      const part = Math.min(1, spent.current / SLIDE_MS);
      if (fill.current) fill.current.style.transform = `scaleX(${part})`;
      if (part >= 1) { if (n < total - 1) go(1); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n, running, total, go]);

  useEffect(() => {
    const onKey = (e) => {
      if (sharing) return; // the share sheet has its own Escape
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(rtl ? -1 : 1);
      else if (e.key === 'ArrowLeft') go(rtl ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, go, rtl, sharing]);
  useEffect(() => { closeBtn.current?.focus(); }, []);
  useEffect(() => () => clearTimeout(press.current?.timer), []);

  // tap = move, hold = pause
  const down = (e) => {
    if (e.button) return;
    clearTimeout(press.current?.timer);
    const mine = { long: false, timer: 0 };
    mine.timer = setTimeout(() => { mine.long = true; setHeld(true); }, HOLD_MS);
    press.current = mine;
  };
  const up = (e) => {
    const mine = press.current;
    if (!mine) return;
    press.current = null;
    clearTimeout(mine.timer);
    setHeld(false);
    if (mine.long) return;
    const box = e.currentTarget.getBoundingClientRect();
    const where = (e.clientX - box.left) / (box.width || 1);
    const back = rtl ? where > 0.68 : where < 0.32; // the left third (the right one in Arabic / Urdu) goes back
    if (!back && n === total - 1) onClose(); // past the last slide: the story is over
    else go(back ? -1 : 1);
  };
  const cancel = () => { clearTimeout(press.current?.timer); press.current = null; setHeld(false); };

  if (!page) {
    return (
      <Sheet title={t('k_sc_st_open')} onClose={onClose}>
        <p className="sx-lead">{t('k_sc_st_none')}</p>
      </Sheet>
    );
  }

  return (
    <div className={`st-full ${running ? '' : 'st-still'}`} role="dialog" aria-modal="true" aria-label={t('k_sc_st_open')}>
      <div className="st-phone">
        <div className="st-bars" aria-hidden="true">
          {slides.map((_, k) => (
            <span key={k} className="st-bar"><i ref={k === n ? fill : null} className={k < n ? 'full' : ''} style={k === n ? undefined : { transform: k < n ? 'scaleX(1)' : 'scaleX(0)' }} /></span>
          ))}
        </div>
        <div className="st-top">
          <span className="st-count" dir="ltr">{n + 1} / {total}</span>
          <button type="button" className="st-btn" aria-label={t(paused ? 'k_sc_st_play' : 'k_sc_st_pause')} aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
            {paused ? <Play size={20} aria-hidden="true" /> : <Pause size={20} aria-hidden="true" />}
          </button>
          <button ref={closeBtn} type="button" className="st-btn" aria-label={t('k_sc_close')} onClick={onClose}><X size={22} aria-hidden="true" /></button>
        </div>

        <div className="st-stage" onPointerDown={down} onPointerUp={up} onPointerCancel={cancel} onPointerLeave={cancel} onContextMenu={(e) => e.preventDefault()}>
          <div key={n} className={`st-page st-k-${slides[n].kind}`} aria-live={running ? 'off' : 'polite'}>
            <Slide page={page} />
          </div>
        </div>

        <div className="st-foot">
          <button type="button" className="st-nav" onClick={() => go(-1)} disabled={n === 0}>{t('k_sc_st_prev')}</button>
          <button type="button" className="btn btn-primary btn-icon st-share" onClick={() => setSharing(true)}><Share2 size={17} aria-hidden="true" /> {t('k_sc_share')}</button>
          <button type="button" className="st-nav" onClick={() => go(1)} disabled={n === total - 1}>{t('k_sc_st_next')}</button>
        </div>
        <p className="st-hint">{t('k_sc_st_hint')}</p>
      </div>
      {sharing && <SlideShare page={page} name={storyName(match, n + 1)} title={story.title} onClose={() => setSharing(false)} />}
    </div>
  );
}
