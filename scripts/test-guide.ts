/**
 * The Guide: its texts hang together, and a question finds what answers it
 */
import {
  ALL_ITEMS,
  around,
  cutAtWords,
  gist,
  guideWords,
  paragraphs,
  searchGuide,
} from '../src/lib/guideSearch';
import { HELP_CATEGORIES, NEW_ITEMS, QUICK_TOUR_STEPS } from '../src/lib/helpContent';
import { readdirSync, readFileSync } from 'node:fs';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// ── The texts ────────────────────────────────────────────────────
const titles = new Set(ALL_ITEMS.map((i) => i.title));
same(
  NEW_ITEMS.filter((n) => !titles.has(n.title)).map((n) => n.title),
  [],
  'what is new names an item that exists'
);
for (const c of HELP_CATEGORIES)
  same(new Set(c.items.map((i) => i.title)).size, c.items.length, `${c.title}: no title twice`);
const twice = HELP_CATEGORIES.flatMap((c) => c.items).filter(
  (i) => ALL_ITEMS.find((a) => a.title === i.title)?.description !== i.description
);
same(
  twice.map((i) => i.title).filter((t) => t !== 'Terminal font zoom'),
  [],
  'the same title in two sections tells the same'
);
const texts = ALL_ITEMS.map((i) => `${i.title} ${i.description}`).join('\n');
same(/[—–]/.test(texts), false, 'no long dashes');
same(
  /Appearance|Portrait Mode|Global Script|Numpad Mappings|Settings →/.test(texts),
  false,
  'no names of places that are gone'
);
const source = readdirSync('src/components')
  .map((f) => readFileSync(`src/components/${f}`, 'utf8'))
  .join('\n');
const app = source + readFileSync('src/App.tsx', 'utf8');
const lost = [
  ...new Set([...ALL_ITEMS, ...QUICK_TOUR_STEPS].flatMap((i) => i.helpId ?? [])),
].filter(
  (id) =>
    !app.includes(`data-help-id="${id}"`) &&
    !(id.startsWith('toolbar-') && new RegExp(`['"\`]${id.slice(8)}['"\`]`).test(app))
);
same(lost, [], 'everything "Show me" points at is somewhere');

// ── The search ───────────────────────────────────────────────────
same(
  guideWords('How do I mute the animals?'),
  ['mute', 'animal'],
  'a question without its small words'
);
same(guideWords('what is'), ['what', 'is'], 'unless there is nothing else');
const first = (q: string) => searchGuide(q)[0]?.title;
for (const [question, answer] of [
  ['how do I mute someone', 'Mute someone in chat'],
  ['travel to another town', 'Travel between towns'],
  ['box', 'Demon boxes on the town map'],
  ['wrap', 'Word wrap'],
  ['/door', '/door'],
  ['pin a panel', 'Pinning panels'],
  ['switch character', 'Quick character switch'],
  ['how do I silence a player', 'Mute someone in chat'],
  ['repeat a command every minute', 'Timers panel'],
  ['send several commands at once', 'Command chaining'],
  ['play a sound on a tell', 'Sound alerts'],
  ['repeat the last command', 'Earlier commands'],
  ['copy my settings to another computer', 'Backups and where your files are'],
  ['where are the log files', 'Backups and where your files are'],
  ['highlight a word', 'Triggers'],
])
  same(first(question), answer, question);
same(searchGuide('xyzzy').length, 0, 'nothing found');
same(searchGuide('').length, 0, 'nothing asked');
same(searchGuide('mute xyzzy').length > 0, true, 'a word that is nowhere does not hide the rest');

// ── The pieces ───────────────────────────────────────────────────
const text = 'One is short. Two is "short." Three costs 1.5 coins. (Four too.) Five?';
same(paragraphs(text, 10_000), [text], 'nothing gets lost');
same(paragraphs(text, 30).join(' '), text, 'nor in many pieces');
same(
  ALL_ITEMS.filter((i) => paragraphs(i.description).join(' ') !== i.description).length,
  0,
  'for no item'
);
same(gist('One is short. Two is not so short.', 20), 'One is short.', 'the gist');
same(
  [around('A box here', ['box']), around(`${'word '.repeat(20)}then a box`, ['box'])],
  ['A box here', '… word word word then a box'],
  'one line of where it was found'
);
same(cutAtWords('Demon Boxes', ['box']), ['Demon ', 'Box', 'es'], 'what is marked');

if (failures > 0) {
  console.error(`${failures} of ${checks} guide checks failed`);
  process.exit(1);
}
console.log(`${checks}/${checks} guide checks passed`);
