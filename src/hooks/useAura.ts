import { useState, useCallback, useRef } from 'react';
import type { AuraMatch, AuraLevel } from '../lib/auraPatterns';
import type { AnsiColorSegment, MudColor } from '../lib/ansiColorExtract';
import { keepIfEqual } from '../lib/keepIfEqual';

export function useAura() {
  const [aura, setAura] = useState<AuraLevel | null>(null);
  const [auraMudColor, setAuraMudColor] = useState<MudColor | null>(null);
  const [auraMudColors, setAuraMudColors] = useState<AnsiColorSegment[] | null>(null);
  /**
   * Same value as `aura`, readable the instant the line is parsed. State
   * updates don't land until React re-renders, so anything that reads the
   * aura while still processing the line (the autopowercast loop) reads this.
   */
  const auraRef = useRef<AuraLevel | null>(null);
  /** The game's colors for each level, from its text: GMCP sends the words only. */
  const seenColors = useRef(new Map<string, Pick<AuraMatch, 'mudColor' | 'mudColors'>>());

  const updateAura = useCallback((match: AuraMatch) => {
    auraRef.current = match.level;
    if (match.mudColor || match.mudColors) seenColors.current.set(match.level.key, match);
    const colors = seenColors.current.get(match.level.key) ?? match;
    setAura(keepIfEqual(match.level));
    setAuraMudColor(keepIfEqual(colors.mudColor));
    setAuraMudColors(keepIfEqual(colors.mudColors));
  }, []);

  const clearAura = useCallback(() => {
    auraRef.current = null;
    setAura(null);
    setAuraMudColor(null);
    setAuraMudColors(null);
  }, []);

  return { aura, auraRef, auraMudColor, auraMudColors, updateAura, clearAura };
}
