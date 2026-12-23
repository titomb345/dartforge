import { useEffect, useState } from 'react';

const SECOND_MS = 1_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

/** Nobody sees the countdowns of a hidden window; they catch up when it shows */
const tick = () => {
  if (document.hidden) return;
  for (const listener of [...listeners]) listener();
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!timer) {
    timer = setInterval(tick, SECOND_MS);
    document.addEventListener('visibilitychange', tick);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0 || !timer) return;
    clearInterval(timer);
    timer = null;
    document.removeEventListener('visibilitychange', tick);
  };
}

/**
 * Re-renders the calling component once a second while `active`. All callers
 * share one timer, so a second costs one render pass however many countdowns
 * are up. Call it in the smallest component that shows the changing text.
 */
export function useSecondTick(active = true): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (active) return subscribe(() => setTick((t) => t + 1));
  }, [active]);
}
