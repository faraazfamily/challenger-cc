// Speaking a question instead of typing it: the browser's own speech recognition (on Android
// Chrome, Google turns the speech into text). Where a browser has none, `supported` is false and
// no microphone button is shown. The scorer app and the website each have a copy of this file.
import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const SPOKEN = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN', ar: 'ar-SA', ur: 'ur-PK' };

// onText(words, done): the words so far, and once more with done = true when the person stopped.
// onError('blocked' | 'net' | 'nothing' | 'other'); most phones need the internet for this
export function useListen({ lang, onText, onError }) {
  const [on, setOn] = useState(false);
  const rec = useRef(null);
  const calls = useRef({});
  calls.current = { onText, onError };

  const stop = useCallback(() => { try { rec.current?.stop(); } catch { /* already stopped */ } }, []);
  useEffect(() => () => { const r = rec.current; rec.current = null; try { r?.abort(); } catch { /* already stopped */ } }, []);

  const start = useCallback(() => {
    if (!Recognition || rec.current) return;
    const r = new Recognition();
    rec.current = r;
    r.lang = SPOKEN[lang] || 'en-IN';
    r.interimResults = true;
    r.continuous = false;
    let words = '';
    let failed = '';
    r.onresult = (e) => {
      words = Array.from(e.results).map((x) => x[0].transcript).join(' ').trim();
      if (rec.current === r) calls.current.onText(words, false);
    };
    r.onerror = (e) => { failed = e.error; };
    r.onend = () => {
      if (rec.current !== r) return; // the panel was closed
      rec.current = null;
      setOn(false);
      if (words) calls.current.onText(words, true);
      else if (failed !== 'aborted') calls.current.onError(/not-allowed|service-not-allowed|audio-capture/.test(failed) ? 'blocked' : failed === 'network' ? 'net' : failed && failed !== 'no-speech' ? 'other' : 'nothing');
    };
    try { r.start(); setOn(true); } catch { rec.current = null; calls.current.onError('other'); }
  }, [lang]);

  return { supported: !!Recognition, on, start, stop };
}
