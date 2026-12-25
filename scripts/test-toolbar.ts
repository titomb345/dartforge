/**
 * The bar at the top: every panel can be reached from it, in the order of its
 * keys, the guide's "Show me" finds what it points at, and leaving the game
 * takes more than one click.
 */
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { PANEL_ACCENT } from '../src/lib/accents';
import { PANEL_SHORTCUTS } from '../src/lib/panelShortcuts';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  checks++;
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
const box = { left: 0, right: 100, top: 0, bottom: 30, width: 100, height: 30 };
window.HTMLElement.prototype.getBoundingClientRect = () => box as DOMRect;
Object.assign(window, { innerWidth: 1920, innerHeight: 1080, __TAURI_INTERNALS__: {} });
for (const [key, value] of Object.entries({
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { Toolbar } = await import('../src/components/Toolbar');
const { PanelProvider } = await import('../src/contexts/PanelLayoutContext');

const did: string[] = [];
const root = createRoot(window.document.getElementById('root')!);
const show = (props: object = {}, activePanel: string | null = null) =>
  act(async () =>
    root.render(
      h(
        PanelProvider,
        {
          layout: { left: ['map'], right: [] },
          activePanel,
          togglePanel: (p: string) => did.push(p),
        } as never,
        h(Toolbar, {
          connected: true,
          character: 'mazorn',
          statusMessage: 'Connected to dartmud.com:2526, encrypted',
          onReconnect: () => did.push('reconnect'),
          onDisconnect: () => did.push('disconnect'),
          onScreenshot: () => did.push('screenshot'),
          ...props,
        })
      )
    )
  );
const buttons = (inMenu: boolean) =>
  [...window.document.querySelectorAll('button')].filter(
    (b) => !!b.closest('[data-popover-menu]') === inMenu
  );
const click = (b: Element) =>
  act(async () => void b.dispatchEvent(new window.Event('click', { bubbles: true })));
const named = (label: string) => buttons(false).find((b) => b.textContent === label)!;

await show();
const bar = () => buttons(false).map((b) => b.textContent);
same(
  bar(),
  [
    ...['Mazorn', 'Social', 'Chat', 'Counters', 'Skills', 'Notes', 'Map', 'Allocs', 'Body'],
    ...['Currency', 'Babel', 'Automation', 'DartForge'],
  ],
  'what is on the bar'
);
same(
  buttons(false)
    .filter((b) => b.hasAttribute('data-pinned'))
    .map((b) => b.textContent),
  ['Map'],
  'a pinned panel is marked'
);
await click(named('Mazorn'));
same(did, [], 'one click on the name does not disconnect');
same(
  window.document.querySelector('[data-popover-menu]')?.textContent,
  'Connected to dartmud.com:2526, encryptedDisconnect',
  'it says how you are connected'
);
await click(buttons(true)[0]);
same(did.splice(0), ['disconnect'], 'the second one does');
same(buttons(true).length, 0, 'and the menu closes');

// (Map is pinned: a click on it too is told, and points it out)
for (const b of buttons(false).slice(1, -2)) await click(b);
const opened = did.splice(0);
const keys: Record<string, string> = {};
for (const label of ['Automation', 'DartForge']) {
  await click(named(label));
  // (The last one in Automation is no panel: it stops everything)
  const count = buttons(true).length - (label === 'Automation' ? 1 : 0);
  for (let i = 0; i < count; i++) {
    if (i > 0) await click(named(label));
    const text = buttons(true)[i].textContent ?? '';
    await click(buttons(true)[i]);
    keys[did[did.length - 1]] = text;
  }
}
const inMenus = did.splice(0);
const last = async () => {
  await click(named('Automation'));
  const button = buttons(true)[buttons(true).length - 1];
  const text = button.textContent;
  await click(button);
  return text;
};
same(
  [await last(), await last(), did.splice(0)],
  ['Stop all triggers and timers', 'Start triggers and timers again', []],
  'one click stops all of them, and starts them again'
);
same(
  [...opened, ...inMenus].sort(),
  [...Object.keys(PANEL_ACCENT), 'screenshot'].sort(),
  'every panel can be reached, once'
);
const digits = PANEL_SHORTCUTS.filter((s) => s.mod === 'ctrl').map((s) => s.panel);
same(opened.slice(0, 9), digits, 'in the order of Ctrl+1 to 9');
same(
  inMenus.filter((p) => p !== 'screenshot' && !/Alt\+[A-Z]$/.test(keys[p])),
  [],
  'the menus show the keys'
);

await show({}, 'timers');
same(
  [...window.document.querySelectorAll('[aria-haspopup="menu"]')]
    .filter((b) => b.className.includes('text-text-heading cursor-pointer'))
    .map((b) => b.textContent)
    .filter((t) => t !== 'Mazorn'),
  ['Automation'],
  'the menu a panel came out of is lit while it is open'
);

const guide = readFileSync(new URL('../src/lib/helpContent.ts', import.meta.url), 'utf8');
const targets = [...new Set([...guide.matchAll(/helpId: '(toolbar-[^']+)'/g)].map((m) => m[1]))];
const held = new Set(
  [...window.document.querySelectorAll('[data-help-id]')].flatMap((e) =>
    e.getAttribute('data-help-id')!.split(' ')
  )
);
same([targets.length > 15, targets.filter((t) => !held.has(t))], [true, []], 'the guide finds all');

await show({ character: null });
same(bar()[0], 'Online', 'connected, nobody logged in');
const width = () => /\bw-\[\d+px\] shrink-0\b/.exec(buttons(false)[0].className)?.[0];
const online = width();
await show({ connected: false, character: null });
same(bar()[0], 'Offline', 'offline');
same([typeof online, width()], ['string', online], 'as wide as before: nothing beside it moves');
await click(named('Offline'));
same(did.splice(0), ['reconnect'], 'and one click connects');

if (failures) {
  console.error(`${failures} of ${checks} checks failed`);
  process.exit(1);
}
console.log(`All ${checks} toolbar checks passed`);
process.exit(0);
