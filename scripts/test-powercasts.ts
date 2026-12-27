/**
 * The powercast journal: what counts as a powercast, its modifier, whether it
 * succeeded (lib/powercasts.ts), how it is kept, and how the Skills panel and
 * /powercast stats show it.
 */
import { parseHTML } from 'linkedom';
import type { Powercast } from '../src/lib/powercasts';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
Object.assign(window, { innerWidth: 1000, innerHeight: 700 });
const saved = new Map<string, string>();
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
  },
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
window.Element.prototype.getBoundingClientRect = () =>
  ({ left: 0, top: 0, right: 0, bottom: 0, x: 0, y: 0, width: 200, height: 100 }) as DOMRect;

const { act, createElement: h, useEffect } = await import('react');
const { createRoot } = await import('react-dom/client');
const lib = await import('../src/lib/powercasts');
const { modifierOf, PowercastReader, withCast, byModifier, bestModifier, percentText } = lib;
const { dispatchBuiltinCommand } = await import('../src/lib/builtinCommands');
const { usePowercasts } = await import('../src/hooks/usePowercasts');
const { SkillPanel } = await import('../src/components/SkillPanel');
const { SkillTrackerProvider } = await import('../src/contexts/SkillTrackerContext');
const { PowercastProvider } = await import('../src/contexts/PowercastContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');

// --- what counts ---------------------------------------------------------------
same(
  [
    'cast ! lg @131700',
    'CAST !lg @131700',
    "cast ! lirrin's_glow @131700 stick",
    'cast lg @131700',
    'cast !thh @990',
    'say cast ! lg @131700',
    'cast ! lg',
  ].map((c) => lib.powercastPower(c, 1316)),
  [131700, 131700, 131700, null, null, null, null],
  'only a practice cast at about the level of spell casting'
);
same(lib.powercastPower('cast ! lg @500', 0), null, 'not while the count is not known');
same(
  [131700, 131600, 131500, 131640].map((power) => modifierOf({ power, count: 1316 })),
  [1, 0, -1, 0],
  'the modifier, never "-0"'
);

const BEGIN = ['You begin to cast the spell.', '', 'You continue casting.'];
const END = [
  'You finish practicing.',
  '',
  'You think you would have succeeded.',
  "You're off balance.",
];
const IMP = '* You think your spell casting skill has improved. *';
/** Plays lines a second apart after a command; what the journal holds then */
function play(...steps: (string | { send: string; count?: number } | { wait: number })[]) {
  const reader = new PowercastReader();
  let casts: Powercast[] = [];
  let now = 1000;
  for (const s of steps) {
    now += 100;
    if (typeof s === 'string') {
      const cast = reader.feedLine(s, now);
      if (cast) casts = withCast(casts, cast);
    } else if ('send' in s) reader.sent(s.send, s.count ?? 1316, now);
    else now += s.wait;
  }
  return casts.map((c) => `${modifierOf(c)} ${c.improved ? 'success' : 'fail'}`);
}
const pc = { send: 'cast ! lg @131700' };
same(play(pc, ...BEGIN, ...END), ['1 fail'], 'no improve is a fail, whatever the game thinks');
same(play(pc, ...BEGIN, IMP, ...END), ['1 success'], 'an improve is a success');
same(play(pc, ...BEGIN, `> ${IMP}`, ...END), ['1 success'], 'behind a prompt too');
same(play(pc, ...BEGIN, ...END, IMP), ['1 success'], 'told right after the end: still one cast');
same(
  play(pc, ...BEGIN, ...END, { wait: 9000 }, IMP),
  ['1 fail'],
  'much later: from something else'
);
same(
  play(pc, ...BEGIN, '* You think your magic theory skill has improved. *', ...END),
  ['1 fail'],
  'another skill'
);
same(
  play(pc, ...BEGIN, "* You think that Bort's spell casting skill has improved. *", ...END),
  ['1 fail'],
  "a pet's"
);
same(play(pc, 'Your aura is too weak.', ...END), [], 'too little aura: no cast');
same(play(pc, ...BEGIN, 'Your concentration is broken!', ...END), [], 'broken off: no cast');
same(
  play(pc, 'Your aura is too weak.', { send: 'cast ! thh @990' }, ...BEGIN, IMP, ...END),
  [],
  'an ordinary practice cast is none'
);
same(
  play(pc, ...BEGIN, { send: 'cast ! thh @990' }, IMP, ...END),
  [],
  'nor taken for the one before it'
);
same(play(pc, { wait: 90_000 }, ...END), [], 'an end that comes much too late');
same(
  play(
    pc,
    ...BEGIN,
    { send: 'say hi' },
    IMP,
    ...END,
    { send: 'cast ! lg @131700', count: 1317 },
    ...END
  ),
  ['1 success', '0 fail'],
  'the count goes up with the improve, and the modifier with it'
);

