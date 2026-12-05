import { useState, useEffect, useRef } from 'react';
import { HexColorPicker } from 'react-colorful';
import {
  THEME_COLOR_META,
  DEFAULT_THEME,
  type TerminalTheme,
  type ThemeColorKey,
} from '../lib/defaultTheme';
import { FONT_OPTIONS, DEFAULT_DISPLAY, type DisplaySettings } from '../hooks/useThemeColors';
import { cn } from '../lib/cn';
import { PaletteIcon } from './icons';
import { PanelHeader } from './PanelHeader';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import type { DockLayout } from '../types';

/** Wrap At steps: off, then columns. 60 is the floor so the splash art
 *  (about 60 wide) always fits. */
const WRAP_STEPS = [0, 60, 70, 80, 90, 100, 110, 120, 140, 160, 200];

function nextWrapStep(current: number, dir: 1 | -1): number {
  if (dir > 0) return WRAP_STEPS.find((s) => s > current) ?? current;
  return [...WRAP_STEPS].reverse().find((s) => s < current) ?? current;
}

const DOCK_LAYOUT_OPTIONS: { value: DockLayout; label: string; title: string }[] = [
  {
    value: 'auto',
    label: 'Auto',
    title: 'Beside the game screen, or above and below it when the window is taller than wide',
  },
  { value: 'sides', label: 'Sides', title: 'Always beside the game screen' },
  { value: 'stacked', label: 'Top/Bottom', title: 'Always above and below the game screen' },
  {
    value: 'top-right',
    label: 'Top/Right',
    title: 'A full-width row above the game screen, and a column on its right below that row',
  },
];

interface ColorSettingsProps {
  theme: TerminalTheme;
  onUpdateColor: (key: ThemeColorKey, value: string) => void;
  onResetColor: (key: ThemeColorKey) => void;
  onReset: () => void;
  display: DisplaySettings;
  onUpdateDisplay: <K extends keyof DisplaySettings>(key: K, value: DisplaySettings[K]) => void;
  onResetDisplay: (key: keyof DisplaySettings) => void;
  debugMode: boolean;
  onToggleDebug: () => void;
  onClose: () => void;
}

