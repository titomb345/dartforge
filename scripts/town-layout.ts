/**
 * Scores the automatic town layout on a saved map, and draws it. For judging
 * a change to src/lib/townDisplayLayout.ts by numbers and by eye.
 *
 * Usage: npx tsx scripts/town-layout.ts <map-xxx.json> [--min rooms] [--against old-layout.ts]
 *        [--png town-id out.png [floor]]   (drawing needs Chrome, or CHROME_PATH)
 *
 * Columns: the automatic layout, the one of --against (another copy of
 * townDisplayLayout.ts), and the player's own arrangement when there is one.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  applyManualLayout,
  computeTownDisplayLayout,
  linkPolyline,
  linkShape,
  type TownDisplayLayout,
} from '../src/lib/townDisplayLayout';
import { TownMapStore, type Town, type TownRoom } from '../src/lib/townMap';
import { TOWN_REVERSE, type TownDir } from '../src/lib/townParser';
import { scoreLayout, type LayoutScore } from './lib/townLayoutScore';

const args = process.argv.slice(2);
const option = (name: string, n = 1): string[] | null => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, n + 1).slice(1);
};
const min = Number(option('--min')?.[0] ?? 10);
const againstFile = option('--against')?.[0];
const png = option('--png', 2);
const file = args[0];
if (!file) throw new Error('Usage: town-layout.ts <map-xxx.json> [options]');

const against = againstFile
  ? ((await import(pathToFileURL(resolve(againstFile)).href)) as {
      computeTownDisplayLayout: typeof computeTownDisplayLayout;
    })
  : null;

const data = JSON.parse(readFileSync(file, 'utf8')) as { townData?: unknown };
let townData = data.townData ?? data;
if (typeof townData === 'string') townData = JSON.parse(townData);
const store = TownMapStore.deserialize(townData);

const layoutsOf = (town: Town): [string, TownDisplayLayout, number][] => {
  const rooms = [...town.rooms.values()];
  const timed = (name: string, f: () => TownDisplayLayout): [string, TownDisplayLayout, number] => {
    // The best of several runs: the others measure what else the machine did
    let l = f();
    let best = Infinity;
    for (let i = 0; i < 12; i++) {
      const t = performance.now();
      l = f();
      best = Math.min(best, performance.now() - t);
    }
    return [name, l, best];
  };
  const out: [string, TownDisplayLayout, number][] = [];
  if (against) out.push(timed('against', () => against.computeTownDisplayLayout(rooms)));
  out.push(timed('auto', () => computeTownDisplayLayout(rooms)));
  if (town.layout) {
    const hand = town.layout;
    out.push(
      timed('by hand', () => applyManualLayout(rooms, hand, () => computeTownDisplayLayout(rooms)))
    );
  }
  return out;
};

const esc = (s: string) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);

/** One floor as the canvas draws it (simplified), in an <svg> */
function draw(rooms: TownRoom[], layout: TownDisplayLayout, z: number, title: string): string {
  const CELL = 46;
  const HALF = 14;
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const floor = rooms.filter((r) => r.z === z);
  const xs = floor.map((r) => layout.pos(r.id)!.x);
  const ys = floor.map((r) => layout.pos(r.id)!.y);
  const x0 = Math.min(...xs) - 1;
  const y0 = Math.min(...ys) - 1;
  const w = (Math.max(...xs) - x0 + 1) * CELL;
  const h = (Math.max(...ys) - y0 + 1) * CELL;
  const at = (r: TownRoom) => {
    const c = layout.pos(r.id)!;
    return { x: (c.x - x0) * CELL, y: (c.y - y0) * CELL };
  };
  const out: string[] = [];
  for (const r of floor) {
    for (const [dir, id] of Object.entries(r.links) as [TownDir, number][]) {
      const dest = byId.get(id);
      if (dir === 'u' || dir === 'd' || !dest || dest.z !== z) continue;
      if (dest.id < r.id && dest.links[TOWN_REVERSE[dir]] === r.id) continue;
      const bad =
        linkShape(
          layout.pos(r.id)!,
          layout.pos(id)!,
          dir,
          (x, y) => layout.roomAt(x, y, z) !== undefined
        ) === 'displaced';
      const path = linkPolyline(at(r), at(dest), dir, bad, HALF);
      out.push(
        `<polyline points="${path.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none" ` +
          (bad
            ? 'stroke="#e06050" stroke-width="1.5" stroke-dasharray="3 3"/>'
            : `stroke="#96876e" stroke-width="${dir.length === 2 ? 1.5 : 3}"/>`)
      );
    }
    for (const id of Object.values(r.namedLinks)) {
      const dest = byId.get(id);
      if (!dest || dest.z !== z) continue;
      const [a, b] = [at(r), at(dest)];
      out.push(`<path d="M${a.x} ${a.y}L${b.x} ${b.y}" stroke="#a078c8" stroke-dasharray="2 4"/>`);
    }
  }
  for (const r of floor) {
    const p = at(r);
    const stairs = (r.links.u !== undefined ? '▲' : '') + (r.links.d !== undefined ? '▼' : '');
    out.push(
      `<rect x="${p.x - HALF}" y="${p.y - HALF}" width="28" height="28" fill="#2e2b22" stroke="#aa9b7d"/>` +
        `<text x="${p.x}" y="${p.y + 3}" fill="#c8b9a0" font-size="9" text-anchor="middle">${r.id}${stairs}</text>` +
        `<text x="${p.x}" y="${p.y + 22}" fill="#8a8070" font-size="7" text-anchor="middle">${esc(r.name.slice(0, 10))}</text>`
    );
  }
  return (
    `<div style="display:inline-block;vertical-align:top;margin:6px;border:1px solid #444">` +
    `<div style="padding:4px">${esc(title)}</div><svg width="${w}" height="${h}">${out.join('')}</svg></div>`
  );
}

