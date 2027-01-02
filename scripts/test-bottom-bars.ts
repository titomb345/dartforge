/**
 * The box under the game: quick buttons with what runs beside them, vitals and
 * the command line. What waits during an action stays short however much it is,
 * and the history finds a command, puts it on the line and pins it.
 */
import { parseHTML } from 'linkedom';
import { ActionBlocker } from '../src/lib/actionBlocker';
import { executeCommands, type CommandRunner } from '../src/lib/commandUtils';
import { ON_DANGER, readable } from '../src/lib/readable';
import { DEFAULT_FILTER_FLAGS, OutputFilter } from '../src/lib/outputFilter';
import { beliefOf, matchAlignmentLine } from '../src/lib/alignmentPatterns';
import { findCommands } from '../src/lib/commandSearch';
import { splitLabel } from '../src/lib/quickButtons';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// ── The queue ───────────────────────────────────────────────
const blocker = new ActionBlocker();
let changes = 0;
blocker.onChange = () => changes++;
blocker.block({ key: 'manual', label: 'Manual', pattern: /^$/ });
for (const c of ['n', 'e', 'n', 'look']) blocker.enqueue(c);
const before = blocker.getState();
same(before.queue, ['n', 'e', 'n', 'look'], 'the state names what waits');
blocker.remove(2, 'n');
same(blocker.getState().queue, ['n', 'e', 'look'], 'the second n is taken out, not the first');
same(before.queue.length, 4, 'a state handed out does not change');
const at = changes;
blocker.remove(1, 'look');
blocker.remove(9, 'x');
same([blocker.queueLength, changes], [3, at], 'the queue moved on: nothing is taken out');
blocker.clearQueue();
same([blocker.blocked, blocker.queueLength], [true, 0], 'dropping them all keeps the block');
const dropped: string[][] = [];
blocker.onDropped = (c) => dropped.push(c);
for (const c of ['a', 'b', 'c']) blocker.enqueue(c);
blocker.remove(1, 'b');
blocker.reset();
blocker.reset();
blocker.block({ key: 'manual', label: 'Manual', pattern: /^$/ });
blocker.enqueue('d');
blocker.forceUnblock();
same(dropped, [['b'], ['a', 'c']], 'told of what will not go out, not of what does');

// ── A wait that outlives the connection ─────────────────────
{
  let connection = 1;
  const sent: string[] = [];
  const runner = {
    send: async (t: string) => void sent.push(t),
    wait: async () => void connection++,
    connection: () => connection,
    expand: (t: string) => [{ type: 'send', text: t }],
    getVariables: () => [],
    getSkillCount: () => 0,
    findSkill: () => '',
    echo: () => {},
  } as unknown as CommandRunner;
  const command = (text: string) => ({ type: 'send', text }) as const;
  await executeCommands([command('look'), { type: 'delay', ms: 9 }, command('say hi')], runner);
  same(sent, ['look'], 'what was left does not land in the next login');
}

// ── Search and labels ───────────────────────────────────────
const typed = ['cast heal @100', 'get all', 'Cast light', 'kill rat\nget all'];
same(findCommands(typed, ''), typed, 'no search: all');
same(findCommands(typed, 'CAST'), ['cast heal @100', 'Cast light'], 'any case');
same(findCommands(typed, 'all get'), ['get all', 'kill rat\nget all'], 'words in any order');
same(findCommands(typed, 'cast rat'), [], 'every word counts');
same(splitLabel('Announce: off'), ['Announce', 'off'], 'name and value');
same(splitLabel('Reset Counter'), null, 'no value');
same(splitLabel('Say:'), null, 'nothing after the colon');
same(splitLabel('A: b: c'), ['A', 'b: c'], 'the first colon parts them');

// ── The alignment's sign ───────────────────────────────────
const believes = (line: string) => beliefOf(matchAlignmentLine(line)!.level.alignment);
same(
  [
    'You believe in war.',
    'You are a zealot in peace.',
    'You firmly believe in a philosophy somewhere between passion and renewal.',
    "You don't feel strongly about anything.",
  ].map(believes),
  ['war', 'peace', 'passion', null],
  'a sign for each belief, and none without one'
);

// ── On the page ─────────────────────────────────────────────
const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const box = { left: 10, right: 1300, top: 800, bottom: 834, width: 1290, height: 34 };
window.HTMLElement.prototype.getBoundingClientRect = () => box as DOMRect;
window.HTMLElement.prototype.scrollIntoView = () => {};
Object.assign(window, { innerWidth: 1920, innerHeight: 1080, __TAURI_INTERNALS__: {} });
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  requestAnimationFrame: (f: () => void) => (f(), 0),
  Element: window.Element,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { CommandInput } = await import('../src/components/CommandInput');
