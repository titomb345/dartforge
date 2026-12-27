/** What only the desktop app can do. On the web each call fails; ask `isDesktop` first */

import { getPlatform } from './platform';

export const isDesktop = getPlatform() === 'tauri';

export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isDesktop) throw new Error(`"${command}" needs the desktop app`);
  return (await import('@tauri-apps/api/core')).invoke<T>(command, args);
}

/** Lets the player choose a file or a folder; null: none */
export async function choose(options: {
  title: string;
  directory?: boolean;
  filters?: { name: string; extensions: string[] }[];
}): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const chosen = await open({ ...options, multiple: false });
  return typeof chosen === 'string' ? chosen : null;
}

/** What is kept on this computer only, never in the player's data folder */
export async function localConfig() {
  return (await import('@tauri-apps/plugin-store')).load('local-config.json');
}
