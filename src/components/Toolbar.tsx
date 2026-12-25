import { memo, useCallback, useEffect, useState, type ReactNode } from 'react';
import { IconButton } from './IconButton';
import { DropboxButton } from './DropboxButton';
import {
  PaletteIcon,
  PowerIcon,
  TrendingUpIcon,
  ChatIcon,
  CounterIcon,
  AliasIcon,
  TriggerIcon,
  TimerIcon,
  VariableIcon,
  CodeIcon,
  NotesIcon,
  GearIcon,
  CoinIcon,
  WhoIcon,
  MapIcon,
  AllocIcon,
  BabelIcon,
  HelpIcon,
  CameraIcon,
  LogIcon,
  MacroIcon,
  BodyIcon,
  SmartphoneIcon,
  PlayIcon,
  PauseIcon,
} from './icons';
import { useStopped } from '../hooks/useAutomationRuns';
import { automationRuns } from '../lib/automationRuns';
import { getPlatform } from '../lib/platform';
import type { Panel, PinnablePanel } from '../types';
import { shortcutLabel } from '../lib/panelShortcuts';
import { PANEL_ACCENT, ACTION_ACCENT } from '../lib/accents';
import { keepCommandFocus } from '../lib/commandFocus';
import { charDisplayName } from '../lib/panelUtils';
import { cn } from '../lib/cn';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import { menuClass, menuItemClass, menuLineClass } from './MenuButton';
import { PopoverMenu } from './PopoverMenu';
import { StorageModeButton } from './StorageModeButton';

interface ToolbarProps {
  connected: boolean;
  /** Who is logged in */
  character: string | null;
  /** The backend's connection status, e.g. "Connected to dartmud.com:2526, encrypted" */
  statusMessage?: string;
  /** Phones currently on the Mobile Companion. */
  companionClients?: number;
  onReconnect: () => void;
  onDisconnect: () => void;
  onScreenshot: () => void;
}

/** In the order of Ctrl+1 to Ctrl+9 (lib/panelShortcuts.ts) */
const GAME_PANELS: { id: PinnablePanel; label: string; name?: string; icon: ReactNode }[] = [
  { id: 'who', label: 'Social', icon: <WhoIcon size={13} /> },
  { id: 'chat', label: 'Chat', icon: <ChatIcon size={13} /> },
  { id: 'counter', label: 'Counters', icon: <CounterIcon size={13} /> },
  { id: 'skills', label: 'Skills', icon: <TrendingUpIcon size={13} /> },
  { id: 'notes', label: 'Notes', icon: <NotesIcon size={13} /> },
  { id: 'map', label: 'Map', icon: <MapIcon size={13} /> },
  { id: 'alloc', label: 'Allocs', name: 'Allocations', icon: <AllocIcon size={13} /> },
  { id: 'body', label: 'Body', icon: <BodyIcon size={13} /> },
  { id: 'currency', label: 'Currency', icon: <CoinIcon size={13} /> },
  { id: 'babel', label: 'Babel', icon: <BabelIcon size={13} /> },
];

interface MenuEntry {
  id: Panel | 'screenshot';
  label: string;
  about: string;
  icon: ReactNode;
}

const AUTOMATION: MenuEntry[] = [
  {
    id: 'aliases',
    label: 'Aliases',
    about: 'Short words for long commands',
    icon: <AliasIcon size={14} />,
  },
  {
    id: 'triggers',
    label: 'Triggers',
    about: 'React to what the game says',
    icon: <TriggerIcon size={14} />,
  },
  {
    id: 'timers',
    label: 'Timers',
    about: 'Do something every so often',
    icon: <TimerIcon size={14} />,
  },
  { id: 'macros', label: 'Macros', about: 'Commands on a key', icon: <MacroIcon size={14} /> },
  {
    id: 'variables',
    label: 'Variables',
    about: 'Values your commands can use',
    icon: <VariableIcon size={14} />,
  },
  {
    id: 'scripts',
    label: 'Shared script',
    about: 'Functions your scripts share',
    icon: <CodeIcon size={14} />,
  },
];

