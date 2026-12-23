/**
 * Background checks — the commands the app sends by itself to keep the panels
 * and the status bar current (who, equip held, show alignment, the login
 * vitals). Their replies are hidden, by a gag that only lasts a few seconds
 * from when it is set.
 *
 * So a check never joins the action blocker's queue: queued behind a study,
 * it would go out after its gag had run out and print its whole reply. While
 * the blocker holds, a check is only noted as due, once however often it
 * comes up. When the hold ends it runs then, and sets its gag then.
 *
 * Checks are named after the command they send: when the player's own copy of
 * it goes out first, that reply answers the check too, so it is dropped (its
 * gag would otherwise hide the reply the player asked for).
 */
export class BackgroundChecks {
  private due = new Map<string, () => void>();

  /** @param isHeld whether the action blocker is holding commands right now */
  constructor(private isHeld: () => boolean) {}

  /** Run a check now, or as soon as the action blocker lets go. */
  request(command: string, run: () => void): void {
    this.due.delete(command);
    if (this.isHeld()) this.due.set(command, run);
    else run();
  }

  /** A command went out to the game. */
  noteSent(command: string): void {
    this.due.delete(command.trim().toLowerCase());
  }

  /** The hold may be over: run what came due during it. */
  runDue(): void {
    if (this.isHeld()) return;
    const runs = [...this.due.values()];
    this.due.clear();
    for (const run of runs) run();
  }

  /** Forget everything due (disconnect). */
  reset(): void {
    this.due.clear();
  }
}
