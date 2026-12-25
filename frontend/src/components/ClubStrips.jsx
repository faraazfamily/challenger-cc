import { useState } from 'react';
import { Megaphone, X, MapPin, MessageCircle, ExternalLink, Handshake, CalendarCheck } from 'lucide-react';
import { assetUrl } from '../api';
import { useClub, noticeIsLive, hiddenNotices, hideNotice, mapsLink, whatsappLink, safeUrl } from '../club';
import { t } from '../i18n';
import './club.css';

// Home page, very top: the club's current notices. Each can be closed, and stays closed on
// that phone. Draws nothing when there is none.
export function NoticeStrip() {
  const club = useClub();
  const [hidden, setHidden] = useState(hiddenNotices);
  const live = (club.notices || []).filter((n) => noticeIsLive(n));
  const shown = live.filter((n) => !hidden.includes(n.id));
  if (shown.length === 0) return null;
  return (
    <aside className="notice-strip" aria-label={t('k_cd_notice_label')}>
      <span className="notice-sweep" aria-hidden="true" />
      <div className="container">
        {shown.map((n, i) => (
          <div className="notice-row" key={n.id} style={{ '--i': i }}>
            <span className="notice-icon" aria-hidden="true"><Megaphone size={17} /></span>
            {/* the admin's own words, in whatever language they were typed */}
            <p className="notice-text" dir="auto">{n.text}</p>
            <button type="button" className="notice-x" aria-label={t('k_cd_dismiss')} title={t('k_cd_dismiss')}
              onClick={() => setHidden(hideNotice(n.id, live.map((x) => x.id)))}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </aside>
  );
}

// Home page: where the club plays and how to reach it. Hidden until the admin gives a ground
// address or a contact number.
export function ClubContact() {
  const club = useClub();
  const map = mapsLink(club);
  const chat = whatsappLink(club);
  if (!club.ground_address && !chat) return null;
  return (
    <section className="club-find" data-reveal aria-label={t('k_cd_find_us')}>
      <div className="club-find-top">
        <h2>{t('k_cd_find_us')}</h2>
        {club.founded_year ? <span className="club-since"><CalendarCheck size={14} aria-hidden="true" />{t('k_cd_since', { year: club.founded_year })}</span> : null}
      </div>
      <div className="club-find-grid">
        {club.ground_address && (
          <div className="club-find-item">
            <span className="club-find-icon" aria-hidden="true"><MapPin size={20} /></span>
            <div className="club-find-text">
              <span>{t('k_cd_home_ground')}</span>
              <strong dir="auto">{club.ground_address}</strong>
            </div>
            {map && (
              <a className="btn btn-ghost club-find-btn" href={map} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={16} aria-hidden="true" /> {t('k_cd_open_maps')}
              </a>
            )}
          </div>
        )}
        {chat && (
          <div className="club-find-item">
            <span className="club-find-icon chat" aria-hidden="true"><MessageCircle size={20} /></span>
            <div className="club-find-text">
              <span>{t('k_cd_contact')}</span>
              <strong dir="ltr">+{club.whatsapp}</strong>
            </div>
            <a className="btn club-find-btn club-chat" href={chat} target="_blank" rel="noopener noreferrer">
              <MessageCircle size={16} aria-hidden="true" /> {t('k_cd_chat')}
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

function SponsorTile({ sponsor, index }) {
  const [broken, setBroken] = useState(false);
  const href = safeUrl(sponsor.url);
  const logo = sponsor.logo_url && !broken ? assetUrl(sponsor.logo_url) : null;
  const inside = (
    <>
      {logo
        ? <img src={logo} alt="" loading="lazy" decoding="async" width="160" height="64" onError={() => setBroken(true)} />
        : <span className="sponsor-mark" aria-hidden="true"><Handshake size={24} /></span>}
      <strong dir="auto">{sponsor.name}</strong>
    </>
  );
  const props = { className: `sponsor-tile ${href ? 'link' : ''}`, style: { '--i': index }, 'data-reveal': true };
  // "sponsored" tells search engines this is a paid link; only http(s) addresses become links
  return href
    ? <a {...props} href={href} target="_blank" rel="noopener noreferrer sponsored">{inside}</a>
    : <div {...props}>{inside}</div>;
}

// Home page, near the bottom: the sponsors. Hidden while there is none.
export function SponsorStrip() {
  const club = useClub();
  const sponsors = (club.sponsors || []).slice(0, 8);
  if (sponsors.length === 0) return null;
  return (
    <section className="sponsor-strip" aria-label={t('k_cd_our_sponsors')}>
      <div className="section-head" data-reveal>
        <h2>{t('k_cd_our_sponsors')}</h2>
      </div>
      <div className="sponsor-grid">
        {sponsors.map((s, i) => <SponsorTile key={s.id} sponsor={s} index={i} />)}
      </div>
    </section>
  );
}
