/** What the pages of the Settings panel are made of. In a search every part looks for itself. */

import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { PAGE_NAMES, type SettingsPage } from '../lib/settingsWords';
import { fieldClass, Found, LINE, SmallSwitch, TONE } from './AutomationParts';
import { MudNumberInput } from './shared';

interface Search {
  /** Lower case; empty: not searching */
  words: readonly string[];
  open: (page: SettingsPage) => void;
}
export const SettingsSearch = createContext<Search>({ words: [], open: () => {} });
const PageContext = createContext<SettingsPage | null>(null);

/** A page; in a search only its parts that match, under its name */
export function Page({ id, children }: { id: SettingsPage; children: ReactNode }) {
  const { words, open } = useContext(SettingsSearch);
  if (words.length === 0)
    return (
      <PageContext.Provider value={id}>
        <div className="flex flex-col gap-2.5 px-3 py-3">{children}</div>
      </PageContext.Provider>
    );
  return (
    <PageContext.Provider value={id}>
      <div
        className={cn(
          'hidden has-[[data-part]]:flex flex-col gap-2.5 px-3 pt-2 pb-3 border-b',
          LINE
        )}
      >
        <button
          type="button"
          onClick={() => open(id)}
          title="Open this page"
          className={cn('self-start text-[12px] cursor-pointer hover:underline', TONE.dim)}
        >
          <Marked text={PAGE_NAMES[id]} />
        </button>
        {children}
      </div>
    </PageContext.Provider>
  );
}

/** A text with each word that was searched for in yellow */
export function Marked({ text }: { text: string }) {
  const { words } = useContext(SettingsSearch);
  const hit = words.find((w) => text.toLowerCase().includes(w));
  return hit ? <Found text={text} search={hit} /> : <>{text}</>;
}

/** Something that is found as a whole, by `words` and its page's name */
export function Part({
  words: own,
  className,
  children,
}: {
  words: string;
  className?: string;
  children: ReactNode;
}) {
  const { words } = useContext(SettingsSearch);
  const page = useContext(PageContext);
  if (words.length > 0) {
    const text = `${page ? PAGE_NAMES[page] : ''} ${own}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) return null;
  }
  return (
    <div data-part className={className}>
      {children}
    </div>
  );
}

/** Not in a search: headings and what only explains a page */
export function OnPage({ children }: { children: ReactNode }) {
  return useContext(SettingsSearch).words.length > 0 ? null : <>{children}</>;
}

export const Heading = ({ children, side }: { children: ReactNode; side?: ReactNode }) => (
  <div className="flex items-baseline">
    <span className={cn('flex-1 text-[12px] font-semibold', TONE.mid)}>{children}</span>
    {side}
  </div>
);

export const Hint = ({
  children,
  tone = 'dim',
}: {
  children: ReactNode;
  tone?: keyof typeof TONE;
}) => <div className={cn('text-[12px] leading-[17px] break-words', TONE[tone])}>{children}</div>;

/** One setting: what it is, what sets it, and a remark */
export function Setting({
  label,
  note,
  also = '',
  off = false,
  below,
  children,
}: {
  label: string;
  note?: string;
  /** Other words somebody may look for it by */
  also?: string;
  /** Has no effect as things are set */
  off?: boolean;
  /** Under it: what it asks, or a picker */
  below?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Part words={`${label} ${note ?? ''} ${also}`}>
      <div className="flex items-center gap-2 min-h-6">
        <span className={cn('flex-1 min-w-0 text-[12.5px]', off ? TONE.off : TONE.text)}>
          <Marked text={label} />
        </span>
        <span className="flex items-center gap-2 shrink-0">{children}</span>
      </div>
      {note && (
        <Hint>
          <Marked text={note} />
        </Hint>
      )}
      {below}
    </Part>
  );
}

export function SwitchSetting({
  checked,
  onChange,
  ...rest
}: {
  label: string;
  note?: string;
  also?: string;
  off?: boolean;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Setting {...rest}>
      <SmallSwitch title={rest.label} checked={checked} disabled={rest.off} onChange={onChange} />
    </Setting>
  );
}

/** Set when the field is left or with Enter, not while typing: "5" on the way to
 *  "50000" would throw away the chat history */
export function NumberField({
  label,
  width = 46,
  ...rest
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  parse?: (text: string) => number;
  width?: number;
  disabled?: boolean;
}) {
  return (
    <span style={{ width }} className="flex" title={`${label}: ${rest.min} to ${rest.max}`}>
      <MudNumberInput
        {...rest}
        size="sm"
        className={cn(fieldClass, 'w-full h-6 text-center')}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.select()}
      />
    </span>
  );
}

/** − 14 + */
export function Stepper({
  label,
  value,
  onLess,
  onMore,
}: {
  label: string;
  value: ReactNode;
  /** Null: this is the end */
  onLess: (() => void) | null;
  onMore: (() => void) | null;
}) {
  const side = (sign: string, does: string, go: (() => void) | null) => (
    <button
      type="button"
      aria-label={`${label}: ${does}`}
      title={does}
      disabled={!go}
      onClick={() => go?.()}
      className={cn(
        'w-6 h-full text-[13px] leading-none cursor-pointer hover:bg-white/5 disabled:opacity-40 disabled:cursor-default',
        TONE.mid
      )}
    >
      {sign}
    </button>
  );
  return (
    <span className="inline-flex h-6 rounded border border-[#4a443e] overflow-hidden">
      {side('−', 'less', onLess)}
      <span
        className={cn(
          'min-w-[34px] px-1.5 flex items-center justify-center bg-[#3a3530] text-[12px]',
          TONE.text
        )}
      >
        {value}
      </span>
      {side('+', 'more', onMore)}
    </span>
  );
}

/** Back to how DartForge came. Keeps its room, so nothing moves when it shows */
export function AsItWas({
  shown,
  title,
  onClick,
}: {
  shown: boolean;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={`As it came: ${title}`}
      aria-label={`As it came: ${title}`}
      onClick={onClick}
      className={cn(
        'w-4 text-[14px] leading-none cursor-pointer hover:text-white',
        TONE.dim,
        !shown && 'invisible'
      )}
    >
      ↺
    </button>
  );
}
