/**
 * Two windows (or two computers on one Dropbox folder) with the same files:
 * neither may undo what the other saved (lib/dataFileCache.ts, foundChanged).
 * The real cache on a pretend disk that refuses a write as write_data_file
 * does; the Rust side has its own test (storage.rs).
 */
import { DataFileCache, mergeValue, type FileCache } from '../src/lib/dataFileCache';

let checks = 0;
let failures = 0;
function same(got: unknown, want: unknown, msg: string) {
  const sorted = (v: unknown): unknown =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [k, sorted(x)])
        )
      : v;
  checks++;
  if (JSON.stringify(sorted(got)) === JSON.stringify(sorted(want))) return;
  failures++;
  console.error(`FAIL: ${msg}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}

// --- one value --------------------------------------------------------------
same(mergeValue({ a: 1 }, { a: 1 }, { a: 1, b: 2 }), { a: 1, b: 2 }, 'unchanged here: theirs');
same(mergeValue({ a: 1 }, { a: 1, c: 3 }, { a: 1, b: 2 }), { a: 1, b: 2, c: 3 }, 'both added');
same(mergeValue({ a: 1, x: 1 }, { x: 1 }, { a: 1, x: 1, b: 2 }), { x: 1, b: 2 }, 'one deleted');
same(mergeValue({ a: 1, x: 1 }, { a: 1, x: 2 }, { x: 1 }), { x: 2 }, 'deleted there, changed here');
same(mergeValue([1], [1, 2], [9]), [1, 2], 'a list that changed here wins whole');
same(mergeValue([1], [1], [1, 9]), [1, 9], 'and one that did not does not');
same(mergeValue(undefined, { a: 2 }, { a: 1, b: 1 }), { a: 2, b: 1 }, 'never seen before');
same(mergeValue('on', undefined, 'on'), undefined, 'a setting removed here');

// --- two windows ------------------------------------------------------------
const FILE = 'variables.json';
let disk: { text: string | null; version: number } = { text: null, version: 0 };
let refused = 0;
/** As the provider does it (writeFile, get, set), at one go */
function open() {
  let seen = -1;
  const read = async (): Promise<FileCache | null> => {
    seen = disk.version;
    return disk.text === null ? null : JSON.parse(disk.text);
  };
  const cache = new DataFileCache(read);
  return {
    async get(key: string) {
      if (cache.peek(FILE) && disk.version !== seen) cache.foundChanged(FILE, await read());
      const value = (await cache.load(FILE))[key];
      cache.noteGiven(FILE, key, value);
      return value as Record<string, unknown> | undefined;
    },
    async set(key: string, value: unknown) {
      const c = await cache.forChange(FILE);
      if (value === undefined) delete c[key];
      else c[key] = value;
      cache.set(FILE, c, key);
    },
    async save(meanwhile?: () => Promise<void>) {
      for (;;) {
        const out = cache.outgoing(FILE);
        if (!out) return;
        if (disk.text === null || disk.version === seen) {
          disk = { text: JSON.stringify(out.data), version: disk.version + 1 };
          seen = disk.version;
          await meanwhile?.();
          return cache.markSaved(FILE, out.change, out);
        }
        refused++;
        cache.foundChanged(FILE, await read());
      }
    },
    unsaved: () => cache.unsavedFiles().length,
  };
}
const onDisk = () => JSON.parse(disk.text!);

{
  disk = { text: '{"mazorn":{"m":1},"trilok":{"t":1},"global":{"g":1}}', version: 1 };
  const [one, two] = [open(), open()];
  for (const w of [one, two]) for (const k of ['mazorn', 'trilok', 'global']) await w.get(k);
  await one.set('mazorn', { m: 1, m2: 2 });
  await one.save();
  await two.set('trilok', { t: 1, t2: 2 });
  await two.set('global', { g: 1, two: 2 });
  await two.save();
  await one.set('global', { g: 1, one: 1 });
  await one.save();
  same(
    onDisk(),
    { mazorn: { m: 1, m2: 2 }, trilok: { t: 1, t2: 2 }, global: { g: 1, one: 1, two: 2 } },
    'everything of both'
  );
  // The hook still has no idea of `two`: that is no reason to delete it
  await one.set('global', { g: 1, one: 5 });
  await one.save();
  same(onDisk().global, { g: 1, one: 5, two: 2 }, 'nor does the next save lose it');
  await two.set('global', { two: 2 });
  await two.save();
  same(onDisk().global, { one: 5, two: 2 }, 'what one deletes is deleted');
  same(await one.get('trilok'), { t: 1, t2: 2 }, 'switching to the other character finds all');
  await one.set('trilok', undefined);
  await one.save();
  same('trilok' in onDisk(), false, 'a key taken out');
  same([one.unsaved(), two.unsaved()], [0, 0], 'nothing left to save');
}
{
  disk = { text: '{"mazorn":{"m":1}}', version: 1 };
  const [one, two] = [open(), open()];
  await one.get('mazorn');
  await two.get('mazorn');
  await two.set('trilok', { t: 1 });
  await two.save();
  await one.set('mazorn', { m: 2 });
  // Changed again while the write was out
  await one.save(() => one.set('mazorn', { m: 3 }));
  same([onDisk().mazorn.m, one.unsaved()], [2, 1], 'the newer change still waits');
  await one.save();
  same(onDisk(), { mazorn: { m: 3 }, trilok: { t: 1 } }, 'and is saved');
  disk = { text: null, version: 9 };
  await one.set('mazorn', { m: 4 });
  await one.save();
  same(onDisk(), { mazorn: { m: 4 }, trilok: { t: 1 } }, 'a file that is gone comes back whole');
}

// --- at random --------------------------------------------------------------
let seed = 7;
const random = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor((seed / 2147483648) * n);
};
for (let round = 0; round < 400; round++) {
  disk = { text: '{"a":{},"b":{},"global":{}}', version: 1 };
  const windows = [open(), open()];
  const mine = ['a', 'b'];
  // What each window's hooks believe, and what should be on disk in the end
  const believes = [{}, {}].map(() => ({}) as Record<string, Record<string, number>>);
  const truth: Record<string, Record<string, number>> = { a: {}, b: {}, global: {} };
  for (const [i, w] of windows.entries())
    for (const key of [mine[i], 'global']) believes[i][key] = (await w.get(key)) as never;
  for (let n = 0; n < 30; n++) {
    const i = random(2);
    if (random(3) === 0) {
      await windows[i].save();
      continue;
    }
    // Each adds, changes and deletes entries of its own, in shared keys too
    const key = random(2) ? mine[i] : 'global';
    const id = `${i}-${random(4)}`;
    const next = { ...believes[i][key] };
    if (random(4) === 0) {
      delete next[id];
      delete truth[key][id];
    } else truth[key][id] = next[id] = n;
    believes[i][key] = next;
    await windows[i].set(key, next);
  }
  for (const w of windows) await w.save();
  same(onDisk(), truth, `round ${round}`);
  if (failures > 3) break;
}
same(refused > 400, true, 'the windows really got in each other’s way');

console.log(`${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
