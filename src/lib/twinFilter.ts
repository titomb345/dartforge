/**
 * The game says some things twice: as text and as a GMCP message (chat, skill
 * improvements), in either order and normally within the same second. Neither
 * side has everything, so both are read and the second telling is dropped.
 */

export type TwinSource = 'text' | 'gmcp';

/** How long after the first telling the second may come */
export const TWIN_WINDOW_MS = 5000;

export class TwinFilter {
  /** Told by one side, not yet by the other */
  private waiting: Array<{ source: TwinSource; key: string; at: number }> = [];

  /**
   * Has the other side already told this? Each telling answers for one, so
   * something said twice counts twice.
   */
  isTwin(source: TwinSource, key: string, now = Date.now()): boolean {
    this.waiting = this.waiting.filter((w) => now - w.at <= TWIN_WINDOW_MS);
    const i = this.waiting.findIndex((w) => w.source !== source && w.key === key);
    if (i >= 0) {
      this.waiting.splice(i, 1);
      return true;
    }
    this.waiting.push({ source, key, at: now });
    return false;
  }

  reset(): void {
    this.waiting = [];
  }
}
