import { Crown, Flame, Trophy, Award, Zap, Star, Target, Medal as MedalIcon, CalendarCheck, Lock } from 'lucide-react';
import { bestBadge } from '../badges';
import { t } from '../i18n';
import './badges.css';

const ICONS = { crown: Crown, flame: Flame, trophy: Trophy, award: Award, zap: Zap, star: Star, target: Target, medal: MedalIcon, calendar: CalendarCheck };

// One achievement medal on the profile: a coloured disc when earned, a grey one with what is
// still needed when not. The outer <li> keeps a fixed class (the reveal script adds "in" to it).
export function Medal({ badge }) {
  const Icon = ICONS[badge.icon] || Star;
  const label = t(badge.label, badge.labelVars);
  return (
    <li className="medal-slot" data-reveal>
      <div className={`medal ${badge.tier} ${badge.earned ? 'earned' : 'locked'}`}>
        <span className="medal-disc" aria-hidden="true">
          <Icon size={24} strokeWidth={2.2} />
          {!badge.earned && <span className="medal-lock"><Lock size={11} strokeWidth={2.6} /></span>}
        </span>
        <strong className="medal-name">{label}</strong>
        {badge.earned
          ? null
          : <span className="medal-need"><span className="sr-only">{t('k_bdg_locked')}. </span>{t(badge.need, badge.needVars)}</span>}
      </div>
    </li>
  );
}

// The single best badge of a player, as a small pill on the squad card. Nothing when none.
export function BadgePill({ player }) {
  const badge = bestBadge(player.totals, player.joined_date);
  if (!badge) return null;
  const Icon = ICONS[badge.icon] || Star;
  return (
    <span className={`badge-pill ${badge.tier}`}>
      <Icon size={13} strokeWidth={2.4} aria-hidden="true" />
      <span>{t(badge.label, badge.labelVars)}</span>
    </span>
  );
}
