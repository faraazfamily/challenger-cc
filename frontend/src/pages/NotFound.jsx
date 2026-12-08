import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';
import { EmptyState } from '../components/Feedback';
import { t } from '../i18n';

export default function NotFound() {
  return (
    <div className="container section">
      <EmptyState icon={Compass} title={t('k_page_not_found')}>
        {t('k_page_not_found_msg')}
      </EmptyState>
      <p style={{ textAlign: 'center', marginTop: 16 }}>
        <Link to="/" className="btn btn-primary btn-icon"><Home size={16} aria-hidden="true" /> {t('k_back_home')}</Link>
      </p>
    </div>
  );
}
