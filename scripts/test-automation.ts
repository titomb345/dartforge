/**
 * Aliases, triggers and timers: switching them alone, by group and by name,
 * what a draft saves, how the list reads, "Try it", and what the engines do
 * with scripts, chains and lines that come in blocks.
 */
import { draftOf, isChanged, toSave, whyNot } from '../src/lib/automationDraft';
import {
  groupSwitch,
  newAlias,
  newTimer,
  newTrigger,
  switchByName,
  switched,
  switchGroupByName,
  type AutoItem,
  type ItemScope,
  type ItemStore,
} from '../src/lib/automationItems';
import {
  clashes,
  cutAtMatches,
  flatBody,
  groupsOf,
  groupState,
  matchesSearch,
  rivals,
  whatItDoes,
  withDraft,
  looksRegex,
} from '../src/lib/automationList';
import {
  strayWords,
  tryAlias,
  tryTimer,
  tryTrigger,
  type Reads,
  type Trial,
} from '../src/lib/automationPreview';
import { RunLog, Stopped } from '../src/lib/automationRuns';
import { expandInput } from '../src/lib/aliasEngine';
import type { CommandRunner } from '../src/lib/commandUtils';
import { checkScript, runScript } from '../src/lib/scriptEngine';
import {
  paintLine,
  readHighlight,
  TEXT_COLORS,
  textCode,
  textHex,
  writeHighlight,
} from '../src/lib/triggerColors';
import { matchTriggers, resetTriggerCooldowns } from '../src/lib/triggerEngine';
import type { Alias } from '../src/types/alias';
import type { Timer } from '../src/types/timer';
import type { Trigger } from '../src/types/trigger';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const alias = (pattern: string, body: string, more: Partial<Alias> = {}): Alias => ({
  ...newAlias(),
  id: `a-${pattern}-${body}`,
  pattern,
  body,
  ...more,
});
const trigger = (pattern: string, more: Partial<Trigger> = {}): Trigger => ({
  ...newTrigger(),
  id: `t-${pattern}`,
  pattern,
  ...more,
});
function storeOf<T extends AutoItem>(own: T[], everyones: T[] = []) {
  const store = {
    merged: [...own, ...everyones],
    change(ids: string[], how: (i: T) => T) {
      store.merged = store.merged.map((i) => (ids.includes(i.id) ? how(i) : i));
    },
  };
  return store as typeof store & ItemStore<T>;
}

// --- on and off ------------------------------------------------------------------
const doors = [
  alias('n', '1', { enabled: true }),
  alias('s', '2', { enabled: false }),
  alias('e', '3', { enabled: true }),
];
const on = (items: AutoItem[]) => items.map((i) => (i.enabled ? 1 : 0)).join('');
let after = doors.map(groupSwitch(doors, false));
same(on(after), '000', 'a group off');
same(on(after.map(groupSwitch(after, true))), '101', 'on again: those that were on');
same(on(after.map(groupSwitch(after, true, true))), '111', 'every one of them');
const alone = after.map((i, n) => (n === 0 ? switched(switched(i, true), false) : i));
same(on(alone.map(groupSwitch(alone, true))), '001', 'one switched by itself since then stays off');
const allOff = doors.map((d) => switched(d, false));
same(on(allOff.map(groupSwitch(allOff, true))), '111', 'nobody remembered: all on');
const names = storeOf<Trigger>([
  trigger('x', { name: 'Tells', enabled: false }),
  trigger('y', { name: 'tells', enabled: false, group: 'AFK' }),
]);
switchByName(names, 'TELLS', true);
switchByName(names, 'TELLS', true);
same(on(names.merged), '11', 'a script twice: both of the name, never back off');
switchGroupByName(names, 'afk', false);
same(on(names.merged), '10', 'a group whatever its capitals');

const four = ['a', 'b', 'c', 'd'].map((id) => ({ ...alias(id, ''), id, enabled: id !== 'd' }));
const off = (list: Alias[]) => list.map(groupSwitch(list, false));
const one = off(four).map((i) => (i.id === 'b' ? switched(i, true) : i));
const again = off(one);
same(
  again.map(groupSwitch(again, true)).map((i) => +i.enabled),
  [0, 1, 0, 0],
  'on again: as it was the last time, not the time before'
);
same(
  [
    '^You (\\w+)',
    'a|b',
    '(north|south)',
    'You feel .* now',
    'What? (really)',
    'hp 5.5',
    "say '$1'",
  ].map(looksRegex),
  [true, false, true, true, false, false, false],
  'plain words, or a regex by mistake'
);

