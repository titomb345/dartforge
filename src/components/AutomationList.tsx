/** The lists of the Aliases, Triggers and Timers panels: groups that fold, and their rows */

import { memo, useState, type ReactNode } from 'react';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import { scriptMistake } from '../lib/scriptEngine';
import { useAutomationRuns, useStopped } from '../hooks/useAutomationRuns';
import { useSecondTick } from '../hooks/useSecondTick';
import type { AutoItem, AutoKind } from '../lib/automationItems';
import {
  flatBody,
  fromMatch,
  groupState,
  itemHint,
  itemTitle,
  patternError,
  whatItDoes,
  type ItemGroup,
} from '../lib/automationList';
import type { Run } from '../lib/automationRuns';
import { cn } from '../lib/cn';
import { sayTime } from '../lib/commandUtils';
import { readHighlight, textHex } from '../lib/triggerColors';
import type { Alias } from '../types/alias';
import type { Timer } from '../types/timer';
import type { Trigger } from '../types/trigger';
import { Dot, Found, KIND_WORDS, SmallSwitch, TONE } from './AutomationParts';
import { Countdown } from './Countdown';
import { ChevronDownIcon, ChevronRightIcon, MoreVerticalIcon } from './icons';

/** A row says it just went off for this long */
const JUST_MS = 5_000;
/** Times in a row from which something is running wild */
const WILD = 10;

export const rowClass =
  'group relative flex items-center gap-1.5 h-[1.9em] pl-2 pr-2.5 font-mono cursor-pointer select-none';

/** "now", or in amber "now, 14 times" when it does not stop */
function JustNow({ run }: { run: Run }) {
  const fresh = Date.now() - run.at < JUST_MS;
  useSecondTick(fresh);
  if (!fresh) return null;
  if (run.fast < WILD || run.kind !== 'trigger')
    return <span className={cn('shrink-0', TONE.good)}>now</span>;
  return (
    <span className="shrink-0 px-1.5 rounded-[3px] bg-[#f5b041] text-[#0d0d0d]">
      now, {run.times} times
    </span>
  );
}

/** The "…" of a row or a group, laid over its end so that nothing moves */
export function More({ title, onOpen }: { title: string; onOpen: (x: number, y: number) => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        const box = e.currentTarget.getBoundingClientRect();
        onOpen(box.left, box.bottom);
      }}
      className="absolute right-0 inset-y-0 w-[22px] hidden group-hover:flex items-center justify-center bg-inherit text-[#b5aea4] hover:text-white cursor-pointer"
    >
      <MoreVerticalIcon size={12} />
    </button>
  );
}

export interface RowActions {
  open: (id: string) => void;
  toggle: (id: string) => void;
  /** Ctrl+click or Shift+click */
  choose: (id: string, range: boolean) => void;
  menu: (id: string, x: number, y: number) => void;
}

/** How often and the countdown, each in a column of its own */
function TimerEnds({ timer }: { timer: Timer }) {
  const { timerNextFires } = useCommandInputContext();
  const stopped = useStopped();
  const at = timerNextFires[timer.id];
  return (
    <span className="shrink-0 flex gap-2 pl-1">
      <span className={TONE.dim}>{sayTime(timer.intervalSeconds * 1000)}</span>
      <span className={cn('min-w-[2.7em] text-right', TONE.text)}>
        {timer.enabled && at && !stopped ? <Countdown at={at} /> : ''}
      </span>
    </span>
  );
}

/** While searching: the commands from the match on, or whatever else has it */
function found(kind: AutoKind, item: AutoItem, separator: string, search: string): string {
  const body =
    item.bodyMode === 'script' ? item.body.replace(/\s+/g, ' ') : flatBody(item.body, separator);
  const { pattern = '', endPattern = '', replacement } = item as Partial<Trigger>;
  const has = (text: string) => text.toLowerCase().includes(search.toLowerCase());
  const elsewhere =
    !has(itemTitle(kind, item)) && !has(body) && [pattern, endPattern, replacement ?? ''].find(has);
  return elsewhere
    ? fromMatch(elsewhere, search)
    : has(body)
      ? fromMatch(body, search)
      : whatItDoes(kind, item, separator);
}

