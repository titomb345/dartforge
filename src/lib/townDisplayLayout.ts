/**
 * Town map DISPLAY geometry — presentation-only helpers for TownMapCanvas.
 *
 * The store's coordinates (townMap.ts) are the localizer's working grid and
 * are never rewritten for looks: frontier/near reuse, the floor filter and
 * stretch placement are all tuned on them (written back into the store at
 * load time, the compaction measured suspect duplicate creations 111→118
 * and jumped floaters 18→26 in corpus replay, under the half-plane stretch
 * of the time). Everything here works on COPIES and is consumed only by the
 * canvas — drawing, hit-testing, centering, search focus and the walk
 * overlay all read one display layout, so what you click is always what
 * you see. A town the player arranged in the map editor (Town.layout) is
 * drawn from that arrangement instead (applyManualLayout).
 */

import { TOWN_REVERSE, type TownDir } from './townParser';
import { LayoutSolver, LinkKind, type SolverLink } from './townLayoutSolver';
import type { TownRoom } from './townMap';

// ---------------------------------------------------------------------------
// Display layout
// ---------------------------------------------------------------------------

/** The room fields the display layout reads (TownRoom satisfies it) */
export type LayoutRoom = Pick<TownRoom, 'id' | 'x' | 'y' | 'z' | 'links'> &
  Partial<Pick<TownRoom, 'namedLinks'>>;

export interface DisplayCell {
  readonly x: number;
  readonly y: number;
}

/** Hand-placed display cells by room id (Town.layout) */
export type ManualLayout = ReadonlyMap<number, DisplayCell>;

export interface TownDisplayLayout {
  /** Display cell of a room; its floor is unchanged (still room.z) */
  pos(roomId: number): DisplayCell | undefined;
  /** The room drawn on display cell (x,y) of floor z */
  roomAt(x: number, y: number, z: number): number | undefined;
}

/** Unit grid step of every direction (u/d have no lateral component) */
const DIR_VEC: Record<TownDir, readonly [number, number]> = {
  n: [0, -1],
  s: [0, 1],
  e: [1, 0],
  w: [-1, 0],
  ne: [1, -1],
  nw: [-1, -1],
  se: [1, 1],
  sw: [-1, 1],
  u: [0, 0],
  d: [0, 0],
};

/** Fixed iteration order, so no result ever depends on object key order */
const DIR_ORDER: readonly TownDir[] = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw', 'u', 'd'];

const isCardinal = (dir: TownDir) => dir === 'n' || dir === 'e' || dir === 's' || dir === 'w';

const cellKey = (x: number, y: number, z: number) => `${x},${y},${z}`;

/**
 * The display cells of a town. The store's grid is no drawing: it is grown a
 * room at a time while exploring, every collision there shifts what was in
 * the way (townMap.ts stretchToVacate) and nothing moves back. Closing its
 * gaps afterwards (the layout until Dec 2026) could shorten straight streets
 * only: a stable once shifted past the town stayed there, on a link through
 * a dozen rooms, and bent links stayed bent.
 *
 * So the layout is worked out afresh from the links alone (LayoutSolver); the
 * store's cells only place parts no link joins (placeIslands) and the whole.
 * Checked with scripts/town-layout.ts on the owner's maps: it scores
 * better than the towns arranged by hand there do.
 *
 * A growing town keeps its shape: rooms join in the order they were mapped,
 * so most new rooms move nothing, and one that lands on another opens a
 * street up by a cell or two rather than redrawing the town.
 */
export function computeTownDisplayLayout(
  rooms: readonly LayoutRoom[],
  manual?: ManualLayout | null
): TownDisplayLayout {
  if (manual && manual.size > 0) {
    return applyManualLayout(rooms, manual, () => computeAutoLayout(rooms));
  }
  return computeAutoLayout(rooms);
}

