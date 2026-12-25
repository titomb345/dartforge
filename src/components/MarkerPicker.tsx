/**
 * MarkerPicker — the Shift+click popover for choosing a landmark marker
 * (hex map) or room icon (town map). Rendered through the shared
 * PopoverMenu (portal, backdrop, Escape, viewport clamping). Each option
 * shows its actual canvas glyph, so what you pick is exactly what the
 * map draws. Typing narrows them down, Enter takes the first.
 */

import { useEffect, useRef, useState } from 'react';
import { MARKER_COLOR, findIcons, type IconOption } from '../lib/mapMarkers';
import { paintMarkerGlyph, type MarkerGlyph } from '../lib/mapGlyphs';
import { PopoverMenu } from './PopoverMenu';
import { MudInput } from './shared';

const PICKER_BG = 'rgba(20, 18, 16, 0.97)';
/** Swatch size (px): as large as the icon is on the map */
const SWATCH = 20;
const PICKER_BORDER = 'rgba(140, 125, 100, 0.5)';
const PICKER_TEXT = '#c8b9a0';
const GLYPH_COLOR = MARKER_COLOR;

function GlyphSwatch({ glyph }: { glyph: MarkerGlyph }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = SWATCH * dpr;
    canvas.height = SWATCH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SWATCH, SWATCH);
    paintMarkerGlyph(ctx, glyph, SWATCH / 2, SWATCH / 2, SWATCH / 2 - 1, PICKER_BG);
  }, [glyph]);
  return <canvas ref={ref} style={{ width: SWATCH, height: SWATCH }} />;
}

export interface MarkerPickerProps<T extends MarkerGlyph> {
  /** Viewport coords (portal, fixed positioning) */
  x: number;
  y: number;
  title: string;
  options: readonly IconOption<T>[];
  /** The icon a place of this name would get */
  guess: (text: string) => T | null;
  /** The value currently set ('none', null = auto, or a type) */
  current: T | 'none' | null;
  /** null = back to auto-detection, 'none' = no icon */
  onPick: (value: T | 'none' | null) => void;
  onClose: () => void;
  /** Shown above the choices */
  header?: React.ReactNode;
  /** Shown under the choices */
  footer?: React.ReactNode;
}

export function MarkerPicker<T extends MarkerGlyph>({
  x,
  y,
  title,
  options,
  guess,
  current,
  onPick,
  onClose,
  header,
  footer,
}: MarkerPickerProps<T>) {
  const [typed, setTyped] = useState('');
  const filterRef = useRef<HTMLInputElement>(null);
  useEffect(() => filterRef.current?.focus(), []);
  const found = findIcons(options, typed, guess);
  const pick = (value: T | 'none' | null) => {
    onPick(value);
    onClose();
  };
  // Enter takes this one
  const first = typed.trim() ? found[0]?.type : undefined;

  // Selection is derived in one place: `current === value` also covers the
  // Auto row (both null) so an unclassified cell shows Auto as active.
  const row = (label: string, value: T | 'none' | null, swatch: React.ReactNode) => {
    const selected = current === value;
    return (
      <button
        key={value ?? '__auto'}
        onClick={() => pick(value)}
        className="w-full min-w-0 flex items-center gap-2 px-1.5 py-[2px] text-[10px] font-mono text-left rounded hover:bg-white/10 cursor-pointer"
        style={{
          color: selected ? GLYPH_COLOR : PICKER_TEXT,
          background: value && value === first ? 'rgba(255, 255, 255, 0.1)' : undefined,
        }}
      >
        <span className="w-5 h-5 flex items-center justify-center shrink-0">{swatch}</span>
        {label}
        {selected && <span className="ml-auto opacity-60">✓</span>}
      </button>
    );
  };

  return (
    <PopoverMenu
      x={x}
      y={y}
      onClose={onClose}
      className="rounded px-1.5 py-1.5"
      style={{
        width: 404,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: 'calc(100vh - 16px)',
        overflowY: 'auto',
        background: PICKER_BG,
        border: `1px solid ${PICKER_BORDER}`,
        boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
      }}
    >
      {header && <div className="px-1.5 pb-2">{header}</div>}
      <div className="flex items-center gap-2 px-1.5 pb-1">
        <span
          className="text-[9px] font-semibold uppercase tracking-wider opacity-50"
          style={{ color: PICKER_TEXT }}
        >
          {title}
        </span>
        <MudInput
          ref={filterRef}
          size="sm"
          accent="orange"
          className="flex-1 min-w-0"
          value={typed}
          placeholder="Type to find one, Enter picks it"
          aria-label="Find an icon"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            // (Escape closes the menu; no other key is for the map or a macro)
            if (e.key !== 'Escape') e.stopPropagation();
            if (e.key === 'Enter' && first) pick(first);
          }}
        />
      </div>
      <div className="grid grid-cols-3">
        {found.map((o) => row(o.label, o.type, <GlyphSwatch glyph={o.type} />))}
      </div>
      {found.length === 0 && (
        <div className="px-2 py-1 text-[10px] font-mono opacity-60" style={{ color: PICKER_TEXT }}>
          No icon like that.
        </div>
      )}
      <div className="h-px my-1" style={{ background: PICKER_BORDER }} />
      <div className="grid grid-cols-3">
        {row('Auto-detect', null, <span className="text-[9px] opacity-60">◈</span>)}
        {row('No icon', 'none', <span className="text-[9px] opacity-60">✕</span>)}
      </div>
      {footer && (
        <>
          <div className="h-px my-1" style={{ background: PICKER_BORDER }} />
          <div className="px-1.5 text-[10px] font-mono" style={{ color: PICKER_TEXT }}>
            {footer}
          </div>
        </>
      )}
    </PopoverMenu>
  );
}
