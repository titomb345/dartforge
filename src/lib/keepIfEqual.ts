/**
 * State updater for small plain values parsed from the game: the same reading
 * again keeps the old object, so nothing that shows it renders again.
 */
export function keepIfEqual<T>(next: T | null): (prev: T | null) => T | null {
  return (prev) => (prev === next || JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
}
