// The speaking scorer: the browser side. Off unless the scorer switches it on in the More menu
// (kept in localStorage cs_voice: 'off' | 'en' | 'hi'). Uses the phone's own speech
// (speechSynthesis): free, and works with no network when the voice is installed.
// Where the browser has no speech, all of this does nothing.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useDialog } from './Dialog';
import { t } from './i18n';
import { matchLine, isUndo, pickVoice, spokenLang, sampleLine, VOICE_LANGS } from './voice';

const KEY = 'cs_voice';
const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null);
export const voiceSupported = () => !!synth();

// ---- the choice, shared by the More menu row and the hook
function saved() {
  try { const v = localStorage.getItem(KEY); return VOICE_LANGS.includes(v) ? v : 'off'; } catch { return 'off'; }
}
let mode = saved();
const listeners = new Set();
export function setVoiceMode(next) {
  mode = VOICE_LANGS.includes(next) ? next : 'off';
  try { localStorage.setItem(KEY, mode); } catch { /* lasts for this visit only */ }
  listeners.forEach((l) => l());
}
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const useVoiceMode = () => useSyncExternalStore(subscribe, () => (voiceSupported() ? mode : 'off'));
export const nextVoiceMode = (cur) => ['off', ...VOICE_LANGS][(['off', ...VOICE_LANGS].indexOf(cur) + 1) % (VOICE_LANGS.length + 1)];

// Phones load their voice list late: asking early makes it ready by the first ball.
const voices = () => { try { return synth()?.getVoices() || []; } catch { return []; } };
voices();

let toldNoHindi = false;
export const stopSpeaking = () => { try { synth()?.cancel(); } catch { /* nothing was being said */ } };

// Says one line now. Whatever is still being said is dropped first, so a fast scorer never
// hears a backlog. line: (language really spoken) -> text. Returns true when English had to
// stand in for Hindi and the scorer has not been told yet.
export function speak(line, wanted) {
  const sy = synth();
  if (!sy) return false;
  const list = voices();
  const { lang, fellBack } = spokenLang(list, wanted);
  const text = line(lang);
  try {
    // lines that say nothing (a new bowler, a swap) leave the last sentence to finish
    if (text) {
      if (sy.speaking || sy.pending) sy.cancel();
      const u = new window.SpeechSynthesisUtterance(text);
      const voice = pickVoice(list, lang);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || (lang === 'hi' ? 'hi-IN' : 'en-IN');
      u.rate = 1.05;
      sy.speak(u);
    }
  } catch { /* speech is an extra: scoring goes on */ }
  if (fellBack && !toldNoHindi) { toldNoHindi = true; return true; }
  return false;
}

// Call once from the scoring screen with the match: every new entry is read out.
export function useVoice(match) {
  const on = useVoiceMode();
  const { toast } = useDialog();
  const seen = useRef(match);
  useEffect(() => {
    const prev = seen.current;
    seen.current = match;
    if (on === 'off' || prev === match) return;
    if (isUndo(prev, match)) { stopSpeaking(); return; }
    let any = false;
    const fell = speak((lang) => { const text = matchLine(prev, match, lang); any = !!text; return text; }, on);
    if (fell && any) toast(t('k_sc_vo_no_hindi'), 'info', 5000);
    else if (fell) toldNoHindi = false; // nothing was said: tell on the first real line
  }, [match]);
  // leaving the scoring screen ends the talking
  useEffect(() => stopSpeaking, []);
}

// The More menu row: Off -> English -> Hindi -> Off. Switching on says a short line, which also
// lets phones that only speak after a tap (iPhone) speak for the rest of the visit.
export function cycleVoice(toast) {
  const next = nextVoiceMode(mode);
  setVoiceMode(next);
  if (next === 'off') { stopSpeaking(); return; }
  if (speak(sampleLine, next)) toast(t('k_sc_vo_no_hindi'), 'info', 5000);
}
