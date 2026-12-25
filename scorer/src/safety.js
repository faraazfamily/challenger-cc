// Keeping a match safe on a phone: the screen stays on while scoring, the browser is asked not
// to clear the saved matches, and the app can be installed. Everything here is a silent no-op
// on a browser that does not support it.
import { useEffect, useSyncExternalStore } from 'react';

// ---- screen stays on while a match is being scored ----
// The lock is dropped by the phone whenever the page is hidden, so it is asked for again each
// time the page comes back.
export function useWakeLock(active = true) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return undefined;
    let lock = null;
    let gone = false;
    const get = async () => {
      if (gone || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const got = await navigator.wakeLock.request('screen');
        if (gone) got.release().catch(() => {}); else lock = got;
      } catch { /* battery saver or not allowed: the screen just dims as usual */ }
    };
    get();
    document.addEventListener('visibilitychange', get);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', get);
      if (lock) lock.release().catch(() => {});
      lock = null;
    };
  }, [active]);
}

// ---- ask the browser to keep the matches (not clear them when the phone runs low on space) ----
// Asked once in the browser and once more as an installed app (browsers say yes far more
// readily to an installed app). A "no" is simply ignored.
const PERSIST_KEY = 'cs_persist';
export const isStandalone = () => {
  try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch { return false; }
};

export async function keepStorage() {
  try {
    if (!navigator.storage?.persist) return;
    const where = isStandalone() ? 'app' : 'web';
    const asked = localStorage.getItem(PERSIST_KEY) || '';
    if (asked === 'yes' || asked.split(',').includes(where)) return;
    const ok = (await navigator.storage.persisted?.()) || (await navigator.storage.persist());
    localStorage.setItem(PERSIST_KEY, ok ? 'yes' : [asked, where].filter(Boolean).join(','));
  } catch { /* private mode / not supported */ }
}

// ---- Install app ----
// Chrome-family browsers hand over an install prompt when (and only when) they are ready to
// install; the button shows only then. iPhone has no prompt, so Safari gets a one-line hint.
// This module is imported before React starts, so an early event is not missed.
let deferred = null;
const listeners = new Set();
let snapshot = { canPrompt: false, iosHint: false };

function publish(changes = {}) {
  snapshot = { ...snapshot, canPrompt: !!deferred, ...changes };
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  const ua = navigator.userAgent || '';
  const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|Snapchat|; wv\)/i.test(ua); // a chat app's built-in browser cannot install
  snapshot = { canPrompt: false, iosHint: ios && !inApp && !isStandalone() };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    publish();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    publish();
    keepStorage();
  });
}

export function useInstall() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => snapshot);
}

// The browser's own install question. 'accepted' | 'dismissed' | 'gone'
export async function installApp() {
  if (!deferred) return 'gone';
  const event = deferred;
  deferred = null; // an install prompt can only be used once
  publish();
  try {
    event.prompt();
    const { outcome } = await event.userChoice;
    return outcome;
  } catch {
    return 'gone';
  }
}
