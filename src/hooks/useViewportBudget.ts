import { useLayoutEffect, useState } from 'react';
import type { DockLayout, PanelLayout } from '../types';

const MIN_TERMINAL_WIDTH = 700;
const MIN_PANEL_WIDTH = 300;
const MAX_PANEL_WIDTH = 600;
/** Portrait: the game screen column (tabs, screen, quick buttons, status bar,
 *  command line) keeps at least this much height */
const MIN_TERMINAL_HEIGHT = 420;
const MIN_PANEL_HEIGHT = 160;
const MAX_PANEL_HEIGHT = 900;
/** Portrait: the toolbar (which keeps its button names there and wraps to
 *  about two rows on a portrait screen) and window padding above the docks */
const TOOLBAR_ALLOWANCE = 104;
export { MIN_TERMINAL_WIDTH, MIN_PANEL_WIDTH, MIN_PANEL_HEIGHT };

/** A window taller than it is wide (a monitor turned on its side) stacks the
 *  docks above and below the game screen instead of beside it */
export function isPortraitWindow(width: number, height: number): boolean {
  return height > width;
}

interface ViewportBudget {
  /** Docks above and below the game screen (left dock on top, right dock
   *  below) instead of beside it: the layout setting, or on 'auto' a window
   *  taller than wide */
  portrait: boolean;
  /** Each dock's size along the layout: its width side by side, its height
   *  stacked */
  effectiveLeftSize: number;
  effectiveRightSize: number;
  maxLeftSize: number;
  maxRightSize: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

/**
 * Fit the docks around the game screen along one direction: shrink a lone
 * dock to leave the game screen its minimum, and collapse docks to icon
 * strips when they can't fit. `shrinkBoth`: two docks that don't fit shrink
 * together, keeping their proportions, and only collapse once both would be
 * under their minimum (docks above and below the game screen, whose panels
 * scroll and work fine short).
 */
export function fitDocks(
  available: number,
  desiredLeft: number,
  desiredRight: number,
  hasLeft: boolean,
  hasRight: boolean,
  minTerminal: number,
  minPanel: number,
  maxPanel: number,
  shrinkBoth = false
): Omit<ViewportBudget, 'portrait'> {
  let effectiveLeft = desiredLeft;
  let effectiveRight = desiredRight;
  let leftCollapsed = false;
  let rightCollapsed = false;

  const terminalBudget = available - effectiveLeft - effectiveRight;

  if (terminalBudget < minTerminal && (hasLeft || hasRight)) {
    const room = available - minTerminal;
    if (hasLeft && hasRight && shrinkBoth && room >= 2 * minPanel) {
      // Both docks shrink, in proportion, to leave the game screen its minimum
      effectiveLeft = Math.max(
        minPanel,
        Math.floor((room * desiredLeft) / (desiredLeft + desiredRight))
      );
      effectiveRight = Math.max(minPanel, room - effectiveLeft);
      effectiveLeft = room - effectiveRight;
    } else if (hasLeft && hasRight) {
      // Both docks in use: collapse both to icon strips together
      effectiveLeft = 0;
      effectiveRight = 0;
      leftCollapsed = true;
      rightCollapsed = true;
    } else {
      // One dock: shrink it, but collapse if it would go below its minimum
      const maxForPanel = available - minTerminal;
      if (maxForPanel < minPanel) {
        effectiveLeft = 0;
        effectiveRight = 0;
        leftCollapsed = hasLeft;
        rightCollapsed = hasRight;
      } else {
        if (hasLeft) effectiveLeft = Math.min(desiredLeft, maxForPanel);
        if (hasRight) effectiveRight = Math.min(desiredRight, maxForPanel);
      }
    }
  }

  // Dynamic max for resize handles: never drag a dock past what the window allows
  const otherLeft = hasRight ? effectiveRight : 0;
  const otherRight = hasLeft ? effectiveLeft : 0;
  const maxLeft = hasLeft ? Math.max(minPanel, available - otherLeft - minTerminal) : 0;
  const maxRight = hasRight ? Math.max(minPanel, available - otherRight - minTerminal) : 0;

  return {
    effectiveLeftSize: effectiveLeft,
    effectiveRightSize: effectiveRight,
    maxLeftSize: Math.min(maxPanel, maxLeft),
    maxRightSize: Math.min(maxPanel, maxRight),
    leftCollapsed,
    rightCollapsed,
  };
}

export function useViewportBudget(
  pinnedWidths: { left: number; right: number },
  pinnedHeights: { left: number; right: number },
  panelLayout: PanelLayout,
  dockLayout: DockLayout = 'auto'
): ViewportBudget {
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  useLayoutEffect(() => {
    const handleResize = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const hasLeft = panelLayout.left.length > 0;
  const hasRight = panelLayout.right.length > 0;
  // Gaps: per-dock gap for the resize handle area (8 each)
  const gapsForSides = (hasLeft ? 8 : 0) + (hasRight ? 8 : 0);
  const portrait =
    dockLayout === 'stacked' ||
    (dockLayout === 'auto' && isPortraitWindow(viewport.width, viewport.height));

  if (portrait) {
    return {
      portrait,
      ...fitDocks(
        viewport.height - TOOLBAR_ALLOWANCE - gapsForSides,
        hasLeft ? pinnedHeights.left : 0,
        hasRight ? pinnedHeights.right : 0,
        hasLeft,
        hasRight,
        MIN_TERMINAL_HEIGHT,
        MIN_PANEL_HEIGHT,
        MAX_PANEL_HEIGHT,
        true
      ),
    };
  }
  return {
    portrait,
    ...fitDocks(
      // Base padding (8) plus the per-dock gaps
      viewport.width - 8 - gapsForSides,
      hasLeft ? pinnedWidths.left : 0,
      hasRight ? pinnedWidths.right : 0,
      hasLeft,
      hasRight,
      MIN_TERMINAL_WIDTH,
      MIN_PANEL_WIDTH,
      MAX_PANEL_WIDTH
    ),
  };
}
