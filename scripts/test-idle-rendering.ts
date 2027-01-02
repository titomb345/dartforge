/**
 * Regression test: what keeps an idle client idle, without anything it shows
 * going stale. Components and hooks run in React on a linkedom DOM.
 *
 *  1. SlideOut: a panel is not mounted before its first opening; closed, it
 *     stops rendering once it has slid out and keeps its state; reopened, its
 *     first render already has the current data. A pop-up it opened, a guide
 *     spotlight on something inside it, and `alwaysLive` each keep it live.
 *  2. useSecondTick: one timer for all callers, none left behind, quiet while
 *     the window is hidden and caught up when it shows. useEachSecond renders
 *     only when the number it reads is another.
 *  3. useImproveCounters: the beat of a running counter re-renders nothing,
 *     yet the elapsed time is right when asked for and the period still rolls
 *     over; a suspension is still not counted.
 *  4. The game clock and the vitals keep the same objects when nothing moved.
 *  5. Chat times read exactly as toLocaleString wrote them.
 */
import { parseHTML } from 'linkedom';
import type { ReactNode } from 'react';
import type { DataStore } from '../src/contexts/DataStoreContext';
import type { ImproveCounter } from '../src/types/counter';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
const g = globalThis as unknown as Record<string, unknown>;
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const doc = window.document as unknown as Document;
let hidden = false;
Object.defineProperty(doc, 'hidden', { configurable: true, get: () => hidden });

// ---------------------------------------------------------------------------
// A clock and intervals the test moves by hand
// ---------------------------------------------------------------------------
let now = new Date(2026, 11, 23, 12, 0, 0).getTime();
const timers = new Map<number, { at: number; every: number | null; fn: () => void }>();
let nextId = 1;
const add = (fn: () => void, ms: number, repeat: boolean) => {
  timers.set(nextId, { at: now + ms, every: repeat ? ms : null, fn });
  return nextId++;
};
const real = { setTimeout: globalThis.setTimeout, now: Date.now };
Date.now = () => now;

const React = await import('react');
const { act, useEffect, useState } = React;
const { createRoot } = await import('react-dom/client');
const { SlideOut } = await import('../src/components/SlideOut');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { SpotlightProvider, useSpotlight } = await import('../src/contexts/SpotlightContext');
const { useKeepPanelLive } = await import('../src/contexts/PanelLiveContext');
const { WhoProvider, useWhoContext } = await import('../src/contexts/WhoContext');
const { DataStoreContext } = await import('../src/contexts/DataStoreContext');
const { useEachSecond, useSecondTick } = await import('../src/hooks/useSecondTick');
const { useImproveCounters } = await import('../src/hooks/useImproveCounters');
const { useGameClock } = await import('../src/hooks/useGameClock');
const { useAura } = await import('../src/hooks/useAura');
const { formatChatTime, formatFullTimestamp } = await import('../src/lib/chatTime');
const others = (await Promise.all([
  import('../src/contexts/TerminalThemeContext').then((m) => m.TerminalThemeProvider),
  import('../src/contexts/AppSettingsContext').then((m) => m.AppSettingsProvider),
  import('../src/contexts/VariableContext').then((m) => m.VariableProvider),
  import('../src/contexts/AliasContext').then((m) => m.AliasProvider),
  import('../src/contexts/TriggerContext').then((m) => m.TriggerProvider),
  import('../src/contexts/TimerContext').then((m) => m.TimerProvider),
  import('../src/contexts/SignatureContext').then((m) => m.SignatureProvider),
  import('../src/contexts/SkillTrackerContext').then((m) => m.SkillTrackerProvider),
  import('../src/contexts/ChatContext').then((m) => m.ChatProvider),
  import('../src/contexts/ImproveCounterContext').then((m) => m.ImproveCounterProvider),
  import('../src/contexts/MapContext').then((m) => m.MapProvider),
  import('../src/contexts/AllocContext').then((m) => m.AllocProvider),
  import('../src/contexts/LoadoutContext').then((m) => m.LoadoutProvider),
  import('../src/contexts/WhoTitleContext').then((m) => m.WhoTitleProvider),
  import('../src/contexts/SocialContext').then((m) => m.SocialProvider),
])) as unknown as React.ComponentType<{ value: unknown; children?: ReactNode }>[];

// Only now: React has its own scheduling set up on the real timers
Object.assign(g, {
  setTimeout: (fn: () => void, ms = 0) => add(fn, ms, false),
  clearTimeout: (id: number) => void timers.delete(id),
  setInterval: (fn: () => void, ms: number) => add(fn, ms, true),
  clearInterval: (id: number) => void timers.delete(id),
});

/** Let `ms` pass, firing what falls due */
async function pass(ms: number) {
  const end = now + ms;
  for (;;) {
    const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!due) break;
    const [id, t] = due;
    now = Math.max(now, t.at);
    if (t.every === null) timers.delete(id);
    else t.at += t.every;
    await act(async () => t.fn());
  }
  now = end;
}

let failures = 0;
function check(what: string, ok: boolean, detail: unknown = '') {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
}

