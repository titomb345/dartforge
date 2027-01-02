/** The Mobile Companion's page: the game, and the panels around it */

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ArrowDownIcon,
  MoreVerticalIcon,
  PowerIcon,
  Volume2Icon,
  VolumeOffIcon,
} from '../components/icons';
import { PopoverMenu } from '../components/PopoverMenu';
import { TerminalThemeProvider } from '../contexts/TerminalThemeContext';
import { concernsMe } from '../lib/chatView';
import { cn } from '../lib/cn';
import { findCommands } from '../lib/commandSearch';
import type { PhoneKind } from '../lib/companion';
import type { TerminalTheme } from '../lib/defaultTheme';
import { ChatView, shownChat } from './ChatView';
import { CountersView } from './CountersView';
import { GameBox } from './GameBox';
import { link, useTold } from './link';
import { Pad } from './Pad';
import { MapOnItsWay, SearchField } from './parts';
import { RunningList } from './Running';
import { screen } from './screen';
import { SOUND_WORDS, sounds } from './sounds';
import { store, stored, storedJson } from './storage';
import { buzz, focusLine, putOnLine, useMouse, useRoom, useWatched } from './typing';
import { WhoView } from './WhoView';

/** From this width on (px) the panels stand beside the game: a phone unfolded
 *  or on its side, a tablet */
const WIDE = 700;
/** From this width on (px) all four panels stand open, on both sides of the
 *  game, whose lines of 78 letters still fit between them: a laptop */
const LARGE = 1280;
/** Two panels need this height */
const TWO_PANELS = 560;

type Panel = 'map' | 'who' | 'counters' | 'chat';
/** Top to bottom, where two are open */
const ORDER: Panel[] = ['map', 'who', 'counters', 'chat'];
const LEFT: Panel[] = ['map', 'who'];
const RIGHT: Panel[] = ['chat', 'counters'];

/** The app on the computer is another one by now, or out of reach */
const NotLoaded = () => (
  <button
    onClick={() => location.reload()}
    className="w-full p-4 text-[12px] text-text-dim text-center"
  >
    This could not be loaded. Tap to load the page again.
  </button>
);
// The maps and the lists are nearly half of the page's code, and rarely what
// one opens it for: they come once the game's text is there
const loadMap = () =>
  import('./MapView').then(
    (m) => ({ default: m.MapView }),
    () => ({ default: NotLoaded })
  );
const loadLists = () =>
  import('./AutomationView').then(
    (m) => ({ default: m.AutomationView }),
    () => ({ default: NotLoaded })
  );
const MapView = lazy(loadMap);
const AutomationView = lazy(loadLists);
setTimeout(() => {
  void loadMap();
  void loadLists();
}, 2000);

const VIEWS: Record<Panel, React.ComponentType> = {
  map: MapView,
  who: WhoView,
  counters: CountersView,
  chat: ChatView,
};