// --- what they say ---------------------------------------------------------------
const NOW = new Date(2026, 11, 26, 22).getTime();
let at = NOW - 40 * 86_400_000;
const many = (modifier: number, casts: number, improved: number, daysAgo = 0): Powercast[] =>
  Array.from({ length: casts }, (_, i) => ({
    at: daysAgo ? at++ : NOW - 3_600_000 + (at++ % 1_000_000),
    power: (1300 + modifier) * 100,
    count: 1300,
    improved: i < improved,
  }));
const casts = [...many(0, 5, 5, 40), ...many(2, 20, 1), ...many(-1, 9, 9), ...many(1, 40, 6)];
same(
  byModifier(casts).map((r) => [r.modifier, r.casts, r.improved, percentText(r)]),
  [
    [-1, 9, 9, '100.00%'],
    [0, 5, 5, '100.00%'],
    [1, 40, 6, '15.00%'],
    [2, 20, 1, '5.00%'],
  ],
  'each modifier with its casts, successes and percent'
);
same(bestModifier(byModifier(casts))?.modifier, 1, 'nine casts are not enough to be the best');
same(bestModifier(byModifier(many(1, 40, 6))), null, 'nothing to compare with');
same(bestModifier(byModifier([...many(1, 40, 0), ...many(2, 40, 0)])), null, 'no success at all');
const sure = (a: [number, number], b: [number, number]) =>
  bestModifier(byModifier([...many(0, ...a), ...many(1, ...b)]))?.sure;
same(
  [sure([20, 1], [40, 6]), sure([200, 10], [200, 60]), sure([200, 40], [200, 41])],
  [false, true, false],
  'sure only when it is hardly luck'
);
same(
  [percentText({ casts: 300, improved: 1 }), percentText({ casts: 3, improved: 0 })],
  ['0.33%', '0.00%'],
  'percents'
);
same(
  (['all', 'month', 'week', 'today'] as const).map((p) => lib.castsIn(casts, p, NOW).length),
  [74, 69, 69, 69],
  'the periods'
);
same(lib.unpackCasts(JSON.parse(JSON.stringify(lib.packCasts(casts)))), casts, 'saved and read');
same(lib.unpackCasts([[1, 2], 'x', null, [1, 200, 2, 1]]).length, 1, 'what is no cast is left out');

