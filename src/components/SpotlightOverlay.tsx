import { memo, useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useSpotlight } from '../contexts/SpotlightContext';
import { helpTarget } from '../lib/helpTarget';
import { chipClass } from './AutomationParts';

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PADDING = 8;
const TOOLTIP_GAP = 12;
const TOOLTIP_MAX_W = 300;

function calculateTooltipStyle(
  rect: Rect,
  preferred?: 'above' | 'below' | 'left' | 'right'
): React.CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cx = rect.left + rect.width / 2;
  const spaceAbove = rect.top - PADDING;
  const spaceBelow = vh - (rect.top + rect.height + PADDING);

  // Determine placement
  let placement = preferred ?? 'below';
  if (placement === 'below' && spaceBelow < 120) placement = 'above';
  if (placement === 'above' && spaceAbove < 120) placement = 'below';

  // Clamp horizontal center so tooltip stays in viewport
  const tooltipLeft = Math.max(12, Math.min(cx - TOOLTIP_MAX_W / 2, vw - TOOLTIP_MAX_W - 12));

  if (placement === 'above') {
    return {
      left: tooltipLeft,
      bottom: vh - rect.top + PADDING + TOOLTIP_GAP,
    };
  }
  if (placement === 'below') {
    return {
      left: tooltipLeft,
      top: rect.top + rect.height + PADDING + TOOLTIP_GAP,
    };
  }
  if (placement === 'left') {
    return {
      right: vw - rect.left + PADDING + TOOLTIP_GAP,
      top: rect.top + rect.height / 2 - 30,
    };
  }
  // right
  return {
    left: rect.left + rect.width + PADDING + TOOLTIP_GAP,
    top: rect.top + rect.height / 2 - 30,
  };
}

export const SpotlightOverlay = memo(function SpotlightOverlay() {
  const { active, tourQueue, advanceTour, clear } = useSpotlight();
  const [rect, setRect] = useState<Rect | null>(null);
  const [visible, setVisible] = useState(false);

  // Find and track target element position
  useEffect(() => {
    if (!active) {
      setRect(null);
      setVisible(false);
      return;
    }

    const el = helpTarget(active.helpId);
    if (!el) {
      setRect(null);
      setVisible(false);
      advanceTour(); // (nothing to point at: on to the next, or the end)
      return;
    }

    const update = () => {
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    update();
    // Small delay before showing to let panel close animation finish
    requestAnimationFrame(() => setVisible(true));

    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [active, advanceTour]);

  // Escape key to dismiss
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clear();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [active, clear]);

  const handleClick = useCallback(() => {
    if (tourQueue.length === 0) clear();
    else advanceTour();
  }, [tourQueue, advanceTour, clear]);

  if (!active || !rect) return null;

  const isLastStep = tourQueue.length === 0;
  const tooltipStyle = calculateTooltipStyle(rect, active.position);

  return createPortal(
    <div
      className={`spotlight-overlay ${visible ? 'spotlight-visible' : ''}`}
      onClick={handleClick}
      style={{ position: 'fixed', inset: 0, zIndex: 9999 }}
    >
      {/* SVG mask overlay */}
      <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
        <defs>
          <mask id="spotlight-mask">
            <rect width="100%" height="100%" fill="white" />
            <rect
              x={rect.left - PADDING}
              y={rect.top - PADDING}
              width={rect.width + PADDING * 2}
              height={rect.height + PADDING * 2}
              rx="8"
              fill="black"
            />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.78)" mask="url(#spotlight-mask)" />
      </svg>

      <div
        style={{
          position: 'absolute',
          left: rect.left - PADDING - 2,
          top: rect.top - PADDING - 2,
          width: rect.width + (PADDING + 2) * 2,
          height: rect.height + (PADDING + 2) * 2,
          borderRadius: 10,
          border: '1px solid #d9b866',
          pointerEvents: 'none',
        }}
      />

      {/* Tooltip */}
      <div
        className="spotlight-tooltip"
        style={{
          position: 'absolute',
          ...tooltipStyle,
          maxWidth: TOOLTIP_MAX_W,
          pointerEvents: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="rounded-md border border-[#5a5650] bg-bg-primary p-3 font-sans"
          style={{ boxShadow: '0 4px 20px rgba(0,0,0,0.5)' }}
        >
          <p className="text-[12.5px] leading-[18px] text-[#e8e2d8]">{active.tooltip}</p>
          <div className="flex items-center gap-3 mt-2.5">
            <span className="flex-1 text-[12px] text-[#8f887e]">
              {tourQueue.length > 0 ? `${tourQueue.length} more` : ''}
            </span>
            {!isLastStep && (
              <button
                type="button"
                onClick={clear}
                className="text-[12px] text-[#8f887e] hover:text-white cursor-pointer"
              >
                Stop
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleClick();
              }}
              className={chipClass}
            >
              {isLastStep ? 'Got it' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
});