export const AutomationRow = memo(function AutomationRow({
  kind,
  item,
  owner,
  sameWords,
  separator,
  search,
  chosen,
  cursor,
  run,
  error,
  actions,
}: {
  kind: AutoKind;
  item: AutoItem;
  /** The character it is for, when the group does not say so already */
  owner: string | null;
  /** Aliases for the same words, this one included */
  sameWords: number;
  separator: string;
  search: string;
  chosen: boolean;
  cursor: boolean;
  run: Run | undefined;
  /** What went wrong the last time its script ran */
  error: string | undefined;
  actions: RowActions;
}) {
  const alias = kind === 'alias' ? (item as Alias) : null;
  const trigger = kind === 'trigger' ? (item as Trigger) : null;
  const timer = kind === 'timer' ? (item as Timer) : null;
  const title = itemTitle(kind, item);
  const broken = patternError(kind, item);
  const wrong = error ?? (item.bodyMode === 'script' ? scriptMistake(item.body) : null);
  const { text, behind } = readHighlight(trigger?.highlight);
  const does = search ? found(kind, item, separator, search) : whatItDoes(kind, item, separator);
  const wide = kind !== 'trigger';

  return (
    <div
      role="option"
      aria-selected={chosen}
      data-row={item.id}
      title={itemHint(kind, item, separator)}
      onClick={(e) => {
        // (The second click on Save, just before the list came back)
        if (e.detail > 1) return;
        if (e.ctrlKey || e.metaKey || e.shiftKey) actions.choose(item.id, e.shiftKey);
        else actions.open(item.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        actions.menu(item.id, e.clientX, e.clientY);
      }}
      className={cn(
        rowClass,
        chosen ? 'bg-[#2f2b27]' : 'bg-bg-primary hover:bg-[#1a1918]',
        cursor && 'outline-1 -outline-offset-1 outline-[#6b645b]'
      )}
    >
      <Dot
        on={item.enabled}
        title={item.enabled ? 'On. Click to turn it off' : 'Off. Click to turn it on'}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) actions.choose(item.id, e.shiftKey);
          else actions.toggle(item.id);
        }}
      />
      <span
        className={cn(
          'truncate',
          item.enabled ? TONE.text : TONE.off,
          wide ? 'shrink-0 max-w-[18em]' : 'flex-1 min-w-0',
          alias && 'min-w-[5.8em]',
          timer && 'min-w-[10em] max-w-[12em]'
        )}
        style={
          item.enabled
            ? { color: textHex(text) ?? undefined, background: behind ?? undefined }
            : undefined
        }
      >
        <Found text={title} search={search} />
        {alias?.matchMode === 'prefix' && <span className={TONE.off}> …</span>}
      </span>
      <span
        className={cn(
          'truncate',
          chosen ? TONE.mid : item.enabled ? TONE.dim : TONE.off,
          wide ? 'flex-1 min-w-0' : 'shrink max-w-[48%]'
        )}
      >
        <Found text={does} search={search} />
      </span>
      {broken !== null ? (
        <span
          className={cn('shrink-0', TONE.bad)}
          title={`The pattern is not a valid regex: ${broken}`}
        >
          bad regex
        </span>
      ) : wrong ? (
        <span className={cn('shrink-0', TONE.bad)} title={wrong}>
          error
        </span>
      ) : (
        sameWords > 1 && (
          <span
            className={cn('shrink-0', TONE.warn)}
            title={`${sameWords} aliases are on for the same words. Only the first of them runs${owner ? '' : ": a character's own before the others, then the oldest"}`}
          >
            {sameWords} the same
          </span>
        )
      )}
      {trigger?.multiLine && trigger.endPattern && (
        <span className={cn('shrink-0', TONE.off)} title="Several lines at once">
          block
        </span>
      )}
      {item.temporary && (
        <span
          className={cn('shrink-0 px-1 rounded border border-dashed border-[#6b645b]', TONE.dim)}
          title="Gone when DartForge closes"
        >
          temp
        </span>
      )}
      {run && <JustNow key={run.at} run={run} />}
      {owner && <span className={cn('shrink-0', TONE.own)}>{owner}</span>}
      {timer && <TimerEnds timer={timer} />}
      <More title="More" onOpen={(x, y) => actions.menu(item.id, x, y)} />
    </div>
  );
});

