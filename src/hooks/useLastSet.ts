import { useCallback, useMemo, useRef, useState } from 'react';

/** Commands from outside the panel this close together are one change (an alias
 *  sets every limb with a line of its own) */
const ONE_CHANGE_MS = 2000;
/** Changes kept: the game may refuse the last one, and the one before counts again */
const KEPT = 5;

type Rows<A> = Readonly<Record<string, A>>;

/** The numbers a set wrote into a profile */
export interface SavedWith<A> {
  id: string;
  before: Rows<A>;
  after: Rows<A>;
}

/**
 * One change of allocations: a press of a button in the panel with all it
 * sends, or commands from elsewhere that came together.
 */
export interface SetChange<A> {
  /** What the game held, of the rows that were set */
  before: Record<string, A>;
  /** The profile that was in use */
  active: string | null;
  /** The one in use once it is set, where the change says so */
  then?: string | null;
  saved: SavedWith<A>[];
  /** From the panel: nothing else is part of it */
  own: boolean;
  at: number;
}

/** A command that waits for an action to end */
interface Waiting<A> {
  cmd: string;
  change: SetChange<A>;
  /** What the row held, when it was taken as set already */
  before?: A;
}

export const sameNumbers = <A extends object>(a: A | undefined, b: A | undefined): boolean =>
  !!a && !!b && (Object.keys(a) as (keyof A)[]).every((k) => a[k] === b[k]);

/** These rows are in `b` with the same numbers (it can have others: a limb seen since) */
const holds = <A extends object>(a: Rows<A>, b: Rows<A>): boolean =>
  Object.entries(a).every(([row, x]) => sameNumbers(x, b[row]));

const differing = <A extends object>(before: Rows<A> | undefined, now: Rows<A>) =>
  Object.entries(before ?? {}).filter(([row, a]) => !sameNumbers(a, now[row]));

/** A profile's rows with what a set wrote into them taken out again */
export function withoutSet<A extends object>(now: Rows<A>, set: SavedWith<A>): Rows<A> | null {
  if (!holds(set.after, now)) return null; // changed since: it keeps that
  const others = Object.entries(now).filter(([row]) => !(row in set.after));
  return { ...Object.fromEntries(others), ...set.before };
}

/**
 * The last changes of allocations, to put the last one back with one click: in
 * the game, in the profile it was saved in, and which profile was in use.
 * Putting it back is a change like any other, so doing it again brings the
 * newer numbers back.
 */
export function useLastSet<A extends object>(live: Rows<A>) {
  const [last, setLast] = useState<Rows<A> | null>(null);
  const changes = useRef<SetChange<A>[]>([]);
  const waiting = useRef<Waiting<A>[]>([]);
  /** The change whose command is on its way out now */
  const sending = useRef<SetChange<A> | null>(null);

  const top = useCallback(
    () => changes.current[changes.current.length - 1] as SetChange<A> | undefined,
    []
  );
  const show = useCallback(() => setLast({ ...top()?.before }), [top]);

  const start = useCallback(
    (active: string | null, then?: string | null): SetChange<A> => ({
      before: {},
      active,
      then,
      saved: [],
      own: true,
      at: Date.now(),
    }),
    []
  );
  /** The change a command from outside the panel is part of */
  const outside = useCallback(
    (active: string | null): SetChange<A> => {
      const old = top();
      return old && !old.own && Date.now() - old.at < ONE_CHANGE_MS
        ? old
        : { ...start(active), own: false };
    },
    [start, top]
  );

  /** A set goes out for `row`. `before` undefined: not known what it held */
  const note = useCallback(
    (change: SetChange<A>, row: string, before: A | undefined, after: A) => {
      if (!before || sameNumbers(before, after)) return;
      change.at = Date.now();
      if (!(row in change.before)) change.before[row] = before;
      if (top() !== change)
        changes.current = [...changes.current.filter((c) => c !== change), change].slice(-KEPT);
      show();
    },
    [show, top]
  );

  /** The numbers of a change went into a profile too */
  const save = useCallback((change: SetChange<A>, set: SavedWith<A>) => {
    const old = change.saved.find((s) => s.id === set.id);
    // (As long as it is all one change: something else may have been saved between)
    const goesOn = old && holds(old.after, set.before);
    change.saved = [
      ...change.saved.filter((s) => s !== old),
      goesOn ? { ...set, before: old.before } : set,
    ];
  }, []);

  /** What `send` does goes to this change; it answers whether that went out by now */
  const during = useCallback(
    async (
      change: SetChange<A>,
      cmd: string,
      send: (cmd: string) => Promise<boolean>,
      before?: A
    ): Promise<boolean> => {
      sending.current = change;
      try {
        const isOut = await send(cmd);
        if (!isOut) waiting.current.push({ cmd, change, before });
        return isOut;
      } finally {
        if (sending.current === change) sending.current = null;
      }
    },
    []
  );

  /** A command goes out: the change it is part of, if that is known */
  const goesOut = useCallback((cmd: string): { change: SetChange<A> | null; before?: A } => {
    const i = waiting.current.findIndex((w) => w.cmd === cmd);
    if (i < 0) return { change: sending.current };
    const found = waiting.current[i];
    waiting.current = waiting.current.slice(i + 1); // in turn: those before it were dropped
    return found;
  }, []);
  const dropped = useCallback((cmds: readonly string[]) => {
    waiting.current = waiting.current.filter((w) => !cmds.includes(w.cmd));
  }, []);

  /** The game refused a set of a change: the row holds `before` again */
  const refused = useCallback(
    (change: SetChange<A>, row: string, before: A): 'all' | 'part' => {
      if (sameNumbers(change.before[row], before)) delete change.before[row];
      const isAll = Object.keys(change.before).length === 0;
      if (isAll) changes.current = changes.current.filter((c) => c !== change);
      show();
      return isAll ? 'all' : 'part';
    },
    [show]
  );

  const isWaiting = useCallback(() => waiting.current.length > 0, []);
  const forget = useCallback(() => {
    changes.current = [];
    waiting.current = [];
    setLast(null);
  }, []);
  const getLast = useCallback(() => top() ?? null, [top]);

  const canPutBack = differing(last ?? undefined, live).length > 0;
  return useMemo(
    () => ({
      canPutBack,
      last: getLast,
      start,
      outside,
      note,
      save,
      during,
      goesOut,
      dropped,
      refused,
      isWaiting,
      forget,
    }),
    [
      canPutBack,
      getLast,
      start,
      outside,
      note,
      save,
      during,
      goesOut,
      dropped,
      refused,
      isWaiting,
      forget,
    ]
  );
}

/** The rows to put back, with their numbers */
export const rowsBack = <A extends object>(change: SetChange<A> | null, live: Rows<A>) =>
  differing(change?.before, live);
