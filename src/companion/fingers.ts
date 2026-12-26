/**
 * Fingers on a map that was made for a mouse. This lies over the canvas and
 * tells it what fingers do in the words it knows: one finger is a drag, a tap
 * is the right click that means "go here", two fingers are a drag and one turn
 * of the wheel at the end of it. While they pinch, the drawing is only
 * stretched: a phone can't draw thousands of hexes for each step of a finger.
 */

import { useEffect, type RefObject } from 'react';

/** A finger moves this much (px) without meaning it */
const SLOP = 9;

type Point = { x: number; y: number };

export function useFingers(cover: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const over = cover.current;
    if (!over) return;
    const canvas = () => over.parentElement!.querySelector('canvas');
    const mouse = (type: string, at: Point) =>
      canvas()?.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: at.x,
          clientY: at.y,
          buttons: type === 'mouseup' ? 0 : 1,
        })
      );
    const wheel = (at: Point, deltaY: number, ctrlKey: boolean) =>
      canvas()?.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: at.x,
          clientY: at.y,
          deltaY,
          ctrlKey,
        })
      );

    const down = new Map<number, Point>();
    let start: Point | null = null;
    let dragging = false;
    /** Two fingers, as they came down */
    let pinch: { mid: Point; wide: number } | null = null;

    const grip = () => {
      const [a, b] = [...down.values()];
      return {
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        wide: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)),
      };
    };
    const endPinch = (now: { mid: Point; wide: number }) => {
      const el = canvas();
      if (el) el.style.transform = '';
      if (!pinch) return;
      mouse('mousedown', pinch.mid);
      mouse('mousemove', now.mid);
      mouse('mouseup', now.mid);
      wheel(now.mid, -100 * Math.log(now.wide / pinch.wide), true);
      pinch = null;
    };

    const onDown = (e: PointerEvent) => {
      over.setPointerCapture(e.pointerId);
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 1) start = { x: e.clientX, y: e.clientY };
      if (down.size !== 2) return;
      if (dragging) mouse('mouseup', start!);
      dragging = false;
      start = null; // (no tap any more)
      pinch = grip();
    };
    const onMove = (e: PointerEvent) => {
      if (!down.has(e.pointerId)) return;
      const at = { x: e.clientX, y: e.clientY };
      down.set(e.pointerId, at);
      if (pinch && down.size === 2) {
        const now = grip();
        const el = canvas();
        if (!el) return;
        const box = over.getBoundingClientRect();
        const by = now.wide / pinch.wide;
        el.style.transformOrigin = `${pinch.mid.x - box.left}px ${pinch.mid.y - box.top}px`;
        el.style.transform = `translate(${now.mid.x - pinch.mid.x}px, ${now.mid.y - pinch.mid.y}px) scale(${by})`;
        return;
      }
      if (!start) return;
      if (!dragging) {
        if (Math.hypot(at.x - start.x, at.y - start.y) < SLOP) return;
        dragging = true;
        mouse('mousedown', at);
      }
      start = at;
      mouse('mousemove', at);
    };
    const onUp = (e: PointerEvent) => {
      if (!down.has(e.pointerId)) return;
      if (pinch && down.size === 2) endPinch(grip());
      down.delete(e.pointerId);
      if (dragging && start) mouse('mouseup', start);
      else if (start && down.size === 0 && e.type === 'pointerup') mouse('contextmenu', start);
      dragging = false;
      start = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheel({ x: e.clientX, y: e.clientY }, e.deltaY, e.ctrlKey);
    };

    over.addEventListener('pointerdown', onDown);
    over.addEventListener('pointermove', onMove);
    over.addEventListener('pointerup', onUp);
    over.addEventListener('pointercancel', onUp);
    over.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      over.removeEventListener('pointerdown', onDown);
      over.removeEventListener('pointermove', onMove);
      over.removeEventListener('pointerup', onUp);
      over.removeEventListener('pointercancel', onUp);
      over.removeEventListener('wheel', onWheel);
    };
  }, [cover]);
}
