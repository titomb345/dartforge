/** The thing on the screen that carries a `helpId`. One in a closed panel is
 *  off the screen (its slide-out stays, but is inert), so it does not count. */
export const helpTarget = (helpId: string): Element | null =>
  [...document.querySelectorAll(`[data-help-id~="${helpId}"]`)].find(
    (e) => !e.closest('[inert]')
  ) ?? null;
