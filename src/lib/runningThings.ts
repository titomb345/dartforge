/**
 * What runs by itself: the chips beside the quick buttons, and the list of
 * them on the Mobile Companion. Both are made of this one list, so that they
 * can't tell different things.
 */

import type { CommandInputState } from '../contexts/CommandInputContext';
import type { TimerBadgeKind } from '../hooks/useAppSettings';
import { CHIP_ACCENT } from './accents';
import { channelWords } from './autoChannel';
import { auraPhrase } from './auraPatterns';
import { formatDelay } from './autoStudy';
import { automationRuns } from './automationRuns';

export interface RunningThing {
  id: string;
  /** On a clock (a refresher, a timer), not something you started */
  scheduled: boolean;
  color: string;
  name: string;
  /** Where it is: "3/13", or how often it goes off */
  detail: string;
  /** Rounds done */
  count: number;
  /** When it goes off next */
  at: number | null;
  /** The whole of it in words */
  about: string;
  /** Works without a pause: its dot pulses */
  busy: boolean;
  act: 'Stop' | 'Change' | 'Start';
  /** What the button says that does it */
  actWords: string;
  run: () => void;
}

/** Autopowercast spends most of its time either channelling or waiting for
 *  concentration and aura to come back */
function powercastWords(s: CommandInputState): [short: string, about: string] {
  const { powercastChannelsDone: done, powercastChannelCount: all, powercastWaitingFor: next } = s;
  if (s.powercastPaused)
    return ['paused', 'Autopowercast: paused, "/autopowercast resume" goes on'];
  if (s.powercastPhase === 'waiting') {
    if (next === 'resume')
      return [
        'aura',
        `Autopowercast: out of aura with ${done} of ${all} channels stored, waiting for it to come back`,
      ];
    // The aura is only checked before a round of channels
    const back =
      s.powercastAuraLabel && (next === 'channel' || next === 'continue')
        ? `full concentration and ${auraPhrase(s.powercastAuraLabel)}`
        : 'full concentration';
    const then =
      next === 'cast' ? 'powercasting' : next === 'discharge' ? 'discharging' : 'channelling';
    return ['wait', `Autopowercast: waiting for ${back} before ${then}`];
  }
  if (s.powercastPhase === 'casting') return ['cast', 'Autopowercast: powercasting'];
  return [`${done}/${all}`, `Autopowercast: channel ${done} of ${all}`];
}

/** The player's own timers have an id that starts like this */
export const TIMER_ID = 'timer:';

/**
 * In the order of the chips: what is on a clock, then what you started.
 * `shows`: whether the player wants to see that kind of clock; `stopped`: all
 * their triggers and timers are.
 */
