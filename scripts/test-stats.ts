/**
 * The stats: reading the table of `show stats`, what is above or below the
 * player's usual, hiding the app's own checks (and never the player's), what
 * is kept for each character (useStats), and the tab in a linkedom page.
 */
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';
import { OutputFilter } from '../src/lib/outputFilter';
import {
  allUsual,
  learnStats,
  mayChangeStats,
  NO_STATS,
  sanitizeStats,
  statChange,
  StatsReader,
  type StatsState,
} from '../src/lib/stats';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// As in Bill's logs (Dec 25 2026), without and with a strength spell
const table = (own: Record<string, string> = {}) => {
  const words: Record<string, string> = {
    Strength: 'Average.',
    Intelligence: 'You can read and write well.',
    'Detail Vision': 'Slightly below average.',
    'Distance Vision': 'Average.',
    'Night Vision': 'Above average.',
    Smell: 'You can smell food a mile away.',
    Hearing: "'What avalanche?'",
    Dexterity: 'Slightly above average.',
    Agility: 'Pretty quick.',
    Constitution: 'Pretty tough.',
    Resilience: 'You heal pretty slowly.',
    Size: 'Average.',
    Power: 'Average.',
    Will: 'Above average.',
    ...own,
  };
  return [
    'Attribute        Description',
    '='.repeat(72),
    ...Object.entries(words).map(([name, w]) => name.padEnd(17) + w),
  ];
};
const SPELL = {
  Strength: 'Very strong.',
  Intelligence: 'Below average.',
  Dexterity: 'All thumbs.',
  Agility: 'Two left feet.',
};
const read = (lines: string[], reader = new StatsReader()) =>
  lines.reduce<ReturnType<StatsReader['feed']>>((got, l) => reader.feed(l) ?? got, null);

// --- the table --------------------------------------------------------------
const calm = read(table())!;
const strong = read(table(SPELL))!;
same(Object.keys(calm).length, 14, 'all fourteen');
same(
  [calm.Strength, calm.Hearing, calm.Smell],
  ['Average', "'What avalanche?'", 'You can smell food a mile away'],
  'words without their full stop'
);
same(
  read(['Strength         Average.', 'Will             Above average.']),
  null,
  'rows without a table are none'
);
same(read(table().filter((l) => !l.startsWith('Size'))), null, 'nor is one with a row missing');
{
  const lines = table();
  lines.splice(6, 0, 'Skeleton grazed your head barely with its bite!');
  same(read(lines), calm, 'a line in between does not matter');
  same(read([...table().slice(0, 7), ...table()]), calm, 'one cut short, then a whole one');
}

// --- above and below --------------------------------------------------------
const marks = (now: Record<string, string>) =>
  Object.fromEntries(
    Object.keys(now).flatMap((n) => {
      const c = statChange(n, now[n], calm[n]);
      return c ? [[n, c]] : [];
    })
  );
same(
  marks(strong),
  { Strength: 'up', Intelligence: 'down', Dexterity: 'down', Agility: 'down' },
  'a strength spell'
);
same(
  marks(
    read(
      table({
        Strength: 'Pretty weak.',
        Resilience: "You'll have to find a healer.",
        Will: 'Weak in the knees.',
      })
    )!
  ),
  { Strength: 'down', Resilience: 'down', Will: 'down' },
  'weakened'
);
same(statChange('Strength', 'Made of jelly', 'Average'), 'changed', 'a word never seen');
same(statChange('Strength', 'Very strong', undefined), null, 'nothing without a usual');
same(statChange('Size', 'Very strong', 'Average'), 'changed', "another stat's word");
// Each step of the spell in the logs moves each stat one way
const steps = {
  Strength: ['Pretty weak', 'Average', 'Above average', 'Pretty strong', 'Strong', 'Very strong'],
  Dexterity: [
    'All thumbs',
    'Butterfingers',
    'Below average',
    'Slightly below average',
    'Average',
    'Slightly above average',
  ],
  Agility: ['Two left feet', 'Below average', 'Slightly below average', 'Average', 'Above average'],
  Intelligence: ['A little slow', 'Below average', 'Average', 'You can read and write well'],
};
for (const [name, words] of Object.entries(steps))
  for (let i = 1; i < words.length; i++)
    same(statChange(name, words[i], words[i - 1]), 'up', `${name}: ${words[i]}`);
same(
  [
    'Your body adjusts to its new abilities.',
    'Your abilities return to normal.',
    'The spell critically fails!  Your abilities wane.',
    'You feel your preternatural strength ebb.',
    'The spell critically fails!  You feel less healthy.',
    "Gaborn says in common, 'Your abilities return to normal.'",
  ].map(mayChangeStats),
  [true, true, true, true, false, false],
  'lines that tell of a spell on the stats'
);

// --- what is kept -----------------------------------------------------------
{
  let s: StatsState = learnStats(NO_STATS, calm, 1000);
  same([s.since, allUsual(s)], [{}, false], 'the first table changes nothing');
  s = { ...s, usual: s.now };
  same(allUsual(s), true, 'as usual');
  const again = learnStats(s, { ...calm }, 2000);
  same([again.now === s.now, again.at], [true, 2000], 'the same again only moves the time');
  s = learnStats(again, strong, 3000);
  same(s.since, { Strength: 3000, Intelligence: 3000, Dexterity: 3000, Agility: 3000 }, 'since');
  const sorted = (o: object | null) => Object.entries(o ?? {}).sort();
  const back = sanitizeStats(JSON.parse(JSON.stringify(s)));
  same(
    [sorted(back.now), sorted(back.usual), back.at, back.since],
    [sorted(s.now), sorted(s.usual), s.at, s.since],
    'saved and read back'
  );
  same(
    sanitizeStats({ now: { Strength: 'Average' }, since: { Luck: 5 }, usual: 7 }),
    NO_STATS,
    'half a file gives nothing'
  );
}

