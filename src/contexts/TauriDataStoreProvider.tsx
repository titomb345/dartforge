import { useRef, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { load } from '@tauri-apps/plugin-store';
import { message } from '@tauri-apps/plugin-dialog';
import { DataFileCache, encodeDataFileWrite } from '../lib/dataFileCache';
import { APP_CLOSING_EVENT } from '../lib/tauriEvents';
import { writeHeldBack } from '../lib/unsaved';
import { DataStoreContext, type DataStore } from './DataStoreContext';

const LOCAL_CONFIG_FILE = 'local-config.json';
const DATA_DIRS_KEY = 'dataDirs';
const DEBOUNCE_MS = 200;
/** How long a file counts as just looked at (see `lookAgain`) */
const FRESH_MS = 1000;
/** Tries to save a file that another window keeps changing at that moment */
const MERGE_TRIES = 5;
/** A file another program holds (Dropbox, a virus scanner) is tried again */
const RETRY_MS = [2000, 5000, 10_000, 30_000];
/** Failing for this long: the player hears of it */
const TELL_AFTER_MS = 15_000;
const BACKUP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

/**
 * A data file of the active data dir (null: no such file). Rejects when the
 * file is there but can't be read or parsed.
 */
const readDataFile = (filename: string): Promise<Record<string, unknown> | null> =>
  invoke('read_data_file', { filename });

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function DataStoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [activeDataDir, setActiveDataDir] = useState<string | null>(null);

  // In-memory cache: filename -> { key: value }, each file read from disk
  // once (shared first reads, data-dir changes: lib/dataFileCache.ts)
  const cacheRef = useRef(new DataFileCache(readDataFile));
  // Track dirty files with pending debounced writes
  const dirtyRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Files that failed to read this session. Whatever loaded from one started
  // out empty, so saving it would write that emptiness over the real file:
  // nothing is written to these until the app restarts or the data dir moves.
  const unreadableRef = useRef(new Set<string>());
  // While a backup is being restored every write waits for this: it settles
  // when the restore failed, and never when it worked (the app reloads)
  const restoringRef = useRef<Promise<void> | null>(null);
  // While the backup at the start is being made (it must hold the files as
  // they were) every write waits for this. Reading needs no waiting.
  const backingUpRef = useRef<Promise<void> | null>(null);

  /** Resolves once files may be written */
  const mayWrite = useCallback(async (): Promise<void> => {
    if (backingUpRef.current) await backingUpRef.current;
    if (restoringRef.current) await restoringRef.current;
  }, []);

  const markUnreadable = useCallback((filename: string, e: unknown) => {
    console.error(`[DartForge] Could not read ${filename}; not saving it this session:`, e);
    if (unreadableRef.current.has(filename)) return;
    unreadableRef.current.add(filename);
    message(
      `DartForge couldn't read ${filename} from your data folder, so it won't save any ` +
        `changes to that file until you restart. The file itself has not been touched.\n\n` +
        `If this keeps happening, the file may be damaged. Your backups folder has recent copies.\n\n` +
        errorText(e),
      { title: 'DartForge could not read a file', kind: 'error' }
    ).catch(() => {});
  }, []);

  /** True (and logged) when `filename` must not be written this session. */
  const writeBlocked = useCallback((filename: string): boolean => {
    if (!unreadableRef.current.has(filename)) return false;
    console.warn(`[DartForge] Not saving ${filename}: it could not be read this session`);
    return true;
  }, []);

  const canWrite = useCallback((filename: string) => !unreadableRef.current.has(filename), []);

  // Initialize: check if setup is needed
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const localStore = await load(LOCAL_CONFIG_FILE);
        // (An empty list: every folder was taken out again, so the usual one)
        const candidates = await localStore.get<string[]>(DATA_DIRS_KEY);

        if (!candidates) {
          // No location configured — require setup before doing anything
          if (!cancelled) setNeedsSetup(true);
          return;
        }

        // Location configured — resolve and initialize
        if (!cancelled) await initializeWithCandidates(candidates);
      } catch (e) {
        console.error('DataStore init failed:', e);
        if (!cancelled) setNeedsSetup(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function initializeWithCandidates(candidates: string[]) {
    const resolved: string = await invoke('resolve_data_dir', { candidates });
    setActiveDataDir(resolved);

    // Check if auto-backups are enabled (read directly — settings context isn't mounted yet).
    // An unreadable settings file must not stop startup: back up anyway.
    const settings: Record<string, unknown> | null = await invoke<Record<string, unknown> | null>(
      'read_data_file',
      { filename: 'settings.json' }
    ).catch(() => null);
    const backupsEnabled = settings?.autoBackupEnabled !== false; // default true

    if (backupsEnabled) backingUpRef.current = backUpAtStart();
    setReady(true);
  }

  /** Settles when the backup is on disk, or failed. (A file that another program holds
   *  for a moment is no reason not to save anything.) */
  async function backUpAtStart(): Promise<void> {
    const slow = setTimeout(() => {
      message(
        'DartForge is still making the backup it starts with, and saves nothing until that is done.\n\n' +
          'Your data folder may be very slow to read just now.',
        { title: 'DartForge is not saving yet', kind: 'warning' }
      ).catch(() => {});
    }, TELL_AFTER_MS);
    try {
      await invoke('create_backup', { tag: 'session-start' });
      invoke('prune_backups', { keep: 30 }).catch(console.error);
    } catch (e) {
      console.error('The backup at the start failed:', e);
    } finally {
      clearTimeout(slow);
      backingUpRef.current = null;
    }
  }

  // Complete first-run setup
  const completeSetup = useCallback(async (dir: string): Promise<void> => {
    // Resolve to the selected directory
    const resolved: string = await invoke('resolve_data_dir', { candidates: [dir] });
    setActiveDataDir(resolved);

    // Save to local config
    const localStore = await load(LOCAL_CONFIG_FILE);
    await localStore.set(DATA_DIRS_KEY, [dir]);
    await localStore.save();

    // Now that a location is active, create first backup and go
    await invoke('create_backup', { tag: 'session-start' }).catch(console.error);

    setNeedsSetup(false);
    setReady(true);
  }, []);

  // Hourly auto-backup (checks setting from cache each tick)
  useEffect(() => {
    if (!ready) return;
    const interval = setInterval(async () => {
      try {
        const cache = cacheRef.current.peek('settings.json');
        if (cache && cache.autoBackupEnabled === false) return;
        await invoke('create_backup', { tag: 'auto' });
      } catch (e) {
        console.error('Auto-backup failed:', e);
      }
    }, BACKUP_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [ready]);

  /** Files that could not be written: how often in a row, since when, and
   *  whether the player was told */
  const failedRef = useRef(new Map<string, { times: number; since: number; told: boolean }>());
  const writeFileRef = useRef<(filename: string) => Promise<boolean>>(async () => false);

  /** Not written: later again, and the player hears of it when that goes on */
  const tryAgain = useCallback((filename: string, e: unknown) => {
    const now = Date.now();
    const failed = failedRef.current.get(filename) ?? { times: 0, since: now, told: false };
    failedRef.current.set(filename, failed);
    failed.times++;
    // (A change made meanwhile has its own write waiting)
    if (!dirtyRef.current.has(filename)) {
      const timer = setTimeout(
        () => {
          dirtyRef.current.delete(filename);
          void writeFileRef.current(filename);
        },
        RETRY_MS[Math.min(failed.times, RETRY_MS.length) - 1]
      );
      dirtyRef.current.set(filename, timer);
    }
    if (failed.told || now - failed.since < TELL_AFTER_MS) return;
    failed.told = true;
    message(
      `DartForge can't save ${filename}. It keeps trying, so leave it open if you can: ` +
        `what changed there since is not on disk yet.\n\n` +
        `Another program may be holding the file, or the disk may be full.\n\n` +
        errorText(e),
      { title: 'DartForge could not save a file', kind: 'error' }
    ).catch(() => {});
  }, []);

  /** The write of each file that is under way */
  const writingRef = useRef(new Map<string, Promise<boolean>>());

  /** Write a file as it is now. A failed write leaves it unsaved, and is
   *  tried again. True when the file is on disk. */
  const writeFile = useCallback(
    (filename: string): Promise<boolean> => {
      const write = async (): Promise<boolean> => {
        await mayWrite();
        const files = cacheRef.current;
        try {
          for (let tries = 0; tries < MERGE_TRIES; tries++) {
            const out = files.outgoing(filename);
            if (!out) return true;
            const written = await invoke<boolean>(
              'write_data_file',
              encodeDataFileWrite(filename, out.data)
            );
            if (written !== false) {
              files.markSaved(filename, out.change, out);
              failedRef.current.delete(filename);
              return true;
            }
            // Another window saved it since: its changes stay, ours go on top
            files.foundChanged(filename, await readDataFile(filename));
          }
          throw new Error(`${filename} keeps changing`);
        } catch (e) {
          console.error(`Failed to write ${filename}:`, e);
          tryAgain(filename, e);
          return false;
        }
      };
      // One at a time for each file: the next has to know what this one left
      const before = writingRef.current.get(filename);
      const turn = before ? before.then(write) : write();
      writingRef.current.set(filename, turn);
      void turn.finally(() => {
        if (writingRef.current.get(filename) === turn) writingRef.current.delete(filename);
      });
      return turn;
    },
    [tryAgain, mayWrite]
  );
  writeFileRef.current = writeFile;

  /** Schedule a debounced write for a file. */
  const scheduleDebouncedWrite = useCallback(
    (filename: string) => {
      const existing = dirtyRef.current.get(filename);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(() => {
        dirtyRef.current.delete(filename);
        void writeFile(filename);
      }, DEBOUNCE_MS);
      dirtyRef.current.set(filename, timer);
    },
    [writeFile]
  );

  /**
   * A file read long ago may hold more by now: another window played the
   * character that this one switches to. (Its map has a way of its own.)
   */
  const lookedRef = useRef(new Map<string, number>());
  const lookAgain = useCallback(async (filename: string) => {
    const now = Date.now();
    const known = cacheRef.current.peek(filename);
    const looked = lookedRef.current.get(filename) ?? 0;
    lookedRef.current.set(filename, now);
    if (!known || now - looked < FRESH_MS || restoringRef.current || filename.startsWith('map-'))
      return;
    try {
      if (!(await invoke<boolean>('data_file_changed', { filename }))) return;
      const disk = await readDataFile(filename);
      // (The data folder may have moved meanwhile)
      if (disk && cacheRef.current.peek(filename) === known)
        cacheRef.current.foundChanged(filename, disk);
    } catch (e) {
      console.warn(`Could not look at ${filename} again:`, e);
    }
  }, []);

  // A failed read hands back nothing (as before) but blocks writes to the file
  const get = useCallback(
    async <T,>(filename: string, key: string): Promise<T | null> => {
      try {
        await lookAgain(filename);
        const cache = await cacheRef.current.load(filename);
        const value = cache[key];
        cacheRef.current.noteGiven(filename, key, value);
        return value !== undefined ? (value as T) : null;
      } catch (e) {
        markUnreadable(filename, e);
        return null;
      }
    },
    [markUnreadable, lookAgain]
  );

  const set = useCallback(
    async (filename: string, key: string, value: unknown): Promise<void> => {
      if (writeBlocked(filename)) return;
      let cache;
      try {
        cache = await cacheRef.current.forChange(filename);
      } catch (e) {
        markUnreadable(filename, e);
        return;
      }
      cache[key] = value;
      cacheRef.current.set(filename, cache, key);
      scheduleDebouncedWrite(filename);
    },
    [scheduleDebouncedWrite, markUnreadable, writeBlocked]
  );

  const save = useCallback(
    async (filename: string): Promise<boolean> => {
      // Cancel any pending debounced write
      const existing = dirtyRef.current.get(filename);
      if (existing) {
        clearTimeout(existing);
        dirtyRef.current.delete(filename);
      }
      if (unreadableRef.current.has(filename)) return false;
      return writeFile(filename);
    },
    [writeFile]
  );

  const del = useCallback(
    async (filename: string, key: string): Promise<void> => {
      if (writeBlocked(filename)) return;
      let cache;
      try {
        cache = await cacheRef.current.forChange(filename);
      } catch (e) {
        markUnreadable(filename, e);
        return;
      }
      delete cache[key];
      cacheRef.current.set(filename, cache, key);
      scheduleDebouncedWrite(filename);
    },
    [scheduleDebouncedWrite, markUnreadable, writeBlocked]
  );

  const keys = useCallback(
    async (filename: string): Promise<string[]> => {
      try {
        const cache = await cacheRef.current.load(filename);
        return Object.keys(cache);
      } catch (e) {
        markUnreadable(filename, e);
        return [];
      }
    },
    [markUnreadable]
  );

  const readText = useCallback(
    async (filename: string): Promise<string | null> => {
      try {
        const result: string | null = await invoke('read_text_file', { filename });
        return result;
      } catch (e) {
        markUnreadable(filename, e);
        return null;
      }
    },
    [markUnreadable]
  );

  /** The last write asked for of each text file: an older one is not tried again */
  const textTurnRef = useRef(new Map<string, number>());
  const writeText = useCallback(
    async (filename: string, content: string): Promise<void> => {
      if (writeBlocked(filename)) return;
      const turn = (textTurnRef.current.get(filename) ?? 0) + 1;
      textTurnRef.current.set(filename, turn);
      await mayWrite();
      for (let failed = 0; ; failed++) {
        if (failed > 0 && textTurnRef.current.get(filename) !== turn) return;
        try {
          await invoke('write_text_file', { filename, content });
          return;
        } catch (e) {
          console.error(`Failed to write text file ${filename}:`, e);
          if (failed < 2) await new Promise((r) => setTimeout(r, 1000));
          else {
            message(
              `DartForge couldn't save ${filename}. What you wrote there last is not on disk: ` +
                `keep a copy of it, or change it again to save it.\n\n${errorText(e)}`,
              { title: 'DartForge could not save a file', kind: 'error' }
            ).catch(() => {});
            return;
          }
        }
      }
    },
    [writeBlocked, mayWrite]
  );

  const deleteText = useCallback(
    async (filename: string): Promise<void> => {
      if (writeBlocked(filename)) return;
      await mayWrite();
      try {
        await invoke('delete_text_file', { filename });
      } catch (e) {
        console.error(`Failed to delete text file ${filename}:`, e);
      }
    },
    [writeBlocked, mayWrite]
  );

  const flushAll = useCallback(async (): Promise<void> => {
    await writeHeldBack();
    // Cancel all debounce timers
    for (const timer of dirtyRef.current.values()) {
      clearTimeout(timer);
    }
    dirtyRef.current.clear();

    // Only files with unsaved changes (one whose write failed is tried
    // again). Rewriting every loaded file here undid a restored backup.
    const toFlush = cacheRef.current
      .unsavedFiles()
      .filter((filename) => !unreadableRef.current.has(filename));
    await Promise.all(toFlush.map(writeFile));
  }, [writeFile]);

  // The window waits a moment with closing, until this has saved everything
  useEffect(() => {
    const listening = listen(APP_CLOSING_EVENT, () => {
      void flushAll()
        .catch(console.error)
        .then(() => invoke('saved_for_closing'));
    });
    return () => void listening.then((stop) => stop());
  }, [flushAll]);

  /**
   * Put a backup's files back, then reload the app from them. Everything in
   * memory (the map, aliases, counters...) is from before the restore: saved
   * once more, it would replace the restored files. The live connection is
   * the backend's and carries on over the reload.
   */
  const restoreBackup = useCallback(
    async (backupPath: string): Promise<void> => {
      if (restoringRef.current) return;
      await flushAll(); // into the safety backup the restore makes first
      let resume = () => {};
      restoringRef.current = new Promise((resolve) => (resume = resolve));
      try {
        await invoke('restore_backup', { backupPath });
      } catch (e) {
        restoringRef.current = null;
        resume();
        throw e;
      }
      window.location.reload();
    },
    [flushAll]
  );

  /**
   * Look for the data folder anew. When that is another one, the app loads
   * again from it: what is in memory (aliases, counters, skills...) is the old
   * folder's, and saved once more it would replace the new folder's files.
   */
  const reloadFromDir = useCallback(
    async (candidates: string[]): Promise<string> => {
      if (restoringRef.current) throw new Error('A backup is being restored');
      // Flush current state first; from here on every write waits
      await flushAll();
      let resume = () => {};
      restoringRef.current = new Promise((resolve) => (resume = resolve));
      const goOn = () => {
        restoringRef.current = null;
        resume();
      };

      // Clear caches, before the move and again once it lands: anything read
      // until then came from the old dir (see DataFileCache.moveTo)
      const resolved = await cacheRef.current
        .moveTo(async () => {
          // Save candidates to local config
          const localStore = await load(LOCAL_CONFIG_FILE);
          await localStore.set(DATA_DIRS_KEY, candidates);
          await localStore.save();

          // Re-resolve
          return invoke<string>('resolve_data_dir', { candidates });
        })
        .catch((e) => {
          goOn();
          throw e;
        });
      if (activeDataDir !== null && resolved !== activeDataDir) {
        window.location.reload();
        return resolved;
      }
      goOn();
      // Read failures belonged to the old dir
      unreadableRef.current.clear();
      setActiveDataDir(resolved);

      return resolved;
    },
    [flushAll, activeDataDir]
  );

  const store: DataStore = useMemo(
    () => ({
      get,
      set,
      save,
      delete: del,
      keys,
      readText,
      writeText,
      deleteText,
      canWrite,
      flushAll,
      activeDataDir,
      ready,
      needsSetup,
      completeSetup,
      reloadFromDir,
      restoreBackup,
    }),
    [
      get,
      set,
      save,
      del,
      keys,
      readText,
      writeText,
      deleteText,
      canWrite,
      flushAll,
      activeDataDir,
      ready,
      needsSetup,
      completeSetup,
      reloadFromDir,
      restoreBackup,
    ]
  );

  return <DataStoreContext.Provider value={store}>{children}</DataStoreContext.Provider>;
}
