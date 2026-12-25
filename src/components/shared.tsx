import { forwardRef, useState, useEffect, useCallback } from 'react';
import { cn } from '../lib/cn';

/* ── Accent color mappings ──────────────────────────────────── */

const FOCUS_COLORS = {
  cyan: 'focus:border-cyan/40',
  red: 'focus:border-red/40',
  purple: 'focus:border-[#a78bfa]/40',
  pink: 'focus:border-[#ff79c6]/40',
  green: 'focus:border-[#4ade80]/40',
  orange: 'focus:border-[#f97316]/40',
} as const;

const BTN_ACCENT = {
  cyan: 'bg-cyan/15 border-cyan/30 text-cyan hover:bg-cyan/25',
  red: 'bg-red/15 border-red/30 text-red hover:bg-red/25',
  purple: 'bg-[#a78bfa]/10 border-[#a78bfa]/40 text-[#a78bfa] hover:bg-[#a78bfa]/20',
  pink: 'bg-[#ff79c6]/10 border-[#ff79c6]/40 text-[#ff79c6] hover:bg-[#ff79c6]/20',
  green: 'bg-[#4ade80]/10 border-[#4ade80]/40 text-[#4ade80] hover:bg-[#4ade80]/20',
  orange: 'bg-[#f97316]/10 border-[#f97316]/40 text-[#f97316] hover:bg-[#f97316]/20',
} as const;

const SIZE_CLASSES = {
  sm: 'text-[10px] px-1.5 py-0.5',
  md: 'text-[11px] px-2 py-1',
  lg: 'text-[12px] px-2 py-1',
} as const;

type Accent = keyof typeof FOCUS_COLORS;
type Size = keyof typeof SIZE_CLASSES;

/* ── MudInput ───────────────────────────────────────────────── */

interface MudInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  accent?: Accent;
  size?: Size;
}

export const MudInput = forwardRef<HTMLInputElement, MudInputProps>(
  ({ accent = 'cyan', size = 'md', className, ...props }, ref) => (
    <input
      ref={ref}
      type="text"
      spellCheck={false}
      autoComplete="off"
      className={`font-mono bg-bg-input border border-border-dim rounded text-text-primary placeholder:text-text-dim focus:outline-none transition-colors duration-150 ${SIZE_CLASSES[size]} ${FOCUS_COLORS[accent]} ${className ?? ''}`}
      {...props}
    />
  )
);
MudInput.displayName = 'MudInput';

/* ── MudTextarea ────────────────────────────────────────────── */

interface MudTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  accent?: Accent;
  size?: Size;
}

export const MudTextarea = forwardRef<HTMLTextAreaElement, MudTextareaProps>(
  ({ accent = 'cyan', size = 'md', className, ...props }, ref) => (
    <textarea
      ref={ref}
      spellCheck={false}
      autoComplete="off"
      className={`font-mono bg-bg-input border border-border-dim rounded text-text-primary placeholder:text-text-dim focus:outline-none transition-colors duration-150 resize-y ${SIZE_CLASSES[size]} ${FOCUS_COLORS[accent]} ${className ?? ''}`}
      {...props}
    />
  )
);
MudTextarea.displayName = 'MudTextarea';

/* ── MudButton ──────────────────────────────────────────────── */

interface MudButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  accent?: Accent;
  variant?: 'accent' | 'ghost';
  size?: Size;
}

export const MudButton = forwardRef<HTMLButtonElement, MudButtonProps>(
  ({ accent = 'cyan', variant = 'accent', size = 'md', className, ...props }, ref) => {
    const base =
      'font-mono font-semibold rounded border cursor-pointer transition-colors duration-150 disabled:opacity-25 disabled:cursor-default';

    const variantClass =
      variant === 'accent'
        ? BTN_ACCENT[accent]
        : 'border-border-dim text-text-dim hover:text-text-label';

    return (
      <button
        ref={ref}
        className={`${base} ${SIZE_CLASSES[size]} ${variantClass} ${className ?? ''}`}
        {...props}
      />
    );
  }
);
MudButton.displayName = 'MudButton';

/* ── MudNumberInput ────────────────────────────────────────── */

interface MudNumberInputProps {
  accent?: Accent;
  size?: Size;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Parse function — defaults to parseInt. Use parseFloat for decimal inputs. */
  parse?: (v: string) => number;
  className?: string;
  disabled?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  /** Tell of a valid number as it is typed, not only when the field is left */
  live?: boolean;
}

/**
 * Number input that stores a local string so the user can freely clear &
 * retype. The clamped numeric value is committed on blur.
 */
