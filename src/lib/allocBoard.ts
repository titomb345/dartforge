/**
 * What the Allocations panel draws, for combat and magic alike: rows (limbs)
 * of slots that share a fixed number of points.
 */

export type SlotValues = Readonly<Record<string, number>>;
export type Rows = Readonly<Record<string, SlotValues>>;

export interface Setup {
  id: string;
  name: string;
  isActive: boolean;
  rows: Rows;
}

export interface BarPart {
  slot: string;
  value: number;
  /** What the game holds, when that is something else */
  was: number | null;
}

const at = (values: SlotValues | undefined, slot: string) => values?.[slot] ?? 0;

/**
 * The slots a row's bar shows: those with points, so one just emptied is gone
 * from it at once. With `zeros` all of them, in the same order.
 */
export function barParts(
  slots: readonly string[],
  now: SlotValues | undefined,
  was: SlotValues | undefined,
  zeros = false
): BarPart[] {
  return slots
    .map((slot) => {
      const value = at(now, slot);
      const old = was ? at(was, slot) : value;
      return { slot, value, was: old === value ? null : old };
    })
    .filter((p) => zeros || p.value > 0);
}

export function pointsLeft(
  slots: readonly string[],
  now: SlotValues | undefined,
  total: number
): number {
  return Math.max(0, total - slots.reduce((sum, s) => sum + at(now, s), 0));
}

/** Points a row has more than there are */
export function pointsOver(
  slots: readonly string[],
  now: SlotValues | undefined,
  total: number
): number {
  return Math.max(0, slots.reduce((sum, s) => sum + at(now, s), 0) - total);
}

/** The slots a change took to zero: the bar no longer shows them */
export function emptiedSlots(
  slots: readonly string[],
  now: SlotValues | undefined,
  was: SlotValues | undefined
): string[] {
  return slots.filter((s) => at(now, s) === 0 && at(was, s) > 0);
}

export function sameValues(
  slots: readonly string[],
  a: SlotValues | undefined,
  b: SlotValues | undefined
): boolean {
  return slots.every((s) => at(a, s) === at(b, s));
}

/** Slots, over all rows, that hold something else than the game does */
export function countChanges(
  slots: readonly string[],
  rows: readonly string[],
  live: Rows,
  draft: Rows
): number {
  let n = 0;
  for (const row of rows) {
    if (!draft[row]) continue;
    for (const s of slots) if (at(draft[row], s) !== at(live[row], s)) n++;
  }
  return n;
}

/**
 * The setup the game really holds now: every slot of every row the same (the
 * one applied last, when two are equal). `isActive` alone won't do: an alias
 * or a typed command changes the limbs and leaves it on.
 */
export function setupInUse(
  slots: readonly string[],
  rows: readonly string[],
  live: Rows,
  setups: readonly Setup[]
): Setup | null {
  if (rows.length === 0) return null;
  const equal = setups.filter((s) =>
    rows.every((row) => sameValues(slots, s.rows[row], live[row]))
  );
  return equal.find((s) => s.isActive) ?? equal[0] ?? null;
}
