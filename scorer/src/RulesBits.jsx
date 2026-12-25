import { useState } from 'react';
import { ChevronDown, ScrollText, BookmarkCheck } from 'lucide-react';
import { t } from './i18n';
import { useDialog } from './Dialog';
import { activeRules, savedRules, saveRules, samePreset, rulesError, RULE_RANGE } from './localrules';
import './localrules.css';

// Local rules for street / club cricket (localrules.js; the engine enforces them).
//   LocalRulesCard  the block in Advanced settings of a new match, closed until tapped
//   PresetButton    "Use my club's rules": one tap, shown when a saved set is not on yet
//   RulesChip       the small chip on the scoring screen (only when a rule is on)
//   RulesList       the plain list it opens

const NAMES = {
  lastMan: 'k_sc_lr_r_last_man', retireAt: 'k_sc_lr_r_retire_at', retireBack: 'k_sc_lr_r_retire_back', wideCounts: 'k_sc_lr_r_wide',
  nbCounts: 'k_sc_lr_r_nb', noFreeHit: 'k_sc_lr_r_no_free_hit', maxOverBalls: 'k_sc_lr_r_over_max', firstBallSafe: 'k_sc_lr_r_first_ball',
};
// numbers stay left-to-right inside Arabic and Urdu sentences
const ruleText = (r) => t(NAMES[r.key], { n: `\u2066${r.n}\u2069` });

export function usePreset(cfg, setCfg) {
  const { toast } = useDialog();
  const [preset, setPreset] = useState(savedRules);
  const offer = !!preset && !samePreset(cfg, preset);
  const apply = () => { setCfg({ ...cfg, rules: { ...preset.rules }, freeHit: preset.freeHit }); toast(t('k_sc_lr_used'), 'success'); };
  const save = () => {
    if (!saveRules(cfg)) { toast(t('k_sc_lr_save_fail'), 'error', 5000); return; }
    setPreset(savedRules());
    toast(t('k_sc_lr_saved'), 'success', 5000);
  };
  return { offer, apply, save };
}

export function PresetButton({ preset, className = '' }) {
  if (!preset.offer) return null;
  return (
    <button type="button" className={`btn btn-secondary btn-icon lr-use ${className}`} onClick={preset.apply}>
      <BookmarkCheck size={16} aria-hidden="true" /> <span>{t('k_sc_lr_use')}</span>
    </button>
  );
}

function Switch({ label, note, on, onChange }) {
  return (
    <button type="button" className="sc-pick lr-row" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="lr-text"><strong>{label}</strong>{note && <span>{note}</span>}</span>
      <span className={`sx-switch ${on ? 'on' : ''}`}>{t(on ? 'k_sc_on' : 'k_sc_off')}</span>
    </button>
  );
}

function NumberRow({ id, label, note, value, range, placeholder, bad, onChange }) {
  return (
    <div className={`lr-num ${value ? 'on' : ''}`}>
      <label htmlFor={id} className="lr-text"><strong>{label}</strong><span>{note}</span></label>
      <input id={id} type="number" inputMode="numeric" dir="ltr" min={range[0]} max={range[1]} step="1" placeholder={placeholder}
        aria-invalid={bad || undefined} value={value || ''} onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />
    </div>
  );
}

export function LocalRulesCard({ cfg, setCfg, preset }) {
  const [open, setOpen] = useState(false);
  const rules = cfg.rules || {};
  const set = (key, value) => setCfg({ ...cfg, rules: { ...rules, [key]: value } });
  const count = activeRules(cfg).length;
  const bad = rulesError(rules);
  return (
    <div className={`card sc-panel lr-card ${open ? 'open' : ''}`}>
      <button type="button" className="lr-head" aria-expanded={open} aria-controls="lr-body" onClick={() => setOpen(!open)}>
        <span className="lr-icon" aria-hidden="true"><ScrollText size={19} /></span>
        <span className="lr-text">
          <strong>{t('k_sc_lr_title')}</strong>
          <span>{count ? t('k_sc_lr_count', { n: count }) : t('k_sc_lr_hint')}</span>
        </span>
        <ChevronDown size={20} className="lr-chev" aria-hidden="true" />
      </button>
      <PresetButton preset={preset} className="lr-use-card" />
      {open && (
        <div className="lr-body" id="lr-body">
          <Switch label={t('k_sc_lr_last_man')} note={t('k_sc_lr_last_man_d')} on={rules.lastMan === true} onChange={(v) => set('lastMan', v)} />
          <NumberRow id="lr-retire" label={t('k_sc_lr_retire_at')} note={t('k_sc_lr_retire_at_d')} value={rules.retireAt} range={RULE_RANGE.retireAt} placeholder="30"
            bad={bad === 'retire'} onChange={(v) => set('retireAt', v)} />
          {bad === 'retire' && <div className="error-text lr-err">{t('k_sc_lr_err_retire')}</div>}
          {rules.retireAt > 0 && <Switch label={t('k_sc_lr_retire_back')} on={rules.retireBack === true} onChange={(v) => set('retireBack', v)} />}
          <Switch label={t('k_sc_lr_wide')} note={t('k_sc_lr_rebowl_d')} on={rules.wideCounts === true} onChange={(v) => set('wideCounts', v)} />
          <Switch label={t('k_sc_lr_nb')} note={t('k_sc_lr_rebowl_d')} on={rules.nbCounts === true} onChange={(v) => set('nbCounts', v)} />
          <Switch label={t('k_sc_lr_no_free_hit')} on={!cfg.freeHit} onChange={(v) => setCfg({ ...cfg, freeHit: !v })} />
          <NumberRow id="lr-over" label={t('k_sc_lr_over_max')} note={t('k_sc_lr_over_max_d')} value={rules.maxOverBalls} range={RULE_RANGE.maxOverBalls} placeholder="8"
            bad={bad === 'over'} onChange={(v) => set('maxOverBalls', v)} />
          {bad === 'over' && <div className="error-text lr-err">{t('k_sc_lr_err_over')}</div>}
          <Switch label={t('k_sc_lr_first_ball')} note={t('k_sc_lr_first_ball_d')} on={rules.firstBallSafe === true} onChange={(v) => set('firstBallSafe', v)} />
          <div className="lr-actions">
            <button type="button" className="btn btn-primary btn-icon" disabled={!count || !!bad} onClick={preset.save}>
              <BookmarkCheck size={16} aria-hidden="true" /> <span>{t('k_sc_lr_save')}</span>
            </button>
            <button type="button" className="btn btn-secondary" disabled={!count && !bad} onClick={() => setCfg({ ...cfg, rules: {}, freeHit: true })}>{t('k_sc_lr_clear')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RulesChip({ config, onOpen }) {
  const n = activeRules(config).length;
  if (!n) return null;
  return (
    <button type="button" className="lr-chip" aria-label={t('k_sc_lr_chip_aria', { n })} title={t('k_sc_lr_title')} onClick={onOpen}>
      <ScrollText size={11} aria-hidden="true" /><span>{t('k_sc_lr_title')}</span>
    </button>
  );
}

export function RulesList({ config }) {
  return (
    <ul className="lr-list">
      {activeRules(config).map((r) => <li key={r.key}>{ruleText(r)}</li>)}
    </ul>
  );
}
