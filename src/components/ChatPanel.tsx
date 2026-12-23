import { memo, useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { useChatContext } from '../contexts/ChatContext';
import { useSignatureContext } from '../contexts/SignatureContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import type { ChatType, ChatMessage, OutgoingMessage } from '../types/chat';
import type { PinnablePanelProps } from '../types';
import { panelRootClass, charDisplayName } from '../lib/panelUtils';
import { SortAscIcon, SortDescIcon, ChatIcon, ClockIcon, SearchIcon } from './icons';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { FilterPill } from './FilterPill';
import { PanelHeader } from './PanelHeader';
import { ChatMessageRow } from './ChatMessageRow';
import { formatChatTime, formatFullTimestamp } from '../lib/chatTime';
import { MutedSection } from './MutedPopover';
import { SignaturesSection } from './SignaturesPopover';
import { ChatLanguagesSection } from './ChatLanguagesSection';
import { PopoverMenu } from './PopoverMenu';
import {
  canForgetLanguage,
  heardLanguages,
  isHiddenLanguage,
  knownLanguages,
  pingsFor,
} from '../lib/chatLanguages';
import { IdentifyForm } from './IdentifyForm';
import { FontSizeControl } from './FontSizeControl';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';

const CHAT_TYPE_LABELS: Record<ChatType, string> = {
  say: 'Say',
  shout: 'Shout/Yell',
  ooc: 'OOC',
  tell: 'Tell',
  sz: 'SZ',
};

function getDayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDaySeparator(date: Date, now: number): string {
  const nowDate = new Date(now);
  const todayKey = getDayKey(nowDate);
  const yesterdayKey = getDayKey(new Date(now - 86_400_000));
  const msgKey = getDayKey(date);

  if (msgKey === todayKey) return 'Today';
  if (msgKey === yesterdayKey) return 'Yesterday';

  return date.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-1.5 px-2 py-1">
      <div className="h-px flex-1 bg-border-subtle" />
      <span className="text-[9px] font-mono text-text-dim select-none whitespace-nowrap">
        {label}
      </span>
      <div className="h-px flex-1 bg-border-subtle" />
    </div>
  );
}

const OutgoingMessageRow = memo(function OutgoingMessageRow({
  msg,
  time,
  hour12,
  fontSize,
  onDelete,
}: {
  msg: OutgoingMessage;
  time: string;
  hour12: boolean;
  fontSize?: number;
  onDelete?: (id: number) => void;
}) {
  const [hovered, setHovered] = useState(false);

  return (
    <div
      onMouseEnter={hovered ? undefined : () => setHovered(true)}
      className="group relative flex items-start gap-1.5 px-2 py-0.5 hover:bg-bg-secondary/50 transition-colors duration-100 min-w-0"
    >
      <span
        className="text-[10px] text-text-dim font-mono shrink-0 pt-px select-none"
        title={formatFullTimestamp(msg.timestamp, hour12)}
      >
        {time}
      </span>
      <div
        className="flex-1 min-w-0 text-text-primary break-words font-mono"
        style={{ fontSize: `${fontSize ?? 11}px` }}
      >
        <span className="text-green font-semibold">{'> '}</span>
        <span className="text-text-label">{msg.command}</span>
      </div>
      {hovered && onDelete && (
        <div className="absolute right-1 top-0.5 hidden group-hover:flex items-center">
          <ConfirmDeleteButton onDelete={() => onDelete(msg.id)} size={9} title="Delete message" />
        </div>
      )}
    </div>
  );
});

type ChatTab = 'incoming' | 'outgoing';