// --- /powercast -------------------------------------------------------------------
async function types(typed: string, journal: readonly Powercast[], paused = false) {
  const out: string[] = [];
  const ctx = {
    writeToTerm: (t: string) => void out.push(t.replace(/\x1b\[[\d;]*m/g, '').trimEnd()),
    skillData: () => ({ skills: { 'spell casting': { count: 1300 } } }),
    powercasts: () => ({
      casts: journal,
      paused,
      pause: (on: boolean) => void out.push(on ? 'paused' : 'counting'),
      reset: () => journal.length > 0,
      undoReset: () => (paused ? 0 : journal.length),
    }),
    expandAndExecute: async (c: string) => void out.push(`>${c}`),
  } as unknown as Parameters<typeof dispatchBuiltinCommand>[1];
  await dispatchBuiltinCommand(typed, ctx);
  return out;
}
same(
  await types('/powercast +1', casts),
  [
    '[Powercast: spell casting 1300, modifier +1 = @130100, 6 of 40 succeeded so far (15.00%)]',
    '>cast ! lg @130100',
  ],
  'it says how that modifier did'
);
same(
  (await types('/powercast 7', casts))[0],
  '[Powercast: spell casting 1300, modifier +7 = @130700, no casts yet]',
  'a new one'
);
same(
  (await types('/powercast -5', casts))[0],
  '[Powercast: spell casting 1300, modifier -5 = @129500, no casts yet]',
  'and one below'
);
same(
  (await types('/powercast stats', casts)).filter((l) => /best|ahead/.test(l)).length,
  2,
  '/powercast stats marks the best'
);
same((await types('/powercast stats', [])).length, 1, 'nothing yet');
same(
  [(await types('/powercast pause', casts))[0], (await types('/powercast resume', casts, true))[0]],
  ['paused', 'counting'],
  'pausing the journal, which casts nothing'
);
same(
  await types('/powercast 1', casts, true),
  [
    '[Powercast: spell casting 1300, modifier +1 = @130100, not counted: the journal is paused]',
    '>cast ! lg @130100',
  ],
  'paused: it casts all the same and says so'
);

same(
  [
    await types('/powercast reset', casts),
    await types('/powercast reset', []),
    await types('/powercast reset undo', casts),
    await types('/powercast reset undo', casts, true),
  ].flat(),
  [
    '[Powercast journal: starts over. 74 casts put away; /powercast reset undo brings them back]',
    '[Powercast journal: nothing in it to reset]',
    '[Powercast journal: 74 casts brought back]',
    '[Powercast journal: no reset to undo]',
  ],
  'starting over for a new body, and back'
);

// --- kept in a file, and shown -----------------------------------------------------
const files = new Map<string, unknown>([['powercasts-tester.json/casts', lib.packCasts(casts)]]);
const store = {
  ready: true,
  get: async (f: string, k: string) => files.get(`${f}/${k}`) ?? null,
  set: async (f: string, k: string, v: unknown) => void files.set(`${f}/${k}`, v),
} as unknown as Parameters<typeof usePowercasts>[0];
const any = <T>(known: object) =>
  new Proxy(known, { get: (o, k) => (k in o ? o[k as never] : () => undefined) }) as T;
let journal!: ReturnType<typeof usePowercasts>;
function App({ who }: { who: string }) {
  const j = usePowercasts(store, who);
  useEffect(() => {
    journal = j;
  });
  return h(AppSettingsProvider, {
    value: any<Parameters<typeof AppSettingsProvider>[0]['value']>({
      panelFontSize: 11,
      timestampFormat: '12h',
    }),
    children: h(SkillTrackerProvider, {
      value: any<Parameters<typeof SkillTrackerProvider>[0]['value']>({
        activeCharacter: who,
        skillData: { skills: {}, pets: {} },
      }),
      children: h(PowercastProvider, {
        value: j.journal,
        children: h(PanelProvider, {
          layout: { left: [], right: [] },
          activePanel: null,
          togglePanel() {},
          closePanel() {},
          pinPanel() {},
          children: h(SkillPanel),
        } as unknown as Parameters<typeof PanelProvider>[0]),
      }),
    }),
  });
}
const root = createRoot(window.document.getElementById('root')!);
const show = (who: string) => act(async () => root.render(h(App, { who })));
await show('tester');
const click = (match: (b: Element) => boolean) =>
  act(async () => {
    const el = [...window.document.querySelectorAll('button')].find(match);
    if (!el) throw new Error('no such button');
    el.dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event);
  });
await click((b) => b.getAttribute('title') === 'The other groups');
await click((b) => b.textContent === 'Powercasts');
const rowsShown = () =>
  [...window.document.querySelectorAll('[data-modifier]')].map((r) =>
    [...r.children]
      .map((c) => c.textContent)
      .filter(Boolean)
      .join(' ')
  );
