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
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => {
      if (before?.isConnected && document.activeElement === document.body)
        before.focus({ preventScroll: true });
    };
  }, []);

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
        onClick={onClose}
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
      >
        {children}
      </div>
    </>,
    document.body
  );
}
