/**
 * Restoring a backup: nothing the app still has in memory may be written over
 * the restored files (TauriDataStoreProvider.restoreBackup). Runs the real
 * provider on a pretend disk. Run: npx tsx scripts/test-restore-backup.ts
 */
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';

const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
let reloads = 0;
let failRestore = false;
let duringRestore = () => {};
const disk: Record<string, string> = { 'map-x.json': '{"mapData":"old"}', 'n.txt': 'old' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function invoke(cmd: string, args: unknown): Promise<unknown> {
  const a = args as Record<string, string>;
  switch (cmd) {
    case 'plugin:store|load':
      return 1;
    case 'plugin:store|get':
      return [['C:/data'], true];
    case 'resolve_data_dir':
      return 'C:/data';
    case 'read_data_file':
      return disk[a.filename] ? JSON.parse(disk[a.filename]) : null;
    case 'write_data_file': {
      const text = new TextDecoder().decode(args as Uint8Array);
      const end = text.indexOf('\n');
      disk[text.slice(0, end)] = text.slice(end + 1);
      return null;
    }
    case 'write_text_file':
      disk[a.filename] = a.content;
      return null;
    case 'restore_backup':
      safety = disk['map-x.json'];
      duringRestore();
      await sleep(300); // longer than the 200 ms save delay
      if (failRestore) throw new Error('bad zip');
      disk['map-x.json'] = '{"mapData":"restored"}';
      disk['n.txt'] = 'restored';
      return null;
    default:
      return null;
  }
}
let safety = '';

Object.assign(window, {
  __TAURI_INTERNALS__: { invoke, transformCallback: () => 0 },
  location: { reload: () => reloads++ },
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

let store!: DataStore;
function Grab() {
  store = useDataStore();
  return null;
}

let failed = 0;
function check(ok: boolean, what: string) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failed++;
}

const el = window.document.getElementById('root') as unknown as Element;
await React.act(async () => {
  createRoot(el).render(React.createElement(DataStoreProvider, null, React.createElement(Grab)));
  await sleep(20);
});
check(store.ready, 'the provider starts');

// A restore that fails: play goes on, and what was held is saved after all
await store.set('map-x.json', 'mapData', 'before');
failRestore = true;
duringRestore = () => {
  void store.set('map-x.json', 'mapData', 'during');
  void store.writeText('n.txt', 'during');
};
const error = await store.restoreBackup!('b.zip').then(
  () => null,
  (e: Error) => e.message
);
await sleep(300);
check(error === 'bad zip' && reloads === 0, 'a failed restore says so and does not reload');
check(safety === '{"mapData":"before"}', 'unsaved changes reach the disk before the restore');
check(disk['map-x.json'] === '{"mapData":"during"}', 'held data is saved after a failed restore');
check(disk['n.txt'] === 'during', 'held text is saved after a failed restore');

// One that works: nothing in memory reaches the restored files
failRestore = false;
await store.restoreBackup!('b.zip');
void store.set('map-x.json', 'mapData', 'after');
void store.save('map-x.json');
void store.flushAll();
await sleep(300);
check(reloads === 1, 'the app reloads once');
check(disk['map-x.json'] === '{"mapData":"restored"}', 'the restored map stays');
check(disk['n.txt'] === 'restored', 'the restored text stays');

process.exit(failed ? 1 : 0);
