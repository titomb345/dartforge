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
import { PinnedControls } from './PinnedControls';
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
/** Folded panels share a line at the end of the dock, two on each (height in px) */
const SHELF_LINE = 28;
const PER_LINE = 2;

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
  const shelved = panels.filter(isFolded);
  const open = panels.filter((p) => !isFolded(p));
  const shelf = Math.ceil(shelved.length / PER_LINE) * SHELF_LINE;
  const taken =
    Math.max(0, open.length - 1) * HANDLE_SIZE + (shelf && shelf + (open.length && HANDLE_SIZE));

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

  /** Up or down past the next one that is open: the folded ones between them
   *  are not in sight there */
  const move = (panel: PinnablePanel, direction: 'up' | 'down') => {
    const at = open.indexOf(panel) + (direction === 'up' ? -1 : 1);
    const hops = Math.abs(panels.indexOf(open[at]) - panels.indexOf(panel));
    for (let i = 0; i < hops; i++) onMovePanel(panel, direction);
  };
  /** What a panel's menu can do, folded or not */
  const controls = (panelId: PinnablePanel) => ({
    side,
    onUnpin: () => onUnpin(panelId),
    onToggleFold: row ? undefined : () => onToggleFold(panelId),
    onSwapSide: canSwapSide ? () => onSwapSide(panelId) : undefined,
    otherSidePanels: !canSwapSide ? otherSidePanels : undefined,
    onSwapWith: !canSwapSide ? (target: PinnablePanel) => onSwapWith(panelId, target) : undefined,
  });

  return (
    <div
      ref={containerRef}
      className={cn('flex relative', row ? 'flex-row' : 'flex-col')}
      style={row ? { height: size } : { width: size }}
    >
      {panels.map((panelId, i) => {
        const { render } = PANEL_META[panelId];
        // (A folded one stays, unseen: what is open or typed in it is kept)
        const shut = isFolded(panelId);
        const at = open.indexOf(panelId);
        // The open ones share what the folded ones leave
        const style: React.CSSProperties = shut
          ? { display: 'none' }
          : { flex: `${(ratios[i] ?? 1 / panels.length) * 100} 1 0`, minHeight: 0, minWidth: 0 };
        return (
          <React.Fragment key={panelId}>
            {at > 0 && (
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
            >
              <PinnedControlsProvider
                value={{
                  ...controls(panelId),
                  canMoveUp: at > 0,
                  canMoveDown: at < open.length - 1,
                  onMoveUp: () => move(panelId, 'up'),
                  onMoveDown: () => move(panelId, 'down'),
                }}
              >
                {render()}
              </PinnedControlsProvider>
            </div>
          </React.Fragment>
        );
      })}
      {shelved.length > 0 && (
        <div
          data-shelf
          className={cn('shrink-0 flex flex-wrap gap-x-1', open.length > 0 && 'mt-1')}
          style={{ height: shelf }}
        >
          {shelved.map((panelId) => (
            <div
              key={panelId}
              className="min-w-0 flex items-center pr-1 rounded-lg bg-bg-primary"
              style={{ flex: '1 1 40%', height: SHELF_LINE - (shelf > SHELF_LINE ? 2 : 0) }}
            >
              <button
                onClick={() => onToggleFold(panelId)}
                title={`Open ${PANEL_META[panelId].label}`}
                className="flex-1 min-w-0 h-full pl-3 flex items-center gap-1.5 text-[12px] font-semibold text-text-muted hover:text-text-heading cursor-pointer transition-colors"
              >
                {PANEL_META[panelId].icon(11)}
                <span className="truncate">{PANEL_META[panelId].label}</span>
              </button>
              <PinnedControlsProvider
                value={{ ...controls(panelId), folded: true, canMoveUp: false, canMoveDown: false }}
              >
                <PinnedControls />
              </PinnedControlsProvider>
            </div>
          ))}
        </div>
      )}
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
