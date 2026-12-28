// The app used to live at the addresses in OLD. Matches are kept by the browser for one
// address only, so on an old one this card tells the scorer how to take them along.
import { Download, ExternalLink } from 'lucide-react';
import { t } from './i18n';
import './moved.css';

export const NEW_ADDRESS = 'https://cricketscorer-app.vercel.app/';
const OLD = ['challengers-scorer.vercel.app', 'scoremaidan.vercel.app'];
export const atOldAddress = (host = window.location.hostname) => OLD.includes(host);

export default function MovedNotice({ hasMatches, onBackup }) {
  return (
    <section className="mv-card" aria-labelledby="mv-title">
      <strong id="mv-title">{t('k_sc_moved_title')}</strong>
      {hasMatches && <p>{t('k_sc_moved_steps')}</p>}
      <div className="mv-actions">
        {hasMatches && <button type="button" className="btn btn-secondary btn-icon" onClick={onBackup}><Download size={16} aria-hidden="true" /> {t('k_sc_backup')}</button>}
        <a className="btn btn-primary btn-icon" href={NEW_ADDRESS} target="_blank" rel="noopener"><ExternalLink size={16} aria-hidden="true" /> {t('k_sc_moved_open')}</a>
      </div>
    </section>
  );
}
