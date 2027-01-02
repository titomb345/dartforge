import { luck, partsWhere, type Period } from './counterStats';
import { getSkillCategory } from './skillCategories';

/**
 * Which allocations the player had when, and how fast each skill improved with
 * them. Players go back and forth between a few setups, so it is all of the time
 * with one that is held against all of the time with another.
 */
export type SetupRows = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** What was set from `at` on */
export interface Setup {
  at: number;
  rows: SetupRows;
  /** The profile with these numbers */
  name?: string;
}

/** Combat and magic are followed side by side */
export type SetupKind = 'combat' | 'magic';
export const SETUP_KINDS: readonly SetupKind[] = ['combat', 'magic'];
export type SetupLog = Readonly<Record<SetupKind, readonly Setup[]>>;
export const NO_SETUPS: SetupLog = { combat: [], magic: [] };

const KEPT = 1500;
/** Points a slot may move and it is the same setup still: many players take one
 *  away each time a skill has grown */
const SAME_POINTS: Record<SetupKind, number> = { combat: 15, magic: 5 };

function furthest(a: SetupRows, b: SetupRows): number {
  let most = 0;
  for (const row of Object.keys(a))
    for (const slot of Object.keys(a[row]))
      // (A limb seen for the first time is no change)
      if (b[row]) most = Math.max(most, Math.abs(a[row][slot] - (b[row][slot] ?? 0)));
  return most;
}

/** The log with what is set now; the same one when nothing changed */
export function withSetup(log: readonly Setup[], now: Setup): readonly Setup[] {
  const last = log[log.length - 1];
  if (Object.keys(now.rows).length === 0) return log;
  if (last && furthest(now.rows, last.rows) === 0) {
    const knowsMore = Object.keys(now.rows).some((row) => !last.rows[row]);
    return knowsMore
      ? [...log.slice(0, -1), { ...last, rows: { ...last.rows, ...now.rows } }]
      : log;
  }
  return [...log, now].slice(-KEPT);
}

/** What a file held */
export function readSetups(saved: unknown): Setup[] {
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (s): s is Setup => typeof s?.at === 'number' && typeof s.rows === 'object' && s.rows !== null
  );
}

/** A time with one setup, small steps included */
export interface Era {
  kind: SetupKind;
  at: number;
  /** Infinity: still set */
  until: number;
  /** As it was at first, and in the end */
  rows: SetupRows;
  last: SetupRows;
  name?: string;
  /** Eras with the same number had the same setup */
  setup: number;
}

/** Shorter ones were passed through, or tried and taken back */
const SHORTEST_MS = 3 * 60_000;

export function erasOf(kind: SetupKind, log: readonly Setup[]): Era[] {
  const near = (a: SetupRows, b: SetupRows) => furthest(a, b) <= SAME_POINTS[kind];
  const eras: Era[] = [];
  const setups: SetupRows[] = [];
  log.forEach((s, i) => {
    const until = log[i + 1]?.at ?? Infinity;
    const open = eras[eras.length - 1];
    if (open && near(s.rows, open.rows)) {
      open.until = until;
      open.last = s.rows;
      open.name = s.name ?? open.name;
      return;
    }
    if (until - s.at < SHORTEST_MS) {
      if (open) open.until = until;
      return;
    }
    let setup = setups.findIndex((rows) => near(s.rows, rows));
    if (setup < 0) setup = setups.push(s.rows) - 1;
    eras.push({ kind, at: s.at, until, rows: s.rows, last: s.rows, name: s.name, setup });
  });
  return eras;
}

/* ---- Side by side ------------------------------------------------------ */

const REST_MINUTES = 60;
/** A rate from less says nothing */
const RATE_MINUTES = 30;
const MIN_IMPROVES = 6;
/** Luck alone may speak up once in so many comparisons, all skills together */
const UNLIKELY = 0.05;

/** Combat allocations do nothing for a spell, and the other way round */
const belongs = (kind: SetupKind, skill: string) =>
  getSkillCategory(skill).some((c) => (kind === 'combat' ? c === 'combat' : c === 'spells' || c === 'magic')); // prettier-ignore

/**
 * The periods in which a skill was trained: between its improves, and after the
 * last one for as long as the skills that came with it go on. (Without that, a
 * setup that ends its improves would look as good as the one before.)
 */
export function trainedIn(periods: readonly Period[], skill: string, beside: ReadonlySet<string>) {
  const has = (p: Period) => (p.skills?.[skill] ?? 0) > 0;
  const parts = partsWhere(periods, { from: 0, to: periods.length }, has);
  return parts.flatMap(({ from, to }, k) => {
    const seen = new Map<string, number>();
    for (const p of periods.slice(from, to))
      for (const other of Object.keys(p.skills ?? {}))
        if (other !== skill && beside.has(other)) seen.set(other, (seen.get(other) ?? 0) + 1);
    const along = [...seen].filter(([, n]) => n >= 2).map(([other]) => other);
    let end = to;
    let pause = 0;
    const next = parts[k + 1]?.from ?? periods.length;
    for (let i = to; i < next && pause < REST_MINUTES; i++) {
      if (along.some((other) => (periods[i].skills?.[other] ?? 0) > 0)) {
        end = i + 1;
        pause = 0;
      } else pause += periods[i].minutes;
    }
    return Array.from({ length: end - from }, (_, i) => from + i);
  });
}

