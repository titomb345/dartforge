/**
 * Macros, variables and the shared script: which keys a macro can have, what
 * uses a variable, and the panel as a player uses it.
 */
import { parseHTML } from 'linkedom';

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const g = globalThis as unknown as Record<string, unknown>;
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  Node: window.Node,
  ResizeObserver: Observer,
  MutationObserver: Observer,
  requestAnimationFrame: (f: () => void) => setTimeout(f, 0),
  cancelAnimationFrame: clearTimeout,
  localStorage: { getItem: () => null, setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
});
(window.document as unknown as Record<string, unknown>).oninput = null;
const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
proto.scrollIntoView = () => {};
proto.setSelectionRange = () => {};
proto.select = () => {};
const React = await import('react');
g.React = React;
const { act, createElement: h, useState } = React;
const { createRoot } = await import('react-dom/client');
const { ToolsPanel } = await import('../src/components/ToolsPanel');
const { AliasProvider } = await import('../src/contexts/AliasContext');
const { TriggerProvider } = await import('../src/contexts/TriggerContext');
const { TimerProvider } = await import('../src/contexts/TimerContext');
const { VariableProvider } = await import('../src/contexts/VariableContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { SkillTrackerProvider } = await import('../src/contexts/SkillTrackerContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { leavePanel } = await import('../src/lib/closeGuard');
const { useVariables } = await import('../src/hooks/useVariables');
const { APP_KEYS, judgeKeys } = await import('../src/lib/macroKeys');
const { functionsOf, sourcesOf, whoCalls, whoUsesVariable } = await import('../src/lib/whoUses');
const { variableNameError } = await import('../src/lib/variableEngine');
type Macro = import('../src/types/macro').Macro;

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// ── Keys ─────────────────────────────────────────────────────────
const keys = (said: string) => {
  const parts = said.split('+');
  const key = parts.pop()!;
  const has = (k: string) => parts.includes(k);
  return { key, ctrl: has('ctrl'), alt: has('alt'), shift: has('shift') };
};
const macro = (id: string, hotkey: string, body: string, more: object = {}): Macro => ({
  id,
  name: '',
  hotkey: keys(hotkey),
  body,
  bodyMode: 'commands',
  enabled: true,
  ...more,
});
let macros = [macro('m1', 'F1', 'cast heal', { name: 'heal' }), macro('m2', 'ctrl+KeyK', 'k $foe')];
const judge = (said: string, own = '') => judgeKeys(keys(said), macros, own);
same(judge('F2'), { ok: true, note: null }, 'F keys go alone');
same(judge('KeyA').ok, false, 'a letter alone is for typing');
same(judge('ctrl+KeyC').ok, false, 'copying stays');
same(judge('ctrl+shift+KeyS').ok, false, 'so does the picture');
same(judge('Numpad5').ok, false, 'the number pad has its own');
same(judge('ctrl+Digit2').ok, true, 'a panel’s key can be taken');
same(/opens Chat/.test(judge('ctrl+Digit2').note ?? ''), true, 'and it says what it did');
same(/heal/.test(judge('F1').note ?? ''), true, 'it names the macro that has it');
same(judge('F1', 'm1').ok, true, 'its own keys are free to it');
same(
  new Set(APP_KEYS.flatMap((k) => k.combos)).size,
  APP_KEYS.flatMap((k) => k.combos).length,
  'each key of DartForge is listed once'
);

// ── What uses what ───────────────────────────────────────────────
const item = (pattern: string, body: string, bodyMode = 'text') => ({ pattern, body, bodyMode });
const sources = sourcesOf({
  aliases: [
    item('k', 'kill $FOE'),
    item('kk', 'say $foes'),
    item('s', "setVar('foe', $1)", 'script'),
    item('v', '/var -g foe rat'),
  ],
  triggers: [item('dies', "notify('dead'); obj.notify()", 'script')],
  timers: [],
  macros,
  buttons: [
    {
      id: 'b',
      label: '',
      color: '',
      body: '',
      bodyMode: 'commands',
      enabled: true,
      toggle: {
        variable: 'afk',
        offLabel: 'AFK: off',
        onLabel: 'AFK: on',
        offColor: '',
        onColor: '',
        offBody: '',
        onBody: 'x $foe',
        offBodyMode: 'commands',
        onBodyMode: 'commands',
      },
    },
  ],
  numpad: { Numpad5: 'k $foe' },
  shared: "function notify(t) { getVar('foe'); }",
} as never);
const who = (list: { kind: string; name: string }[]) =>
  list.map((s) => `${s.kind} ${s.name}`.trim());
same(
  who(whoUsesVariable('foe', sources)),
  [
    'alias k',
    'alias s',
    'alias v',
    'macro k $foe',
    'button AFK',
    'number pad k $foe',
    'shared script',
  ],
  'all that use $foe, each once'
);
same(who(whoUsesVariable('afk', sources)), ['button AFK'], 'a button’s own variable');
same(whoUsesVariable('fo', sources).length, 0, 'not the start of another name');
same(who(whoCalls('notify', sources)), ['trigger dies'], 'who calls a shared function');
same(
  functionsOf(
    "async function a() {}\nfunction _b() {}\nconst c = (x) => x;\nconst D = 'x';\n  function inner() {}"
  ).map((f) => `${f.name}:${f.line}`),
  ['a:1', 'c:3'],
  'the functions to go to'
);
same(
  ['foe', 'my_foe2', '', '1st', 'a b', 'line', 'opposite1'].map(
    (n) => variableNameError(n) === null
  ),
  [true, true, false, false, false, false, false],
  'names a variable can have'
);

// ── The panel ────────────────────────────────────────────────────
const variable = (id: string, name: string, value: string) => ({
  id,
  name,
  value,
  enabled: true,
  createdAt: '',
  updatedAt: '',
});
const files: Record<string, unknown> = {
  global: { v2: variable('v2', 'foe', 'rat'), v3: variable('v3', 'old', '1') },
  jane: { v1: variable('v1', 'foe', 'goblin') },
};
const store = {
  ready: true,
  get: async (_: string, k: string) => files[k] ?? null,
  set: async () => {},
  save: async () => {},
};
const stub = (base: Record<string, unknown>) =>
  new Proxy(base, { get: (o, k) => (k in o ? o[k as string] : () => undefined) });
let numpad: Record<string, string> = { Numpad5: 'd' };
let shared = 'function notify(t) {}';
let vars!: ReturnType<typeof useVariables>;
let panel: string | null = 'macros';
const sent: string[] = [];
const wrap = (p: unknown, value: unknown, child: React.ReactNode) =>
  h(p as React.FC<{ value: unknown }>, { value }, child);
let openPanel: (tab: string | null) => void = () => {};
const Page = () => {
  const [tab, setTab] = useState<string | null>('macros');
  openPanel = setTab;
  const [, again] = useState(0);
  panel = tab;
  vars = useVariables(store as never, 'jane');
  const lists = stub({ merged: [], character: {}, global: {} });
  const settings = stub({
    panelFontSize: 11,
    commandSeparator: ';;',
    numpadMappings: numpad,
    updateNumpadMappings: (to: typeof numpad) => {
      numpad = to;
      again((n) => n + 1);
    },
  });
  const tools = h(ToolsPanel, {
    reads: stub({
      getVariables: () => vars.mergedVariables,
      send: (t: string) => sent.push(t),
    }) as never,
    globalScript: shared,
    playSound: () => {},
    macros,
    onMacros: (to: Macro[]) => {
      macros = to;
      again((n) => n + 1);
    },
    buttons: [],
    onSaveScript: (to: string) => {
      shared = to;
      again((n) => n + 1);
    },
  });
  return wrap(
    AppSettingsProvider,
    settings,
    wrap(
      SkillTrackerProvider,
      { activeCharacter: 'jane' },
      wrap(
        VariableProvider,
        vars,
        wrap(
          AliasProvider,
          lists,
          wrap(
            TriggerProvider,
            lists,
            wrap(
              TimerProvider,
              lists,
              h(
                PanelProvider as unknown as React.FC<Record<string, unknown>>,
                {
                  layout: { left: [], right: [] },
                  activePanel: tab,
                  togglePanel: (p: string) =>
                    leavePanel(p as never, () => setTab((t) => (t === p ? null : p))),
                  closePanel: () => leavePanel(null, () => setTab(null)),
                },
                tools
              )
            )
          )
        )
      )
    )
  );
};

const doc = window.document;
const settle = (ms = 5) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const root = createRoot(doc.getElementById('root')!);
await act(async () => root.render(h(Page)));
await settle();

type El = HTMLElement;
const all = (sel: string) => [...doc.querySelectorAll(sel)] as unknown as El[];
const text = (e: El) => (e.textContent ?? '').trim();
const button = (name: string) => {
  const found = all('button').find(
    (b) => text(b) === name || b.title.startsWith(name) || b.getAttribute('aria-label') === name
  );
  if (!found) throw new Error(`no button "${name}" in: ${text(doc.body as unknown as El)}`);
  return found;
};
async function click(e: El, more: object = {}) {
  await act(async () => {
    const event = new window.Event('click', { bubbles: true, cancelable: true });
    e.dispatchEvent(Object.assign(event, { button: 0, detail: 1 }, more) as unknown as Event);
  });
  await settle();
}
const row = (id: string) => all('[data-row]').find((r) => r.dataset.row === id)!;
const rows = () =>
  all('[data-row]')
    .map((r) => r.dataset.row!)
    .filter((id) => !id.startsWith('group:'));
const field = (label: string) =>
  all('input, textarea, select').find((e) => e.getAttribute('aria-label') === label) as
    | HTMLInputElement
    | undefined;
// (What React gave the field: linkedom does not know a textarea's value)
const propsOf = (e: Element) =>
  (e as unknown as Record<string, { value: string; onChange: (ev: object) => void }>)[
    Object.keys(e).find((k) => k.startsWith('__reactProps$'))!
  ];
const value = (label: string) => {
  const e = field(label);
  return e && propsOf(e).value;
};
async function type(label: string, value: string) {
  const e = field(label);
  if (!e) throw new Error(`no field "${label}"`);
  await act(async () => propsOf(e).onChange({ target: { value }, currentTarget: { value } }));
  await settle();
}
async function key(k: string, on: El, more: object = {}) {
  let taken = false;
  await act(async () => {
    const event = new window.Event('keydown', { bubbles: true, cancelable: true });
    Object.assign(event, { key: k }, more);
    on.dispatchEvent(event as unknown as Event);
    taken = event.defaultPrevented;
  });
  await settle();
  return taken;
}
const list = () => all('[role=listbox]')[0];
const page = () => text(doc.getElementById('root') as unknown as El);
const find = (sel: string) => all(sel)[0];

// ── Macros ───────────────────────────────────────────────────────
same(rows(), ['m1', 'm2'], 'the macros, and the number pad under them');
await key('ArrowDown', list());
await key(' ', list());
same(macros[0].enabled, false, 'the space bar turns one off');
await key('Enter', list());
same(value('Name'), 'heal', 'Enter opens it');
await type('Do this', 'cast heal on me');
same(await key('Escape', find('textarea')), true, 'leaving asks');
same(page().includes('Save the changes?'), true, 'about the changes');
await click(button('Save'));
same([macros[0].body, macros[0].enabled], ['cast heal on me', false], 'saved; still off');

await click(button('New macro'));
const catcher = () => find('[data-key-catcher]');
await key('f', catcher(), { code: 'KeyF', ctrlKey: true });
same(page().includes('Ctrl+F is taken'), true, 'keys that cannot be had say so');
same(await key('Escape', catcher(), { code: 'Escape' }), true, 'Escape is not taken as a key');
await click(button('New macro'));
await key('j', catcher(), { code: 'KeyJ', altKey: true });
await type('Do this', 'say hi');
await key('Escape', find('textarea'));
await click(button('Keep editing'));
await click(all('[role=tab]')[0] ?? button('Save'));
same(macros.length, 3, 'a new one');
same(
  [macros[2].hotkey.key, macros[2].hotkey.alt, macros[2].name],
  ['KeyJ', true, ''],
  'with its keys and no name'
);
await key('Delete', list());
await click(button('Delete'));
same(macros.length, 2, 'the Delete key, and then the button');
await key('z', list(), { ctrlKey: true });
same(macros.length, 3, 'Ctrl+Z brings it back');
await click(button('5 sends: d'));
await type('What 5 sends', 'dig');
await key('Enter', field('What 5 sends')!);
same(numpad.Numpad5, 'dig', 'a key of the number pad');
same(sent, [], 'and nothing went to the game');

// ── Variables ────────────────────────────────────────────────────
await click(button('Variables'));
const state = () => vars.mergedVariables.map((v) => `${v.name}=${v.value}`);
same(rows(), ['v1', 'v2', 'v3'], 'the character’s own first');
same(text(row('v2')).includes('not used now'), true, 'everyone’s $foe waits behind their own');
same(text(row('v3')).includes('nothing uses it'), true, 'what is left over');
await click(row('v1'));
await type('Value of $foe', 'ogre');
await key('Enter', field('Value of $foe')!);
same(state()[0], 'foe=ogre', 'changed where it stands');
await click(row('v1'));
await type('Value of $foe', 'orc');
same(await key('Escape', field('Value of $foe')!), true, 'Escape');
same(state()[0], 'foe=ogre', 'keeps what it was');
const blur = async (label: string) => {
  const { onBlur } = propsOf(field(label)!) as unknown as { onBlur: (e: object) => void };
  await act(async () => onBlur({}));
  await settle();
};
await click(row('v1'));
await act(async () => vars.setVariable('foe', 'dragon', 'character'));
await settle();
await blur('Value of $foe');
same(state()[0], 'foe=dragon', 'opened and left: what a trigger set meanwhile stays');
await act(async () => vars.setVariable('foe', 'ogre', 'character'));
await click(button('New variable'));
await type('Name', 'half');
await click(button('Macros'));
await click(button('Variables'));
same(value('Name'), 'half', 'one that was begun is still there after another tab');
await key('Escape', field('Name')!);
await click(button('New variable'));
await type('Name', 'foe');
same(
  [page().includes('There is a $foe already'), button('Add').hasAttribute('disabled')],
  [true, true],
  'one of each name'
);
await type('Name', 'weapon');
await type('Value', 'mace');
await click(button('Add'));
same(state().includes('weapon=mace'), true, 'a new one');
await click(button('Search (/)'));
await type('Search', 'mace');
same(rows().length, 1, 'found by its value');
await key('Escape', field('Search')!);

same(panel, 'variables', 'Escape ended the search, not the panel');
// (The shared script's editor needs a real browser)

// ── Closing with a macro that is not saved ───────────────────────
await click(button('Macros'));
await click(button('Close'));
same(panel, null, 'nothing unsaved: it just closes');
const reopen = (p: string) => act(async () => openPanel(p));
await reopen('macros');
await click(button('New macro'));
await key('F7', catcher(), { code: 'F7' });
await type('Do this', 'look');
await act(async () => void leavePanel('variables', () => openPanel('variables')));
same(panel, 'variables', 'another tab does not ask');
await click(button('Close'));
same(
  [panel, page().includes('Save the changes?')],
  ['macros', true],
  'closing asks, where the macro is'
);
await click(button('Keep editing'));
same([panel, value('Do this')], ['macros', 'look'], 'kept');
await click(button('Close'));
await click(button('Close'));
same(panel, null, 'closed once more it closes');
await reopen('macros');
same(
  [value('Do this'), page().includes('Save the changes?')],
  ['look', false],
  'and is as it was the next time'
);
await click(button('Close'));
const before = macros.length;
await click(button('Save'));
same([panel, macros.length - before], [null, 1], 'saved, and closed');
same(macros[macros.length - 1].body, 'look', 'the one that was made');
await reopen('macros');
await click(button('New macro'));
await type('Do this', 'dance');
await act(async () => void leavePanel('timers', () => openPanel('timers')));
same([panel, page().includes('Not saved.')], ['macros', true], 'another panel asks as well');
await click(button('Throw away'));
same([panel, macros.length - before], ['timers', 1], 'thrown away, and there');

await act(async () => root.unmount());
if (failures > 0) {
  console.error(`${failures} of ${checks} tools panel checks failed`);
  process.exit(1);
}
console.log(`${checks}/${checks} tools panel checks passed`);
process.exit(0);
