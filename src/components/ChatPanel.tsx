import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useChatContext } from '../contexts/ChatContext';
import { useSignatureContext } from '../contexts/SignatureContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import type { ChatFilters, ChatMessage, ChatType, OutgoingMessage } from '../types/chat';
import type { PinnablePanelProps } from '../types';
import { cn } from '../lib/cn';
import { panelRootClass } from '../lib/panelUtils';
import { formatChatTime, formatFullTimestamp } from '../lib/chatTime';
import {
  CHAT_TYPE_LIST,
  CHAT_TYPES,
  concernsMe,
  dayKey,
  sameTurn,
  SpeakerColors,
  visibleChat,
  type ChatFocus,
} from '../lib/chatView';
import { mudColorToCss } from '../lib/ansiColorExtract';
import { useTerminalTheme } from '../contexts/TerminalThemeContext';
import { readableColor } from '../lib/nameColors';
import {
  canForgetLanguage,
  heardLanguages,
  knownLanguages,
  messageLanguage,
  pingsFor,
} from '../lib/chatLanguages';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChatIcon,
  ChevronLeftIcon,
  ChevronRightSmallIcon,
  GearIcon,
  SearchIcon,
  VolumeIcon,
  VolumeOffIcon,
  XIcon,
} from './icons';
import { PanelHeader } from './PanelHeader';
import { ChatMessageRow, type OpenMessageMenu } from './ChatMessageRow';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { MutedSection } from './MutedPopover';
import { SignaturesSection } from './SignaturesPopover';
import { ChatLanguagesSection } from './ChatLanguagesSection';
import { PopoverMenu } from './PopoverMenu';
import {
  MenuButton,
  MenuDeleteItem,
  menuClass,
  menuItemClass,
  menuLineClass,
  panelIconClass,
} from './MenuButton';
import { IdentifyForm } from './IdentifyForm';
import { FontSizeControl } from './FontSizeControl';
import { NameColorPicker } from './NameColorPicker';
import { ToggleSwitch } from './shared';

/** Which name has which color, for as long as the app runs */
const speakerColors = new SpeakerColors();

/** Rows put on the page at first, and each time the player scrolls to the end of them */
const FIRST_ROWS = 150;
const MORE_ROWS = 300;
/** Closer to the newest message than this counts as being there */
const EDGE_PX = 40;

const NO_MESSAGES: never[] = [];

function dayName(date: Date, now: number): string {
  const key = dayKey(date);
  if (key === dayKey(new Date(now))) return 'Today';
  if (key === dayKey(new Date(now - 86_400_000))) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 px-2.5 pt-1.5 pb-0.5 select-none">
      <span className="text-text-dim whitespace-nowrap" style={{ fontSize: '0.82em' }}>
        {label}
      </span>
      <div className="h-px flex-1 bg-border-faint" />
    </div>
  );
}

const SentRow = memo(function SentRow({
  msg,
  time,
  hour12,
  onDelete,
}: {
  msg: OutgoingMessage;
  time: string;
  hour12: boolean;
  onDelete: (id: number) => void;
}) {
  // The delete button is only built for rows the mouse has been on
  const [hovered, setHovered] = useState(false);
  return (
    <div
      onMouseEnter={hovered ? undefined : () => setHovered(true)}
      className="group relative flex items-baseline gap-1.5 px-2.5 py-px leading-[1.4] hover:bg-bg-secondary/60"
      title={formatFullTimestamp(msg.timestamp, hour12)}
    >
      <span className="flex-1 min-w-0 break-words text-text-primary">{msg.command}</span>
      <span className="shrink-0 text-text-dim tabular-nums" style={{ fontSize: '0.82em' }}>
        {time}
      </span>
      {hovered && (
        <div className="absolute right-1 top-0 hidden group-hover:flex items-center bg-bg-secondary rounded">
          <ConfirmDeleteButton
            onDelete={() => onDelete(msg.id)}
            size={9}
            title="Delete this line"
          />
        </div>
      )}
    </div>
  );
});