export const MudNumberInput = forwardRef<HTMLInputElement, MudNumberInputProps>(
  (
    {
      accent = 'cyan',
      size = 'md',
      value,
      onChange,
      min,
      max,
      step,
      parse,
      className,
      disabled,
      onKeyDown,
      live = false,
    },
    ref
  ) => {
    const parseFn = parse ?? parseInt;
    const [text, setText] = useState(String(value));

    // Sync from parent when the external value changes
    useEffect(() => {
      setText((prev) => {
        const parsed = parseFn(prev);
        // Only overwrite if the external value actually differs from what we have
        if (!isNaN(parsed) && parsed === value) return prev;
        return String(value);
      });
    }, [value, parseFn]);

    const commit = useCallback(() => {
      const parsed = parseFn(text);
      if (isNaN(parsed)) {
        // Revert to current value
        setText(String(value));
        return;
      }
      let clamped = parsed;
      if (min != null) clamped = Math.max(min, clamped);
      if (max != null) clamped = Math.min(max, clamped);
      setText(String(clamped));
      onChange(clamped);
    }, [text, value, onChange, min, max, parseFn]);

    return (
      <input
        ref={ref}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const typed = parseFn(e.target.value);
          const inside = typed >= (min ?? -Infinity) && typed <= (max ?? Infinity);
          if (live && inside) onChange(typed);
        }}
        onBlur={commit}
        // Typing replaces what is there (once the click has put its cursor)
        onFocus={(e) => {
          const field = e.target;
          setTimeout(() => document.activeElement === field && field.select());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          // (Only what was typed goes, not the panel too)
          if (e.key === 'Escape' && text !== String(value)) {
            e.preventDefault();
            setText(String(value));
          }
          onKeyDown?.(e);
        }}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        className={`font-mono bg-bg-input border border-border-dim rounded text-text-primary placeholder:text-text-dim focus:outline-none transition-colors duration-150 ${SIZE_CLASSES[size]} ${FOCUS_COLORS[accent]} ${className ?? ''}`}
      />
    );
  }
);
MudNumberInput.displayName = 'MudNumberInput';

/* ── ToggleSwitch ──────────────────────────────────────────── */

export function ToggleSwitch({
  checked,
  onChange,
  disabled,
  accent = '#bd93f9',
  small = false,
  title,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  accent?: string;
  small?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      role="switch"
      aria-checked={checked}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={cn(
        small ? 'w-[24px] h-[13px]' : 'w-[32px] h-[16px]',
        'relative rounded-full border transition-colors duration-200 cursor-pointer shrink-0',
        // (Easier to hit than it is large)
        small && 'before:absolute before:-inset-[6px] before:content-[""]',
        disabled && (small ? 'opacity-40 cursor-default' : 'opacity-30 cursor-default')
      )}
      style={{
        background: checked ? `${accent}25` : small ? '#262422' : '#1a1a1a',
        borderColor: checked ? `${accent}60` : small ? '#5a5650' : '#444',
      }}
    >
      <span
        className={cn(
          'absolute rounded-full transition-all duration-200',
          small ? 'top-[1px] w-[9px] h-[9px]' : 'top-[2px] w-[10px] h-[10px]'
        )}
        style={{
          left: small ? (checked ? '12px' : '1px') : checked ? '18px' : '3px',
          background: checked ? accent : small ? '#a09a90' : '#666',
          boxShadow: checked ? `0 0 6px ${accent}40` : 'none',
        }}
      />
    </button>
  );
}

/* ── ColorPicker ─────────────────────────────────────────────── */

export interface ColorPreset {
  hex: string;
  label: string;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { hex: '#50fa7b', label: 'Green' },
  { hex: '#ff5555', label: 'Red' },
  { hex: '#8be9fd', label: 'Cyan' },
  { hex: '#ffb86c', label: 'Orange' },
  { hex: '#ff79c6', label: 'Pink' },
  { hex: '#bd93f9', label: 'Purple' },
  { hex: '#f1fa8c', label: 'Yellow' },
  { hex: '#6272a4', label: 'Slate' },
];

/** A row of preset color dots, then a rainbow dot that opens the system color
 *  dialog for any other color (it shows that color once one is picked). */
export function ColorPicker({
  value,
  onChange,
  presets = COLOR_PRESETS,
}: {
  value: string;
  onChange: (hex: string) => void;
  presets?: ColorPreset[];
}) {
  const isCustom = !presets.some((c) => c.hex === value);

  return (
    <div className="flex gap-1 items-center">
      {presets.map((c) => (
        <button
          key={c.hex}
          onClick={() => onChange(c.hex)}
          title={c.label}
          className="w-[18px] h-[18px] rounded-full cursor-pointer transition-all duration-100 hover:scale-125"
          style={{
            backgroundColor: c.hex,
            boxShadow:
              value === c.hex
                ? `0 0 0 2px #0d0d0d, 0 0 0 3.5px ${c.hex}, 0 0 8px ${c.hex}55`
                : `inset 0 0 0 1px rgba(0,0,0,0.3)`,
          }}
        />
      ))}
      <label
        title="Custom color"
        className="relative w-[18px] h-[18px] rounded-full cursor-pointer transition-all duration-100 hover:scale-125 flex items-center justify-center"
        style={{
          background: isCustom
            ? value
            : 'conic-gradient(#ff5555, #f1fa8c, #50fa7b, #8be9fd, #bd93f9, #ff79c6, #ff5555)',
          boxShadow: isCustom
            ? `0 0 0 2px #0d0d0d, 0 0 0 3.5px ${value}, 0 0 8px ${value}55`
            : 'inset 0 0 0 1px rgba(0,0,0,0.3)',
        }}
      >
        <input
          type="color"
          // (The system's color dialog is white otherwise)
          style={{ colorScheme: 'dark' }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </label>
    </div>
  );
}
