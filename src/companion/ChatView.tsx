import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChatMessageRow, DaySeparator } from '../components/ChatMessageRow';
import { SearchIcon, XIcon } from '../components/icons';
import { formatChatTime } from '../lib/chatTime';
import {
  CHAT_TYPES,
  concernsMe,
  dayKey,
  dayName,
  sameTurn,
  visibleChat,
  type ChatFocus,
} from '../lib/chatView';
import type { PhoneChatRules } from '../lib/companion';
import type { ChatMessage, ChatType } from '../types/chat';
import { useTold, type ChatLine } from './link';
import { Choice, IconTap, SearchField, useAtBottom } from './parts';

const VIEWS: [string, ChatFocus | null][] = [
  ['All', null],
  ...(['say', 'tell', 'sz', 'ooc'] as ChatType[]).map((type): [string, ChatFocus] => [
    CHAT_TYPES[type].label,
    { kind: 'type', type },
  ]),
  ['To me', { kind: 'me' }],
];

/** The chat as the player has it set on the computer */
export function shownChat(
  chat: ChatLine[],
  rules: PhoneChatRules,
  focus: ChatFocus | null = null,
  search = ''
): ChatLine[] {
  return visibleChat(chat, { ...rules, focus, search }) as ChatLine[];
}

export function ChatView() {
  const { chat, chatRules } = useTold('chat', 'chatRules');
  const [view, setView] = useState(0);
  const [person, setPerson] = useState<string | null>(null);
  /** Null while the field is closed */
  const [search, setSearch] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const focus = useMemo<ChatFocus | null>(
    () => (person ? { kind: 'person', name: person } : VIEWS[view][1]),
    [person, view]
  );
  const lines = useMemo(
    () => (chat && chatRules ? shownChat(chat, chatRules, focus, search ?? '') : []),
    [chat, chatRules, focus, search]
  );
  const list = useAtBottom(lines, `${view} ${person} ${search}`);
  const onName = useCallback((msg: ChatMessage) => {
    const name = msg.isOwn ? msg.to : msg.sender;
    if (name && name !== 'Unknown') setPerson(name);
  }, []);

  const rows: React.ReactNode[] = [];
  let shownTime = '';
  lines.forEach((msg, i) => {
    const before = lines[i - 1];
    if (!before || dayKey(before.timestamp) !== dayKey(msg.timestamp)) {
      rows.push(<DaySeparator key={dayKey(msg.timestamp)} label={dayName(msg.timestamp, now)} />);
    }
    const head = !before || !sameTurn(before, msg);
    const hour12 = chatRules!.hour12;
    const time = head ? formatChatTime(msg.timestamp, hour12, now) : shownTime;
    rows.push(
      <ChatMessageRow
        key={`${msg.id} ${msg.timestamp.getTime()}`}
        msg={msg}
        head={head}
        time={head && time !== shownTime ? time : ''}
        nameColor={msg.color}
        forMe={concernsMe(msg, chatRules!.me)}
        plain={focus?.kind === 'type'}
        hour12={hour12}
        onMenu={onName}
      />
    );
    if (head) shownTime = time;
  });

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center px-1 border-b border-border-subtle shrink-0">
        {search !== null ? (
          <SearchField
            text={search}
            onText={setSearch}
            onClose={() => setSearch(null)}
            placeholder="A name, a word"
          />
        ) : (
          <>
            {person ? (
              <button
                onClick={() => setPerson(null)}
                aria-label="Back to all chat"
                className="flex-1 min-w-0 h-10 flex items-center gap-2 px-2.5 text-[13px] text-text-label"
              >
                <span className="truncate">
                  With <b className="text-text-primary">{person}</b>
                </span>
                <XIcon size={13} />
              </button>
            ) : (
              <div className="flex-1 min-w-0 flex items-center overflow-x-auto scrollbar-none">
                {VIEWS.map(([name], i) => (
                  <Choice key={name} narrow on={i === view} onClick={() => setView(i)}>
                    {name}
                  </Choice>
                ))}
              </div>
            )}
            <IconTap label="Search the chat" onClick={() => setSearch('')}>
              <SearchIcon size={16} />
            </IconTap>
          </>
        )}
      </div>
      <div
        ref={list}
        id="chat-list"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-1 text-[13px]"
      >
        <div className="min-h-full flex flex-col justify-end">
          {rows}
          {lines.length === 0 && (
            <p className="m-auto p-4 text-[12px] text-text-dim">
              {!chat ? 'Waiting for the computer…' : search ? 'Nothing found' : 'Nothing yet'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
