/** The sums behind the Counters panel's large window (lib/counterStats.ts) */
import {
  barMinutes,
  barsOf,
  bestHour,
  closestPair,
  hoursOfStretches,
  luck,
  nextRound,
  paceAfterFirstHour,
  periodsOf,
  periodsPerBar,
  skillTotals,
  stretchesOf,
  totalsOf,
  type Period,
} from '../src/lib/counterStats';
import { clearCounts, pastEnds, rollPeriod, undoClear } from '../src/lib/counterPeriods';
import type { ImproveCounter } from '../src/types/counter';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
/** Periods of ten minutes, a number standing for parries */
const row = (...given: (number | Record<string, number>)[]): Period[] =>
  given.map((g) => {
    const skills = typeof g === 'number' ? (g ? { parry: g } : {}) : g;
    return { imps: sum(skills as Record<string, number>), skills, minutes: 10, endsAt: null };
  });
const spans = (all: { from: number; to: number }[]) => all.map((s) => [s.from, s.to]);

// ── Stretches ────────────────────────────────────────────────────
const quiet = (n: number) => Array<number>(n).fill(0);
const day = row(0, 1, 2, ...quiet(5), 1, ...quiet(6), 3, 0);
same(spans(stretchesOf(day)), [[1, 9], [15, 16]], 'an hour without an improve ends one, 50 minutes do not'); // prettier-ignore
same(stretchesOf(day)[0].minutes, 80, 'its pauses count');
same(spans(stretchesOf(day, { from: 2, to: 9 })), [[2, 9]], 'only in the part looked at');
same(stretchesOf(row(0, 0)), [], 'none');
const at = (...minutes: number[]) =>
  row(...minutes.map(() => 1)).map((p, i) => ({ ...p, endsAt: minutes[i] * 60_000 }));
same(spans(stretchesOf(at(10, 20, 700, 710))), [[0, 2], [2, 4]], 'paused for the night'); // prettier-ignore
same(spans(stretchesOf(at(10, 20, 89, 99))), [[0, 4]], 'paused for a meal');

// ── Skills ───────────────────────────────────────────────────────
const mixed = row({ parry: 2, control: 1 }, { parry: 1 }, {}, { parry: 1 }, ...quiet(9), { control: 1 }); // prettier-ignore
const [parry, control] = skillTotals(mixed, { from: 0, to: mixed.length });
same([parry.skill, parry.imps, parry.minutes, parry.perHour], ['parry', 4, 40, 6], 'time it was trained'); // prettier-ignore
same(parry.longestWait, 10, 'the longest wait lies between two improves');
same([control.minutes, control.perHour], [20, null], 'too little for a rate');

// ── Bars ─────────────────────────────────────────────────────────
const groups = stretchesOf(day);
const bars = barsOf(day, groups, 3);
same(
  spans(bars),
  [
    [1, 4],
    [4, 7],
    [7, 9],
    [15, 16],
  ],
  'no bar reaches over a rest'
);
same(
  bars.map((b) => b.group),
  [0, 0, 0, 1],
  'and each knows its stretch'
);
same(
  bars.reduce((n, b) => n + b.imps, 0),
  7,
  'every improve is in one'
);
same(periodsPerBar(groups, 200, 7, 9), 1, 'all of them when there is room');
same(periodsPerBar(groups, 60, 7, 9), 2, 'else two to a bar');
const long = [{ from: 0, to: 5000 }];
same(Math.ceil(5000 / periodsPerBar(long, 1100, 7, 9)) * 7 <= 1100, true, 'a full counter fits');

// ── Records ──────────────────────────────────────────────────────
const best = bestHour(row(1, 0, 5, 4, 3, 2, 1, 6, 0), { from: 0, to: 9 });
same([best?.from, best?.to, best?.imps, best?.skills], [2, 8, 21, { parry: 21 }], 'the best hour');
same(bestHour(row(5, 5), { from: 0, to: 2 }), null, 'less than an hour has none');
same([48, 50, 827, 1000, 8742].map(nextRound), [50, 100, 1000, 1500, 9000], 'round numbers');

