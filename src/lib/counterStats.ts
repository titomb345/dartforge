import type { ImproveCounter, PeriodSkills } from '../types/counter';
import { pastEnds, pastPeriods, pastSkills } from './counterPeriods';

/**
 * What the large window of the Counters panel tells from a counter's periods.
 * Nothing here is saved, and none of it changes the counter.
 */
export interface Period {
  imps: number;
  /** null: only the total was kept */
  skills: PeriodSkills;
  minutes: number;
  /** null: when it ended was not kept */
  endsAt: number | null;
}

/** So long without an improve is no training, only counted time */
export const REST_MINUTES = 60;

/** Some periods side by side, `to` not included */
export interface Span {
  from: number;
  to: number;
}

export interface SpanTotals extends Span {
  imps: number;
  minutes: number;
  skills: Record<string, number>;
}

/** The length the bars have: today's, or that of the ones that are kept */
export function barMinutes(c: ImproveCounter, periodMinutes: number): number {
  if (pastPeriods(c, periodMinutes).length > 0) return periodMinutes;
  return (c.recentPeriods?.length ? c.recentPeriodMinutes : undefined) ?? periodMinutes;
}

/** A counter's periods, the running one last. `openMinutes`: how long that one has lasted. */
export function periodsOf(
  c: ImproveCounter,
  minutes: number,
  openMinutes: number,
  now: number
): Period[] {
  const skills = pastSkills(c, minutes);
  const ends = pastEnds(c, minutes);
  const all: Period[] = pastPeriods(c, minutes).map((imps, i) => ({
    imps,
    skills: skills[i],
    minutes,
    endsAt: ends[i] === null ? null : ends[i] * 60_000,
  }));
  if (c.impsInCurrentPeriod > 0 || openMinutes > 0)
    all.push({
      imps: c.impsInCurrentPeriod,
      skills: c.periodSkills ?? null,
      minutes: Math.max(1, openMinutes),
      endsAt: now,
    });
  return all;
}

export function totalsOf(periods: readonly Period[], { from, to }: Span): SpanTotals {
  const all: SpanTotals = { from, to, imps: 0, minutes: 0, skills: {} };
  for (const p of periods.slice(from, to)) {
    all.imps += p.imps;
    all.minutes += p.minutes;
    for (const [skill, n] of Object.entries(p.skills ?? {}))
      if (n > 0) all.skills[skill] = (all.skills[skill] ?? 0) + n;
  }
  return all;
}

/** Did the counter stand still for a rest before this period (paused for the night, say)? */
export function restBefore(periods: readonly Period[], i: number): boolean {
  const [before, at] = [periods[i - 1]?.endsAt, periods[i]?.endsAt];
  if (!before || !at) return false;
  return at - before >= (periods[i].minutes + REST_MINUTES) * 60_000;
}

/** The parts in which `is` holds, a pause shorter than a rest included */
export function partsWhere(
  periods: readonly Period[],
  within: Span,
  is: (p: Period) => boolean
): Span[] {
  const parts: Span[] = [];
  let pause = 0;
  for (let i = within.from; i < within.to; i++) {
    if (i > within.from && restBefore(periods, i)) pause = REST_MINUTES;
    if (is(periods[i])) {
      const last = parts[parts.length - 1];
      if (last && pause < REST_MINUTES) last.to = i + 1;
      else parts.push({ from: i, to: i + 1 });
      pause = 0;
    } else pause += periods[i].minutes;
  }
  return parts;
}

/** The stretches of training: from an improve to the last one before a rest */
export function stretchesOf(periods: readonly Period[], within?: Span): SpanTotals[] {
  const all = within ?? { from: 0, to: periods.length };
  return partsWhere(periods, all, (p) => p.imps > 0).map((part) => totalsOf(periods, part));
}

export const perHour = (imps: number, minutes: number) => (minutes > 0 ? (imps / minutes) * 60 : 0);

export interface SkillTotals {
  skill: string;
  imps: number;
  /** How long it was trained */
  minutes: number;
  /** null: too little to say */
  perHour: number | null;
  /** The longest time between two improves while it was trained */
  longestWait: number;
}

/** A rate from less says nothing */
const RATE_MINUTES = 30;
const RATE_IMPS = 3;

/** Each skill in a part of the counter, the most improves first */
export function skillTotals(periods: readonly Period[], within: Span): SkillTotals[] {
  const { skills } = totalsOf(periods, within);
  return Object.entries(skills)
    .map(([skill, imps]) => {
      const has = (p: Period) => (p.skills?.[skill] ?? 0) > 0;
      let minutes = 0;
      let longestWait = 0;
      for (const part of partsWhere(periods, within, has)) {
        let wait = 0;
        for (const p of periods.slice(part.from, part.to)) {
          minutes += p.minutes;
          wait = has(p) ? 0 : wait + p.minutes;
          longestWait = Math.max(longestWait, wait);
        }
      }
      const enough = minutes >= RATE_MINUTES && imps >= RATE_IMPS;
      return { skill, imps, minutes, perHour: enough ? perHour(imps, minutes) : null, longestWait };
    })
    .sort((a, b) => b.imps - a.imps || a.skill.localeCompare(b.skill));
}

export interface Bar extends SpanTotals {
  /** The stretch it belongs to: a gap is left between two */
  group: number;
}

/** Bars of `per` periods each, none of them across a rest */
export function barsOf(periods: readonly Period[], groups: readonly Span[], per: number): Bar[] {
  return groups.flatMap((group, g) => {
    const bars: Bar[] = [];
    for (let from = group.from; from < group.to; from += per)
      bars.push({
        ...totalsOf(periods, { from, to: Math.min(group.to, from + per) }),
        group: g,
      });
    return bars;
  });
}

