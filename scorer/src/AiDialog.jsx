import { useMemo } from 'react';
import AiPanel from './AiPanel';
import { Sheet } from './SendDialogs';
import { useDialog } from './Dialog';
import { shareMessage } from './share';
import { matchTables, careerTables, matchFacts, filled } from './aidata';
import { nextStep } from './engine';
import { listMatches } from './store';
import { API, t, useLanguage } from './i18n';

// The AI helper: opened from the match list (all matches on this phone) or from More in a match
// (this match too). It reads the match and never changes it.
async function post(body) {
  const fail = (why) => { throw Object.assign(new Error(why), { why }); };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 115000); // a sleeping server needs up to a minute to wake
  try {
    const res = await fetch(`${API}/api/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' })
      .catch(() => fail('net'));
    if (res.status === 429) fail('wait');
    if (!res.ok) fail((await res.json().catch(() => ({}))).error === 'busy' ? 'busy' : 'off');
    return await res.json().catch(() => fail('off'));
  } finally { clearTimeout(timer); }
}

// A match whose saved state is broken must not keep the others out.
const usable = () => listMatches(false).filter((r) => { try { nextStep(r.state); careerTables([r]); return true; } catch { return false; } });

export default function AiDialog({ match, onClose }) {
  const { toast } = useDialog();
  const lang = useLanguage();
  const career = useMemo(() => { try { return careerTables(usable()); } catch { return {}; } }, []);
  const tables = useMemo(() => filled({ ...(match ? matchTables(match) : {}), ...career }), [match, career]);
  const ask = (body) => post({ ...body, app: 'scorer', tables, facts: match ? matchFacts(match) : ['These are all the matches scored on this phone.'] });
  const share = (text) => shareMessage(text).then((how) => { if (how === 'failed') toast(t('k_sc_share_fail'), 'error'); });
  return (
    <Sheet title={t('k_sc_ai_title')} onClose={onClose}>
      <AiPanel lang={lang} tables={tables} ask={ask} onShare={share} saveKey="cs_ai_boards"
        ideas={match ? ['i_match', 'i_report', 'i_runs', 'i_overs', 'i_partner'] : ['i_career', 'i_runs', 'i_wickets', 'i_teams']} />
    </Sheet>
  );
}
