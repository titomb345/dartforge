/**
 * The game's text. Written straight to the page and not through React: it is
 * the most there is, and only ever added to.
 */

import { ansiToHtml, newPen } from './ansi';

/** Pieces of text kept, as they came */
const MAX_PIECES = 2000;

class Screen {
  private box: HTMLElement | null = null;
  private waiting: string[] = [];
  /** A color can begin in one piece and end in the next */
  private pen = newPen();
  private follow = true;
  private userScrollUntil = 0;
  private listeners = new Set<() => void>();
  private something = false;

  /** `box` is where the text goes, for as long as the page is open */
  attach = (box: HTMLElement | null) => {
    this.box = box;
    if (!box) return;
    // Only a scroll the *user* started may stop following the newest line.
    // The keyboard opening, a panel, a larger text and old lines falling off
    // the top move it too, and must not leave it stuck partway up.
    for (const event of ['touchstart', 'touchmove', 'wheel', 'mousedown'] as const)
      box.addEventListener(event, this.byUser, { passive: true });
    box.addEventListener('scroll', this.scrolled);
    new ResizeObserver(this.keepUp).observe(box);
    box.innerHTML = this.waiting.map((text) => ansiToHtml(text, this.pen)).join('');
    this.waiting = [];
    this.keepUp();
  };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  isFollowing = () => this.follow;
  hasText = () => this.something;
  private changed = () => this.listeners.forEach((listener) => listener());

  private byUser = () => {
    this.userScrollUntil = Date.now() + 1200;
  };

  private scrolled = () => {
    const box = this.box!;
    const was = this.follow;
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 40) this.follow = true;
    else if (Date.now() < this.userScrollUntil) {
      // It keeps rolling after the finger lifts
      this.byUser();
      this.follow = false;
    } else this.keepUp();
    if (was !== this.follow) this.changed();
  };

  /** Something changed size: stay at the newest line */
  keepUp = () => {
    if (this.box && this.follow) this.box.scrollTop = this.box.scrollHeight;
  };

  toEnd = () => {
    const was = this.follow;
    this.follow = true;
    this.keepUp();
    if (!was) this.changed();
  };

  write(text: string) {
    const first = !this.something;
    this.something = true;
    if (this.box) {
      this.box.insertAdjacentHTML('beforeend', ansiToHtml(text, this.pen));
      while (this.box.childNodes.length > MAX_PIECES) this.box.firstChild!.remove();
      this.keepUp();
    } else this.waiting.push(text);
    if (first) this.changed();
  }

  clear = () => {
    this.waiting = [];
    this.pen = newPen();
    if (this.box) this.box.innerHTML = '';
    this.something = false;
    this.follow = true;
    this.changed();
  };
}

export const screen = new Screen();
