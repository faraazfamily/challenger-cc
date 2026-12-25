import { useSyncExternalStore } from 'react';
import en from './en.json';
import { setSay } from './engine';

// Languages. Every fixed text has a key (k_sc_...) whose wording per language lives in the club
// database's "translations" table, read from the club API (/api/translations/<lang>?app=scorer).
// The words are kept on the phone for offline grounds, and English is bundled (en.json), so the
// app works with no network and never shows bare keys.
export const LANGS = [
  { code: 'en', name: 'English' },
  { code: 'hi', name: 'हिन्दी', font: 'Noto+Sans+Devanagari' },
  { code: 'mr', name: 'मराठी', font: 'Noto+Sans+Devanagari' },
  { code: 'ar', name: 'العربية', font: 'Noto+Sans+Arabic', rtl: true },
  { code: 'ur', name: 'اردو', font: 'Noto+Sans+Arabic', rtl: true },
];
export const API = import.meta.env.DEV ? '' : 'https://challenger-cc.onrender.com'; // dev: vite proxy
const KEY = 'cs_lang';
const SAVED = (code) => `cs_words_${code}`;

let lang = LANGS[0];
let dict = en;
let version = 0;
const listeners = new Set();

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function show(words) {
  dict = { ...en, ...words };
  version += 1;
  listeners.forEach((l) => l());
}

function use(code) {
  lang = LANGS.find((l) => l.code === code) || LANGS[0];
  const { code: current, rtl, font } = lang;
  document.documentElement.lang = current;
  document.documentElement.dir = rtl ? 'rtl' : 'ltr';
  if (font && !document.getElementById(font)) {
    const link = document.createElement('link');
    link.id = font;
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${font}:wght@400;500;600;700;800&display=swap`;
    document.head.append(link);
  }
  show(current === 'en' ? {} : read(SAVED(current)) || {}); // the phone's copy straight away
  if (current === 'en') return;
  fetch(`${API}/api/translations/${current}?app=scorer`)
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((words) => {
      try { localStorage.setItem(SAVED(current), JSON.stringify(words)); } catch { /* storage full */ }
      if (lang.code === current) show(words);
    })
    .catch(() => {}); // offline: the saved copy (or English) stays
}

export function startLanguage() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* private mode: English */ }
  use(saved);
}

export function setLanguage(code) {
  try { localStorage.setItem(KEY, code); } catch { /* lasts for this visit only */ }
  use(code);
}

// App calls this, so a language change redraws every screen without losing what was typed.
export function useLanguage() {
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version);
  return lang.code;
}

// Changes whenever new words arrive (not only when the language does): for screens that keep
// worded text in a memo.
export const useWords = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version);

// t('k_sc_already_out', { name: 'Asad' })
export function t(key, vars) {
  const text = dict[key] ?? en[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : text;
}

// The engine's sentences (results, situation, dismissals) in the chosen language.
setSay((k, v) => t(`k_sc_e_${k}`, v));

// Match type names: T20 / ODI are the same everywhere.
export const formatName = (f) => ({ Test: t('k_sc_test'), Custom: t('k_sc_custom') }[f] || f);
