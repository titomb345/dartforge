/**
 * Changes a hook still holds back for a moment (the map waits up to ten
 * seconds before it saves). Whoever holds some says how to write them; the
 * data store asks before it moves to another folder or restores a backup, so
 * that they land in the folder they belong to and not in the next one, and when
 * the window closes.
 */

const writers = new Set<() => unknown>();

/** Returns how to take it back */
export function whenAsked(write: () => unknown): () => void {
  writers.add(write);
  return () => void writers.delete(write);
}

export async function writeHeldBack(): Promise<void> {
  await Promise.all([...writers].map(async (write) => write())).catch(console.error);
}
