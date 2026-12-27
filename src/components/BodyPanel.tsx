/**
 * BodyPanel — the player's body in four tabs: drawn part by part
 * (BodyFigure), as a list, what is worn, and the stats (StatsTab). How each part is comes from GMCP
 * Char.Body, what is held and worn from the loadout (lib/loadout.ts), where
 * hits land and who is fought from lib/bodyFight.ts. Words are the game's own
 * ("in perfect health", "supine"), in the game's colors once it has drawn them.
 */

import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PinnablePanelProps } from '../types';
import { cn } from '../lib/cn';
import { panelRootClass } from '../lib/panelUtils';
import { mudColorToCss } from '../lib/ansiColorExtract';
import { conditionColor, partColor, partLabel, type BodyPart } from '../lib/gmcpBody';
import { drawBody } from '../lib/bodyShapes';
import type { Foe, PartHits } from '../lib/bodyFight';
import { HEALTH_LEVELS } from '../lib/healthPatterns';
import { canonItem, type LimbState, type LoadoutState } from '../lib/loadout';
import { useLoadoutContext } from '../contexts/LoadoutContext';
import { useBodyFightContext } from '../contexts/BodyFightContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useTerminalTheme } from '../contexts/TerminalThemeContext';
import { BodyIcon, RotateCcwIcon } from './icons';
import { PanelHeader } from './PanelHeader';
import { panelIconClass } from './MenuButton';
import { readable } from '../lib/readable';
import { aboutPart, BodyFigure } from './BodyFigure';
import { StatsTab } from './StatsTab';

const TABS = [
  { id: 'body', label: 'Body', title: 'Your body, drawn' },
  { id: 'list', label: 'List', title: 'Every part, its health and what it holds' },
  { id: 'worn', label: 'Worn', title: 'Your armor and clothes' },
  { id: 'stats', label: 'Stats', title: 'Your stats, and what is not as usual' },
] as const;
type Tab = (typeof TABS)[number]['id'];
const TAB_KEY = 'bodyTab';

