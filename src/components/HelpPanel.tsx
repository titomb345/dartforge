/**
 * The Guide: what is new first, then all of it by section, and a search that
 * takes a question. Its texts are in lib/helpContent.ts
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { useSpotlight } from '../contexts/SpotlightContext';
import { cn } from '../lib/cn';
import {
  ALL_ITEMS,
  around,
  cutAtWords,
  gist,
  guideWords,
  paragraphs,
  searchGuide,
} from '../lib/guideSearch';
import {
  HELP_CATEGORIES,
  NEW_IN,
  NEW_ITEMS,
  QUICK_TOUR_STEPS,
  type HelpItem,
} from '../lib/helpContent';
import { LinkButton } from './AutomationBody';
import { Bar, chipClass, fieldClass, headIconClass, LINE, TONE } from './AutomationParts';
import { ArrowLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from './icons';
import { MudInput } from './shared';

/** A slide-out needs this long to be gone */
const CLOSING_MS = 350;

const elementFor = (helpId: string) => document.querySelector(`[data-help-id~="${helpId}"]`);

/** What to point at: a thing in a closed panel is behind the button that opens it */
function toPointAt(helpId: string): string | null {
  const panel = `toolbar-${helpId.split('-')[0]}`;
  const others: Record<string, string> = {
    'status-bar-gear': 'status-bar',
    'running-chips': 'quick-buttons',
  };
  return [helpId, panel, others[helpId]].find((id) => id && elementFor(id)) ?? null;
}

const Words = ({ text, words }: { text: string; words: readonly string[] }) => (
  <>
    {cutAtWords(text, words).map((part, n) =>
      n % 2 ? (
        <span key={n} className="text-[#ffff55]">
          {part}
        </span>
      ) : (
        part
      )
    )}
  </>
);

