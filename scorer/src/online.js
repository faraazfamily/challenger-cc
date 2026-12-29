import { useEffect, useState } from 'react';

// true while the phone says it has a connection. The AI helper is only offered then.
export function useOnline() {
  const [on, setOn] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const check = () => setOn(navigator.onLine !== false);
    window.addEventListener('online', check);
    window.addEventListener('offline', check);
    return () => { window.removeEventListener('online', check); window.removeEventListener('offline', check); };
  }, []);
  return on;
}
