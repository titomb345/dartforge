import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** A new value for a slot: a number typed, or a step up or down */
export type SlotChange = { to: number } | { by: number };

const same = <A extends object>(a: A, b: A | undefined): boolean =>
  !!b && (Object.keys(a) as (keyof A)[]).every((k) => a[k] === b[k]);

/**
 * Allocations changed in the panel but not sent to the game yet, by row (a
 * limb). What the game holds stays apart from them: a row that comes back to
 * it is no change, and its other rows can move underneath.
 */
export function useAllocDraft<S extends string, A extends Record<S, number>>(
  live: Record<string, A>,
  update: (alloc: A, slot: S, value: number) => A,
  empty: A
) {
  const [draft, setDraft] = useState<Record<string, A>>({});
  // (Read and written right away: two clicks can come before a render)
  const draftRef = useRef(draft);
  const liveRef = useRef(live);
  liveRef.current = live;

  const put = useCallback(
    (next: Record<string, A>) => {
      const kept = Object.fromEntries(
        Object.entries(next).filter(([row, a]) => !same(a, liveRef.current[row] ?? empty))
      );
      const old = draftRef.current;
      const rows = Object.keys(kept);
      if (rows.length === Object.keys(old).length && rows.every((r) => kept[r] === old[r])) return;
      draftRef.current = kept;
      setDraft(kept);
    },
    [empty]
  );

  // The game now holds what was typed here: no longer a change
  useEffect(() => put(draftRef.current), [live, put]);

  const edit = useCallback(
    (rows: string[], slot: S, change: SlotChange) => {
      const next = { ...draftRef.current };
      for (const row of rows) {
        const now = next[row] ?? liveRef.current[row] ?? empty;
        next[row] = update(now, slot, 'to' in change ? change.to : now[slot] + change.by);
      }
      put(next);
    },
    [put, update, empty]
  );

  const undo = useCallback(() => put({}), [put]);

  /** Forget a row's change once `sent` is in the game (not one made since) */
  const sent = useCallback(
    (row: string, alloc: A) => {
      if (draftRef.current[row] !== alloc) return;
      const { [row]: _, ...rest } = draftRef.current;
      put(rest);
    },
    [put]
  );

  return useMemo(
    () => ({ draft, get: () => draftRef.current, edit, load: put, undo, sent }),
    [draft, edit, put, undo, sent]
  );
}
