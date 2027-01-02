/**
 * The game's text. Written straight to the page and not through React: it is
 * the most there is, and only ever added to.
 */

import { ansiToHtml, newPen } from './ansi';

/** Pieces kept, a few to a line with colors: at least what the desktop sends again */
const MAX_PIECES = 8000;
/** Lines to a block. Whatever is added to a block has the browser lay out all
 *  of it again: with the whole text in a single one, a line cost more the more
 *  text there was above it */
const BLOCK_LINES = 30;

/** Some lines of the text, below those of the block before */
interface Block {
  el: HTMLElement;
  lines: number;
  pieces: number;
}

class Screen {
  private box: HTMLElement | null = null;
  /** Oldest first. New text goes into the last one */
  private blocks: Block[] = [];
  private pieces = 0;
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
    document.addEventListener('visibilitychange', this.keepUp);
    this.empty();
    for (const text of this.waiting) this.add(text);
    this.waiting = [];
    this.keepUp();
  };

  private empty() {
    this.box?.replaceChildren();
    this.blocks = [];
    this.pieces = 0;
  }

  /** The block that has room for another line */
  private open(): Block {
    const last = this.blocks[this.blocks.length - 1];
    if (last && last.lines < BLOCK_LINES) return last;
    const block: Block = { el: document.createElement('div'), lines: 0, pieces: 0 };
    this.box!.append(block.el);
    this.blocks.push(block);
    return block;
  }

  private add(text: string) {
    for (let from = 0; from < text.length; ) {
      const block = this.open();
      // (A block ends where a line does, never within one)
      let to = from;
      while (block.lines < BLOCK_LINES) {
        const end = text.indexOf('\n', to);
        if (end < 0) {
          to = text.length;
          break;
        }
        to = end + 1;
        block.lines++;
      }
      block.el.insertAdjacentHTML('beforeend', ansiToHtml(text.slice(from, to), this.pen));
      this.pieces += block.el.childNodes.length - block.pieces;
      block.pieces = block.el.childNodes.length;
      from = to;
    }
    while (this.blocks.length > 1 && this.pieces - this.blocks[0].pieces >= MAX_PIECES) {
      const oldest = this.blocks.shift()!;
      this.pieces -= oldest.pieces;
      oldest.el.remove();
    }
  }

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

  /** Something changed size: stay at the newest line. (Not while nobody sees
   *  it: the browser would lay out all that comes for this alone) */
  keepUp = () => {
    if (this.box && this.follow && !document.hidden) this.box.scrollTop = this.box.scrollHeight;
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
      this.add(text);
      this.keepUp();
    } else this.waiting.push(text);
    if (first) this.changed();
  }

  clear = () => {
    this.waiting = [];
    this.pen = newPen();
    this.empty();
    this.something = false;
    this.follow = true;
    this.changed();
  };
}

export const screen = new Screen();