export function runningThings(
  s: CommandInputState,
  shows: (kind: TimerBadgeKind) => boolean,
  stopped: boolean
): RunningThing[] {
  const list: RunningThing[] = [];
  type Told = Pick<RunningThing, 'id' | 'color' | 'name' | 'about' | 'actWords' | 'run'>;
  /** `command` does the same as its ×: buttons that have it follow */
  const started = ({ command, ...thing }: Told & Partial<RunningThing> & { command?: string }) =>
    list.push({
      scheduled: false,
      detail: '',
      count: 0,
      at: null,
      busy: true,
      act: 'Stop',
      ...thing,
      ...(command && {
        run: () => {
          thing.run();
          s.onDoneBy(command);
        },
      }),
    });
  const clock = (thing: Told & Partial<RunningThing>) =>
    started({ scheduled: true, busy: false, ...thing });

  if (stopped)
    started({
      id: 'stopped',
      color: '#f5b041',
      name: 'your triggers and timers are stopped',
      about: 'Your own triggers and timers are stopped',
      busy: false,
      act: 'Start',
      actWords: 'Start your triggers and timers again',
      run: () => automationRuns.startAll(),
    });

  if (shows('alignment') && s.alignmentTrackingEnabled)
    clock({
      id: 'alignment',
      color: CHIP_ACCENT.alignment,
      name: 'align',
      detail: `${s.alignmentTrackingMinutes}m`,
      at: s.alignmentNextAt,
      about: `Alignment check every ${s.alignmentTrackingMinutes}m`,
      actWords: 'Stop alignment checks',
      run: s.onToggleAlignmentTracking,
    });
  if (shows('who') && s.whoAutoRefreshEnabled)
    clock({
      id: 'who',
      color: CHIP_ACCENT.who,
      name: 'who',
      detail: `${s.whoRefreshMinutes}m`,
      at: s.whoNextAt,
      about: `Who list refresh every ${s.whoRefreshMinutes}m`,
      actWords: 'Stop who refresh',
      run: s.onToggleWhoAutoRefresh,
    });
  if (shows('equip') && s.equipAutoRefreshEnabled)
    clock({
      id: 'equip',
      color: CHIP_ACCENT.equip,
      name: 'equip',
      detail: `${s.equipRefreshMinutes}m`,
      at: s.equipNextAt,
      about: `Held equipment re-sync every ${s.equipRefreshMinutes}m`,
      actWords: 'Stop equipment re-sync',
      run: s.onToggleEquipAutoRefresh,
    });
  if (shows('stats') && s.statsCheckEnabled)
    clock({
      id: 'stats',
      color: CHIP_ACCENT.stats,
      name: 'stats',
      detail: `${s.statsCheckMinutes}m`,
      at: s.statsNextAt,
      about: `Stats check every ${s.statsCheckMinutes}m`,
      actWords: 'Stop stats checks',
      run: s.onToggleStatsCheck,
    });
  if (shows('antiIdle') && s.antiIdleEnabled && !s.alignmentTrackingEnabled)
    clock({
      id: 'antiIdle',
      color: CHIP_ACCENT.antiIdle,
      name: 'idle',
      detail: `${s.antiIdleMinutes}m`,
      at: s.antiIdleNextAt,
      about: `Anti-idle: "${s.antiIdleCommand}" every ${s.antiIdleMinutes}m`,
      actWords: 'Stop anti-idle',
      run: s.onToggleAntiIdle,
    });
  // (Soonest first)
  if (shows('custom'))
    for (const t of s.activeTimers ?? [])
      clock({
        id: TIMER_ID + t.id,
        color: CHIP_ACCENT.timer,
        name: t.name,
        at: t.nextAt,
        about: `Timer: ${t.name}`,
        actWords: `Stop timer "${t.name}"`,
        run: () => s.onToggleTimer?.(t.id),
      });

  if (s.movementMode !== 'normal')
    started({
      id: 'movement',
      color: CHIP_ACCENT.movement,
      name: s.movementMode.charAt(0).toUpperCase() + s.movementMode.slice(1),
      about: `Movement mode: ${s.movementMode}`,
      act: 'Change',
      actWords: 'Change the movement mode',
      run: s.onToggleMovementMode,
    });
  if (s.babelEnabled && s.babelLanguage)
    started({
      id: 'babel',
      color: CHIP_ACCENT.babel,
      name: 'Babel',
      at: s.babelNextAt,
      about: `Babel: training ${s.babelLanguage}`,
      actWords: 'Stop Babel',
      run: s.onToggleBabel,
    });
  if (s.inscriberActive)
    started({
      id: 'inscriber',
      command: '/autoinscribe off',
      color: CHIP_ACCENT.inscriber,
      name: 'Autoinscribe',
      count: s.inscriberCycleCount,
      about: `Autoinscribe: ${s.inscriberSpell ?? '?'}${s.inscriberAwaits ? `, waiting for ${s.inscriberAwaits}` : ''}`,
      actWords: 'Stop autoinscribe',
      run: s.onStopInscriber,
    });
  if (s.casterActive) {
    const cast = `Autocast: ${s.casterSpell ?? '?'} @${s.casterPower ?? '?'}`;
    const weighed = s.casterWeightMode;
    started({
      id: 'caster',
      command: '/autocast off',
      color: weighed ? CHIP_ACCENT.casterWeight : CHIP_ACCENT.caster,
      name: weighed ? 'Autocast+Wt' : 'Autocast',
      count: s.casterCycleCount,
      about: weighed ? `${cast}, carrying ${s.casterCarriedWeight} ${s.casterWeightItem}` : cast,
      actWords: 'Stop autocast',
      run: s.onStopCaster,
    });
  }
  if (s.concActive)
    started({
      id: 'conc',
      command: '/autoconc off',
      color: CHIP_ACCENT.conc,
      name: 'Autoconc',
      count: s.concCycleCount,
      about: `Autoconc: ${s.concAction ?? '?'}`,
      actWords: 'Stop autoconc',
      run: s.onStopConc,
    });
  if (s.studyActive) {
    const between =
      s.studyDelaySeconds > 0 ? `, ${formatDelay(s.studyDelaySeconds)} between studies` : '';
    started({
      id: 'study',
      command: '/autostudy off',
      color: CHIP_ACCENT.study,
      name: 'Autostudy',
      count: s.studyCycleCount,
      about: `Autostudy: ${s.studyLabel ?? '?'}${between}`,
      actWords: 'Stop autostudy',
      run: s.onStopStudy,
    });
  }
  if (s.refreshActive)
    started({
      id: 'refresh',
      command: '/autorefresh off',
      color: CHIP_ACCENT.refresh,
      name: 'Autorefresh',
      count: s.refreshCycleCount,
      about: s.refreshCurrentTarget
        ? `Autorefresh: casting on ${s.refreshCurrentTarget}`
        : `Autorefresh: ${s.refreshTargets.join(', ')} (waiting for full conc)`,
      actWords: 'Stop autorefresh',
      run: s.onStopRefresh,
    });
  if (s.powercastActive) {
    const [detail, about] = powercastWords(s);
    started({
      id: 'powercast',
      command: '/autopowercast off',
      color: CHIP_ACCENT.powercast,
      name: 'Autopowercast',
      detail,
      count: s.powercastCycleCount,
      about,
      actWords: 'Stop autopowercast',
      run: s.onStopPowercast,
    });
  }
  if (s.channelState.active) {
    const [detail, about] = channelWords(s.channelState, s.castCost);
    started({
      id: 'channel',
      command: '/autochannel off',
      color: CHIP_ACCENT.channel,
      name: 'Autochannel',
      detail,
      about,
      actWords: 'Stop autochannel',
      run: s.onStopChannel,
    });
  }
  if (s.announceMode !== 'off')
    started({
      id: 'announce',
      command: '/announce off',
      color: CHIP_ACCENT.announce,
      name: `Announce ${s.announceMode}`,
      about: `Announcing: ${s.announceMode}`,
      busy: false,
      actWords: 'Stop announcing',
      run: s.onStopAnnounce,
    });
  return list;
}
