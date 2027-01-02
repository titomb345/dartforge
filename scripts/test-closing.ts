/**
 * Closing the window: what is not on disk yet is saved first, and only then
 * is the backend told that the window can go (TauriDataStoreProvider, and
 * `on_window_event` in lib.rs, which closes it after two seconds anyway).
 * Runs the real provider on a pretend disk. Run: npx tsx scripts/test-closing.ts
 */
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What reached the backend, in order */
const did: string[] = [];
const callbacks = new Map<number, (event: unknown) => void>();
const listeners = new Map<string, number>();
let slowDisk = 0;

async function invoke(cmd: string, args: unknown): Promise<unknown> {
  const a = args as Record<string, string>;
  switch (cmd) {
    case 'plugin:store|load':
      return 1;
    case 'plugin:store|get':
      return [['C:/data'], true];
    case 'plugin:event|listen':
      listeners.set(a.event, Number(a.handler));
      return 7;
    case 'resolve_data_dir':
      return 'C:/data';
    case 'write_data_file':
      await sleep(slowDisk);
      did.push(new TextDecoder().decode(args as Uint8Array).replace('\n', ' '));
      return true;
    case 'write_text_file':
      did.push(`${a.filename} ${a.content}`);
      return null;
    case 'append_to_log':
      await sleep(slowDisk);
      did.push(`log ${a.content.replace(/^\[.*?\] /, '').trim()}`);
      return null;
    case 'saved_for_closing':
      did.push('closed');
      return null;
    default:
      return null;
  }
}

Object.assign(window, {
  __TAURI_INTERNALS__: {
    invoke,
    transformCallback: (f: (event: unknown) => void) => {
      callbacks.set(callbacks.size + 1, f);
      return callbacks.size;
    },
  },
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
});
Object.assign(globalThis, {
  window,
  document: window.document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { DataStoreProvider } = await import('../src/contexts/TauriDataStoreProvider');
const { useDataStore } = await import('../src/contexts/DataStoreContext');
const { useSessionLogger } = await import('../src/hooks/useSessionLogger');
const { whenAsked } = await import('../src/lib/unsaved');

let failed = 0;
function check(ok: boolean, what: string, detail: unknown = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failed++;
}

let store!: DataStore;
let log!: ReturnType<typeof useSessionLogger>;
function Grab() {
  store = useDataStore();
  log = useSessionLogger(true, false, '24h');
  return null;
}
const root = createRoot(window.document.createElement('div') as unknown as Element);
await React.act(async () => {
  root.render(React.createElement(DataStoreProvider, null, React.createElement(Grab)));
  await sleep(50);
});

const close = () => {
  const handler = listeners.get('app:closing');
  callbacks.get(handler ?? 0)?.({ event: 'app:closing', id: 7, payload: null });
};

slowDisk = 60;
await store.set('counters.json', 'n', 5);
log.logOutput('The last line.\r\n');
// (As the map does: it holds its changes back for longer than the store)
const back = whenAsked(async () => {
  await store.set('map-_shared.json', 'place', 'here');
  await store.save('map-_shared.json');
});
check(did.length === 0, 'nothing is on disk yet', did);
close();
await sleep(20);
check(!did.includes('closed'), 'the window waits while it is being saved', did);
await sleep(400);
check(did.includes('counters.json {"n":5}'), 'a change of a moment ago is saved', did);
check(did.includes('map-_shared.json {"place":"here"}'), 'what a part held back too', did);
check(did.includes('log The last line.'), 'and the end of the session log', did);
check(
  did.at(-1) === 'closed' && did.filter((d) => d === 'closed').length === 1,
  'then it closes',
  did
);
back();

// Something that can't be saved holds nothing up
did.length = 0;
const quiet = console.error;
console.error = () => {};
const stuck = whenAsked(() => Promise.reject(new Error('held')));
close();
await sleep(50);
console.error = quiet;
check(did.join() === 'closed', 'a part that fails does not keep it open', did);
stuck();

await React.act(async () => root.unmount());
process.exit(failed ? 1 : 0);
