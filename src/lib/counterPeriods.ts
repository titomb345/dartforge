import type { ImproveCounter } from '../types/counter';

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
  const past = c.recentPeriodMinutes === periodMinutes ? (c.recentPeriods ?? []) : [];
  const quiet = Array<number>(Math.min(ended - 1, MAX_RECENT_PERIODS)).fill(0);
  return {
    ...c,
    periodStartActiveMs: c.periodStartActiveMs + ended * periodMs,
    impsInCurrentPeriod: 0,
    periodSkills: {},
    recentPeriods: [...past, c.impsInCurrentPeriod, ...quiet].slice(-MAX_RECENT_PERIODS),
    recentPeriodMinutes: periodMinutes,
  };
}

/** The past periods that can stand beside today's: those of another length can't */
export function pastPeriods(c: ImproveCounter, periodMinutes: number): number[] {
  return c.recentPeriodMinutes === periodMinutes ? (c.recentPeriods ?? []) : [];
}

/** What a counter's last period held, when one ended between these two states of it */
export function endedPeriod(before: ImproveCounter | undefined, now: ImproveCounter) {
  if (before?.periodStartActiveMs == null || now.periodStartActiveMs == null) return null;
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

/** Back to zero, keeping what it held for undoClear. `activeMs`: the time it
 *  has counted. Cleared twice, the empty one keeps what the first took. */
export function clearCounts(c: ImproveCounter, activeMs: number): ImproveCounter {
  const { skills, totalImps, startedAt, recentPeriods, recentPeriodMinutes } = c;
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
    cleared:
      totalImps > 0
        ? {
            skills,
            totalImps,
            startedAt,
            accumulatedMs: activeMs,
            recentPeriods,
            recentPeriodMinutes,
          }
        : c.cleared,
  };
}

/** What the last clearing took, together with what was counted since */
export function undoClear(c: ImproveCounter): ImproveCounter {
  const { cleared: old, ...now } = c;
  if (!old) return c;
  const skills = { ...old.skills };
  for (const [skill, n] of Object.entries(c.skills)) skills[skill] = (skills[skill] ?? 0) + n;
  const minutes = c.recentPeriodMinutes ?? old.recentPeriodMinutes;
  const before = old.recentPeriodMinutes === minutes ? (old.recentPeriods ?? []) : [];
  return {
    ...now,
    skills,
    totalImps: old.totalImps + c.totalImps,
    startedAt: old.startedAt ?? c.startedAt,
    accumulatedMs: old.accumulatedMs + c.accumulatedMs,
    periodStartActiveMs:
      c.periodStartActiveMs === null ? null : old.accumulatedMs + c.periodStartActiveMs,
    recentPeriods: [...before, ...(c.recentPeriods ?? [])].slice(-MAX_RECENT_PERIODS),
    recentPeriodMinutes: minutes,
  };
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
