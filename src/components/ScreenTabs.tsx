import { cn } from '../lib/cn';
import { PowerIcon } from './icons';

export type ScreenTab = 'live' | 'beta';

interface TabInfo {
  label: string;
  connected: boolean;
  /** Output arrived while the tab was in the background */
  unread: boolean;
  /** Shown on hover: the connection's last status */
  status: string;
  /** The tab's text color when it is the one showing */
  color: string;
}

interface ScreenTabsProps {
  active: ScreenTab;
  live: TabInfo;
  beta: TabInfo;
  onSelect: (tab: ScreenTab) => void;
  /** Connect or disconnect the beta tab's own connection */
  onBetaPower: () => void;
}

/**
 * The Live / Beta switch above the game screen, shown while the beta tab is
 * on. Each tab has its own connection; a dot shows whether it is connected,
 * and a tab in the background lights up when new text arrives on it.
 */
export function ScreenTabs({ active, live, beta, onSelect, onBetaPower }: ScreenTabsProps) {
  const tab = (key: ScreenTab, info: TabInfo) => {
    const isActive = active === key;
    return (
      <button
        key={key}
        type="button"
        onClick={() => onSelect(key)}
        title={`${info.label}: ${info.status}${isActive ? '' : '. Ctrl+Tab to switch'}`}
        className={cn(
          'flex items-center gap-1.5 px-3 py-1 rounded-t-md text-[11px] font-mono cursor-pointer transition-colors border border-b-0',
          isActive
            ? 'bg-black border-border-dim'
            : 'border-transparent text-text-dim hover:text-text-label hover:bg-bg-secondary/40'
        )}
        style={isActive ? { color: info.color } : undefined}
      >
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{
            backgroundColor: info.connected
              ? 'var(--color-connected)'
              : 'var(--color-text-dim, #666)',
            opacity: info.connected ? 1 : 0.5,
          }}
        />
        <span>{info.label}</span>
        {info.unread && !isActive && (
          <span
            aria-label="new text"
            className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse-slow"
            style={{ backgroundColor: info.color }}
          />
        )}
      </button>
    );
  };

  return (
    <div data-help-id="screen-tabs" className="flex items-end gap-0.5 px-1 pt-0.5 shrink-0">
      {tab('live', live)}
      {tab('beta', beta)}
      {active === 'beta' && (
        <button
          type="button"
          onClick={onBetaPower}
          title={beta.connected ? 'Disconnect the beta tab' : 'Connect the beta tab'}
          className={cn(
            'ml-auto mb-0.5 p-1 rounded cursor-pointer transition-colors',
            beta.connected
              ? 'text-connected hover:text-disconnected'
              : 'text-text-dim hover:text-connected'
          )}
        >
          <PowerIcon size={12} />
        </button>
      )}
    </div>
  );
}
