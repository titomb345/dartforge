import { useEffect } from 'react';
import { useLatestRef } from '../hooks/useLatestRef';
import type { Panel } from '../types';

/**
 * Asked before the open slide-out makes way for another panel (or for none).
 * True: it can go. False: it asks about something unsaved first, and calls
 * `go` itself once that is answered.
 */
export type CloseGuard = (to: Panel | null, go: () => void) => boolean;

let guard: CloseGuard | null = null;

/** Leave the open slide-out, unless it has to ask first. False: it asks */
export function leavePanel(to: Panel | null, go: () => void): boolean {
  if (guard && !guard(to, go)) return false;
  go();
  return true;
}

/** While `on`, the panel is asked before it closes */
export function useCloseGuard(on: boolean, ask: CloseGuard) {
  const askRef = useLatestRef(ask);
  useEffect(() => {
    if (!on) return;
    const mine: CloseGuard = (to, go) => askRef.current(to, go);
    guard = mine;
    return () => {
      if (guard === mine) guard = null;
    };
  }, [on, askRef]);
}
