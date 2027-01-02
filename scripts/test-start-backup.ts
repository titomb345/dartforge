/**
 * The backup at the start: the screen does not wait for it, but nothing is
 * written until it is done, so it holds the files as they were
 * (TauriDataStoreProvider.backUpAtStart). Runs the real provider on a pretend
 * disk. Run: npx tsx scripts/test-start-backup.ts
 */
import { parseHTML } from 'linkedom';
import type { DataStore } from '../src/contexts/DataStoreContext';

const { window } = parseHTML('<!doctype html><html><body></body></html>');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let disk: Record<string, string> = {};
/** What happened to the disk, in order */
let did: string[] = [];
/** Ends the backup under way */
let finish: (error?: Error) => void = () => {};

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
      const [name, json] = new TextDecoder().decode(args as Uint8Array).split('\n');
      did.push(`write ${name}`);
      disk[name] = json;
      return true;
    }
    case 'write_text_file':
      did.push(`write ${a.filename}`);
      return null;
    case 'delete_text_file':
      did.push(`delete ${a.filename}`);
      return null;
    case 'create_backup':
      return new Promise((resolve, reject) => {
        finish = (error) => {
          did.push(`backup ${error ? 'failed' : disk['skills-x.json']}`);
          if (error) reject(error);
          else resolve('backup.zip');
        };
      });
    case 'prune_backups':
      did.push('prune');
      return 0;
    default:
      return null;
  }
}

Object.assign(window, {
  __TAURI_INTERNALS__: { invoke, transformCallback: () => 0 },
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

let failed = 0;
function check(ok: boolean, what: string) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failed++;
}

async function start(files: Record<string, string>) {
  disk = files;
  did = [];
  finish = () => {};
  let store!: DataStore;
  const Grab = () => {
    store = useDataStore();
    return null;
  };
  const root = createRoot(window.document.createElement('div') as unknown as Element);
  await React.act(async () => {
    root.render(React.createElement(DataStoreProvider, null, React.createElement(Grab)));
    await sleep(20);
  });
  return { store: () => store, stop: () => React.act(async () => root.unmount()) };
}

const quiet = console.error;
{
  const app = await start({ 'skills-x.json': '{"skills":1}' });
  check(app.store().ready, 'the client is up while the backup is being made');
  check((await app.store().get('skills-x.json', 'skills')) === 1, 'and reads its files');
  await app.store().set('skills-x.json', 'skills', 2);
  const saved = app.store().save('skills-x.json');
  const text = app.store().writeText('note.txt', 'new');
  const gone = app.store().deleteText('old.txt');
  await app.store().set('counters.json', 'n', 1); // (saved by itself 200 ms later)
  await sleep(300);
  check(did.length === 0, 'nothing is written meanwhile');
  finish();
  check((await saved) === true, 'a save waits for it, then says it is done');
  await Promise.all([text, gone, app.store().save('counters.json')]);
  check(did[0] === 'backup {"skills":1}', 'the backup holds the files as they were');
  for (const what of ['write skills-x.json', 'write note.txt', 'delete old.txt', 'prune'])
    check(did.includes(what), `after it: ${what}`);
  check(did.includes('write counters.json'), 'after it: what was to be saved meanwhile');
  await app.stop();
}
{
  const app = await start({ 'skills-x.json': '{"skills":1}' });
  await app.store().set('skills-x.json', 'skills', 2);
  const saved = app.store().save('skills-x.json');
  console.error = () => {};
  finish(new Error('a file is held'));
  await saved;
  console.error = quiet;
  check(did.join() === 'backup failed,write skills-x.json', 'a backup that fails stops no save');
  await app.stop();
}
{
  const app = await start({ 'settings.json': '{"autoBackupEnabled":false}' });
  await app.store().set('skills-x.json', 'skills', 2);
  await app.store().save('skills-x.json');
  check(did.join() === 'write skills-x.json', 'without backups nothing waits');
  await app.stop();
}

process.exit(failed ? 1 : 0);
