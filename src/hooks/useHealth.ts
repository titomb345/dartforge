import { useState, useCallback, useRef } from 'react';
import type { HealthMatch, HealthLevel } from '../lib/healthPatterns';

const same = (a: HealthLevel | null, b: HealthLevel) =>
  a !== null &&
  a.key === b.key &&
  a.mudColor === b.mudColor &&
  JSON.stringify(a.mudColors ?? null) === JSON.stringify(b.mudColors ?? null);

export function useHealth() {
  const [health, setHealth] = useState<HealthLevel | null>(null);
  /** Each level as the game last drew it, for GMCP readings (no color) */
  const drawnRef = useRef(new Map<string, HealthLevel>());

  /** Returns whether the game's own color for this level is known */
  const updateHealth = useCallback((match: HealthMatch): boolean => {
    const drawn = drawnRef.current;
    if (match.level.mudColor) drawn.set(match.level.key, match.level);
    const level = drawn.get(match.level.key) ?? match.level;
    setHealth((prev) => (same(prev, level) ? prev : level));
    return !!level.mudColor;
  }, []);

  const clearHealth = useCallback(() => {
    setHealth(null);
  }, []);

  return { health, updateHealth, clearHealth };
}
