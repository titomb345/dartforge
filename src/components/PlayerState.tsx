import { useCallback } from 'react';
import { useTerminalTheme } from '../contexts/TerminalThemeContext';
import type { ThemeColorKey } from '../lib/defaultTheme';
import type { WhoPlayer } from '../lib/whoPatterns';

export type SoulState = WhoPlayer['state'];

/** Somebody on the who list: how they are, and the title they hide behind */
export interface OnNow {
  title?: string;
  state: SoulState;
}

const THEME_COLORS: Partial<Record<SoulState, ThemeColorKey>> = {
  distant: 'brightYellow',
  dim: 'brightRed',
};
const FIXED_COLORS: Partial<Record<SoulState, string>> = {
  // Nearly everyone is: the game's bright green for each would outshine the names
  vibrant: '#3aa054',
  // The game's pure blue cannot be read on black in small letters
  receptive: '#6b8cff',
  engaged: '#f97316',
};

export function useStateColor(): (state: SoulState) => string {
  const theme = useTerminalTheme();
  return useCallback(
    (state) => FIXED_COLORS[state] ?? theme[THEME_COLORS[state] ?? 'white'],
    [theme]
  );
}

/** A dot in the color of the state; a ring for somebody who is not on */
export function PlayerDot({ state }: { state: SoulState | null }) {
  const colorOf = useStateColor();
  return (
    <span
      className="w-[6px] h-[6px] rounded-full shrink-0"
      title={state ?? 'not on now'}
      style={state ? { background: colorOf(state) } : { border: '1px solid #5a5a5a' }}
    />
  );
}