export const BodyPanel = memo(function BodyPanel({ mode = 'slideout' }: PinnablePanelProps) {
  const {
    body,
    state,
    healthColors,
    refreshHands,
    refreshFull,
    stats,
    refreshStats,
    setUsualStats,
  } = useLoadoutContext();
  const { hits, foes, posture } = useBodyFightContext();
  const { panelFontSize } = useAppSettingsContext();
  const theme = useTerminalTheme();
  const [tab, setTab] = useState<Tab>(
    () => TABS.find((t) => t.id === localStorage.getItem(TAB_KEY))?.id ?? 'body'
  );

  const healthColor = useCallback(
    (words: string | null) =>
      mudColorToCss(words ? healthColors[words] : null, theme) ?? conditionColor(words),
    [healthColors, theme]
  );
  const colorOf = useCallback(
    (part: BodyPart) => (part.status === 'ok' ? healthColor(part.condition) : partColor(part)),
    [healthColor]
  );

  const ofBody = tab === 'body' || tab === 'list';
  const text = { fontSize: `${panelFontSize}px` };
  const nothing = (
    <div className="px-3 py-2 text-text-dim leading-relaxed font-mono" style={text}>
      Nothing yet. The game reports your body when you log in, and again whenever it changes.
    </div>
  );
  const parts: BodyPart[] =
    body?.parts ??
    state.limbs.flatMap((l) =>
      l.health ? [{ name: l.limb, status: 'ok' as const, condition: l.health }] : []
    );

  return (
    <div className={panelRootClass(mode === 'pinned')}>
      <PanelHeader
        icon={<BodyIcon size={12} />}
        title={
          <span className="flex items-center gap-2.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setTab(t.id);
                  localStorage.setItem(TAB_KEY, t.id);
                }}
                aria-pressed={tab === t.id}
                title={t.title}
                className={cn(
                  'border-b cursor-pointer',
                  tab === t.id
                    ? 'text-text-heading border-green'
                    : 'text-text-dim border-transparent hover:text-text-label'
                )}
              >
                {t.label}
              </button>
            ))}
          </span>
        }
        panel="body"
        mode={mode}
        badge={
          tab === 'stats' ? (
            <button
              onClick={refreshStats}
              title={`Check your stats now (a silent "show stats").${lastDone(stats.at)}`}
              className={panelIconClass}
            >
              <RotateCcwIcon size={11} />
            </button>
          ) : tab === 'worn' ? (
            <button
              onClick={refreshFull}
              title={`Look at yourself to refresh this (sends "view me").${lastDone(state.fullSyncAt)}`}
              className={panelIconClass}
            >
              <RotateCcwIcon size={11} />
            </button>
          ) : (
            <button
              onClick={refreshHands}
              title={
                state.handsStale
                  ? 'Your hands changed. They are checked by themselves in a moment; click to do it now'
                  : `Check your hands (a silent "equip held").${lastDone(state.heldSyncAt)}`
              }
              className={cn(panelIconClass, state.handsStale && 'text-amber')}
            >
              <RotateCcwIcon size={11} />
            </button>
          )
        }
      />

      {ofBody && body?.overall && (
        <div
          className="shrink-0 px-3 pt-1 pb-0.5 flex gap-2 border-b border-border-dim font-mono"
          style={text}
        >
          <span className="flex-1 text-text-primary">
            overall {posture && <span className="text-amber">{posture}</span>}
          </span>
          <span style={{ color: readable(healthColor(body.overall)) }}>{body.overall}</span>
        </div>
      )}
      {tab === 'stats' ? (
        <StatsTab stats={stats} onUsual={setUsualStats} fontSize={panelFontSize} />
      ) : tab === 'worn' ? (
        <WornList state={state} fontSize={panelFontSize} />
      ) : tab === 'list' ? (
        parts.length === 0 ? (
          nothing
        ) : (
          <div
            className="flex-1 min-h-0 overflow-y-auto font-mono px-3 py-1 leading-[1.4]"
            style={text}
          >
            {parts.map((part) => (
              <PartRow
                key={part.name}
                part={part}
                limb={state.limbs.find((l) => l.limb === part.name)}
                hit={hits[part.name]}
                color={colorOf(part)}
              />
            ))}
          </div>
        )
      ) : body ? (
        <Drawing>
          {(width, height) => (
            <BodyFigure
              body={body}
              hits={hits}
              limbs={state.limbs}
              paint={state.paint}
              width={width}
              height={height}
              fontSize={Math.min(panelFontSize, 15) - 0.5}
              colorOf={colorOf}
            />
          )}
        </Drawing>
      ) : (
        <div className="flex-1">{nothing}</div>
      )}
      {tab === 'body' && body && (
        <Undrawn parts={body.parts} form={body.form} fontSize={panelFontSize} colorOf={colorOf} />
      )}
      {foes.length > 0 && ofBody && (
        <FoeBar foes={foes} fontSize={panelFontSize} healthColor={healthColor} />
      )}
    </div>
  );
});

function lastDone(at: number): string {
  if (!at) return '';
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return '\nLast done just now';
  if (minutes < 60) return `\nLast done ${minutes} min ago`;
  return `\nLast done ${new Date(at).toLocaleString()}`;
}

/** The space left for the drawing, measured */
function Drawing({ children }: { children: (width: number, height: number) => React.ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = box;
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(box);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={boxRef} className="flex-1 min-h-0 overflow-hidden">
      {children(size.width, size.height)}
    </div>
  );
}

/** Parts the drawing has no place for */
function Undrawn({
  parts,
  form,
  fontSize,
  colorOf,
}: {
  parts: readonly BodyPart[];
  form: string;
  fontSize: number;
  colorOf: (part: BodyPart) => string;
}) {
  const names = parts.map((p) => p.name).join('|');
  const rest = useMemo(() => new Set(drawBody(names.split('|'), form).rest), [names, form]);
  if (rest.size === 0) return null;
  return (
    <div
      className="shrink-0 px-2 pb-1 flex flex-wrap gap-x-3 font-mono text-text-dim"
      style={{ fontSize: `${fontSize}px` }}
    >
      {parts
        .filter((p) => rest.has(p.name))
        .map((p) => (
          <span key={p.name}>
            {p.name} <span style={{ color: readable(colorOf(p)) }}>{partLabel(p)}</span>
          </span>
        ))}
    </div>
  );
}

