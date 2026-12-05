import { useLayoutEffect, useState } from 'react';
import type { PanelLayout } from '../types';

const MIN_TERMINAL_WIDTH = 700;
const MIN_PANEL_WIDTH = 300;
const MAX_PANEL_WIDTH = 600;
/** Portrait mode: the game screen column (tabs, screen, quick buttons,
 *  status bar, command line) keeps at least this much height under the top
 *  row */
const MIN_TERMINAL_HEIGHT = 420;
const MIN_PANEL_HEIGHT = 160;
const MAX_PANEL_HEIGHT = 900;
/** Portrait mode: the toolbar (which keeps its button names there and wraps
 *  to about two rows on a portrait screen) and window padding above the top
 *  row */
const TOOLBAR_ALLOWANCE = 104;
export { MIN_TERMINAL_WIDTH, MIN_PANEL_WIDTH, MIN_PANEL_HEIGHT };

interface ViewportBudget {
  /** Each dock's size along the layout: its width beside the game screen,
   *  or for the top row in portrait mode its height */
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
 * strips when they can't fit. Two docks in use that don't fit collapse
 * together.
 */
export function fitDocks(
  available: number,
  desiredLeft: number,
  desiredRight: number,
  hasLeft: boolean,
  hasRight: boolean,
  minTerminal: number,
  minPanel: number,
  maxPanel: number
): ViewportBudget {
  let effectiveLeft = desiredLeft;
  let effectiveRight = desiredRight;
  let leftCollapsed = false;
  let rightCollapsed = false;

  const terminalBudget = available - effectiveLeft - effectiveRight;

  if (terminalBudget < minTerminal && (hasLeft || hasRight)) {
    if (hasLeft && hasRight) {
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

/**
 * Size the docks for the window. Side by side, both docks share the window's
 * width with the game screen. In portrait mode the left dock is a row above
 * everything, sharing the window's height with the game screen, and the
 * right dock shares the width under that row.
 */
export function dockBudget(
  viewport: { width: number; height: number },
  pinnedWidths: { left: number; right: number },
  topHeight: number,
  hasLeft: boolean,
  hasRight: boolean,
  portrait: boolean
): ViewportBudget {
  // Each dock in use takes an 8px gap for its resize handle
  const leftGap = hasLeft ? 8 : 0;
  const rightGap = hasRight ? 8 : 0;

  if (!portrait) {
    return fitDocks(
      viewport.width - 8 - leftGap - rightGap,
      hasLeft ? pinnedWidths.left : 0,
      hasRight ? pinnedWidths.right : 0,
      hasLeft,
      hasRight,
      MIN_TERMINAL_WIDTH,
      MIN_PANEL_WIDTH,
      MAX_PANEL_WIDTH
    );
  }

  // Above the top row: the toolbar, which wraps in portrait mode, and the
  // window padding
  const top = fitDocks(
    viewport.height - TOOLBAR_ALLOWANCE - leftGap,
    hasLeft ? topHeight : 0,
    0,
    hasLeft,
    false,
    MIN_TERMINAL_HEIGHT,
    MIN_PANEL_HEIGHT,
    MAX_PANEL_HEIGHT
  );
  const right = fitDocks(
    viewport.width - 8 - rightGap,
    0,
    hasRight ? pinnedWidths.right : 0,
    false,
    hasRight,
    MIN_TERMINAL_WIDTH,
    MIN_PANEL_WIDTH,
    MAX_PANEL_WIDTH
  );
  return {
    effectiveLeftSize: top.effectiveLeftSize,
    maxLeftSize: top.maxLeftSize,
    leftCollapsed: top.leftCollapsed,
    effectiveRightSize: right.effectiveRightSize,
    maxRightSize: right.maxRightSize,
    rightCollapsed: right.rightCollapsed,
  };
}

export function useViewportBudget(
  pinnedWidths: { left: number; right: number },
  /** Portrait mode: the top row's height */
  topHeight: number,
  panelLayout: PanelLayout,
  portrait: boolean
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

  return dockBudget(
    viewport,
    pinnedWidths,
    topHeight,
    panelLayout.left.length > 0,
    panelLayout.right.length > 0,
    portrait
  );
}
