/** Light of a color, 0 (black) to 1 (white), as the eye weighs it */
function light(rgb: readonly number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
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
  const most = 255 / Math.max(1, ...rgb);
  for (let step = 0; step <= 40; step++) {
    const brighter = 1 + (most - 1) * Math.min(1, step / 20);
    const white = Math.max(0, step / 20 - 1);
    const mixed = rgb.map((v) => Math.round(v * brighter + (255 - v * brighter) * white));
    if (light(mixed) >= enough) {
      return step === 0 ? color : `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return color;
}
