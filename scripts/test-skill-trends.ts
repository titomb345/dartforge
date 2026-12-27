/** The arrows on the Counters panel: which skills go up or down (lib/skillTrends.ts) */
import { skillTrends } from '../src/lib/skillTrends';
import type { PeriodSkills } from '../src/types/counter';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

/** Bars from rows like { parry: '3 2 0 4' } */
function bars(rows: Record<string, string>): Record<string, number>[] {
  const out: Record<string, number>[] = [];
  for (const [skill, row] of Object.entries(rows))
    row.split(' ').forEach((n, i) => {
      out[i] ??= {};
      if (Number(n) > 0) out[i][skill] = Number(n);
    });
  return out;
}
function trends(
  past: PeriodSkills[],
  { minutes = 10, open = 0, now = {} as Record<string, number> } = {}
) {
  const skills: Record<string, number> = {};
  for (const at of [...past, now])
    for (const [skill, n] of Object.entries(at ?? {})) skills[skill] = (skills[skill] ?? 0) + n;
  return skillTrends(
    {
      skills,
      periodSkills: now,
      recentPeriods: past.map(() => 0),
      recentPeriodSkills: past,
      recentPeriodMinutes: minutes,
    },
    minutes,
    open
  );
}
const arrows = (...p: Parameters<typeof trends>) =>
  [...trends(...p)].map(([skill, t]) => `${skill} ${t.up ? 'up' : 'down'}`);

same(arrows(bars({ parry: '1 1 1 1 1 1 4 4 5' })), ['parry up'], 'much faster');
same(arrows(bars({ parry: '4 4 3 4 4 3 1 1 0' })), ['parry down'], 'much slower');
same(arrows(bars({ parry: '2 3 1 2 3 2 3 2 3' })), [], 'about the same');
same(arrows(bars({ parry: '1 0 1 1 0 1 1 1 1' })), [], 'too few to tell');
same(arrows(bars({ parry: '1 1 5 5' })), [], 'no half hour before it yet');
const t = trends(bars({ parry: '1 1 1 1 1 1 4 4 4' })).get('parry')!;
same(
  [t.recent, t.minutes, t.recentPerHour, t.beforePerHour],
  [12, 30, 24, 6],
  'the numbers behind it'
);
same(
  arrows(bars({ parry: '3 4 3 4 3 4 0 0 0', dodge: '2 2 2 2 2 2 2 2 2' })),
  ['parry down'],
  'none left, while what improved along with it still does'
);
same(
  arrows(bars({ parry: '3 4 3 4 3 4 0 0 0', magic: '0 0 0 0 0 0 5 5 5' })),
  [],
  'off to something else: it is not trained, so it does not slow down'
);
same(arrows(bars({ parry: '3 4 3 4 3 4 0 0 0' })), [], 'nor away from the keyboard');
same(
  arrows(bars({ parry: '1 1 1 1 1 1 5 5 5 0 0 0 0 0 0 0' })),
  [],
  'nothing of a skill left alone for an hour'
);
same(
  arrows(bars({ parry: '4 4 4 4 4 4 4 0 0 0 0 0 0 0 1 1' })),
  [],
  'taken up again: not before a half hour of it'
);
same(
  arrows(bars({ parry: '4 4 4 4 4 4 4 0 0 0 0 0 0 0 1 1 1' })),
  ['parry down'],
  'then against the training before the break, without the break'
);
same(
  arrows([null, null, ...bars({ parry: '1 1 1 5 5 5' })]),
  ['parry up'],
  'bars whose skills were not kept are left out'
);
same(
  arrows(bars({ parry: '1 1 1 1 1 1 1 4 4' }), { open: 9, now: { parry: 4 } }),
  ['parry up'],
  'the running period counts, by the time it has lasted'
);
same(arrows(bars({ parry: '3 3 3 3 3 3 3' }), { open: 1 }), [], 'and one just begun says nothing');
same(
  arrows(bars({ parry: '3 3 3 14 14' }), { minutes: 30 }),
  ['parry up'],
  'periods of another length'
);

// By luck alone it must stay quiet nearly always
let seed = 3;
const random = () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};
let shown = 0;
const TRIES = 1500;
for (let i = 0; i < TRIES; i++) {
  const row = Array.from({ length: 12 }, () => {
    let n = 0;
    for (let k = 0; k < 20; k++) if (random() < 0.1) n++;
    return n;
  });
  if (arrows(bars({ parry: row.join(' ') })).length > 0) shown++;
}
same(shown / TRIES < 0.12, true, `steady training: an arrow in ${shown} of ${TRIES}`);

console.log(`${checks - failures}/${checks} skill trend checks passed`);
process.exit(failures ? 1 : 0);