function computeAutoLayout(rooms: readonly LayoutRoom[]): TownDisplayLayout {
  const sorted = [...rooms].sort((a, b) => a.id - b.id);
  const n = sorted.length;
  const index = new Map<number, number>();
  sorted.forEach((r, i) => index.set(r.id, i));
  const zs = Int32Array.from(sorted, (r) => r.z);

  const xs = new Int32Array(n);
  const ys = new Int32Array(n);
  const links = solverLinks(sorted, index);
  const solver = new LayoutSolver(xs, ys, zs, links);
  solver.buildBlocks(joinOrder(n, links));
  solver.refine();
  placeIslands(sorted, xs, ys, links);

  const byId = new Map<number, DisplayCell>();
  const byCell = new Map<string, number>();
  sorted.forEach((r, i) => {
    byId.set(r.id, { x: xs[i], y: ys[i] });
    byCell.set(cellKey(xs[i], ys[i], r.z), r.id);
  });
  return {
    pos: (roomId) => byId.get(roomId),
    roomAt: (x, y, z) => byCell.get(cellKey(x, y, z)),
  };
}

/** Every passage of the town once, by room index (see SolverLink) */
function solverLinks(
  sorted: readonly LayoutRoom[],
  index: ReadonlyMap<number, number>
): SolverLink[] {
  const found = new Map<string, { -readonly [K in keyof SolverLink]: SolverLink[K] }>();
  const add = (from: number, to: number, dx: number, dy: number, kind: LinkKind) => {
    const back = to < from;
    const [a, b] = back ? [to, from] : [from, to];
    const vx = back && dx !== 0 ? -dx : dx;
    const vy = back && dy !== 0 ? -dy : dy;
    const key = `${a},${b},${vx},${vy},${kind}`;
    const seen = found.get(key);
    if (seen) seen.mutual = true;
    else found.set(key, { a, b, vx, vy, kind, mutual: false });
  };
  sorted.forEach((r, i) => {
    for (const dir of DIR_ORDER) {
      const id = r.links[dir];
      const j = id === undefined ? undefined : index.get(id);
      if (j === undefined || j === i) continue;
      const stair = dir === 'u' || dir === 'd';
      // A street between floors, or stairs on one, is no real passage
      if (stair === (sorted[j].z === r.z)) continue;
      const [dx, dy] = DIR_VEC[dir];
      const kind = stair ? LinkKind.Stair : isCardinal(dir) ? LinkKind.Cardinal : LinkKind.Diagonal;
      add(i, j, dx, dy, kind);
    }
    for (const id of Object.values(r.namedLinks ?? {}).sort((a, b) => a - b)) {
      const j = index.get(id);
      if (j !== undefined && j !== i) add(i, j, 0, 0, LinkKind.Named);
    }
  });
  return [...found.values()];
}

/**
 * The order rooms are joined in: links that agree with their surroundings
 * first (see LayoutSolver), then streets, one-way and diagonal links, stairs
 * and named exits; among equals, the one walked first. A room mapped later
 * has the higher id, so it joins after the rooms it was found from, and a
 * growing town keeps its shape.
 */
function joinOrder(n: number, links: readonly SolverLink[]): number[] {
  /** Neighbor of a room by step, both ways */
  const step = (vx: number, vy: number) => (vy + 1) * 3 + vx + 1;
  const next = Array.from({ length: n }, () => new Int32Array(9).fill(-1));
  for (const l of links) {
    if (l.kind > LinkKind.Diagonal) continue;
    next[l.a][step(l.vx, l.vy)] = l.b;
    next[l.b][step(-l.vx, -l.vy)] = l.a;
  }
  const agrees = (l: SolverLink): boolean => {
    if (l.kind === LinkKind.Diagonal) {
      const h = next[l.a][step(l.vx, 0)];
      const v = next[l.a][step(0, l.vy)];
      return (
        (h >= 0 && next[h][step(0, l.vy)] === l.b) || (v >= 0 && next[v][step(l.vx, 0)] === l.b)
      );
    }
    for (const side of [1, -1]) {
      const s = step(l.vy * side, l.vx * side);
      const p = next[l.a][s];
      const q = next[l.b][s];
      if (p >= 0 && q >= 0 && next[p][step(l.vx, l.vy)] === q) return true;
    }
    return false;
  };
  const rank = links.map((l) => {
    if (l.kind === LinkKind.Named) return 5;
    if (l.kind === LinkKind.Stair) return 4;
    if (agrees(l)) return 0;
    if (l.kind === LinkKind.Diagonal) return l.mutual ? 2 : 3;
    return l.mutual ? 1 : 2;
  });
  const late = (l: SolverLink) => Math.max(l.a, l.b);
  return links
    .map((_, i) => i)
    .sort((i, j) => rank[i] - rank[j] || late(links[i]) - late(links[j]) || i - j);
}