function mount() {
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const root = createRoot(host);
  return {
    host,
    render: (el: ReactNode) => act(async () => root.render(el)),
    unmount: () => act(async () => root.unmount()),
  };
}
const h = React.createElement;

// ---------------------------------------------------------------------------
console.log('1. SlideOut');
{
  let renders = 0;
  let mounts = 0;
  let popUp = false;
  let setLocal: (v: string) => void = () => {};
  const seen: unknown[] = [];
  function Panel({ prop }: { prop: string }) {
    renders++;
    const { snapshot } = useWhoContext();
    const [local, set] = useState('fresh');
    setLocal = set;
    useKeepPanelLive(popUp);
    useEffect(() => void mounts++, []);
    seen.push(snapshot);
    return h('p', null, `${prop} ${String(snapshot)} ${local}`);
  }
  let spotlight: ReturnType<typeof useSpotlight> | null = null;
  function Spot() {
    spotlight = useSpotlight();
    return null;
  }
  const m = mount();
  const fixed = others.map(() => ({}));
  const layout = { left: [], right: [] };
  const noop = () => {};
  const show = (open: boolean, who: string, alwaysLive = false) => {
    let el: ReactNode = h(PanelProvider, {
      layout,
      activePanel: open ? 'chat' : null,
      togglePanel: noop,
      closePanel: noop,
      pinPanel: noop,
      children: h(
        SpotlightProvider,
        null,
        h(Spot),
        h(SlideOut, {
          panel: 'chat',
          pinnable: 'chat',
          alwaysLive,
          children: h(Panel, { prop: who }),
        })
      ),
    });
    el = h(WhoProvider, { value: { snapshot: who, refresh: noop } as never, children: el });
    others.forEach((P, i) => (el = h(P, { value: fixed[i] }, el)));
    return m.render(el);
  };
  const text = () => m.host.textContent;

  await show(false, 'a');
  await show(false, 'b');
  check('not mounted before it is first opened', renders === 0 && text() === '', text());
  await show(true, 'c');
  check('mounted by the render that opens it', text() === 'c c fresh', text());
  await act(async () => setLocal('typed'));
  await show(false, 'd');
  check('still live while it slides out', text() === 'd d typed', text());
  await pass(400);
  const before = renders;
  for (const who of ['e', 'f', 'g']) await show(false, who);
  check('closed: new props and data render nothing', renders === before, renders - before);
  check('closed: its contents stay in place', text() === 'd d typed', text());
  seen.length = 0;
  await show(true, 'h');
  check('reopened: current at once, state kept', text() === 'h h typed', text());
  check(
    'reopened: no render with the old data',
    seen.every((s) => s === 'h'),
    seen
  );
  check('mounted once over all of it', mounts === 1, mounts);

  popUp = true;
  await show(true, 'i');
  await show(false, 'j');
  await pass(1000);
  await show(false, 'k');
  check('a pop-up of its own keeps it live', text() === 'k k typed', text());
  popUp = false;
  await show(false, 'l');
  await pass(1000);
  await show(false, 'm');
  check('and lets it freeze when it closes', text() === 'l l typed', text());

  await act(async () => spotlight!.highlight('chat-filters', ''));
  check("the guide's spotlight wakes it", text() === 'm m typed', text());
  await act(async () => spotlight!.highlight('toolbar-chat', ''));
  await pass(1000);
  await show(false, 'n');
  check('a spotlight elsewhere does not', text() === 'm m typed', text());
  await show(false, 'o', true);
  check('alwaysLive follows while closed', text() === 'o o typed', text());
  await m.unmount();
  check('no timers left', timers.size === 0, timers.size);
}

// ---------------------------------------------------------------------------
console.log('2. useSecondTick');
{
  let renders = 0;
  const Tick = ({ on }: { on: boolean }) => {
    useSecondTick(on);
    renders++;
    return null;
  };
  const m = mount();
  const three = (on: boolean) =>
    h(
      'div',
      null,
      [1, 2, 3].map((k) => h(Tick, { key: k, on }))
    );
  await m.render(three(true));
  check('three callers share one timer', timers.size === 1, timers.size);
  renders = 0;
  await pass(2000);
  check('each renders once a second', renders === 6, renders);
  hidden = true;
  renders = 0;
  await pass(5000);
  check('nothing while the window is hidden', renders === 0, renders);
  hidden = false;
  await act(
    async () =>
      void doc.dispatchEvent(new (window as never as typeof globalThis).Event('visibilitychange'))
  );
  check('caught up as soon as it shows', renders === 3, renders);
  await m.render(three(false));
  check('no timer when none is active', timers.size === 0, timers.size);
  // What is only a new number once a minute renders once a minute
  const from = now;
  let shown = -1;
  const Minutes = () => {
    shown = useEachSecond(() => Math.floor((now - from) / 60_000));
    renders++;
    return null;
  };
  await m.render(h(Minutes));
  renders = 0;
  await pass(59_000);
  check('the same number renders nothing', renders === 0 && shown === 0, renders);
  await pass(2000);
  check('another one does', renders === 1 && shown === 1, [renders, shown]);
  await m.unmount();
}

