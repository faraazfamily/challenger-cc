import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, Users, CalendarDays, Trophy, Award, Medal, ListOrdered, Swords, ShieldCheck, Sparkles, LogIn, Menu, X, Download, ExternalLink } from 'lucide-react';
import { isLoggedIn } from '../api';
import { appAction, useInstall } from '../install';
import { t } from '../i18n';
import LanguagePicker from './LanguagePicker';

export default function Navbar() {
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { runningAsApp, hasApp } = useInstall();

  // Glass + shadow once the page scrolls; close the phone menu on every page change.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => { setOpen(false); }, [pathname, search]);

  const links = [
    ['/', t('k_home'), Home],
    ['/players', t('k_players'), Users],
    ['/matches', t('k_matches'), CalendarDays],
    ['/leaderboard', t('k_leaderboard'), Trophy],
    ['/records', t('k_records'), Award],
    ['/awards', t('k_aw_nav'), Medal],
    ['/tournaments', t('k_tt_nav'), ListOrdered],
    ['/compare', t('k_comparison'), Swords],
    ['/ask', t('k_ai_nav'), Sparkles],
    isLoggedIn() ? ['/admin', t('k_admin'), ShieldCheck] : ['/login', t('k_admin_login'), LogIn],
  ];
  const AppIcon = hasApp ? ExternalLink : Download;

  return (
    <header className={`navbar ${scrolled ? 'scrolled' : ''}`}>
      <div className="container">
        <Link to="/" className="brand">
          <img className="crest-logo" src="/crest-sm.webp" width="46" height="46" alt="The Challengers crest" />
          <span>The Challengers</span>
        </Link>
        <LanguagePicker />
        <button className="nav-toggle" type="button" aria-label={t(open ? 'k_close_menu' : 'k_open_menu')} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
        <nav className={open ? 'open' : ''} aria-label="Main">
          {links.map(([to, label, Icon]) => {
            const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
            return (
              <Link key={to} to={to} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
                <Icon size={17} strokeWidth={2.2} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
          {!runningAsApp && (
            <button type="button" className="nav-app" onClick={() => { setOpen(false); appAction(); }}>
              <AppIcon size={17} strokeWidth={2.2} aria-hidden="true" />
              <span>{t(hasApp ? 'k_open_in_app' : 'k_install_app')}</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
