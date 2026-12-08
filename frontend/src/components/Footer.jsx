import { t } from '../i18n';
export default function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <img src="/crest-sm.webp" alt="" width="44" height="44" loading="lazy" />
          <div>
            <strong>The Challengers</strong>
            <span>{t('k_tagline')}</span>
          </div>
        </div>
      </div>
      <div className="footer-copy">{t('k_footer_club')} &copy; {new Date().getFullYear()}</div>
    </footer>
  );
}
