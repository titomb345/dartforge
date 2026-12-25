import type { ThemeColorKey } from '../lib/defaultTheme';
import type { WhoPlayer } from '../lib/whoPatterns';
import { useTerminalTheme } from '../contexts/TerminalThemeContext';
import { mudColorToCss } from '../lib/ansiColorExtract';

/** Each flag's usual look, for where the game did not draw it */
const FLAG_STYLES: Record<
  string,
  { color: ThemeColorKey; bracket: ThemeColorKey; bg?: ThemeColorKey }
> = {
  BH: { color: 'brightYellow', bracket: 'magenta' },
  DG: { color: 'brightYellow', bracket: 'brightBlue' },
  DK: { color: 'white', bg: 'blue', bracket: 'white' },
  HG: { color: 'black', bg: 'white', bracket: 'black' },
  MG: { color: 'brightCyan', bracket: 'white' },
  RoE: { color: 'white', bg: 'red', bracket: 'white' },
  SR: { color: 'brightGreen', bracket: 'white' },
};

/** A guild's or castle's flag: as the game drew it (`drawn`), else its usual look */
export function GuildFlag({
  tag,
  drawn,
  size = 9,
}: {
  tag: string;
  drawn?: WhoPlayer['flag'];
  size?: number;
}) {
  const theme = useTerminalTheme();
  const style = FLAG_STYLES[tag];
  const parts = drawn ?? [
    { text: '[', color: style?.bracket ?? null, bg: style?.bg ?? null },
    { text: tag, color: style?.color ?? null, bg: style?.bg ?? null },
    { text: ']', color: style?.bracket ?? null, bg: style?.bg ?? null },
  ];
  return (
    <span
      data-flag={tag}
      className="font-mono font-bold rounded-[2px] overflow-hidden whitespace-nowrap shrink-0"
      style={{ fontSize: size, lineHeight: 1.35 }}
    >
      {parts.map((part, i) => (
        <span
          key={i}
          style={{
            color: mudColorToCss(part.color ?? 'foreground', theme),
            background: mudColorToCss(part.bg, theme),
          }}
        >
          {part.text}
        </span>
      ))}
    </span>
  );
}