// ── What stands out ──────────────────────────────────────────────
same(Math.abs(luck(5, 10, 0.5) - 0.623) < 0.001, true, 'half of them in half the time: luck');
same(luck(0, 10, 0.5) < 0.001 && luck(10, 10, 0.5) < 0.001, true, 'none or all: not');
/** Three stretches, each of three hours, with so many in the first hour and later */
const stretch = (first: number, later: number) => [
  ...Array<number>(6).fill(first),
  ...Array<number>(12).fill(later),
  ...quiet(7),
];
const three = (first: number, later: number) =>
  row(...stretch(first, later), ...stretch(first, later), ...stretch(first, later));
const pace = (p: Period[]) => paceAfterFirstHour(hoursOfStretches(p, stretchesOf(p)));
const drop = pace(three(4, 2))!;
same([Math.round(drop.first), Math.round(drop.later)], [23, 12], 'the pace drops');
same(pace(three(2, 2)), null, 'an even pace is not worth a word');
same(pace(row(...stretch(6, 1))), null, 'and one stretch proves nothing');
const both = Array.from({ length: 30 }, (_, i): Record<string, number> => {
  if (i % 2 === 0) return { offensive: 1, aim: 1 };
  return i % 3 === 0 ? { aim: 1 } : { speed: 1 };
});
const pair = closestPair(row(...both), stretchesOf(row(...both)));
same([pair?.skill, pair?.other, pair?.both, pair?.of], ['offensive', 'aim', 15, 15], 'two that come together'); // prettier-ignore
const apart = row(...Array.from({ length: 40 }, (_, i) => (i % 2 ? { a: 1 } : { b: 1 })));
same(closestPair(apart, stretchesOf(apart)), null, 'two that never do');

// ── From a counter, with the times ───────────────────────────────
const MIN = 60_000;
const counter: ImproveCounter = {
  id: 'x',
  name: 'X',
  status: 'running',
  skills: { parry: 4 },
  totalImps: 4,
  startedAt: null,
  accumulatedMs: 0,
  lastResumedAt: 1,
  periodStartActiveMs: 0,
  impsInCurrentPeriod: 2,
  periodSkills: { parry: 2 },
  recentPeriods: [1, 1],
  recentPeriodSkills: [{ parry: 1 }],
  recentPeriodMinutes: 10,
};
const NOW = 1_000_000 * MIN;
const rolled = rollPeriod(counter, 11 * MIN, 10, NOW);
same(rolled.recentPeriodEnds, [null, null, 999_999], 'a period keeps when it ended');
same(rollPeriod(counter, 31 * MIN, 10, NOW).recentPeriodEnds?.slice(2), [999_979, 999_989, 999_999], 'several at once too'); // prettier-ignore
const cleared = clearCounts(rolled, 11 * MIN);
same(cleared.recentPeriodEnds, [], 'cleared with the rest');
same(undoClear(cleared).recentPeriodEnds, rolled.recentPeriodEnds, 'and back with it');
const other = rollPeriod(rolled, 40 * MIN, 5, NOW);
same(pastEnds(other, 10), [null, null, 999_999], 'kept aside with bars of another length');
const all = periodsOf(counter, 10, 4, NOW);
same(
  all.map((p) => [p.imps, p.minutes]),
  [
    [1, 10],
    [1, 10],
    [2, 4],
  ],
  'the running one last'
);
same([all[0].skills, all[2].endsAt], [null, NOW], 'what was not kept stays unknown');
same(totalsOf(all, { from: 0, to: 3 }).imps, 4, 'nothing is lost');
same([barMinutes(counter, 10), barMinutes(counter, 5)], [10, 10], 'bars of the old length until there are new'); // prettier-ignore

console.log(`${checks - failures}/${checks} counter stats checks passed`);
process.exit(failures ? 1 : 0);