/**
 * The scrolling list: the newest `items` on the page, more as the player
 * scrolls to the end of them, with a line at each new day. Today fills the
 * panel, so older days are reached by scrolling. Stays at the newest message
 * unless the player scrolled away from it, then says how many are new.
 */
function ChatList<T extends { id: number; timestamp: Date }>({
  items,
  newestFirst,
  now,
  resetKey,
  empty,
  children,
}: {
  /** Oldest first */
  items: readonly T[];
  newestFirst: boolean;
  now: number;
  /** Another view of the messages starts at the newest again */
  resetKey: string;
  empty: string;
  /** Draws one; `above` is the item over it on the page, the same day */
  children: (item: T, above: T | null) => React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const atNewest = useRef(true);
  const [rows, setRows] = useState(FIRST_ROWS);
  const newestId = items.length > 0 ? items[items.length - 1].id : 0;
  /** The newest message the player has been shown */
  const [seenId, setSeenId] = useState(newestId);
  /** Distance to the bottom before older rows were put on top */
  const keepFromBottom = useRef<number | null>(null);

  const toNewest = useCallback(() => {
    const el = ref.current;
    if (el) el.scrollTop = newestFirst ? 0 : el.scrollHeight;
    atNewest.current = true;
  }, [newestFirst]);

  const lastKey = useRef(resetKey);
  useLayoutEffect(() => {
    if (lastKey.current !== resetKey) {
      lastKey.current = resetKey;
      setRows(FIRST_ROWS);
      atNewest.current = true;
    }
    if (!atNewest.current) return;
    toNewest();
    setSeenId(newestId);
  }, [resetKey, newestId, items.length, toNewest]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
    }
    keepFromBottom.current = null;
  }, [rows]);

  // Another text size or a resized dock must not leave the newest behind
  const content = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!ref.current || !content.current) return;
    const sizes = new ResizeObserver(() => {
      if (atNewest.current) toNewest();
    });
    sizes.observe(ref.current);
    sizes.observe(content.current);
    return () => sizes.disconnect();
  }, [toNewest]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    atNewest.current = (newestFirst ? el.scrollTop : fromBottom) < EDGE_PX;
    if (atNewest.current && seenId !== newestId) setSeenId(newestId);
    if ((newestFirst ? fromBottom : el.scrollTop) < 400 && rows < items.length) {
      if (!newestFirst) keepFromBottom.current = el.scrollHeight - el.scrollTop;
      setRows((n) => Math.min(n + MORE_ROWS, items.length));
    }
  };

  let unseen = 0;
  while (unseen < items.length && items[items.length - 1 - unseen].id > seenId) unseen++;

  const today = dayKey(new Date(now));
  const shown = items.slice(-rows);
  if (newestFirst) shown.reverse();
  const todays: React.ReactNode[] = [];
  const older: React.ReactNode[] = [];
  let above: T | null = null;
  for (const item of shown) {
    const day = dayKey(item.timestamp);
    const list = day === today ? todays : older;
    if (above && dayKey(above.timestamp) !== day) above = null;
    if (!above && list === older)
      older.push(<DaySeparator key={day} label={dayName(item.timestamp, now)} />);
    list.push(children(item, above));
    above = item;
  }

  const todaySection = (
    <div key="today" className="min-h-[100cqh] flex flex-col">
      {/* On top it would only take a line to say that today is today */}
      {!newestFirst && <DaySeparator label="Today" />}
      {todays.length > 0 ? (
        todays
      ) : (
        <div className="flex-1 flex items-center justify-center px-6 text-center text-text-dim">
          {items.length === 0
            ? empty
            : `Nothing today. Scroll ${newestFirst ? 'down' : 'up'} for earlier days.`}
        </div>
      )}
    </div>
  );

  return (
    <div className="relative flex-1 min-h-0 [container-type:size]">
      <div ref={ref} onScroll={onScroll} className="h-full overflow-y-auto pt-px pb-1.5">
        <div ref={content}>{newestFirst ? [todaySection, ...older] : [...older, todaySection]}</div>
      </div>
      {unseen > 0 && (
        <button
          onClick={() => {
            toNewest();
            setSeenId(newestId);
          }}
          className={cn(
            'absolute left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 px-2.5 py-1 rounded-full',
            'bg-bg-secondary border border-cyan/40 text-cyan text-[10px] font-semibold shadow-lg cursor-pointer hover:border-cyan/70',
            newestFirst ? 'top-2' : 'bottom-2'
          )}
        >
          {newestFirst ? <ArrowUpIcon size={8} /> : <ArrowDownIcon size={8} />}
          {unseen} new
        </button>
      )}
    </div>
  );
}

