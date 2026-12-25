import type { ClearedCounts, ImproveCounter } from '../types/counter';

/** Past periods kept per counter: a day's worth of half hours */
export const MAX_RECENT_PERIODS = 500;

/**
 * Close the period of a counter once a full one has passed in its active time.
 * What it held goes to the end of `recentPeriods`; the same object when the
 * period is still open.
 */
export function rollPeriod(
  c: ImproveCounter,
  activeMs: number,
  periodMinutes: number
): ImproveCounter {
  if (c.periodStartActiveMs == null) return c;
  const periodMs = periodMinutes * 60_000;
  const ended = Math.floor((activeMs - c.periodStartActiveMs) / periodMs);
  if (ended < 1) return c;
  const past = pastPeriods(c, periodMinutes);
  const quiet = Array<number>(Math.min(ended - 1, MAX_RECENT_PERIODS)).fill(0);
  return {
    ...c,
    periodStartActiveMs: c.periodStartActiveMs + ended * periodMs,
    impsInCurrentPeriod: 0,
    periodSkills: {},
    recentPeriods: [...past, c.impsInCurrentPeriod, ...quiet].slice(-MAX_RECENT_PERIODS),
    recentPeriodMinutes: periodMinutes,
    otherPeriods: putAside(c, periodMinutes),
  };
}

type Periods = Pick<ImproveCounter, 'recentPeriods' | 'recentPeriodMinutes' | 'otherPeriods'>;

/** The past periods that can stand beside today's: those of another length can't */
export function pastPeriods(c: Periods, periodMinutes: number): number[] {
  const past =
    c.recentPeriodMinutes === periodMinutes ? c.recentPeriods : c.otherPeriods?.[periodMinutes];
  return past ?? [];
}

/** The periods of every length but this one */
function putAside(c: Periods, periodMinutes: number): Periods['otherPeriods'] {
  const { [periodMinutes]: _now, ...others } = c.otherPeriods ?? {};
  if (c.recentPeriodMinutes && c.recentPeriodMinutes !== periodMinutes && c.recentPeriods?.length)
    others[c.recentPeriodMinutes] = c.recentPeriods;
  return Object.keys(others).length > 0 ? others : undefined;
}

/**
 * Periods have another length from now on. An open one that is longer already
 * starts anew: what came in 9 minutes must not stand there as one period of 2.
 */
export function withPeriodLength(
  c: ImproveCounter,
  activeMs: number,
  periodMinutes: number
): ImproveCounter {
  if (c.periodStartActiveMs == null) return c;
  if (activeMs - c.periodStartActiveMs < periodMinutes * 60_000) return c;
  return { ...c, periodStartActiveMs: activeMs, impsInCurrentPeriod: 0, periodSkills: {} };
}

/** What a counter's last period held, when one ended between these two states of it */
export function endedPeriod(before: ImproveCounter | undefined, now: ImproveCounter) {
  if (before?.periodStartActiveMs == null || now.periodStartActiveMs == null) return null;
  if (before.cleared !== now.cleared) return null; // a clearing undone
  // Cleared and started again meanwhile: another count altogether
  if (now.periodStartActiveMs <= before.periodStartActiveMs) return null;
  if (before.recentPeriods === now.recentPeriods) return null;
  const past = now.recentPeriods ?? [];
  return past.length > 0 ? past[past.length - 1] : null;
}

/** The note in the game window at the end of a period */
export function periodNote(c: ImproveCounter, imps: number, activeMs: number): string {
  const perHour = activeMs > 0 ? c.totalImps / (activeMs / 3_600_000) : 0;
  const count = `${imps} ${imps === 1 ? 'imp' : 'imps'}`;
  return `Counter "${c.name}" ${c.recentPeriodMinutes}m: ${count}, ${perHour.toFixed(1)}/hr, ${c.totalImps.toLocaleString('en-US')} total`;
}

/** A skill's count set by hand; 0 takes it off the list. Its share of the
 *  running period stays, but never more than the count. */
export function withCount(c: ImproveCounter, skill: string, count: number): ImproveCounter {
  const was = c.skills[skill] ?? 0;
  const inPeriod = c.periodSkills?.[skill] ?? 0;
  const keep = Math.min(inPeriod, count);
  const { [skill]: _count, ...skills } = c.skills;
  const { [skill]: _period, ...periodSkills } = c.periodSkills ?? {};
  return {
    ...c,
    skills: count > 0 ? { ...c.skills, [skill]: count } : skills,
    totalImps: Math.max(0, c.totalImps + count - was),
    periodSkills: keep > 0 ? { ...c.periodSkills, [skill]: keep } : periodSkills,
    impsInCurrentPeriod: Math.max(0, c.impsInCurrentPeriod + keep - inPeriod),
  };
}

/** What was typed over a count: a new one ("12"), or more or fewer than
 *  `was` ("+2", "-1"). Null: no number. */
export function readCount(text: string, was: number): number | null {
  const m = /^([+-]?)\s*(\d{1,7})$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[2]);
  return Math.max(0, m[1] === '+' ? was + n : m[1] === '-' ? was - n : n);
}

/** So many clearings can be undone, the last one first */
const MAX_UNDO = 3;