const { RunningChips } = await import('../src/components/RunningChips');
const { CommandInputProvider } = await import('../src/contexts/CommandInputContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { SpotlightProvider } = await import('../src/contexts/SpotlightContext');

const did: string[] = [];
const base = {
  connected: true,
  loggedIn: true,
  passwordMode: false,
  skipHistory: false,
  recentLinesRef: { current: [] },
  activeTimers: [],
  initialHistory: ['look', 'cast heal @100', 'north'],
  onHistoryChange: (list: string[]) => did.push(`history ${list.join('|')}`),
  pinnedCommands: ['cast heal @100'],
  onTogglePinned: (c: string) => did.push(`pin ${c}`),
  actionBlocked: false,
  actionBlockLabel: null,
  actionQueue: [],
  onDropQueued: (i: number, c: string) => did.push(`drop ${i} ${c}`),
  onClearQueue: () => did.push('clear'),
  onReleaseQueue: () => did.push('release'),
  movementMode: 'normal',
  refreshTargets: [],
  channelState: { active: false },
  announceMode: 'off',
  onStopStudy: () => did.push('stop study'),
  onDoneBy: (c: string) => did.push(`done by ${c}`),
  onToggleTimer: (id: string) => did.push(`stop ${id}`),
};
const settings = {
  commandHistorySize: 500,
  numpadMappings: {},
  selectOnSend: false,
  showTimerBadges: true,
  hiddenTimerBadges: [],
};
const root = createRoot(window.document.getElementById('root')!);
const show = (state: object = {}) =>
  act(async () =>
    root.render(
      h(
        SpotlightProvider,
        null,
        h(
          PanelProvider,
          { layout: { left: [], right: [] }, activePanel: null, closePanel: () => {} } as never,
          h(
            AppSettingsProvider,
            { value: settings as never } as never,
            h(
              CommandInputProvider,
              { value: { ...base, ...state } as never } as never,
              h(RunningChips),
              h(CommandInput, {
                onSend: async (c: string) => {
                  // (Each takes its time: the next must wait for it)
                  if (c === 'slow') await new Promise((r) => setTimeout(r, 20));
                  did.push(`send ${c}`);
                },
                onReconnect: () => did.push('connect'),
              })
            )
          )
        )
      )
    )
  );
const one = (q: string) => window.document.querySelector(q) as unknown as HTMLElement;
const all = (q: string) => [...window.document.querySelectorAll(q)] as unknown as HTMLElement[];
const click = (el: Element) =>
  act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true }) as never));
const button = (title: string, within: ParentNode = window.document as never) =>
  [...within.querySelectorAll('button')].find(
    (b) => b.getAttribute('title') === title || b.textContent === title
  )!;
const took = () => did.splice(0);
/** What React has on the command line's box */
const lineBox = () =>
  Object.entries(one('textarea')).find(([k]) => k.startsWith('__reactProps'))![1] as unknown as {
    onChange: (e: unknown) => void;
    onKeyDown: (e: unknown) => void;
    placeholder: string;
  };
const propsOf = (el: Element) =>
  Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as unknown as Record<
    string,
    (e: unknown) => void
  >;
const typeLine = (value: string) => act(async () => lineBox().onChange({ target: { value } }));
const key = (k: string, code = k) =>
  act(async () => lineBox().onKeyDown({ key: k, code, preventDefault: () => {} }));
const line = () => (one('textarea') as HTMLTextAreaElement).value;

await show();
same(
  [one('[data-blocked-info]'), one('[data-paused]')],
  [null, null],
  'free: nothing about waiting'
);
same(one('[data-help-id="running-chips"]').children.length, 0, 'nothing runs: no chips');

