import type { ReactNode } from 'react';
import type { PinnablePanel } from '../types';
import { usePinnedControls } from '../contexts/PinnedControlsContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { menuItemClass, menuLineClass, MenuButton } from './MenuButton';
import { dockIsRow, dockPlace, type DockPlace } from '../lib/dockPlace';
import {
  PinOffIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MoreVerticalIcon,
  TrendingUpIcon,
  ChatIcon,
  CounterIcon,
  NotesIcon,
  MapIcon,
  AllocIcon,
  CoinIcon,
  BabelIcon,
  WhoIcon,
  BodyIcon,
} from './icons';

export const PANEL_INFO: Record<PinnablePanel, { label: string; icon: ReactNode }> = {
  skills: { label: 'Skills', icon: <TrendingUpIcon size={10} /> },
  chat: { label: 'Chat', icon: <ChatIcon size={10} /> },
  counter: { label: 'Counters', icon: <CounterIcon size={10} /> },
  notes: { label: 'Notes', icon: <NotesIcon size={10} /> },
  map: { label: 'Map', icon: <MapIcon size={10} /> },
  alloc: { label: 'Allocations', icon: <AllocIcon size={10} /> },
  currency: { label: 'Currency', icon: <CoinIcon size={10} /> },
  babel: { label: 'Babel', icon: <BabelIcon size={10} /> },
  who: { label: 'Social', icon: <WhoIcon size={10} /> },
  body: { label: 'Body', icon: <BodyIcon size={10} /> },
};

/** An arrow pointing toward a dock's place around the game screen */
export function DockPlaceArrow({ place, size = 9 }: { place: DockPlace; size?: number }) {
  switch (place) {
    case 'top':
      return <ArrowUpIcon size={size} />;
    case 'left':
      return <ArrowLeftIcon size={size} />;
    case 'right':
      return <ArrowRightIcon size={size} />;
  }
}

/**
 * Where a pinned panel sits: move it, swap it, unpin it. One menu button,
 * the last thing in the header: a pinned header is 300 px wide and panels are
 * rarely moved. Reads all state from PinnedControlsContext.
 */
export function PinnedControls() {
  const ctx = usePinnedControls();
  const { portrait } = usePanelContext();
  if (!ctx) return null;

  const { side, onSwapSide, onMoveUp, onMoveDown, onUnpin, otherSidePanels, onSwapWith } = ctx;

  // The top row in portrait mode runs its panels left to right; the arrow
  // points at wherever the other dock sits
  const row = dockIsRow(side, portrait);
  const target = dockPlace(side === 'left' ? 'right' : 'left', portrait);
  const swaps = !onSwapSide && onSwapWith ? (otherSidePanels ?? []) : [];

  return (
    <span data-pinned-menu className="flex">
      <MenuButton icon={<MoreVerticalIcon size={12} />} title="Move or unpin this panel">
        {(close) => {
          const item = (label: string, icon: ReactNode, run: () => void) => (
            <button
              key={label}
              onClick={() => {
                close();
                run();
              }}
              className={menuItemClass}
            >
              <span className="flex justify-center w-3 text-text-dim">{icon}</span>
              {label}
            </button>
          );
          return (
            <>
              {ctx.onToggleFold &&
                item(
                  ctx.folded ? 'Open' : 'Fold to its title',
                  ctx.folded ? <ChevronRightIcon size={10} /> : <ChevronDownIcon size={10} />,
                  ctx.onToggleFold
                )}
              {ctx.canMoveUp &&
                onMoveUp &&
                item(
                  row ? 'Move left' : 'Move up',
                  row ? <ChevronLeftIcon size={10} /> : <ChevronUpIcon size={10} />,
                  onMoveUp
                )}
              {ctx.canMoveDown &&
                onMoveDown &&
                item(
                  row ? 'Move right' : 'Move down',
                  row ? <ChevronRightIcon size={10} /> : <ChevronDownIcon size={10} />,
                  onMoveDown
                )}
              {onSwapSide &&
                item(
                  target === 'top' ? 'Move to the top' : `Move to the ${target} side`,
                  <DockPlaceArrow place={target} size={10} />,
                  onSwapSide
                )}
              {item('Unpin', <PinOffIcon size={11} />, onUnpin)}
              {swaps.length > 0 && (
                <>
                  <div className={menuLineClass} />
                  <div className="px-2 py-0.5 text-[9px] text-text-dim select-none">
                    {target === 'top' ? 'The top' : `The ${target} side`} is full. Swap with:
                  </div>
                  {swaps.map((id) =>
                    item(PANEL_INFO[id].label, PANEL_INFO[id].icon, () => onSwapWith?.(id))
                  )}
                </>
              )}
            </>
          );
        }}
      </MenuButton>
    </span>
  );
}
