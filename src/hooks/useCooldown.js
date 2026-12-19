import { useCallback, useEffect, useRef, useState } from 'react';

/** Short UI cooldown that blocks rapid double-clicks on AI actions. */
export function useCooldown(ms = 3500) {
  const [cooling, setCooling] = useState(false);
  const timerRef = useRef(null);
  useEffect(() => () => clearTimeout(timerRef.current), []);
  const start = useCallback(() => {
    setCooling(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCooling(false), ms);
  }, [ms]);
  return [cooling, start];
}
