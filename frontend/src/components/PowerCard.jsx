import { useEffect, useRef, useState } from 'react';
import { Info, Sparkles } from 'lucide-react';
import { PlayerAvatar } from './PlayerCard';
import ShareButton from './ShareButton';
import { CountUp, reducedMotion } from '../motion';
import { SUB_LABELS, TIER_FROM, PROVISIONAL_MATCHES, isRated, tierOf } from '../ratings';
import { t, tx } from '../i18n';
import './powercard.css';

// The card leans toward the pointer and a light follows it. Mouse and finger both work
// (touch-action: pan-y keeps the page scrolling under a finger). Off for reduced motion.
function useTilt() {
  const ref = useRef(null);
  if (reducedMotion()) return { ref, handlers: {} };
  const move = (e) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    el.classList.add('live');
    el.style.setProperty('--ry', `${((x - 0.5) * 16).toFixed(2)}deg`);
    el.style.setProperty('--rx', `${((0.5 - y) * 12).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
  };
  const rest = () => ref.current?.classList.remove('live');
  return { ref, handlers: { onPointerMove: move, onPointerDown: move, onPointerLeave: rest, onPointerUp: (e) => { if (e.pointerType !== 'mouse') rest(); }, onPointerCancel: rest } };
}

// True once the element has scrolled into view (straight away without IntersectionObserver).
function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(() => reducedMotion() || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { threshold: 0.25 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

// The trading card itself: rating, tier, photo, name and the six bars.
export function PowerCardFace({ player, clubName }) {
  const rating = player.rating || { rated: false, subs: [] };
  const rated = isRated(rating);
  const tier = tierOf(rating);
  const { ref: tiltRef, handlers } = useTilt();
  const [seenRef, seen] = useSeen();
  const subs = Array.isArray(rating.subs) ? rating.subs.filter((s) => SUB_LABELS[s.key]) : [];

  return (
    <div className="pcard-wrap" ref={seenRef}>
      <article className={`pcard tier-${tier} ${seen ? 'seen' : ''}`} ref={tiltRef} {...handlers} aria-label={`${t('k_pc_title')}: ${player.name}`}>
        <span className="pcard-shine" aria-hidden="true" />
        <span className="pcard-glare" aria-hidden="true" />
        <header className="pcard-top">
          <div className="pcard-ovr">
            {rated ? (
              <>
                <strong dir="ltr">{seen ? <CountUp value={rating.overall} /> : 0}</strong>
                <span>{t('k_pc_overall')}</span>
                <em><Sparkles size={12} aria-hidden="true" />{t(`k_pc_tier_${tier}`)}</em>
              </>
            ) : (
              <>
                <strong className="none" aria-hidden="true">–</strong>
                <span>{t('k_pc_not_rated')}</span>
              </>
            )}
          </div>
          <div className="pcard-photo-ring">
            <PlayerAvatar player={player} className="pcard-photo" size={400} />
            {player.jersey_number != null && player.jersey_number !== '' && <span className="pcard-jersey" dir="ltr">{player.jersey_number}</span>}
          </div>
        </header>
        <h3 className="pcard-name">{player.name}</h3>
        <p className="pcard-role">
          {tx(player.role)}
          {player.is_captain ? ` · ${t('k_captain')}` : player.is_vice_captain ? ` · ${t('k_vice_captain')}` : ''}
        </p>
        {rated ? (
          <ul className="pcard-subs">
            {subs.map((s, i) => {
              const has = s.value != null;
              return (
                <li key={s.key} className={has ? '' : 'off'} style={{ '--i': i, '--v': has ? `${Math.max(3, Math.min(99, s.value))}%` : '0%' }}>
                  <span className="pcard-sub-label">{t(SUB_LABELS[s.key])}</span>
                  <b dir="ltr">{has ? s.value : '–'}</b>
                  <i className="pcard-bar" aria-hidden="true"><i /></i>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="pcard-none">{t('k_pc_not_rated_msg')}</p>
        )}
        <footer className="pcard-foot">
          <img src="/crest-sm.webp" width="22" height="22" alt="" loading="lazy" />
          <span>{clubName}</span>
        </footer>
      </article>
    </div>
  );
}

function HowRatingsWork() {
  const lines = ['k_pc_how_bat', 'k_pc_how_power', 'k_pc_how_cons', 'k_pc_how_bowl', 'k_pc_how_ctrl', 'k_pc_how_exp'];
  return (
    <details className="pc-how">
      <summary><Info size={16} aria-hidden="true" /><span>{t('k_pc_how')}</span></summary>
      <p>{t('k_pc_how_intro')}</p>
      <ul>
        {lines.map((key, i) => <li key={key} style={{ '--i': i }}>{t(key)}</li>)}
      </ul>
      <p>{t('k_pc_how_fair')}</p>
      <p>{t('k_pc_how_overall')}</p>
      <p>{t('k_pc_how_tiers', TIER_FROM)}</p>
    </details>
  );
}

// The profile's power-card section: the card, what it is built on, sharing and the explainer.
export default function PowerCard({ player, clubName }) {
  const rating = player.rating;
  if (!rating) return null; // an older server answer without ratings: no section at all
  const rated = isRated(rating);
  return (
    <section className="pc-section">
      <h2 data-reveal>{t('k_pc_title')}</h2>
      <div className="pc-layout">
        <PowerCardFace player={player} clubName={clubName} />
        <div className="pc-side">
          {rated && <p className="pc-main">{t(rating.best === 'bowling' ? 'k_pc_main_bowl' : 'k_pc_main_bat')}</p>}
          {rated && rating.provisional && <p className="pc-note">{t('k_pc_provisional', { n: PROVISIONAL_MATCHES })}</p>}
          {!rated && <p className="pc-note">{t('k_pc_not_rated_msg')}</p>}
          {rated && (
            <ShareButton fileName={`power-card-${player.id}.png`} label={t('k_pc_share')}
              card={() => ({ kind: 'power', player, clubName })}
              text={() => t('k_pc_share_text', { name: player.name, n: rating.overall, team: clubName })} />
          )}
          <HowRatingsWork />
        </div>
      </div>
    </section>
  );
}
