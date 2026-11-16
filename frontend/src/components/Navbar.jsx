import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, Users, CalendarDays, Trophy, Swords, ShieldCheck, LogIn, Menu, X, Download, ExternalLink } from 'lucide-react';
import { isLoggedIn } from '../api';
import { appAction, useInstall } from '../install';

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
    ['/', 'Home', Home],
    ['/players', 'Players', Users],
    ['/matches', 'Matches', CalendarDays],
    ['/leaderboard', 'Leaderboard', Trophy],
    ['/compare', 'Comparison', Swords],
    isLoggedIn() ? ['/admin', 'Admin', ShieldCheck] : ['/login', 'Admin Login', LogIn],
  ];
  const AppIcon = hasApp ? ExternalLink : Download;

  return (
    <header className={`navbar ${scrolled ? 'scrolled' : ''}`}>
      <div className="container">
        <Link to="/" className="brand">
          <img className="crest-logo" src="/crest-sm.webp" width="46" height="46" alt="The Challengers crest" />
          <span>The Challengers</span>
        </Link>
        <button className="nav-toggle" type="button" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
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
              <span>{hasApp ? 'Open in app' : 'Install app'}</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
