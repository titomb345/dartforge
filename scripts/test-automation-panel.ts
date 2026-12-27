/**
 * The Aliases, Triggers and Timers panel as a player uses it: the lists, the
 * search over all three, editing with a draft that is kept, what asks before
 * it is lost, groups, choosing several, and "Try it", which sends nothing.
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
const { AutomationPanel } = await import('../src/components/AutomationPanel');
const { AliasProvider } = await import('../src/contexts/AliasContext');
const { TriggerProvider } = await import('../src/contexts/TriggerContext');
const { TimerProvider } = await import('../src/contexts/TimerContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { CommandInputProvider } = await import('../src/contexts/CommandInputContext');
const { SkillTrackerProvider } = await import('../src/contexts/SkillTrackerContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { leavePanel } = await import('../src/lib/closeGuard');
const { useAliases } = await import('../src/hooks/useAliases');
const { useTriggers } = await import('../src/hooks/useTriggers');
const { useTimers } = await import('../src/hooks/useTimers');
const { automationRuns } = await import('../src/lib/automationRuns');
type DataStore = import('../src/contexts/DataStoreContext').DataStore;
type Trigger = import('../src/types/trigger').Trigger;

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// ── What is in the files ─────────────────────────────────────────
const item = (id: string, more: object) => ({
  id,
  body: '',
  enabled: true,
  group: 'General',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  ...more,
});
const trig = (id: string, pattern: string, more: object = {}) =>
  item(id, {
    pattern,
    matchMode: 'substring',
    cooldownMs: 0,
    gag: false,
    highlight: null,
    ...more,
  });
const files: Record<string, Record<string, unknown>> = {
  'aliases.json': {
    global: {
      a1: item('a1', { pattern: 'sf', matchMode: 'exact', body: 'stop fighting', group: 'Combat' }),
      a2: item('a2', { pattern: 'gt', matchMode: 'prefix', body: 'get $* from corpse' }),
    },
    jane: {
      a3: item('a3', { pattern: 'rt', matchMode: 'exact', body: 'retire', group: 'Combat' }),
    },
  },
  'triggers.json': {
    global: {
      t1: trig('t1', 'attacks you', { body: 'sf', group: 'Combat' }),
      t2: trig('t2', 'You are hungry', { body: 'eat bread', enabled: false, group: 'Combat' }),
      t3: trig('t3', 'You are thirsty', { body: 'drink water' }),
    },
  },
  'timers.json': {
    global: { m1: item('m1', { name: 'Smoke', body: 'smoke pipe', intervalSeconds: 300 }) },
  },
};
const store = {
  ready: true,
  get: async (f: string, k: string) => files[f]?.[k] ?? null,
  set: async (f: string, k: string, v: unknown) => void ((files[f] ??= {})[k] = v),
  save: async () => {},
} as unknown as DataStore;

// ── The panel in the app's place ─────────────────────────────────
const sent: string[] = [];
let prefill!: (pattern: string) => void;
let settings: Record<string, unknown> = {
  panelFontSize: 11,
  commandSeparator: ';;',
  customSounds: [],
  gagGroups: { pets: true },
  gaggedNpcs: ['Alosa'],
  heldGagGroups: [],
  hiddenTimerBadges: [],
  collapsedAliasGroups: [],
  collapsedTriggerGroups: [],
  collapsedTimerGroups: [],
  whoRefreshMinutes: 3,
  alignmentTrackingMinutes: 5,
  equipRefreshMinutes: 5,
  statsCheckMinutes: 5,
  antiIdleMinutes: 10,
  alignmentTrackingEnabled: true,
  antiIdleCommand: 'hp',
};
const stub = (base: Record<string, unknown>) =>
  new Proxy(base, { get: (o, k) => (k in o ? o[k as string] : () => undefined) });
const reads = stub({ getVariables: () => [], send: (t: string) => sent.push(t) });
const wrap = (p: unknown, value: unknown, child: React.ReactNode) =>
  h(p as React.FC<{ value: unknown }>, { value }, child);
let openPanel: (tab: string | null) => void = () => {};
let tabNow: string | null = null;
const Page = () => {
  const [tab, setTab] = useState<string | null>('aliases');
  openPanel = setTab;
  tabNow = tab;
  const [, again] = useState(0);
  const app = new Proxy(settings, {
    get: (o, k: string) =>
      k in o
        ? o[k]
        : (v: unknown) => {
            settings = { ...settings, [k[6].toLowerCase() + k.slice(7)]: v };
            again((n) => n + 1);
          },
  });
  const aliases = useAliases(store, 'jane');
  const triggers = useTriggers(store, 'jane');
  const timers = useTimers(store, 'jane');
  prefill = (pattern) => {
    triggers.setTriggerPrefill({ pattern });
    setTab('triggers');
  };
  const panel = h(AutomationPanel, {
    reads: reads as never,
    globalScript: '',
    playSound: (n: string) => void sent.push(`sound ${n}`),
  });
  return wrap(
    AppSettingsProvider,
    app,
    wrap(
      SkillTrackerProvider,
      { activeCharacter: 'jane' },
      wrap(
        CommandInputProvider,
        stub({ recentLinesRef: { current: ['Rat attacks you!'] }, timerNextFires: {} }),
        wrap(
          AliasProvider,
          aliases,
          wrap(
            TriggerProvider,
            triggers,
            wrap(
              TimerProvider,
              timers,
              h(
                PanelProvider as unknown as React.FC<Record<string, unknown>>,
                {
                  layout: { left: [], right: [] },
                  activePanel: tab,
                  togglePanel: (p: string) =>
                    leavePanel(p as never, () => setTab((t) => (t === p ? null : p))),
                  closePanel: () => leavePanel(null, () => setTab(null)),
                },
                panel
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
const triggers = () => files['triggers.json'].global as Record<string, Trigger>;
const aliases = (who = 'global') => files['aliases.json'][who] as Record<string, Trigger>;

// ── The list ─────────────────────────────────────────────────────
same(rows(), ['a3', 'a1', 'a2'], 'aliases by group, everyone’s and the character’s');
same(text(row('a3')).includes('Jane'), true, 'whose it is');
await click(button('Search all three'));
await type('Search', 'fight');
same(rows(), ['a1'], 'found by what it does');
same(all('[role=tab]').map(text), ['Aliases1', 'Triggers0', 'Timers0'], 'and how many in each tab');
await type('Search', 'smoke');
same([rows(), page().includes('Nothing here')], [[], true], 'none here');
same(await key('Escape', field('Search')!), true, 'Escape ends the search, not the panel');
same(await key('Escape', list()), false, 'the next one is for the app: it closes the panel');

// ── The keyboard ─────────────────────────────────────────────────
await key('ArrowDown', list());
await key('ArrowDown', list());
await key(' ', list());
same([aliases('jane').a3.enabled, aliases().a1.enabled], [false, true], 'Space switches a row');
await key(' ', list());
await key('Enter', list());
same(value('When I type'), 'rt', 'Enter opens it');

// ── Editing ──────────────────────────────────────────────────────
same(button('Save').hasAttribute('disabled'), true, 'nothing to save yet');
await type('Do this', 'retire tonfa');
await click(button('Close'));
await act(async () => void prefill('You feel a gentle breeze'));
await settle();
same(value('The line'), 'You feel a gentle breeze', 'a line from the game screen');
await key('Escape', field('The line')!);
same(page().includes('Save the changes?'), false, 'nothing typed since: it just goes');
await click(all('[role=tab]')[0]);
same(value('Do this'), 'retire tonfa', 'the alias is still as it was left');
await key('Escape', field('Do this')!);
same(page().includes('Save the changes?'), true, 'leaving it asks');
await key('Escape', field('Do this')!);
same(page().includes('Save the changes?'), false, 'Escape: keep editing');
await click(button('Cancel'));
await click(button('Save'));
same(aliases('jane').a3.body, 'retire tonfa', 'saved');
same(rows().length, 3, 'and back at the list');

// ── "Try it" ─────────────────────────────────────────────────────
await click(row('a2'));
await type('Try it', 'gt sword');
await settle(20);
same(page().includes('Sendsget sword from corpse'), true, 'what it would send');
await type('When I type', 'rt');
await click(button('Cancel'));
await click(button('Throw away'));
await click(all('[role=tab]')[1]);
await click(row('t1'));
await settle(20);
same(
  page().includes('Goes off, and sendsstop fighting'),
  true,
  'a line the game sent, and the alias it calls'
);
same(sent, [], 'nothing reached the game');
await click(button('Cancel'));

// ── Groups ───────────────────────────────────────────────────────
const groupSwitchOf = (label: string) =>
  all('[role=group]')
    .find((e) => e.getAttribute('aria-label') === label)!
    .querySelector('[role=switch]') as unknown as El;
await click(groupSwitchOf('Combat'));
same([triggers().t1.enabled, triggers().t2.enabled], [false, false], 'a group off');
same(page().includes('Aliases has a group of this name too'), true, 'the other tab has it too');
await click(groupSwitchOf('Combat'));
same([triggers().t1.enabled, triggers().t2.enabled], [true, false], 'on: the one that was on');

// ── Several at once ──────────────────────────────────────────────
await click(row('t1'), { ctrlKey: true });
await click(row('t3'), { ctrlKey: true });
same(page().startsWith('2 chosen'), true, 'two chosen');
await click(button('Off'));
same([triggers().t1.enabled, triggers().t3.enabled], [false, false], 'switched together');
await key('Escape', list());
same(page().includes('chosen'), false, 'Escape chooses none');

// ── A new timer, and the ones built in ───────────────────────────
await click(all('[role=tab]')[2]);
same(page().includes('Who list'), true, 'the built-in timers are here');
await click(button('New timer'));
await type('Name', 'Pipe');
await type('Do this', 'smoke pipe');
await click(button('minutes'));
await key('Enter', field('Name')!);
const made = Object.values(files['timers.json'].jane as Record<string, { name: string }>);
same(
  made.map((t) => [t.name, (t as unknown as { intervalSeconds: number }).intervalSeconds]),
  [['Pipe', 1800]],
  'Enter saves it, for the character'
);

// ── The stop ─────────────────────────────────────────────────────
await click(button('Just went off'));
await click(button('Stop all triggers and timers'));
same(automationRuns.paused, true, 'everything stopped');
await key('Escape', button('Start them again'));
same(page().includes('All triggers and timers are stopped'), true, 'which the panel keeps saying');
await click(button('Start them again'));
same(automationRuns.paused, false, 'and started');

// ── Closing with something that is not saved ─────────────────────
await click(button('New timer'));
await type('Name', 'Pipe again');
await type('Do this', 'smoke pipe');
await act(async () => openPanel('aliases'));
await click(button('Close'));
same(page().includes('Save the changes?'), true, 'closing asks, on the tab where it is');
same(value('Do this'), 'smoke pipe', 'and shows it');
await click(button('Throw away'));
same(tabNow, null, 'thrown away, and closed');
same(page().includes('smoke pipe again'), false, 'and gone');

await act(async () => root.unmount());
if (failures) process.exit(1);
console.log(`${checks}/${checks} automation panel checks passed`);
process.exit(0);
