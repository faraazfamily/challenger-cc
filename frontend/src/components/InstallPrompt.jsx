import { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import { appAction, closeInstallGuide, guideFor, openGuideFor, useInstall } from '../install';
import { t } from '../i18n';

const HIDE_KEY = 'cc_install_hidden_until';
const hiddenForNow = () => {
  try { return Date.now() < Number(localStorage.getItem(HIDE_KEY) || 0); } catch { return false; }
};
const isPhone = () => window.matchMedia('(max-width: 720px)').matches;

function AppGuide({ mode }) {
  const [copied, setCopied] = useState(false);
  const opening = mode === 'open';
  const guide = opening ? openGuideFor(navigator.userAgent) : guideFor(navigator.userAgent, navigator.maxTouchPoints);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') closeInstallGuide(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
    } catch { /* the address stays visible below for copying by hand */ }
  }

  return (
    <div className="modal-backdrop dlg-backdrop" onClick={closeInstallGuide}>
      <div className="modal-card dlg" role="dialog" aria-modal="true" aria-labelledby="install-title" onClick={(e) => e.stopPropagation()}>
        <div className="dlg-top">
          <img className="install-guide-icon" src="/icon-192.png" alt="" width="40" height="40" />
          <h3 id="install-title">{t(opening ? 'k_open_the_app' : 'k_install_the_app')}</h3>
          <button type="button" className="dlg-x" aria-label={t('k_close')} onClick={closeInstallGuide}><X size={18} /></button>
        </div>
        <ol className="install-steps">
          {guide.steps.map((s) => <li key={s}>{s}</li>)}
        </ol>
        {guide.note && <p className="install-note">{guide.note}</p>}
        {guide.openElsewhere && (
          <button type="button" className="btn btn-primary btn-icon install-copy" onClick={copy}>
            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
            {t(copied ? 'k_link_copied' : 'k_copy_link')}
          </button>
        )}
        {!opening && <p className="install-url">{window.location.host}</p>}
      </div>
    </div>
  );
}

// Phones without the app get a popup that asks to install it (one tap where the browser can
// install, otherwise the steps for that browser). "Not now" keeps it away for a day. Once the app
// is on the phone, every visit in the browser shows an "Open in app" bar instead, and one tap
// goes to the app; closing that bar only lasts for this visit. The navigation keeps its own button.
const OPEN_HIDE_KEY = 'cc_open_bar_closed';
const POPUP_DELAY = 1200; // let the page appear first
const openBarClosed = () => {
  try { return sessionStorage.getItem(OPEN_HIDE_KEY) === '1'; } catch { return false; }
};

export default function InstallPrompt() {
  const { canPrompt, guide, runningAsApp, hasApp } = useInstall();
  const [dismissed, setDismissed] = useState(hiddenForNow);
  const [barClosed, setBarClosed] = useState(openBarClosed);
  const [ready, setReady] = useState(false);
  const [phone] = useState(isPhone);

  useEffect(() => {
    const timer = setTimeout(() => setReady(true), POPUP_DELAY);
    return () => clearTimeout(timer);
  }, []);

  function dismiss() {
    setDismissed(true);
    try { localStorage.setItem(HIDE_KEY, String(Date.now() + 24 * 3600 * 1000)); } catch { /* private mode */ }
  }

  function closeBar() {
    setBarClosed(true);
    try { sessionStorage.setItem(OPEN_HIDE_KEY, '1'); } catch { /* private mode */ }
  }

  async function install() {
    setDismissed(true); // the browser's own prompt or the steps take over; a refusal counts as "not now"
    if (await appAction() === 'dismissed') dismiss();
  }

  const popup = ready && !hasApp && !dismissed && !guide && (phone || canPrompt);

  useEffect(() => {
    if (!popup) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') dismiss(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popup]);

  if (runningAsApp) return null;

  return (
    <>
      {popup && (
        <div className="modal-backdrop dlg-backdrop install-pop-backdrop" onClick={dismiss}>
          <div className="modal-card dlg install-pop" role="dialog" aria-modal="true" aria-labelledby="install-pop-title" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="dlg-x install-pop-x" aria-label={t('k_not_now')} onClick={dismiss}><X size={18} /></button>
            <img className="install-pop-icon" src="/icon-192.png" alt="" width="76" height="76" />
            <h3 id="install-pop-title">{t('k_install_the_app')}</h3>
            <p>{t('k_install_sub')}</p>
            <button type="button" className="btn btn-primary btn-icon install-pop-go" onClick={install} autoFocus>
              <Download size={18} aria-hidden="true" />
              {t('k_install')}
            </button>
            <button type="button" className="install-pop-later" onClick={dismiss}>{t('k_not_now')}</button>
          </div>
        </div>
      )}
      {hasApp && !barClosed && (
        <div className="install-card" role="region" aria-label={t('k_open_the_app')}>
          <img src="/icon-192.png" alt="" width="44" height="44" />
          <div className="install-text">
            <strong>{t('k_app_installed')}</strong>
            <span>{t('k_open_sub')}</span>
          </div>
          <button type="button" className="btn btn-primary btn-sm btn-icon" onClick={appAction}>
            <ExternalLink size={15} aria-hidden="true" />
            {t('k_open')}
          </button>
          <button type="button" className="install-x" aria-label={t('k_close')} onClick={closeBar}><X size={18} /></button>
        </div>
      )}
      {guide && <AppGuide mode={guide} />}
    </>
  );
}
