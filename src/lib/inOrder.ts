/**
 * One thing after the other, in the order they were asked for. Calls to the backend
 * that are made at the same moment run side by side there, and the second may well be
 * done first: "discharge pearl" reached the game before "take pearl from pouch".
 */
export class InOrder {
  private last: Promise<unknown> = Promise.resolve();
  private era = 0;

  run<T>(job: () => Promise<T>): Promise<T> {
    const { era } = this;
    const mine = this.last.then(() => {
      if (era !== this.era) throw new Error('Not connected');
      return job();
    });
    // (One that fails holds up none of the others)
    this.last = mine.catch(() => {});
    return mine;
  }

  /** What still waits is not done any more: it was meant for a connection that is gone */
  drop(): void {
    this.era++;
    this.last = Promise.resolve();
  }
}
