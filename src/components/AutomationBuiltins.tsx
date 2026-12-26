/**
 * What DartForge brings along: the gags at the end of the triggers, and the
 * timers it runs by itself at the end of the timers. Each opens a page of its
 * own in place of the list.
 */

import { useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import type { TimerBadgeKind } from '../hooks/useAppSettings';
import { cn } from '../lib/cn';
import {
  DEFAULT_GAG_GROUPS,
  GAG_GROUPS,
  NPC_GAG_DISPLAY_PATTERNS,
  type GagGroupId,
} from '../lib/gagPatterns';
import { GroupHead, rowClass } from './AutomationList';
import { chipClass, Dot, Field, fieldClass, Found, Note, Pick, TONE } from './AutomationParts';
import { Countdown } from './Countdown';
import { MudInput, MudNumberInput } from './shared';
import { XIcon } from './icons';

export type BuiltinTimer = 'alignment' | 'who' | 'equip' | 'stats' | 'antiIdle';
export type Builtin = GagGroupId | 'npcs' | BuiltinTimer;

const has = (search: string, ...texts: string[]) =>
  texts.some((text) => text.toLowerCase().includes(search.trim().toLowerCase()));

/** The gags a search finds; names of NPCs are their own row */
export function foundGags(search: string, npcs: string[]): (GagGroupId | 'npcs')[] {
  const found: (GagGroupId | 'npcs')[] = GAG_GROUPS.filter((g) =>
    has(search, g.label, g.description, 'gags')
  ).map((g) => g.id);
  return has(search, 'NPCs', 'gags', ...npcs) ? [...found, 'npcs'] : found;
}

function BuiltinRow({
  on,
  onToggle,
  name,
  does,
  end,
  search,
  onOpen,
}: {
  /** Null: nothing to switch */
  on: boolean | null;
  onToggle?: () => void;
  name: string;
  does: string;
  end?: React.ReactNode;
  search: string;
  onOpen: () => void;
}) {
  return (
    <div onClick={onOpen} title={`${name}: ${does}`} className={cn(rowClass, 'hover:bg-white/5')}>
      {on === null ? (
        <span className="w-[18px] -mx-0.5 shrink-0" />
      ) : (
        <Dot
          on={on}
          title={on ? 'On. Click to turn it off' : 'Off. Click to turn it on'}
          onClick={() => onToggle?.()}
        />
      )}
      <span className={cn('shrink-0 truncate w-[10em]', on === false ? TONE.off : TONE.text)}>
        <Found text={name} search={search} />
      </span>
      <span className={cn('flex-1 min-w-0 truncate', on === false ? TONE.off : TONE.dim)}>
        <Found text={does} search={search} />
      </span>
      {end}
    </div>
  );
}

export function BuiltinGags({
  search,
  folded,
  onFold,
  onOpen,
}: {
  search: string;
  folded: boolean;
  onFold: () => void;
  onOpen: (id: Builtin) => void;
}) {
  const { gagGroups, updateGagGroups, gaggedNpcs, heldGagGroups, updateHeldGagGroups } =
    useAppSettingsContext();
  const found = foundGags(search, gaggedNpcs);
  if (found.length === 0) return null;
  const closed = folded && !search;
  const on = GAG_GROUPS.filter((g) => gagGroups[g.id]).map((g) => g.id);

  // Like a group of your own: on again brings back those that were on
  const switchAll = (to: boolean) => {
    if (!to) {
      updateHeldGagGroups(on);
      updateGagGroups({ ...DEFAULT_GAG_GROUPS });
      return;
    }
    const back = heldGagGroups.length > 0 ? heldGagGroups : GAG_GROUPS.map((g) => g.id);
    updateGagGroups({
      ...DEFAULT_GAG_GROUPS,
      ...Object.fromEntries(back.map((id) => [id, true])),
    });
    updateHeldGagGroups([]);
  };

  return (
    <div role="group" aria-label="Built-in gags" data-help-id="triggers-gags">
      <GroupHead
        label="Built-in gags"
        state={
          on.length === 0
            ? 'off'
            : on.length < GAG_GROUPS.length
              ? `${on.length} of ${GAG_GROUPS.length} on`
              : closed
                ? String(on.length)
                : ''
        }
        on={on.length > 0}
        off={on.length === 0}
        folded={closed}
        onFold={onFold}
        onSwitch={switchAll}
      />
      {!closed &&
        GAG_GROUPS.filter((g) => found.includes(g.id)).map((g) => (
          <BuiltinRow
            key={g.id}
            on={gagGroups[g.id]}
            onToggle={() => updateGagGroups({ ...gagGroups, [g.id]: !gagGroups[g.id] })}
            name={g.label}
            does={g.description}
            search={search}
            onOpen={() => onOpen(g.id)}
          />
        ))}
      {!closed && found.includes('npcs') && (
        <BuiltinRow
          on={null}
          name="NPCs by name"
          does={gaggedNpcs.length > 0 ? gaggedNpcs.join(', ') : 'nobody yet. Click to add one'}
          search={search}
          onOpen={() => onOpen('npcs')}
        />
      )}
    </div>
  );
}

/** Everything about one built-in timer, for its row and its page */
function useBuiltinTimers() {
  const s = useAppSettingsContext();
  const c = useCommandInputContext();
  return [
    {
      id: 'alignment' as const,
      name: 'Alignment',
      does: 'show alignment',
      about:
        'Asks for your alignment now and then, for the vitals. It also keeps you from idling, so anti-idle is off while this is on.',
      on: s.alignmentTrackingEnabled,
      set: s.updateAlignmentTrackingEnabled,
      minutes: s.alignmentTrackingMinutes,
      setMinutes: s.updateAlignmentTrackingMinutes,
      max: 14,
      nextAt: c.alignmentNextAt,
    },
    {
      id: 'who' as const,
      name: 'Who list',
      does: 'who',
      about: 'Keeps the list of players in the Social panel up to date.',
      on: s.whoAutoRefreshEnabled,
      set: s.updateWhoAutoRefreshEnabled,
      minutes: s.whoRefreshMinutes,
      setMinutes: s.updateWhoRefreshMinutes,
      max: 30,
      nextAt: c.whoNextAt,
    },
    {
      id: 'equip' as const,
      name: 'Held equipment',
      does: 'equip held',
      about: 'Looks again at what you hold, for the Body panel. You do not see the answer.',
      on: s.equipAutoRefreshEnabled,
      set: s.updateEquipAutoRefreshEnabled,
      minutes: s.equipRefreshMinutes,
      setMinutes: s.updateEquipRefreshMinutes,
      max: 30,
      nextAt: c.equipNextAt,
    },
    {
      id: 'stats' as const,
      name: 'Stats',
      does: 'show stats',
      about:
        'Looks at your stats, for the Body panel. It also looks right after a strength spell begins or ends. You do not see the answer.',
      on: s.statsCheckEnabled,
      set: s.updateStatsCheckEnabled,
      minutes: s.statsCheckMinutes,
      setMinutes: s.updateStatsCheckMinutes,
      max: 30,
      nextAt: c.statsNextAt,
    },
    {
      id: 'antiIdle' as const,
      name: 'Anti-idle',
      does: s.alignmentTrackingEnabled ? 'Alignment does it too' : s.antiIdleCommand,
      about: s.alignmentTrackingEnabled
        ? 'Not needed now: checking your alignment keeps you from idling too. Turning this on turns that off.'
        : 'Sends a command now and then, so that the game does not think you are away.',
      on: s.antiIdleEnabled && !s.alignmentTrackingEnabled,
      set: (on: boolean) => {
        if (on && s.alignmentTrackingEnabled) s.updateAlignmentTrackingEnabled(false);
        s.updateAntiIdleEnabled(on);
      },
      minutes: s.antiIdleMinutes,
      setMinutes: s.updateAntiIdleMinutes,
      max: 14,
      nextAt: c.antiIdleNextAt,
    },
  ];
}

const TIMER_WORDS = ['Alignment', 'Who list', 'Held equipment', 'Anti-idle', 'built in'];
export const foundTimers = (search: string): number =>
  !search ? 4 : TIMER_WORDS.slice(0, 4).filter((name) => has(search, name, 'built in')).length;

export function BuiltinTimers({
  search,
  folded,
  onFold,
  onOpen,
}: {
  search: string;
  folded: boolean;
  onFold: () => void;
  onOpen: (id: Builtin) => void;
}) {
  const timers = useBuiltinTimers();
  const found = timers.filter((t) => has(search, t.name, 'built in'));
  if (found.length === 0) return null;
  const closed = folded && !search;
  const on = timers.filter((t) => t.on).length;
  return (
    <div role="group" aria-label="Built in">
      <GroupHead
        label="Built in"
        state={on === 0 ? 'off' : `${on} of ${timers.length} on`}
        on={null}
        off={on === 0}
        folded={closed}
        onFold={onFold}
      />
      {!closed &&
        found.map((t) => (
          <BuiltinRow
            key={t.id}
            on={t.on}
            onToggle={() => t.set(!t.on)}
            name={t.name}
            does={t.does}
            search={search}
            onOpen={() => onOpen(t.id)}
            end={
              <span className="shrink-0 flex gap-2 pl-1">
                <span className={TONE.dim}>{t.minutes} min</span>
                <span className={cn('min-w-[2.7em] text-right', TONE.text)}>
                  {t.on && t.nextAt ? <Countdown at={t.nextAt} /> : ''}
                </span>
              </span>
            }
          />
        ))}
    </div>
  );
}

const Patterns = ({ patterns }: { patterns: string[] }) => (
  <div>
    <div className={cn('text-[12px] mb-1', TONE.dim)}>
      It hides lines that match one of these {patterns.length}:
    </div>
    <div className="rounded border border-[#2a2724] bg-[#141414] px-2 py-1.5 font-mono text-[11px] leading-[17px] select-text">
      {patterns.map((p) => (
        <div key={p} className={cn('break-words', TONE.mid)}>
          {p}
        </div>
      ))}
    </div>
  </div>
);

/** The name of a page and its switch, for the title line; null: nothing to switch */
export function useBuiltinSwitch(id: Builtin): {
  name: string;
  on: boolean | null;
  set: (on: boolean) => void;
} {
  const { gagGroups, updateGagGroups } = useAppSettingsContext();
  const timer = useBuiltinTimers().find((t) => t.id === id);
  if (timer) return timer;
  const gag = GAG_GROUPS.find((g) => g.id === id);
  if (!gag) return { name: 'NPCs by name', on: null, set: () => {} };
  return {
    name: gag.label,
    on: gagGroups[gag.id],
    set: (on) => updateGagGroups({ ...gagGroups, [gag.id]: on }),
  };
}

export function BuiltinPage({ id }: { id: Builtin }) {
  const timer = useBuiltinTimers().find((t) => t.id === id);
  const gag = GAG_GROUPS.find((g) => g.id === id);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 flex flex-col gap-3">
      {timer ? (
        <TimerPage timer={timer} />
      ) : gag ? (
        <>
          <div className={cn('text-[12px]', TONE.mid)}>{gag.description}</div>
          <Patterns patterns={gag.patterns.map((re) => re.source)} />
        </>
      ) : (
        <NpcPage />
      )}
    </div>
  );
}

