/** Light of one part of a color (red, green or blue), 0 to 1 */
function linear(part: number): number {
  const c = part / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Light of a color, 0 (black) to 1 (white), as the eye weighs it */
function light(rgb: readonly number[]): number {
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The panels, and the red a vital in danger stands on */
export const ON_PANEL = '#0d0d0d';
export const ON_DANGER = '#341919';

/**
 * `color` for small text on a dark panel: as it is, or as much brighter as it
 * takes to be read, and only then with white in it (a red stays red). The game draws "terribly injured" in a dark red that
 * nearly vanishes, and that is the word one must not miss.
 */
export function readable(color: string, on: string = ON_PANEL): string {
  if (!/^#[\da-f]{6}$/i.test(color)) return color;
  const rgb = parts(color);
  // Enough for small text: 4.5 to 1
  const enough = (light(parts(on)) + 0.05) * 4.5 - 0.05;
  if (light(rgb) >= enough) return color;
  const most = 255 / Math.max(1, ...rgb);
  // Kept this plain on purpose: Chrome 159 made an endless loop of an earlier
  // form of these lines once they had run often, and the whole window froze
  for (let step = 1; step <= 40; step++) {
    const brighter = 1 + (most - 1) * Math.min(1, step / 20);
    const white = Math.max(0, step / 20 - 1);
    const mixed = rgb.map((v) => Math.round(v * brighter + (255 - v * brighter) * white));
    if (light(mixed) >= enough) {
      return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return color;
}
