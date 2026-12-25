import { memo, useMemo, useState } from 'react';
import type { PinnablePanelProps } from '../types';
import type { ThemeColorKey } from '../lib/defaultTheme';
import type { WhoPlayer, WhoSnapshot } from '../lib/whoPatterns';
import type { WhoTitleMapping } from '../types/whoTitleMap';
import { cn } from '../lib/cn';
import { panelRootClass } from '../lib/panelUtils';
import { likelyFlag, readWhoName } from '../lib/social';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSocialContext } from '../contexts/SocialContext';
import { titleParts } from '../lib/nameColors';
import { useTerminalTheme } from '../contexts/TerminalThemeContext';
import { useWhoContext } from '../contexts/WhoContext';
import { useWhoTitleContext } from '../contexts/WhoTitleContext';
import { useNameColor } from '../hooks/useNameColor';
import { FontSizeControl } from './FontSizeControl';
import { GuildFlag } from './GuildFlag';
import { GearIcon, RotateCcwIcon, WhoIcon } from './icons';
import { MenuButton, menuItemClass, panelIconClass } from './MenuButton';
import { PanelHeader } from './PanelHeader';
import { PersonCard, type CardTarget } from './PersonCard';
import { RosterTab } from './RosterTab';

const STATE_THEME_COLORS: Record<string, ThemeColorKey> = {
  vibrant: 'brightGreen',
  distant: 'brightYellow',
  receptive: 'brightBlue',
  dim: 'brightRed',
};

/** States with no matching ANSI theme slot use a fixed accent color. */
const STATE_FIXED_COLORS: Record<string, string> = {
  engaged: '#f97316',
};

type Tab = 'who' | 'social';
const TAB_KEY = 'socialTab';

export const WhoPanel = memo(function WhoPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const { snapshot, refresh } = useWhoContext();
  const { resolveTitle } = useWhoTitleContext();
  const { panelFontSize, whoFontSize, updateWhoFontSize } = useAppSettingsContext();
  const fontSize = whoFontSize ?? panelFontSize;
  const [tab, setTab] = useState<Tab>(() =>
    localStorage.getItem(TAB_KEY) === 'social' ? 'social' : 'who'
  );
  const [card, setCard] = useState<CardTarget | null>(null);

  const online = useMemo(() => {
    const names = new Map<string, string | undefined>();
    for (const { name: listed } of snapshot?.players ?? []) {
      const real = readWhoName(listed);
      if (real) names.set(real.name.toLowerCase(), undefined);
      else {
        const mapping = resolveTitle(listed);
        // (Seen under their own name too: that one counts)
        const key = mapping?.confirmed ? mapping.playerName.toLowerCase() : null;
        if (key && !names.has(key)) names.set(key, listed);
      }
    }
    return names;
  }, [snapshot, resolveTitle]);

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={
          <span className="shrink-0">
            <WhoIcon size={12} />
          </span>
        }
        title={
          <span className="flex items-center gap-2.5">
            {(['who', 'social'] as const).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  localStorage.setItem(TAB_KEY, t);
                }}
                aria-pressed={tab === t}
                title={t === 'who' ? "Who's on now" : 'The castles and guilds, and who is in them'}
                className={cn(
                  'border-b cursor-pointer',
                  tab === t
                    ? 'text-text-heading border-cyan'
                    : 'text-text-dim border-transparent hover:text-text-label'
                )}
              >
                {t === 'who' ? 'Who' : 'Social'}
              </button>
            ))}
          </span>
        }
        badge={
          <span className="flex items-center">
            <button onClick={refresh} title="Refresh the who list" className={panelIconClass}>
              <RotateCcwIcon size={11} />
            </button>
            <MenuButton icon={<GearIcon size={12} />} title="Text size" className="min-w-[200px]">
              {() => (
                <div className={cn(menuItemClass, 'justify-between cursor-default')}>
                  Text size
                  <FontSizeControl
                    value={fontSize}
                    onChange={updateWhoFontSize}
                    onReset={whoFontSize !== null ? () => updateWhoFontSize(null) : undefined}
                    globalValue={panelFontSize}
                  />
                </div>
              )}
            </MenuButton>
          </span>
        }
        panel="who"
        mode={mode}
      />

      {tab === 'social' ? (
        <RosterTab online={online} fontSize={fontSize} onOpen={setCard} />
      ) : !snapshot ? (
        <div className="flex-1 flex items-center justify-center text-[11px] text-text-dim">
          Not connected
        </div>
      ) : (
        <>
          <div
            className="panel-content flex-1 min-h-0 overflow-y-auto py-1"
            style={{ fontSize: fontSize + 'px' }}
          >
            {snapshot.players.map((player, i) => (
              <PlayerRow
                key={`${player.name}-${i}`}
                player={player}
                mapping={readWhoName(player.name) ? null : resolveTitle(player.name)}
                onOpen={setCard}
              />
            ))}
          </div>
          <Footer snapshot={snapshot} />
        </>
      )}

      {card && <PersonCard target={card} onClose={() => setCard(null)} />}
    </div>
  );
});

