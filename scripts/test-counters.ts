/**
 * Regression test: the periods of an improve counter and the tabs of its panel.
 *
 *  1. rollPeriod / pastPeriods: what a period held is kept, quiet ones as 0,
 *     and those of another length are not mixed in.
 *  2. endedPeriod / periodNote: one note per period, none for a counter that
 *     was cleared or has only just been loaded.
 *  3. fitTabs: one line, the current counter always on it.
 */
import {
  MAX_RECENT_PERIODS,
  clearCounts,
  counterAfter,
  endedPeriod,
  fitTabs,
  lastOrder,
  pastPeriods,
  pastSkills,
  periodNote,
  rateText,
  readCount,
  rollPeriod,
  undoClear,
  withCount,
  withPeriodLength,
} from '../src/lib/counterPeriods';
import type { ImproveCounter } from '../src/types/counter';

let failed = 0;
const check = (what: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) console.log(`       got ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`);
};

const MIN = 60_000;
const counter = (over: Partial<ImproveCounter> = {}): ImproveCounter => ({
  id: 'a',
  name: 'Session',
  status: 'running',
  skills: { parry: 5 },
  totalImps: 5,
  startedAt: null,
  accumulatedMs: 0,
  lastResumedAt: 0,
  periodStartActiveMs: 0,
  impsInCurrentPeriod: 5,
  periodSkills: { parry: 5 },
  recentPeriods: [],
  autoPaused: false,
  archived: false,
  order: 0,
  ...over,
});

console.log('1. Periods');
const c = counter();
check('an open period is left alone', rollPeriod(c, 9 * MIN, 10) === c, true);
const never = counter({ periodStartActiveMs: null });
check('so is a counter that never started', rollPeriod(never, 99 * MIN, 10) === never, true);
const one = rollPeriod(c, 10 * MIN, 10);
check('its improves are kept', one.recentPeriods, [5]);
check(
  'the next one starts empty, where it ended',
  [one.impsInCurrentPeriod, one.periodSkills, one.periodStartActiveMs],
  [0, {}, 10 * MIN]
);
check('the totals do not move', [one.totalImps, one.skills], [5, { parry: 5 }]);
check('periods skipped count as quiet', rollPeriod(c, 35 * MIN, 10).recentPeriods, [5, 0, 0]);
const long = rollPeriod(
  counter({ recentPeriods: Array(MAX_RECENT_PERIODS + 12).fill(1), recentPeriodMinutes: 10 }),
  10 * MIN,
  10
);
check(
  'only so many are kept, the newest last',
  [long.recentPeriods!.length, long.recentPeriods![MAX_RECENT_PERIODS - 1]],
  [MAX_RECENT_PERIODS, 5]
);
check('a huge gap is no trouble', rollPeriod(c, 1e12, 1).recentPeriods!.length, MAX_RECENT_PERIODS);
check('those of another length are not shown', pastPeriods(one, 15), []);
check('nor joined with new ones', rollPeriod(one, 25 * MIN, 15).recentPeriods, [0]);
const five = rollPeriod(one, 15 * MIN, 5);
check('back at the old length its periods are there', pastPeriods(five, 10), [5]);
check('and go on', rollPeriod(five, 25 * MIN, 10).recentPeriods, [5, 0]);
check('with the others put aside', pastPeriods(rollPeriod(five, 25 * MIN, 10), 5), [0]);
check('a longer period goes on', withPeriodLength(c, 9 * MIN, 30) === c, true);
check('so does a shorter one with time left', withPeriodLength(c, 4 * MIN, 5) === c, true);
const shorter = withPeriodLength(c, 9 * MIN, 2);
check(
  'what came in 9 minutes is no period of 2',
  [shorter.periodStartActiveMs, shorter.impsInCurrentPeriod, shorter.totalImps],
  [9 * MIN, 0, 5]
);
check('and no note says so', endedPeriod(c, shorter), null);
const older = counter({ recentPeriods: undefined, periodSkills: undefined });
check(
  'a counter from an older version starts its list',
  rollPeriod(older, 10 * MIN, 10).recentPeriods,
  [5]
);

check('each period keeps its skills', pastSkills(one, 10), [{ parry: 5 }]);
check('a quiet one none', pastSkills(rollPeriod(c, 35 * MIN, 10), 10), [{ parry: 5 }, {}, {}]);
check(
  'as many as periods',
  [long.recentPeriodSkills!.length, long.recentPeriodSkills![0], long.recentPeriodSkills!.at(-1)],
  [MAX_RECENT_PERIODS, null, { parry: 5 }]
);
check('put aside with them, and back', pastSkills(five, 10), [{ parry: 5 }]);
check(
  'after periods whose skills were not kept',
  pastSkills(
    rollPeriod(counter({ recentPeriods: [2, 0], recentPeriodMinutes: 10 }), 10 * MIN, 10),
    10
  ),
  [null, null, { parry: 5 }]
);

console.log('2. Notes');
check('an ended period is told with its count', endedPeriod(c, one), 5);
check('an improve is not the end of one', endedPeriod(c, { ...c, impsInCurrentPeriod: 6 }), null);
check('nothing is told of a counter just loaded', endedPeriod(undefined, one), null);
check(
  'nor of a cleared one',
  endedPeriod(one, { ...one, periodStartActiveMs: null, recentPeriods: [] }),
  null
);
check(
  'nor of one started again',
  endedPeriod(one, { ...one, periodStartActiveMs: 0, recentPeriods: [] }),
  null
);
check('a quiet period is told too', endedPeriod(one, rollPeriod(one, 20 * MIN, 10)), 0);
check(
  'the note',
  periodNote({ ...one, totalImps: 1254 }, 12, 10 * 60 * MIN),
  'Counter "Session" 10m: 12 imps, 125.4/hr, 1,254 total'
);
check('one imp', periodNote(one, 1, 60 * MIN), 'Counter "Session" 10m: 1 imp, 5.0/hr, 5 total');