await show({ actionBlocked: true, actionBlockLabel: 'Studying' });
same(one('[data-blocked-info]').textContent, 'Studying', 'blocked, nothing waits');
same(!!one('[data-paused]'), true, 'a pause sign in place of the >');
const queue = ['n', 'get all', ...Array(12).fill('e')];
await show({ actionBlocked: true, actionBlockLabel: 'Studying', actionQueue: queue.slice(0, 2) });
same(one('[data-blocked-info]').textContent, 'next:\u00a0n, get allStudying', 'two: both named');
await show({ actionBlocked: true, actionBlockLabel: 'Studying', actionQueue: queue });
same(
  one('[data-blocked-info]').textContent,
  'next:\u00a0n, get all\u00a0+12Studying',
  'fourteen: two and a count'
);
await click(one('[data-blocked-info]'));
same(all('[data-popover-menu] .chip-stop').length, 14, 'the list has all of them');
await click(all('[data-popover-menu] .chip-stop')[1]);
same(took(), ['drop 1 get all'], 'one is dropped');
await click(button('Send them all now'));
same([took(), one('[data-popover-menu]')], [['release'], null], 'sent, and the list closes');
await click(one('[data-blocked-info]'));
await click(button('Drop them all'));
same(took(), ['clear'], 'all dropped');

// ── The command line ───────────────────────────────────────
await show();
await typeLine('slow\nwho\n\n');
await key('Enter');
await act(async () => new Promise((r) => setTimeout(r, 40)));
same(
  took().filter((d) => d.startsWith('send')),
  ['send slow', 'send who'],
  'lines go out in turn, the empty end of a paste does not'
);
await typeLine('tell bob a long story');
await key('ArrowDown');
same(line(), 'tell bob a long story', 'Down with nothing looked up keeps what is typed');
const over = document.createElement('div');
over.setAttribute('data-over-window', '');
document.body.append(over);
let kept = false;
await act(async () => lineBox().onKeyDown({ key: 'Escape', preventDefault: () => (kept = true) }));
same([line(), kept], ['tell bob a long story', false], 'Escape is for the large map over it');
over.remove();
await show({ connected: false, loggedIn: false });
same(lineBox().placeholder, 'Press Enter to connect', 'offline: it says what to do');
await key('Enter');
same([took(), line()], [['connect'], 'tell bob a long story'], 'Enter connects, nothing is lost');
await show({ loggedIn: false, skipHistory: true });
same(line(), '', 'at the login prompt it is out of the way');
await key('7', 'Numpad7');
same(took(), [], 'the number pad does not walk in a name');
await show();
same(line(), 'tell bob a long story', 'back in the game it is back');
await key('Numpad7');
same(took(), ['send nw'], 'and the number pad walks');
await typeLine('');

// ── What runs ───────────────────────────────────────────────
const timer = (id: string) => ({ id, name: id, nextAt: Date.now() + 60_000 });
await show({
  studyActive: true,
  studyLabel: 'book',
  studyCycleCount: 3,
  studyDelaySeconds: 0,
  activeTimers: ['a', 'b', 'c', 'd'].map(timer),
});
same(!!button('+2'), true, 'two timers in sight, the others in a menu');
await click(button('Stop timer "a"'));
await click(all('[data-help-id="running-chips"] .chip-stop').slice(-1)[0]);
same(
  took(),
  ['stop a', 'stop study', 'done by /autostudy off'],
  'each × stops its own, and buttons hear of it'
);

// ── The history ─────────────────────────────────────────────
await show();
const open = () => click(button('Your commands (Ctrl+H)'));
const rows = () => all('[data-command]').map((r) => r.textContent);
await open();
same(
  rows(),
  ['cast heal @100', 'north', 'look', 'slow ↵ who'],
  'the pinned one on top, the newest at the bottom'
);
await click(all('[data-command]')[1]);
same([line(), rows().length, took()], ['north', 0, []], 'a click puts it on the line, unsent');
await open();
await click(button('Send it now', all('[data-command]')[2]));
same([took(), rows().length], [['send look'], 0], 'sent from the list');
await open();
await click(button('Unpin'));
await click(button('Pin it to the top', all('[data-command]')[2]));
same(took(), ['pin cast heal @100', 'pin look'], 'pins');
await click(button('Remove from the history', all('[data-command]')[1]));
same(took(), [], 'removing asks first');
const later = Date.now() + 1000;
const realNow = Date.now;
Date.now = () => later;
await click(button('Del?'));
Date.now = realNow;
same(
  [took(), rows()],
  [['history slow\nwho|look|cast heal @100'], ['cast heal @100', 'look', 'slow ↵ who']],
  'removed'
);

// Thousands of commands: only those near the ones in sight are on the page
await click(one('[data-panel-dropdown]'));
await show({ initialHistory: Array.from({ length: 3000 }, (_, i) => `command ${3000 - i}`) });
await open();
const near = () => rows().slice(1);
same(
  [near().at(-1), near().length > 40, near().length < 200],
  ['command 3000', true, true],
  'a long history opens at its end'
);
const list = all('[data-command]').at(-1)!.parentElement!;
const room = () =>
  [...list.children]
    .filter((r) => !r.hasAttribute('data-command'))
    .map((r) => (parseInt((r as HTMLElement).style.height) || 0) / 22);
