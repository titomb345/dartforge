/** The Counters panel with its real hook, clicked through in a linkedom page */
import { parseHTML } from 'linkedom';
import type { ImproveCounter } from '../src/types/counter';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
Object.assign(window.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ left: 0, top: 0, right: 50, bottom: 20, width: 50, height: 20 }),
  select: () => {},
});
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
const g = globalThis as unknown as Record<string, unknown>;
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  ResizeObserver: Observer,
  MutationObserver: Observer,
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: { getItem: () => null, setItem: () => {} },
});
(window.document as unknown as Record<string, unknown>).oninput = null;
const React = await import('react');
g.React = React;
const { act, createElement } = React;
const { createRoot } = await import('react-dom/client');
const { CounterPanel } = await import('../src/components/CounterPanel');
const { useImproveCounters } = await import('../src/hooks/useImproveCounters');
const { ImproveCounterProvider } = await import('../src/contexts/ImproveCounterContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { SkillTrackerProvider } = await import('../src/contexts/SkillTrackerContext');
const { DataStoreContext } = await import('../src/contexts/DataStoreContext');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const HOUR = 3_600_000;
const saved = (over: Partial<ImproveCounter>): ImproveCounter => ({
  id: 'x',
  name: 'X',
  status: 'running',
  skills: { parry: 4, dodge: 1 },
  totalImps: 5,
  startedAt: null,
  accumulatedMs: HOUR,
  lastResumedAt: 1,
  periodStartActiveMs: HOUR,
  impsInCurrentPeriod: 0,
  periodSkills: {},
  recentPeriods: [3, 2],
  recentPeriodSkills: [{ parry: 1, dodge: 1 }],
  recentPeriodMinutes: 10,
  ...over,
});
const files: Record<string, Record<string, unknown>> = {
  'counters.json': {
    'counters:tester': [
      saved({ id: 'old', name: 'February', status: 'stopped', archived: true, order: 0 }),
      saved({ id: 'a', name: 'December', order: 2 }),
      saved({
        id: 'b',
        name: 'Session',
        order: 1,
        recentPeriods: [3, 3, 3, 3, 6, 6, 6],
        recentPeriodSkills: [1, 1, 1, 1, 4, 4, 4].map((parry) => ({ parry, dodge: 2 })),
      }),
    ],
    'activeCounterId:tester': 'old',
  },
};
let whileLoading: (() => void) | null = null;
const store = {
  ready: true,
  get: async (f: string, k: string) => {
    if (k === 'counters:tester') whileLoading?.();
    return structuredClone(files[f]?.[k] ?? null);
  },
  set: async (f: string, k: string, v: unknown) => void ((files[f] ??= {})[k] = structuredClone(v)),
  delete: async () => {},
  save: async () => {},
};
const stub = <T extends object>(base: T): never =>
  new Proxy(base, { get: (o, k) => (k in o ? o[k as keyof T] : () => undefined) }) as never;

let hook!: ReturnType<typeof useImproveCounters>;
const notes: number[] = [];
const wrap = (p: unknown, value: unknown, child: React.ReactNode) =>
  createElement(p as React.FC<{ value: unknown }>, { value }, child);
const settings = stub({ panelFontSize: 11, counterHotThreshold: 0, counterColdThreshold: 0 });
const skills = stub({ activeCharacter: 'tester', skillData: { skills: { hiding: {} } } });
function App() {
  hook = useImproveCounters('tester', true, undefined, (_c, imps) => void notes.push(imps));
  return wrap(
    AppSettingsProvider,
    settings,
    createElement(
      PanelProvider as unknown as React.FC<Record<string, unknown>>,
      { layout: { left: [], right: [] }, activePanel: 'counter' },
      wrap(SkillTrackerProvider, skills, wrap(ImproveCounterProvider, hook, panel))
    )
  );
}
const panel = createElement(CounterPanel, {});
const host = window.document.createElement('div') as unknown as HTMLElement;
window.document.body.appendChild(host as never);
const root = createRoot(host);
const improve = (skill: string) =>
  hook.handleCounterMatch({ type: 'self-improve', skill } as never);
let early = false;
whileLoading = () => {
  if (early) return;
  early = true;
  improve('parry');
};
await act(async () => root.render(wrap(DataStoreContext.Provider, store, createElement(App))));
await act(async () => new Promise((done) => setTimeout(done, 5)));

const all = (sel: string) => [...window.document.querySelectorAll(sel)] as HTMLElement[];
const button = (name: string) =>
  all('button').find(
    (b) =>
      b.textContent!.trim() === name ||
      b.getAttribute('title') === name ||
      b.textContent!.startsWith(name)
  );
const fire = (el: HTMLElement | undefined, type: string, extra: object = {}) => {
  if (!el) throw new Error('not there');
  const e = Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), extra);
  return act(async () => void el.dispatchEvent(e as never));
};
const click = (name: string) => fire(button(name), 'click');
const field = () => all('input').at(-1)!;
const props = (el: HTMLElement) =>
  Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as Record<
    string,
    (e: unknown) => void
  >;
