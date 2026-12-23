/**
 * What the per-line and per-room code keeps instead of working it out again
 * must equal the full computation: the map's counters, the prepared trigger
 * and alias lists, the joined gag patterns, and word wrap's copied runs.
 *
 *   npx tsx scripts/test-pipeline-caches.ts
 */
import { HexMapStore } from '../src/lib/hexMap';
import { matchTriggers, resetTriggerCooldowns } from '../src/lib/triggerEngine';
import { expandInput } from '../src/lib/aliasEngine';
import { GAG_GROUPS, DEFAULT_GAG_GROUPS, shouldGagLine } from '../src/lib/gagPatterns';
import { newWrapState, wrapChunk } from '../src/lib/wordWrap';
import { trimLineEnd } from '../src/lib/lineUtils';
import type { Trigger } from '../src/types/trigger';
import type { Alias } from '../src/types/alias';

let failed = 0;
function check(ok: boolean, what: string): void {
  if (ok) return;
  failed++;
  console.error(`FAIL ${what}`);
}

/** Repeatable random numbers (mulberry32) */
let seed = 12345;
function rnd(n: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
}

// --- Map counters -----------------------------------------------------------

function countersHold(map: HexMapStore, when: string): void {
  let visited = 0;
  const islands = new Set<number>();
  for (const c of map.allCells()) {
    if (c.visited) visited++;
    islands.add(c.island);
  }
  check(map.visitedCount === visited, `${when}: ${map.visitedCount} visited, really ${visited}`);
  check(map.islandCount === islands.size, `${when}: ${map.islandCount} islands of ${islands.size}`);
}

let map = new HexMapStore();
let merges = 0;
for (let i = 0; i < 5000; i++) {
  const at = [rnd(4), rnd(9), rnd(9)] as const;
  const op = rnd(1000);
  if (op < 500) map.paint(...at, 'plains', i);
  else if (op < 900) map.markVisited(...at, '', i);
  else if (op < 950) map.setAddr(...at, `a${rnd(200)}`, i);
  else if (op < 980) {
    map.mergeIslands(at[0], { q: 0, r: 0 }, rnd(4), { q: rnd(3), r: rnd(3) });
    merges++;
  } else if (op < 995) map = HexMapStore.deserialize(JSON.parse(JSON.stringify(map.serialize())));
  else map.clear();
  // Not after every step: a counter must also be right when first asked late
  if (rnd(3) === 0) countersHold(map, `step ${i}`);
}
check(merges > 50, 'islands were joined');

// --- Triggers and aliases: an edit replaces the list ------------------------

const trigger = (id: string, over: Partial<Trigger>): Trigger => ({
  id,
  pattern: id,
  matchMode: 'substring',
  body: '',
  enabled: true,
  group: '',
  cooldownMs: 0,
  gag: false,
  highlight: null,
  createdAt: '',
  updatedAt: '',
  ...over,
});
const fired = (line: string, list: Trigger[]) =>
  matchTriggers(line, line, list)
    .matches.map((m) => `${m.trigger.id}(${m.captures.join('|')})`)
    .join(' ');

resetTriggerCooldowns();
const list = [
  trigger('re', { matchMode: 'regex', pattern: '(o)rc' }),
  trigger('sub', { pattern: 'ORC' }),
  trigger('exact', { matchMode: 'exact', pattern: 'An Orc' }),
  trigger('off', { pattern: 'orc', enabled: false }),
  trigger('bad', { matchMode: 'regex', pattern: '(' }),
];
const warn = console.warn;
console.warn = () => {};
check(fired('An Orc', list) === 'exact(An Orc) sub(Orc) re(Orc|O)', 'fire order and captures');
check(fired('an orc', list) === 'sub(orc) re(orc|o)', 'exact minds the case, the others do not');
const edited = list.map((t) => (t.id === 'off' ? { ...t, enabled: true } : t));
check(fired('an orc', edited) === 'sub(orc) off(orc) re(orc|o)', 'an enabled trigger fires');
const changed = list.map((t) => (t.id === 'sub' ? { ...t, pattern: 'elf' } : t));
check(fired('an elf', changed) === 'sub(elf)', 'an edited pattern counts');
check(fired('an elf', list) === '', 'the list before the edit is as it was');
console.warn = warn;

const block = [
  trigger('block', { matchMode: 'regex', pattern: '^Start (\\w+)', multiLine: true, gag: true }),
];
block[0].endPattern = 'End$';
check(matchTriggers('Start one', 'Start one', block).blockGag, 'a gagged block opens');
check(matchTriggers('middle', 'middle', block).blockGag, 'and goes on');
check(fired('The End', block) === 'block(Start one|one)', 'and fires at its end');