function forget(cleared: ClearedCounts | undefined, keep: number): ClearedCounts | undefined {
  if (!cleared || keep === 0) return undefined;
  return { ...cleared, cleared: forget(cleared.cleared, keep - 1) };
}

/** Back to zero, keeping what it held for undoClear. `activeMs`: the time it
 *  has counted. */
export function clearCounts(c: ImproveCounter, activeMs: number): ImproveCounter {
  const { skills, totalImps, startedAt, recentPeriods, recentPeriodMinutes, otherPeriods } = c;
  const { status, autoPaused, periodStartActiveMs, impsInCurrentPeriod, periodSkills } = c;
  return {
    ...c,
    status: 'stopped',
    autoPaused: false,
    skills: {},
    totalImps: 0,
    startedAt: null,
    accumulatedMs: 0,
    lastResumedAt: null,
    periodStartActiveMs: null,
    impsInCurrentPeriod: 0,
    periodSkills: {},
    recentPeriods: [],
    otherPeriods: undefined,
    cleared:
      totalImps > 0
        ? {
            skills,
            totalImps,
            startedAt,
            accumulatedMs: activeMs,
            recentPeriods,
            recentPeriodMinutes,
            otherPeriods,
            status,
            autoPaused,
            periodStartActiveMs,
            impsInCurrentPeriod,
            periodSkills,
            cleared: forget(c.cleared, MAX_UNDO - 1),
          }
        : c.cleared,
  };
}

/**
 * What the last clearing took, together with what was counted since. When
 * nothing was, it goes on where it was: the open period too, and running if it
 * ran (`loggedIn`: else it waits for the login, as after a disconnect).
 */
export function undoClear(c: ImproveCounter, at = Date.now(), loggedIn = true): ImproveCounter {
  const { cleared: old, ...now } = c;
  if (!old) return c;
  if (c.status === 'stopped' && c.totalImps === 0 && c.accumulatedMs === 0) {
    const goesOn = old.status === 'running' || (old.status === 'paused' && old.autoPaused === true);
    return {
      ...now,
      ...old,
      status: goesOn ? (loggedIn ? 'running' : 'paused') : (old.status ?? 'stopped'),
      autoPaused: goesOn && !loggedIn,
      lastResumedAt: goesOn && loggedIn ? at : null,
      periodStartActiveMs: old.periodStartActiveMs ?? null,
      impsInCurrentPeriod: old.impsInCurrentPeriod ?? 0,
      periodSkills: old.periodSkills ?? {},
    };
  }
  const skills = { ...old.skills };
  for (const [skill, n] of Object.entries(c.skills)) skills[skill] = (skills[skill] ?? 0) + n;
  const minutes = c.recentPeriodMinutes ?? old.recentPeriodMinutes;
  const before = minutes ? pastPeriods(old, minutes) : [];
  return {
    ...now,
    cleared: old.cleared,
    skills,
    totalImps: old.totalImps + c.totalImps,
    startedAt: old.startedAt ?? c.startedAt,
    accumulatedMs: old.accumulatedMs + c.accumulatedMs,
    periodStartActiveMs:
      c.periodStartActiveMs === null ? null : old.accumulatedMs + c.periodStartActiveMs,
    recentPeriods: [...before, ...(c.recentPeriods ?? [])].slice(-MAX_RECENT_PERIODS),
    recentPeriodMinutes: minutes,
    otherPeriods: minutes ? { ...putAside(old, minutes), ...c.otherPeriods } : undefined,
  };
}

/** A rate means nothing before this much time was counted: one improve in the
 *  first second would be 3,600 an hour */
const RATE_AFTER_MS = 2 * 60_000;

/** A rate as shown, always about as wide: "0.45", "12.3", "146" */
export function rateText(rate: number, elapsedMs: number, decimals = 1): string {
  if (elapsedMs < RATE_AFTER_MS) return '–';
  return rate.toFixed(rate >= 99.95 ? 0 : rate >= 9.995 ? 1 : decimals);
}

/** The counter shown once this one is gone: the tab after it, else the one before */
export function counterAfter(counters: readonly ImproveCounter[], id: string): string | null {
  const live = counters.filter((c) => !c.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const at = live.findIndex((c) => c.id === id);
  return (live[at + 1] ?? live[at - 1])?.id ?? null;
}

/** The place of a tab behind all others */
export function lastOrder(counters: readonly ImproveCounter[]): number {
  return counters.reduce((max, c) => Math.max(max, (c.order ?? 0) + 1), 0);
}

/**
 * Which tabs fit in `room` pixels, in order, the current one always among
 * them. The rest go behind a "+3" of `moreWidth`.
 */
export function fitTabs(
  widths: readonly number[],
  gap: number,
  moreWidth: number,
  room: number,
  current: number
): number[] {
  const all = widths.map((_, i) => i);
  const width = (tabs: number[]) =>
    tabs.reduce((sum, i) => sum + widths[i], 0) + gap * Math.max(0, tabs.length - 1);
  if (width(all) <= room) return all;
  const shown = current >= 0 ? [current] : [];
  for (const i of all) {
    if (i === current) continue;
    if (width([...shown, i]) + gap + moreWidth > room) break;
    shown.push(i);
  }
  return shown.sort((a, b) => a - b);
}