const type = (value: string) => act(async () => props(field()).onChange({ target: { value } }));
const press = async (key: string) => {
  let prevented = false;
  const el = field();
  await act(async () =>
    props(el).onKeyDown({
      key,
      currentTarget: { blur: () => props(el).onBlur({}) },
      preventDefault: () => (prevented = true),
    })
  );
  return prevented;
};
const blur = () => act(async () => props(field()).onBlur({}));
const get = (id: string) => hook.counters.find((c) => c.id === id)!;
const now = () => hook.counters.find((c) => c.id === hook.activeCounterId)!;

same(hook.activeCounterId, 'a', 'an archived counter is never the current one');
same(
  [get('a').totalImps, get('b').totalImps, get('old').totalImps],
  [6, 6, 5],
  'an improve while loading counts'
);

// A count, with improves coming in meanwhile
await click('5');
await act(async () => improve('parry'));
await act(async () => improve('dodge'));
await blur();
same(get('a').skills, { parry: 6, dodge: 2 }, 'a count only looked at takes nothing back');
await click('6');
await type('+2');
await press('Enter');
same(get('a').skills.parry, 8, 'two more');

// The bars show the skill under the mouse, or the one clicked
const parts = () =>
  all('[data-period-bar]').map((b) =>
    Number(b.querySelector('[data-skill-part]')?.getAttribute('data-skill-part') ?? 0)
  );
const bar = (i: number) => all('[data-period-bar]')[i].getAttribute('title');
const row = (skill: string) => all(`[data-skill-row="${skill}"]`)[0];
same(parts(), [0, 0, 0], 'no skill: the bars as they are');
same(
  [bar(0), bar(1), bar(2)],
  [
    '3 in 10 minutes, 2 periods ago\nWhich skills was not kept yet',
    '2 in 10 minutes, 1 period ago\ndodge 1\nparry 1',
    '3 this period\nparry 2\ndodge 1',
  ],
  'a bar says which skills it holds'
);
await fire(row('parry'), 'mouseover');
same(parts(), [0, 1, 2], 'its part of each bar');
same(bar(2), 'parry: 2 of 3 this period', 'and in words');
await fire(row('parry'), 'mouseout');
same(parts(), [0, 0, 0], 'the mouse is gone');
await click('dodge');
same(parts(), [0, 1, 1], 'clicked: they stay with it');
await fire(row('parry'), 'mouseover');
same(parts(), [0, 1, 2], 'one under the mouse goes first');
await fire(row('parry'), 'mouseout');
same(parts(), [0, 1, 1], 'then it is back');
await click('dodge');
same(parts(), [0, 0, 0], 'clicked again: let go');

// A skill that goes up has an arrow
same(all('[data-trend]').length, 0, 'none without a clear change');
await act(async () => {
  for (let i = 0; i < 9; i++) improve('dodge');
});
same(all('[data-trend]').length, 0, 'nor in the first hour');
await act(async () => hook.setSkillCount('a', 'dodge', 2));
await act(async () => hook.setActiveCounterId('b'));
same(
  all('[data-trend]').map((e) => [
    e.closest('[data-skill-row]')!.getAttribute('data-skill-row'),
    e.getAttribute('data-trend'),
    e.getAttribute('title'),
  ]),
  [
    [
      'parry',
      'up',
      'parry is speeding up: 12 imps in the last 30 minutes of training it.\nThat is 24 an hour, and it was 6.0 before',
    ],
  ],
  'one that goes up, and by how much'
);
await act(async () => hook.setActiveCounterId('a'));