// ---------------------------------------------------------------------------
console.log('3. useImproveCounters');
{
  const files: Record<string, Record<string, unknown>> = {};
  const store = {
    ready: true,
    get: async (f: string, k: string) => files[f]?.[k] ?? null,
    set: async (f: string, k: string, v: unknown) => void ((files[f] ??= {})[k] = v),
    save: async () => {},
    delete: async () => {},
  } as unknown as DataStore;
  let renders = 0;
  let hook: ReturnType<typeof useImproveCounters>;
  const notes: string[] = [];
  const Host = () => {
    renders++;
    hook = useImproveCounters('tester', true, undefined, (c, imps) =>
      notes.push(`${c.name} ${imps}`)
    );
    return null;
  };
  const m = mount();
  await m.render(h(DataStoreContext.Provider, { value: store }, h(Host)));
  await act(async () => void hook.createCounter('Session'));
  const c = (): ImproveCounter => hook.counters[0];
  await act(async () => hook.startCounter(c().id));
  await act(async () =>
    hook.handleCounterMatch({ type: 'self-improve', skill: 'stealth' } as never)
  );
  renders = 0;
  const same = hook!;
  await pass(10_000);
  // (React may render once more before it starts skipping unchanged state)
  check('ten seconds of running render at most once', renders <= 1, renders);
  check('the returned object is the same one', same === hook!);
  check(
    'the elapsed time is right when asked',
    hook!.getElapsedMs(c()) === 10_000,
    hook!.getElapsedMs(c())
  );
  await pass(10 * 60_000);
  check(
    'the period rolled over by itself',
    c().impsInCurrentPeriod === 0 && c().totalImps === 1,
    c()
  );
  check('what it held is kept', c().recentPeriods?.join() === '1', c().recentPeriods);
  check('no note unless it is asked for', notes.length === 0, notes);
  await act(async () => hook.setNotePeriods(c().id, true));
  await act(async () =>
    hook.handleCounterMatch({ type: 'self-improve', skill: 'stealth' } as never)
  );
  check('this period by skill', c().periodSkills?.stealth === 1, c().periodSkills);
  await pass(20 * 60_000);
  check('one note per period, quiet ones too', notes.join() === 'Session 1,Session 0', notes);
  const active = hook!.getElapsedMs(c());
  now += 3_600_000; // the machine slept for an hour
  await pass(1000);
  const gained = hook!.getElapsedMs(c()) - active;
  check('an hour asleep is not counted', gained <= 2000, gained);
  await m.unmount();
}

// ---------------------------------------------------------------------------
console.log('4. Values that did not move');
{
  let clockRenders = 0;
  let aura: ReturnType<typeof useAura>;
  let auraRenders = 0;
  const Clock = () => {
    useGameClock();
    clockRenders++;
    return null;
  };
  const Aura = () => {
    aura = useAura();
    auraRenders++;
    return null;
  };
  const m = mount();
  await m.render(h('div', null, h(Clock), h(Aura)));
  clockRenders = 0;
  await pass(120_000);
  // Twelve looks at the clock; a game hour is longer than two minutes, and
  // React may render once more before it bails out
  check('the game clock renders on a change, not a look', clockRenders <= 3, clockRenders);
  const reading = (color: string) => ({
    level: { key: 'red', label: 'Red' } as never,
    raw: '',
    mudColor: null,
    mudColors: [{ text: 'red', color }] as never,
  });
  await act(async () => aura.updateAura(reading('red')));
  const first = aura!;
  auraRenders = 0;
  for (let i = 0; i < 5; i++) await act(async () => aura.updateAura(reading('red')));
  check(
    'the same aura again changes nothing',
    aura!.auraMudColors === first.auraMudColors && auraRenders <= 1,
    auraRenders
  );
  await act(async () => aura.updateAura(reading('green')));
  check('another color does', aura!.auraMudColors !== first.auraMudColors);
  await m.unmount();
}

// ---------------------------------------------------------------------------
console.log('5. Chat times');
{
  const at = new Date(2026, 0, 5, 0, 7, 9);
  for (const hour12 of [true, false]) {
    const short = { hour: hour12 ? 'numeric' : '2-digit', minute: '2-digit', hour12 } as const;
    const full = {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      second: '2-digit',
      ...short,
    } as const;
    const otherYear = at.getFullYear() === new Date().getFullYear() ? '' : `, ${at.getFullYear()}`;
    check(
      `time of day, ${hour12 ? 12 : 24}h`,
      formatChatTime(at, hour12, now) === at.toLocaleTimeString([], short)
    );
    check(
      `tooltip, ${hour12 ? 12 : 24}h`,
      formatFullTimestamp(at, hour12) === at.toLocaleString([], full) + otherYear
    );
  }
  const ago = (ms: number) => formatChatTime(new Date(now - ms), true, now);
  check(
    'now / minutes / hours',
    [
      ago(-5000),
      ago(59_999),
      ago(60_000),
      ago(3_599_999),
      ago(3_600_000),
      ago(21_599_999),
    ].join() === 'now,now,1m,59m,1h,5h'
  );
}

Date.now = real.now;
console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