function PartRow({
  part,
  limb,
  hit,
  color,
}: {
  part: BodyPart;
  limb: LimbState | undefined;
  hit: PartHits | undefined;
  color: string;
}) {
  const held = part.status === 'destroyed' ? [] : (limb?.held ?? []);
  return (
    <div className="py-px" title={aboutPart(part, held, limb?.worn ?? [], hit)}>
      <div className="flex gap-2">
        <span className="flex-1 min-w-0 truncate text-text-primary">
          {part.name}
          {hit && hit.count > 1 && <span className="text-text-dim"> ×{hit.count}</span>}
        </span>
        <span className="shrink-0" style={{ color: readable(color) }}>
          {partLabel(part)}
        </span>
      </div>
      {held.map((h, i) => (
        <div key={i} className="pl-3">
          {h.summoned && (
            <span className="text-purple" title="Summoned: gone when dismissed or dropped">
              ✦{' '}
            </span>
          )}
          <ItemName name={h.name} />
        </div>
      ))}
    </div>
  );
}

/** A description as the game shows it: plain text, and color only where it puts it */
function ItemName({ name }: { name: string }) {
  const { paint } = useLoadoutContext().state;
  const theme = useTerminalTheme();
  const article = /^(?:an?|the|some) /i.exec(name)?.[0] ?? '';
  const drawn = paint[canonItem(name)] ?? [{ text: name.slice(article.length), color: null }];
  return (
    <span className="break-words" style={{ color: theme.foreground }}>
      {article}
      {drawn.map(({ text, color }, i) => (
        <span key={i} style={color ? { color: mudColorToCss(color, theme) } : undefined}>
          {text}
        </span>
      ))}
    </span>
  );
}

function WornList({ state, fontSize }: { state: LoadoutState; fontSize: number }) {
  const worn = useMemo(() => {
    const items = new Map<string, { name: string; on: string[] }>();
    const add = (name: string, limb?: string) => {
      const item = items.get(canonItem(name)) ?? { name, on: [] };
      if (limb) item.on.push(limb);
      items.set(canonItem(name), item);
    };
    for (const limb of state.limbs) for (const name of limb.worn) add(name, limb.limb);
    for (const name of state.wornLoose) add(name);
    return [...items.values()];
  }, [state]);
  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto font-mono px-3 py-1 leading-[1.35]"
      style={{ fontSize: `${fontSize}px` }}
    >
      {worn.length === 0 && (
        <div className="py-1 text-text-dim leading-relaxed">
          Nothing seen yet. Click the round arrow above, or type{' '}
          <span className="text-text-label">view me</span>. After that, this follows what you put on
          and take off.
        </div>
      )}
      {worn.map(({ name, on }) => (
        <div
          key={name}
          className="py-[1.5px] pl-3 -indent-3"
          title={on.length > 0 ? `Worn on: ${on.join(', ')}` : undefined}
        >
          <ItemName name={name} />
        </div>
      ))}
    </div>
  );
}

/** Whom the player fights, and how much is left of them */
function FoeBar({
  foes,
  fontSize,
  healthColor,
}: {
  foes: readonly Foe[];
  fontSize: number;
  healthColor: (words: string | null) => string;
}) {
  const [all, setAll] = useState(false);
  const more = foes.length - 1;
  const shown = all ? foes : foes.slice(0, 1);
  return (
    <div
      onClick={more > 0 || all ? () => setAll(!all) : undefined}
      className={cn(
        'shrink-0 max-h-[40%] overflow-y-auto px-3 pt-1 pb-1.5 border-t border-border-dim font-mono',
        more > 0 && 'cursor-pointer'
      )}
      style={{ fontSize: `${fontSize}px` }}
      title={foes.map((f) => [f.name, f.condition].filter(Boolean).join(': ')).join('\n')}
    >
      {shown.map((foe, i) => {
        const at = HEALTH_LEVELS.findIndex((l) => l.label === foe.condition);
        const color = healthColor(foe.condition);
        return (
          <div key={i} className={cn(i > 0 && 'mt-1')}>
            <div className="flex items-baseline gap-2">
              <span className="min-w-0 truncate text-text-primary">{foe.name}</span>
              {!all && more > 0 && <span className="shrink-0 text-text-dim">and {more} more</span>}
              <span className="ml-auto shrink-0" style={{ color: readable(color) }}>
                {foe.condition}
              </span>
            </div>
            {at >= 0 && (
              <div className="mt-1 h-[3px] rounded-full overflow-hidden bg-bg-secondary">
                <div
                  className="h-full rounded-full opacity-65 transition-[width] duration-500"
                  style={{ width: `${100 * (1 - at / HEALTH_LEVELS.length)}%`, background: color }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