/**
 * Parts of a town no walked link joins (rooms reached by a portal, or in the
 * dark) are laid out each for itself. Put them together: each where the
 * store has it, seen from the nearest room placed before it; when that is
 * taken, or a street runs there, as near to it as it goes with a free cell
 * around its rooms.
 */
function placeIslands(
  sorted: readonly LayoutRoom[],
  xs: Int32Array,
  ys: Int32Array,
  links: readonly SolverLink[]
) {
  const n = sorted.length;
  const root = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (const l of links) {
    const a = find(l.a);
    const b = find(l.b);
    // The lowest room speaks for its island
    if (a !== b) root[Math.max(a, b)] = Math.min(a, b);
  }
  const islands = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const list = islands.get(find(i));
    if (list) list.push(i);
    else islands.set(i, [i]);
  }
  /** Cells straight streets run through, by island */
  const streets = new Map<number, [number, number, number][]>();
  if (islands.size > 1) {
    for (const l of links) {
      if (l.kind > LinkKind.Diagonal) continue;
      const steps = Math.max(Math.abs(xs[l.b] - xs[l.a]), Math.abs(ys[l.b] - ys[l.a]));
      if (xs[l.b] - xs[l.a] !== steps * l.vx || ys[l.b] - ys[l.a] !== steps * l.vy) continue;
      const first = find(l.a);
      let cells = streets.get(first);
      if (!cells) streets.set(first, (cells = []));
      for (let k = 1; k < steps; k++) {
        cells.push([xs[l.a] + l.vx * k, ys[l.a] + l.vy * k, sorted[l.a].z]);
      }
    }
  }
  const taken = new Set<string>();
  const crossed = new Set<string>();
  const placed: number[] = [];
  for (const [first, members] of islands) {
    const paths = streets.get(first) ?? [];
    // Its first room where the store has it, or where the rooms around it went
    const home = sorted[first];
    let sx = home.x - xs[first];
    let sy = home.y - ys[first];
    let nearest = Infinity;
    for (const p of placed) {
      const o = sorted[p];
      if (home.z !== o.z) continue;
      const d = (home.x - o.x) ** 2 + (home.y - o.y) ** 2;
      if (d >= nearest) continue;
      nearest = d;
      sx = xs[p] + home.x - o.x - xs[first];
      sy = ys[p] + home.y - o.y - ys[first];
    }
    const fits = (dx: number, dy: number, gap: number) =>
      members.every((m) => {
        const x = xs[m] + dx;
        const y = ys[m] + dy;
        const z = sorted[m].z;
        if (crossed.has(cellKey(x, y, z))) return false;
        for (let i = -gap; i <= gap; i++) {
          for (let j = -gap; j <= gap; j++) if (taken.has(cellKey(x + i, y + j, z))) return false;
        }
        return true;
      }) && paths.every(([x, y, z]) => !taken.has(cellKey(x + dx, y + dy, z)));
    const [dx, dy] = fits(sx, sy, 0) ? [sx, sy] : nearestFit(sx, sy, (x, y) => fits(x, y, 1));
    for (const m of members) {
      xs[m] += dx;
      ys[m] += dy;
      taken.add(cellKey(xs[m], ys[m], sorted[m].z));
      placed.push(m);
    }
    for (const [x, y, z] of paths) crossed.add(cellKey(x + dx, y + dy, z));
  }
}

