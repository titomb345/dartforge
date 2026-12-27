/**
 * The data store's in-memory copy of its JSON data files (settings.json,
 * map-<character>.json, ...): each file is read from disk once, then get /
 * set / delete work on the cached object and a debounced write puts the
 * whole object back. TauriDataStoreProvider owns one and supplies the read;
 * the rules live here so they can be tested without React
 * (scripts/town-tests/test-data-file-cache.ts).
 *
 *  - Concurrent first reads of a file share one read. Each used to install
 *    its own cache object and the last read to land won, so a key set
 *    through the losing object never reached disk (the map tracker sets
 *    mapData and townData back to back: a save to a map file not yet read
 *    this run lost one of them).
 *  - A data-dir change drops every cached file (reset). A read still in
 *    flight then belongs to the OLD dir: it is not cached, and a change
 *    waiting on it reads the file again from the new dir — installed, the
 *    old dir's object would have been written over the new dir's file.
 *  - The move itself takes a while (the provider saves the dir list, then
 *    Rust resolves the new dir), and until it lands Rust still reads the
 *    old dir: a file read in that window was the old dir's too, so the
 *    cache is dropped again once the move lands (moveTo). The provider used
 *    to drop it only before: a map save in the window read the old dir's
 *    map file, and its write put that whole file, with the change, over the
 *    new dir's.
 *  - Two windows (or two computers with one Dropbox folder) can have a file
 *    open at once. Each used to write it whole from its own memory, so the
 *    last to save put the other's variables, chat and typed lines back to what
 *    they were when it started. Now a write is refused when the file is not as
 *    this window last saw it (write_data_file); the file is read again
 *    (foundChanged), and from then on only what this window changed goes over
 *    what is there: by key, and within a key by entry (mergeValue).
 *  - Each change is counted until a write that carried it lands (unsaved /
 *    markSaved), so a flush writes the files that need it and no others.
 */

export type FileCache = Record<string, unknown>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * One key's value for a file that another window writes too: what changed
 * from `base` (as the hook last had it) to `mine`, on top of `theirs` (what is
 * on disk). Entries of an object (a variable, an alias) are told apart; of
 * anything else the changed one wins whole.
 */
export function mergeValue(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (base !== undefined && same(base, mine)) return theirs;
  if (!isObject(mine) || !isObject(theirs)) return mine;
  const was = isObject(base) ? base : {};
  const out = { ...theirs };
  for (const [k, v] of Object.entries(mine)) if (!(k in was) || !same(was[k], v)) out[k] = v;
  for (const k of Object.keys(was)) if (!(k in mine)) delete out[k];
  return out;
}

/** What a write sends, and what it is to know once it landed */
export interface Outgoing {
  data: FileCache;
  /** The file's latest change in it (see `unsaved`) */
  change: number | undefined;
  /** The changed keys, as the hooks gave them */
  sent: Map<string, unknown>;
}

/**
 * A write_data_file request: the file name, a newline, the file's JSON (read
 * by split_data_file_write in storage.rs). Sent as bytes, which Tauri passes
 * on as they are; an object argument is parsed into a tree on the main thread.
 */
export function encodeDataFileWrite(filename: string, data: FileCache): Uint8Array {
  return new TextEncoder().encode(`${filename}\n${JSON.stringify(data)}`);
}

function entry<V>(of: Map<string, Map<string, V>>, filename: string): Map<string, V> {
  const known = of.get(filename);
  if (known) return known;
  const made = new Map<string, V>();
  of.set(filename, made);
  return made;
}

export class DataFileCache {
  private readonly files = new Map<string, FileCache>();
  /** Files read from disk since the last reset (their object is the file) */
  private readonly loaded = new Set<string>();
  /** First reads in flight: concurrent callers share one */
  private readonly inflight = new Map<string, Promise<FileCache>>();
  /** Bumped by reset: a read started before it is the old dir's */
  private gen = 0;
  /** Files with changes no write has carried yet: their latest change */
  private readonly changed = new Map<string, number>();
  private changes = 0;
  /** Each file's changed keys no write has carried yet, with their change */
  private readonly changedKeys = new Map<string, Map<string, number>>();
  /** Each key's value as a hook last got or gave it: what its next change is
   *  a change from */
  private readonly given = new Map<string, Map<string, unknown>>();
  /** Files somebody else writes too: what is on disk, as far as known */
  private readonly disk = new Map<string, FileCache>();

  /** `read`: a data file's contents, null when it does not exist */
  constructor(private readonly read: (filename: string) => Promise<FileCache | null>) {}

  /** The file's cached object, without reading (undefined: none yet) */
  peek(filename: string): FileCache | undefined {
    return this.files.get(filename);
  }

  /** Every file read from disk since the last reset */
  loadedFiles(): string[] {
    return [...this.loaded];
  }

