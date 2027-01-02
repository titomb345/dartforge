/** Allocation setups over time, and what was trained with each (lib/setups.ts) */
import type { Period } from '../src/lib/counterStats';
import {
  bestSetups,
  erasOf,
  hourly,
  readSetups,
  setupsAlong,
  setupsUsed,
  sinceLastSetup,
  withSetup,
  type Setup,
} from '../src/lib/setups';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const MIN = 60_000;
const T0 = 29_000_000 * MIN;
const at = (minutes: number) => T0 + minutes * MIN;
const set = (minutes: number, parry: number, aiming = 0, name?: string): Setup => ({
  at: at(minutes),
  rows: { hand: { parry, aiming } },
  name,
});
const log = (...setups: Setup[]) => setups.reduce(withSetup, [] as readonly Setup[]);

// ── The log ──────────────────────────────────────────────────────
const one = log(set(0, 100));
same(withSetup(one, set(5, 100)) === one, true, 'the same numbers again are no change');
same(log(set(0, 100), set(5, 99)).length, 2, 'one point is');
const seen = withSetup(one, { at: at(9), rows: { hand: { parry: 100, aiming: 0 }, foot: { parry: 5 } } }); // prettier-ignore
same([seen.length, seen[0].at, Object.keys(seen[0].rows)], [1, at(0), ['hand', 'foot']], 'a limb seen for the first time belongs to it'); // prettier-ignore
same(withSetup(one, { at: at(9), rows: {} }) === one, true, 'nothing known yet');
same(readSetups([{ at: 1, rows: {} }, { at: 'x' }, null, 5]).length, 1, 'a broken file');
same(readSetups(undefined), [], 'no file');

// ── Eras ─────────────────────────────────────────────────────────
const steps = erasOf('combat', log(set(0, 287), set(20, 286), set(40, 280), set(60, 100)));
same(steps.map((e) => [e.setup, (e.until - T0) / MIN]), [[0, 60], [1, Infinity]], 'small steps are the same setup'); // prettier-ignore
same([steps[0].rows.hand.parry, steps[0].last.hand.parry], [287, 280], 'which knows how it ended');
const back = erasOf('combat', log(set(0, 280, 0, 'Kill'), set(60, 100), set(120, 275)));
same(
  back.map((e) => e.setup),
  [0, 1, 0],
  'going back to one is that one again'
);
const brief = erasOf('combat', log(set(0, 280), set(60, 100), set(61, 20), set(62, 280)));
same(brief.length, 1, 'tried for a minute and taken back');

// ── What was trained with each ───────────────────────────────────
/** Periods of ten minutes from the start on */
const row = (...given: Record<string, number>[]): Period[] =>
  given.map((skills, i) => ({
    imps: Object.values(skills).reduce((a, b) => a + b, 0),
    skills,
    minutes: 10,
    endsAt: at((i + 1) * 10),
  }));
const times = (n: number, skills: Record<string, number>) => Array(n).fill(skills);
const eras = erasOf('combat', log(set(0, 280, 0, 'Kill'), set(120, 100, 180, 'Aim'), set(245, 280))); // prettier-ignore
const periods = row(
  ...times(12, { parry: 1, control: 1 }),
  ...times(12, { parry: 3, control: 1, 'lirrin’s_glow': 4 }),
  ...times(1, { parry: 9 }),
  ...times(5, { parry: 1, control: 1 })
);
const along = setupsAlong(periods, eras);
same([along[0], along[12], along[24], along[25]], [0, 1, -1, 0], 'a period with a change in it belongs to none'); // prettier-ignore
same(
  setupsAlong([periods[25], periods[0], { ...periods[1], endsAt: null }, periods[13]], eras),
  [0, 0, -1, 1],
  'the clock was set back, or the time is not known'
);
const uses = setupsUsed(periods, eras);
same(uses.map((u) => [u.name, u.isNow, u.minutes]), [['Kill', true, 170], ['Aim', false, 120]], 'the one used last first, all of its time together'); // prettier-ignore
same(hourly(uses[0].skills.get('parry')), 6, 'improves an hour');
same(uses[1].skills.has('lirrin’s_glow'), false, 'combat allocations do nothing for a spell');
same([...bestSetups(uses)], [['parry', 1]], 'clearly better for one skill, the other as good');
same(sinceLastSetup(uses), [{ skill: 'parry', now: 6, before: 18 }], 'now against before');
const few = setupsUsed(
  row(...times(12, { parry: 1 }), { parry: 2 }, ...times(3, { parry: 1 })),
  eras
);
same([...bestSetups(few)], [], 'a little more is luck');

// A setup that ends the improves of a skill, while what comes with it goes on
const ended = setupsUsed(
  row(...times(12, { parry: 2, control: 2 }), ...times(12, { control: 2 })),
  eras
);
const parry = ended.find((u) => u.name === 'Aim')!.skills.get('parry')!;
same([parry.imps, parry.minutes >= 60], [0, true], 'none at all shows as none');
same(setupsUsed(periods, []), [], 'nothing followed yet');
same(setupsUsed(periods.map((p) => ({ ...p, endsAt: null })), eras), [], 'bars without a time belong to none'); // prettier-ignore

console.log(`${checks - failures}/${checks} setup checks passed`);
process.exit(failures ? 1 : 0);
