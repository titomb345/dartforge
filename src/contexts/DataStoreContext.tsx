import { createContext, useContext } from 'react';

export interface DataStore {
  get<T>(filename: string, key: string): Promise<T | null>;
  set(filename: string, key: string, value: unknown): Promise<void>;
  /** False: it is not on disk (it is tried again) */
  save(filename: string): Promise<boolean | void>;
  delete(filename: string, key: string): Promise<void>;
  keys(filename: string): Promise<string[]>;
  readText(filename: string): Promise<string | null>;
  writeText(filename: string, content: string): Promise<void>;
  deleteText(filename: string): Promise<void>;
  /** False once a file could not be read: nothing is written over it (left out: always) */
  canWrite?(filename: string): boolean;
  flushAll(): Promise<void>;
  activeDataDir: string | null;
  ready: boolean;
  /** True when no data location has been configured yet. */
  needsSetup: boolean;
  /** Complete first-run setup by selecting a data directory. */
  completeSetup(dir: string): Promise<void>;
  /** Re-resolve data dir and reload all cached files. */
  reloadFromDir(candidates: string[]): Promise<string>;
  /** Restore a backup and reload the app from it (desktop only). */
  restoreBackup?(backupPath: string): Promise<void>;
}

export const DataStoreContext = createContext<DataStore | null>(null);

export function useDataStore(): DataStore {
  const ctx = useContext(DataStoreContext);
  if (!ctx) throw new Error('useDataStore must be used within DataStoreProvider');
  return ctx;
}
