/**
 * A small seeded random source (mulberry32), so a seed always builds the
 * same world and the same walk: a run can be repeated step for step, and the
 * Room.Info on and off runs of one seed see exactly the same game.
 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }

  /** A float in [0, 1) */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** True with probability p */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** An integer in [lo, hi] */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }

  /** One item, each as likely as its weight (none when all weigh 0) */
  weighted<T>(items: readonly [T, number][]): T | undefined {
    let total = 0;
    for (const [, w] of items) total += Math.max(0, w);
    if (total <= 0) return undefined;
    let r = this.next() * total;
    for (const [item, w] of items) {
      r -= Math.max(0, w);
      if (r < 0) return item;
    }
    return items[items.length - 1][0];
  }

  shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  /** Twelve hex digits, the shape of the game's room numbers */
  hex12(): string {
    let out = '';
    for (let i = 0; i < 12; i++) out += '0123456789abcdef'[Math.floor(this.next() * 16)];
    return out;
  }
}

/** A seed for one purpose of a run (world, player...), derived from the run's seed */
export function subSeed(seed: number, purpose: number): number {
  let h = (seed ^ Math.imul(purpose + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}
