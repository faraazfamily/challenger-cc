import { useEffect, useMemo } from 'react';
import AiPanel from './AiPanel';
import { Sheet } from './SendDialogs';
import { useDialog } from './Dialog';
import { shareMessage } from './share';
import { matchTables, careerTables, matchInfo, filled } from './aidata';
import { nextStep } from './engine';
import { listMatches } from './store';
import { useOnline } from './online';
import { API, t, useLanguage } from './i18n';

// The AI helper: opened from the match list (all matches on this phone) or from More in a match
// (this match too). It needs the internet: the question, the chat so far and the numbers go to our
// server, where a language model writes the answer (backend-go/ai/talk.py). The charts are still
// drawn here, from this phone's own numbers. It reads the match and never changes it.
// A match whose saved state is broken must not keep the others out.
const usable = () => listMatches(false).filter((r) => { try { nextStep(r.state); careerTables([r]); return true; } catch { return false; } });

// Rejects with an Error whose .why is 'wait' | 'busy' | 'net' | 'off'.
async function askServer(body) {
  const fail = (why) => { throw Object.assign(new Error(why), { why }); };
  if (navigator.onLine === false) fail('net');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 115000); // a sleeping server needs up to a minute to wake
  try {
    const res = await fetch(`${API}/api/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, app: 'scorer' }), signal: ctl.signal }).catch(() => fail('net'));
    if (res.status === 429) fail('wait');
    if (!res.ok) fail((await res.json().catch(() => ({}))).error === 'busy' ? 'busy' : 'off');
    return await res.json().catch(() => fail('off'));
  } finally { clearTimeout(timer); }
}

export default function AiDialog({ match, onClose }) {
  const { toast } = useDialog();
  const lang = useLanguage();
  const online = useOnline();
  const career = useMemo(() => { try { return careerTables(usable()); } catch { return {}; } }, []);
  const tables = useMemo(() => filled({ ...(match ? matchTables(match) : {}), ...career }), [match, career]);
  const info = useMemo(() => { try { return match ? matchInfo(match) : null; } catch { return null; } }, [match]);
  useEffect(() => { if (navigator.onLine !== false) fetch(`${API}/api/health`).catch(() => {}); }, []); // wakes a sleeping server while the question is typed
  const ask = (body) => askServer({ ...body, tables, info });
  const share = (text) => shareMessage(text).then((how) => { if (how === 'failed') toast(t('k_sc_share_fail'), 'error'); });
  return (
    <Sheet title={t('k_sc_ai_title')} onClose={onClose}>
      <AiPanel lang={lang} tables={tables} ask={ask} onShare={share} saveKey="cs_ai_boards" online={online}
        ideas={match ? ['i_match', 'i_report', 'i_predict', 'i_tips', 'i_caption', 'i_runs', 'i_overs', 'i_partner', 'i_rules'] : ['i_career', 'i_runs', 'i_wickets', 'i_teams', 'i_rules']} />
    </Sheet>
  );
}
