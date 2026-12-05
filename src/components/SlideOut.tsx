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
 * the right, over the right dock. A closed panel is inert so nothing inside
 * it can take focus while it is parked off screen.
 */
export function SlideOut({ panel, pinnable, children }: SlideOutProps) {
  const { activePanel, isPinned } = usePanelContext();
  const isPinnedPanel = pinnable != null && isPinned(pinnable);
  const isOpen = !isPinnedPanel && activePanel === panel;

  if (isPinnedPanel) return null;

  return (
    <div
      inert={!isOpen}
      className={cn(
        'absolute right-0 top-0 bottom-0 z-[100] transition-[transform,visibility] duration-300 ease-in-out',
        isOpen ? 'translate-x-0' : 'translate-x-full',
        !isOpen && 'invisible'
      )}
    >
      {children}
    </div>
  );
}
