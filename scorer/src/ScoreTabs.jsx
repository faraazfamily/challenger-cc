import { useState } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, Clapperboard, ListOrdered, TableProperties } from 'lucide-react';
import { nextStep } from './engine';
import MatchStory from './MatchStory';
import { t } from './i18n';
import './graphs.css';
import './story.css';

// Small pieces the scoreboard, the result card and History share, so those screens only gain
// one tag each: the "Scorecard | Graphs" switch and the "Match story" button (which also holds
// the story it opens).
// `balls` adds the ball-by-ball tab (where an earlier ball can be fixed).
export function GraphTabs({ pane, setPane, balls = false }) {
  const tabs = [['card', 'k_sc_scorecard', TableProperties], ['graphs', 'k_sc_gr_tab', BarChart3], ...(balls ? [['balls', 'k_sc_fx_tab', ListOrdered]] : [])];
  return (
    <div className="sc-atabs gr-tabs" role="group" aria-label={t('k_sc_gr_view')}>
      {tabs.map(([k, label, Icon]) => (
        <button key={k} type="button" className={pane === k ? 'on' : ''} aria-pressed={pane === k} onClick={() => setPane(k)}>
          <Icon size={16} aria-hidden="true" style={{ verticalAlign: '-3px', marginInlineEnd: 6 }} />{t(label)}
        </button>
      ))}
    </div>
  );
}

// Shown only for a finished match. `className` lets each screen size it like its neighbours.
// `done`: the caller already knows the match is over (History works it out once per row).
export function StoryButton({ match, done, className = 'btn btn-secondary btn-sm' }) {
  const [open, setOpen] = useState(false);
  let over = !!done;
  if (done === undefined) { try { over = nextStep(match).kind === 'done'; } catch { /* a broken saved match: no story */ } }
  if (!over) return null;
  return (
    <>
      <button type="button" className={`${className} btn-icon st-open`} onClick={() => setOpen(true)}><Clapperboard size={16} aria-hidden="true" /> {t('k_sc_st_open')}</button>
      {/* on the page itself, not inside the card: nothing can clip or shift a full-screen story */}
      {open && createPortal(<MatchStory match={match} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}