const alias = (id: string, over: Partial<Alias>): Alias => ({
  id,
  pattern: id,
  matchMode: 'prefix',
  body: '',
  enabled: true,
  group: '',
  createdAt: '',
  updatedAt: '',
  ...over,
});
const sent = (input: string, aliases: Alias[]) =>
  expandInput(input, aliases)
    .commands.map((c) => (c.type === 'send' ? c.text : c.type))
    .join(',');
const aliases = [
  alias('r', { matchMode: 'regex', pattern: '^go', body: 'regex $1' }),
  alias('p', { pattern: 'GO', body: 'prefix $*' }),
  alias('e', { matchMode: 'exact', pattern: 'go home', body: 'exact' }),
];
check(sent('Go Home', aliases) === 'exact', 'exact alias first');
check(sent('go to town', aliases) === 'prefix to town', 'then prefix');
check(sent('goto town', aliases) === 'regex town', 'then regex, with the words after the first');
const without = aliases.map((a) => (a.id === 'p' ? { ...a, enabled: false } : a));
check(sent('go to town', without) === 'regex to', 'a disabled alias is passed over');

// --- Gag groups: one regex each, the same verdict as pattern by pattern -----

/** A line the pattern matches: groups take their first choice */
function sample(source: string): string {
  let s = source.replace(/^\^/, '');
  while (/\([^()]*\)/.test(s)) s = s.replace(/\(([^()]*)\)/, (_, g: string) => g.split('|')[0]);
  return s
    .replace(/\[\\w'\]\+|\\w\+/g, 'Rex')
    .replace(/\.\*/g, 'x')
    .replace(/\\\./g, '.');
}
let samples = 0;
const lines = ['', 'You hit the orc.', 'Rex', 'a Rex brays.', 'Zulianx says hi', '> Rex brays.'];
for (const { patterns } of GAG_GROUPS) {
  for (const p of patterns) {
    const line = sample(p.source);
    check(p.test(line), `sample of ${p.source}: "${line}"`);
    samples++;
    lines.push(line, `x${line}`, `> > ${line} more`, line.slice(0, -1), line.toUpperCase());
  }
}
check(samples > 100, 'samples for the gag patterns');
for (const { id, patterns } of GAG_GROUPS) {
  const only = { ...DEFAULT_GAG_GROUPS, [id]: true };
  for (const line of lines) {
    const cleaned = line.replace(/^(?:> )+/, '');
    const want = cleaned !== '' && patterns.some((p) => p.test(cleaned));
    check(shouldGagLine(line, only) === want, `gag ${id}: "${line}" should be ${want}`);
  }
}

// --- Word wrap --------------------------------------------------------------

const PIECES = ['a', 'word', ' ', '  ', '\r\n', '\n', '\t', '\b', '\x1b[1;32m', '\x1b[0m', '\x07'];
PIECES.push('\x1b]0;t\x07', '\x1b', '[', 'averyverylongword', '\x7f', 'é');
/** What must survive wrapping: everything but the breaks and spaces */
const ink = (s: string) => s.replace(/[ \r\n]/g, '');
for (let round = 0; round < 400; round++) {
  const width = [0, 5, 12][rnd(3)];
  let text = '';
  for (let i = rnd(60); i >= 0; i--) text += PIECES[rnd(PIECES.length)];
  const whole = newWrapState();
  const out = wrapChunk(text, width, whole);
  if (width === 0) check(out === text, 'wrap off changes nothing');
  check(ink(out) === ink(text), 'wrap loses no text');
  // One character at a time and with wrap off, the state must come out alike
  const off = newWrapState();
  wrapChunk(text, 0, off);
  const single = newWrapState();
  for (const ch of text) check(wrapChunk(ch, 0, single) === ch, 'wrap off, one by one');
  check(JSON.stringify(single) === JSON.stringify(off), 'wrap state does not depend on the cut');
}
check(wrapChunk('one two three', 8, newWrapState()) === 'one two \r\nthree', 'a word moves down');
check(
  wrapChunk('12345678 90', 8, newWrapState()) === '12345678\r\n90',
  'a space becomes the break'
);
check(wrapChunk('1234567890', 4, newWrapState()) === '1234\r\n5678\r\n90', 'a long word is cut');
const full = { ...newWrapState(), col: 4 };
check(wrapChunk('ab', 4, full) === '\r\nab', 'a break before a chunk of its own');

for (const s of ['', '\r\n', '  a  \r\n', 'a\r', 'a\n\n\r', 'a\r\nb', 'a']) {
  check(trimLineEnd(s) === s.replace(/[\r\n]+$/, ''), `line end of ${JSON.stringify(s)}`);
}

if (failed > 0) {
  console.error(`${failed} checks failed`);
  process.exit(1);
}
console.log('pipeline caches: all checks passed');
