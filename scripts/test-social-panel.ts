/** The Social panel clicked through in a linkedom page: who is on, and the rosters */
import { parseHTML } from 'linkedom';
import type { SocialBook } from '../src/lib/social';
import type { WhoTitleMapping } from '../src/types/whoTitleMap';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
Object.assign(window, { innerWidth: 1200, innerHeight: 800 });
Object.assign(window.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ left: 0, top: 0, right: 50, bottom: 20, width: 50, height: 20 }),
});
const g = globalThis as unknown as Record<string, unknown>;
const stored: Record<string, string> = {};
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(g, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  ResizeObserver: Observer,
  MutationObserver: Observer,
  localStorage: {
    getItem: (k: string) => stored[k] ?? null,
    setItem: (k: string, v: string) => void (stored[k] = v),
  },
  IS_REACT_ACT_ENVIRONMENT: true,
});
(window.document as unknown as Record<string, unknown>).oninput = null;
const React = await import('react');
g.React = React;
const { act, createElement, useState } = React;
const { createRoot } = await import('react-dom/client');
const { WhoPanel } = await import('../src/components/WhoPanel');
const { WhoProvider } = await import('../src/contexts/WhoContext');
const { WhoTitleProvider } = await import('../src/contexts/WhoTitleContext');
const { SocialProvider } = await import('../src/contexts/SocialContext');
const { ChatProvider } = await import('../src/contexts/ChatContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { TerminalThemeProvider } = await import('../src/contexts/TerminalThemeContext');
const { DEFAULT_THEME } = await import('../src/lib/defaultTheme');
const { buildWhoSnapshot } = await import('../src/lib/whoPatterns');
const { changePerson, EMPTY_BOOK, forgetPerson } = await import('../src/lib/social');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}
const stub = (base: object) =>
  new Proxy(base, {
    get: (o, k) => (k in o ? (o as Record<string | symbol, unknown>)[k] : () => undefined),
  });

const snapshot = buildWhoSnapshot([
  'a silver insomniac       Vibrant',
  'a crafty hatchling       Distant',
  '[BH] Baron Merrin the braman     Vibrant',
  'Gorlam the braman        Vibrant',
  'There are roughly 15 people on.  Only 4 of them are friendly, though.',
  'Ferdarchi was last renewed 8 days 19 hours 24 minutes  ago.',
]);
const start: SocialBook = {
  ...EMPTY_BOOK,
  people: {
    jane: { name: 'Jane', race: 'human', flag: { tag: 'SR', day: 1 }, seen: 1 },
    reeve: { name: 'Reeve', flag: { tag: 'BH', day: 1 }, seen: 1 },
  },
};
let book = start;
let titles: WhoTitleMapping[] = [
  { id: 'a', whoTitle: 'a silver insomniac', playerName: 'Jane', confirmed: true },
];
const said: string[] = [];
const Page = () => {
  const [, again] = useState(0);
  const did = (f: () => void) => {
    f();
    again((n) => n + 1);
  };
  const wrap = (p: unknown, value: unknown, child: React.ReactNode) =>
    createElement(p as React.FC<{ value: unknown }>, { value }, child);
  const social = {
    book,
    change: (n: string, p: object) => did(() => (book = changePerson(book, n, p))),
    forget: (n: string) => did(() => (book = forgetPerson(book, n))),
  };
  const titleState = stub({
    resolveTitle: (t: string) => titles.find((m) => m.whoTitle === t) ?? null,
    createMapping: (whoTitle: string, playerName: string, confirmed: boolean) =>
      did(() => (titles = [...titles, { id: 'n', whoTitle, playerName, confirmed }])),
    updateMapping: (id: string, up: object) =>
      did(() => (titles = titles.map((m) => (m.id === id ? { ...m, ...up } : m)))),
  });
  const chat = stub({
    nameColors: { picked: {}, who: { jane: 'cyan' }, ready: true },
    showPerson: (n: string) => said.push(`chat ${n}`),
  });
  const panels = createElement(
    PanelProvider as unknown as React.FC<Record<string, unknown>>,
    {
      layout: { left: [], right: [] },
      activePanel: 'who',
      togglePanel: (p: string) => said.push(`open ${p}`),
    },
    createElement(WhoPanel, {})
  );
  return wrap(
    TerminalThemeProvider,
    DEFAULT_THEME,
    wrap(
      AppSettingsProvider,
      stub({ panelFontSize: 11, whoFontSize: null }),
      wrap(
        ChatProvider,
        chat,
        wrap(
          WhoProvider,
          { snapshot, refresh: () => said.push('who') },
          wrap(WhoTitleProvider, titleState, wrap(SocialProvider, social, panels))
        )
      )
    )
  );
};
const host = window.document.createElement('div') as unknown as HTMLElement;
window.document.body.appendChild(host as never);
await act(async () => createRoot(host).render(createElement(Page)));

