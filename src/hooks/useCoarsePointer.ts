import { useEffect, useState } from 'react';

const QUERY = '(pointer: coarse)';

/**
 * True when the primary input is touch (phones, tablets). Tracks changes —
 * e.g. a 2-in-1 detaching its keyboard — via the media query listener.
 */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(QUERY).matches,
  );

  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const onChange = (e: MediaQueryListEvent) => setCoarse(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return coarse;
}
