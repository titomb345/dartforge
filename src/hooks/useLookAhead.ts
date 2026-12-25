import { useCallback, useRef } from 'react';

/** How long a map the player dragged stays where they put it during a walk */
const LOOK_AHEAD_MS = 8_000;

/**
 * Looking ahead while a walk or trip is under way: the map was dragged, and
 * the next step must not pull it back at once. Call the result with true when
 * a drag ends, without it to ask. The center button (`centerVersion`) ends it.
 */
export function useLookAhead(walking: boolean, centerVersion: number) {
  const until = useRef(0);
  const center = useRef(centerVersion);
  if (center.current !== centerVersion) {
    center.current = centerVersion;
    until.current = 0;
  }
  const walkingRef = useRef(walking);
  walkingRef.current = walking;
  return useCallback((dragged = false): boolean => {
    if (dragged) until.current = Date.now() + LOOK_AHEAD_MS;
    return walkingRef.current && Date.now() < until.current;
  }, []);
}
