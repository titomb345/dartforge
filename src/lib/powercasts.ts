/**
 * The powercast journal: each powercast, by its modifier, and whether spell
 * casting improved from it. That is what a success is: the game itself says
 * "You think you would have succeeded." of every one, so its verdict
 * tells no modifier from another.
 *
 *   cast ! lg @131600
 *   You begin to cast the spell.
 *   * You think your spell casting skill has improved. *
 *   You finish practicing.
 */
import { formatModifier } from './autoPowercast';
import { cleanLine } from './lineUtils';
import { matchSkillLine } from './skillPatterns';

export interface Powercast {
  at: number;
  power: number;
  /** Spell casting improves when it was cast: the modifier is counted from there */
  count: number;
  improved: boolean;
}

export const modifierOf = (c: Pick<Powercast, 'power' | 'count'>): number =>
  // (|| 0: never -0)
  Math.round(c.power / 100 - c.count) || 0;

const PRACTICE_RE = /^cast\s+!\s*\S.*@(\d+)\b/i;
const ANY_CAST_RE = /^cast\b/i;
/** It was not cast after all */
const NOT_CAST_RE =
  /^Your aura is too weak|^Your concentration is (?:broken|disrupted)|^You don't know such a spell|spell (?:critically )?fails/;
/** A practice cast is over within seconds; without an end by now it had none */
const GIVE_UP_MS = 60_000;
/** An improve told after the end still belongs to the cast */
const LATE_MS = 3_000;

/** The power, when the command practices a spell at about the spell casting level */
export function powercastPower(command: string, count: number): number | null {
  const power = Number(PRACTICE_RE.exec(command.trim())?.[1] ?? 0);
  return count > 0 && power >= count * 50 && power <= count * 200 ? power : null;
}

/** Hears what goes out and what comes back, and tells of each powercast that was done */
export class PowercastReader {
  private open: Powercast | null = null;
  private done: { cast: Powercast; at: number } | null = null;

  sent(command: string, count: number, now: number): void {
    if (!ANY_CAST_RE.test(command.trim())) return;
    const power = powercastPower(command, count);
    this.open = power === null ? null : { at: now, power, count, improved: false };
    this.done = null;
  }

  /** A cast that was done; again, with the same `at`, when it improved after all */
  feedLine(raw: string, now: number): Powercast | null {
    if (!this.open && !this.done) return null;
    const line = cleanLine(raw);
    const skill = line.startsWith('* You think your') ? matchSkillLine(line) : null;
    const improve = skill?.type === 'self-improve' && skill.skill === 'spell casting';
    const { open, done } = this;
    if (open) {
      if (now - open.at > GIVE_UP_MS || NOT_CAST_RE.test(line)) this.open = null;
      else if (improve) this.open = { ...open, improved: true };
      else if (line === 'You finish practicing.') {
        this.open = null;
        this.done = { cast: open, at: now };
        return open;
      }
    } else if (done && improve && now - done.at <= LATE_MS && !done.cast.improved) {
      this.done = null;
      return { ...done.cast, improved: true };
    }
    return null;
  }

  /** The connection ended, or somebody else plays */
  reset(): void {
    this.open = null;
    this.done = null;
  }
}

/** With one more, or in the place of the one it says more about */
export function withCast(casts: readonly Powercast[], cast: Powercast): Powercast[] {
  const last = casts[casts.length - 1];
  return last?.at === cast.at ? [...casts.slice(0, -1), cast] : [...casts, cast];
}

/** As saved: a list of numbers each, since there will be thousands */
export const packCasts = (casts: readonly Powercast[]) =>
  casts.map((c) => [c.at, c.power, c.count, c.improved ? 1 : 0]);

export function unpackCasts(saved: unknown): Powercast[] {
  if (!Array.isArray(saved)) return [];
  return saved
    .filter(
      (c): c is number[] =>
        Array.isArray(c) && c.length >= 4 && c.every((n) => typeof n === 'number' && isFinite(n))
    )
    .map(([at, power, count, improved]) => ({ at, power, count, improved: improved === 1 }));
}

/** Those the journal shows: from the last reset on */
export function castsSince(
  casts: readonly Powercast[],
  resets: readonly number[]
): readonly Powercast[] {
  const from = resets[resets.length - 1];
  return from === undefined ? casts : casts.filter((c) => c.at >= from);
}

// --- what they say ------------------------------------------------------------

export type CastPeriod = 'all' | 'month' | 'week' | 'today';
export const CAST_PERIODS: readonly { id: CastPeriod; label: string; title: string }[] = [
  { id: 'all', label: 'All', title: 'Every powercast in the journal' },
  { id: 'month', label: '30 days', title: 'The last 30 days' },
  { id: 'week', label: '7 days', title: 'The last 7 days' },
  { id: 'today', label: 'Today', title: 'Since midnight' },
];

export function castsIn(
  casts: readonly Powercast[],
  period: CastPeriod,
  now: number
): readonly Powercast[] {
  if (period === 'all') return casts;
  const days = period === 'month' ? 30 : 7;
  const from = period === 'today' ? new Date(now).setHours(0, 0, 0, 0) : now - days * 86_400_000;
  return casts.filter((c) => c.at >= from);
}

