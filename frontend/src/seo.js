// Page title, description and canonical address for search engines and shared links.
// English on purpose: it is what search engines index.
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export const SITE = 'https://challenger-cc.vercel.app';
const NAME = 'The Challengers Cricket Club';

const PAGES = {
  '/': [`${NAME} | Squad, Scores & Player Stats`, 'Official website of The Challengers Cricket Club: live scores, match results, squad, player career stats, records and leaderboard.'],
  '/players': ['Squad and Players', 'Meet the squad of The Challengers Cricket Club, with batting, bowling and career stats for every player.'],
  '/matches': ['Matches and Results', 'Match results, scorecards and upcoming fixtures of The Challengers Cricket Club.'],
  '/leaderboard': ['Leaderboard', 'Top run scorers, wicket takers and most valuable players of The Challengers Cricket Club.'],
  '/records': ['Club Records', 'Batting, bowling and team records of The Challengers Cricket Club.'],
  '/awards': ['Awards and Hall of Fame', 'Yearly awards and hall of fame of The Challengers Cricket Club.'],
  '/tournaments': ['Tournaments and Points Table', 'Tournaments played by The Challengers Cricket Club, with points tables and net run rate.'],
  '/compare': ['Compare Players', 'Compare the career stats of two players of The Challengers Cricket Club.'],
  '/ask': ['Ask AI', 'Ask about the matches and players of The Challengers Cricket Club and get answers with charts.'],
};

function tag(selector, make) {
  let el = document.head.querySelector(selector);
  if (!el) { el = make(); document.head.appendChild(el); }
  return el;
}

const meta = (attr, key, content) => tag(`meta[${attr}="${key}"]`, () => {
  const el = document.createElement('meta');
  el.setAttribute(attr, key);
  return el;
}).setAttribute('content', content);

export function setSeo(title, description, path, index = true) {
  const full = title.includes(NAME) ? title : `${title} | ${NAME}`;
  const url = SITE + path;
  document.title = full;
  meta('name', 'description', description);
  meta('name', 'robots', index ? 'index, follow' : 'noindex');
  meta('property', 'og:title', full);
  meta('property', 'og:description', description);
  meta('property', 'og:url', url);
  tag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' })).setAttribute('href', url);
}

// Rendered before the routes, so a page that knows more (a player, a match) overrides it.
export function Seo() {
  const { pathname } = useLocation();
  useEffect(() => {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    const known = PAGES[path];
    if (known) setSeo(known[0], known[1], path);
    else if (/^\/(players|matches|tournaments)\/\d+$/.test(path)) setSeo(...PAGES[`/${path.split('/')[1]}`], path);
    else if (path.startsWith('/live/')) setSeo('Live Score', 'Ball by ball live score of The Challengers Cricket Club.', path, false);
    else setSeo(NAME, PAGES['/'][1], path, false); // admin, login, unknown addresses
  }, [pathname]);
  return null;
}
