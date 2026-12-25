import { Link } from 'react-router-dom';
import { Compass, Home, Users, CalendarDays, Trophy } from 'lucide-react';
import { EmptyState } from '../components/Feedback';
import { t } from '../i18n';
import './notfound.css';

export default function NotFound() {
  return (
    <div className="container section nf">
      <span className="nf-code" dir="ltr" aria-hidden="true">404</span>
      <EmptyState icon={Compass} title={t('k_page_not_found')}>
        {t('k_page_not_found_msg')}
      </EmptyState>
      <p className="nf-actions">
        <Link to="/" className="btn btn-primary btn-icon"><Home size={16} aria-hidden="true" /> {t('k_back_home')}</Link>
        <Link to="/players" className="btn btn-ghost btn-icon"><Users size={16} aria-hidden="true" /> {t('k_squad')}</Link>
        <Link to="/matches" className="btn btn-ghost btn-icon"><CalendarDays size={16} aria-hidden="true" /> {t('k_matches')}</Link>
        <Link to="/leaderboard" className="btn btn-ghost btn-icon"><Trophy size={16} aria-hidden="true" /> {t('k_leaderboard')}</Link>
      </p>
    </div>
  );
}
