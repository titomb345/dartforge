/**
 * Finds cells for a town's rooms: the search behind the automatic display
 * layout (townDisplayLayout.ts, which explains what it is for).
 *
 * A town rarely fits a grid: DartMUD's exits contradict each other, and
 * something has to give. This decides what, in two steps.
 *
 *  1. Build (buildBlocks): start from single rooms and join them link by
 *     link. Links that agree with their surroundings (a side of a square of
 *     four rooms, a diagonal across one) join first, so a market or a
 *     courtyard becomes one rigid block; then the other streets, one-way and
 *     diagonal links, stairs, and named exits ("out"). Two blocks that would
 *     collide end-to-end get a longer street between them, or a row is
 *     opened up in one of them, whichever costs less.
 *  2. Refine (refine): for every link still not drawn the short way, try
 *     moving what hangs on either end, opening up a row where something is
 *     in the way, and keep the move that lowers the cost most.
 *
 * The cost of a drawing is what a player dislikes about it: links off their
 * direction, long links, links across other rooms, crossing links (weights
 * below). They were checked against the towns the owner arranged by hand:
 * every one of those scores far better than the drawing it replaced.
 *
 * No randomness and no clock: the same rooms always give the same drawing.
 */

export enum LinkKind {
  Cardinal,
  Diagonal,
  Stair,
  Named,
}

/** A passage between two rooms (by index), counted once however many ways it
 *  is linked. (vx, vy): the step from `a` to `b`; 0,0 for stairs and names */
export interface SolverLink {
  readonly a: number;
  readonly b: number;
  readonly vx: number;
  readonly vy: number;
  readonly kind: LinkKind;
  /** Walked in both directions */
  readonly mutual: boolean;
}

export const LAYOUT_COST = {
  /** A link whose far room is not on the exit's side */
  wrong: 10,
  /** A link off its line, or blocked by a room */
  bent: 5,
  /** Each cell beyond one */
  stretch: 1,
  /** Each room a link is drawn across */
  through: 4,
  /** Each pair of links that cross */
  crossing: 2,
  /** A staircase whose ends are on different cells, and each cell between */
  stair: 1,
  stairCell: 0.1,
  /** Each cell beyond one between the ends of a named exit */
  named: 0.5,
} as const;

const EPS = 1e-6;
/** Longest street tried between two blocks before giving up on a free spot */
const MAX_JOIN = 40;
/** Longest street a refining move sets up */
const MAX_REFINE = 3;
/**
 * Most work refining may do, counted in links and rooms looked at (never by
 * the clock: the drawing must not depend on the machine). The most tangled
 * real town takes 860,000 (14 ms); only a far larger or more contradictory
 * one is cut short, keeping the best drawing found so far.
 */
const MAX_WORK = 2_000_000;
/** Rounds of refinement (nearly every town settles in two or three) */
const MAX_ROUNDS = 6;

const PUSH_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
const NEARBY: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

/** What a link costs by the offset between its ends alone */
function offsetCost(l: SolverLink, dx: number, dy: number): number {
  const ax = dx < 0 ? -dx : dx;
  const ay = dy < 0 ? -dy : dy;
  const far = ax > ay ? ax : ay;
  if (l.kind === LinkKind.Cardinal) {
    const along = dx * l.vx + dy * l.vy;
    const off = l.vx !== 0 ? ay : ax;
    if (along >= 1 && off === 0) return (along - 1) * LAYOUT_COST.stretch;
    const base = along < 1 || off > along ? LAYOUT_COST.wrong : LAYOUT_COST.bent;
    return base + (far - 1) * LAYOUT_COST.stretch;
  }
  if (l.kind === LinkKind.Diagonal) {
    const ahead = dx * l.vx >= 1 && dy * l.vy >= 1;
    if (ahead && ax === ay) return (ax - 1) * LAYOUT_COST.stretch;
    const base = ahead ? LAYOUT_COST.bent : LAYOUT_COST.wrong;
    return base + (far - 1) * LAYOUT_COST.stretch;
  }
  if (l.kind === LinkKind.Stair) {
    return far === 0 ? 0 : LAYOUT_COST.stair + far * LAYOUT_COST.stairCell;
  }
  return far <= 1 ? 0 : (far - 1) * LAYOUT_COST.named;
}

