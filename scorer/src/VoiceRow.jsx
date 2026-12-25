import { Volume2, VolumeX } from 'lucide-react';
import { useDialog } from './Dialog';
import { t } from './i18n';
import { voiceSupported, useVoiceMode, cycleVoice } from './useVoice';
import './voicebar.css';

// More menu: "Speak the score aloud". One tap moves Off -> English -> Hindi -> Off.
// Shown greyed out, saying why, on a phone whose browser cannot speak.
export default function VoiceRow() {
  const { toast } = useDialog();
  const mode = useVoiceMode();
  const can = voiceSupported();
  const Icon = mode === 'off' ? VolumeX : Volume2;
  const state = !can ? t('k_sc_vo_none') : mode === 'off' ? t('k_sc_off') : t(`k_sc_vo_lang_${mode}`);
  return (
    <button type="button" className="sc-pick vb-row" disabled={!can} aria-disabled={!can} onClick={() => cycleVoice(toast)}>
      <span className="vb-row-name"><Icon size={17} aria-hidden="true" /><span>{t('k_sc_vo_setting')}</span></span>
      <span className={`sx-switch ${mode !== 'off' ? 'on' : ''}`} key={mode}>{state}</span>
    </button>
  );
}