same(room(), [3000 - near().length, 0], 'the others keep their room');
await act(async () => propsOf(list).onScroll({ currentTarget: { scrollTop: 22 * 1500 } }));
same(
  [near().includes('command 1501'), near().includes('command 1513'), near().length < 200],
  [true, true, true],
  'scrolled: the rows of that place'
);
same(room()[0] + near().length + room()[1], 3000, 'with room for the others on both sides');
const search = () => propsOf(one('input[placeholder="Search your commands"]'));
await act(async () => search().onChange({ target: { value: '299' } }));
same(near().at(-1), 'command 2999', 'a search shows its newest find');
await act(async () => search().onChange({ target: { value: '' } }));
for (const k of ['PageUp', 'Enter'])
  await act(async () =>
    search().onKeyDown({ key: k, preventDefault: () => {}, stopPropagation: () => {} })
  );
same(line(), 'command 2990', 'and the keys go through all of it');

// ── The vitals ──────────────────────────────────────────────
const { SortableStatusBar } = await import('../src/components/SortableStatusBar');
const vitals = (autoCompact: boolean, hidden = false) =>
  act(async () =>
    root.render(
      h(SortableStatusBar, {
        items: [
          {
            id: 'health',
            data: { label: 'very healthy', themeColor: 'green', severity: 1 },
            tooltip: () => '',
            filterKey: 'health',
            dangerThreshold: 5,
          },
        ],
        order: ['health'],
        onReorder: () => {},
        theme: {},
        autoCompact,
        compactReadouts: {},
        filterFlags: { ...DEFAULT_FILTER_FLAGS, health: hidden },
        toggleFilter: (k: string) => did.push(`lines ${k}`),
        toggleCompactReadout: (k: string) => did.push(`shrink ${k}`),
      } as never)
    )
  );
const press = (type: string) =>
  act(
    async () =>
      void one('.status-readout').dispatchEvent(
        new window.Event(type, { bubbles: true, cancelable: true }) as never
      )
  );
const filled = () => one('.status-readout svg').getAttribute('data-filled');
await vitals(false);
await press('click');
await press('contextmenu');
same(took(), ['shrink health', 'lines health'], 'a click shrinks, a right-click hides the lines');
same(filled(), 'true', 'shown: a filled icon');
await vitals(true, true);
await press('click');
same(took(), [], 'shrunk for want of room: a click changes nothing');
same(filled(), 'false', 'hidden: an outline');

const heard: string[] = [];
const filter = new OutputFilter({ onHealth: (m) => heard.push(m.level.label) } as never);
filter.filterFlags = { ...DEFAULT_FILTER_FLAGS, health: true };
const shown = filter.filter(
  [
    'You are very healthy.',
    'You are now in perfect health.',
    'Your wounds close.  You are now very healthy.',
    'You are carrying a sword.',
    'You have died!',
    '',
  ].join('\r\n')
);
same(
  shown
    .replace(/\x1b\[[\d;]*m/g, '')
    .split(/\r?\n/)
    .filter(Boolean),
  ['Your wounds close.  You are now very healthy.', 'You are carrying a sword.', 'You have died!'],
  'hidden: only lines that say nothing but how you are'
);
same(heard.length, 4, 'and all of them are still read');
const needs = (hunger: boolean, thirst: boolean) => {
  const f = new OutputFilter({} as never);
  f.filterFlags = { ...DEFAULT_FILTER_FLAGS, hunger, thirst };
  return f.filter('You are famished, and thirsty.\r\n').includes('famished');
};
same(
  [needs(false, false), needs(false, true), needs(true, false), needs(true, true)],
  [true, true, true, false],
  'one line for hunger and thirst is hidden when both are'
);

// ── The worst states can be read ────────────────────────────
const lightOf = (hex: string) =>
  [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => (lightOf(a) + 0.05) / (lightOf(b) + 0.05);
same(
  ['#8b0000', '#800000', '#ff0000'].map((c) => contrast(readable(c, ON_DANGER), ON_DANGER) >= 4.5),
  [true, true, true],
  'the dark reds on the red of danger'
);

await act(async () => root.unmount());
console.log(`${checks - failures}/${checks} bottom bar checks passed`);
if (failures) process.exit(1);
