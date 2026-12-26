import { useCallback, useRef, useState } from 'react';

/** Sets that go out this close together are one change ("Set all" is a set for
 *  every limb) */
const ONE_CHANGE_MS = 2000;

const same = <A extends object>(a: A, b: A | undefined): boolean =>
  !!b && (Object.keys(a) as (keyof A)[]).every((k) => a[k] === b[k]);

const differing = <A extends object>(
  before: Record<string, A> | undefined,
  now: Record<string, A>
) => Object.entries(before ?? {}).filter(([row, a]) => !same(a, now[row]));

/**
 * What the game held before the last change of allocations, by row (a limb),
 * to put it back with one click. Putting it back is a change like any other,
 * so doing it again brings the newer numbers back.
 */
export function useLastSet<A extends object>(live: Record<string, A>) {
  const [last, setLast] = useState<{ before: Record<string, A>; at: number } | null>(null);
  const lastRef = useRef(last);
  const liveRef = useRef(live);
  liveRef.current = live;

  const put = useCallback((next: typeof last) => {
    lastRef.current = next;
    setLast(next);
  }, []);

  /** A set goes out for `row`. `before` undefined: not known what it held */
  const note = useCallback(
    (row: string, before: A | undefined, after: A) => {
      if (!before || same(before, after)) return;
      const now = Date.now();
      const old = lastRef.current;
      const kept = old && now - old.at < ONE_CHANGE_MS ? old.before : {};
      put({ before: { [row]: before, ...kept }, at: now });
    },
    [put]
  );
  const forget = useCallback(() => put(null), [put]);

  /** The rows to put back, with their numbers */
  const get = useCallback(() => differing(lastRef.current?.before, liveRef.current), []);
  const canPutBack = differing(last?.before, live).length > 0;
  return { canPutBack, get, note, forget };
}