  /** The file's object, read from disk first if it has not been */
  load(filename: string): Promise<FileCache> {
    if (this.loaded.has(filename)) return Promise.resolve(this.files.get(filename) ?? {});
    const pending = this.inflight.get(filename);
    if (pending) return pending;
    const gen = this.gen;
    const read = (async () => {
      const cache = (await this.read(filename)) ?? {};
      // (Read from a data dir that has since been replaced: not cached)
      if (gen === this.gen) {
        this.files.set(filename, cache);
        this.loaded.add(filename);
      }
      return cache;
    })();
    this.inflight.set(filename, read);
    // Settled either way: the next caller finds the cache, or reads again
    read
      .finally(() => {
        if (this.inflight.get(filename) === read) this.inflight.delete(filename);
      })
      .catch(() => {});
    return read;
  }

  /**
   * The object a change goes into: the file as read from the CURRENT data
   * dir — a read that was in flight across a reset is read again.
   */
  async forChange(filename: string): Promise<FileCache> {
    for (;;) {
      const gen = this.gen;
      const cache = await this.load(filename);
      if (gen === this.gen) return cache;
    }
  }

  /** Make `cache` the file's object (a change went into it, at `key`) */
  set(filename: string, cache: FileCache, key?: string): void {
    this.files.set(filename, cache);
    this.changed.set(filename, ++this.changes);
    if (key !== undefined) entry(this.changedKeys, filename).set(key, this.changes);
  }

  /** A hook was handed this key's value */
  noteGiven(filename: string, key: string, value: unknown): void {
    entry(this.given, filename).set(key, value);
  }

  /** What to write now (undefined: the file is not in memory) */
  outgoing(filename: string): Outgoing | undefined {
    const cache = this.files.get(filename);
    if (!cache) return undefined;
    const sent = new Map<string, unknown>();
    for (const key of this.changedKeys.get(filename)?.keys() ?? []) sent.set(key, cache[key]);
    const disk = this.disk.get(filename);
    const data = { ...(disk ?? cache) };
    if (disk)
      for (const [key, mine] of sent) {
        const value = mergeValue(this.given.get(filename)?.get(key), mine, disk[key]);
        if (value === undefined) delete data[key];
        else data[key] = value;
      }
    return { data, change: this.changed.get(filename), sent };
  }

  /** The file on disk is not as this window left it: this is what it holds
   *  now (null: it is gone, so the next write puts all of it back) */
  foundChanged(filename: string, disk: FileCache | null): void {
    const cache = this.files.get(filename);
    if (!cache) return;
    if (!disk) return void this.disk.delete(filename);
    this.disk.set(filename, disk);
    this.takeOver(filename, cache, disk);
  }

  /** Keys without a change of ours are as they are on disk */
  private takeOver(filename: string, cache: FileCache, disk: FileCache): void {
    const ours = this.changedKeys.get(filename);
    for (const key of Object.keys(cache)) if (!ours?.has(key) && !(key in disk)) delete cache[key];
    for (const [key, value] of Object.entries(disk)) if (!ours?.has(key)) cache[key] = value;
  }

  /** The file's latest change not yet on disk (undefined: none) */
  unsaved(filename: string): number | undefined {
    return this.changed.get(filename);
  }

  /** Every file with changes not yet on disk */
  unsavedFiles(): string[] {
    return [...this.changed.keys()];
  }

  /** A write landed. `change`: what unsaved() said when the write was made;
   *  a change since then is still unsaved */
  markSaved(filename: string, change: number | undefined, out?: Outgoing): void {
    if (change !== undefined && this.changed.get(filename) === change)
      this.changed.delete(filename);
    const cache = this.files.get(filename);
    if (!out || !cache) return;
    const keys = this.changedKeys.get(filename);
    for (const [key, value] of out.sent) {
      this.noteGiven(filename, key, value);
      if ((keys?.get(key) ?? Infinity) <= (change ?? 0)) keys?.delete(key);
    }
    if (!this.disk.has(filename)) return;
    this.disk.set(filename, out.data);
    this.takeOver(filename, cache, out.data);
  }

  /** The data dir moved: drop every file (reads in flight are the old dir's) */
  reset(): void {
    this.files.clear();
    this.loaded.clear();
    this.inflight.clear();
    this.changed.clear();
    this.changedKeys.clear();
    this.given.clear();
    this.disk.clear();
    this.gen++;
  }

  /**
   * Move to another data dir: `move` makes it the active one. Every file is
   * dropped before the move and again once it has landed — a file read
   * while it was under way came from the old dir (see the module comment).
   */
  async moveTo<T>(move: () => Promise<T>): Promise<T> {
    this.reset();
    try {
      return await move();
    } finally {
      this.reset();
    }
  }
}
