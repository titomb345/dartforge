import type { Panel, PinnablePanel } from '../types';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { cn } from '../lib/cn';

interface SlideOutProps {
  panel: Panel;
  pinnable?: PinnablePanel;
  children: React.ReactNode;
}

/**
 * Wrapper for slide-out panels. Handles the absolute positioning, show/hide
 * transition, and auto-hiding when the panel is pinned. They slide in from
 * the right, or drop down from the top when the docks are above and below
 * the game screen. A closed panel is
 * inert so nothing inside it can take focus while it is parked off screen.
 */
export function SlideOut({ panel, pinnable, children }: SlideOutProps) {
  const { activePanel, isPinned, stacked } = usePanelContext();
  // With docks above and below the game screen (portrait), panels drop down
  // from the top; with a dock on the right they slide in over it as usual
  const dropDown = stacked.left && stacked.right;
  const isPinnedPanel = pinnable != null && isPinned(pinnable);
  const isOpen = !isPinnedPanel && activePanel === panel;

  if (isPinnedPanel) return null;

  return (
    <div
      inert={!isOpen}
      className={cn(
        // Visibility rides along so a closed panel stays hidden while it moves
        // between its two parking spots when the window turns
        'absolute right-0 top-0 z-[100] transition-[transform,visibility] duration-300 ease-in-out',
        dropDown
          ? // Portrait: drops down from the top, its usual width and about half
            // the window tall, so it covers older text and leaves the newest
            // lines and the command line in view
            cn(
              'border-b border-border-subtle shadow-xl shadow-black/50',
              isOpen ? 'translate-y-0' : '-translate-y-full'
            )
          : cn('bottom-0', isOpen ? 'translate-x-0' : 'translate-x-full'),
        !isOpen && 'invisible'
      )}
      style={dropDown ? { height: 'min(100%, max(50%, 480px))' } : undefined}
    >
      {children}
    </div>
  );
}