export class LayoutSolver {
  private readonly n: number;
  /** Links by room: indexes into `links` */
  private readonly touching: number[][];
  /** Which block a room belongs to while building (links between blocks
   *  cost nothing yet) */
  private readonly block: Int32Array;

  /** Cell lookup: open addressing over room indexes, rebuilt on every
   *  accepted change (a few hundred per town at most) */
  private readonly table: Int32Array;
  private readonly mask: number;

  /** The move being weighed: each room's shift is shiftX/Y[slot[room]] */
  private readonly slot: Uint8Array;
  private readonly shiftX = [0, 0, 0];
  private readonly shiftY = [0, 0, 0];
  private slots = 1;
  private marked: number[] = [];

  private readonly seen: Int32Array;
  private stamp = 0;

  /** Links not one cell long and exact in the move being weighed */
  private readonly loose: number[] = [];
  /** Cells after it (filled by cost) */
  private readonly newX: Int32Array;
  private readonly newY: Int32Array;
  private readonly seg = new Float64Array(4);
  /** Where links pass over rooms or each other in the current drawing: the
   *  cost of each clash and the rooms in it (kept by total) */
  private clashes: { cost: number; rooms: number[] }[] = [];
  private recording = false;
  /** Work done refining (see MAX_WORK) */
  private work = 0;

  constructor(
    readonly xs: Int32Array,
    readonly ys: Int32Array,
    private readonly zs: Int32Array,
    private readonly links: readonly SolverLink[]
  ) {
    this.n = xs.length;
    this.touching = Array.from({ length: this.n }, () => []);
    links.forEach((l, i) => {
      this.touching[l.a].push(i);
      this.touching[l.b].push(i);
    });
    this.block = new Int32Array(this.n);
    let size = 16;
    while (size < this.n * 4) size *= 2;
    this.table = new Int32Array(size);
    this.mask = size - 1;
    this.slot = new Uint8Array(this.n);
    this.seen = new Int32Array(this.n);
    this.newX = new Int32Array(this.n);
    this.newY = new Int32Array(this.n);
    this.index();
  }

  // -- Cells -----------------------------------------------------------------

  private hash(x: number, y: number, z: number): number {
    const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    return (h ^ (h >>> 15)) & this.mask;
  }

  private index() {
    this.table.fill(-1);
    for (let i = 0; i < this.n; i++) {
      let h = this.hash(this.xs[i], this.ys[i], this.zs[i]);
      while (this.table[h] >= 0) h = (h + 1) & this.mask;
      this.table[h] = i;
    }
  }

  /** The room on a cell before the move being weighed, or -1 */
  private at(x: number, y: number, z: number): number {
    for (let h = this.hash(x, y, z); ; h = (h + 1) & this.mask) {
      const i = this.table[h];
      if (i < 0) return -1;
      if (this.xs[i] === x && this.ys[i] === y && this.zs[i] === z) return i;
    }
  }

  /** The room on a cell after the move being weighed, or -1 */
  private atAfter(x: number, y: number, z: number): number {
    for (let s = 0; s < this.slots; s++) {
      const i = this.at(x - this.shiftX[s], y - this.shiftY[s], z);
      if (i >= 0 && this.slot[i] === s) return i;
    }
    return -1;
  }

  // -- Weighing a move -------------------------------------------------------

  private clearMove() {
    for (const m of this.marked) this.slot[m] = 0;
    this.marked.length = 0;
    this.slots = 1;
  }

  private mark(group: readonly number[], dx: number, dy: number) {
    const s = this.slots++;
    this.shiftX[s] = dx;
    this.shiftY[s] = dy;
    for (const m of group) {
      this.slot[m] = s;
      this.marked.push(m);
    }
  }

  private commit() {
    for (const m of this.marked) {
      this.xs[m] += this.shiftX[this.slot[m]];
      this.ys[m] += this.shiftY[this.slot[m]];
    }
    this.clearMove();
    this.index();
  }