function ColorSwatch({
  colorKey,
  label,
  value,
  expanded,
  onChange,
  onReset,
  onToggle,
}: {
  colorKey: ThemeColorKey;
  label: string;
  value: string;
  expanded: boolean;
  onChange: (key: ThemeColorKey, value: string) => void;
  onReset: (key: ThemeColorKey) => void;
  onToggle: (key: ThemeColorKey) => void;
}) {
  const isDefault = value === DEFAULT_THEME[colorKey];
  const [hexInput, setHexInput] = useState(value.replace('#', ''));
  const editingRef = useRef(false);

  // Only sync from external changes (picker drag, reset) — not while user is typing
  useEffect(() => {
    if (!editingRef.current) {
      setHexInput(value.replace('#', ''));
    }
  }, [value]);

  /** Strip to just hex digits, max 6 */
  const sanitizeHex = (raw: string) =>
    raw
      .replace(/^#/, '')
      .replace(/[^0-9a-fA-F]/g, '')
      .slice(0, 6);

  // The color to display in the picker/swatch: padded with 0s for live preview
  const previewColor = (() => {
    const digits = sanitizeHex(hexInput);
    if (editingRef.current && digits.length > 0) {
      return `#${digits.padEnd(6, '0')}`;
    }
    return value;
  })();

  const handleHexChange = (raw: string) => {
    editingRef.current = true;
    const digits = sanitizeHex(raw);
    setHexInput(digits);
    // If they've completed all 6 digits, persist it
    if (digits.length === 6) {
      onChange(colorKey, `#${digits}`.toLowerCase());
    }
  };

  const handleHexSubmit = () => {
    editingRef.current = false;
    const digits = sanitizeHex(hexInput);
    if (digits.length === 6) {
      onChange(colorKey, `#${digits}`.toLowerCase());
      setHexInput(digits);
    } else {
      // Revert to last saved value
      setHexInput(value.replace('#', ''));
    }
  };

  return (
    <div>
      <div
        className={cn(
          'flex items-center gap-2 px-2 py-1 rounded cursor-pointer transition-[background] duration-150',
          expanded ? 'bg-bg-secondary' : 'bg-transparent hover:bg-bg-secondary'
        )}
        onClick={() => {
          if (expanded) editingRef.current = false;
          onToggle(colorKey);
        }}
      >
        <div
          className="w-6 h-6 rounded border border-[#444] shrink-0"
          style={{ background: value }}
        />
        <span className="text-xs text-text-label flex-1 whitespace-nowrap">{label}</span>
        <span className={cn('text-[11px] font-mono', isDefault ? 'text-text-dim' : 'text-cyan')}>
          {value}
        </span>
        <button
          className={cn(
            'bg-transparent border-none text-[#555] hover:text-text-label text-sm cursor-pointer px-0.5 leading-none shrink-0',
            isDefault ? 'invisible' : 'visible'
          )}
          title="Reset to default"
          onClick={(e) => {
            e.stopPropagation();
            onReset(colorKey);
          }}
        >
          ↺
        </button>
      </div>
      <div
        className={cn(
          'overflow-hidden transition-[max-height,opacity] ease-in-out',
          expanded ? 'max-h-[220px] opacity-100 duration-250' : 'max-h-0 opacity-0 duration-200'
        )}
      >
        <div className="px-4 pb-3 pt-2 flex flex-col items-center gap-2">
          <HexColorPicker
            color={previewColor}
            onChange={(c) => {
              editingRef.current = false;
              onChange(colorKey, c);
            }}
            style={{ width: '100%', height: '140px' }}
          />
          <div className="flex items-center w-full bg-bg-input border border-border rounded overflow-hidden">
            <span className="pl-2.5 py-1 text-[#555] text-xs font-mono select-none">#</span>
            <input
              type="text"
              value={hexInput}
              onChange={(e) => handleHexChange(e.target.value)}
              onBlur={handleHexSubmit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleHexSubmit();
              }}
              onClick={(e) => e.stopPropagation()}
              spellCheck={false}
              maxLength={6}
              className="flex-1 py-1 pr-2.5 pl-0.5 bg-transparent border-none text-text-heading text-xs font-mono text-center outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ColorSettings({
  theme,
  onUpdateColor,
  onResetColor,
  onReset,
  display,
  onUpdateDisplay,
  onResetDisplay,
  debugMode,
  onToggleDebug,
  onClose,
}: ColorSettingsProps) {
  const base = THEME_COLOR_META.filter((m) => m.group === 'base');
  const normal = THEME_COLOR_META.filter((m) => m.group === 'normal');
  const bright = THEME_COLOR_META.filter((m) => m.group === 'bright');
  const [expandedKey, setExpandedKey] = useState<ThemeColorKey | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { panelFontSize, updatePanelFontSize, dockLayout, updateDockLayout } =
    useAppSettingsContext();

  const toggleExpanded = (key: ThemeColorKey) => {
    setExpandedKey((prev) => (prev === key ? null : key));
  };

  return (
    <div className="w-[360px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden">
      <PanelHeader icon={<PaletteIcon size={12} />} title="Appearance" onClose={onClose}>
        <button
          onClick={onToggleDebug}
          title="Show ANSI color names in terminal output"
          className={cn(
            'flex items-center justify-center w-5 h-5 rounded-[3px] cursor-pointer transition-colors duration-150 text-[11px] font-mono leading-none',
            debugMode ? 'text-amber' : 'text-text-dim hover:text-text-label'
          )}
        >
          {'</>'}
        </button>
      </PanelHeader>

      {/* Settings list */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-1 py-3">
        {/* Display section */}
        <div className="mb-4">
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555] mb-1.5 px-2">
            Display
          </div>

          {/* Font family */}
          <div className="px-2 py-1 flex items-center gap-2">
            <span className="text-xs text-text-label flex-1">Font</span>
            {display.fontFamily !== DEFAULT_DISPLAY.fontFamily && (
              <button
                onClick={() => onResetDisplay('fontFamily')}
                className="bg-transparent border-none text-[#555] hover:text-text-label text-sm cursor-pointer px-0.5 leading-none"
                title="Reset to default"
              >
                ↺
              </button>
            )}
            <select
              value={display.fontFamily}
              onChange={(e) => onUpdateDisplay('fontFamily', e.target.value)}
              className="bg-bg-input border border-border rounded text-text-heading text-[11px] px-1.5 py-[3px] outline-none cursor-pointer"
              style={{ fontFamily: display.fontFamily }}
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f} value={f} style={{ fontFamily: f }}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          {/* Font size */}
          <div className="px-2 py-1 flex items-center gap-2">
            <span className="text-xs text-text-label flex-1">Size</span>
            {display.fontSize !== DEFAULT_DISPLAY.fontSize && (
              <button
                onClick={() => onResetDisplay('fontSize')}
                className="bg-transparent border-none text-[#555] hover:text-text-label text-sm cursor-pointer px-0.5 leading-none"
                title="Reset to default"
              >
                ↺
              </button>
            )}
            <div className="flex items-center gap-1">
              <button
                onClick={() => onUpdateDisplay('fontSize', Math.max(8, display.fontSize - 1))}
                className="w-[22px] h-[22px] bg-bg-input border border-border rounded text-text-label text-sm cursor-pointer flex items-center justify-center leading-none p-0"
              >
                −
              </button>
              <span className="text-xs font-mono text-text-heading min-w-[28px] text-center">
                {display.fontSize}px
              </span>
              <button
                onClick={() => onUpdateDisplay('fontSize', Math.min(28, display.fontSize + 1))}
                className="w-[22px] h-[22px] bg-bg-input border border-border rounded text-text-label text-sm cursor-pointer flex items-center justify-center leading-none p-0"
              >
                +
              </button>
            </div>
          </div>

          {/* Word wrap column */}
          <div className="px-2 py-1 flex items-center gap-2">
            <span
              className="text-xs text-text-label flex-1"
              title="Break long lines between words at this many characters, instead of letting them run to the edge of the game screen. Off: lines run to the edge."
            >
              Wrap At
            </span>
            {display.wrapColumn !== DEFAULT_DISPLAY.wrapColumn && (
              <button
                onClick={() => onResetDisplay('wrapColumn')}
                className="bg-transparent border-none text-[#555] hover:text-text-label text-sm cursor-pointer px-0.5 leading-none"
                title="Reset to default (off)"
              >
                ↺
              </button>
            )}
            <div className="flex items-center gap-1">
              <button
                onClick={() => onUpdateDisplay('wrapColumn', nextWrapStep(display.wrapColumn, -1))}
                className="w-[22px] h-[22px] bg-bg-input border border-border rounded text-text-label text-sm cursor-pointer flex items-center justify-center leading-none p-0"
              >
                −
              </button>
              <span className="text-xs font-mono text-text-heading min-w-[28px] text-center">
                {display.wrapColumn > 0 ? display.wrapColumn : 'Off'}
              </span>
              <button
                onClick={() => onUpdateDisplay('wrapColumn', nextWrapStep(display.wrapColumn, 1))}
                className="w-[22px] h-[22px] bg-bg-input border border-border rounded text-text-label text-sm cursor-pointer flex items-center justify-center leading-none p-0"
              >
                +
              </button>
            </div>
          </div>

          {/* Panel font size */}
          <div className="px-2 py-1 flex items-center gap-2">
            <span className="text-xs text-text-label flex-1">Panel Font</span>
            {panelFontSize !== 11 && (
              <button
                onClick={() => updatePanelFontSize(11)}
                className="bg-transparent border-none text-[#555] hover:text-text-label text-sm cursor-pointer px-0.5 leading-none"
                title="Reset to default (11px)"
              >
                ↺
              </button>
            )}
            <div className="flex items-center gap-1">
              <button
                onClick={() => updatePanelFontSize(Math.max(8, panelFontSize - 1))}
                className="w-[22px] h-[22px] bg-bg-input border border-border rounded text-text-label text-sm cursor-pointer flex items-center justify-center leading-none p-0"
              >
                −
              </button>
              <span className="text-xs font-mono text-text-heading min-w-[28px] text-center">
                {panelFontSize}px
              </span>
              <button
                onClick={() => updatePanelFontSize(Math.min(18, panelFontSize + 1))}
                className="w-[22px] h-[22px] bg-bg-input border border-border rounded text-text-label text-sm cursor-pointer flex items-center justify-center leading-none p-0"
              >
                +
              </button>
            </div>
          </div>

          {/* Where pinned panels go */}
          <div className="px-2 py-1 flex items-center gap-2">
            <span
              className="text-xs text-text-label flex-1"
              title="Where pinned panels go. Auto puts them beside the game screen, or above and below it when the window is taller than it is wide (a monitor turned on its side). Top/Right puts the left side's panels in a row on top and keeps the right side's in a column."
            >
              Pinned Panels
            </span>
            <div className="flex items-center gap-0.5">
              {DOCK_LAYOUT_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => updateDockLayout(o.value)}
                  title={o.title}
                  className={cn(
                    'text-[10px] font-mono px-1.5 py-0.5 rounded border cursor-pointer transition-colors',
                    dockLayout === o.value
                      ? 'text-cyan border-cyan/40 bg-cyan/10'
                      : 'text-text-dim border-border-dim hover:border-cyan/30'
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Prompt character */}
          <div className="px-2 py-1 flex items-center gap-2">
            <span className="text-xs text-text-label flex-1">Prompt</span>
            {display.promptChar !== DEFAULT_DISPLAY.promptChar && (
              <button
                onClick={() => onResetDisplay('promptChar')}
                className="bg-transparent border-none text-[#555] hover:text-text-label text-sm cursor-pointer px-0.5 leading-none"
                title="Reset to default"
              >
                ↺
              </button>
            )}
            <input
              type="text"
              value={display.promptChar}
              onChange={(e) => onUpdateDisplay('promptChar', e.target.value.slice(0, 4))}
              spellCheck={false}
              maxLength={4}
              className="w-[48px] bg-bg-input border border-border rounded text-text-heading text-[11px] font-mono px-1.5 py-[3px] outline-none text-center"
            />
          </div>

          {/* Prompt color */}
          <div className="px-2 py-1 flex items-center gap-2">
            <span className="text-xs text-text-label flex-1">Prompt Color</span>
            {display.promptColor !== DEFAULT_DISPLAY.promptColor && (
              <button
                onClick={() => onResetDisplay('promptColor')}
                className="bg-transparent border-none text-[#555] hover:text-text-label text-sm cursor-pointer px-0.5 leading-none"
                title="Reset to default"
              >
                ↺
              </button>
            )}
            <div
              className="w-6 h-6 rounded border border-[#444] shrink-0 cursor-pointer"
              style={{ background: display.promptColor }}
              onClick={() =>
                setExpandedKey((prev) =>
                  prev === ('promptColor' as ThemeColorKey)
                    ? null
                    : ('promptColor' as ThemeColorKey)
                )
              }
            />
          </div>
          <div
            className={cn(
              'overflow-hidden transition-[max-height,opacity] ease-in-out',
              expandedKey === ('promptColor' as ThemeColorKey)
                ? 'max-h-[220px] opacity-100 duration-250'
                : 'max-h-0 opacity-0 duration-200'
            )}
          >
            <div className="px-4 pb-3 pt-2 flex flex-col items-center gap-2">
              <HexColorPicker
                color={display.promptColor}
                onChange={(c) => onUpdateDisplay('promptColor', c)}
                style={{ width: '100%', height: '140px' }}
              />
            </div>
          </div>
        </div>

        <div className="mb-4">
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555] mb-1.5 px-2">
            Base
          </div>
          {base.map((m) => (
            <ColorSwatch
              key={m.key}
              colorKey={m.key}
              label={m.label}
              value={theme[m.key]}
              expanded={expandedKey === m.key}
              onChange={onUpdateColor}
              onReset={onResetColor}
              onToggle={toggleExpanded}
            />
          ))}
        </div>

        <div className="mb-4">
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555] mb-1.5 px-2">
            Normal
          </div>
          {normal.map((m) => (
            <ColorSwatch
              key={m.key}
              colorKey={m.key}
              label={m.label}
              value={theme[m.key]}
              expanded={expandedKey === m.key}
              onChange={onUpdateColor}
              onReset={onResetColor}
              onToggle={toggleExpanded}
            />
          ))}
        </div>

        <div className="mb-4">
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#555] mb-1.5 px-2">
            Bright
          </div>
          {bright.map((m) => (
            <ColorSwatch
              key={m.key}
              colorKey={m.key}
              label={m.label}
              value={theme[m.key]}
              expanded={expandedKey === m.key}
              onChange={onUpdateColor}
              onReset={onResetColor}
              onToggle={toggleExpanded}
            />
          ))}
        </div>
      </div>

      {/* Footer */}
      <div className="px-3 py-2.5 border-t border-border-subtle">
        <button
          onClick={onReset}
          className="w-full py-1.5 bg-bg-secondary border border-border-faint rounded text-text-muted text-xs cursor-pointer"
        >
          Reset to Defaults
        </button>
      </div>
    </div>
  );
}