export function App() {
  const { theme, walkMode } = useTold('theme', 'walkMode');
  const room = useRoom();
  const wide = room.width >= WIDE;
  const large = room.width >= LARGE && room.full >= TWO_PANELS;
  const mouse = useMouse();

  const [automation, setAutomation] = useState<PhoneKind | null>(null);
  // The last ones opened, newest last. Two can be seen at once where there is
  // room, else the newest
  const [chosen, setChosen] = useState<Panel[] | null>(
    () => storedJson<Panel[] | null>('df-panels', null)?.filter((p) => p in VIEWS) ?? null
  );
  // (Until some were chosen: the map and the chat beside the game, once there
  // is room for them)
  const opened = chosen ?? (wide ? (['map', 'chat'] as Panel[]) : []);
  const most = wide && room.full >= TWO_PANELS ? 2 : 1;
  // (On a laptop another choice: all of them, less those that were put away)
  const [away, setAway] = useState<Panel[]>(() => storedJson<Panel[]>('df-panels-away', []) ?? []);
  const shown = large ? ORDER.filter((p) => !away.includes(p)) : opened.slice(-most);
  const toggle = (panel: Panel) => {
    // (From the lists of triggers: back to the panel, not closing it unseen)
    if (automation) {
      setAutomation(null);
      if (shown.includes(panel)) return;
    }
    if (large) {
      const next = shown.includes(panel) ? [...away, panel] : away.filter((p) => p !== panel);
      setAway(next);
      store('df-panels-away', JSON.stringify(next));
      return;
    }
    const next = !shown.includes(panel)
      ? [...opened.filter((p) => p !== panel), panel].slice(-2)
      : most === 1
        ? []
        : opened.filter((p) => p !== panel);
    setChosen(next);
    store('df-panels', JSON.stringify(next));
  };

  // The walking pad: one choice for the game alone, and one for beside a panel
  // on a narrow screen, where it leaves little of the game
  const crowded = !wide && shown.length > 0;
  const padKey = crowded ? 'df-pad-panel' : 'df-qbar';
  const [pads, setPads] = useState<Record<string, boolean>>(() => ({
    'df-qbar': stored('df-qbar') !== '0',
    'df-pad-panel': stored('df-pad-panel') === '1',
  }));
  // (Its button is not there with a mouse)
  const padOut = pads[padKey] && !mouse;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [runningOpen, setRunningOpen] = useState(false);
  const closeRunning = useCallback(() => setRunningOpen(false), []);
  const [fontSize, setFontSize] = useState(() => Number(stored('df-fontsize')) || (wide ? 14 : 13));
  const changeFont = (by: number) => {
    const size = Math.max(9, Math.min(24, fontSize + by));
    setFontSize(size);
    store('df-fontsize', String(size));
  };

  const pad = padOut && !room.keyboard && !(automation && (!wide || room.full < TWO_PANELS)) && (
    <Pad key="pad" low={room.full < 640 || crowded} mode={walkMode} />
  );
  /** Typing below an open panel: the buttons make room for the panel */
  const tight = crowded && room.keyboard;
  /** One thing takes the whole page where it is narrow: the lists of triggers,
   *  and a panel that is typed in */
  const alone =
    !wide && (automation !== null || (room.elsewhere && shown.length > 0 && !historyOpen));
  const panel = (name: Panel) => {
    const View = VIEWS[name];
    return (
      <div key={name} data-stay data-panel={name} className="ph-box flex-1 min-h-0 overflow-hidden">
        <Suspense fallback={name === 'map' && <MapOnItsWay />}>
          <View />
        </Suspense>
      </div>
    );
  };
  const panels = automation ? (
    <div key="automation" data-stay className="ph-box flex-1 min-h-0 overflow-hidden">
      <Suspense>
        <AutomationView
          kind={automation}
          onKind={setAutomation}
          onClose={() => setAutomation(null)}
        />
      </Suspense>
    </div>
  ) : (
    (large ? RIGHT : ORDER).filter((p) => shown.includes(p)).map(panel)
  );
  const left = large ? LEFT.filter((p) => shown.includes(p)) : [];
  const anyPanel = automation !== null || shown.length > left.length;

  return (
    <TerminalThemeProvider value={theme}>
      <ThemeColors theme={theme} />
      <div
        className="relative flex flex-col gap-1 p-1 text-[12px]"
        style={{
          height: room.height,
          paddingTop: 'max(4px, env(safe-area-inset-top))',
          paddingBottom: room.keyboard ? 4 : 'max(4px, env(safe-area-inset-bottom))',
        }}
      >
        <Bar
          shown={automation ? [] : shown}
          onToggle={toggle}
          fontSize={fontSize}
          onFont={changeFont}
          onAutomation={setAutomation}
        />
        <Banner />
        {/* The same parts in the same place of the tree, folded or not: what is
            typed and shown must live through unfolding the phone */}
        <div className={cn('flex-1 min-h-0 flex gap-1', wide ? 'flex-row' : 'flex-col')}>
          {left.length > 0 && (
            <div key="left" className={cn('min-h-0 flex flex-col gap-1', COLUMN)}>
              {left.map(panel)}
            </div>
          )}
          {(anyPanel || (wide && pad)) && (
            <Side
              key="side"
              wide={wide}
              large={large}
              alone={alone}
              reserved={pad ? 310 : tight ? 135 : 180}
            >
              {anyPanel ? panels : <div key="none" className="flex-1" />}
              {wide && pad}
            </Side>
          )}
          <div
            key="game"
            className={cn('flex-1 min-w-0 min-h-0 flex flex-col gap-1', alone && 'hidden')}
          >
            <Screen fontSize={fontSize} />
            <div className="relative shrink-0">
              {historyOpen && <History onClose={() => setHistoryOpen(false)} />}
              {runningOpen && <RunningList onClose={closeRunning} />}
              <GameBox
                wide={wide}
                wrap={large}
                buttons={!tight}
                pad={padOut}
                onPad={() => {
                  setPads({ ...pads, [padKey]: !padOut });
                  store(padKey, padOut ? '0' : '1');
                }}
                onHistory={() => setHistoryOpen(!historyOpen)}
                mouse={mouse}
                running={runningOpen}
                onRunning={() => setRunningOpen(!runningOpen)}
              />
            </div>
          </div>
          {!wide && pad}
        </div>
      </div>
    </TerminalThemeProvider>
  );
}