// --- a draft ---------------------------------------------------------------------
const draft = draftOf(doors[0], 'global');
same(isChanged(draft), false, 'opened: nothing changed');
same(
  isChanged({ ...draft, item: { ...draft.item, name: '', temporary: undefined } }),
  false,
  'empty is the same as left out'
);
same(isChanged({ ...draft, scope: 'character' }), true, 'for whom it works is a change');
const saved = toSave('alias', { ...draft, item: { ...draft.item, pattern: ' nn ' } } as never, {
  ...doors[0],
  enabled: false,
  offWithGroup: true,
}) as Alias;
same(
  [saved.pattern, saved.enabled, saved.offWithGroup],
  ['nn', false, true],
  'its switch is as it stands in the list by now'
);
const his = draftOf(doors[0], 'character', false, 'tester');
same(whyNot('alias', his, 'tester'), null, 'his own, with him playing');
same(whyNot('alias', his, 'garen')?.slice(0, 20), 'It belongs to Tester', 'not into another list');
same(whyNot('alias', draftOf(newAlias(), 'global'), 'jane') !== null, true, 'empty: not yet');
same(whyNot('alias', draftOf(doors[0], 'character'), null) !== null, true, 'nobody logged in');
same(
  whyNot('trigger', draftOf(trigger('a', {}), 'global'), null),
  null,
  'a trigger may do nothing'
);
same(
  whyNot('trigger', draftOf(trigger('(', { matchMode: 'regex' }), 'global'), null) !== null,
  true,
  'a regex with a mistake'
);
const block = trigger('start', { multiLine: true, endPattern: 'end' });
same(
  whyNot('trigger', draftOf({ ...block, endPattern: '' }, 'global'), null) !== null,
  true,
  'end'
);
const single = toSave('trigger', draftOf({ ...block, multiLine: undefined }, 'global'), block);
same('endPattern' in JSON.parse(JSON.stringify(single)), false, 'back to one line');

// --- the list --------------------------------------------------------------------
const items = [
  alias('b', 'x', { group: 'combat' }),
  alias('a', 'x', { group: 'Combat' }),
  alias('z', 'x', { group: 'AFK' }),
];
same(
  groupsOf('alias', items).map((g) => [g.label, g.items.map((i) => i.pattern)]),
  [
    ['AFK', ['z']],
    ['Combat', ['a', 'b']],
  ],
  'groups and rows by name, capitals as they were typed'
);
same(groupState(doors, false), '2 of 3 on', 'some of a group on');
same(flatBody('one\n\ntwo;;three', ';;'), 'one;; two;; three', 'commands on one line');
same(whatItDoes('trigger', trigger('x', { highlight: '31' }), ';;'), 'color', 'only a color');
const twice = [alias('rt', 'own'), alias('RT', 'all'), alias('rt', 'off', { enabled: false })];
same(clashes(twice).get(twice[0].id), 2, 'two that want the same words, not the one that is off');
same(
  rivals(twice[0], twice).map((a) => a.body),
  ['all'],
  'and which'
);
same(matchesSearch(alias('x', 'kill Rat'), 'rat'), true, 'a search looks at the commands');
same(cutAtMatches('a Crab crab', 'crab'), ['a ', 'Crab', ' ', 'crab', ''], 'marked');
same(
  readHighlight(writeHighlight({ text: '33', behind: '#102030' })),
  { text: '33', behind: '#102030' },
  'a color with one behind it, there and back'
);
same(textHex(textCode('#a1b2c3')), '#a1b2c3', 'any color');
same(
  TEXT_COLORS.map((c) => paintLine('x', c.code)),
  TEXT_COLORS.map((c) => `\x1b[${textCode(c.hex)}mx\x1b[0m`),
  'the ones to choose from come out as they look, not as the theme has them'
);
same(textHex(null), null, 'none');
same(
  paintLine('A \x1b[1;31mred\x1b[0m hat', '33'),
  '\x1b[38;2;255;255;85mA red hat\x1b[0m',
  'the whole line in the color, not up to the first of the game'
);
same(
  paintLine('A \x1b[31mred\x1b[0m hat', '48;2;1;2;3'),
  '\x1b[48;2;1;2;3mA \x1b[31m\x1b[48;2;1;2;3mred\x1b[0m\x1b[48;2;1;2;3m hat\x1b[0m',
  'only something behind it: all along, and the letters keep their colors'
);