const PER_BAR = [1, 2, 3, 6, 12, 18, 24, 36, 72, 144, 288, 576];

/** How many periods a bar must hold for all of them to fit `room` pixels */
export function periodsPerBar(
  groups: readonly Span[],
  room: number,
  barWidth: number,
  gap: number
): number {
  const width = (per: number) =>
    groups.reduce((sum, g) => sum + Math.ceil((g.to - g.from) / per) * barWidth, 0) +
    gap * Math.max(0, groups.length - 1);
  return PER_BAR.find((per) => width(per) <= room) ?? PER_BAR[PER_BAR.length - 1];
}

/** The hour with the most improves; null when less than one was counted */
export function bestHour(periods: readonly Period[], within: Span): SpanTotals | null {
  let best: SpanTotals | null = null;
  let from = within.from;
  let minutes = 0;
  let imps = 0;
  for (let i = within.from; i < within.to; i++) {
    minutes += periods[i].minutes;
    imps += periods[i].imps;
    while (minutes - periods[from].minutes >= 60) {
      minutes -= periods[from].minutes;
      imps -= periods[from].imps;
      from++;
    }
    if (minutes >= 60 && imps > 0 && (!best || imps > best.imps))
      best = { from, to: i + 1, imps, minutes, skills: {} };
  }
  return best && totalsOf(periods, best);
}

export interface HourOfStretch {
  /** 1 is the first */
  hour: number;
  imps: number;
  minutes: number;
  /** Stretches that lasted into it */
  stretches: number;
}

/** Shorter stretches say nothing about how the pace holds */
const LONG_STRETCH = 120;

/** The first hour of the long stretches, the second and so on */
export function hoursOfStretches(
  periods: readonly Period[],
  stretches: readonly SpanTotals[]
): HourOfStretch[] {
  const hours: HourOfStretch[] = [];
  for (const s of stretches) {
    if (s.minutes < LONG_STRETCH) continue;
    let at = 0;
    let last = -1;
    for (const p of periods.slice(s.from, s.to)) {
      const h = Math.floor(at / 60);
      hours[h] ??= { hour: h + 1, imps: 0, minutes: 0, stretches: 0 };
      hours[h].imps += p.imps;
      hours[h].minutes += p.minutes;
      if (h !== last) hours[h].stretches++;
      last = h;
      at += p.minutes;
    }
  }
  return hours;
}

/** How likely luck alone puts so few, or so many, of `n` improves in a part of the time */
export function luck(got: number, n: number, part: number): number {
  let log = n * Math.log(1 - part);
  let upTo = 0;
  let at = 0;
  for (let k = 0; k <= got; k++) {
    at = Math.exp(log);
    upTo += at;
    log += Math.log((n - k) / (k + 1)) + Math.log(part / (1 - part));
  }
  return Math.min(1, upTo, 1 - upTo + at);
}

/** What changes with luck is only told when luck is this unlikely */
const UNLIKELY = 0.03;

/** Two skills that come in the same periods */
export interface Pair {
  /** The one that seldom comes alone */
  skill: string;
  other: string;
  /** Periods with both, and with `skill` */
  both: number;
  of: number;
}

/** The closest pair among skills of many periods, in training time */
export function closestPair(
  periods: readonly Period[],
  stretches: readonly SpanTotals[]
): Pair | null {
  const seen = new Map<string, number>();
  const both = new Map<string, number>();
  let trained = 0;
  for (const s of stretches)
    for (const p of periods.slice(s.from, s.to)) {
      trained++;
      const skills = Object.keys(p.skills ?? {}).filter((k) => p.skills![k] > 0);
      for (const a of skills) {
        seen.set(a, (seen.get(a) ?? 0) + 1);
        for (const b of skills)
          if (a !== b) both.set(`${a}\n${b}`, (both.get(`${a}\n${b}`) ?? 0) + 1);
      }
    }
  let best: (Pair & { share: number }) | null = null;
  for (const [key, n] of both) {
    const [skill, other] = key.split('\n');
    const of = seen.get(skill)!;
    const usual = seen.get(other)! / trained;
    const share = n / of;
    if (of < 10 || share < 0.5 || usual >= 1 || luck(n, of, usual) > UNLIKELY || share < usual)
      continue;
    if (!best || share > best.share) best = { skill, other, both: n, of, share };
  }
  return best && { skill: best.skill, other: best.other, both: best.both, of: best.of };
}

/** Does the pace drop, or rise, after the first hour of a long stretch? */
export function paceAfterFirstHour(
  hours: readonly HourOfStretch[]
): { first: number; later: number } | null {
  // (One or two may have held different training in their hours)
  if (hours.length < 2 || hours[0].stretches < 3) return null;
  const [first, ...rest] = hours;
  // A stretch begins with an improve, whatever the pace: that one tells nothing
  const imps = Math.max(0, first.imps - first.stretches);
  const later = rest.reduce((sum, h) => sum + h.imps, 0);
  const minutes = rest.reduce((sum, h) => sum + h.minutes, 0);
  const part = first.minutes / (first.minutes + minutes);
  if (imps + later < 10 || luck(imps, imps + later, part) > UNLIKELY) return null;
  return { first: perHour(imps, first.minutes), later: perHour(later, minutes) };
}

/** The next round number of improves */
export function nextRound(imps: number): number {
  const step = imps < 100 ? 50 : imps < 1000 ? 250 : imps < 5000 ? 500 : 1000;
  return (Math.floor(imps / step) + 1) * step;
}
