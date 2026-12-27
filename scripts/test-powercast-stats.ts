/** The sums behind the powercast journal's large window (lib/powercastStats.ts) */
import { byModifier, chanceOfBest, likelyChance, type Powercast } from '../src/lib/powercasts';
import { castingMs, castsToTell, rowsShown, runGroups, runsOf, sayCasts } from '../src/lib/powercastStats'; // prettier-ignore

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}
let at = 1_000_000_000_000;
/** So many casts at a modifier, every `each`th a success */
const cast = (modifier: number, casts: number, each = 0): Powercast[] =>
  Array.from({ length: casts }, (_, i) => ({
    at: (at += 30_000),
    power: (1000 + modifier) * 100,
    count: 1000,
    improved: each > 0 && (i + 1) % each === 0,
  }));

const casts = [...cast(0, 100, 10), ...cast(1, 100, 11), ...cast(5, 100), ...cast(-4, 12)];
const rows = byModifier(casts);
same(rows.map((r) => [r.modifier, r.casts, r.improved]), [[-4, 12, 0], [0, 100, 10], [1, 100, 9], [5, 100, 0]], 'the rows'); // prettier-ignore

// ── Time and runs ────────────────────────────────────────────────
same(castingMs(casts), 311 * 30_000, 'from cast to cast');
same(castingMs([casts[0], { ...casts[1], at: casts[0].at + 3_600_000 }]), 0, 'an hour off is no casting'); // prettier-ignore
const runs = runsOf([...cast(0, 7, 3), ...cast(0, 4, 4)]);
same([runs.done, runs.open], [[3, 3, 5], 0], 'casts up to each success');
same(runsOf(cast(0, 5)), { done: [], open: 5 }, 'none yet');
const groups = runGroups(runsOf(casts), 19 / 312);
same(
  groups.reduce((n, g) => n + g.runs, 0),
  19,
  'every success is in a group'
);
same(Math.round(groups.reduce((n, g) => n + g.expected, 0)), 19, 'and luck has as many');
same(groups[groups.length - 1].to, null, 'the last is open');
same(runGroups({ done: [], open: 4 }, 0), [], 'nothing to show without a success');

// ── How sure ─────────────────────────────────────────────────────
const [low, high] = likelyChance(rows[1], rows);
same(low < 0.1 && high > 0.1 && low > 0.05 && high < 0.16, true, 'around what it gave');
const [, few] = likelyChance(rows[0], rows);
const [, many] = likelyChance(rows[3], rows);
same(few > many, true, 'fewer casts leave more open');
const sum = rows.reduce((s, r) => s + chanceOfBest(r, rows), 0);
same(Math.abs(sum - 1) < 0.02, true, 'one of them is the best');
same(castsToTell(rows[1], rows[1]), null, 'equal ones can never be told apart');
same(castsToTell(rows[1], rows[3])! < 100, true, 'a clear difference soon is');
same(
  rowsShown(rows, 3).map((r) => r.modifier),
  [0, 1, 5],
  'too many: those with the most casts'
);

// ── In words ─────────────────────────────────────────────────────
const said = sayCasts(rows, runsOf(casts));
same(said.some((s) => s.startsWith('+5 and higher: nothing in 100 casts. If')), true, 'hopeless ones'); // prettier-ignore
same(said.some((s) => s.startsWith('-4 and lower') && s.endsWith('can still be luck.')), true, 'not enough to say so'); // prettier-ignore
same(
  said.some((s) => s.startsWith('0 and +1 are')),
  true,
  'two that are close'
);
same(sayCasts(byModifier(cast(0, 50)), runsOf(cast(0, 50))), [], 'without a success nothing');

console.log(`${checks - failures}/${checks} powercast stats checks passed`);
process.exit(failures ? 1 : 0);
