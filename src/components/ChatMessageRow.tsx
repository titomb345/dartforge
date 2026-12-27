import { memo } from 'react';
import type { ChatMessage } from '../types/chat';
import { cn } from '../lib/cn';
import { formatFullTimestamp } from '../lib/chatTime';
import { CHAT_TYPES, messageColor, OWN_NAME_COLOR, spokenTo, typeTag } from '../lib/chatView';

/** A color for each language other than common */
const LANG_COLORS: Record<string, string> = {
  magic: '#a78bfa',
  adachian: '#82aaff',
  dark_tongue: '#ef4444',
  elvish: '#50fa7b',
  dwarvish: '#f59e0b',
  undercommon: '#6272a4',
  orcish: '#e8734a',
  goblin: '#8be9fd',
  fuzzy: '#f0c866',
  spyder: '#b0b0b0',
  mohnkeetongue: '#ff9f43',
  southern: '#e6c07b',
  western: '#d4a476',
  ogre: '#b5a95e',
  troll: '#8ab87a',
  catfolk: '#f9a8d4',
  gnomish: '#36d7b7',
  northern: '#94c4e8',
  eastern: '#d4a5e5',
  braman: '#e06cb8',
  kreen: '#b8d84a',
  sasquatch: '#d4b48a',
  crabfolk: '#f08b7a',
  rowan: '#98c379',
};
const DEFAULT_LANG_COLOR = '#888888';

/** Above the first message of a day */
export function DaySeparator({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 px-2.5 pt-1.5 pb-0.5 select-none">
      <span className="text-text-dim whitespace-nowrap" style={{ fontSize: '0.82em' }}>
        {label}
      </span>
      <div className="h-px flex-1 bg-border-faint" />
    </div>
  );
}

/** Where on the page a message was clicked, and which one */
export type OpenMessageMenu = (msg: ChatMessage, x: number, y: number) => void;

/**
 * One message. The first of a turn (`head`) has a line with who, to whom and
 * when; the ones after it are only their words.
 *
 * Takes the time and the color as text, not what they are worked out from: a
 * full history is thousands of rows, and only those that change should render.
 */
export const ChatMessageRow = memo(function ChatMessageRow({
  msg,
  head,
  time,
  nameColor,
  forMe,
  plain,
  hour12,
  onMenu,
  onIdentify,
}: {
  msg: ChatMessage;
  head: boolean;
  /** What formatChatTime says for it now; empty when the row above said the same */
  time: string;
  nameColor: string;
  /** Said to the player, or with their name in it */
  forMe: boolean;
  /** Only its kind is shown: no need to mark it */
  plain: boolean;
  hour12: boolean;
  onMenu: OpenMessageMenu;
  /** Left out where that can't be said (the phone) */
  onIdentify?: (msgId: number) => void;
}) {
  const said = typeTag(msg);
  const tag = plain && said === CHAT_TYPES[msg.type].label.toUpperCase() ? null : said;
  const typeColor = messageColor(msg);
  const to = spokenTo(msg);
  const language = msg.type === 'say' || msg.type === 'shout' ? msg.language?.toLowerCase() : null;
  const small = { fontSize: '0.82em' };

  return (
    <div
      data-chat-row
      onContextMenu={(e) => {
        // (On the phone that is a long press, which marks text to copy)
        if (!onIdentify) return;
        e.preventDefault();
        onMenu(msg, e.clientX, e.clientY);
      }}
      title={head && time ? undefined : formatFullTimestamp(msg.timestamp, hour12)}
      className={cn(
        'pl-[1.7em] pr-2.5 py-px border-l-2 hover:bg-bg-secondary/60 transition-colors duration-100 min-w-0',
        head && 'mt-[4px]'
      )}
      style={{
        borderColor: forMe && !plain ? typeColor : 'transparent',
        ...(forMe && !plain && { background: `${typeColor}14` }),
      }}
    >
      {/* Where the one before it in the same turn ends */}
      {!head && (
        <div
          aria-hidden
          className="h-px w-[88%] mt-px mb-[3px]"
          style={{ background: `color-mix(in srgb, ${typeColor} 28%, transparent)` }}
        />
      )}
      <div
        className="text-text-primary break-words leading-[1.4]"
        // Names stick out to the left of everything that is said
        style={head ? { textIndent: '-1em' } : undefined}
      >
        {head && (
          <>
            {time && (
              <span
                className="float-right pl-2 text-text-dim tabular-nums select-none"
                style={{ ...small, textIndent: 0 }}
                title={formatFullTimestamp(msg.timestamp, hour12)}
              >
                {time}
              </span>
            )}
            {msg.sender !== 'Unknown' ? (
              <button
                onClick={(e) => onMenu(msg, e.clientX, e.clientY)}
                className="inline font-bold cursor-pointer hover:underline underline-offset-2 decoration-1"
                style={{ color: msg.isOwn ? OWN_NAME_COLOR : nameColor }}
              >
                {msg.isOwn ? 'You' : msg.sender}
              </button>
            ) : !onIdentify ? (
              <span className="text-text-dim">Someone</span>
            ) : (
              <button
                onClick={() => onIdentify(msg.id)}
                className="inline text-amber/80 hover:text-amber cursor-pointer transition-colors underline decoration-dotted underline-offset-2"
                title="Say whose signature this is"
              >
                who?
              </button>
            )}{' '}
            {to && (msg.type !== 'tell' || msg.isOwn) && (
              <span className={to === 'you' ? 'text-text-primary' : 'text-text-muted'}>
                <span className="text-text-dim">→</span> {to}{' '}
              </span>
            )}
            {tag && (
              <span className="font-semibold" style={{ ...small, color: typeColor }}>
                {tag}{' '}
              </span>
            )}
            {language && language !== 'common' && (
              <span
                className="opacity-80"
                style={{ ...small, color: LANG_COLORS[language] ?? DEFAULT_LANG_COLOR }}
              >
                {language.replace(/_/g, ' ')}{' '}
              </span>
            )}
          </>
        )}
        {msg.message}
      </div>
    </div>
  );
});