/** Earlier commands listed at once: older ones are found by the search */
const HISTORY_SHOWN = 200;
/** One beside the game on a laptop */
const COLUMN = 'shrink-0 w-[clamp(290px,21vw,420px)]';

/** The game's sixteen colors as CSS variables, for its text (companion.css) */
function ThemeColors({ theme }: { theme: TerminalTheme }) {
  useEffect(() => {
    const { style } = document.documentElement;
    style.setProperty('--out-fg', theme.foreground);
    for (const [slot, color] of Object.entries(theme)) {
      const name = slot.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      style.setProperty(`--ansi-${name}`, color);
    }
  }, [theme]);
  return null;
}

/**
 * The open panels: right of the game where the page is wide, else above it and
 * as high as the player drags them.
 */
function Side({
  wide,
  large,
  alone,
  reserved,
  children,
}: {
  wide: boolean;
  /** There is one on the other side too */
  large: boolean;
  /** The game is hidden: all of the page is for this */
  alone: boolean;
  /** What the bars and the pad take of a narrow page (px) */
  reserved: number;
  children: React.ReactNode;
}) {
  const [share, setShare] = useState(() => Number(stored('df-split')) || 0.44);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; height: number; all: number } | null>(null);
  return (
    <>
      <div
        ref={box}
        className={cn(
          'min-h-0 flex flex-col gap-1',
          large
            ? cn('order-1', COLUMN)
            : wide
              ? 'order-1 w-[38%] min-w-[300px] max-w-[420px]'
              : 'shrink-0'
        )}
        style={
          wide
            ? undefined
            : alone
              ? { flex: 1 }
              : { height: `calc((100% - ${reserved}px) * ${share})` }
        }
      >
        {children}
      </div>
      {!alone && !wide && (
        <div
          data-stay
          role="separator"
          aria-label="Drag to make the panel higher or lower"
          className="relative z-10 shrink-0 h-3 -my-1 grid place-items-center before:absolute before:-inset-y-2 before:inset-x-0"
          style={{ touchAction: 'none' }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const height = box.current!.offsetHeight;
            drag.current = { y: e.clientY, height, all: height / share };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const next = (d.height + e.clientY - d.y) / d.all;
            setShare(Math.max(0.2, Math.min(0.8, next)));
          }}
          onPointerUp={() => {
            drag.current = null;
            store('df-split', String(share));
          }}
          onPointerCancel={() => (drag.current = null)}
        >
          <span className="w-11 h-1 rounded-full bg-[#3a3a3a]" />
        </div>
      )}
    </>
  );
}

/** Tells the player has not had on the page yet */
function useUnread(open: boolean): number {
  const { chat, chatRules } = useTold('chat', 'chatRules');
  const [seen, setSeen] = useState(() => Number(stored('df-chat-seen')) || Date.now());
  const newest = chat?.[chat.length - 1]?.timestamp.getTime() ?? 0;
  const unread = useMemo(() => {
    if (!chat || !chatRules || open) return 0;
    return shownChat(
      chat.filter((m) => m.timestamp.getTime() > seen),
      chatRules
    ).filter((m) => (m.type === 'tell' || m.type === 'sz') && concernsMe(m, chatRules.me)).length;
  }, [chat, chatRules, open, seen]);
  useEffect(() => {
    if (!open || newest <= seen) return;
    setSeen(newest);
    store('df-chat-seen', String(newest));
  }, [open, newest, seen]);
  return unread;
}