function Item({
  item,
  line,
  words = [],
  isOpen,
  onToggle,
  onShow,
  about = true,
}: {
  item: HelpItem;
  /** Said in place of its title */
  line?: string;
  words?: readonly string[];
  isOpen: boolean;
  onToggle: () => void;
  onShow: (item: HelpItem) => void;
  /** Its first words under the title while it is closed */
  about?: boolean;
}) {
  return (
    <div data-item={item.title} className={cn('border-b', LINE)}>
      <button
        type="button"
        data-line
        aria-expanded={isOpen}
        onClick={onToggle}
        className="block w-full px-3 py-[6px] text-left cursor-pointer hover:bg-white/5 focus-visible:bg-white/5 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[#8f887e]"
      >
        <span className="flex items-center gap-2">
          <span className={cn('flex-1 min-w-0 text-[12.5px]', TONE.text)}>
            <Words text={line ?? item.title} words={words} />
          </span>
          {item.kbd && (
            <span className="flex flex-wrap justify-end gap-0.5 shrink-0 max-w-[150px]">
              {item.kbd.map((k) => (
                <kbd key={k} className="help-kbd">
                  {k}
                </kbd>
              ))}
            </span>
          )}
        </span>
        {about && !isOpen && (
          <span className={cn('block truncate text-[12px] leading-[17px]', TONE.dim)}>
            <Words text={around(item.description, words)} words={words} />
          </span>
        )}
      </button>
      {isOpen && (
        <div className={cn('px-3 pb-2.5 flex flex-col gap-1.5 text-[12.5px]', TONE.mid)}>
          {paragraphs(item.description).map((text, n) => (
            <p key={n} className="leading-[18px] select-text">
              <Words text={text} words={words} />
            </p>
          ))}
          {item.helpId && (
            <button
              type="button"
              onClick={() => onShow(item)}
              className={cn(chipClass, 'self-start mt-0.5')}
            >
              Show me
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function HelpPanel() {
  const { activePanel, closePanel } = usePanelContext();
  const { hasSeenGuide, updateHasSeenGuide } = useAppSettingsContext();
  const { highlight, startTour } = useSpotlight();
  const isOpen = activePanel === 'help';
  const [section, setSection] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** The section one came back from */
  const from = useRef<string | null>(null);

  const words = useMemo(() => guideWords(search), [search]);
  const found = useMemo(() => searchGuide(search), [search]);
  const category = HELP_CATEGORIES.find((c) => c.key === section);

  const toggle = (title: string) =>
    setOpen((o) => new Set(o.has(title) ? [...o].filter((t) => t !== title) : [...o, title]));
  // The best of a search is open at once
  const look = (text: string) => {
    setSearch(text);
    const best = searchGuide(text)[0];
    setOpen(new Set(best ? [best.title] : []));
    scrollRef.current?.scrollTo?.({ top: 0 });
  };
  const goTo = (key: string | null) => {
    from.current = key ?? section;
    setSection(key);
    setOpen(new Set());
  };

  useEffect(() => {
    if (!isOpen) return;
    scrollRef.current?.scrollTo?.({ top: 0 });
    if (section !== null) return rootRef.current?.focus({ preventScroll: true });
    const line = rootRef.current?.querySelector<HTMLElement>(`[data-section="${from.current}"]`);
    from.current = null;
    if (line) line.focus();
    else searchRef.current?.focus({ preventScroll: true });
  }, [isOpen, section]);

  const tour = () => {
    updateHasSeenGuide(true);
    closePanel();
    setTimeout(() => startTour(QUICK_TOUR_STEPS), CLOSING_MS);
  };
  const show = (item: HelpItem) => {
    const id = item.helpId && toPointAt(item.helpId);
    if (!id) return;
    // (What lies under the Guide can only be seen without it)
    const at = elementFor(id)?.getBoundingClientRect();
    const mine = rootRef.current?.getBoundingClientRect();
    const covered = !!at && !!mine && at.right > mine.left && at.bottom > mine.top;
    if (covered) closePanel();
    setTimeout(() => highlight(id, gist(item.description)), covered ? CLOSING_MS : 0);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
      if (section !== null) goTo(null);
      else if (search) look('');
      else return;
      e.preventDefault();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const lines = [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-line]') ?? [])];
    const to =
      lines.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1);
    e.preventDefault();
    if (to < 0) searchRef.current?.focus();
    else lines[Math.min(to, lines.length - 1)]?.focus();
  };

  const row = (item: HelpItem, more: { line?: string; about?: boolean } = {}) => (
    <Item
      key={item.title}
      item={item}
      words={section === null ? words : []}
      isOpen={open.has(item.title)}
      onToggle={() => toggle(item.title)}
      onShow={show}
      {...more}
    />
  );
  const heading = (text: string) => (
    <div className={cn('px-3 pt-3.5 pb-0.5 text-[12px]', TONE.dim)}>{text}</div>
  );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="w-[400px] h-full bg-bg-primary border-l border-border-subtle flex flex-col overflow-hidden font-sans outline-none"
    >
      <Bar>
        {category && (
          <button
            type="button"
            title="Back to the Guide"
            aria-label="Back to the Guide"
            onClick={() => goTo(null)}
            className={cn(headIconClass, '-ml-1.5 mr-0.5')}
          >
            <ArrowLeftIcon size={13} />
          </button>
        )}
        <span className={cn('flex-1 text-[13px] font-semibold', TONE.text)}>
          {category?.title ?? 'Guide'}
        </span>
        <button
          type="button"
          title="Close (Esc)"
          aria-label="Close"
          onClick={closePanel}
          className={headIconClass}
        >
          <XIcon size={13} />
        </button>
      </Bar>
      {!category && (
        <div className="relative px-3 pt-2.5 pb-1 shrink-0">
          <span className={cn('absolute left-[21px] top-[18px] pointer-events-none', TONE.dim)}>
            <SearchIcon size={11} />
          </span>
          <MudInput
            ref={searchRef}
            aria-label="Search the Guide"
            placeholder="What do you want to do?"
            value={search}
            onChange={(e) => look(e.target.value)}
            spellCheck={false}
            className={cn(fieldClass, 'w-full h-[27px] pl-7! pr-7! font-sans! text-[12.5px]!')}
          />
          {search && (
            <button
              type="button"
              title="Clear"
              aria-label="Clear the search"
              onClick={() => {
                look('');
                searchRef.current?.focus();
              }}
              className={cn(
                'absolute right-[19px] top-[17px] cursor-pointer hover:text-white',
                TONE.dim
              )}
            >
              <XIcon size={11} />
            </button>
          )}
        </div>
      )}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pb-3">
        {category ? (
          category.items.map((item) => row(item))
        ) : words.length > 0 ? (
          found.length > 0 ? (
            found.map((item) => row(item))
          ) : (
            <div className={cn('px-3 py-3 text-[12.5px]', TONE.dim)}>
              The Guide has nothing about “{search.trim()}”.
            </div>
          )
        ) : (
          <>
            {!hasSeenGuide && (
              <div className={cn('mx-3 mt-2 p-3 rounded border', LINE)}>
                <div className={cn('text-[13px] font-semibold', TONE.own)}>
                  Welcome to DartForge
                </div>
                <p className={cn('mt-1 mb-2.5 text-[12.5px] leading-[18px]', TONE.mid)}>
                  A short tour shows you where things are. Or look around by yourself: this Guide is
                  in the DartForge menu at the top.
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={tour} className={chipClass}>
                    Take the tour
                  </button>
                  <button
                    type="button"
                    onClick={() => updateHasSeenGuide(true)}
                    className={cn('px-1.5 text-[12px] cursor-pointer hover:text-white', TONE.dim)}
                  >
                    No thanks
                  </button>
                </div>
              </div>
            )}
            {heading(`New in ${NEW_IN}`)}
            {NEW_ITEMS.map(({ line, title }) => {
              const item = ALL_ITEMS.find((i) => i.title === title);
              return item && row(item, { line, about: false });
            })}
            {heading('All of it')}
            {HELP_CATEGORIES.map((c) => (
              <button
                key={c.key}
                type="button"
                data-line
                data-section={c.key}
                onClick={() => goTo(c.key)}
                className="flex items-center w-full px-3 py-[5px] text-left cursor-pointer hover:bg-white/5 focus-visible:bg-white/5 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[#8f887e]"
              >
                <span className="flex-1 min-w-0">
                  <span className={cn('block text-[12.5px]', TONE.text)}>{c.title}</span>
                  <span className={cn('block text-[12px] leading-[16px]', TONE.dim)}>
                    {c.about}
                  </span>
                </span>
                <span className={cn('flex items-center gap-2 text-[12px]', TONE.dim)}>
                  {c.items.length}
                  <ChevronRightIcon size={9} />
                </span>
              </button>
            ))}
          </>
        )}
      </div>
      {!category && (
        <div className={cn('px-3 h-9 flex items-center shrink-0 border-t', LINE)}>
          <LinkButton onClick={tour}>Take the tour again</LinkButton>
        </div>
      )}
    </div>
  );
}