// --- the engines -----------------------------------------------------------------
const script = alias('hi', "await send('say hi ' + $1);", { bodyMode: 'script' });
const chain = alias('both', 'hi bob\nwave', { matchMode: 'exact' });
const expand = (input: string, aliases: Alias[], separator = ';;') =>
  expandInput(input, aliases, {
    enableSpeedwalk: true,
    activeCharacter: 'jane',
    separator,
  }).commands.map((c) => (c.type === 'send' ? c.text : c.type));
same(expand('both', [script, chain]), ['script', 'wave'], 'a script in a chain is run, not sent');
same(
  expand('go', [alias('go', 'north\nsouth', { matchMode: 'exact' })], '&&'),
  ['north', 'south'],
  'lines keep their first letters'
);
const sword = { ...alias('gt', 'x'), bodyMode: 'script' as const };
const finds = { ...alias('foo (.*)', 'x', { matchMode: 'regex' }), bodyMode: 'script' as const };
const kinds = (text: string) =>
  expandInput(text, [sword, finds]).commands.map((c) =>
    c.type === 'script' ? `<${c.args.join(' ')}>` : c.type === 'send' ? c.text : c.type
  );
same(
  [kinds('gt sword\nlook\nwear sword'), kinds('look\nfoo bar\nwear x'), kinds('gt a;;b')],
  [['<sword>', 'look', 'wear sword'], ['look', '<bar>', 'wear x'], ['<a;;b>']],
  'a script takes its own line of a list, and all of it'
);
resetTriggerCooldowns();
const tell = trigger('Ned tells', { multiLine: true, endPattern: "'$", cooldownMs: 60_000 });
const feed = (line: string) => matchTriggers(line, line, [tell]).matches.length;
same(
  [feed("Ned tells you, 'one"), feed("two'"), feed("Ned tells you, 'three'")],
  [0, 1, 0],
  'a block waits like any other'
);

// --- "Try it" --------------------------------------------------------------------
const reads: Reads = {
  getVariables: () => [],
  getSkillCount: () => 7,
  findSkill: (n) => (n === 'dpd' ? "delior's_pocket_dimension" : ''),
  getGameTime: () => ({}) as never,
  getCounter: () => null,
  getMovementMode: () => 'normal',
  isMuted: () => false,
  readFile: async () => 'text',
};
const tools = {
  aliases: [script, chain],
  separator: ';;',
  enableSpeedwalk: true,
  activeCharacter: 'jane',
  globalScript: 'function twice(x) { return x + x; }',
  reads,
};
const lines = async (trial: Trial | null) => {
  if (!trial) return null;
  const tried = trial.script ? await trial.run() : await trial.tried;
  return [
    ...tried.lines.map(
      (l) => (l.sent ? l.text : `(${l.text})`) + (l.times > 1 ? ` x${l.times}` : '')
    ),
    ...(tried.cut ? ['...'] : []),
    ...(tried.error ? [`! ${tried.error.message}`] : []),
  ];
};
const book = (own: Alias[], everyones: Alias[]) => {
  const by = (list: Alias[]) => Object.fromEntries(list.map((a) => [a.id, a]));
  return { character: by(own), global: by(everyones) };
};
const tried = (draft: Alias, scope: ItemScope, line: string, own: Alias[], all: Alias[]) =>
  tryAlias(draft, withDraft(draft, scope, book(own, all)), line, tools);
const typed = tried(
  alias('gt', 'get $* from corpse'),
  'global',
  'gt long sword',
  [],
  tools.aliases
);
same(typed.hit && (await lines(typed.trial)), ['get long sword from corpse'], 'an alias');
const mine = tried(alias('hi', 'mine'), 'global', 'hi', [], tools.aliases);
same(!mine.hit && mine.other?.id, script.id, 'an older one is first');
same(
  tried(alias('hi', 'x'), 'character', 'hi', [], tools.aliases).hit,
  true,
  'not before your own'
);
const seen = tryTrigger(
  trigger('(\\w+) attacks you', {
    matchMode: 'regex',
    body: 'kill $1\nboth',
    replacement: '** $1 **',
  }),
  'Rat attacks you!',
  tools
);
same(seen?.shown, '** Rat **', 'the line it shows instead');
same(await lines(seen!.trial), ['kill Rat', 'say hi bob', 'wave'], 'with the aliases it calls');
same(tryTrigger(trigger('cat'), 'Rat', tools), null, 'does not go off');
const asScript = (body: string) =>
  tryTimer({ ...newTimer(), name: 'x', body, bodyMode: 'script' } as Timer, tools);
