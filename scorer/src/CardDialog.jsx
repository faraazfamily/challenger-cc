import { useEffect, useState } from 'react';
import { ImageDown, Send } from 'lucide-react';
import { matchTitle } from './engine';
import { cardData, cardName, drawCard, CARD_W, CARD_H } from './resultcard';
import { asFile, canShareFile, saveFile, shareFile } from './share';
import { Sheet } from './SendDialogs';
import { useDialog } from './Dialog';
import { t, formatName } from './i18n';
import './extras.css';
import './matchday.css';

const prettyDate = (iso) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return String(iso || '');
  try { return new Date(y, m - 1, d).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return iso; }
};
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

// Paints the card in the language and fonts on screen and hands back a PNG file.
async function makeCard(match) {
  const data = cardData(match);
  const words = {
    title: t('k_sc_card_title'), batter: t('k_sc_card_top_bat'), bowler: t('k_sc_card_top_bowl'), vs: t('k_sc_card_vs'),
    dnb: t('k_sc_did_not_bat'), footer: t('k_sc_card_footer'),
    meta: [formatName(data.format), prettyDate(data.date), data.venue],
  };
  const css = getComputedStyle(document.documentElement);
  const fonts = { display: css.getPropertyValue('--font-display').trim() || 'sans-serif', body: css.getPropertyValue('--font-body').trim() || 'sans-serif' };
  // the page's own fonts (also the Hindi / Arabic ones) must be in before the first stroke
  if (document.fonts) {
    const sample = [words.title, words.batter, words.bowler, words.vs, words.footer, ...words.meta, data.result, ...data.sides.flatMap((s) => [s.name, s.batter?.name, s.bowler?.name])].filter(Boolean).join(' ');
    await soon(Promise.all([
      document.fonts.load(`800 60px ${fonts.display}`, sample), document.fonts.load(`500 30px ${fonts.body}`, sample),
      document.fonts.load(`600 40px ${fonts.body}`, sample), document.fonts.load(`700 40px ${fonts.body}`, sample),
    ]), 4000);
    await soon(document.fonts.ready, 2000);
  }
  const crest = await loadCrest();
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  drawCard(ctx, data, { words, fonts, rtl: document.documentElement.dir === 'rtl', crest });
  const blob = await new Promise((done, fail) => {
    try { canvas.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'); } catch (e) { fail(e); }
  });
  return asFile([blob], cardName(match), 'image/png');
}

// "Share result card": the picture is drawn as soon as this opens, so the "Share now" tap goes
// straight to the phone's share sheet (same care as the PDF).
export default function ResultCardDialog({ match, onClose }) {
  const { toast } = useDialog();
  const [card, setCard] = useState(null); // { file, url }
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    let url = '';
    setCard(null); setFailed(false);
    makeCard(match)
      .then((file) => { if (!live) return; url = URL.createObjectURL(file); setCard({ file, url }); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [match]);

  const sharable = card && canShareFile(card.file);
  const download = () => { saveFile(card.file); toast(t('k_sc_card_saved'), 'success'); };
  async function share() {
    const how = await shareFile(card.file, matchTitle(match));
    if (how === 'failed') download(); // the phone refused: the picture is saved instead
    if (how === 'shared') onClose();
  }

  return (
    <Sheet title={t('k_sc_card_share')} onClose={onClose}>
      {failed && <div className="error-text">{t('k_sc_card_fail')}</div>}
      {!failed && !card && <div className="md-card-wait"><span className="sx-spin" aria-hidden="true" /> {t('k_sc_card_making')}</div>}
      {card && <img className="md-card-img" src={card.url} width={CARD_W} height={CARD_H} alt={t('k_sc_card_alt', { title: matchTitle(match) })} />}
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
