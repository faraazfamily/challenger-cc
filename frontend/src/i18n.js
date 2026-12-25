import { useSyncExternalStore } from 'react';
import en from './en.json';
import { api, cached } from './api';

// Languages. Every fixed text has a key (k_home) and its wording per language lives in the
// database table "translations", read from /api/translations/<lang>. English is also bundled
// (en.json), so the site never shows bare keys while the API is slow, asleep or offline.
export const LANGS = [
  { code: 'en', name: 'English' },
  { code: 'hi', name: 'हिन्दी', locale: 'hi-IN-u-nu-latn', font: 'Noto+Sans+Devanagari' },
  { code: 'mr', name: 'मराठी', locale: 'mr-IN-u-nu-latn', font: 'Noto+Sans+Devanagari' },
  { code: 'ar', name: 'العربية', locale: 'ar-u-ca-gregory-nu-latn', font: 'Noto+Sans+Arabic', rtl: true },
  { code: 'ur', name: 'اردو', locale: 'ur-PK-u-nu-latn', font: 'Noto+Sans+Arabic', rtl: true },
];
const KEY = 'cc_lang';
const path = (code) => `/api/translations/${code}`;

let lang = LANGS[0];
let dict = en;
const listeners = new Set();
let version = 0;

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
  show(cached(path(current)) || {}); // last visit's words straight away, then the fresh ones
  api.getTranslations(current).then((words) => { if (lang.code === current) show(words); }).catch(() => {});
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

// App calls this, so a language change redraws every page without losing what was typed.
export function useLanguage() {
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version);
  return lang.code;
}

// t('k_is_ahead', { name: 'Asad' })
export function t(key, vars) {
  const text = dict[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m) : text;
}

// Texts that reach the page in English from the database or the API (roles, results, error
// messages): translated when the English wording is in the table, otherwise shown as they are.
const byEnglish = {};
Object.entries(en).forEach(([k, v]) => { byEnglish[v] ??= k; });
export const tx = (text) => (byEnglish[text] ? t(byEnglish[text]) : text);

// A bare day ("2026-11-16") is that day everywhere, not midnight UTC.
export const formatDate = (d) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T00:00:00` : d).toLocaleDateString(lang.locale);