function render(town: Town, out: string, onlyFloor: number | null) {
  const chrome = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => p && existsSync(p));
  if (!chrome) throw new Error('No Chrome found (set CHROME_PATH)');
  const rooms = [...town.rooms.values()];
  const floors = [...new Set(rooms.map((r) => r.z))].sort((a, b) => b - a);
  let html = '';
  let width = 0;
  let height = 0;
  const layouts = layoutsOf(town);
  for (const z of floors) {
    if (onlyFloor !== null && z !== onlyFloor) continue;
    let rowW = 0;
    let rowH = 0;
    html += '<div style="white-space:nowrap">';
    for (const [name, layout] of layouts) {
      const svg = draw(rooms, layout, z, `${town.name}, floor ${z}: ${name}`);
      const [, w, h] = /svg width="(\d+)" height="(\d+)"/.exec(svg)!;
      rowW += Number(w) + 16;
      rowH = Math.max(rowH, Number(h) + 40);
      html += svg;
    }
    html += '</div>';
    width = Math.max(width, rowW);
    height += rowH;
  }
  const dir = mkdtempSync(join(tmpdir(), 'layout-'));
  const page = join(dir, 'page.html');
  writeFileSync(
    page,
    `<meta charset="utf8"><body style="margin:0;background:#0f0e0d;color:#ccc;font:12px monospace">${html}`
  );
  execFileSync(
    chrome,
    [
      '--headless=new',
      `--user-data-dir=${join(dir, 'profile')}`,
      `--window-size=${Math.max(500, width + 20)},${height + 20}`,
      '--hide-scrollbars',
      `--screenshot=${out}`,
      `file:///${page.replace(/\\/g, '/')}`,
    ],
    { stdio: 'ignore' }
  );
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Chrome can hold its profile a moment longer; it is only a temp folder
  }
}

if (png) {
  const town = store.get(Number(png[0]));
  if (!town) throw new Error(`No town ${png[0]}`);
  render(town, resolve(png[1]), args[1] === undefined ? null : Number(args[1]));
  console.log(resolve(png[1]));
} else {
  const cols: (keyof LayoutScore)[] = [
    'total',
    'wrong',
    'bent',
    'stretch',
    'through',
    'crossings',
    'stairs',
    'named',
    'area',
    'overlaps',
  ];
  console.log(`${'town'.padEnd(34)}${cols.map((c) => c.padStart(10)).join('')}      ms`);
  const sums = new Map<string, number[]>();
  for (const town of store.towns.values()) {
    if (town.rooms.size < min) continue;
    const rooms = [...town.rooms.values()];
    for (const [name, layout, ms] of layoutsOf(town)) {
      const s = scoreLayout(rooms, (id) => layout.pos(id)!);
      const label = `${town.id} ${town.name.slice(0, 14)} (${rooms.length}) ${name}`;
      console.log(
        `${label.padEnd(34)}${cols.map((c) => String(s[c]).padStart(10)).join('')}${ms.toFixed(1).padStart(8)}`
      );
      const sum = sums.get(name) ?? cols.map(() => 0);
      cols.forEach((c, i) => (sum[i] += s[c]));
      sums.set(name, sum);
    }
  }
  for (const [name, sum] of sums) {
    console.log(
      `${`ALL ${name}`.padEnd(34)}${sum.map((v) => String(Math.round(v)).padStart(10)).join('')}`
    );
  }
}