export interface Trained {
  imps: number;
  minutes: number;
}
const NONE: Trained = { imps: 0, minutes: 0 };

/** null: too little to say */
export const hourly = (x: Trained | undefined): number | null =>
  x && x.minutes >= RATE_MINUTES ? (x.imps / x.minutes) * 60 : null;

/** A setup with all that was trained with it */
export interface SetupUse {
  kind: SetupKind;
  setup: number;
  name?: string;
  /** As it was last */
  rows: SetupRows;
  /** When it was last set, and whether it is now */
  at: number;
  isNow: boolean;
  /** Training of any skill it can matter for */
  minutes: number;
  skills: ReadonlyMap<string, Trained>;
}

/** The setup each period had; -1 where it changed, or was not known */
export function setupsAlong(periods: readonly Period[], eras: readonly Era[]): number[] {
  // Both are in the order of time, so the eras that were over before one
  // period need no look for the next
  let first = 0;
  let last = -Infinity;
  return periods.map(({ endsAt, minutes }) => {
    if (endsAt === null) return -1;
    const begins = endsAt - minutes * 60_000;
    if (endsAt < last) first = 0;
    last = endsAt;
    while (first < eras.length && eras[first].until < endsAt - 60_000) first++;
    const era = eras[first];
    return era && era.at <= begins + 60_000 ? era.setup : -1;
  });
}

/** The setups that something was trained with, the one used last first */
export function setupsUsed(periods: readonly Period[], eras: readonly Era[]): SetupUse[] {
  if (eras.length === 0) return [];
  const { kind } = eras[0];
  const along = setupsAlong(periods, eras);
  const all = new Set(periods.flatMap((p) => Object.keys(p.skills ?? {})));
  const beside = new Set([...all].filter((skill) => belongs(kind, skill)));
  const uses = new Map<number, Map<string, Trained>>();
  const busy = new Map<number, Set<number>>();
  for (const skill of beside)
    for (const i of trainedIn(periods, skill, beside)) {
      const setup = along[i];
      if (setup < 0) continue;
      const skills = uses.get(setup) ?? new Map<string, Trained>();
      const sum = skills.get(skill) ?? NONE;
      skills.set(skill, {
        imps: sum.imps + (periods[i].skills?.[skill] ?? 0),
        minutes: sum.minutes + periods[i].minutes,
      });
      uses.set(setup, skills);
      busy.set(setup, (busy.get(setup) ?? new Set()).add(i));
    }
  const now = eras[eras.length - 1];
  return [...uses]
    .map(([setup, skills]): SetupUse => {
      const mine = eras.filter((e) => e.setup === setup);
      const last = mine[mine.length - 1];
      const minutes = [...busy.get(setup)!].reduce((sum, i) => sum + periods[i].minutes, 0);
      const name = [...mine].reverse().find((e) => e.name)?.name;
      const isNow = now.setup === setup;
      return { kind, setup, name, rows: last.last, at: last.at, isNow, minutes, skills };
    })
    .filter((u) => u.minutes >= RATE_MINUTES)
    .sort((a, b) => b.at - a.at);
}

/** Both have enough to be compared, and the difference is hardly luck */
function differs(a: Trained, b: Trained, comparisons: number): boolean {
  const n = a.imps + b.imps;
  if (hourly(a) === null || hourly(b) === null || n < MIN_IMPROVES) return false;
  return luck(a.imps, n, a.minutes / (a.minutes + b.minutes)) <= UNLIKELY / 2 / comparisons;
}

/** Skills with a setup that is better than all the others together */
export function bestSetups(uses: readonly SetupUse[]): Map<string, number> {
  const skills = [...new Set(uses.flatMap((u) => [...u.skills.keys()]))];
  const best = new Map<string, number>();
  for (const skill of skills) {
    const own = uses.filter((u) => hourly(u.skills.get(skill)) !== null);
    if (own.length < 2) continue;
    const top = own.reduce((a, b) => (hourly(b.skills.get(skill))! > hourly(a.skills.get(skill))! ? b : a)); // prettier-ignore
    const rest = own
      .filter((u) => u !== top)
      .map((u) => u.skills.get(skill)!)
      .reduce((a, b) => ({ imps: a.imps + b.imps, minutes: a.minutes + b.minutes }), NONE);
    if (differs(top.skills.get(skill)!, rest, skills.length)) best.set(skill, top.setup);
  }
  return best;
}

export interface SetupEffect {
  skill: string;
  now: number;
  before: number;
}

/** What the setup in use now did, against the one used before it */
export function sinceLastSetup(uses: readonly SetupUse[]): SetupEffect[] {
  const [now, before] = uses;
  if (!now?.isNow || !before) return [];
  const both = [...now.skills].filter(([skill]) => before.skills.has(skill));
  return both
    .filter(([skill, x]) => differs(x, before.skills.get(skill)!, both.length))
    .map(([skill, x]) => ({ skill, now: hourly(x)!, before: hourly(before.skills.get(skill))! }));
}

/** Each limb in words: "upper left hand: parry 287" */
export function sayRows(rows: SetupRows): string[] {
  return Object.entries(rows).map(([row, slots]) => {
    const set = Object.entries(slots).filter(([, n]) => n > 0);
    return `${row}: ${set.map((x) => x.join(' ')).join(', ') || 'nothing'}`;
  });
}