/** The offset nearest (x,y), but not it, that `fits`: ring by ring */
function nearestFit(
  x: number,
  y: number,
  fits: (x: number, y: number) => boolean
): [number, number] {
  for (let ring = 1; ; ring++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        const d = dx * dx + dy * dy;
        if (d >= bestD || Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        if (!fits(x + dx, y + dy)) continue;
        bestD = d;
        best = [x + dx, y + dy];
      }
    }
    if (best) return best;
  }
}

/** Link directions in the order a new room looks for a placed neighbor:
 *  streets first, then diagonals (hints only, see townMap.ts), then stairs */
const BESIDE_ORDER: readonly TownDir[] = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw', 'u', 'd'];

/**
 * The display layout of a town the player arranged by hand. A room with a
 * hand-placed cell is drawn there (one room per cell: of two claiming one,
 * the lower id keeps it). The others, rooms mapped since the last edit,
 * go beside a placed neighbor: one cell along their link's own direction
 * (a staircase: the same cell, a floor up or down), or the nearest free
 * cell when that one is taken. Rooms that reach no placed room at all (a
 * new floater) start from their automatic cell (`auto`, computed only
 * then). Placing goes in id order, wave by wave, so a room mapped later
 * never moves an earlier one, and an unplaced room follows its neighbor
 * wherever the player drags it.
 */
export function applyManualLayout(
  rooms: readonly LayoutRoom[],
  manual: ManualLayout,
  auto: () => TownDisplayLayout
): TownDisplayLayout {
  const sorted = [...rooms].sort((a, b) => a.id - b.id);
  const byId = new Map(sorted.map((r) => [r.id, r]));
  const pos = new Map<number, DisplayCell>();
  const taken = new Map<string, number>();
  const free = (x: number, y: number, z: number) => !taken.has(cellKey(x, y, z));
  const put = (r: LayoutRoom, c: DisplayCell) => {
    pos.set(r.id, { x: c.x, y: c.y });
    taken.set(cellKey(c.x, c.y, r.z), r.id);
  };
  /** The free cell nearest (x,y) on floor z: ring by ring, closest first */
  const nearestFree = (x: number, y: number, z: number): DisplayCell => {
    if (free(x, y, z)) return { x, y };
    for (let ring = 1; ; ring++) {
      let best: DisplayCell | null = null;
      let bestD = Infinity;
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dy = -ring; dy <= ring; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring || !free(x + dx, y + dy, z)) continue;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = { x: x + dx, y: y + dy };
          }
        }
      }
      if (best) return best;
    }
  };

  for (const r of sorted) {
    const c = manual.get(r.id);
    if (c && free(c.x, c.y, r.z)) put(r, c);
  }

  /** Links into each room: [from, dir] */
  const inbound = new Map<number, [number, TownDir][]>();
  for (const r of sorted) {
    for (const dir of BESIDE_ORDER) {
      const id = r.links[dir];
      if (id === undefined || id === r.id || !byId.has(id)) continue;
      let list = inbound.get(id);
      if (!list) inbound.set(id, (list = []));
      list.push([r.id, dir]);
    }
  }
  /** Where `r` goes beside a placed neighbor, or null when none is placed */
  const beside = (r: LayoutRoom): DisplayCell | null => {
    for (const dir of BESIDE_ORDER) {
      const [vx, vy] = DIR_VEC[dir];
      const out = r.links[dir];
      const to = out !== undefined && out !== r.id ? pos.get(out) : undefined;
      if (to) return { x: to.x - vx, y: to.y - vy };
      for (const [from, d] of inbound.get(r.id) ?? []) {
        if (d !== dir) continue;
        const at = pos.get(from);
        if (at) return { x: at.x + vx, y: at.y + vy };
      }
    }
    return null;
  };

  let waiting = sorted.filter((r) => !pos.has(r.id));
  let automatic: TownDisplayLayout | null = null;
  while (waiting.length > 0) {
    const next: LayoutRoom[] = [];
    for (const r of waiting) {
      const c = beside(r);
      if (c) put(r, nearestFree(c.x, c.y, r.z));
      else next.push(r);
    }
    if (next.length === waiting.length) {
      // Nothing placed links to any of them: seed the lowest id
      const r = next.shift()!;
      automatic ??= auto();
      const c = automatic.pos(r.id) ?? r;
      put(r, nearestFree(c.x, c.y, r.z));
    }
    waiting = next;
  }

  return {
    pos: (roomId) => pos.get(roomId),
    roomAt: (x, y, z) => taken.get(cellKey(x, y, z)),
  };
}

