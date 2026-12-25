import { t, tx } from '../i18n';
import { useClub, clubName, CLUB_TAGLINE } from '../club';
export default function Footer() {
  const club = useClub(); // the admin's own name and tagline once they are set (Admin > Club)
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <div className="footer-brand">
          <img src="/crest-sm.webp" alt="" width="44" height="44" loading="lazy" />
          <div>
            <strong>{clubName(club)}</strong>
            <span>{tx(club.tagline || CLUB_TAGLINE)}</span>
          </div>
        </div>
      </div>
      <div className="footer-copy">{t('k_footer_club')} &copy; {new Date().getFullYear()}</div>
    </footer>
  );
}
