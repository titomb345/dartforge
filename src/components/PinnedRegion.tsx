import React, { memo, useRef } from 'react';
import type { DockSide, PinnablePanel } from '../types';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { cn } from '../lib/cn';
import { canMoveAcross, dockIsRow } from '../lib/dockPlace';
import { PinnedControlsProvider } from '../contexts/PinnedControlsContext';
import { SkillPanel } from './SkillPanel';
import { ChatPanel } from './ChatPanel';
import { CounterPanel } from './CounterPanel';
import { NotesPanel } from './NotesPanel';
import { MapPanel } from './MapPanel';
import { AllocPanel } from './AllocPanel';
import { CurrencyPanel } from './CurrencyPanel';
import { BabelPanel } from './BabelPanel';
import { WhoPanel } from './WhoPanel';
import { BodyPanel } from './BodyPanel';
import {
  ChatIcon,
  CounterIcon,
  TrendingUpIcon,
  NotesIcon,
  MapIcon,
  AllocIcon,
  CoinIcon,
  BabelIcon,
  WhoIcon,
  BodyIcon,
} from './icons';
import { useVerticalResize } from '../hooks/useVerticalResize';
import { VerticalResizeHandle } from './VerticalResizeHandle';

export const PANEL_META: Record<
  PinnablePanel,
  {
    render: () => React.JSX.Element;
    icon: (size?: number) => React.JSX.Element;
    accent: string;
    label: string;
  }
> = {
  chat: {
    render: () => <ChatPanel mode="pinned" />,
    icon: (s) => <ChatIcon size={s} />,
    accent: '#8be9fd',
    label: 'Chat',
  },
  counter: {
    render: () => <CounterPanel mode="pinned" />,
    icon: (s) => <CounterIcon size={s} />,
    accent: '#f59e0b',
    label: 'Counters',
  },
  skills: {
    render: () => <SkillPanel mode="pinned" />,
    icon: (s) => <TrendingUpIcon size={s} />,
    accent: '#50fa7b',
    label: 'Skills',
  },
  notes: {
    render: () => <NotesPanel mode="pinned" />,
    icon: (s) => <NotesIcon size={s} />,
    accent: '#fbbf24',
    label: 'Notes',
  },
  map: {
    render: () => <MapPanel mode="pinned" />,
    icon: (s) => <MapIcon size={s} />,
    accent: '#e8a849',
    label: 'Map',
  },
  alloc: {
    render: () => <AllocPanel mode="pinned" />,
    icon: (s) => <AllocIcon size={s} />,
    accent: '#e06c75',
    label: 'Allocations',
  },
  currency: {
    render: () => <CurrencyPanel mode="pinned" />,
    icon: (s) => <CoinIcon size={s} />,
    accent: '#cd7f32',
    label: 'Currency',
  },
  babel: {
    render: () => <BabelPanel mode="pinned" />,
    icon: (s) => <BabelIcon size={s} />,
    accent: '#e879f9',
    label: 'Babel',
  },
  who: {
    render: () => <WhoPanel mode="pinned" />,
    icon: (s) => <WhoIcon size={s} />,
    accent: '#61afef',
    label: 'Social',
  },
  body: {
    render: () => <BodyPanel mode="pinned" />,
    icon: (s) => <BodyIcon size={s} />,
    accent: '#50fa7b',
    label: 'Body',
  },
};

/** Thickness in px of each handle between panels (h-1 / w-1 = 4px, same as ResizeHandle) */
const HANDLE_SIZE = 4;
/** Height in px of a folded panel: its header without the line under it */
const FOLDED_SIZE = 40;

interface PinnedRegionProps {
  side: DockSide;
  panels: PinnablePanel[];
  /** The dock's width beside the game screen, or the top row's height */
  size: number;
  otherSidePanels: PinnablePanel[];
  onUnpin: (panel: PinnablePanel) => void;
  onSwapSide: (panel: PinnablePanel) => void;
  onSwapWith: (panel: PinnablePanel, target: PinnablePanel) => void;
  onMovePanel: (panel: PinnablePanel, direction: 'up' | 'down') => void;
  /** Panels folded to their title line (of both sides) */
  folded: PinnablePanel[];
  onToggleFold: (panel: PinnablePanel) => void;
  heightRatios?: number[];
  onHeightRatiosChange?: (ratios: number[]) => void;
}