// --- hidden checks ----------------------------------------------------------
{
  let screen = '';
  const seen: string[] = [];
  const reader = new StatsReader();
  let tables = 0;
  const filter = new OutputFilter({
    onLine: (line) => {
      seen.push(line);
      if (reader.feed(line)) tables++;
    },
  });
  const mud = (lines: string[]) => {
    // eslint-disable-next-line no-control-regex
    screen += filter.filter(lines.join('\r\n') + '\r\n').replace(/\x1b\[[0-9;]*m/g, '');
  };
  filter.startStatsSync();
  mud(['> ' + table()[0], ...table().slice(1, 5)]);
  mud(['Morrigan paces.', ...table().slice(5)]);
  same(screen.trim(), 'Morrigan paces.', "the app's own check is hidden, and nothing else");
  same(tables, 1, 'and read');
  screen = '';
  mud(table());
  same(screen.split('\r\n').length, 17, "the player's own shows whole, right after it");
  same(tables, 2, 'and is read too');
  filter.endSync();

  screen = '';
  filter.startStatsSync();
  mud(['='.repeat(72), 'Strength         Average.']);
  same(screen.includes('Average.'), true, 'rows without the header are not hidden');
  filter.endSync();

  // At a login: it ends without waiting for a check that was not sent
  screen = '';
  filter.startSync({ vitals: false, stats: true, login: true });
  mud(table());
  same(screen.trim(), '', 'hidden at a login');
  filter.endSync();
}

// --- each character's file --------------------------------------------------
const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const React = await import('react');
(globalThis as unknown as Record<string, unknown>).React = React;
const { act, createElement } = React;
const { createRoot } = await import('react-dom/client');
const { useStats } = await import('../src/hooks/useStats');
const { StatsTab } = await import('../src/components/StatsTab');

const files: Record<string, unknown> = {};
let writes = 0;
let hold: Promise<void> | null = null;
const dataStore = {
  ready: true,
  get: async (file: string) => {
    if (hold) await hold;
    if (file === 'stats-broken.json') throw new Error('cannot be read');
    return files[file] ?? null;
  },
  set: async (file: string, _key: string, value: unknown) => {
    writes++;
    files[file] = JSON.parse(JSON.stringify(value));
  },
} as unknown as DataStore;

let hook!: ReturnType<typeof useStats>;
const host = window.document.createElement('div') as unknown as HTMLElement;
const root = createRoot(host);
const Page = ({ character }: { character: string | null }) => {
  hook = useStats(dataStore, character);
  return createElement(StatsTab, {
    stats: hook.stats,
    onUsual: hook.setUsual,
    fontSize: 11,
  });
};
const play = (character: string | null) =>
  act(async () => root.render(createElement(Page, { character })));
const feed = (lines: string[]) => act(async () => lines.forEach((l) => hook.feedLine(l)));
const text = () => host.textContent!.replace(/\s+/g, ' ');
const row = (name: string) => host.querySelector(`[data-stat="${name}"]`)!;
const marked = () =>
  [...host.querySelectorAll('[data-change]')].map(
    (r) => `${r.getAttribute('data-stat')} ${r.getAttribute('data-change')}`
  );
const press = () =>
  act(async () => {
    host
      .querySelector('button')!
      .dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
  });

await play('Tester');
same(text().includes('Nothing yet.'), true, 'before the first table');
await feed(table());
same(
  [...host.querySelectorAll('[data-stat]')].map((r) => r.getAttribute('data-stat')),
  table()
    .slice(2)
    .map((l) => l.slice(0, 17).trim()),
  "fourteen rows, in the game's order"
);
same([marked(), text().includes('This is my usual')], [[], true], 'no marks, and the button');
await press();
same([marked(), text().includes('All as usual')], [[], true], 'after pressing it');
const before = writes;
await feed(table());
same(writes, before, 'the same table again is not written');
await feed(table(SPELL));
same(
  marked(),
  ['Strength up', 'Intelligence down', 'Dexterity down', 'Agility down'],
  'what the spell did'
);
same(row('Strength').textContent, 'Strength▲ Very strong', 'the word with its arrow');
same(
  row('Strength').getAttribute('title')!.replace(/\d.*/, '#'),
  'Strength: lifting power\nNow: Very strong\nUsually: Average\nChanged at #',
  'what hovering says'
);
await play('Other');
same(text().includes('Nothing yet.'), true, 'another character has none of it');
await play('Tester');
same(marked().length, 4, 'and it is still there for the first');
{
  let free!: () => void;
  hold = new Promise((r) => (free = r));
  await play('Other');
  await feed(table());
  same(text().includes('Nothing yet.'), true, 'the file is still being read');
  await act(async () => free());
  hold = null;
  same(row('Will')?.textContent, 'WillAbove average', 'a table that came first is kept');
  same((files['stats-other.json'] as StatsState).usual, null, 'in the right file');
}
{
  const error = console.error;
  console.error = () => {};
  await play('Broken');
  await feed(table());
  console.error = error;
  same(files['stats-broken.json'], undefined, 'a file that cannot be read is not written over');
}
await act(async () => root.unmount());

console.log(`${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