/**
 * Cheap fingerprint of everything computeTownDisplayLayout reads (ids,
 * coordinates, links). Visits, descriptions, exits, icons and
 * renames don't change it, so the layout is NOT recomputed on every
 * syncState (two per room block, plus every survey) — only when a room is
 * added or deleted, a stretch/merge/relayout moves rooms, or a link
 * changes. Order-independent: per-room hashes are summed.
 */
export function townLayoutSignature(
  rooms: readonly LayoutRoom[],
  manual?: ManualLayout | null
): string {
  // Two independent 32-bit mixes (FNV-1a and a murmur-style step) per room
  const fnv = (h: number, v: number) => Math.imul(h ^ (v | 0), 0x01000193);
  const mur = (h: number, v: number) => Math.imul(h ^ (v | 0), 0x5bd1e995) ^ (h >>> 13);
  let sumA = 0;
  let sumB = 0;
  for (const r of rooms) {
    let a = fnv(fnv(fnv(fnv(0x811c9dc5, r.id), r.x), r.y), r.z);
    let b = mur(mur(mur(mur(0x9747b28c, r.id), r.x), r.y), r.z);
    for (let d = 0; d < DIR_ORDER.length; d++) {
      const id = r.links[DIR_ORDER[d]];
      if (id === undefined) continue;
      a = fnv(fnv(a, d + 1), id);
      b = mur(mur(b, d + 1), id);
    }
    // (Where they lead, not what they are called; summed, for any key order)
    let named = 0;
    for (const id of Object.values(r.namedLinks ?? {})) named = (named + mur(31, id)) | 0;
    if (named !== 0) {
      a = fnv(a, named);
      b = mur(b, named);
    }
    sumA = (sumA + a) | 0;
    sumB = (sumB + b) | 0;
  }
  if (!manual || manual.size === 0) return `${rooms.length}:${sumA >>> 0}:${sumB >>> 0}`;
  let manA = 0;
  let manB = 0;
  for (const [id, c] of manual) {
    manA = (manA + fnv(fnv(fnv(0x811c9dc5, id), c.x), c.y)) | 0;
    manB = (manB + mur(mur(mur(0x9747b28c, id), c.x), c.y)) | 0;
  }
  return `${rooms.length}:${sumA >>> 0}:${sumB >>> 0}|${manual.size}:${manA >>> 0}:${manB >>> 0}`;
}

export type TownDisplayLayoutCache = (
  townId: number,
  rooms: readonly LayoutRoom[],
  manual?: ManualLayout | null
) => TownDisplayLayout;

/**
 * Memoized layout per (town, layout signature). The returned layout is a
 * snapshot: it never reads the live (mutable) rooms after computing.
 */
export function createTownDisplayLayoutCache(): TownDisplayLayoutCache {
  let last: { townId: number; signature: string; layout: TownDisplayLayout } | null = null;
  return (townId, rooms, manual) => {
    const signature = townLayoutSignature(rooms, manual);
    if (last && last.townId === townId && last.signature === signature) return last.layout;
    const layout = computeTownDisplayLayout(rooms, manual);
    last = { townId, signature, layout };
    return layout;
  };
}