function TimerPage({ timer }: { timer: ReturnType<typeof useBuiltinTimers>[number] }) {
  const { antiIdleCommand, updateAntiIdleCommand, hiddenTimerBadges, updateHiddenTimerBadges } =
    useAppSettingsContext();
  const kind: TimerBadgeKind = timer.id;
  const hidden = hiddenTimerBadges.includes(kind);
  return (
    <>
      <div className={cn('text-[12px] leading-[17px]', TONE.mid)}>{timer.about}</div>
      <Field label="Sends">
        {timer.id === 'antiIdle' ? (
          <MudInput
            value={antiIdleCommand}
            onChange={(e) => updateAntiIdleCommand(e.target.value)}
            aria-label="Sends"
            className={cn(fieldClass, 'h-6 w-full')}
          />
        ) : (
          <span className={cn('font-mono text-[11.5px]', TONE.text)}>{timer.does}</span>
        )}
      </Field>
      <Field label="Every">
        <span className={cn('flex items-center gap-2 text-[12px]', TONE.dim)}>
          <MudNumberInput
            live
            value={timer.minutes}
            min={1}
            max={timer.max}
            onChange={timer.setMinutes}
            className={cn(fieldClass, 'h-6 w-[60px]')}
          />
          minutes
        </span>
      </Field>
      <Field label="Countdown">
        <Pick
          label="Countdown"
          value={hidden ? 'no' : 'yes'}
          onChange={(v) =>
            updateHiddenTimerBadges(
              v === 'no'
                ? [...hiddenTimerBadges.filter((k) => k !== kind), kind]
                : hiddenTimerBadges.filter((k) => k !== kind)
            )
          }
          options={[
            { value: 'yes', label: 'Beside the buttons' },
            { value: 'no', label: 'Only in this list' },
          ]}
        />
      </Field>
      <Note>Changes here count at once</Note>
    </>
  );
}