function Bar({
  shown,
  onToggle,
  fontSize,
  onFont,
  onAutomation,
}: {
  shown: Panel[];
  onToggle: (panel: Panel) => void;
  fontSize: number;
  onFont: (by: number) => void;
  onAutomation: (kind: PhoneKind) => void;
}) {
  const told = useTold('linked', 'inGame', 'who');
  const watched = useWatched();
  const unread = useUnread(shown.includes('chat') && watched);
  // (For who is in another tab)
  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) DartForge` : 'DartForge';
  }, [unread]);
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);
  const state = !told.linked ? 'no computer' : told.inGame ? 'in the game' : 'not in the game';
  const tab = (panel: Panel, name: string, beside?: React.ReactNode) => {
    const on = shown.includes(panel);
    return (
      <button
        aria-pressed={on}
        onClick={() => onToggle(panel)}
        className={cn(
          'relative h-11 min-w-8 px-[9px] flex items-center justify-center gap-1.5 text-[13px] shrink-0',
          'max-[374px]:px-[5px] max-[374px]:gap-1 max-[374px]:text-[12px]',
          on ? 'text-white font-semibold' : 'text-text-label'
        )}
      >
        {name}
        {beside}
        {on && (
          <span className="absolute inset-x-[9px] max-[374px]:inset-x-[5px] bottom-2 h-[1.5px] bg-[#ddd]" />
        )}
      </button>
    );
  };
  return (
    <div id="bar" data-stay className="ph-box shrink-0 h-11 flex items-center pl-3 pr-0.5">
      <span
        role="status"
        aria-label={state}
        title={state}
        className={cn(
          'w-2 h-2 rounded-full mr-1.5 shrink-0',
          !told.linked ? 'bg-disconnected' : told.inGame ? 'bg-connected' : 'bg-amber'
        )}
      />
      {tab(
        'chat',
        'Chat',
        unread > 0 && (
          <span className="px-[5px] py-px rounded-full bg-[#f472b6] text-[#111] text-[10px] font-bold">
            {unread}
          </span>
        )
      )}
      {tab('map', 'Map')}
      {tab(
        'who',
        'Who',
        !!told.who?.players.length && (
          <span className="text-[10px] font-normal text-[#888]">{told.who.players.length}</span>
        )
      )}
      {tab('counters', 'Counters')}
      <span className="flex-1" />
      <Speaker />
      <button
        aria-label="More"
        title="More"
        onClick={(e) => {
          const { bottom } = e.currentTarget.getBoundingClientRect();
          setMenu({ top: bottom + 4, right: 6 });
        }}
        className="w-10 h-11 grid place-items-center text-[#999] shrink-0"
      >
        <MoreVerticalIcon size={18} />
      </button>
      {menu && (
        <PopoverMenu
          {...menu}
          onClose={() => setMenu(null)}
          className="w-56 py-1.5 rounded-lg bg-[#161616] border border-[#333] shadow-lg text-[13.5px]"
        >
          {/* (The menu stays: one tap is rarely enough) */}
          <div className="flex items-center pl-3.5 pr-1.5 h-11">
            <span className="flex-1">Game text</span>
            <button aria-label="Smaller text" onClick={() => onFont(-1)} className="w-10 h-10">
              A−
            </button>
            <span className="w-6 text-center text-text-dim tabular-nums">{fontSize}</span>
            <button
              aria-label="Larger text"
              onClick={() => onFont(1)}
              className="w-10 h-10 text-[16px]"
            >
              A+
            </button>
          </div>
          {(
            [
              ['Triggers', () => onAutomation('trigger')],
              ['Aliases', () => onAutomation('alias')],
              ['Clear the screen', screen.clear],
              [told.inGame ? 'Leave the game' : 'Connect to the game', link.power],
            ] as const
          ).map(([name, act], i) => (
            <button
              key={name}
              onClick={() => {
                setMenu(null);
                act();
              }}
              className={cn(
                'w-full h-11 px-3.5 flex items-center justify-between text-left active:bg-white/10',
                (i === 0 || i === 2) && 'border-t border-[#262626]',
                i === 3 && (told.inGame ? 'text-[#f08a80]' : 'text-green')
              )}
            >
              {name}
              {i === 3 && <PowerIcon size={15} />}
            </button>
          ))}
        </PopoverMenu>
      )}
    </div>
  );
}

function Speaker() {
  const state = useSyncExternalStore(sounds.subscribe, sounds.state);
  if (state === 'none') return null;
  return (
    <button
      id="sound-btn"
      title={SOUND_WORDS[state]}
      aria-label={SOUND_WORDS[state]}
      onClick={() => {
        buzz(15);
        sounds.toggle();
      }}
      className={cn(
        'w-10 h-11 grid place-items-center shrink-0',
        state === 'on' ? 'text-cyan' : 'text-[#777]'
      )}
    >
      {state === 'off' ? <VolumeOffIcon size={16} /> : <Volume2Icon size={16} />}
    </button>
  );
}

/** Says what is wrong with the connection, and mends it when tapped */
function Banner() {
  const { linked, turnedOff, refused, inGame } = useTold(
    'linked',
    'turnedOff',
    'refused',
    'inGame'
  );
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (!refused) return;
    setFlash(refused);
    const timer = setTimeout(() => setFlash(0), 2500);
    return () => clearTimeout(timer);
  }, [refused]);
  // (Not for the moment a page takes to connect)
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (linked) return setLate(false);
    const timer = setTimeout(() => setLate(true), 1500);
    return () => clearTimeout(timer);
  }, [linked]);
  const text = turnedOff
    ? 'The Companion was turned off on the computer. Tap to try again.'
    : !linked && (late || flash > 0)
      ? 'No connection to the computer. Tap to try again.'
      : linked && !inGame && flash > 0
        ? 'DartForge is not in the game. Tap to connect.'
        : null;
  if (!text) return null;
  return (
    <button
      id="banner"
      onClick={() => {
        buzz();
        if (linked) link.power();
        else link.again();
      }}
      className="shrink-0 min-h-10 px-3 py-2 rounded-lg bg-[#3a1d1d] text-[#ffb4ab] text-[12.5px] text-center"
    >
      {text}
    </button>
  );
}

function Screen({ fontSize }: { fontSize: number }) {
  const following = useSyncExternalStore(screen.subscribe, screen.isFollowing);
  const hasText = useSyncExternalStore(screen.subscribe, screen.hasText);
  return (
    <div className="relative flex-1 min-h-0 rounded-lg overflow-hidden bg-black">
      <div
        id="output"
        ref={screen.attach}
        className="absolute inset-0 overflow-y-auto overscroll-contain px-2.5 py-2 whitespace-pre-wrap break-words leading-[1.25] select-text"
        style={{ fontSize }}
      />
      {!hasText && (
        <p className="absolute inset-0 grid place-items-center text-text-dim pointer-events-none">
          Waiting for the game…
        </p>
      )}
      {!following && (
        <button
          id="to-end"
          onClick={screen.toEnd}
          className="absolute right-3 bottom-3 h-9 px-3 rounded-full bg-[#262626ee] border border-[#444] flex items-center gap-1.5 text-[12px]"
        >
          <ArrowDownIcon size={13} /> Newest
        </button>
      )}
    </div>
  );
}

/** The commands sent before: a tap puts one on the line */
function History({ onClose }: { onClose: () => void }) {
  const { history } = useTold('history');
  const [text, setText] = useState('');
  const room = useRoom();
  const mouse = useMouse();
  const list = useRef<HTMLDivElement>(null);
  const found = useMemo(() => findCommands(history, text), [history, text]);
  // Opened, and after each search: at the newest
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [text, room.height]);
  const pick = (command: string) => {
    putOnLine(command);
    onClose();
  };
  return (
    <>
      <div data-stay className="fixed inset-0 z-10" onClick={onClose} />
      <div
        data-stay
        id="history"
        className="absolute z-20 inset-x-0 bottom-full mb-1 flex flex-col rounded-lg bg-[#161616] border border-[#333]"
        // (The keyboard leaves little of the page while something is searched)
        style={{ maxHeight: Math.min(room.full * 0.45, room.height - 130) }}
      >
        <div ref={list} className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-1">
          {found.length === 0 && (
            <p className="p-3 text-text-dim">
              {text.trim()
                ? 'You sent nothing like that'
                : 'Nothing sent yet. What you send is listed here.'}
            </p>
          )}
          {found
            .slice(0, HISTORY_SHOWN)
            .reverse()
            .map((command, i) => (
              <button
                key={i}
                onClick={() => pick(command)}
                className="block w-full min-h-10 px-3.5 text-left text-[13.5px] truncate active:bg-white/10 hover:bg-white/5"
              >
                {command}
              </button>
            ))}
        </div>
        {history.length > 0 && (
          <div className="shrink-0 flex border-t border-[#333]">
            <SearchField
              text={text}
              onText={setText}
              onClose={onClose}
              onEnter={() => found[0] !== undefined && pick(found[0])}
              // (On a phone the keyboard would cover what one came to tap)
              focused={mouse}
              placeholder="Search your commands"
            />
          </div>
        )}
      </div>
    </>
  );
}

// (A real keyboard types right away, as on the computer)
if (matchMedia('(pointer: fine)').matches) setTimeout(focusLine);