const APP: MenuEntry[] = [
  { id: 'settings', label: 'Settings', about: '', icon: <GearIcon size={14} /> },
  {
    id: 'appearance',
    label: 'Look',
    about: 'Colors, fonts, layout',
    icon: <PaletteIcon size={14} />,
  },
  { id: 'logs', label: 'Session logs', about: '', icon: <LogIcon size={14} /> },
  { id: 'screenshot', label: 'Screenshot', about: '', icon: <CameraIcon size={14} /> },
  { id: 'help', label: 'Guide', about: '', icon: <HelpIcon size={14} /> },
];

const MENU_GAP = 6;
/** With one menu open, a click on another button of the bar counts at once */
const THROUGH = '.toolbar button:not([aria-expanded="true"])';

/** A menu under the button that was clicked, lined up with its right edge */
function useBarMenu() {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  // A panel opened with its key: the menu must not lie over it
  const { activePanel } = usePanelContext();
  useEffect(() => close(), [activePanel, close]);
  const open = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt({ top: box.bottom + MENU_GAP, right: window.innerWidth - box.right });
  }, []);
  return { at, open, close };
}

function MenuOfPanels({
  label,
  title,
  icon,
  accent,
  entries,
  onScreenshot,
  children,
}: {
  label: string;
  title: string;
  icon: ReactNode;
  accent: string;
  entries: MenuEntry[];
  onScreenshot?: () => void;
  /** More lines, under the panels */
  children?: (close: () => void) => ReactNode;
}) {
  const { activePanel, togglePanel } = usePanelContext();
  const { at, open, close } = useBarMenu();
  return (
    <>
      <IconButton
        icon={icon}
        label={label}
        title={title}
        accent={accent}
        menu
        expanded={at !== null}
        toggled={at !== null || entries.some((e) => e.id === activePanel)}
        helpId={entries.map((e) => `toolbar-${e.id}`).join(' ')}
        onClick={open}
      />
      {at && (
        <PopoverMenu
          {...at}
          onClose={close}
          through={THROUGH}
          className={cn(menuClass, 'min-w-[270px] max-w-none')}
        >
          {entries.map(({ id, label: name, about, icon: sign }) => (
            <button
              key={id}
              onClick={() => {
                close();
                if (id === 'screenshot') onScreenshot?.();
                else togglePanel(id);
              }}
              className={cn(
                menuItemClass,
                'px-2.5 py-1.5 gap-2.5',
                id === activePanel && 'bg-text-primary/5'
              )}
            >
              <span
                className="flex shrink-0"
                style={{ color: id === 'screenshot' ? ACTION_ACCENT.screenshot : PANEL_ACCENT[id] }}
              >
                {sign}
              </span>
              <span className="flex-1">
                <span className="block text-[12px] text-text-heading">{name}</span>
                {about && <span className="block text-[10px] text-text-dim">{about}</span>}
              </span>
              <span className="text-[10px] text-text-dim">
                {id === 'screenshot' ? 'Ctrl+Shift+S' : shortcutLabel(id)}
              </span>
            </button>
          ))}
          {children?.(close)}
        </PopoverMenu>
      )}
    </>
  );
}

/** Stops everything that runs by itself, or lets it run again */
function StopAll({ close }: { close: () => void }) {
  const stopped = useStopped();
  return (
    <>
      <div className={menuLineClass} />
      <button
        onClick={() => {
          if (stopped) automationRuns.startAll();
          else automationRuns.stopAll();
          close();
        }}
        className={cn(menuItemClass, 'px-2.5 py-1.5 gap-2.5')}
      >
        <span className="flex shrink-0 text-amber">
          {stopped ? <PlayIcon size={14} /> : <PauseIcon size={14} />}
        </span>
        <span className="block text-[12px] text-text-heading">
          {stopped ? 'Start triggers and timers again' : 'Stop all triggers and timers'}
        </span>
      </button>
    </>
  );
}

