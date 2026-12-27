import { formatModifier } from './autoPowercast';
import { bestModifier, type ModifierRow, type Powercast } from './powercasts';

/** What the large window of the powercast journal tells beside the table */

/** So long without a cast ends a sitting */
const PAUSE_MS = 15 * 60_000;

/** Time spent casting: the pauses between two casts, the long ones left out */
export function castingMs(casts: readonly Powercast[]): number {
  let sum = 0;
  for (let i = 1; i < casts.length; i++) {
    const wait = casts[i].at - casts[i - 1].at;
    if (wait > 0 && wait <= PAUSE_MS) sum += wait;
  }
  return sum;
}

export interface Runs {
  /** Casts up to and with each success */
  done: number[];
  /** Casts since the last one */
  open: number;
}

export function runsOf(casts: readonly Powercast[]): Runs {
  const done: number[] = [];
  let open = 0;
  for (const c of casts) {
    open++;
    if (!c.improved) continue;
    done.push(open);
    open = 0;
  }
  return { done, open };
}

export interface RunGroup {
  from: number;
  /** null: and more */
  to: number | null;
  runs: number;
  /** So many there would be by luck alone, with the chance all casts had */
  expected: number;
}

const GROUPS = 7;

/** How often a success took how many casts, beside what luck makes of it */
export function runGroups({ done }: Runs, chance: number): RunGroup[] {
  if (done.length === 0 || chance <= 0 || chance >= 1) return [];
  const size = [1, 2, 3, 5, 10, 15, 20, 25, 50, 100].find(
    (n) => (n * (GROUPS - 1)) / 2 >= 1 / chance
  );
  const by = size ?? Math.ceil(2 / chance / (GROUPS - 1));
  const none = (casts: number) => Math.pow(1 - chance, casts);
  return Array.from({ length: GROUPS }, (_, i) => {
    const from = i * by + 1;
    const to = i === GROUPS - 1 ? null : (i + 1) * by;
    return {
      from,
      to,
      runs: done.filter((n) => n >= from && (to === null || n <= to)).length,
      expected: done.length * (none(from - 1) - (to === null ? 0 : none(to))),
    };
  });
}

/** Rows for the window: the modifiers with the most casts, in order */
export function rowsShown(rows: readonly ModifierRow[], most: number): ModifierRow[] {
  if (rows.length <= most) return [...rows];
  const kept = new Set([...rows].sort((a, b) => b.casts - a.casts).slice(0, most));
  return rows.filter((r) => kept.has(r));
}

/** Casts of each it takes to tell two chances apart, right nine times of ten */
export function castsToTell(a: ModifierRow, b: ModifierRow): number | null {
  const p = a.improved / a.casts;
  const q = b.improved / b.casts;
  if (p === q) return null;
  return Math.ceil((8.6 * (p * (1 - p) + q * (1 - q))) / (p - q) ** 2);
}

/** About as exact as such a number can be: "7,000" */
const roughly = (n: number) => {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  return (Math.round(n / step) * step).toLocaleString('en-US');
};

const oneIn = (chance: number) =>
  chance < 0.001 ? 'less than 1 time in 1,000' : `about 1 time in ${roughly(1 / chance)}`;

/** Hardly luck */
const UNLIKELY = 0.05;

/** What stands out, in sentences */
export function sayCasts(rows: readonly ModifierRow[], runs: Runs): string[] {
  const casts = rows.reduce((sum, r) => sum + r.casts, 0);
  const improved = rows.reduce((sum, r) => sum + r.improved, 0);
  if (improved === 0) return [];
  const facts: string[] = [];

  // Modifiers above, or below, some point that never brought anything
  for (const side of [1, -1]) {
    const outward = side === 1 ? [...rows].reverse() : rows;
    const end = outward.findIndex((r) => r.improved > 0);
    const dead = outward.slice(0, end);
    const tried = dead.reduce((sum, r) => sum + r.casts, 0);
    const rest = casts - tried;
    if (tried < 10) continue;
    const chance = Math.pow(1 - improved / rest, tried);
    const from = formatModifier(dead[dead.length - 1].modifier);
    const which = `${from} and ${side === 1 ? 'higher' : 'lower'}`;
    facts.push(
      chance <= UNLIKELY
        ? `${which}: nothing in ${tried} casts. If they were as good as the others, that would happen ${oneIn(chance)}. Leave them.`
        : `${which}: nothing in ${tried} casts, but that can still be luck.`
    );
  }

  const best = bestModifier(rows);
  if (best) {
    const others = rows.filter((r) => r.modifier !== best.modifier && r.improved > 0);
    const next = others.sort(
      (a, b) => Math.abs(b.improved / b.casts - best.improved / best.casts) - Math.abs(a.improved / a.casts - best.improved / best.casts) // prettier-ignore
    ).filter((r) => r.casts >= 10).pop(); // prettier-ignore
    const need = next && castsToTell(best, next);
    if (next && need && need > next.casts)
      facts.push(
        need > 5000
          ? `${formatModifier(best.modifier)} and ${formatModifier(next.modifier)} are as good as equal. No number of casts you will ever make tells them apart, so use either.`
          : `${formatModifier(best.modifier)} and ${formatModifier(next.modifier)} are close: it takes about ${roughly(need)} casts of each to tell which is better.`
      );
  }

  const chance = improved / casts;
  if (runs.done.length >= 3) {
    const longest = Math.max(...runs.done, runs.open);
    const usual = 1 / Math.pow(1 - chance, longest - 1);
    facts.push(
      `Your longest dry run was ${longest === runs.open ? longest : longest - 1} casts. ` +
        `With your chances one like it comes once in every ${roughly(Math.max(1, usual))} successes.`
    );
  }
  return facts;
}
