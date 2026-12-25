/** The pieces the Aliases, Triggers and Timers panels are made of */

import { forwardRef, useLayoutEffect, useRef, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import type { AutoKind } from '../lib/automationItems';
import { cutAtMatches } from '../lib/automationList';
import { ChevronDownIcon, ChevronRightIcon } from './icons';
import { MudTextarea, ToggleSwitch } from './shared';

export const KIND_WORDS: Record<
  AutoKind,
  { panel: 'aliases' | 'triggers' | 'timers'; many: string; one: string }
> = {
  alias: { panel: 'aliases', many: 'Aliases', one: 'alias' },
  trigger: { panel: 'triggers', many: 'Triggers', one: 'trigger' },
  timer: { panel: 'timers', many: 'Timers', one: 'timer' },
};
export const KINDS: readonly AutoKind[] = ['alias', 'trigger', 'timer'];

/** Grays that stay readable on the panel's near-black, and what few colors there are */
export const TONE = {
  text: 'text-[#e8e2d8]',
  mid: 'text-[#b5aea4]',
  dim: 'text-[#8f887e]',
  off: 'text-[#8a847a]',
  own: 'text-[#c9a15a]',
  warn: 'text-[#f5b041]',
  bad: 'text-[#ff7b72]',
  good: 'text-[#6fcf8b]',
} as const;
export const LINE = 'border-[#2a2724]';
export const ON_COLOR = '#46a865';

/** A text field, over the shared ones' own look */
export const fieldClass =
  'bg-[#141414]! border-[#4a443e]! text-[#e8e2d8]! text-[11.5px]! placeholder:text-[#8a847a]! focus:border-[#8f887e]! disabled:opacity-50';
export const selectClass = cn(
  fieldClass,
  'h-6 rounded border px-1.5 text-[12px]! cursor-pointer focus:outline-none min-w-0'
);
export const chipClass =
  'h-[22px] shrink-0 flex items-center px-2 rounded border border-[#4a443e] font-sans text-[12px] text-[#e8e2d8] hover:bg-white/5 cursor-pointer disabled:opacity-50 disabled:cursor-default transition-colors';
export const headIconClass =
  'shrink-0 flex items-center justify-center w-[22px] h-[22px] rounded text-[#8f887e] hover:text-[#e8e2d8] hover:bg-white/5 cursor-pointer transition-colors focus-visible:outline-1 focus-visible:outline-[#8f887e]';

/** The panel's title line */
export function Bar({ children }: { children: ReactNode }) {
  return (
    <div className={cn('flex items-center gap-0.5 h-10 shrink-0 pl-3 pr-2 border-b', LINE)}>
      {children}
    </div>
  );
}

/** What was searched for, in a text */
export const FOUND_COLOR = '#e0bf6a';

export function Found({ text, search }: { text: string; search: string }) {
  return (
    <>
      {cutAtMatches(text, search).map((part, n) =>
        n % 2 ? (
          <span key={n} style={{ color: FOUND_COLOR }}>
            {part}
          </span>
        ) : (
          part
        )
      )}
    </>
  );
}

/** One's own switch: a dot, filled when it is on */
export function Dot({
  on,
  title,
  onClick,
}: {
  on: boolean;
  title: string;
  onClick: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={title}
      title={title}
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      className="group/dot shrink-0 self-stretch w-[18px] -mx-0.5 flex items-center justify-center cursor-pointer"
    >
      <i
        className={cn(
          'w-2 h-2 rounded-full box-border group-hover/dot:outline-2 outline-offset-1 outline-white/25',
          on ? 'bg-[#46a865]' : 'border-[1.5px] border-[#8a847a]'
        )}
      />
    </button>
  );
}

export function SmallSwitch(props: {
  checked: boolean;
  onChange: (on: boolean) => void;
  title?: string;
  disabled?: boolean;
}) {
  return <ToggleSwitch small accent={ON_COLOR} {...props} />;
}

/** One of a few, all in sight */
export function Pick<V extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: V; label: string; title?: string; disabled?: boolean }[];
  value: V;
  onChange: (value: V) => void;
  label: string;
}) {
  return (
    <span
      role="radiogroup"
      aria-label={label}
      className="inline-flex h-6 rounded border border-[#4a443e] overflow-hidden"
    >
      {options.map((o, n) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          disabled={o.disabled}
          onClick={() => o.value !== value && onChange(o.value)}
          className={cn(
            'px-2.5 text-[12px] cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-default',
            n > 0 && 'border-l border-[#4a443e]',
            o.value === value ? 'bg-[#3a3530] text-[#e8e2d8]' : 'text-[#b5aea4] hover:bg-white/5'
          )}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** A line of an editor: what it is, and the field */
export function Field({
  label,
  top = false,
  children,
}: {
  label: string;
  /** Beside its first line, for a tall field */
  top?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex gap-2', top ? 'items-start' : 'items-center')}>
      <span className={cn('w-[72px] shrink-0 text-[12px]', TONE.dim, top && 'pt-1')}>{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

/** A remark under a field */
export function Note({
  tone = 'dim',
  children,
}: {
  tone?: keyof typeof TONE;
  children: ReactNode;
}) {
  return (
    <div className={cn('text-[12px] leading-[17px] pl-20 -mt-1 break-words', TONE[tone])}>
      {children}
    </div>
  );
}

/** A part of an editor that says what is in it while folded */
export function Fold({
  label,
  says,
  open,
  onToggle,
  children,
}: {
  label: string;
  says: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className={cn('border-t pt-2', LINE)}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex items-center w-full text-left text-[12px] cursor-pointer hover:brightness-125"
      >
        <span className={cn('w-[13px] shrink-0', TONE.dim)}>
          {open ? <ChevronDownIcon size={9} /> : <ChevronRightIcon size={9} />}
        </span>
        <span className={cn('min-w-[67px] pr-2 shrink-0 whitespace-nowrap', TONE.text)}>
          {label}
        </span>
        {!open && <span className={cn('truncate', TONE.mid)}>{says}</span>}
      </button>
      {open && <div className="flex flex-col gap-2 mt-2">{children}</div>}
    </div>
  );
}

/** Grows with what is typed, between `min` and `max` lines */
export const GrowingText = forwardRef<
  HTMLTextAreaElement,
  Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & {
    value: string;
    min?: number;
    max?: number;
  }
>(({ value, min = 1, max = 12, className, ...props }, ref) => {
  const own = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = own.current;
    if (!el) return;
    el.style.height = '0';
    const line = 17;
    const wanted = el.scrollHeight - 6;
    el.style.height = `${Math.min(Math.max(wanted, min * line), max * line) + 8}px`;
  }, [value, min, max]);
  return (
    <MudTextarea
      ref={(el) => {
        own.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      value={value}
      className={cn(
        fieldClass,
        'block w-full leading-[17px] py-[3px]! resize-none! break-words',
        className
      )}
      {...props}
    />
  );
});
GrowingText.displayName = 'GrowingText';

export function FootButton({
  go = false,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { go?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'h-[25px] px-3.5 rounded border text-[12px] cursor-pointer transition-colors shrink-0',
        'disabled:cursor-default',
        go
          ? 'bg-[#d6cfc4] border-[#d6cfc4] text-[#141414] font-semibold hover:bg-white disabled:bg-transparent disabled:border-[#4a443e] disabled:text-[#8a847a] disabled:font-normal'
          : 'border-[#4a443e] text-[#e8e2d8] hover:bg-white/5'
      )}
      {...props}
    >
      {children}
    </button>
  );
}