/** Who is on. Leaving the game is in a menu, so no single click does it */
function Connection({
  connected,
  character,
  statusMessage,
  onReconnect,
  onDisconnect,
}: Omit<ToolbarProps, 'companionClients' | 'onScreenshot'>) {
  const { at, open, close } = useBarMenu();
  const label = !connected ? 'Offline' : character ? charDisplayName(character) : 'Online';
  return (
    <>
      <button
        onClick={connected ? open : onReconnect}
        title={connected ? statusMessage || 'Connected' : 'Offline. Click to connect'}
        aria-haspopup={connected ? 'menu' : undefined}
        aria-expanded={connected ? at !== null : undefined}
        data-help-id="toolbar-power"
        className={cn(
          // (One width for every name and for none: the panels beside it stay put)
          'flex items-center gap-[7px] w-[106px] shrink-0 h-6 px-2 rounded-[6px] text-[12px] select-none cursor-pointer',
          'transition-colors duration-150 motion-reduce:transition-none hover:bg-text-primary/5',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-text-dim',
          connected ? 'text-text-label' : 'text-disconnected'
        )}
      >
        <span
          className={cn(
            'shrink-0 w-[7px] h-[7px] rounded-full',
            connected
              ? 'bg-connected shadow-[0_0_6px_var(--color-connected)]'
              : 'bg-disconnected shadow-[0_0_6px_var(--color-disconnected)]'
          )}
        />
        <span className="truncate">{label}</span>
      </button>
      {at && connected && (
        <PopoverMenu
          {...at}
          onClose={close}
          through={THROUGH}
          className={cn(menuClass, 'max-w-[280px]')}
        >
          {statusMessage && <div className="px-2.5 py-1 text-text-dim">{statusMessage}</div>}
          <button
            onClick={() => {
              close();
              onDisconnect();
            }}
            className={cn(menuItemClass, 'px-2.5')}
          >
            <PowerIcon size={12} />
            Disconnect
          </button>
        </PopoverMenu>
      )}
    </>
  );
}

const Rule = () => <span className="w-px h-4 bg-border-dim mx-2 shrink-0" />;

export const Toolbar = memo(function Toolbar({
  companionClients = 0,
  onScreenshot,
  ...connection
}: ToolbarProps) {
  // A portrait window is narrow: the bar keeps the names and takes a second
  // line where it must, instead of dropping them
  const { activePanel, togglePanel, isPinned, portrait } = usePanelContext();

  return (
    <div className="toolbar shrink-0" onMouseDown={keepCommandFocus}>
      <div
        className={cn(
          'toolbar-row flex items-center gap-x-0.5 px-1.5 py-1 bg-bg-primary rounded-lg',
          portrait && 'toolbar-stacked flex-wrap gap-y-1'
        )}
      >
        <Connection {...connection} />
        <Rule />

        {GAME_PANELS.map(({ id, label, name = label, icon }) => (
          <IconButton
            key={id}
            icon={icon}
            label={label}
            title={`${name} (${shortcutLabel(id)})`}
            accent={PANEL_ACCENT[id]}
            helpId={`toolbar-${id === 'counter' ? 'counters' : id}`}
            toggled={activePanel === id}
            pinned={isPinned(id)}
            onClick={() => togglePanel(id)}
          />
        ))}

        <div className="flex items-center gap-x-0.5 ml-auto">
          {companionClients > 0 && (
            <span
              className="mr-2 flex items-center gap-1 text-[10px] text-text-muted select-none"
              title={`${companionClients} phone${companionClients === 1 ? '' : 's'} on the Mobile Companion`}
            >
              <SmartphoneIcon size={12} />
              <span>{companionClients}</span>
            </span>
          )}
          {getPlatform() === 'web' && (
            <div className="flex items-center gap-1 mr-1.5">
              <DropboxButton />
              <StorageModeButton />
            </div>
          )}
          <MenuOfPanels
            label="Automation"
            title="Aliases, triggers, timers, macros, variables and scripts"
            icon={<TriggerIcon size={13} />}
            accent={PANEL_ACCENT.triggers}
            entries={AUTOMATION}
          >
            {(close) => <StopAll close={close} />}
          </MenuOfPanels>
          <MenuOfPanels
            label="DartForge"
            title="Settings, look, session logs, screenshot and the guide"
            icon={<GearIcon size={13} />}
            accent={PANEL_ACCENT.settings}
            entries={APP}
            onScreenshot={onScreenshot}
          />
        </div>
      </div>
    </div>
  );
});
