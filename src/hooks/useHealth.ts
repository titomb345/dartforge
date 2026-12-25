import { useState, useCallback, useEffect, useRef } from 'react';
import type { HealthMatch, HealthLevel } from '../lib/healthPatterns';
import type { MudColor } from '../lib/ansiColorExtract';

const COLORS_KEY = 'healthColors';

/** The game's color for each health it has drawn, by its words */
export type HealthColors = Readonly<Record<string, MudColor>>;

function savedColors(): HealthColors {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLORS_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? (saved as HealthColors) : {};
  } catch {
    return {};
  }
}

const same = (a: HealthLevel | null, b: HealthLevel) =>
  a !== null &&
  a.key === b.key &&
  a.mudColor === b.mudColor &&
  JSON.stringify(a.mudColors ?? null) === JSON.stringify(b.mudColors ?? null);

export function useHealth() {
  const [health, setHealth] = useState<HealthLevel | null>(null);
  const [healthColors, setHealthColors] = useState(savedColors);
  /** Each level as the game last drew it, for GMCP readings (no color) */
  const drawnRef = useRef(new Map<string, HealthLevel>());

  /** Returns whether the game's own color for this level is known */
  const updateHealth = useCallback((match: HealthMatch): boolean => {
    const drawn = drawnRef.current;
    const { label, mudColor } = match.level;
    if (mudColor) {
      drawn.set(match.level.key, match.level);
      setHealthColors((c) => (c[label] === mudColor ? c : { ...c, [label]: mudColor }));
    }
    const level = drawn.get(match.level.key) ?? match.level;
    setHealth((prev) => (same(prev, level) ? prev : level));
    return !!level.mudColor;
  }, []);

  useEffect(() => {
    localStorage.setItem(COLORS_KEY, JSON.stringify(healthColors));
  }, [healthColors]);

  const clearHealth = useCallback(() => {
    setHealth(null);
  }, []);

  return { health, healthColors, updateHealth, clearHealth };
}
