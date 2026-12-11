import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { LANGS, setLanguage, t, useLanguage } from './i18n';

// "EN v" pill in the app bar; opens a small list of languages, each with its code in a badge.
export default function LanguagePicker() {
  const lang = useLanguage();
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const pillRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    boxRef.current.querySelector('.lang-item.on')?.focus();
    const onDown = (e) => { if (!boxRef.current.contains(e.target)) setOpen(false); };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);

  function close() {
    setOpen(false);
    pillRef.current.focus();
  }

  function onKeyDown(e) {
    if (!open) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...boxRef.current.querySelectorAll('.lang-item')];
    const i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  }

  return (
    <div className="lang-pick" ref={boxRef} onKeyDown={onKeyDown}>
      <button ref={pillRef} type="button" className="lang-pill" aria-haspopup="menu" aria-expanded={open} aria-label={`${t('k_sc_language')}: ${LANGS.find((l) => l.code === lang).name}`} onClick={() => setOpen((v) => !v)}>
        {lang.toUpperCase()}
        <ChevronDown size={16} className={open ? 'up' : ''} aria-hidden="true" />
      </button>
      {open && (
        <div className="lang-menu" role="menu" aria-label={t('k_sc_language')}>
          {LANGS.map((l) => (
            <button key={l.code} type="button" role="menuitemradio" aria-checked={l.code === lang} lang={l.code}
              className={`lang-item ${l.code === lang ? 'on' : ''}`} onClick={() => { setLanguage(l.code); close(); }}>
              <span>{l.name}</span>
              <span className="lang-code" aria-hidden="true">{l.code.toUpperCase()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
