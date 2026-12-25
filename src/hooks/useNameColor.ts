import { useCallback } from 'react';
import { useChatContext } from '../contexts/ChatContext';
import { useTerminalTheme } from '../contexts/TerminalThemeContext';
import { mudColorToCss, type MudColor } from '../lib/ansiColorExtract';

/** A person's color: the one the player picked, else exactly the who list's; undefined for none */
export function useNameColor() {
  const { nameColors } = useChatContext();
  const theme = useTerminalTheme();
  return useCallback(
    (name: string, drawn?: MudColor | null): string | undefined => {
      const key = name.toLowerCase();
      if (nameColors.picked[key]) return nameColors.picked[key];
      return mudColorToCss(drawn ?? (nameColors.who[key] as MudColor | undefined), theme);
    },
    [nameColors, theme]
  );
}
