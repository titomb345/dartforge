/**
 * The Settings panel: what its front page says, the search that shows the
 * settings themselves, and that typing a number changes nothing halfway.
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
  self: window,
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  HTMLTextAreaElement: window.HTMLTextAreaElement,
  Node: window.Node,
  ResizeObserver: Observer,
  MutationObserver: Observer,
  Audio: class {
    pause() {}
    async play() {}
  },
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

const asked: string[] = [];
let chosen: string | null = 'C:/sounds/Big gong!.wav';
(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
  transformCallback: () => 1,
  invoke: async (command: string, args: Record<string, unknown>) => {
    asked.push(command);
    if (command === 'list_session_logs') return Array(1336).fill({});
    if (command === 'list_backups')
      return [{ path: 'b1', timestamp: '2026-12-25T08-45-29', tag: 'auto', size: 5e6 }];
    if (command === 'plugin:dialog|open') return chosen;
    if (command === 'check_dir_valid') return true;
    if (command === 'import_sound_file') return `custom-${args.soundId as string}.wav`;
    if (command === 'plugin:store|get') return [null, false];
    return null;
  },
};
const React = await import('react');
g.React = React;
const { act, createElement: h, useState } = React;
const { createRoot } = await import('react-dom/client');
const { SettingsPanel } = await import('../src/components/SettingsPanel');
const { AliasProvider } = await import('../src/contexts/AliasContext');
const { TriggerProvider } = await import('../src/contexts/TriggerContext');
const { TimerProvider } = await import('../src/contexts/TimerContext');
const { ChatProvider } = await import('../src/contexts/ChatContext');
const { DataStoreContext } = await import('../src/contexts/DataStoreContext');
const { AppSettingsProvider } = await import('../src/contexts/AppSettingsContext');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');
const { DEFAULT_THEME } = await import('../src/lib/defaultTheme');
const { saySettings, sayFolder, sayStamp, soundNameError, soundNameFrom } =
  await import('../src/lib/settingsWords');

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// ── Words ────────────────────────────────────────────────────────
const all5 = { say: true, shout: true, ooc: true, tell: true, sz: true };
let now: Record<string, unknown> = {
  autoLoginEnabled: true,
  autoLoginCharacters: [
    { name: 'Bill', password: 'x' },
    { name: 'Tril', password: 'y' },
  ],
  autoLoginActiveSlot: 0,
  lastLoginTimestamp: null,
  lastLoginSlot: null,
  postSyncEnabled: true,
  postSyncCommands: 'inventory\n\nwho',
  commandSeparator: ';;',
  commandEchoEnabled: false,
  selectOnSend: false,
  doorKeys: 5,
  keypadDoors: false,
  whoAutoRefreshEnabled: true,
  whoRefreshMinutes: 3,
  alignmentTrackingEnabled: false,
  alignmentTrackingMinutes: 5,
  equipAutoRefreshEnabled: false,
  equipRefreshMinutes: 5,
  statsCheckEnabled: false,
  statsCheckMinutes: 5,
  antiIdleEnabled: true,
  antiIdleCommand: 'hp',
  antiIdleMinutes: 10,
  showTimerBadges: true,
  hiddenTimerBadges: ['who'],
  actionBlockingEnabled: true,
  panelFontSize: 11,
  portraitMode: false,
  antiSpamEnabled: true,
  stripPromptsEnabled: true,
  boardDatesEnabled: false,
  showSkillCounts: true,
  townMapperEnabled: true,
  counterHotThreshold: 5,
  counterColdThreshold: 0,
  chatNotifications: all5,
  customChime1: null,
  customChime2: null,
  customSounds: [{ name: 'Impsound', fileName: 'custom-Impsound.wav' }],
  sessionLoggingEnabled: true,
  terminalScrollback: 500000,
  chatHistorySize: 50000,
  commandHistorySize: 5000,
  autoBackupEnabled: true,
  companionEnabled: false,
  companionPort: 3333,
};
const said = saySettings({
  ...now,
  fontFamily: 'Consolas',
  fontSize: 14,
  ownColors: true,
  soundAlerts: { ...all5, ooc: false, shout: false, sz: false },
  logs: 1336,
  dataDir: 'C:\\Users\\x\\Dropbox\\DM\\Dartforge',
} as never);
same(
  [said.characters, said.login, said.itself, said.look, said.text],
  [
    'signs in by itself: Bill, Tril',
    'sends 2 lines',
    'who 3 min, hp 10 min',
    'Consolas 14, panels 11, your colors',
    'spam folded, prompts hidden',
  ],
  'each line says how it is'
);
same(
  [said.counters, said.sounds, said.logs, said.folder],
  ['hot from 5', 'sounds for tells, says, 1 of your own', 'on, 1,336 kept', 'in Dropbox'],
  'and these'
);
same([sayFolder(null), sayFolder('D:/DartForge')], ['the usual folder', 'DartForge'], 'folders');
const at = new Date(2026, 11, 25, 9);
same(
  [
    '2026-12-25T08-45-29',
    '2026-12-24T23-05-00',
    '2026-12-22T00-10-00',
    '2026-11-02T13-00-00',
    '2025-11-02T13-00-00',
  ].map((t) => sayStamp(t, at)),
  [
    'Today 8:45 AM',
    'Yesterday 11:05 PM',
    'Tuesday 12:10 AM',
    'November 2 1:00 PM',
    'November 2, 2025 1:00 PM',
  ],
  'when a backup was made'
);
same(soundNameFrom('C:\\x\\Big gong!.wav'), 'Big-gong', 'a name from a file');
same(
  ['ok_1', '', 'a b', 'Chime1', 'impsound'].map((n) => soundNameError(n, ['Impsound']) === null),
  [true, false, false, false, false],
  'names a sound can have'
);

// ── The panel ────────────────────────────────────────────────────
let sounds = all5;
let theme = { ...DEFAULT_THEME };
let display = {
  fontSize: 14,
  fontFamily: 'Courier New',
  promptChar: '>',
  promptColor: '#00ff00',
  wrapColumn: 0,
};
const reloaded: string[] = [];
let panel: string | null = 'settings';
let show: (p: string | null) => void = () => {};
const Page = () => {
  const [tab, setTab] = useState<string | null>('settings');
  const [, again] = useState(0);
  const render = () => again((n) => n + 1);
  panel = tab;
  show = setTab;
  const set = (change: object) => {
    now = { ...now, ...change };
    render();
  };
  const settings = new Proxy(now, {
    get: (o, k) => {
      const key = String(k);
      if (key in o) return o[key];
      if (!key.startsWith('update')) return undefined;
      return (v: unknown) => set({ [key.charAt(6).toLowerCase() + key.slice(7)]: v });
    },
  });
  const lists = { merged: [] };
  const look = {
    theme,
    onColor: (k: string, v: string) => ((theme = { ...theme, [k]: v }), render()),
    onAllColorsBack: () => ((theme = { ...DEFAULT_THEME }), render()),
    display,
    onDisplay: (k: string, v: unknown) => ((display = { ...display, [k]: v }), render()),
    colorNames: false,
    onColorNames: () => {},
  };
  const chat = {
    soundAlerts: sounds,
    toggleSoundAlert: (t: keyof typeof all5) => (
      (sounds = { ...sounds, [t]: !sounds[t] }),
      render()
    ),
  };
  const wrap = (p: unknown, value: unknown, child: React.ReactNode) =>
    h(p as React.FC<{ value: unknown }>, { value }, child);
  return wrap(
    DataStoreContext.Provider,
    { activeDataDir: null, reloadFromDir: async (d: string) => void reloaded.push(d) },
    wrap(
      AppSettingsProvider,
      settings,
      wrap(
        ChatProvider,
        chat,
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
                  togglePanel: (p: string) => setTab((t) => (t === p ? null : p)),
                  closePanel: () => setTab(null),
                },
                h(SettingsPanel, {
                  companionServer: { info: null, error: null },
                  look: look as never,
                })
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
const page = () => text(doc.getElementById('root') as unknown as El);

const line = (id: string) => all('[data-line]').find((l) => l.dataset.line === id)!;
const parts = () => all('[data-part]').map((p) => text(p));
await settle(20);
same(all('[data-line]').length, 15, 'a line for each page');
same(text(line('logs')).includes('1,336 kept'), true, 'with how it is set');
await click(line('blocked'));
same(page().startsWith('Being blocked'), true, 'a click opens its page');
await click(all('[role=switch]')[0]);
same(now.actionBlockingEnabled, false, 'where it can be changed');
same(await key('Escape', all('[role=switch]')[0]), true, 'Escape goes back');
same(text(line('blocked')).includes('at once'), true, 'and the line says so');

await type('Search all settings', 'sIzE panel');
same(parts().length, 1, 'the search finds the one setting');
await click(button('Text size of the panels: more'));
same(now.panelFontSize, 12, 'to change right there');
await type('Search all settings', 'chat messages');
const field50 = field('Chat messages') ?? (all('input[type=number]')[0] as never);
await act(async () =>
  propsOf(field50).onChange({ target: { value: '5' }, currentTarget: { value: '5' } })
);
same(now.chatHistorySize, 50000, 'a number half typed throws nothing away');
await type('Search all settings', 'antispam zzz');
same(parts().length, 0, 'nothing');
same(page().includes('Nothing found for “antispam zzz”'), true, 'and it says so');
same(asked.includes('list_backups'), false, 'and no backup was looked at for it');
same(await key('Escape', all('input')[0]), true, 'Escape ends the search');
same(panel, 'settings', 'and not the panel');

await act(async () => show('appearance'));
await settle();
same(page().startsWith('Look'), true, 'Alt+P opens the page Look');
await click(button('Bright red'));
await type('Bright red as a code', '#12zz3456');
same(theme.brightRed, '#123456', 'a color by its code');
await click(button('All as they came'));
same(theme.brightRed, '#123456', 'all of them: it asks');
await click(button('Yes, all of them'));
same(theme.brightRed, DEFAULT_THEME.brightRed, 'and then does it');
await click(button('Break lines at: more'));
same([display.wrapColumn, all('[aria-label="Break lines at: less"]').length], [60, 1], 'widths');
await click(button('As it came: the edge'));
same(display.wrapColumn, 0, 'back to the edge');

await act(async () => show('settings'));
await settle();
await click(line('sounds'));
await click(button('OOC: sound'));
same([sounds.ooc, sounds.say], [false, true], 'no sound for OOC');
await click(button('Add one…'));
same(
  (field('Its name') as { value?: string } | undefined) !== undefined,
  true,
  'a file, then its name'
);
same(value('Its name'), 'Big-gong', 'from the file');
await click(button('Add'));
same(
  (now.customSounds as { name: string }[]).map((s) => s.name),
  ['Impsound', 'Big-gong'],
  'added'
);
chosen = null;
await click(all('button').filter((b) => text(b) === 'Other file…')[0]);
same(now.customChime1, null, 'no file chosen, nothing changed');

// Fewer chat messages: it asks before any are thrown away
await act(async () => show(null));
await act(async () => show('settings'));
await settle();
await type('Search all settings', 'chat messages');
const messages = all('input[type=number]')[0];
const put = async (to: string) => {
  await act(async () =>
    propsOf(messages).onChange({ target: { value: to }, currentTarget: { value: to } })
  );
  await act(async () =>
    (propsOf(messages) as unknown as { onBlur: (e: object) => void }).onBlur({
      target: { value: to },
      currentTarget: { value: to },
    })
  );
  await settle();
};
await put('700');
same(now.chatHistorySize, 50000, 'fewer: nothing is gone yet');
await click(button('Leave it at 50,000'));
same(page().includes('gone for good'), false, 'left as it is');
await put('700');
await click(button('Keep 700'));
same(now.chatHistorySize, 700, 'said yes: done');

// Another folder: it asks, since nothing is copied
await type('Search all settings', 'dropbox');
chosen = 'D:/Other';
await click(button('Add a folder…'));
same([reloaded.length, page().includes('Nothing is copied')], [0, true], 'a folder: it asks');
await click(button('Cancel'));
same(reloaded.length, 0, 'cancelled');
await click(button('Add a folder…'));
await click(button('Use that folder'));
same(reloaded, [['D:/Other']], 'said yes: it is used');

await act(async () => root.unmount());
if (failures > 0) {
  console.error(`${failures} of ${checks} settings panel checks failed`);
  process.exit(1);
}
console.log(`${checks}/${checks} settings panel checks passed`);
process.exit(0);
