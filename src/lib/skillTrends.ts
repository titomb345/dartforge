import type { ImproveCounter, PeriodSkills } from '../types/counter';
import { pastSkills } from './counterPeriods';

/**
 * Is a skill improving faster or slower than before? Its last half hour is held
 * against the rest of its training in the same counter. Improves come by luck,
 * so nothing is said until a change is hard to put down to that: comparing two
 * numbers alone gave arrows that meant nothing.
 */
export interface SkillTrend {
  up: boolean;
  /** Improves in the last `minutes` of training it */
  recent: number;
  minutes: number;
  /** Improves an hour in that time, and before it */
  recentPerHour: number;
  beforePerHour: number;
}

/** What counts as lately, and as enough to hold it against */
const RECENT_MINUTES = 30;
/** A skill without an improve for so long is not being trained */
const REST_MINUTES = 60;
const MIN_IMPROVES = 5;
/** How likely luck alone may make such a difference */
const LUCK = 0.07;

interface Stretch {
  minutes: number;
  skills: Record<string, number>;
}

/** Logarithms of the factorials, as far as they were needed */
const logFactorial = [0];
function logOf(n: number): number {
  for (let i = logFactorial.length; i <= n; i++)
    logFactorial[i] = logFactorial[i - 1] + Math.log(i);
  return logFactorial[n];
}

/** Of `n` improves, how likely `from` to `to` fall in a part of the time this large */
function chance(from: number, to: number, n: number, part: number): number {
  let sum = 0;
  for (let k = from; k <= to; k++)
    sum += Math.exp(
      logOf(n) - logOf(k) - logOf(n - k) + k * Math.log(part) + (n - k) * Math.log(1 - part)
    );
  return sum;
}

/** The time a skill was trained, and where what is still going on begins in it */
function training(all: readonly Stretch[], skill: string, rest: number) {
  const trained: Stretch[] = [];
  let going = 0;
  let last = -1;
  /** Skills that improve along with it: while they do, it is being trained too */
  let along = new Set<string>();
  all.forEach((at, i) => {
    if (!at.skills[skill]) return;
    if (last >= 0 && i - last <= rest) trained.push(...all.slice(last + 1, i));
    else {
      going = trained.length;
      along = new Set();
    }
    trained.push(at);
    for (const other of Object.keys(at.skills)) if (other !== skill) along.add(other);
    last = i;
  });
  if (last < 0 || all.length - 1 - last > rest) return null;
  for (const at of all.slice(last + 1))
    if (Object.entries(at.skills).some(([other, n]) => n > 0 && along.has(other))) trained.push(at);
  return { trained, going };
}

function trendOf(all: readonly Stretch[], skill: string, rest: number): SkillTrend | null {
  const time = training(all, skill, rest);
  if (!time) return null;
  const { trained, going } = time;
  let from = trained.length;
  let minutes = 0;
  let recent = 0;
  while (minutes < RECENT_MINUTES) {
    if (from <= going) return null; // begun too short a time ago
    from--;
    minutes += trained[from].minutes;
    recent += trained[from].skills[skill] ?? 0;
  }
  let earlier = 0;
  let before = 0;
  for (const at of trained.slice(0, from)) {
    earlier += at.minutes;
    before += at.skills[skill] ?? 0;
  }
  const n = recent + before;
  if (earlier < RECENT_MINUTES || n < MIN_IMPROVES) return null;
  const part = minutes / (minutes + earlier);
  const up = chance(recent, n, n, part) <= LUCK;
  if (!up && chance(0, recent, n, part) > LUCK) return null;
  return {
    up,
    recent,
    minutes,
    recentPerHour: (recent / minutes) * 60,
    beforePerHour: (before / earlier) * 60,
  };
}

/** The skills of a counter that go up or down now. `openMinutes`: how long its
 *  running period has lasted. */
export function skillTrends(
  counter: Pick<
    ImproveCounter,
    | 'skills'
    | 'periodSkills'
    | 'recentPeriods'
    | 'recentPeriodSkills'
    | 'recentPeriodMinutes'
    | 'otherPeriods'
    | 'otherPeriodSkills'
  >,
  periodMinutes: number,
  openMinutes: number
): Map<string, SkillTrend> {
  const past: PeriodSkills[] = pastSkills(counter, periodMinutes);
  // Only from where the skills were kept
  const known = past.slice(past.lastIndexOf(null) + 1);
  const all: Stretch[] = known.map((skills) => ({ minutes: periodMinutes, skills: skills ?? {} }));
  if (openMinutes > 0) all.push({ minutes: openMinutes, skills: counter.periodSkills ?? {} });
  const rest = Math.max(1, Math.round(REST_MINUTES / periodMinutes));
  const trends = new Map<string, SkillTrend>();
  for (const skill of Object.keys(counter.skills)) {
    const trend = trendOf(all, skill, rest);
    if (trend) trends.set(skill, trend);
  }
  return trends;
}

/** What the arrow beside a skill means */
export function trendTitle(skill: string, t: SkillTrend): string {
  const rate = (n: number) => (n >= 9.95 ? n.toFixed(0) : n.toFixed(1));
  return `${skill} is ${t.up ? 'speeding up' : 'slowing down'}: ${t.recent} ${t.recent === 1 ? 'imp' : 'imps'} in the last ${t.minutes} minutes of training it.\nThat is ${rate(t.recentPerHour)} an hour, and it was ${rate(t.beforePerHour)} before`;
}