same(
  rowsShown(),
  ['-1 9 9 100.00%', '+0 5 5 100.00%', '+1 • 40 6 15.00%', '+2 20 1 5.00%'].map((r) =>
    r.replace(
      '+0',
      lib
        .castTable(byModifier(many(0, 1, 0)))[1]
        .trim()
        .split(/\s+/)[0]
    )
  ),
  'the panel: one row for each modifier'
);
const green = () =>
  [...window.document.querySelectorAll('[data-modifier]')]
    .filter((r) => r.className.includes('bg-green'))
    .map((r) => r.getAttribute('data-modifier'));
same(green(), ['1'], 'the best one is green');
const listed = () => window.document.querySelectorAll('[data-cast]').length;
same(listed(), 60, 'the newest casts below');
await click((b) => b.getAttribute('data-modifier') === '2');
same(listed(), 20, 'only those of one modifier');
await click((b) => b.getAttribute('data-modifier') === '2');

await act(async () => {
  journal.noteSent('cast ! lg @130500', 1300);
  for (const line of [...BEGIN, IMP, ...END]) journal.feedLine(line);
});
const file = () => files.get('powercasts-tester.json/casts') as number[][];
same(
  [file().length, file().at(-1)!.slice(1)],
  [casts.length + 1, [130500, 1300, 1]],
  'a cast is saved'
);
same(rowsShown().at(-1), '+5 • 1 1 100.00%', 'and shown at once');
await act(async () => journal.journal.remove(file().at(-1)![0]));
same([file().length, rowsShown().length], [casts.length, 4], 'deleted');

// Paused: nothing is counted, not even the one under way
const castNow = () =>
  act(async () => {
    journal.noteSent('cast ! lg @130500', 1300);
    for (const line of [...BEGIN, IMP, ...END]) journal.feedLine(line);
  });
await act(async () => journal.noteSent('cast ! lg @130500', 1300));
await click((b) => b.getAttribute('aria-label') === 'Pause counting casts');
await act(async () => [...BEGIN, IMP, ...END].forEach((line) => journal.feedLine(line)));
await castNow();
same(
  [file().length, files.get('powercasts-tester.json/paused')],
  [casts.length, true],
  'paused: none is counted'
);
await show('soda');
await show('tester');
await castNow();
same([file().length, journal.journal.paused], [casts.length, true], 'also after a restart');
await act(async () => journal.noteSent('cast ! lg @130500', 1300));
await click((b) => b.getAttribute('aria-label') === 'Count casts again');
await act(async () => [...BEGIN, ...END].forEach((line) => journal.feedLine(line)));
same(file().length, casts.length, 'nor one sent before it went on');
await castNow();
same(file().length, casts.length + 1, 'then they count again');

// Reset for a new body: the older ones are put away, not deleted
const kept = file().length;
const button = (name: string) => (b: Element) => b.textContent === name;
await click((b) => /^Start over/.test(b.getAttribute('title') ?? ''));
same(rowsShown().length > 0, true, 'one click only asks');
await new Promise((done) => setTimeout(done, 520));
await click(button('Reset?'));
same(
  [rowsShown().length, file().length, journal.journal.older],
  [0, kept, kept],
  'reset: empty, and nothing is lost'
);
same(journal.journal.reset(), false, 'an empty one is not reset again');
await castNow();
same([rowsShown().length, file().length], [1, kept + 1], 'new casts count by themselves');
await show('soda');
await show('tester');
same([rowsShown().length, journal.journal.older], [1, kept], 'also after a restart');
await click(button('Bring back'));
same([journal.journal.casts.length, journal.journal.older], [kept + 1, 0], 'all are back');
same(journal.journal.undoReset(), 0, 'no reset left to undo');
await show('soda');
same(
  [rowsShown().length, files.has('powercasts-soda.json/casts')],
  [0, false],
  'each character their own'
);

await act(async () => root.unmount());
console.log(`${checks} checks, ${failures} failed`);
if (failures > 0) process.exit(1);