function NpcPage() {
  const { gaggedNpcs, updateGaggedNpcs } = useAppSettingsContext();
  const [name, setName] = useState('');
  const add = () => {
    const typed = name.trim();
    if (typed && !gaggedNpcs.some((n) => n.toLowerCase() === typed.toLowerCase()))
      updateGaggedNpcs([...gaggedNpcs, typed]);
    setName('');
  };
  return (
    <>
      <div className={cn('text-[12px] leading-[17px]', TONE.mid)}>
        Hides everything these say and do, on the game screen and in the Chat panel.
      </div>
      <div className="flex gap-2">
        <MudInput
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            add();
          }}
          aria-label="Name of the NPC"
          placeholder="Name of the NPC"
          className={cn(fieldClass, 'h-6 flex-1 min-w-0')}
        />
        <button type="button" onClick={add} disabled={!name.trim()} className={chipClass}>
          Add
        </button>
      </div>
      {gaggedNpcs.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {gaggedNpcs.map((n) => (
            <span
              key={n}
              className={cn(
                'inline-flex items-center gap-1 h-[22px] pl-2 rounded bg-[#2f2b27] font-mono text-[11.5px]',
                TONE.text
              )}
            >
              {n}
              <button
                type="button"
                onClick={() => updateGaggedNpcs(gaggedNpcs.filter((x) => x !== n))}
                title={`Take ${n} off the list`}
                className="h-full px-1.5 text-[#8f887e] hover:text-white cursor-pointer"
              >
                <XIcon size={8} />
              </button>
            </span>
          ))}
        </div>
      )}
      <Patterns patterns={NPC_GAG_DISPLAY_PATTERNS} />
    </>
  );
}