export interface ModifierRow {
  modifier: number;
  casts: number;
  improved: number;
}

/** Lowest modifier first */
export function byModifier(casts: readonly Powercast[]): ModifierRow[] {
  const rows = new Map<number, ModifierRow>();
  for (const c of casts) {
    const modifier = modifierOf(c);
    const row = rows.get(modifier) ?? { modifier, casts: 0, improved: 0 };
    row.casts++;
    if (c.improved) row.improved++;
    rows.set(modifier, row);
  }
  return [...rows.values()].sort((a, b) => a.modifier - b.modifier);
}

/** Fewer casts than this can't make a modifier the best: 1 of 1 is luck */
export const ENOUGH_CASTS = 10;

export interface BestModifier extends ModifierRow {
  /** Hardly luck: it would very likely stay the best with many more casts */
  sure: boolean;
}

/** The one with the most successes for its casts; null while there is nothing to compare */
export function bestModifier(rows: readonly ModifierRow[]): BestModifier | null {
  const tried = rows.filter((r) => r.casts >= ENOUGH_CASTS);
  if (tried.length < 2) return null;
  const [best] = [...tried].sort(
    (a, b) => b.improved / b.casts - a.improved / a.casts || b.casts - a.casts
  );
  if (best.improved === 0) return null;
  return { ...best, sure: chanceOfBest(tried)(tried.indexOf(best)) >= 0.9 };
}

/**
 * How likely a modifier (its place in `rows`) really has the highest chance of
 * all: what each one's chance may be, given its casts (a beta distribution that
 * starts from the average of all), compared over a fine grid. What all of them
 * share is worked out once, here; each one asked for costs as much again.
 */
function chanceOfBest(rows: readonly ModifierRow[]): (own: number) => number {
  const shapes = rows.map(shapeFrom(rows));
  const below = shapes.map((shape) => {
    let sum = 0;
    return shape.map((p) => (sum += p) - p / 2);
  });
  return (own) =>
    shapes[own].reduce(
      (s, p, i) => s + p * below.reduce((all, b, n) => (n === own ? all : all * b[i]), 1),
      0
    );
}

/** The same for every modifier, in the order of `rows` */
export function chancesOfBest(rows: readonly ModifierRow[]): number[] {
  const chance = chanceOfBest(rows);
  return rows.map((_, own) => chance(own));
}

/** What each one's chance may be, over a fine grid from 0 to 1 */
function shapeFrom(rows: readonly ModifierRow[]): (r: ModifierRow) => number[] {
  const STEPS = 1000;
  const WEIGHT = 4;
  const casts = rows.reduce((sum, r) => sum + r.casts, 0);
  const mean = (rows.reduce((sum, r) => sum + r.improved, 0) + 0.5) / (casts + 1);
  return (r) => {
    const a = r.improved + mean * WEIGHT - 1;
    const b = r.casts - r.improved + (1 - mean) * WEIGHT - 1;
    const logs = Array.from({ length: STEPS }, (_, i) => {
      const x = (i + 0.5) / STEPS;
      return a * Math.log(x) + b * Math.log(1 - x);
    });
    const top = Math.max(...logs);
    const parts = logs.map((l) => Math.exp(l - top));
    const sum = parts.reduce((s, p) => s + p, 0);
    return parts.map((p) => p / sum);
  };
}

/** Between which chances a modifier's real one very likely lies (four times of five) */
export function likelyChance(row: ModifierRow, rows: readonly ModifierRow[]): [number, number] {
  const parts = shapeFrom(rows)(row);
  const at = (share: number) => {
    let sum = 0;
    const i = parts.findIndex((p) => (sum += p) >= share);
    return (i + 0.5) / parts.length;
  };
  return [at(0.1), at(0.9)];
}

/** "9.38%": chances this small differ in the decimals */
export function percentText({ casts, improved }: Pick<ModifierRow, 'casts' | 'improved'>): string {
  if (casts === 0) return '';
  return `${((improved / casts) * 100).toFixed(2)}%`;
}

/** What the journal says in a sentence; null when the rows say it all */
export function sayBest(rows: readonly ModifierRow[]): string | null {
  const best = bestModifier(rows);
  if (best) {
    const name = formatModifier(best.modifier);
    return best.sure
      ? `${name} is your best modifier.`
      : `${name} is ahead, but that can still be luck. More casts will tell.`;
  }
  const tried = rows.filter((r) => r.casts >= ENOUGH_CASTS).length;
  return tried >= 2 ? null : `The best one shows once two have ${ENOUGH_CASTS} casts.`;
}

/** For the game window: /powercast stats */
export function castTable(rows: readonly ModifierRow[]): string[] {
  const best = bestModifier(rows)?.modifier;
  return [
    'Modifier   Casts   Succeeded',
    ...rows.map(
      (r) =>
        `${formatModifier(r.modifier).padStart(8)}${String(r.casts).padStart(8)}` +
        `${String(r.improved).padStart(12)}${percentText(r).padStart(9)}` +
        (r.modifier === best ? '  best' : '')
    ),
  ];
}
