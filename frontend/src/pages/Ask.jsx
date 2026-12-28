import AiPanel from '../components/AiPanel';
import { useDialog } from '../components/Dialog';
import { api } from '../api';
import { copyLink } from '../share';
import { t, useLanguage } from '../i18n';

const IDEAS = ['i_club', 'i_runs', 'i_wickets', 'i_sixes', 'i_report', 'i_results', 'i_rules'];

// The AI helper of the website: questions about the club's public records.
export default function Ask() {
  const lang = useLanguage();
  const { toast } = useDialog();
  async function share(text) {
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const ok = await copyLink(text);
    toast(t(ok ? 'k_ai_copied' : 'k_ai_copy_fail'), ok ? 'success' : 'error');
  }
  return (
    <div className="container section">
      <h2>{t('k_ai_title')}</h2>
      <p>{t('k_ai_intro')}</p>
      <AiPanel lang={lang} ideas={IDEAS} ask={api.askAI} onShare={share} saveKey="cc_ai_boards" />
    </div>
  );
}