// The large window
const inWindow = (selector: string) =>
  [...window.document.querySelectorAll(`[role="dialog"] ${selector}`)] as HTMLElement[];
const large = async (name: string) => {
  const el = inWindow('button').find((b) => b.textContent === name || b.title === name);
  if (!el) throw new Error(`no button "${name}" in the window`);
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })));
};
await click('All bars and more charts in a large window');
same(inWindow('[data-large-bar]').length > 0, true, 'opens with bars');
same(
  inWindow('[data-large-bar]').reduce((n, b) => n + Number(b.getAttribute('data-large-bar')), 0),
  now().recentPeriods!.reduce((a, b) => a + b, 0) + now().impsInCurrentPeriod,
  'that hold every improve of the periods'
);
same(inWindow('[data-lane]').some((l) => l.getAttribute('data-lane') === 'parry'), true, 'and a row for each skill'); // prettier-ignore
await large('Show growth');
same([inWindow('[data-large-bar]').length, inWindow('[data-growth]').length > 0], [0, true], 'as lines'); // prettier-ignore
await large('Show bars');
await large('Close (Esc)');
same(inWindow('*').length, 0, 'and closes');

// Imps for a skill
await click('+ Add imps to a skill');
await type('two');
await press('Enter');
same(
  [
    all('input').length,
    all('button').filter((b) => b.textContent!.startsWith('two-handed')).length,
  ],
  [1, 2],
  'several skills: the field stays, with all of them'
);
await type('nonsense');
await press('Enter');
same(host.textContent!.includes('No skill called "nonsense"'), true, 'none: it says so');
await type('two 3');
await fire(button('two-handed hafted'), 'mousedown');
same([get('a').skills['two-handed hafted'], all('input').length], [3, 0], 'click one of them');
await click('+ Add imps to a skill');
await type('hiding 5');
await press('Enter');
same(get('a').skills.hiding, 5, 'one the character has');
await click('+ Add imps to a skill');
same(
  [await press('Escape'), all('input').length],
  [true, 0],
  'Escape closes the field, not the panel'
);

// The period length, with Enter
const gear = 'Period notes and length, new, rename, archive, old counters';
await click(gear);
await type('30');
await press('Enter');
same(hook.periodLengthMinutes, 30, 'Enter saves the period length');
same(host.textContent!.includes('10 min bars are kept'), true, 'and says where the bars went');
await act(async () => hook.setPeriodLength(10));

// Clearing and back, while it runs
await act(async () => hook.setNotePeriods('a', true));
const total = get('a').totalImps;
await act(async () => hook.clearCounter('a'));
await click(`Undo clear (${total} imps)`);
await act(async () => improve('parry'));
same([get('a').totalImps, get('a').status, notes], [total + 1, 'running', []], 'runs on after it');

// "/counter clear" and "/counter start" in one button, from the phone: nothing is drawn between
let between: unknown[] = [];
await act(async () => {
  hook.stopCounter('a');
  between = [hook.newest().counters.find((c) => c.id === 'a')!.status];
  hook.startCounter('a');
});
same([...between, get('a').status], ['stopped', 'running'], 'each command sees what the last did');

// A mistake about an improve of the period before
await act(async () => hook.handleCounterMatch({ type: 'mistake' } as never));
same(get('a').totalImps, total, 'a mistake is taken back');

// New ones, and gone ones
await click(gear);
await click('New counter');
await press('Enter');
await act(async () => improve('climbing'));
same(
  [now().name, now().totalImps, Math.max(...hook.counters.map((c) => c.order!)) === now().order],
  ['Counter 3', 1, true],
  'a new counter counts at once, and is the last tab'
);
await act(async () => hook.deleteCounter(now().id));
same(now().name, 'December', 'deleted: the one beside it');
await act(async () => hook.deleteCounter('a'));
await act(async () => hook.deleteCounter('b'));
same(hook.activeCounterId, null, 'never one of the archive');
same(host.textContent!.includes('A counter counts your improves'), true, 'and it says what one is');

console.log(`${checks - failures}/${checks} counter panel checks passed`);
process.exit(failures ? 1 : 0);