/** A who title in the colors its owner gave it */
function WhoTitle({ player }: { player: WhoPlayer }) {
  const theme = useTerminalTheme();
  return (
    <span data-who-title className="text-text-label">
      {titleParts(player, theme).map(({ text, color, bg }, i) => (
        <span key={i} style={{ color: color ?? undefined, background: bg ?? undefined }}>
          {text}
        </span>
      ))}
    </span>
  );
}

function PlayerRow({
  player,
  mapping,
  onOpen,
}: {
  player: WhoPlayer;
  /** Who is behind the title, when it is one */
  mapping: WhoTitleMapping | null;
  onOpen: (target: CardTarget) => void;
}) {
  const { book } = useSocialContext();
  const colorOf = useNameColor();
  const real = readWhoName(player.name);
  const name = real?.name ?? mapping?.playerName ?? null;
  const flag = player.guild ?? (name && likelyFlag(book, name));
  const color = name ? colorOf(name, real && player.nameColor) : undefined;

  return (
    <button
      data-who-row={player.name}
      onClick={(e) =>
        onOpen({
          name,
          title: real ? undefined : player.name,
          online: true,
          x: e.clientX,
          y: e.clientY,
        })
      }
      title={name ? undefined : 'Click to say who this is'}
      className="w-full flex items-center gap-1.5 px-3 py-[2.5px] text-left font-mono hover:bg-bg-hover/50 cursor-pointer transition-colors"
    >
      {/* Fixed width so the names line up */}
      <span className="w-8 shrink-0 flex justify-end">
        {flag && (
          <span
            className={cn('flex', !player.guild && 'opacity-55')}
            title={player.guild ? undefined : 'Not flying it now: known from before'}
          >
            <GuildFlag tag={flag} drawn={player.flag} />
          </span>
        )}
      </span>
      <span className="flex-1 min-w-0 truncate text-text-dim">
        {name ? (
          <>
            {real?.honor && (
              <span className="opacity-80 text-text-primary" style={{ color }}>
                {real.honor}{' '}
              </span>
            )}
            <span className="text-text-primary" style={{ color }}>
              {name}
              {mapping && !mapping.confirmed && '?'}
            </span>{' '}
            {real ? (
              <span className="text-[11px]">the {real.race}</span>
            ) : (
              <WhoTitle player={player} />
            )}
          </>
        ) : (
          <>
            <WhoTitle player={player} />
            <span className="ml-1.5 px-1 rounded border border-border-dim text-[10px]">?</span>
          </>
        )}
      </span>
      <State state={player.state} />
    </button>
  );
}

function State({ state }: { state: WhoPlayer['state'] }) {
  const theme = useTerminalTheme();
  const color = STATE_FIXED_COLORS[state] ?? theme[STATE_THEME_COLORS[state] ?? 'white'];
  return (
    <span className="shrink-0 flex items-center gap-1.5" title={state}>
      {state !== 'vibrant' && (
        <span className="text-[10px]" style={{ color }}>
          {state}
        </span>
      )}
      <span className="w-[6px] h-[6px] rounded-full" style={{ backgroundColor: color }} />
    </span>
  );
}

/** "8 days 19 hours 24 minutes" as "8d 19h" */
const shortSpan = (text: string) =>
  [...text.matchAll(/(\d+) (day|hour|minute)/g)]
    .slice(0, 2)
    .map((m) => m[1] + m[2][0])
    .join(' ') || text;

function Footer({ snapshot: s }: { snapshot: WhoSnapshot }) {
  const time = new Date(s.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const rest = [
    s.activeToday != null && `${s.activeToday} today`,
    s.renewedAgo && `up ${shortSpan(s.renewedAgo)}`,
  ].filter(Boolean);
  return (
    <div
      className="shrink-0 flex justify-between gap-2 px-3 py-1 border-t border-border-subtle text-[9.5px] font-mono text-text-dim whitespace-nowrap overflow-hidden"
      title={[
        `Updated ${time}`,
        s.activeThisMonth != null && `${s.activeThisMonth} characters this month`,
        s.renewedAgo && `The game last restarted ${s.renewedAgo.trim()} ago`,
      ]
        .filter(Boolean)
        .join('\n')}
    >
      <span>
        {s.players.length} shown
        {s.totalEstimated != null && ` of about ${s.totalEstimated} on`}
      </span>
      <span>{rest.join(' · ')}</span>
    </div>
  );
}