export const ChatPanel = memo(function ChatPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const {
    messages,
    filters,
    mutedSenders,
    soundAlerts,
    newestFirst,
    toggleFilter,
    setAllFilters,
    toggleSoundAlert,
    toggleNewestFirst,
    hideOwnMessages,
    toggleHideOwnMessages,
    muteSender,
    unmuteSender,
    updateSender,
    deleteMessage,
    outgoingMessages,
    deleteOutgoingMessage,
    pingEvery,
    pingLanguages,
    hiddenLanguages,
    setPingEveryLanguage,
    togglePingLanguage,
    addPingLanguage,
    toggleHiddenLanguage,
    forgetLanguage,
  } = useChatContext();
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
  const effectiveChatFontSize = chatFontSize ?? panelFontSize;
  const hour12 = timestampFormat === '12h';
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isNearEdgeRef = useRef(true);
  const [exclusiveFilter, setExclusiveFilter] = useState<ChatType | null>(null);
  const [identifyingMsgId, setIdentifyingMsgId] = useState<number | null>(null);
  const [showMuted, setShowMuted] = useState(false);
  const [showSigs, setShowSigs] = useState(false);
  const [showLangs, setShowLangs] = useState(false);
  /** Menu for a clicked language tag */
  const [langMenu, setLangMenu] = useState<{ lang: string; x: number; y: number } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<ChatTab>('incoming');

  const isPinned = mode === 'pinned';

  // Tick every 30s so relative timestamps stay fresh
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Filter and sort messages
  const visibleMessages = useMemo(() => {
    const q = searchQuery.toLowerCase();
    const filtered = messages.filter((msg) => {
      if (!filters[msg.type]) return false;
      if (hideOwnMessages && msg.isOwn) return false;
      if (isHiddenLanguage(msg, hiddenLanguages)) return false;
      const senderLower = msg.sender.toLowerCase();
      if (mutedSenders.some((s) => s.toLowerCase() === senderLower)) return false;
      if (gaggedNpcs.some((s) => s.toLowerCase() === senderLower)) return false;
      if (q && !msg.message.toLowerCase().includes(q) && !senderLower.includes(q)) return false;
      return true;
    });
    return newestFirst ? [...filtered].reverse() : filtered;
  }, [
    messages,
    filters,
    mutedSenders,
    gaggedNpcs,
    newestFirst,
    hideOwnMessages,
    searchQuery,
    hiddenLanguages,
  ]);

  // Every language worth listing in the Languages section
  const languages = useMemo(
    () => knownLanguages(messages, { pingLanguages, hiddenLanguages }),
    [messages, pingLanguages, hiddenLanguages]
  );
  // Typed-in and hidden-only languages can be deleted; spoken ones would
  // just come back
  const forgettable = useMemo(() => {
    const heard = heardLanguages(messages);
    return new Set(languages.filter((l) => canForgetLanguage(l, heard)));
  }, [messages, languages]);
  const openLanguageMenu = useCallback((lang: string, x: number, y: number) => {
    setLangMenu({ lang, x, y });
  }, []);

  // Split messages into today vs older
  const todayKey = getDayKey(new Date(now));
  const { todayMessages, olderMessages } = useMemo(() => {
    const today: ChatMessage[] = [];
    const older: ChatMessage[] = [];
    for (const msg of visibleMessages) {
      if (getDayKey(msg.timestamp) === todayKey) {
        today.push(msg);
      } else {
        older.push(msg);
      }
    }
    return { todayMessages: today, olderMessages: older };
  }, [visibleMessages, todayKey]);

  // Filter and sort outgoing messages
  const visibleOutgoing = useMemo(() => {
    const q = searchQuery.toLowerCase();
    const filtered = outgoingMessages.filter((msg) => {
      if (q && !msg.command.toLowerCase().includes(q)) return false;
      return true;
    });
    return newestFirst ? [...filtered].reverse() : filtered;
  }, [outgoingMessages, newestFirst, searchQuery]);

  const { todayOutgoing, olderOutgoing } = useMemo(() => {
    const today: OutgoingMessage[] = [];
    const older: OutgoingMessage[] = [];
    for (const msg of visibleOutgoing) {
      if (getDayKey(msg.timestamp) === todayKey) {
        today.push(msg);
      } else {
        older.push(msg);
      }
    }
    return { todayOutgoing: today, olderOutgoing: older };
  }, [visibleOutgoing, todayKey]);

  // Track scroll position to determine auto-scroll behavior
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const threshold = 40;
    if (newestFirst) {
      isNearEdgeRef.current = el.scrollTop < threshold;
    } else {
      isNearEdgeRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
    }
  };

  // Auto-scroll on new messages
  useEffect(() => {
    if (isNearEdgeRef.current) {
      const el = scrollRef.current;
      if (el) el.scrollTop = newestFirst ? 0 : el.scrollHeight;
    }
  }, [visibleMessages.length, newestFirst]);

  const allActive = Object.values(filters).every(Boolean);
  const noneActive = Object.values(filters).every((v) => !v);

  const toggleAll = () => {
    if (exclusiveFilter) setExclusiveFilter(null);
    if (allActive) return;
    const all = { ...filters } as Record<ChatType, boolean>;
    for (const type of Object.keys(filters) as ChatType[]) all[type] = true;
    setAllFilters(all as Record<ChatType, boolean> & Record<string, boolean>);
  };

  const handleFilterClick = (type: ChatType) => {
    if (exclusiveFilter === type) {
      toggleFilter(type);
      setExclusiveFilter(null);
      return;
    }
    if (exclusiveFilter) {
      setExclusiveFilter(null);
      toggleFilter(type);
      return;
    }
    if (filters[type]) {
      const exclusive: Record<string, boolean> = {};
      for (const t of Object.keys(filters) as ChatType[]) exclusive[t] = t === type;
      setAllFilters(exclusive as Record<ChatType, boolean> & Record<string, boolean>);
      setExclusiveFilter(type);
    } else {
      toggleFilter(type);
    }
  };

  const handleFilterRightClick = (e: React.MouseEvent, type: ChatType) => {
    e.preventDefault();
    toggleSoundAlert(type);
  };

  const handleIdentify = useCallback((msgId: number) => {
    setIdentifyingMsgId((prev) => (prev === msgId ? null : msgId));
  }, []);

  const handleIdentifySave = useCallback(
    (signature: string, playerName: string) => {
      createMapping(signature, playerName);
      updateSender(signature, playerName);
      setIdentifyingMsgId(null);
    },
    [createMapping, updateSender]
  );

  const toggleSearch = useCallback(() => {
    setSearchOpen((v) => {
      if (v) setSearchQuery('');
      else {
        setShowMuted(false);
        setShowSigs(false);
      }
      return !v;
    });
  }, []);

  // Focus input when search opens
  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const toggleMutedSection = useCallback(() => {
    setShowMuted((v) => !v);
    setShowSigs(false);
    setShowLangs(false);
    setSearchOpen(false);
    setSearchQuery('');
  }, []);

  const toggleSigsSection = useCallback(() => {
    setShowSigs((v) => !v);
    setShowMuted(false);
    setShowLangs(false);
    setSearchOpen(false);
    setSearchQuery('');
  }, []);

  const toggleLangsSection = useCallback(() => {
    setShowLangs((v) => !v);
    setShowMuted(false);
    setShowSigs(false);
    setSearchOpen(false);
    setSearchQuery('');
  }, []);

  const identifyingMsg =
    identifyingMsgId != null ? messages.find((m) => m.id === identifyingMsgId) : null;

  return (
    <div className={panelRootClass(isPinned)}>
      <PanelHeader
        icon={<ChatIcon size={12} />}
        title={activeCharacter ? `Chat (${charDisplayName(activeCharacter)})` : 'Chat'}
        panel="chat"
        mode={mode}
      >
        <FontSizeControl
          value={effectiveChatFontSize}
          onChange={updateChatFontSize}
          onReset={chatFontSize !== null ? () => updateChatFontSize(null) : undefined}
          globalValue={panelFontSize}
        />
        <button
          onClick={toggleNewestFirst}
          title={
            newestFirst
              ? 'Newest first (click for oldest first)'
              : 'Oldest first (click for newest first)'
          }
          className="flex items-center justify-center w-5 h-5 rounded-[3px] cursor-pointer text-text-dim hover:text-text-label transition-colors duration-150"
        >
          {newestFirst ? <SortAscIcon size={10} /> : <SortDescIcon size={10} />}
        </button>

        <div className="w-px h-3 bg-border-subtle mx-0.5" />

        <div className="flex items-center gap-0.5" title="Timestamp format">
          <span className="text-text-dim mr-0.5">
            <ClockIcon size={9} />
          </span>
          {(['12h', '24h'] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => updateTimestampFormat(fmt)}
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                timestampFormat === fmt
                  ? 'text-pink border-pink/40 bg-pink/10'
                  : 'text-text-dim border-border-dim hover:border-pink/30'
              }`}
            >
              {fmt}
            </button>
          ))}
        </div>
      </PanelHeader>

      {/* Incoming / Outgoing tabs */}
      <div className="flex items-center gap-1 px-2 py-1 border-b border-border-subtle shrink-0">
        {(['incoming', 'outgoing'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`text-[10px] font-mono px-2 py-0.5 rounded border cursor-pointer transition-colors duration-150 capitalize ${
              activeTab === tab
                ? 'text-pink border-pink/40 bg-pink/10'
                : 'text-text-dim border-transparent hover:text-text-label hover:border-border-dim'
            }`}
          >
            {tab}
            {tab === 'outgoing' && outgoingMessages.length > 0
              ? ` (${outgoingMessages.length})`
              : ''}
          </button>
        ))}
      </div>

      {/* Search bar — shared between both tabs */}
      <div className="flex items-center gap-1.5 px-2 border-b border-border-subtle shrink-0 h-7">
        {activeTab === 'incoming' && !searchOpen && (
          <>
            <button
              onClick={toggleHideOwnMessages}
              title={
                hideOwnMessages
                  ? 'Own messages hidden (click to show)'
                  : 'Own messages shown (click to hide)'
              }
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border cursor-pointer transition-colors duration-150 whitespace-nowrap ${
                !hideOwnMessages
                  ? 'bg-green/15 border-green/30 text-green'
                  : 'border-transparent text-text-dim hover:text-green/70'
              }`}
            >
              Mine
            </button>
            <button
              onClick={toggleMutedSection}
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border cursor-pointer transition-colors duration-150 whitespace-nowrap ${
                showMuted
                  ? 'bg-red/15 border-red/30 text-red'
                  : 'border-transparent text-text-dim hover:text-red/70'
              }`}
            >
              Muted{mutedSenders.length > 0 ? ` (${mutedSenders.length})` : ''}
            </button>
            <button
              onClick={toggleSigsSection}
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border cursor-pointer transition-colors duration-150 whitespace-nowrap ${
                showSigs
                  ? 'bg-cyan/15 border-cyan/30 text-cyan'
                  : 'border-transparent text-text-dim hover:text-cyan/70'
              }`}
            >
              Sigs{sortedMappings.length > 0 ? ` (${sortedMappings.length})` : ''}
            </button>
            <button
              onClick={toggleLangsSection}
              data-help-id="chat-languages"
              title="Which languages ping, and which are kept out of chat"
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded border cursor-pointer transition-colors duration-150 whitespace-nowrap ${
                showLangs
                  ? 'bg-purple/15 border-purple/30 text-purple'
                  : 'border-transparent text-text-dim hover:text-purple/70'
              }`}
            >
              Langs{hiddenLanguages.length > 0 ? ` (${hiddenLanguages.length} hidden)` : ''}
            </button>
          </>
        )}

        {searchOpen && (
          <div className="flex-1 flex items-center gap-1.5 min-w-0">
            <SearchIcon size={10} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') toggleSearch();
              }}
              placeholder={
                activeTab === 'incoming' ? 'Search messages...' : 'Search sent commands...'
              }
              className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-text-primary placeholder:text-text-dim outline-none"
            />
            {searchQuery && (
              <span className="text-[9px] font-mono text-text-dim whitespace-nowrap">
                {activeTab === 'incoming' ? visibleMessages.length : visibleOutgoing.length} found
              </span>
            )}
          </div>
        )}

        <div className="ml-auto">
          <button
            onClick={toggleSearch}
            title={searchOpen ? 'Close search' : 'Search messages'}
            className={`flex items-center justify-center w-5 h-5 rounded-[3px] cursor-pointer transition-colors duration-150 ${
              searchOpen ? 'text-pink' : 'text-text-dim hover:text-text-label'
            }`}
          >
            {searchOpen ? (
              <span className="text-[13px] leading-none">×</span>
            ) : (
              <SearchIcon size={10} />
            )}
          </button>
        </div>
      </div>

      {/* Incoming-only controls */}
      {activeTab === 'incoming' && (
        <>
          {/* Filter pills */}
          <div
            data-help-id="chat-filters"
            className="flex items-center gap-1 px-2 py-1.5 border-b border-border-subtle flex-wrap shrink-0"
          >
            <FilterPill label="All" active={allActive && !exclusiveFilter} onClick={toggleAll} />
            {(Object.keys(CHAT_TYPE_LABELS) as ChatType[]).map((type) => (
              <FilterPill
                key={type}
                label={CHAT_TYPE_LABELS[type]}
                active={filters[type]}
                exclusive={exclusiveFilter === type}
                soundAlert={soundAlerts[type]}
                onClick={() => handleFilterClick(type)}
                onContextMenu={(e) => handleFilterRightClick(e, type)}
              />
            ))}
          </div>

          {/* Inline muted senders editor */}
          {showMuted && (
            <MutedSection mutedSenders={mutedSenders} onMute={muteSender} onUnmute={unmuteSender} />
          )}

          {/* Inline signatures editor */}
          {showSigs && <SignaturesSection />}

          {/* Inline languages editor */}
          {showLangs && (
            <ChatLanguagesSection
              languages={languages}
              pingEvery={pingEvery}
              pingLanguages={pingLanguages}
              hiddenLanguages={hiddenLanguages}
              forgettable={forgettable}
              onPingEvery={setPingEveryLanguage}
              onTogglePing={togglePingLanguage}
              onAdd={addPingLanguage}
              onToggleHidden={toggleHiddenLanguage}
              onForget={forgetLanguage}
            />
          )}

          {/* Inline identify form */}
          {identifyingMsg && (
            <div className="px-2 py-1 border-b border-border-subtle shrink-0">
              <div className="text-[9px] text-text-dim mb-0.5">
                Identify sender for:{' '}
                <span className="text-text-label italic">{identifyingMsg.message}</span>
              </div>
              <IdentifyForm
                message={identifyingMsg.message}
                onSave={handleIdentifySave}
                onCancel={() => setIdentifyingMsgId(null)}
              />
            </div>
          )}
        </>
      )}

      {/* Message list */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="panel-content flex-1 overflow-y-auto py-1"
        style={{ fontSize: effectiveChatFontSize + 'px' }}
      >
        {activeTab === 'incoming' ? (
          /* ---- INCOMING TAB ---- */
          newestFirst ? (
            <>
              <div className="min-h-full flex flex-col">
                <DaySeparator label="Today" />
                {todayMessages.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center px-3">
                    <span className="text-xs text-text-dim">
                      {noneActive
                        ? 'No filters active. Enable a chat type above.'
                        : visibleMessages.length === 0
                          ? 'No messages yet. Chat will appear here as it happens.'
                          : 'No messages today — scroll down for earlier chat.'}
                    </span>
                  </div>
                ) : (
                  todayMessages.map((msg) => (
                    <ChatMessageRow
                      key={msg.id}
                      msg={msg}
                      time={formatChatTime(msg.timestamp, hour12, now)}
                      hour12={hour12}
                      fontSize={effectiveChatFontSize}
                      onMute={muteSender}
                      onLanguageClick={openLanguageMenu}
                      onIdentify={handleIdentify}
                      onDelete={deleteMessage}
                    />
                  ))
                )}
              </div>
              {(() => {
                const elements: React.ReactNode[] = [];
                let lastDayKey: string | null = null;
                for (const msg of olderMessages) {
                  const dayKey = getDayKey(msg.timestamp);
                  if (dayKey !== lastDayKey) {
                    elements.push(
                      <DaySeparator
                        key={`sep-${dayKey}`}
                        label={formatDaySeparator(msg.timestamp, now)}
                      />
                    );
                    lastDayKey = dayKey;
                  }
                  elements.push(
                    <ChatMessageRow
                      key={msg.id}
                      msg={msg}
                      time={formatChatTime(msg.timestamp, hour12, now)}
                      hour12={hour12}
                      fontSize={effectiveChatFontSize}
                      onMute={muteSender}
                      onLanguageClick={openLanguageMenu}
                      onIdentify={handleIdentify}
                      onDelete={deleteMessage}
                    />
                  );
                }
                return elements;
              })()}
            </>
          ) : (
            <>
              {(() => {
                const elements: React.ReactNode[] = [];
                let lastDayKey: string | null = null;
                for (const msg of olderMessages) {
                  const dayKey = getDayKey(msg.timestamp);
                  if (dayKey !== lastDayKey) {
                    elements.push(
                      <DaySeparator
                        key={`sep-${dayKey}`}
                        label={formatDaySeparator(msg.timestamp, now)}
                      />
                    );
                    lastDayKey = dayKey;
                  }
                  elements.push(
                    <ChatMessageRow
                      key={msg.id}
                      msg={msg}
                      time={formatChatTime(msg.timestamp, hour12, now)}
                      hour12={hour12}
                      fontSize={effectiveChatFontSize}
                      onMute={muteSender}
                      onLanguageClick={openLanguageMenu}
                      onIdentify={handleIdentify}
                      onDelete={deleteMessage}
                    />
                  );
                }
                return elements;
              })()}
              <div className="min-h-full flex flex-col">
                <DaySeparator label="Today" />
                {todayMessages.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center px-3">
                    <span className="text-xs text-text-dim">
                      {noneActive
                        ? 'No filters active. Enable a chat type above.'
                        : visibleMessages.length === 0
                          ? 'No messages yet. Chat will appear here as it happens.'
                          : 'No messages today — scroll up for earlier chat.'}
                    </span>
                  </div>
                ) : (
                  todayMessages.map((msg) => (
                    <ChatMessageRow
                      key={msg.id}
                      msg={msg}
                      time={formatChatTime(msg.timestamp, hour12, now)}
                      hour12={hour12}
                      fontSize={effectiveChatFontSize}
                      onMute={muteSender}
                      onLanguageClick={openLanguageMenu}
                      onIdentify={handleIdentify}
                      onDelete={deleteMessage}
                    />
                  ))
                )}
              </div>
            </>
          )
        ) : /* ---- OUTGOING TAB ---- */
        newestFirst ? (
          <>
            <div className="min-h-full flex flex-col">
              <DaySeparator label="Today" />
              {todayOutgoing.length === 0 ? (
                <div className="flex-1 flex items-center justify-center px-3">
                  <span className="text-xs text-text-dim">
                    {visibleOutgoing.length === 0
                      ? 'No sent commands yet. Say, tell, shout, OOC, and SZ commands will appear here.'
                      : 'No commands sent today — scroll down for earlier.'}
                  </span>
                </div>
              ) : (
                todayOutgoing.map((msg) => (
                  <OutgoingMessageRow
                    key={msg.id}
                    msg={msg}
                    time={formatChatTime(msg.timestamp, hour12, now)}
                    hour12={hour12}
                    fontSize={effectiveChatFontSize}
                    onDelete={deleteOutgoingMessage}
                  />
                ))
              )}
            </div>
            {(() => {
              const elements: React.ReactNode[] = [];
              let lastDayKey: string | null = null;
              for (const msg of olderOutgoing) {
                const dayKey = getDayKey(msg.timestamp);
                if (dayKey !== lastDayKey) {
                  elements.push(
                    <DaySeparator
                      key={`sep-${dayKey}`}
                      label={formatDaySeparator(msg.timestamp, now)}
                    />
                  );
                  lastDayKey = dayKey;
                }
                elements.push(
                  <OutgoingMessageRow
                    key={msg.id}
                    msg={msg}
                    time={formatChatTime(msg.timestamp, hour12, now)}
                    hour12={hour12}
                    fontSize={effectiveChatFontSize}
                    onDelete={deleteOutgoingMessage}
                  />
                );
              }
              return elements;
            })()}
          </>
        ) : (
          <>
            {(() => {
              const elements: React.ReactNode[] = [];
              let lastDayKey: string | null = null;
              for (const msg of olderOutgoing) {
                const dayKey = getDayKey(msg.timestamp);
                if (dayKey !== lastDayKey) {
                  elements.push(
                    <DaySeparator
                      key={`sep-${dayKey}`}
                      label={formatDaySeparator(msg.timestamp, now)}
                    />
                  );
                  lastDayKey = dayKey;
                }
                elements.push(
                  <OutgoingMessageRow
                    key={msg.id}
                    msg={msg}
                    time={formatChatTime(msg.timestamp, hour12, now)}
                    hour12={hour12}
                    fontSize={effectiveChatFontSize}
                    onDelete={deleteOutgoingMessage}
                  />
                );
              }
              return elements;
            })()}
            <div className="min-h-full flex flex-col">
              <DaySeparator label="Today" />
              {todayOutgoing.length === 0 ? (
                <div className="flex-1 flex items-center justify-center px-3">
                  <span className="text-xs text-text-dim">
                    {visibleOutgoing.length === 0
                      ? 'No sent commands yet. Say, tell, shout, OOC, and SZ commands will appear here.'
                      : 'No commands sent today — scroll up for earlier.'}
                  </span>
                </div>
              ) : (
                todayOutgoing.map((msg) => (
                  <OutgoingMessageRow
                    key={msg.id}
                    msg={msg}
                    time={formatChatTime(msg.timestamp, hour12, now)}
                    hour12={hour12}
                    fontSize={effectiveChatFontSize}
                    onDelete={deleteOutgoingMessage}
                  />
                ))
              )}
            </div>
          </>
        )}
      </div>

      {/* Clicked language tag: ping it or not, keep it out of chat */}
      {langMenu && (
        <PopoverMenu
          x={langMenu.x}
          y={langMenu.y}
          onClose={() => setLangMenu(null)}
          className="bg-bg-primary border border-border rounded shadow-lg py-1 min-w-[170px]"
        >
          <div className="px-3 py-1 text-[10px] font-mono font-semibold truncate border-b border-border-dim mb-0.5 text-purple">
            {langMenu.lang}
          </div>
          <button
            onClick={() => {
              const lang = langMenu.lang;
              if (pingEvery) {
                // Every language pings: switch to the list, without this one
                setPingEveryLanguage(false);
                if (pingLanguages.includes(lang)) togglePingLanguage(lang);
              } else {
                togglePingLanguage(lang);
              }
              setLangMenu(null);
            }}
            className="w-full px-3 py-1.5 text-[11px] text-left cursor-pointer transition-colors text-text-label hover:bg-bg-secondary/60"
          >
            {pingEvery
              ? 'Stop pinging for it (only my list pings)'
              : pingsFor(langMenu.lang, { pingEvery, pingLanguages })
                ? 'Stop pinging for it'
                : 'Ping for it'}
          </button>
          <button
            onClick={() => {
              toggleHiddenLanguage(langMenu.lang);
              setLangMenu(null);
            }}
            className="w-full px-3 py-1.5 text-[11px] text-left cursor-pointer transition-colors text-text-label hover:bg-bg-secondary/60"
          >
            {hiddenLanguages.includes(langMenu.lang) ? 'Show it in chat' : 'Keep it out of chat'}
          </button>
        </PopoverMenu>
      )}
    </div>
  );
});
