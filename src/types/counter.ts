export type CounterStatus = 'stopped' | 'running' | 'paused';

/** What clearing a counter takes away */
export type ClearedCounts = Pick<
  ImproveCounter,
  | 'skills'
  | 'totalImps'
  | 'startedAt'
  | 'accumulatedMs'
  | 'recentPeriods'
  | 'recentPeriodMinutes'
  | 'otherPeriods'
> &
  // (Left out by versions before 2.0)
  Partial<
    Pick<
      ImproveCounter,
      | 'status'
      | 'autoPaused'
      | 'periodStartActiveMs'
      | 'impsInCurrentPeriod'
      | 'periodSkills'
      // What a clearing before this one took
      | 'cleared'
    >
  >;

export interface ImproveCounter {
  id: string;
  name: string;
  status: CounterStatus;
  skills: Record<string, number>;
  totalImps: number;

  /** ISO timestamp when counter was first started (metadata only) */
  startedAt: string | null;
  /** Frozen elapsed ms — updated on pause, stop, and periodic save */
  accumulatedMs: number;
  /** Epoch ms when counter was last started/resumed (null when not running) */
  lastResumedAt: number | null;

  /**
   * Active elapsed-ms mark at which the current period window began. Measured
   * in the same active-time domain as `accumulatedMs` (NOT wall-clock), so the
   * period freezes whenever the counter isn't running — pausing, sleeping, or
   * closing the app never advances it. `null` when there is no live period.
   */
  periodStartActiveMs: number | null;
  /** Imps counted since the current period began */
  impsInCurrentPeriod: number;
  /** The same by skill */
  periodSkills?: Record<string, number>;
  /** Imps of the periods before it, oldest first */
  recentPeriods?: number[];
  /** How long those were */
  recentPeriodMinutes?: number;
  /** Those of other lengths, by their minutes: for when the length is set back */
  otherPeriods?: Record<string, number[]>;
  /** What it held when it was last cleared (undoClear) */
  cleared?: ClearedCounts;
  /** Write a note in the game window at the end of each period */
  notePeriods?: boolean;
  /**
   * Paused by a disconnect (or by loading while logged out) rather than by
   * hand. Such a counter picks itself back up on the next login; a counter
   * you paused yourself stays paused.
   */
  autoPaused?: boolean;
  /** Whether the counter is archived (hidden from main view) */
  archived?: boolean;
  /** Display order for drag-and-drop reordering (lower = first) */
  order?: number;
}

export interface CounterStore {
  counters: ImproveCounter[];
  activeCounterId: string | null;
  periodLengthMinutes: number;
}