// ---------------------------------------------------------------------------
// Link shapes, doors
// ---------------------------------------------------------------------------

/**
 * How a lateral link sits on the display grid. 'straight': exactly one cell
 * along its own direction, or a longer straight run across EMPTY cells (a
 * truthful long street). 'displaced': anything else — non-Euclidean
 * geometry, or a stretch/nudge left the endpoints off the exit's line.
 * Diagonals get the same test as cardinals: they are placement hints only
 * (townMap.ts), so stretches drift their endpoints too — in Bill's live
 * save 15 of 32 drawn diagonals no longer joined diagonal neighbours, and
 * 2 cut straight through another room's box.
 */
export function linkShape(
  from: DisplayCell,
  to: DisplayCell,
  dir: TownDir,
  occupied: (x: number, y: number) => boolean
): 'straight' | 'displaced' {
  const [vx, vy] = DIR_VEC[dir];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = vx !== 0 ? dx * vx : dy * vy;
  if (steps < 1 || dx !== steps * vx || dy !== steps * vy) return 'displaced';
  for (let i = 1; i < steps; i++) {
    if (occupied(from.x + vx * i, from.y + vy * i)) return 'displaced';
  }
  return 'straight';
}

/** A point in canvas pixels (a room's center is its display cell × pitch) */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * The polyline a lateral link is stroked as, between two room centers. A
 * straight link runs center to center. A displaced one still leaves through
 * its own side of the room — a south exit from the bottom-middle edge, a
 * northeast one from the top-right corner — and arrives at the far room's
 * opposite side; only the middle segment angles across.
 */
export function linkPolyline(
  a: Point,
  b: Point,
  dir: TownDir,
  displaced: boolean,
  roomHalf: number
): Point[] {
  if (!displaced) return [a, b];
  const [vx, vy] = DIR_VEC[dir];
  const stub = roomHalf + (vx !== 0 && vy !== 0 ? 5 : 6);
  return [
    { x: a.x + vx * roomHalf, y: a.y + vy * roomHalf },
    { x: a.x + vx * stub, y: a.y + vy * stub },
    { x: b.x - vx * stub, y: b.y - vy * stub },
    { x: b.x - vx * roomHalf, y: b.y - vy * roomHalf },
  ];
}

/**
 * A door tick: `halfLength` either side of a stroked link's midpoint,
 * square to the segment it crosses there (the middle one — the polyline is
 * symmetric). Square to the center-to-center line instead, a displaced
 * link's tick sat askew on its angled middle: an east exit drawn to a room
 * one cell south-east has a nearly vertical middle, which that tick crossed
 * at 52 degrees.
 */
export function doorTick(path: readonly Point[], halfLength: number): [Point, Point] {
  const i = (path.length - 2) >> 1;
  const p = path[i];
  const q = path[i + 1];
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const nx = (-(q.y - p.y) / len) * halfLength;
  const ny = ((q.x - p.x) / len) * halfLength;
  const mx = (p.x + q.x) / 2;
  const my = (p.y + q.y) / 2;
  return [
    { x: mx - nx, y: my - ny },
    { x: mx + nx, y: my + ny },
  ];
}

/**
 * Does the link from→to (leaving `from` by `dir`) cross a door? A link is
 * drawn once, from one side only (the dedup rule), so the far side's exits
 * line counts too: its door in the reverse direction is this passage when
 * it links back to `from` or hasn't been walked yet. The far side counts
 * only when that door was read by the exits list grammar (parseTownExits).
 * The single-regex parse before it also flagged the bare exit after a door
 * phrase's "and" ("an open wrought iron gate leading east and west", "a
 * closed curtain leading backroom and west"), and rooms saved then keep
 * those phantom doors until their next sighting — recognizable because
 * every door the grammar reads gets its noun (doorNouns), and theirs have
 * none. Bill's live save (all saved before the grammar): the far side would
 * add 5 ticks, 3 of them phantoms (Garrison Plaza w, the church Nave's w,
 * Tricia's Traveling Trinkets' w) and 2 real doors on links to duplicate
 * rooms. On the frozen-corpus replay's maps it adds none: DartMUD names a
 * door on both of its sides. The drawing side's own doors count as before
 * (a phantom there heals when the room is next seen).
 */
