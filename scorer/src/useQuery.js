import { useCallback, useSyncExternalStore } from 'react';

// The app's only routing: which screen is open lives in the URL's ?query (new=1, match=id,
// sc=tab, adv=1), so a refresh or the phone's back button lands on the same screen.
// setParams(fn(prev) => URLSearchParams, { replace }) works like react-router's useSearchParams.
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') window.addEventListener('popstate', notify);

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const read = () => window.location.search;

export function useQuery() {
  const search = useSyncExternalStore(subscribe, read);
  const params = new URLSearchParams(search);
  const setParams = useCallback((fn, { replace = false } = {}) => {
    const next = fn(new URLSearchParams(window.location.search));
    const q = next.toString();
    const url = `${window.location.pathname}${q ? `?${q}` : ''}`;
    if (replace) window.history.replaceState(null, '', url); else window.history.pushState(null, '', url);
    notify();
  }, []);
  return [params, setParams];
}
