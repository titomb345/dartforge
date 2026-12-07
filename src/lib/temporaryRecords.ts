/**
 * Aliases, triggers and timers can be marked temporary: they work for the rest
 * of the session but are never written to disk, so they are gone the next time
 * DartForge opens (or the window reloads, or a character switch reloads that
 * character's set).
 *
 * Every persist of those maps goes through this, and so does every load, so a
 * temporary entry that somehow reached the file is dropped instead of revived.
 */
export function withoutTemporary<T extends { temporary?: boolean }>(
  map: Record<string, T>
): Record<string, T> {
  let out: Record<string, T> | null = null;
  for (const [id, item] of Object.entries(map)) {
    if (!item.temporary) continue;
    out ??= { ...map };
    delete out[id];
  }
  return out ?? map;
}