/** A filter button. One look for "part of what you see", one for "only this" */
function Chip({
  label,
  color,
  on,
  only,
  muted,
  title,
  onClick,
  onContextMenu,
}: {
  label: string;
  color: string;
  on: boolean;
  only: boolean;
  /** Has its sound off */
  muted?: boolean;
  title: string;
  onClick: (e: React.MouseEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      onClick={onClick}
      onContextMenu={onContextMenu}
      aria-pressed={only || on}
      title={title}
      className={cn(
        'relative flex items-center h-[22px] px-[5px] rounded text-[10.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors',
        !only && 'hover:bg-bg-secondary',
        !on && !only && 'line-through decoration-1'
      )}
      style={
        only
          ? { color: '#0d0d0d', background: color }
          : { color: on ? color : 'var(--color-text-dim)' }
      }
    >
      {label}
      {/* Over the corner, so turning sounds off never widens the row */}
      {muted && (
        <span className="absolute -top-px -right-0.5 opacity-80">
          <VolumeOffIcon size={7} />
        </span>
      )}
    </button>
  );
}

type Section = 'muted' | 'signatures' | 'languages';
const SECTION_NAMES: Record<Section, string> = {
  muted: 'Muted people',
  signatures: 'Signatures',
  languages: 'Languages',
};

export const ChatPanel = memo(function ChatPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const chat = useChatContext();
  const { messages, filters, soundAlerts, newestFirst, hideOwnMessages, outgoingMessages } = chat;
  const { mutedSenders, hiddenLanguages, pingEvery, pingLanguages } = chat;
  const { sortedMappings, createMapping } = useSignatureContext();
  const { activeCharacter } = useSkillTrackerContext();
  const {
    panelFontSize,
    chatFontSize,
    updateChatFontSize,
    timestampFormat,
    updateTimestampFormat,
    gaggedNpcs,
  } = useAppSettingsContext();
  const fontSize = chatFontSize ?? panelFontSize;
  const hour12 = timestampFormat === '12h';

  const [tab, setTab] = useState<'chat' | 'sent'>('chat');
  const [focus, setFocus] = useState<ChatFocus | null>(null);
  const [section, setSection] = useState<Section | null>(null);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const [identifying, setIdentifying] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ msg: ChatMessage; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  // Asked for from the Social panel
  const { personToShow, showPerson } = chat;
  useEffect(() => {
    if (!personToShow) return;
    setTab('chat');
    setSection(null);
    setSearching(false);
    setSearch('');
    setFocus({ kind: 'person', name: personToShow });
    showPerson(null);
  }, [personToShow, showPerson]);

  // Tick every 30s so relative times stay fresh
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Picked by the player, else as on the who list; the rest get one here
  const theme = useTerminalTheme();
  const { nameColors } = chat;
  const fixedColors = useMemo(() => {
    const colors = new Map<string, string>();
    for (const [name, color] of Object.entries(nameColors.who)) {
      const css = mudColorToCss(color, theme);
      if (css) colors.set(name, readableColor(css));
    }
    for (const [name, color] of Object.entries(nameColors.picked)) colors.set(name, color);
    return colors;
  }, [nameColors, theme]);

  const visible = useMemo(() => {
    if (nameColors.ready) speakerColors.learn(messages, fixedColors);
    return visibleChat(messages, {
      filters,
      focus,
      search,
      hideOwn: hideOwnMessages,
      muted: [...mutedSenders, ...gaggedNpcs],
      hiddenLanguages,
      me: activeCharacter,
    });
  }, [
    messages,
    nameColors.ready,
    fixedColors,
    filters,
    focus,
    search,
    hideOwnMessages,
    mutedSenders,
    gaggedNpcs,
    hiddenLanguages,
    activeCharacter,
  ]);
  const visibleSent = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? outgoingMessages.filter((m) => m.command.toLowerCase().includes(q))
      : outgoingMessages;
  }, [outgoingMessages, search]);

  // Languages worth listing; those only typed in or hidden can be deleted
  // (spoken ones would just come back)
  const languages = useMemo(
    () => (section === 'languages' ? knownLanguages(messages, chat) : NO_MESSAGES),
    [section, messages, chat]
  );
  const forgettable = useMemo(() => {
    const heard = heardLanguages(section === 'languages' ? messages : NO_MESSAGES);
    return new Set(languages.filter((l) => canForgetLanguage(l, heard)));
  }, [section, messages, languages]);

  const openMenu = useCallback<OpenMessageMenu>((msg, x, y) => setMenu({ msg, x, y }), []);
  const identify = useCallback(
    (id: number) => setIdentifying((prev) => (prev === id ? null : id)),
    []
  );
  const identifyingMsg =
    identifying != null ? messages.find((m) => m.id === identifying) : undefined;

  const closeSearch = () => {
    setSearching(false);
    setSearch('');
  };
  const openSection = (s: Section) => {
    setTab('chat');
    setSection(s);
  };

  const all = (on: boolean) =>
    Object.fromEntries(CHAT_TYPE_LIST.map((t) => [t, on])) as ChatFilters;
  const everything = !focus && CHAT_TYPE_LIST.every((t) => filters[t]);

  /** Click: only this kind, and back again. Ctrl or Shift: put it in or leave it out */
  const clickType = (type: ChatType, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      // From only one kind, another is put beside it; else from the usual ones
      const beside = focus?.kind === 'type' && focus.type !== type;
      const shown = beside ? { ...all(false), [focus.type]: true } : filters;
      setFocus(null);
      chat.setAllFilters({ ...shown, [type]: !shown[type] });
    } else if (focus?.kind === 'type' && focus.type === type) setFocus(null);
    else setFocus({ kind: 'type', type });
  };

  const emptyText = search
    ? 'Nothing found.'
    : focus?.kind === 'person'
      ? `Nothing from ${focus.name}.`
      : focus?.kind === 'me'
        ? 'Nothing said to you yet.'
        : focus
          ? `No ${CHAT_TYPES[focus.type].plural} yet.`
          : CHAT_TYPE_LIST.some((t) => filters[t])
            ? 'No messages yet. Chat shows up here as it happens.'
            : 'Every kind of chat is turned off. Click All to see it again.';

  /** Something else is shown in place of the chat */
  const covered = section !== null || tab === 'sent';

  const language = menu ? messageLanguage(menu.msg) : null;
  const person = menu && !menu.msg.isOwn && menu.msg.sender !== 'Unknown' ? menu.msg.sender : null;

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={<ChatIcon size={12} />}
        title={
          <span className="flex items-center gap-2.5">
            {(['chat', 'sent'] as const).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  setSection(null);
                }}
                aria-pressed={tab === t}
                title={t === 'chat' ? 'What people say' : 'The chat commands you sent'}
                className={cn(
                  'cursor-pointer transition-colors border-b',
                  tab === t
                    ? 'text-text-heading border-cyan'
                    : 'text-text-dim border-transparent hover:text-text-label'
                )}
              >
                {t === 'chat' ? 'Chat' : 'Sent'}
              </button>
            ))}
          </span>
        }
        panel="chat"
        mode={mode}
      />

      {/* One line: what to show, search, and the menu for the rest */}
      <div className="flex items-start gap-0.5 pl-1 pr-1.5 py-[3px] border-b border-border-subtle shrink-0">
        {section ? (
          <button
            onClick={() => setSection(null)}
            className="flex-1 flex items-center gap-1.5 h-[22px] px-1 text-[11px] font-semibold text-text-label hover:text-text-primary cursor-pointer"
            title="Back to chat"
          >
            <ChevronLeftIcon size={9} /> {SECTION_NAMES[section]}
            {section === 'muted' && mutedSenders.length > 0 && (
              <span className="text-text-dim font-normal">{mutedSenders.length}</span>
            )}
          </button>
        ) : searching ? (
          <div className="flex-1 min-w-0 flex items-center gap-1.5 h-[22px] px-1.5">
            <input
              autoFocus
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeSearch();
              }}
              placeholder={
                tab === 'sent'
                  ? 'Search what you sent'
                  : focus?.kind === 'type'
                    ? `Search ${CHAT_TYPES[focus.type].plural}`
                    : 'Search names and messages'
              }
              className="flex-1 min-w-0 bg-transparent text-[11px] text-text-primary placeholder:text-text-dim outline-none"
            />
            {search && (
              <span className="text-[10px] text-text-dim whitespace-nowrap">
                {(tab === 'chat' ? visible : visibleSent).length} found
              </span>
            )}
          </div>
        ) : tab === 'sent' ? (
          <span className="flex-1 h-[22px] flex items-center px-1.5 text-[10.5px] text-text-dim">
            Your chat commands
          </span>
        ) : (
          <div data-help-id="chat-filters" className="flex-1 min-w-0 flex flex-wrap items-center">
            <Chip
              label="All"
              color="#8be9fd"
              on
              only={everything}
              title="Show every kind of chat"
              onClick={() => {
                setFocus(null);
                if (!CHAT_TYPE_LIST.every((t) => filters[t])) chat.setAllFilters(all(true));
              }}
            />
            {CHAT_TYPE_LIST.map((type) => (
              <Chip
                key={type}
                label={CHAT_TYPES[type].label}
                color={CHAT_TYPES[type].color}
                on={filters[type]}
                only={focus?.kind === 'type' && focus.type === type}
                muted={!soundAlerts[type]}
                title={`Click: only ${CHAT_TYPES[type].plural}\nCtrl+click: show or leave out\nRight-click: sound ${soundAlerts[type] ? 'off' : 'on'}`}
                onClick={(e) => clickType(type, e)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  chat.toggleSoundAlert(type);
                }}
              />
            ))}
            <Chip
              label="To me"
              color="#c9a2ff"
              on
              only={focus?.kind === 'me'}
              title="Only what is said to you or has your name in it"
              onClick={() => setFocus(focus?.kind === 'me' ? null : { kind: 'me' })}
            />
          </div>
        )}

        {!section && (
          <button
            onClick={() => (searching ? closeSearch() : setSearching(true))}
            title={searching ? 'Close search' : 'Search'}
            className={cn(panelIconClass, searching && 'text-cyan')}
          >
            {searching ? <XIcon size={11} /> : <SearchIcon size={11} />}
          </button>
        )}
        <span data-help-id="chat-options" className="shrink-0">
          <MenuButton
            icon={<GearIcon size={12} />}
            title="Sounds, muted people, languages, text size"
            className="min-w-[215px] max-h-[420px]"
          >
            {(close) => (
              <>
                {(
                  [
                    ['Show what I say', !hideOwnMessages, chat.toggleHideOwnMessages],
                    ['Newest on top', newestFirst, chat.toggleNewestFirst],
                    ['24-hour times', !hour12, () => updateTimestampFormat(hour12 ? '24h' : '12h')],
                  ] as const
                ).map(([label, on, toggle]) => (
                  <label key={label} className={cn(menuItemClass, 'justify-between')}>
                    {label}
                    <ToggleSwitch checked={on} onChange={toggle} accent="#8be9fd" />
                  </label>
                ))}
                <div className={cn(menuItemClass, 'justify-between cursor-default')}>
                  Text size
                  <FontSizeControl
                    value={fontSize}
                    onChange={updateChatFontSize}
                    onReset={chatFontSize !== null ? () => updateChatFontSize(null) : undefined}
                    globalValue={panelFontSize}
                  />
                </div>
                <div className={menuLineClass} />
                <div className="px-2 pt-0.5 pb-1 text-text-dim">Play a sound for</div>
                <div className="flex px-1 pb-0.5">
                  {CHAT_TYPE_LIST.map((type) => (
                    <button
                      key={type}
                      onClick={() => chat.toggleSoundAlert(type)}
                      aria-pressed={soundAlerts[type]}
                      title={`${soundAlerts[type] ? 'Silence' : 'Play a sound for'} ${CHAT_TYPES[type].plural}`}
                      className="flex-1 flex flex-col items-center gap-0.5 py-1 rounded hover:bg-bg-secondary/60 cursor-pointer"
                      style={{
                        color: soundAlerts[type] ? CHAT_TYPES[type].color : 'var(--color-text-dim)',
                      }}
                    >
                      {soundAlerts[type] ? <VolumeIcon size={12} /> : <VolumeOffIcon size={12} />}
                      <span className="text-[10px]">{CHAT_TYPES[type].label}</span>
                    </button>
                  ))}
                </div>
                <div className={menuLineClass} />
                {(
                  [
                    ['muted', mutedSenders.length],
                    ['signatures', sortedMappings.length],
                    ['languages', 0],
                  ] as const
                ).map(([s, count]) => (
                  <button
                    key={s}
                    onClick={() => {
                      openSection(s);
                      close();
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex-1">{SECTION_NAMES[s]}</span>
                    {count > 0 && <span className="text-text-dim">{count}</span>}
                    <ChevronRightSmallIcon size={8} />
                  </button>
                ))}
              </>
            )}
          </MenuButton>
        </span>
      </div>

      {/* Following one person */}
      {focus?.kind === 'person' && !section && tab === 'chat' && (
        <button
          onClick={() => setFocus(null)}
          className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-left text-text-label border-b border-border-subtle bg-bg-secondary/40 hover:bg-bg-secondary cursor-pointer shrink-0"
          title="Show everyone again"
        >
          <span className="flex-1 truncate">
            Only you and{' '}
            <span className="font-bold" style={{ color: speakerColors.of(focus.name) }}>
              {focus.name}
            </span>
          </span>
          <XIcon size={10} />
        </button>
      )}

      {identifyingMsg && !section && tab === 'chat' && (
        <div className="px-2 py-1 border-b border-border-subtle shrink-0">
          <div className="text-[10px] text-text-dim mb-0.5">
            Whose is this? <span className="text-text-label italic">{identifyingMsg.message}</span>
          </div>
          <IdentifyForm
            key={identifyingMsg.id}
            message={identifyingMsg.message}
            onSave={(signature, playerName) => {
              createMapping(signature, playerName);
              chat.updateSender(signature, playerName);
              setIdentifying(null);
            }}
            onCancel={() => setIdentifying(null)}
          />
        </div>
      )}

      <div className="relative flex-1 min-h-0" style={{ fontSize: fontSize + 'px' }}>
        {/* Stays on the page under the others, so coming back finds your place */}
        <div
          className={cn('h-full flex flex-col', covered && 'invisible')}
          inert={covered || undefined}
        >
          <ChatList
            key="chat"
            items={visible}
            newestFirst={newestFirst}
            now={now}
            resetKey={JSON.stringify([activeCharacter, focus, filters, search, newestFirst])}
            empty={emptyText}
          >
            {(msg, above) => {
              const head = !above || !sameTurn(above, msg);
              return (
                <ChatMessageRow
                  key={msg.id}
                  msg={msg}
                  head={head}
                  time={head ? formatChatTime(msg.timestamp, hour12, now) : ''}
                  nameColor={speakerColors.of(msg.sender)}
                  forMe={concernsMe(msg, activeCharacter)}
                  hour12={hour12}
                  onMenu={openMenu}
                  onIdentify={identify}
                />
              );
            }}
          </ChatList>
        </div>
        {section ? (
          <div
            className="absolute inset-0 overflow-y-auto"
            style={{ fontSize: panelFontSize + 'px' }}
          >
            {section === 'muted' && (
              <MutedSection
                mutedSenders={mutedSenders}
                onMute={chat.muteSender}
                onUnmute={chat.unmuteSender}
              />
            )}
            {section === 'signatures' && <SignaturesSection />}
            {section === 'languages' && (
              <ChatLanguagesSection
                languages={languages}
                pingEvery={pingEvery}
                pingLanguages={pingLanguages}
                hiddenLanguages={hiddenLanguages}
                forgettable={forgettable}
                onPingEvery={chat.setPingEveryLanguage}
                onTogglePing={chat.togglePingLanguage}
                onAdd={chat.addPingLanguage}
                onToggleHidden={chat.toggleHiddenLanguage}
                onForget={chat.forgetLanguage}
              />
            )}
          </div>
        ) : (
          tab === 'sent' && (
            <div className="absolute inset-0 flex flex-col">
              <ChatList
                key="sent"
                items={visibleSent}
                newestFirst={newestFirst}
                now={now}
                resetKey={JSON.stringify([activeCharacter, search, newestFirst])}
                empty={
                  search ? 'Nothing found.' : 'What you say, tell, shout and send shows up here.'
                }
              >
                {(msg) => (
                  <SentRow
                    key={msg.id}
                    msg={msg}
                    time={formatChatTime(msg.timestamp, hour12, now)}
                    hour12={hour12}
                    onDelete={chat.deleteOutgoingMessage}
                  />
                )}
              </ChatList>
            </div>
          )
        )}
      </div>

      {menu && (
        <PopoverMenu x={menu.x} y={menu.y} onClose={closeMenu} className={menuClass}>
          <div className="px-2 pb-1 mb-0.5 border-b border-border-dim text-[9.5px] text-text-dim">
            {formatFullTimestamp(menu.msg.timestamp, hour12)}
          </div>
          {person && (
            <>
              <button
                onClick={() => {
                  setFocus({ kind: 'person', name: person });
                  closeMenu();
                }}
                className={menuItemClass}
              >
                Only {person} and me
              </button>
              <button
                onClick={() => {
                  chat.muteSender(person);
                  closeMenu();
                }}
                className={menuItemClass}
              >
                Mute {person}
              </button>
              <NameColorPicker name={person} current={speakerColors.of(person)} />
              <div className={menuLineClass} />
            </>
          )}
          {!person && !menu.msg.isOwn && (
            <button
              onClick={() => {
                setIdentifying(menu.msg.id);
                closeMenu();
              }}
              className={menuItemClass}
            >
              Say who this is
            </button>
          )}
          {language && (
            <>
              <button
                onClick={() => {
                  if (pingEvery) {
                    // Every language pings: switch to the list, without this one
                    chat.setPingEveryLanguage(false);
                    if (pingLanguages.includes(language)) chat.togglePingLanguage(language);
                  } else chat.togglePingLanguage(language);
                  closeMenu();
                }}
                className={menuItemClass}
              >
                {pingEvery
                  ? `No sound for ${language} (only my list)`
                  : pingsFor(language, chat)
                    ? `No sound for ${language}`
                    : `Play a sound for ${language}`}
              </button>
              <button
                onClick={() => {
                  chat.toggleHiddenLanguage(language);
                  closeMenu();
                }}
                className={menuItemClass}
              >
                Keep {language} out of chat
              </button>
            </>
          )}
          <button
            onClick={() => {
              navigator.clipboard.writeText(menu.msg.raw).catch(console.error);
              closeMenu();
            }}
            className={menuItemClass}
          >
            Copy
          </button>
          <div className={menuLineClass} />
          <MenuDeleteItem
            label="Delete"
            onDelete={() => {
              chat.deleteMessage(menu.msg.id);
              closeMenu();
            }}
          />
        </PopoverMenu>
      )}
    </div>
  );
});
