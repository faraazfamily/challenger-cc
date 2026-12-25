import { useEffect, useRef, useState } from 'react';
import { Share2, LoaderCircle, Hand } from 'lucide-react';
import { useDialog } from './Dialog';
import { renderCard, sendCard } from '../share';
import { t } from '../i18n';
import './share.css';

// One button that makes the share picture and hands it to the phone's share sheet.
//   card: () => ({ kind, clubName, player | match | rows })   read on the tap, so it is never stale
//   text: () => the sentence that travels with the picture     link: the page to open (default: this page)
// Phones share the PNG with the text; browsers that cannot share files share text and link;
// the rest copy the link. If the browser says the tap is too old by the time the picture is
// ready (iPhone does this), the picture is kept and the button asks for one more tap.
export default function ShareButton({ card, text, link, fileName = 'the-challengers.png', className = '', label: idleLabel }) {
  const { toast } = useDialog();
  const [state, setState] = useState('idle'); // idle | busy | ready
  const kept = useRef(null); // { blob } waiting for the second tap
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  async function send(blob, lastTry) {
    const outcome = await sendCard({ blob, text: text(), link: link || window.location.href, fileName, lastTry });
    if (!alive.current) return;
    if (outcome === 'blocked') {
      kept.current = { blob };
      setState('ready');
      return;
    }
    kept.current = null;
    setState('idle');
    if (outcome === 'copied') toast(t('k_link_copied'), 'success');
    if (outcome === 'failed') toast(t('k_sh_copy_fail'), 'error');
  }

  async function onClick() {
    if (state === 'busy') return;
    if (state === 'ready' && kept.current) {
      // second tap: the picture is ready, so the share call is the very first thing that happens
      send(kept.current.blob, true);
      return;
    }
    setState('busy');
    let blob = null;
    try {
      blob = await renderCard(card());
    } catch { /* no picture (old phone, no memory): the link still gets shared */ }
    if (!alive.current) return;
    send(blob, false);
  }

  const Icon = state === 'busy' ? LoaderCircle : state === 'ready' ? Hand : Share2;
  const label = state === 'busy' ? t('k_sh_making') : state === 'ready' ? t('k_sh_tap_again') : (idleLabel || t('k_sh_share'));
  return (
    <button type="button" className={`btn share-btn ${state} ${className}`} onClick={onClick} aria-busy={state === 'busy'}>
      <Icon size={17} aria-hidden="true" className={state === 'busy' ? 'share-spin' : ''} />
      <span aria-live="polite">{label}</span>
    </button>
  );
}