export const PinnedRegion = memo(function PinnedRegion({
  side,
  panels,
  size,
  otherSidePanels,
  onUnpin,
  onSwapSide,
  onSwapWith,
  onMovePanel,
  folded,
  onToggleFold,
  heightRatios,
  onHeightRatiosChange,
}: PinnedRegionProps) {
  const { activePanel, portrait, layout } = usePanelContext();
  // The top row in portrait mode lays its panels out side by side
  const row = dockIsRow(side, portrait);
  const containerRef = useRef<HTMLDivElement>(null);

  // (Side by side a title line saves nothing)
  const isFolded = (panel: PinnablePanel) => !row && folded.includes(panel);
  const taken =
    Math.max(0, panels.length - 1) * HANDLE_SIZE + panels.filter(isFolded).length * FOLDED_SIZE;

  // Stacked in a dock beside the game screen; side by side in the top row.
  // The same split ratios serve both.
  const { ratios, handleMouseDown, isDragging, dragIndex } = useVerticalResize({
    axis: row ? 'x' : 'y',
    panels,
    isFolded,
    containerRef,
    taken,
    savedRatios: heightRatios,
    onRatiosChange: onHeightRatiosChange,
  });

  if (panels.length === 0) return null;

  const canSwapSide = canMoveAcross(layout, side, portrait);

  return (
    <div
      ref={containerRef}
      className={cn('flex relative', row ? 'flex-row' : 'flex-col')}
      style={row ? { height: size } : { width: size }}
    >
      {panels.map((panelId, i) => {
        const { render } = PANEL_META[panelId];
        const shut = isFolded(panelId);
        // The open ones share what the folded ones leave
        const style: React.CSSProperties = shut
          ? { flex: 'none', height: FOLDED_SIZE }
          : { flex: `${(ratios[i] ?? 1 / panels.length) * 100} 1 0`, minHeight: 0, minWidth: 0 };
        return (
          <React.Fragment key={panelId}>
            {i > 0 && (
              <VerticalResizeHandle
                axis={row ? 'x' : 'y'}
                index={i - 1}
                onMouseDown={handleMouseDown}
                isDragging={isDragging && dragIndex === i - 1}
              />
            )}
            <div
              data-pinned-panel={panelId}
              className="flex flex-col overflow-hidden rounded-lg bg-bg-primary"
              style={style}
              onClick={(e) => {
                // A folded one opens at a click anywhere on it, but its menu
                // (menus are elsewhere on the page) and its icon do their own
                const at = e.target as Element;
                if (!shut || !e.currentTarget.contains(at)) return;
                if (!at.closest('[data-pinned-menu],[data-fold]')) onToggleFold(panelId);
              }}
            >
              <PinnedControlsProvider
                value={{
                  side,
                  onUnpin: () => onUnpin(panelId),
                  folded: shut,
                  onToggleFold: row ? undefined : () => onToggleFold(panelId),
                  onSwapSide: canSwapSide ? () => onSwapSide(panelId) : undefined,
                  onMoveUp: i > 0 ? () => onMovePanel(panelId, 'up') : undefined,
                  onMoveDown:
                    i < panels.length - 1 ? () => onMovePanel(panelId, 'down') : undefined,
                  canMoveUp: i > 0,
                  canMoveDown: i < panels.length - 1,
                  otherSidePanels: !canSwapSide ? otherSidePanels : undefined,
                  onSwapWith: !canSwapSide
                    ? (target: PinnablePanel) => onSwapWith(panelId, target)
                    : undefined,
                }}
              >
                {render()}
              </PinnedControlsProvider>
            </div>
          </React.Fragment>
        );
      })}
      {/* Blur overlay when a slide-out is open over the right pinned region */}
      {side === 'right' && (
        <div
          className={cn(
            'absolute inset-0 z-10 backdrop-blur-sm bg-bg-canvas/50 rounded-lg pointer-events-none transition-opacity duration-300',
            activePanel ? 'opacity-100' : 'opacity-0'
          )}
        />
      )}
    </div>
  );
});
