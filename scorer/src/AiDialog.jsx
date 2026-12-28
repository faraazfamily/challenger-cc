import { useMemo } from 'react';
import AiPanel from './AiPanel';
import { Sheet } from './SendDialogs';
import { useDialog } from './Dialog';
import { shareMessage } from './share';
import { matchTables, careerTables, matchInfo, filled } from './aidata';
import { answer } from './ai/mind';
import { nextStep } from './engine';
import { listMatches } from './store';
import { t, useLanguage } from './i18n';

// The AI helper: opened from the match list (all matches on this phone) or from More in a match
// (this match too). It works on the phone itself, with no internet; it reads the match and never
// changes it.
// A match whose saved state is broken must not keep the others out.
const usable = () => listMatches(false).filter((r) => { try { nextStep(r.state); careerTables([r]); return true; } catch { return false; } });

export default function AiDialog({ match, onClose }) {
  const { toast } = useDialog();
  const lang = useLanguage();
  const career = useMemo(() => { try { return careerTables(usable()); } catch { return {}; } }, []);
  const tables = useMemo(() => filled({ ...(match ? matchTables(match) : {}), ...career }), [match, career]);
  const ask = async (body) => answer(body.question, tables, match ? matchInfo(match) : null, body.lang, body.previous?.question);
  const share = (text) => shareMessage(text).then((how) => { if (how === 'failed') toast(t('k_sc_share_fail'), 'error'); });
  return (
    <Sheet title={t('k_sc_ai_title')} onClose={onClose}>
      <AiPanel lang={lang} tables={tables} ask={ask} onShare={share} saveKey="cs_ai_boards"
        ideas={match ? ['i_match', 'i_report', 'i_predict', 'i_tips', 'i_caption', 'i_runs', 'i_overs', 'i_partner', 'i_rules'] : ['i_career', 'i_runs', 'i_wickets', 'i_teams', 'i_rules']} />
    </Sheet>
  );
}
