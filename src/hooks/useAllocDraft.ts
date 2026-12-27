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
  /** The profile the changes were loaded from; as long as there are any */
  const [from, setFrom] = useState<string | null>(null);
  const fromRef = useRef(from);

  /** Rows that are a whole set of numbers, not the game's with a slot changed */
  const wholeRef = useRef(new Set<string>());

  const put = useCallback(
    (next: Record<string, A>, source = fromRef.current) => {
      const kept = Object.fromEntries(
        Object.entries(next).filter(([row, a]) => !same(a, liveRef.current[row] ?? empty))
      );
      const old = draftRef.current;
      const rows = Object.keys(kept);
      for (const row of wholeRef.current) if (!kept[row]) wholeRef.current.delete(row);
      fromRef.current = rows.length > 0 ? source : null;
      setFrom(fromRef.current);
      if (rows.length === Object.keys(old).length && rows.every((r) => kept[r] === old[r])) return;
      draftRef.current = kept;
      setDraft(kept);
    },
    [empty]
  );

  // The game now holds what was typed here: no longer a change. A slot that was
  // not changed here goes with the game: a set from elsewhere (an alias) must
  // not be undone by the change of another slot that waits
  const oldLiveRef = useRef(live);
  useEffect(() => {
    const old = oldLiveRef.current;
    oldLiveRef.current = live;
    const next = { ...draftRef.current };
    for (const [row, a] of Object.entries(next)) {
      const [was, now] = [old[row], live[row]];
      if (!was || !now || same(was, now) || wholeRef.current.has(row)) continue;
      const follow = (Object.keys(a) as S[]).filter((s) => a[s] === was[s] && a[s] !== now[s]);
      if (follow.length > 0)
        next[row] = { ...a, ...Object.fromEntries(follow.map((s) => [s, now[s]])) };
    }
    put(next);
  }, [live, put]);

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
  const load = useCallback(
    (rows: Record<string, A>, source: string) => {
      wholeRef.current = new Set(Object.keys(rows));
      put(rows, source);
    },
    [put]
  );
  /** A row takes these numbers (of that profile), or none: what the game holds */
  const setRow = useCallback(
    (row: string, alloc: A | null, source?: string | null) => {
      const { [row]: _, ...rest } = draftRef.current;
      if (alloc) wholeRef.current.add(row);
      put(alloc ? { ...rest, [row]: alloc } : rest, source ?? fromRef.current);
    },
    [put]
  );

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
    () => ({
      draft,
      from,
      get: () => draftRef.current,
      getFrom: () => fromRef.current,
      edit,
      load,
      setRow,
      undo,
      sent,
    }),
    [draft, from, edit, load, setRow, undo, sent]
  );
}
