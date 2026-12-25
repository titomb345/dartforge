/**
 * The session logs' window: how a log's lines are read, the list by day, and
 * what the search marks. (What Rust reads of a log: storage.rs's tests)
 */
import {
  cutAt,
  dayGroup,
  groupLogs,
  logEntries,
  passes,
  readLog,
  readStamp,
  sayCounts,
  sayLength,
  sayStart,
  searchPattern,
} from '../src/lib/logView';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const hour = (stamp: string) => readStamp(stamp)?.getHours();
same(
  [
    '2026-12-25 8:45:31 AM',
    '2026-12-25 12:01:00 AM',
    '2026-12-25 12:01:00 PM',
    '2026-12-25 1:00:00 PM',
    '2026-12-25 20:45:31',
  ].map(hour),
  [8, 0, 12, 13, 20],
  'stamps of both clocks'
);
same(readStamp('Dec 25'), null, 'no stamp');

const t = '[2026-12-25 8:45:31 AM] ';
const lines = readLog([
  `${t}Welcome to DartMUD.`,
  `${t}`,
  `${t}>> look [sword]`,
  `${t}>> [sent] look [sword]`,
  `${t}<< [gmcp] Char.Vitals {"hp":10}`,
  `${t}> You are hungry.`,
  `${t}* You think your parry skill has improved. *`,
  `${t}* You think that Hanyo's parry skill has improved. *`,
  `${t}A mental touch tells you: 'you around? -Neo'.`,
  `${t}A voice seems to say: 'hi all -Neo'`,
  `${t}Gaborn tells you 'hello'`,
  `${t}You tell Gaborn 'hello yourself'`,
  `${t}Neo says in common, 'hey'`,
  `${t}[announcement] Gaborn : Reboot soon`,
  `${t}  [SR] Darno the human     Vibrant`,
]);
same(
  lines.map((l) => `${l.at} ${l.kind}`),
  [
    '1 text',
    '3 typed',
    '6 need',
    '7 improve',
    '8 improve',
    '9 tell',
    '10 tell',
    '11 tell',
    '12 tell',
    '13 chat',
    '14 chat',
    '15 text',
  ],
  'what each line is; the blank ones and the client’s own are left out'
);
same([lines[1].text, lines[2].text], ['look [sword]', 'You are hungry.'], 'without the signs');
same(lines[11].text.startsWith('  [SR]'), true, 'a table keeps its columns');
same(sayCounts(lines), '1 command, 2 improves, 3 tells', 'own tells are not counted');
same(lines.filter((l) => passes(l, 'chat')).length, 6, 'Chat holds the tells too');

const now = new Date(2026, 11, 25, 10);
const day = (m: number, d: number, y = 2026) => dayGroup(new Date(y, m, d, 23), now);
same(
  [
    day(11, 25),
    day(11, 24),
    day(11, 22),
    day(11, 18),
    day(11, 12),
    day(11, 11),
    day(10, 30),
    day(11, 30, 2025),
  ],
  [
    'Today',
    'Yesterday',
    'Tuesday, Dec 22',
    'Last week',
    'Last week',
    'Earlier in December',
    'November',
    'December 2025',
  ],
  'the days'
);
same(sayStart(new Date(2026, 11, 25, 15, 10), now), 'Today, 3:10 PM', 'a start');
same(sayStart(new Date(2025, 10, 5, 15, 10), now), 'Nov 5, 2025, 3:10 PM', 'an old one');
same(
  [0, 48, 60, 70].map((m) => sayLength(m * 60_000)),
  ['1 min', '48 min', '1 h', '1 h 10'],
  'lengths'
);

const files = [
  { filename: 'session_2026-12-24T12-00-00-000.log', size: 1, modified: '2026-12-24T13:00:00Z' },
  {
    filename: 'session_beta_2026-12-25T05-00-00-000.log',
    size: 1,
    modified: '2026-12-25T06:00:00Z',
  },
];
const quick = logEntries(files, []);
same(
  quick.map((l) => [l.start.toISOString(), l.end.getTime() - l.start.getTime(), l.character]),
  [
    ['2026-12-25T05:00:00.000Z', 3_600_000, null],
    ['2026-12-24T12:00:00.000Z', 3_600_000, null],
  ],
  'by the names, before anything is read; newest first'
);
const known = logEntries(files, [
  {
    filename: files[0].filename,
    start: '2026-12-25 9:00:00 AM',
    end: '2026-12-25 9:30:00 AM',
    character: 'Bill',
  },
]);
same([known[0].character, known[0].end.getMinutes()], ['Bill', 30], 'and by what is in them');
same(
  groupLogs(known, now).reduce((n, g) => n + g.logs.length, 0),
  2,
  'all are in a group'
);

same(
  cutAt('a.b A.B axb', searchPattern('a.b', false)),
  ['', 'a.b', ' ', 'A.B', ' axb'],
  'a dot is a dot'
);
same(
  cutAt('a.b axb', searchPattern('a.b', true)),
  ['', 'a.b', ' ', 'axb', ''],
  'or anything, in a pattern'
);
same([searchPattern('(', true), searchPattern(' ', false)], [null, null], 'no pattern');
same(cutAt('abc', searchPattern('x*', true)), ['abc'], 'a pattern that finds nothing at all');

if (failures > 0) {
  console.error(`${failures} of ${checks} log view checks failed`);
  process.exit(1);
}
console.log(`${checks}/${checks} log view checks passed`);
