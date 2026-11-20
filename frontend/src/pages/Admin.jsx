import { useEffect, useState } from 'react';
import { Users, CalendarDays, Trophy, FileUp, LogOut, KeyRound } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, isLoggedIn } from '../api';
import AdminPlayers from '../components/AdminPlayers';
import AdminMatches from '../components/AdminMatches';
import AdminTournaments from '../components/AdminTournaments';
import AdminScorecard from '../components/AdminScorecard';
import AdminAccount from '../components/AdminAccount';

const TABS = ['Players', 'Matches', 'Tournaments', 'Upload Scorecard', 'Account'];
const ICONS = { Players: Users, Matches: CalendarDays, Tournaments: Trophy, 'Upload Scorecard': FileUp, Account: KeyRound };
const slug = (t) => t.toLowerCase().replace(/ /g, '-');
const TabIcon = ({ name, ...rest }) => { const Icon = ICONS[name]; return <Icon aria-hidden="true" {...rest} />; };

// Username from the login token, for the greeting (display only; the server checks the token).
function adminName() {
  try {
    const token = localStorage.getItem('cc_token') || '';
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).username || 'admin';
  } catch {
    return 'admin';
  }
}

export default function Admin() {
  // The open tab lives in the URL (/admin?tab=matches), so a refresh stays on it.
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => slug(t) === params.get('tab')) || TABS[0];
  const setTab = (t) => setParams({ tab: slug(t) });

  // On a phone the tab strip scrolls sideways: bring the open tab into view after a refresh.
  useEffect(() => {
    // scroll only the strip sideways (scrollIntoView would also move the page under the sticky bar)
    const strip = document.querySelector('.admin-tabs');
    const active = strip?.querySelector('.stat-tab.active');
    if (strip && active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
  }, [tab]);
  const navigate = useNavigate();

  useEffect(() => {
    // A token that is there but no longer valid means the login ran out.
    if (!isLoggedIn()) navigate(localStorage.getItem('cc_token') ? '/login?expired=1' : '/login');
  }, [navigate]);

  function logout() {
    localStorage.removeItem('cc_token');
    navigate('/login');
  }

  return (
    <div className="container section">
      <div className="admin-head">
        <div>
          <h2>Admin Panel</h2>
          <p className="admin-hello">Welcome back, <strong>{adminName()}</strong></p>
        </div>
        <button className="btn btn-secondary btn-sm btn-icon" onClick={logout}><LogOut size={15} aria-hidden="true" /> Log out</button>
      </div>
      <div className="stat-tabs admin-tabs">
        {TABS.map((t) => (
          <button key={t} type="button" className={`stat-tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            <TabIcon name={t} size={16} className="admin-tab-icon" />{t}
          </button>
        ))}
      </div>
      <div className="admin-pane" key={tab}>
        {tab === 'Players' && <AdminPlayers />}
        {tab === 'Matches' && <AdminMatches />}
        {tab === 'Tournaments' && <AdminTournaments />}
        {tab === 'Upload Scorecard' && <AdminScorecard />}
        {tab === 'Account' && <AdminAccount />}
      </div>
    </div>
  );
}
