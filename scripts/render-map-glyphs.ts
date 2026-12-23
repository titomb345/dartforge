/**
 * Draws every map icon (src/lib/mapGlyphs.ts) into a picture: at map size on
 * a room and on terrain, and enlarged. For looking at after a change.
 *
 * Usage: npx tsx scripts/render-map-glyphs.ts <out.png>   (needs Chrome, or CHROME_PATH)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';

const out = resolve(process.argv[2] ?? 'map-glyphs.png');
const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!chrome) throw new Error('No Chrome found (set CHROME_PATH)');

const js = buildSync({
  stdin: {
    contents: `
      import { MARKER_GLYPHS, paintMarkerGlyph } from './src/lib/mapGlyphs';
      const ctx = document.querySelector('canvas').getContext('2d');
      ctx.scale(2, 2);
      ctx.fillStyle = '#0f0e0d'; ctx.fillRect(0, 0, 700, 500);
      MARKER_GLYPHS.forEach((g, i) => {
        const x = (i % 7) * 100, y = Math.floor(i / 7) * 68;
        ctx.fillStyle = 'rgba(120, 110, 85, 0.32)'; ctx.fillRect(x + 6, y + 8, 28, 28);
        paintMarkerGlyph(ctx, g, x + 20, y + 22, 9.5, '#0f0e0d');
        ctx.fillStyle = '#4a5a2c'; ctx.fillRect(x + 38, y + 8, 14, 28);
        ctx.fillStyle = '#2a4a7c'; ctx.fillRect(x + 52, y + 8, 14, 28);
        paintMarkerGlyph(ctx, g, x + 52, y + 22, 10, '#0f0e0d');
        paintMarkerGlyph(ctx, g, x + 84, y + 22, 14, '#0f0e0d');
        ctx.fillStyle = '#ccc'; ctx.font = '9px monospace'; ctx.fillText(g, x + 8, y + 50);
      });`,
    resolveDir: resolve(import.meta.dirname, '..'),
    loader: 'ts',
  },
  bundle: true,
  write: false,
}).outputFiles[0].text;

const dir = mkdtempSync(join(tmpdir(), 'glyphs-'));
const page = join(dir, 'page.html');
writeFileSync(
  page,
  `<body style="margin:0"><canvas width=1400 height=1000></canvas><script>${js}</script>`
);
execFileSync(chrome, [
  '--headless=new',
  `--user-data-dir=${join(dir, 'profile')}`,
  '--window-size=1400,1000',
  '--hide-scrollbars',
  `--screenshot=${out}`,
  `file:///${page.replace(/\\/g, '/')}`,
]);
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  // Chrome can hold its profile a moment longer; it is only a temp folder
}
console.log(out);