same(
  await lines(asScript("await send(twice('a')); echo(getSkillCount('x'));")),
  ['aa', '(shows you: 7)'].map((l) => l),
  'a script, with the shared functions'
);
same(
  (await lines(asScript("await send('a'); nothere();")))?.[1]?.includes('nothere is not defined'),
  true,
  'and its mistake'
);
// What running scripts leave in the window still talks to the game
const real = globalThis as unknown as Record<string, unknown>;
let reached = 0;
real.live = async () => void reached++;
real.live2 = { go: () => void reached++ };
real.times = { last: 5 };
real.stamp = 7;
same(
  await lines(
    asScript(
      'await live(); await window.live(); live2.go(); leaked = 1; times.last = 9; window.stamp++;' +
        "await send('t' + times.last + stamp + leaked);"
    )
  ),
  ['(uses live, which is left out here)', '(uses live2, which is left out here)', 't981'],
  'it is not called by a try'
);
same(
  [reached, 'leaked' in real, real.times, real.stamp],
  [0, false, { last: 5 }, 7],
  'and nothing in the window changes'
);
for (const name of ['live', 'live2', 'times', 'stamp']) delete real[name];
same(
  await lines(
    asScript(
      "await new Promise((r) => setTimeout(r, 1000)); await send('a'); setTimeout(() => send('b'), 2000);"
    )
  ),
  ['(goes on after 1 s)', 'a', '(goes on after 2 s)', 'b'],
  'a script that waits by itself'
);
same(
  (await lines(asScript('const again = () => setTimeout(again, 10); again();')))?.length,
  1,
  'one that sets itself again ends'
);
same(
  (await lines(asScript("setTimeout(() => nothere(), 5); await send('a');")))?.at(-1)?.slice(0, 1),
  '!',
  'a mistake in what it does later'
);
const loop = await lines(asScript('while (true) await send("a" + Math.random());'));
same([loop!.length, loop!.at(-1)], [101, '...'], 'a loop ends by itself');
same(checkScript('await send("a");'), null, 'a script that reads well');
same(checkScript('const a = 1;\nif (a {')?.line, 2, 'where the mistake is');
const stray = (kind: 'timer' | 'trigger', body: string, more: object = {}) =>
  strayWords(kind, { ...trigger('x', more), body } as never, ';;')?.slice(0, 11) ?? null;
same(stray('timer', 'say $1'), '$1 means no', 'a word that means nothing in a timer');
same(stray('trigger', 'say $1'), '$1 is empty', 'or not without a regex');
same(stray('trigger', 'say $1', { matchMode: 'regex' }), null, 'but with one');
same(stray('timer', 'wear cloak; smile'), 'A single ; ', 'what looks like two commands');
same(stray('timer', 'say hi ;)\nwave;;nod'), null, 'and what does not');

// --- what went off, and the stop ---------------------------------------------------
const log = new RunLog();
log.went('trigger', 'a', 0);
log.went('alias', 'b', 1000);
log.went('trigger', 'a', 2000);
same(
  log.latest().map((r) => [r.id, r.times]),
  [
    ['a', 2],
    ['b', 1],
  ],
  'the latest first, counted'
);
const sent: string[] = [];
const runner = log.stoppable({ send: async (t: string) => void sent.push(t) } as CommandRunner);
await runner.send('one');
log.stopAll();
const error = await Promise.resolve(runner.send('two')).catch((e) => e);
same(
  [sent, error instanceof Stopped, log.paused],
  [['one'], true, true],
  'what still runs ends too'
);
log.startAll();
const soon = new Promise((resolve) => setTimeout(resolve, 20, 'hangs'));
const old = await Promise.race([runner.send('three').catch((e) => e), soon]);
same([old, log.paused], ['hangs', false], 'a loop that tries again does not spin for ever');
const echoes: string[] = [];
const quiet = log.stoppable({ echo: (t: string) => void echoes.push(t) } as CommandRunner);
const ticking = runScript(
  { kind: 'timer', name: 'x' },
  'while (true) { echo("tick"); await delay(5); }',
  {},
  quiet,
  ''
);
await new Promise((resolve) => setTimeout(resolve, 30));
log.stopAll();
await ticking;
same(echoes.length > 1, true, 'a script that sends nothing ends too');
log.failed('a', 'wrong');
log.mended('a');
same(log.errorOf('a'), undefined, 'a mended script has no error');
for (let n = 0; n < 12; n++) log.went('timer', 'slow', n * 5000);
same([log.of('slow')?.times, log.of('slow')?.fast], [12, 1], 'often is not the same as fast');

if (failures) process.exit(1);
console.log(`${checks}/${checks} automation checks passed`);
