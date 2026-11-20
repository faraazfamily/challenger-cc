// The phone's "reduce motion" setting, for the few places that play media or move on their own.
export const reducedMotion = () => typeof window !== 'undefined'
  && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
