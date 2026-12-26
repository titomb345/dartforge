import { mudColorToCss, type MudColor } from './ansiColorExtract';
import type { TerminalTheme } from './defaultTheme';
import type { WhoPlayer } from './whoPatterns';

/** Colors by name, in lower case */
export type NameColors = Record<string, MudColor>;

/** The name chat uses for someone on the who list: "Master Rukthar the spyder" is Rukthar */
export function whoChatName(listed: string): string | null {
  return /^(?:[A-Z][\w'-]* )*([A-Z][\w'-]+) the \w+$/.exec(listed)?.[1].toLowerCase() ?? null;
}

/** White and the grays are what the game gives those without a color of their own */
const PLAIN = new Set<string>(['black', 'brightBlack', 'white', 'brightWhite']);

/** The colors known so far with those of this who list; the same object when nothing is new */
export function learnWhoColors(known: NameColors, players: readonly WhoPlayer[]): NameColors {
  let next = known;
  for (const { name: listed, nameColor } of players) {
    const name = whoChatName(listed);
    if (!name) continue;
    const color = nameColor && !PLAIN.has(nameColor) ? nameColor : undefined;
    if (next[name] === color) continue;
    if (next === known) next = { ...known };
    if (color) next[name] = color;
    else delete next[name];
  }
  return next;
}

/** As bright as pure red on black, the darkest that reads well in small letters */
const MIN_LIGHT = 0.2;

function light(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The same color, made lighter when it is too dark to read (the game's dark red, say) */
export function readableColor(css: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(css)?.[1];
  if (!hex) return css;
  let rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  if (light(rgb) >= MIN_LIGHT || Math.max(...rgb) === 0) return css;
  // Stronger first, which keeps the hue; then toward white
  const full = rgb.map((v) => (v * 255) / Math.max(...rgb));
  const from = light(full) >= MIN_LIGHT ? rgb : full;
  const to = from === rgb ? full : [255, 255, 255];
  for (let i = 1; i <= 20 && light(rgb) < MIN_LIGHT; i++) {
    rgb = from.map((v, c) => v + ((to[c] - v) * i) / 20);
  }
  return '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** CSS colors by name, for the names not left to chat's rotation: picked by the
 *  player, else as on the who list */
export function fixedNameColors(
  { who, picked }: { who: NameColors; picked: NameColors },
  theme: TerminalTheme
): Map<string, string> {
  const colors = new Map<string, string>();
  for (const [name, color] of Object.entries(who)) {
    const css = mudColorToCss(color, theme);
    if (css) colors.set(name, readableColor(css));
  }
  for (const [name, color] of Object.entries(picked)) colors.set(name, color);
  return colors;
}

/** A who title in exactly the colors the game sends: a lighter one is another color */
export function titleParts({ name, drawn }: WhoPlayer, theme: TerminalTheme) {
  return (drawn ?? [{ text: name, color: null, bg: null }]).map((part) => {
    const css = mudColorToCss(part.color, theme);
    const bg = mudColorToCss(part.bg, theme) ?? null;
    // (Black letters on nothing would not show at all)
    const seen = css && (bg || part.color !== 'black');
    return { text: part.text, color: seen ? css : null, bg };
  });
}

/** Hard to tell apart at a glance */
export function looksAlike(a: string, b: string): boolean {
  const [x, y] = [a, b].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  return Math.hypot(...x.map((v, i) => v - y[i])) < 80;
}
