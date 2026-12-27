/**
 * PopoverMenu — shared chrome for portal-rendered context menus and
 * popovers (map gear menu, quick-button context menu, marker picker).
 * Owns the behavior every copy used to hand-roll and drift on: portal to
 * body, full-screen backdrop (click or right-click closes), Escape to
 * close, and viewport clamping measured from the menu's REAL rendered
 * size (cursor-anchored menus flip to the left of the cursor at the
 * right edge and clamp to the bottom).
 *
 * Anchoring — pass one of:
 *   x/y        viewport coords (cursor menus: right-click, Shift+click)
 *   top/right  right-aligned placement (toolbar-button menus), moved back
 *              onto the screen when it would hang over an edge
 *
 * The box's look is the caller's: pass chrome via className/style; this
 * component only positions it. Interactive children that handle Escape
 * themselves (inline rename inputs) should stopPropagation to keep the
 * menu open.
 */

import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useKeepPanelLive } from '../contexts/PanelLiveContext';

const MARGIN = 8;
const CURSOR_GAP = 4;

export interface PopoverMenuProps {
  /** Cursor anchor (viewport coords) — flipped/clamped to stay on screen */
  x?: number;
  y?: number;
  /** Toolbar anchor — top edge + distance from the right viewport edge */
  top?: number;
  right?: number;
  onClose: () => void;
  /** A click beside the menu that hits one of these (a selector) counts for it
   *  too: the next row of the list the menu was opened from */
  through?: string;
  /** Chrome classes for the menu box */
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export function PopoverMenu({
  x,
  y,
  top,
  right,
  onClose,
  through,
  className,
  style,
  children,
}: PopoverMenuProps) {
  useKeepPanelLive();
  const menuRef = useRef<HTMLDivElement>(null);
  const [clamped, setClamped] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // What had the focus gets it back, unless the click put it somewhere else
  // (asked for before a field in the menu takes it)
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    // Opened with the keyboard: go on in the menu, which is far off in the page
    if (document.activeElement === before && before?.matches?.('button:focus-visible')) {
      menuRef.current?.querySelector<HTMLElement>('button, input, select, textarea')?.focus();
    }
    return () => {
      if (before?.isConnected && document.activeElement === document.body)
        before.focus({ preventScroll: true });
    };
  }, [before]);

  // Keep the menu on screen with its real rendered size, before paint.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (x === undefined || y === undefined) {
      // Right-aligned under a button: near the left edge of the window (a
      // panel pinned there) it would hang out over it
      const wanted = window.innerWidth - (right ?? 0) - rect.width;
      const lowest = window.innerHeight - rect.height - MARGIN;
      const off = wanted < MARGIN || (top ?? 0) > lowest;
      setClamped(
        off
          ? { left: Math.max(MARGIN, wanted), top: Math.max(MARGIN, Math.min(top ?? 0, lowest)) }
          : null
      );
      return;
    }
    let left = x + CURSOR_GAP;
    if (left + rect.width + MARGIN > window.innerWidth) {
      left = Math.max(MARGIN, x - rect.width - CURSOR_GAP);
    }
    let clampedTop = y + CURSOR_GAP;
    if (clampedTop + rect.height + MARGIN > window.innerHeight) {
      clampedTop = Math.max(MARGIN, window.innerHeight - rect.height - MARGIN);
    }
    setClamped({ left, top: clampedTop });
  }, [x, y, top, right]);

  const pos: React.CSSProperties =
    x !== undefined && y !== undefined
      ? (clamped ?? { left: x + CURSOR_GAP, top: y + CURSOR_GAP })
      : (clamped ?? { top, right });

  return createPortal(
    <>
      <div
        data-panel-dropdown=""
        className="fixed inset-0 z-[10001]"
        onClick={(e) => {
          onClose();
          if (!through) return;
          const { clientX, clientY } = e;
          document
            .elementsFromPoint(clientX, clientY)
            .map((el) => el.closest(through))
            .find(Boolean)
            ?.dispatchEvent(
              new MouseEvent('click', { bubbles: true, detail: 1, clientX, clientY })
            );
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={menuRef}
        data-popover-menu=""
        data-panel-dropdown=""
        className={`fixed z-[10002] ${className ?? ''}`}
        style={{ ...pos, ...style }}
        onKeyDown={walkMenu}
      >
        {children}
      </div>
    </>,
    document.body
  );
}

/** Up and Down go from row to row, once a row has the focus */
function walkMenu(e: React.KeyboardEvent<HTMLDivElement>): void {
  const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!by || e.defaultPrevented || !(e.target as Element).matches('button')) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')];
  const at = rows.indexOf(e.target as HTMLElement);
  rows[(at + by + rows.length) % rows.length]?.focus();
  e.preventDefault();
}

/** Where to open a menu for this click: at the mouse, or at the element when
 *  it was clicked with a key */
export function menuPoint(e: React.MouseEvent): { x: number; y: number } {
  if (e.detail !== 0 || e.clientX !== 0 || e.clientY !== 0) return { x: e.clientX, y: e.clientY };
  const box = e.currentTarget.getBoundingClientRect();
  return { x: box.left + 24, y: box.bottom };
}