export function linkHasDoor(
  from: Pick<TownRoom, 'id' | 'doorDirs'>,
  to: Pick<TownRoom, 'doorDirs' | 'doorNouns' | 'links'>,
  dir: TownDir
): boolean {
  if (from.doorDirs.includes(dir)) return true;
  const rev = TOWN_REVERSE[dir];
  const back = to.links[rev];
  return (
    to.doorDirs.includes(rev) &&
    to.doorNouns?.[rev] !== undefined &&
    (back === undefined || back === from.id)
  );
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/**
 * Width budget (px) for every room label on one floor. Labels are centred
 * under their box, so east-west neighbours one `pitch` apart share the span
 * between their centres: wA/2 + wB/2 + gap ≤ pitch. Each side may take half
 * (pitch - gap); a neighbour whose own label needs less lends it the rest.
 * Rooms with no east/west neighbour get `maxWidth`. (The old fixed
 * 14-character cut — up to ~67px of 8px Courier on a 46px pitch — left 63
 * of the 99 east-west neighbour pairs in Bill's live save overlapping or
 * under 6px apart; with these budgets, none.)
 */
export function labelBudgets(
  rooms: readonly Pick<TownRoom, 'id' | 'z'>[],
  layout: TownDisplayLayout,
  naturalWidth: (roomId: number) => number,
  pitch: number,
  gap: number,
  maxWidth: number
): Map<number, number> {
  const half = pitch - gap;
  const budgets = new Map<number, number>();
  for (const room of rooms) {
    const at = layout.pos(room.id);
    if (!at) continue;
    let budget = maxWidth;
    for (const side of [-1, 1]) {
      const neighbour = layout.roomAt(at.x + side, at.y, room.z);
      if (neighbour === undefined) continue;
      budget = Math.min(budget, 2 * half - Math.min(naturalWidth(neighbour), half));
    }
    budgets.set(room.id, budget);
  }
  return budgets;
}

/** Trim `name` with an ellipsis until it measures within `maxWidth` */
export function fitLabel(name: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(name) <= maxWidth) return name;
  for (let n = name.length - 1; n > 0; n--) {
    const label = name.slice(0, n).trimEnd() + '…';
    if (measure(label) <= maxWidth) return label;
  }
  return '';
}

// ---------------------------------------------------------------------------
// Stairs
// ---------------------------------------------------------------------------

/**
 * Where double-clicking a stair room takes the view: the floor its
 * staircase leads to and, when the stair has been walked, the room it
 * arrives in (the floor's centroid, the old target, sat a median 1.4 and up
 * to 8.5 display cells from that room across the 32 walked stairs in Bill's
 * live save — z=1 holds both the keep and the inn). Up wins when a room has
 * both. An unwalked staircase still switches to the floor above/below when
 * that floor is mapped (roomId null).
 */
export function stairJumpTarget(
  room: Pick<TownRoom, 'z' | 'exits' | 'links'>,
  roomById: (id: number) => Pick<TownRoom, 'id' | 'z'> | undefined,
  floors: ReadonlySet<number>
): { z: number; roomId: number | null } | null {
  for (const dir of ['u', 'd'] as const) {
    const linkId = room.links[dir];
    if (!room.exits.includes(dir) && linkId === undefined) continue;
    const dest = linkId === undefined ? undefined : roomById(linkId);
    if (dest && dest.z !== room.z) return { z: dest.z, roomId: dest.id };
    const z = room.z + (dir === 'u' ? 1 : -1);
    if (floors.has(z)) return { z, roomId: null };
  }
  return null;
}