const all = (sel: string) => [...window.document.querySelectorAll(sel)] as HTMLElement[];
const words = (el: HTMLElement) => el.textContent!.replace(/\s+/g, ' ').trim();
const fire = (el: HTMLElement | undefined, type: string, what: string) => {
  if (!el) throw new Error(`not there: ${what}`);
  const e = Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), {
    clientX: 5,
    clientY: 5,
  });
  return act(async () => void el.dispatchEvent(e as never));
};
const click = (name: string) =>
  fire(
    all('button').find(
      (b) => words(b) === name || (b.getAttribute('title') ?? '').split('\n')[0] === name
    ),
    'click',
    name
  );
const row = (title: string) =>
  fire(
    all(`[data-who-row]`).find((r) => r.getAttribute('data-who-row') === title),
    'click',
    title
  );
const member = (name: string) => fire(all(`[data-member="${name}"]`)[0], 'click', name);
const type = async (label: string, value: string, key?: string) => {
  const el = all('input').find(
    (i) => i.getAttribute('aria-label') === label || i.getAttribute('placeholder') === label
  )!;
  const props = () =>
    Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as Record<
      string,
      (e: unknown) => void
    >;
  await act(async () => {
    props().onChange({ target: { value } });
    props().onInput?.({ currentTarget: { value } });
  });
  if (key) await act(async () => props().onKeyDown({ key }));
};
const rows = () => all('[data-who-row]').map(words);
const roster = () => all('[data-member]').map(words);

same(
  rows(),
  [
    '[SR]Jane a silver insomniac',
    'a crafty hatchling?distant',
    '[BH]Baron Merrin the braman',
    'Gorlam the braman',
  ],
  'known behind a title: name and flag; unknown: the title alone'
);
same(host.textContent!.includes('4 shown of about 15 on'), true, 'the line at the bottom');
same(host.textContent!.includes('up 8d 19h'), true, 'time in short');

await row('a crafty hatchling');
await type('Name', 'reeve');
await fire(
  all('[role="switch"], input[type="checkbox"]')[0] ?? all('label button')[0],
  'click',
  'sure'
);
await fire(all('form')[0], 'submit', 'save');
same(titles[1]?.playerName, 'Reeve', 'named, with a capital');
same(titles[1]?.confirmed, false, 'as a guess');
same(rows()[1], '[BH]Reeve? a crafty hatchlingdistant', 'a guess has a question mark');
await row('a crafty hatchling');
await click('Yes, this is Reeve');
same(titles[1]?.confirmed, true, 'and is confirmed');
await row('a silver insomniac');
await click('Our chat');
same(said, ['chat Jane', 'open chat'], 'the chat opened');

await row('Gorlam the braman');
await click('In Healers Guild');
same(book.people.gorlam?.guild, 'HG', 'put in a guild');
same(rows()[3], 'Gorlam the braman', 'whose flag shows only once it was seen');
await type('Office', 'Porter');
same(book.people.gorlam?.post, 'Porter', 'given an office');
await type('Office', '');
same(book.people.gorlam?.post, '', 'which is cleared');
await click('In Blackhold');
same(
  [book.people.gorlam?.castle, book.people.gorlam?.guild],
  ['BH', null],
  'or in a castle: moved'
);
same(all('[role="menu"] [aria-pressed="true"], [title^="Not in "]').length, 1, 'never in two');
await click('Not in Blackhold');
same([book.people.gorlam?.castle, book.people.gorlam?.guild], [null, null], 'and taken out');

await click('Social');
same(words(all('[aria-pressed="true"]').at(-1)!).startsWith('[BH]'), true, 'a castle is open');
same(roster().length, 1, 'those with its flag');
await click('Add someone');
await type('Add someone to Blackhold', 'vera the elf', 'Enter');
same(book.people.vera, { name: 'Vera', castle: 'BH', guild: null }, 'added by hand, only the name');
same(roster().includes('Vera'), true, 'and on the roster');
await member('Vera');
await click('Forget Vera');
same(!!book.people.vera, true, 'one click does not forget');
await click('Silverwood Reach: 1 on now');
same(roster(), ['Jane'], 'on now behind a title');
same([stored.socialTab, stored.socialHouse], ['social', 'SR'], 'kept for next time');

console.log(`${checks - failures}/${checks} social panel checks passed`);
process.exit(failures ? 1 : 0);