export function GroupHead({
  label,
  owner,
  state,
  on,
  folded,
  off,
  cursor,
  headKey,
  onFold,
  onSwitch,
  onMenu,
}: {
  label: string;
  owner?: string | null;
  state: string;
  /** Null: no switch for all of it */
  on: boolean | null;
  folded: boolean;
  /** Nobody in it is on */
  off: boolean;
  cursor?: boolean;
  headKey?: string;
  onFold: () => void;
  onSwitch?: (on: boolean) => void;
  onMenu?: (x: number, y: number) => void;
}) {
  return (
    <div
      data-row={headKey}
      onClick={onFold}
      onContextMenu={(e) => {
        if (!onMenu) return;
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      title={folded ? 'Open' : 'Fold'}
      aria-expanded={!folded}
      className={cn(
        'group relative flex items-center gap-1.5 pl-2 pr-2.5 font-mono cursor-pointer select-none hover:bg-white/5',
        'h-[2em]',
        cursor && 'outline-1 -outline-offset-1 outline-[#6b645b]',
        TONE.dim
      )}
    >
      <span className="w-3.5 shrink-0 flex justify-center">
        {folded ? <ChevronRightIcon size={9} /> : <ChevronDownIcon size={9} />}
      </span>
      <span className={cn('truncate font-semibold', off ? TONE.off : TONE.mid)}>{label}</span>
      {owner && <span className={cn('shrink-0', TONE.own)}>{owner}</span>}
      <span className="flex-1" />
      {onMenu && (
        <button
          type="button"
          tabIndex={-1}
          title="More"
          aria-label="More"
          onClick={(e) => {
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            onMenu(box.left, box.bottom);
          }}
          className="invisible group-hover:visible shrink-0 px-1 hover:text-white cursor-pointer"
        >
          <MoreVerticalIcon size={12} />
        </button>
      )}
      <span className="shrink-0">{state}</span>
      {on !== null && (
        <SmallSwitch
          checked={on}
          onChange={onSwitch ?? (() => {})}
          title={on ? 'Turn the group off' : 'Turn the group back on, as it was'}
        />
      )}
    </div>
  );
}

/** What can be stood on with the arrow keys, from the top */
export type Stop = { group: string } | { id: string };
export const stopKey = (stop: Stop) => ('group' in stop ? `group:${stop.group}` : stop.id);

export function AutomationGroups({
  kind,
  groups,
  folded,
  owned,
  character,
  sameWords,
  separator,
  search,
  chosen,
  cursor,
  active,
  actions,
  onFold,
  onSwitchGroup,
  onGroupMenu,
  afterGroup,
}: {
  kind: AutoKind;
  groups: ItemGroup[];
  folded: ReadonlySet<string>;
  /** Ids of the character's own */
  owned: Readonly<Record<string, unknown>>;
  character: string;
  sameWords: ReadonlyMap<string, number>;
  separator: string;
  search: string;
  chosen: ReadonlySet<string>;
  cursor: string | null;
  /** The panel is open: follow what goes off */
  active: boolean;
  actions: RowActions;
  onFold: (key: string) => void;
  onSwitchGroup: (group: ItemGroup, on: boolean) => void;
  onGroupMenu: (group: ItemGroup, x: number, y: number) => void;
  /** Under a group: the offer to switch its namesakes */
  afterGroup: (key: string) => ReactNode;
}) {
  const runs = useAutomationRuns(active);
  // While searching everything found is in sight
  const isFolded = (key: string) => !search && folded.has(key);
  return (
    <>
      {groups.map((group) => {
        const closed = isFolded(group.key);
        const own = group.items.every((i) => i.id in owned);
        const on = group.items.some((i) => i.enabled);
        const key = stopKey({ group: group.key });
        return (
          <div
            key={group.key}
            role="group"
            aria-label={group.label}
            className={closed ? undefined : 'pb-[0.7em]'}
          >
            <GroupHead
              label={group.label}
              owner={own ? character : null}
              // (A search finds some of a group: switching it would switch the rest unseen)
              state={search ? '' : groupState(group.items, closed)}
              on={search ? null : on}
              off={!on}
              folded={closed}
              headKey={key}
              cursor={cursor === key}
              onFold={() => onFold(group.key)}
              onSwitch={(to) => onSwitchGroup(group, to)}
              onMenu={(x, y) => onGroupMenu(group, x, y)}
            />
            {afterGroup(group.key)}
            {!closed &&
              group.items.map((item) => (
                <AutomationRow
                  key={item.id}
                  kind={kind}
                  item={item}
                  owner={!own && item.id in owned ? character : null}
                  sameWords={sameWords.get(item.id) ?? 1}
                  separator={separator}
                  search={search}
                  chosen={chosen.has(item.id)}
                  cursor={cursor === item.id}
                  run={runs.of(item.id)}
                  error={runs.errorOf(item.id)}
                  actions={actions}
                />
              ))}
          </div>
        );
      })}
    </>
  );
}

const ago = (ms: number) =>
  ms < 2_000 ? 'now' : sayTime(Math.floor(ms / 1000) * 1000).split(/(?<=min) /)[0];

/** What went off, the latest first */
export function WentOff({
  find,
  separator,
  onOpen,
  onToggle,
}: {
  find: (run: Run) => AutoItem | undefined;
  separator: string;
  onOpen: (kind: AutoKind, id: string) => void;
  onToggle: (kind: AutoKind, id: string) => void;
}) {
  const runs = useAutomationRuns();
  useSecondTick();
  // It stands still under the mouse: a row must not move away from a click
  const [held, setHeld] = useState<Run[] | null>(null);
  const shown = (held ?? runs.latest()).flatMap((run) => {
    const item = find(run);
    return item ? [{ run: runs.of(run.id) ?? run, item }] : [];
  });
  if (shown.length === 0)
    return (
      <div className={cn('px-4 py-3 text-[12px]', TONE.dim)}>
        Nothing has gone off yet since DartForge opened. Aliases, triggers and timers show up here
        when they run, the latest first.
      </div>
    );
  return (
    <div onMouseEnter={() => setHeld(runs.latest())} onMouseLeave={() => setHeld(null)}>
      {shown.map(({ run, item }) => (
        <div
          key={run.id}
          onClick={() => onOpen(run.kind, run.id)}
          title={itemHint(run.kind, item, separator)}
          className={cn(rowClass, 'hover:bg-white/5')}
        >
          <Dot
            on={item.enabled}
            title={item.enabled ? 'On. Click to turn it off' : 'Off. Click to turn it on'}
            onClick={() => onToggle(run.kind, run.id)}
          />
          <span className={cn('shrink-0 w-[4.4em]', TONE.dim)}>{KIND_WORDS[run.kind].one}</span>
          <span className={cn('flex-1 min-w-0 truncate', item.enabled ? TONE.text : TONE.off)}>
            {itemTitle(run.kind, item)}
          </span>
          <span className={cn('truncate max-w-[13em]', TONE.dim)}>
            {whatItDoes(run.kind, item, separator)}
          </span>
          {runs.errorOf(run.id) && (
            <span className={cn('shrink-0', TONE.bad)} title={runs.errorOf(run.id)}>
              error
            </span>
          )}
          {run.times > 1 && (
            <span
              className={cn(
                'shrink-0',
                run.fast >= WILD && run.kind === 'trigger' && Date.now() - run.at < JUST_MS
                  ? TONE.warn
                  : TONE.dim
              )}
            >
              {run.times} times
            </span>
          )}
          <span className={cn('shrink-0 w-[3.6em] text-right', TONE.dim)}>
            {ago(Date.now() - run.at)}
          </span>
        </div>
      ))}
    </div>
  );
}