console.log('3. Tabs');
const six = [60, 50, 60, 40, 60, 70];
check('all when they fit', fitTabs([60, 50], 10, 26, 120, 1), [0, 1]);
check('one pixel short: the last goes', fitTabs([60, 50], 10, 26, 119, 0), [0]);
check('the first ones, with room for the +3', fitTabs(six, 10, 26, 226, 0), [0, 1, 2]);
check('the current one is always there', fitTabs(six, 10, 26, 236, 5), [0, 1, 5]);
check('even when nothing fits', fitTabs(six, 10, 26, 10, 3), [3]);
check('no counters', fitTabs([], 10, 26, 100, -1), []);
for (let room = 0; room < 420; room++) {
  for (let at = 0; at < 6; at++) {
    const tabs = fitTabs(six, 10, 26, room, at);
    const width = tabs.reduce((sum, i) => sum + six[i] + 10, -10) + (tabs.length < 6 ? 36 : 0);
    if (!tabs.includes(at) || (tabs.length > 1 && width > room)) {
      check(`room ${room}, current ${at}`, tabs, 'fits');
    }
  }
}

console.log('4. Counts by hand');
check(
  'typed over',
  ['12', '+2', '-1', '- 9', ' 0 ', 'x', '1.5', ''].map((t) => readCount(t, 5)),
  [12, 7, 4, 0, 0, null, null, null]
);
const facts = (x: ImproveCounter) => [x.skills, x.totalImps, x.periodSkills, x.impsInCurrentPeriod];
check('more: the period is left alone', facts(withCount(c, 'parry', 7)), [
  { parry: 7 },
  7,
  { parry: 5 },
  5,
]);
check('fewer than the period had', facts(withCount(c, 'parry', 3)), [
  { parry: 3 },
  3,
  { parry: 3 },
  3,
]);
check('none: off the list', facts(withCount(c, 'parry', 0)), [{}, 0, {}, 0]);
check('a new one', facts(withCount(c, 'dodge', 2))[0], { parry: 5, dodge: 2 });
check('no note of a period for it', endedPeriod(c, withCount(c, 'parry', 9)), null);
const gone = clearCounts({ ...one, impsInCurrentPeriod: 2, startedAt: 'then' }, 14 * MIN);
check('cleared', [gone.totalImps, gone.skills, gone.accumulatedMs], [0, {}, 0]);
const back = undoClear(gone);
check(
  'undone: all of it',
  [back.totalImps, back.skills, back.accumulatedMs, back.recentPeriods, back.startedAt],
  [5, { parry: 5 }, 14 * MIN, [5], 'then']
);
check('with the skills of its periods', pastSkills(back, 10), [{ parry: 5 }]);
check('once', undoClear(back) === back, true);
{
  const since = rollPeriod(
    {
      ...gone,
      status: 'running',
      periodStartActiveMs: 0,
      impsInCurrentPeriod: 1,
      totalImps: 1,
      periodSkills: { dodge: 1 },
    },
    10 * MIN,
    10
  );
  const both = undoClear(since);
  check(
    'those since stand after them',
    [pastPeriods(both, 10), pastSkills(both, 10)],
    [
      [5, 1],
      [{ parry: 5 }, { dodge: 1 }],
    ]
  );
}
check(
  'it runs on in the same period',
  [undoClear(gone, 777).status, undoClear(gone, 777).lastResumedAt, back.impsInCurrentPeriod],
  ['running', 777, 2]
);
check(
  'logged out: when you are back',
  [undoClear(gone, 777, false).status, undoClear(gone, 777, false).autoPaused],
  ['paused', true]
);
check(
  'a paused one stays paused',
  undoClear(clearCounts({ ...one, status: 'paused' }, 0)).status,
  'paused'
);
check(
  'no note of a period for an undo',
  endedPeriod({ ...gone, periodStartActiveMs: 0 }, back),
  null
);
const twice = clearCounts(withCount(gone, 'dodge', 1), MIN);
check(
  'cleared twice: one after the other comes back',
  [undoClear(twice).totalImps, undoClear(undoClear(twice)).skills],
  [1, { parry: 5, dodge: 1 }]
);
check('clearing the empty one again loses nothing', clearCounts(gone, 0).cleared, gone.cleared);
const since = undoClear({
  ...withCount(gone, 'parry', 2),
  accumulatedMs: 3 * MIN,
  periodStartActiveMs: 0,
});
check(
  'what came since is added',
  [since.totalImps, since.skills, since.accumulatedMs, since.periodStartActiveMs],
  [7, { parry: 7 }, 17 * MIN, 14 * MIN]
);

console.log('5. Rates and places');
check(
  'nothing in the first moments, then always about as wide',
  [
    rateText(3600, 1000),
    rateText(0.4, 3 * MIN),
    rateText(0.444, 3 * MIN, 2),
    rateText(12.34, 3 * MIN, 2),
    rateText(149.6, 3 * MIN),
  ],
  ['–', '0.4', '0.44', '12.3', '150']
);
const tabs = [
  counter({ id: 'old', archived: true, order: 0 }),
  counter({ id: 'b', order: 2 }),
  counter({ id: 'a', order: 1 }),
];
check(
  'one gone: the tab beside it, never an archived one',
  [counterAfter(tabs, 'a'), counterAfter(tabs, 'b'), counterAfter(tabs.slice(0, 2), 'b')],
  ['b', 'a', null]
);
check('a new one goes last', lastOrder(tabs), 3);

console.log(failed ? `${failed} FAILED` : 'All passed');
process.exit(failed ? 1 : 0);