  /** What the links cost by their offsets alone after the move being
   *  weighed (Infinity from `limit` on); lists the loose ones */
  private linkCost(limit: number): number {
    const { xs, ys, slot, shiftX, shiftY, links, block, loose } = this;
    let sum = 0;
    this.work += links.length;
    loose.length = 0;
    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      if (block[l.a] !== block[l.b]) continue;
      const sa = slot[l.a];
      const sb = slot[l.b];
      const dx = xs[l.b] + shiftX[sb] - xs[l.a] - shiftX[sa];
      const dy = ys[l.b] + shiftY[sb] - ys[l.a] - shiftY[sa];
      if (dx === l.vx && dy === l.vy) continue;
      sum += offsetCost(l, dx, dy);
      if (sum >= limit) return Infinity;
      if (l.kind < LinkKind.Stair) loose.push(i);
    }
    return sum;
  }

  /** The cost of the drawing after the move being weighed; Infinity as soon
   *  as it is sure to reach `limit` */
  private cost(limit: number): number {
    const { xs, ys, zs, slot, shiftX, shiftY, links, block, loose, newX, newY, seg } = this;
    let sum = this.linkCost(limit);
    if (sum >= limit || loose.length === 0) return sum;
    for (let i = 0; i < this.n; i++) {
      newX[i] = xs[i] + shiftX[slot[i]];
      newY[i] = ys[i] + shiftY[slot[i]];
    }
    for (const i of loose) {
      sum += this.throughCost(links[i]);
      if (sum >= limit) return Infinity;
    }
    for (let k = 0; k < loose.length; k++) {
      const l = links[loose[k]];
      const z = zs[l.a];
      const mine = block[l.a];
      this.work += links.length;
      this.stroke(l);
      const px = seg[0];
      const py = seg[1];
      const qx = seg[2];
      const qy = seg[3];
      const x0 = px < qx ? px : qx;
      const x1 = px < qx ? qx : px;
      const y0 = py < qy ? py : qy;
      const y1 = py < qy ? qy : py;
      let next = 0;
      for (let j = 0; j < links.length; j++) {
        if (next < loose.length && loose[next] === j) {
          // Each pair of loose links once
          if (next++ <= k) continue;
        }
        const o = links[j];
        const ax = newX[o.a];
        const bx = newX[o.b];
        if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1)) continue;
        const ay = newY[o.a];
        const by = newY[o.b];
        if ((ay < y0 && by < y0) || (ay > y1 && by > y1)) continue;
        if (o.kind >= LinkKind.Stair || zs[o.a] !== z || block[o.a] !== mine) continue;
        if (o.a === l.a || o.a === l.b || o.b === l.a || o.b === l.b) continue;
        this.stroke(o);
        const rx = seg[0];
        const ry = seg[1];
        const sx = seg[2];
        const sy = seg[3];
        const d1 = (qx - px) * (ry - py) - (qy - py) * (rx - px);
        const d2 = (qx - px) * (sy - py) - (qy - py) * (sx - px);
        if (d1 * d2 >= 0) continue;
        const d3 = (sx - rx) * (py - ry) - (sy - ry) * (px - rx);
        const d4 = (sx - rx) * (qy - ry) - (sy - ry) * (qx - rx);
        if (d3 * d4 >= 0) continue;
        sum += LAYOUT_COST.crossing;
        if (this.recording) {
          this.clashes.push({ cost: LAYOUT_COST.crossing, rooms: [l.a, l.b, o.a, o.b] });
        }
        if (sum >= limit) return Infinity;
      }
    }
    return sum;
  }

  /** Fills `seg`: the long part of a link as it is drawn after the move, in
   *  cells (see linkPolyline) */
  private stroke(l: SolverLink) {
    const { newX, newY, seg } = this;
    const ax = newX[l.a];
    const ay = newY[l.a];
    const bx = newX[l.b];
    const by = newY[l.b];
    const steps = l.vx !== 0 ? (bx - ax) * l.vx : (by - ay) * l.vy;
    const straight = steps >= 1 && bx - ax === steps * l.vx && by - ay === steps * l.vy;
    const stub = straight ? 0 : 0.43;
    seg[0] = ax + l.vx * stub;
    seg[1] = ay + l.vy * stub;
    seg[2] = bx - l.vx * stub;
    seg[3] = by - l.vy * stub;
  }

  /** What the rooms a link is drawn across add to its cost */
  private throughCost(l: SolverLink): number {
    const { zs, newX, newY, seg } = this;
    const ax = newX[l.a];
    const ay = newY[l.a];
    const dx = newX[l.b] - ax;
    const dy = newY[l.b] - ay;
    const z = zs[l.a];
    const steps = l.vx !== 0 ? dx * l.vx : dy * l.vy;
    let hits = 0;
    const rooms = this.recording ? [l.a, l.b] : null;
    if (steps >= 1 && dx === steps * l.vx && dy === steps * l.vy) {
      for (let i = 1; i < steps; i++) {
        const r = this.atAfter(ax + l.vx * i, ay + l.vy * i, z);
        if (r < 0) continue;
        hits++;
        rooms?.push(r);
      }
      const cost = hits > 0 ? LAYOUT_COST.bent + hits * LAYOUT_COST.through : 0;
      if (rooms && hits > 0) this.clashes.push({ cost, rooms });
      return cost;
    }
    // Bent: follow its long part, a third of a cell at a time
    this.stroke(l);
    const px = seg[0];
    const py = seg[1];
    const wx = seg[2] - px;
    const wy = seg[3] - py;
    const count = Math.ceil(Math.max(Math.abs(wx), Math.abs(wy)) * 3);
    let last = -1;
    for (let i = 0; i <= count; i++) {
      const x = px + (wx * i) / count;
      const y = py + (wy * i) / count;
      const cx = Math.round(x);
      const cy = Math.round(y);
      if (Math.abs(x - cx) > 0.27 || Math.abs(y - cy) > 0.27) continue;
      const r = this.atAfter(cx, cy, z);
      if (r < 0 || r === last || r === l.a || r === l.b) continue;
      last = r;
      hits++;
      rooms?.push(r);
    }
    if (rooms && hits > 0) this.clashes.push({ cost: hits * LAYOUT_COST.through, rooms });
    return hits * LAYOUT_COST.through;
  }

  // -- Groups of rooms that move together --------------------------------------

  /**
   * Rooms linked to `from`, never through a room `skip` refuses. `exact`:
   * only over links drawn exactly (the rigid block around it).
   */
  private flood(from: number, exact: boolean, skip: (room: number) => boolean): number[] {
    const { xs, ys, links, seen, block } = this;
    const stamp = ++this.stamp;
    seen[from] = stamp;
    const group = [from];
    for (let g = 0; g < group.length; g++) {
      const m = group[g];
      for (const i of this.touching[m]) {
        const l = links[i];
        const o = l.a === m ? l.b : l.a;
        if (seen[o] === stamp || block[o] !== block[m]) continue;
        if (exact && (xs[l.b] - xs[l.a] !== l.vx || ys[l.b] - ys[l.a] !== l.vy)) continue;
        if (skip(o)) continue;
        seen[o] = stamp;
        group.push(o);
      }
    }
    return group;
  }

  /**
   * Weigh moving `group` by (dx, dy). Where it lands on rooms, they and
   * everything linked beyond them give way, in the direction that costs
   * least. Leaves the move marked when it beats `limit` (returns its cost),
   * else clears it (Infinity).
   */
  private weigh(group: readonly number[], dx: number, dy: number, limit: number): number {
    const { xs, ys, zs, slot } = this;
    this.clearMove();
    this.mark(group, dx, dy);
    const hit: number[] = [];
    for (const m of group) {
      const o = this.at(xs[m] + dx, ys[m] + dy, zs[m]);
      if (o >= 0 && slot[o] === 0) hit.push(o);
    }
    if (hit.length === 0) {
      const c = this.cost(limit);
      if (c === Infinity) this.clearMove();
      return c;
    }
    // Making room rarely shortens anything: a move that would not pay even
    // with its cells free is not worth it
    if (this.linkCost(limit) >= limit) {
      this.clearMove();
      return Infinity;
    }
    let best = limit;
    let bestPush: number[] | null = null;
    let bestX = 0;
    let bestY = 0;
    for (const [vx, vy] of PUSH_DIRS) {
      for (let by = 1; by <= 2; by++) {
        const push = this.makeRoom(hit, vx * by, vy * by);
        if (!push) continue;
        this.mark(push, vx * by, vy * by);
        const c = this.cost(best);
        this.slots--;
        for (const m of push) slot[m] = 0;
        this.marked.length = group.length;
        if (c < best) {
          best = c;
          bestPush = push;
          bestX = vx * by;
          bestY = vy * by;
        }
        break;
      }
    }
    if (!bestPush) {
      this.clearMove();
      return Infinity;
    }
    this.mark(bestPush, bestX, bestY);
    return best;
  }

  /** The rooms that shift by (dx, dy) to clear the cells of `hit` for the
   *  marked group: those rooms, all linked to them on the far side, and any
   *  they would land on. Null when they land on the marked group. */
  private makeRoom(hit: readonly number[], dx: number, dy: number): number[] | null {
    const { xs, ys, zs, slot, links, seen, block } = this;
    const stamp = ++this.stamp;
    let cut = Infinity;
    for (const m of hit) cut = Math.min(cut, xs[m] * dx + ys[m] * dy);
    const group: number[] = [];
    const add = (m: number) => {
      if (seen[m] === stamp) return;
      seen[m] = stamp;
      group.push(m);
    };
    hit.forEach(add);
    for (let g = 0; g < group.length; g++) {
      const m = group[g];
      this.work += 4;
      const under = this.at(xs[m] + dx, ys[m] + dy, zs[m]);
      if (under >= 0 && slot[under] === 0) add(under);
      // (Slot 1 is the marked group)
      const sx = xs[m] + dx - this.shiftX[1];
      const sy = ys[m] + dy - this.shiftY[1];
      const taken = this.at(sx, sy, zs[m]);
      if (taken >= 0 && slot[taken] === 1) return null;
      for (const i of this.touching[m]) {
        const o = links[i].a === m ? links[i].b : links[i].a;
        if (slot[o] !== 0 || block[o] !== block[m]) continue;
        if (xs[o] * dx + ys[o] * dy >= cut) add(o);
      }
    }
    return group;
  }

  // -- Step 1: joining blocks ------------------------------------------------

  /** Joins blocks along `order` (link indexes), from every room its own */
  buildBlocks(order: readonly number[]) {
    const { xs, ys, block, links } = this;
    const members: number[][] = [];
    for (let i = 0; i < this.n; i++) {
      // Far apart, so that no block is in another's way yet
      xs[i] = i * 2048;
      ys[i] = 0;
      block[i] = i;
      members.push([i]);
    }
    this.index();
    for (const i of order) {
      const l = links[i];
      const ka = block[l.a];
      const kb = block[l.b];
      if (ka === kb) continue;
      // The smaller block moves to the larger
      const stay = members[ka].length >= members[kb].length ? ka : kb;
      const go = stay === ka ? kb : ka;
      const moving = members[go];
      for (const m of moving) block[m] = stay;
      this.join(l, moving, stay === ka);
      members[stay].push(...moving);
      members[go] = [];
    }
  }

  /** Put `moving` (one end of `l`) beside the block at its other end */
  private join(l: SolverLink, moving: readonly number[], bMoves: boolean) {
    const { xs, ys, zs, slot } = this;
    const [from, to, sign] = bMoves ? [l.a, l.b, 1] : [l.b, l.a, -1];
    let best = Infinity;
    let bestMarks: { group: readonly number[]; dx: number; dy: number }[] = [];
    let clear = 0;
    for (let k = 1; k <= MAX_JOIN && clear < 2; k++) {
      const steps: readonly (readonly [number, number])[] =
        l.kind === LinkKind.Named
          ? NEARBY
          : l.kind === LinkKind.Stair
            ? k === 1
              ? [[0, 0]]
              : NEARBY
            : [[l.vx * sign, l.vy * sign]];
      const reach = l.kind === LinkKind.Stair ? k - 1 : k;
      for (const [vx, vy] of steps) {
        const dx = xs[from] + vx * reach - xs[to];
        const dy = ys[from] + vy * reach - ys[to];
        this.clearMove();
        this.mark(moving, dx, dy);
        const free = moving.every((m) => {
          const o = this.at(xs[m] + dx, ys[m] + dy, zs[m]);
          return o < 0 || slot[o] === 1;
        });
        if (!free && k > 2) continue;
        const c = free ? this.cost(best) : this.weigh(moving, dx, dy, best);
        if (free) clear++;
        if (c < best - EPS) {
          best = c;
          bestMarks = [];
          for (let s = 1; s < this.slots; s++) {
            bestMarks.push({
              group: this.marked.filter((m) => slot[m] === s),
              dx: this.shiftX[s],
              dy: this.shiftY[s],
            });
          }
        }
        if (clear > 0 && k === 1) break;
      }
      if (clear > 0 && k === 1) break;
    }
    this.clearMove();
    if (bestMarks.length === 0) {
      // Nowhere free along the link: right of everything in the block
      let right = -Infinity;
      const inBlock = new Set(moving);
      for (let i = 0; i < this.n; i++) {
        if (this.block[i] === this.block[from] && !inBlock.has(i)) right = Math.max(right, xs[i]);
      }
      const left = Math.min(...moving.map((m) => xs[m]));
      bestMarks = [{ group: moving, dx: right + 2 - left, dy: ys[from] - ys[to] }];
    }
    for (const m of bestMarks) this.mark(m.group, m.dx, m.dy);
    this.commit();
  }

  // -- Step 2: refining ------------------------------------------------------

  /** The cost of the current drawing (and its clashes, for improve) */
  total(): number {
    this.clearMove();
    this.clashes = [];
    this.recording = true;
    const sum = this.cost(Infinity);
    this.recording = false;
    return sum;
  }

  /** Moves rooms while a move lowers the cost */
  refine() {
    const { xs, ys, links } = this;
    let current = this.total();
    this.work = 0;
    /** The drawing (counted by changes) each link was last tried on in vain */
    const tried = new Int32Array(links.length).fill(-1);
    let changes = 0;
    let rounds = 0;
    const pass = (beside: boolean): boolean => {
      let improved = false;
      for (let i = 0; i < links.length && this.work <= MAX_WORK; i++) {
        const l = links[i];
        const dx = xs[l.b] - xs[l.a];
        const dy = ys[l.b] - ys[l.a];
        if (dx === l.vx && dy === l.vy) continue;
        if (l.kind === LinkKind.Named && offsetCost(l, dx, dy) === 0) continue;
        if (!beside && tried[i] === changes) continue;
        if (this.improve(l, current, beside)) {
          current = this.total();
          improved = true;
          changes++;
        } else if (!beside) tried[i] = changes;
      }
      return improved;
    };
    // Moves of a link's own ends first; the links beside it only once those
    // are exhausted
    do {
      while (current > EPS && rounds++ < MAX_ROUNDS && pass(false));
    } while (current > EPS && rounds < MAX_ROUNDS && pass(true));
  }

  /** Makes the best move for one link, if one beats `current` */
  private improve(l: SolverLink, current: number, beside: boolean): boolean {
    const { xs, ys, links, seen } = this;
    this.clearMove();
    const offsets = this.linkCost(Infinity);
    let best = current - EPS;
    let bestMarks: { group: readonly number[]; dx: number; dy: number }[] | null = null;
    const attempt = (group: readonly number[], dx: number, dy: number) => {
      if (dx === 0 && dy === 0) return;
      const c = this.weigh(group, dx, dy, best);
      if (c >= best) return;
      best = c;
      bestMarks = [];
      for (let s = 1; s < this.slots; s++) {
        bestMarks.push({
          group: this.marked.filter((m) => this.slot[m] === s),
          dx: this.shiftX[s],
          dy: this.shiftY[s],
        });
      }
    };
    /** Tries each group for `go`, at each offset from `stay` in `goals` */
    const tryGroups = (
      stay: number,
      go: number,
      groups: readonly number[][],
      goals: readonly (readonly [number, number])[]
    ) => {
      const dx = xs[go] - xs[stay];
      const dy = ys[go] - ys[stay];
      for (let k = 0; k < groups.length; k++) {
        const g = groups[k];
        if (g.includes(stay) || groups.some((h, i) => i < k && sameRooms(h, g))) continue;
        // Only the links that leave the group change with a move of it, and
        // only clashes between it and the rest can end: that rules out most
        // moves before weighing them
        const stamp = ++this.stamp;
        for (const m of g) seen[m] = stamp;
        const leaving: number[] = [];
        let rest = offsets;
        for (const m of g) {
          for (const i of this.touching[m]) {
            const o = links[i];
            if (seen[o.a] === stamp && seen[o.b] === stamp) continue;
            leaving.push(i);
            rest -= offsetCost(o, xs[o.b] - xs[o.a], ys[o.b] - ys[o.a]);
          }
        }
        for (const c of this.clashes) {
          let inside = 0;
          for (const m of c.rooms) if (seen[m] === stamp) inside++;
          if (inside === 0 || inside === c.rooms.length) rest += c.cost;
        }
        for (const [gx, gy] of goals) {
          if (this.work > MAX_WORK) return;
          let sum = rest;
          for (const i of leaving) {
            const o = links[i];
            const out = seen[o.b] === stamp ? 1 : -1;
            sum += offsetCost(
              o,
              xs[o.b] - xs[o.a] + out * (gx - dx),
              ys[o.b] - ys[o.a] + out * (gy - dy)
            );
          }
          if (sum < best) attempt(g, gx - dx, gy - dy);
        }
      }
    };

    const ends = [
      [l.a, l.b, 1],
      [l.b, l.a, -1],
    ] as const;
    for (const [stay, go, sign] of beside ? [] : ends) {
      const dx = xs[go] - xs[stay];
      const dy = ys[go] - ys[stay];
      const goals: (readonly [number, number])[] = [];
      if (l.kind === LinkKind.Stair) goals.push([0, 0]);
      else if (l.kind === LinkKind.Named) goals.push(...NEARBY);
      else {
        const vx = l.vx * sign;
        const vy = l.vy * sign;
        for (let k = 1; k <= MAX_REFINE; k++) goals.push([vx * k, vy * k]);
        // Onto the line at the distance it has, and one cell nearer
        const far = Math.max(Math.abs(dx), Math.abs(dy));
        if (far > MAX_REFINE) goals.push([vx * far, vy * far]);
        if (far - 1 > MAX_REFINE) goals.push([vx * (far - 1), vy * (far - 1)]);
      }
      const groups = [
        [go],
        this.flood(go, false, (o) => o === stay),
        this.flood(go, true, (o) => o === stay),
      ];
      // Everything on the far side of a line between the two, along each axis
      if (dx !== 0) {
        const cut = xs[go];
        groups.push(this.flood(go, false, (o) => (dx > 0 ? xs[o] < cut : xs[o] > cut)));
      }
      if (dy !== 0) {
        const cut = ys[go];
        groups.push(this.flood(go, false, (o) => (dy > 0 ? ys[o] < cut : ys[o] > cut)));
      }
      tryGroups(stay, go, groups, goals);
    }

    // A clash of this link may end by lengthening a good link beside it
    // instead: a street one cell longer makes room for the shop on it
    const near = new Set<number>();
    for (const c of beside ? this.clashes : []) {
      if (c.rooms.includes(l.a) && c.rooms.includes(l.b)) for (const m of c.rooms) near.add(m);
    }
    for (const stay of near) {
      for (const i of this.touching[stay]) {
        const o = links[i];
        if (o === l || o.kind >= LinkKind.Stair) continue;
        const go = o.a === stay ? o.b : o.a;
        const sign = o.b === go ? 1 : -1;
        if (xs[o.b] - xs[o.a] !== o.vx || ys[o.b] - ys[o.a] !== o.vy) continue;
        tryGroups(
          stay,
          go,
          [this.flood(go, true, (m) => m === stay), this.flood(go, false, (m) => m === stay)],
          [2, 3].map((k) => [o.vx * sign * k, o.vy * sign * k] as const)
        );
      }
    }
    if (!bestMarks) return false;
    this.clearMove();
    for (const m of bestMarks as { group: readonly number[]; dx: number; dy: number }[]) {
      this.mark(m.group, m.dx, m.dy);
    }
    this.commit();
    return true;
  }
}

function sameRooms(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const has = new Set(a);
  return b.every((m) => has.has(m));
}
