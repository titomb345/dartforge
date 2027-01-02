/** Small things more than one view uses */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CONFIRM_GUARD_MS } from '../components/ConfirmDeleteButton';
import { SearchIcon, XIcon } from '../components/icons';
import { cn } from '../lib/cn';

/** One of a row of choices */
export function Choice({
  on,
  narrow = false,
  onClick,
  children,
}: {
  on: boolean;
  /** One of many in a row */
  narrow?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'shrink-0 h-9 rounded-md text-[12.5px] whitespace-nowrap',
        narrow ? 'px-2' : 'px-2.5',
        on ? 'bg-[#262626] text-white font-semibold' : 'text-text-label'
      )}
    >
      {children}
    </button>
  );
}

export function IconTap({
  label,
  onClick,
  children,
  className,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'w-10 h-10 shrink-0 grid place-items-center text-[#999] active:text-white',
        className
      )}
    >
      {children}
    </button>
  );
}

/** A search field over the row it was opened from */
export function SearchField({
  text,
  onText,
  onClose,
  onEnter,
  focused = true,
  placeholder,
}: {
  text: string;
  onText: (text: string) => void;
  onClose: () => void;
  /** Left out: Enter puts the keyboard away */
  onEnter?: () => void;
  /** Typed in right away */
  focused?: boolean;
  placeholder: string;
}) {
  return (
    <div className="flex-1 min-w-0 flex items-center gap-2 pl-2.5">
      <span className="text-[#999]">
        <SearchIcon size={15} />
      </span>
      <input
        autoFocus={focused}
        value={text}
        placeholder={placeholder}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (onEnter ?? (() => e.currentTarget.blur()))();
          else if (e.key === 'Escape') onClose();
        }}
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        className="flex-1 min-w-0 h-10 bg-transparent outline-none text-text-primary placeholder:text-[#666]"
      />
      <IconTap label="Close the search" onClick={onClose}>
        <XIcon size={15} />
      </IconTap>
    </div>
  );
}

/** A button with words; one that takes something away (`sure`) asks first */
export function TextButton({
  onClick,
  sure,
  tone = 'plain',
  disabled,
  children,
}: {
  onClick: () => void;
  /** What it says when it asks */
  sure?: string;
  tone?: 'plain' | 'good' | 'bad';
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const [askedAt, setAskedAt] = useState(0);
  useEffect(() => {
    if (!askedAt) return;
    const timer = setTimeout(() => setAskedAt(0), 4000);
    return () => clearTimeout(timer);
  }, [askedAt]);
  return (
    <button
      disabled={disabled}
      onBlur={() => setAskedAt(0)}
      onClick={() => {
        if (sure && !askedAt) return setAskedAt(Date.now());
        // (The second tap of a double tap is no answer)
        if (sure && Date.now() - askedAt < CONFIRM_GUARD_MS) return;
        setAskedAt(0);
        onClick();
      }}
      className={cn(
        'ph-key h-10 px-4 text-[13px] whitespace-nowrap shrink-0',
        askedAt || tone === 'bad' ? 'text-[#f08a80]' : tone === 'good' && 'text-green',
        disabled && 'opacity-40'
      )}
    >
      {askedAt ? sure : children}
    </button>
  );
}

/**
 * A list that stays at its newest line, at the bottom, until the player
 * scrolls up in it. `key` is what makes it a new list.
 */
export function useAtBottom(content: unknown, key: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const at = useRef(true);
  useLayoutEffect(() => {
    at.current = true;
  }, [key]);
  useLayoutEffect(() => {
    if (ref.current && at.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [content, key]);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    let byUserUntil = 0;
    const byUser = () => (byUserUntil = Date.now() + 1200);
    const scrolled = () => {
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 30) at.current = true;
      else if (Date.now() < byUserUntil) {
        byUser();
        at.current = false;
      }
    };
    const resized = new ResizeObserver(() => {
      if (at.current) box.scrollTop = box.scrollHeight;
    });
    const events = ['touchstart', 'touchmove', 'wheel', 'mousedown'];
    events.forEach((event) => box.addEventListener(event, byUser, { passive: true }));
    box.addEventListener('scroll', scrolled);
    resized.observe(box);
    return () => {
      events.forEach((event) => box.removeEventListener(event, byUser));
      box.removeEventListener('scroll', scrolled);
      resized.disconnect();
    };
  }, []);
  return ref;
}

/** The phone's own Back does what the page's own way out does while this is
 *  open: it would leave the page, and what was half typed with it */
export function usePhoneBack(back: () => void) {
  const now = useRef(back);
  now.current = back;
  useEffect(() => {
    const step = () => history.pushState({ dfBack: true }, '');
    const onPop = () => {
      step();
      now.current();
    };
    step();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (history.state?.dfBack) history.back();
    };
  }, []);
}

export const MapOnItsWay = () => (
  <p className="p-4 text-[12px] text-text-dim text-center">Getting the map…</p>
);

/** The same, for a part that is only there at times */
export function PhoneBack({ onBack }: { onBack: () => void }) {
  usePhoneBack(onBack);
  return null;
}
