import { useEffect, useMemo, useState } from 'react';
import { auraPhrase } from '../lib/autoPowercast';
import { formatDelay } from '../lib/autoStudy';
import { CHIP_ACCENT } from '../lib/accents';
import type { TimerBadgeKind } from '../hooks/useAppSettings';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useStopped } from '../hooks/useAutomationRuns';
import { automationRuns } from '../lib/automationRuns';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import { useSpotlight } from '../contexts/SpotlightContext';
import { Countdown } from './Countdown';
import { TimerIcon } from './icons';
import { PopoverMenu } from './PopoverMenu';
import { StatusBadge } from './StatusBadge';

/** Your own timers with a chip each; the rest are behind "+N" */
const SHOWN_TIMERS = 2;

/**
 * What runs by itself, at the right end of the line with the quick buttons:
 * refreshers and timers on a clock as plain text, then the things you
 * started, each with a dot. All of them stop with the same ×.
 */
export function RunningChips() {
  const {
    antiIdleEnabled,
    antiIdleCommand,
    antiIdleMinutes,
    antiIdleNextAt,
    onToggleAntiIdle,
    alignmentTrackingEnabled,
    alignmentTrackingMinutes,
    alignmentNextAt,
    onToggleAlignmentTracking,
    whoAutoRefreshEnabled,
    whoRefreshMinutes,
    whoNextAt,
    onToggleWhoAutoRefresh,
    equipAutoRefreshEnabled,
    equipRefreshMinutes,
    equipNextAt,
    onToggleEquipAutoRefresh,
    statsCheckEnabled,
    statsCheckMinutes,
    statsNextAt,
    onToggleStatsCheck,
    activeTimers,
    onToggleTimer,
    movementMode,
    onToggleMovementMode,
    babelEnabled,
    babelLanguage,
    babelNextAt,
    onToggleBabel,
    inscriberActive,
    inscriberSpell,
    inscriberCycleCount,
    onStopInscriber,
    casterActive,
    casterSpell,
    casterPower,
    casterCycleCount,
    casterWeightMode,
    casterCarriedWeight,
    casterWeightItem,
    onStopCaster,
    concActive,
    concAction,
    concCycleCount,
    onStopConc,
    studyActive,
    studyLabel,
    studyCycleCount,
    studyDelaySeconds,
    onStopStudy,
    refreshActive,
    refreshTargets,
    refreshCurrentTarget,
    refreshCycleCount,
    onStopRefresh,
    powercastActive,
    powercastPhase,
    powercastWaitingFor,
    powercastAuraLabel,
    powercastChannelsDone,
    powercastChannelCount,
    powercastCycleCount,
    onStopPowercast,
    announceMode,
    onStopAnnounce,
  } = useCommandInputContext();
  const { showTimerBadges, hiddenTimerBadges } = useAppSettingsContext();
  const showsTimer = (kind: TimerBadgeKind) => showTimerBadges && !hiddenTimerBadges.includes(kind);
  const { active: spotlightActive } = useSpotlight();
  const paused = useStopped();
  const hasActiveTimers = activeTimers && activeTimers.length > 0;
  const [timerMenu, setTimerMenu] = useState<{ x: number; y: number } | null>(null);
  const noMoreTimers = (activeTimers?.length ?? 0) <= SHOWN_TIMERS;
  useEffect(() => {
    if (noMoreTimers) setTimerMenu(null);
  }, [noMoreTimers]);

  // Autopowercast chip text — the loop spends most of its time either
  // channelling or waiting for concentration and aura to come back.
  const powercastLabel = useMemo(() => {
    if (powercastPhase === 'waiting') {
      if (powercastWaitingFor === 'resume') {
        return {
          short: 'aura',
          title: `Autopowercast: out of aura with ${powercastChannelsDone} of ${powercastChannelCount} channels stored, waiting for it to come back`,
        };
      }
      // The aura is only checked before a round of channels, not before the cast
      const back =
        powercastAuraLabel && powercastWaitingFor === 'channel'
          ? `full concentration and ${auraPhrase(powercastAuraLabel)}`
          : 'full concentration';
      const then = powercastWaitingFor === 'cast' ? 'powercasting' : 'channelling';
      return { short: 'wait', title: `Autopowercast: waiting for ${back} before ${then}` };
    }
    if (powercastPhase === 'casting') {
      return { short: 'cast', title: 'Autopowercast: powercasting' };
    }
    return {
      short: `${powercastChannelsDone}/${powercastChannelCount}`,
      title: `Autopowercast: channel ${powercastChannelsDone} of ${powercastChannelCount}`,
    };
  }, [
    powercastPhase,
    powercastWaitingFor,
    powercastAuraLabel,
    powercastChannelsDone,
    powercastChannelCount,
  ]);

  return (
    <div
      data-help-id="running-chips"
      className="flex flex-wrap items-center justify-end gap-1 ml-auto max-w-full empty:hidden"
    >
      {paused && (
        <StatusBadge
          color="#f5b041"
          title="Your own triggers and timers are stopped. Click to start them again"
          onClick={() => automationRuns.startAll()}
        >
          <span>your triggers and timers are stopped</span>
          <span className="underline underline-offset-2">start</span>
        </StatusBadge>
      )}

      {showsTimer('alignment') && alignmentTrackingEnabled && (
        <StatusBadge
          kind="scheduled"
          color={CHIP_ACCENT.alignment}
          title={`Alignment check every ${alignmentTrackingMinutes}m`}
          onStop={onToggleAlignmentTracking}
          stopTitle="Stop alignment checks"
        >
          <span>align</span>
          <span className="text-text-label">
            {alignmentNextAt ? <Countdown at={alignmentNextAt} /> : `${alignmentTrackingMinutes}m`}
          </span>
        </StatusBadge>
      )}

      {showsTimer('who') && whoAutoRefreshEnabled && (
        <StatusBadge
          kind="scheduled"
          color={CHIP_ACCENT.who}
          title={`Who list refresh every ${whoRefreshMinutes}m`}
          onStop={onToggleWhoAutoRefresh}
          stopTitle="Stop who refresh"
        >
          <span>who</span>
          <span className="text-text-label">
            {whoNextAt ? <Countdown at={whoNextAt} /> : `${whoRefreshMinutes}m`}
          </span>
        </StatusBadge>
      )}

      {showsTimer('equip') && equipAutoRefreshEnabled && (
        <StatusBadge
          kind="scheduled"
          color={CHIP_ACCENT.equip}
          title={`Held equipment re-sync every ${equipRefreshMinutes}m`}
          onStop={onToggleEquipAutoRefresh}
          stopTitle="Stop equipment re-sync"
        >
          <span>equip</span>
          <span className="text-text-label">
            {equipNextAt ? <Countdown at={equipNextAt} /> : `${equipRefreshMinutes}m`}
          </span>
        </StatusBadge>
      )}

      {showsTimer('stats') && statsCheckEnabled && (
        <StatusBadge
          kind="scheduled"
          color={CHIP_ACCENT.stats}
          title={`Stats check every ${statsCheckMinutes}m`}
          onStop={onToggleStatsCheck}
          stopTitle="Stop stats checks"
        >
          <span>stats</span>
          <span className="text-text-label">
            {statsNextAt ? <Countdown at={statsNextAt} /> : `${statsCheckMinutes}m`}
          </span>
        </StatusBadge>
      )}

      {showsTimer('antiIdle') && antiIdleEnabled && !alignmentTrackingEnabled && (
        <StatusBadge
          kind="scheduled"
          color={CHIP_ACCENT.antiIdle}
          title={`Anti-idle: "${antiIdleCommand}" every ${antiIdleMinutes}m`}
          onStop={onToggleAntiIdle}
          stopTitle="Stop anti-idle"
        >
          <span>idle</span>
          <span className="text-text-label">
            {antiIdleNextAt ? <Countdown at={antiIdleNextAt} /> : `${antiIdleMinutes}m`}
          </span>
        </StatusBadge>
      )}

      {/* Custom timer countdown chips (soonest first); the rest fold into +N */}
      {showsTimer('custom') &&
        activeTimers &&
        activeTimers.length > 0 &&
        (() => {
          const visible = activeTimers.slice(0, SHOWN_TIMERS);
          const overflow = activeTimers.slice(SHOWN_TIMERS);

          return (
            <>
              {visible.map((t) => (
                <StatusBadge
                  key={t.id}
                  kind="scheduled"
                  color={CHIP_ACCENT.timer}
                  title={`Timer: ${t.name}`}
                  onStop={() => onToggleTimer?.(t.id)}
                  stopTitle={`Stop timer "${t.name}"`}
                >
                  <span className="max-w-[80px] truncate">{t.name}</span>
                  <span className="text-text-label">
                    <Countdown at={t.nextAt} />
                  </span>
                </StatusBadge>
              ))}
              {overflow.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={(e: React.MouseEvent) =>
                      setTimerMenu(timerMenu ? null : { x: e.clientX, y: e.clientY })
                    }
                    title={`${overflow.length} more timer${overflow.length === 1 ? '' : 's'}`}
                    className="h-[22px] px-1.5 rounded-[5px] text-[11px] font-mono text-text-muted hover:text-text-heading hover:bg-white/5 cursor-pointer"
                  >
                    +{overflow.length}
                  </button>
                  {timerMenu && (
                    <PopoverMenu
                      x={timerMenu.x}
                      y={timerMenu.y}
                      onClose={() => setTimerMenu(null)}
                      className="bg-bg-primary border rounded-lg shadow-lg py-1 min-w-[180px]"
                      style={{ borderColor: `${CHIP_ACCENT.timer}4d` }}
                    >
                      {overflow.map((t) => (
                        <div
                          key={t.id}
                          className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-mono"
                          style={{ color: CHIP_ACCENT.timer }}
                        >
                          <TimerIcon size={8} />
                          <span className="flex-1 truncate">{t.name}</span>
                          <span className="shrink-0 text-text-label">
                            <Countdown at={t.nextAt} />
                          </span>
                          <button
                            type="button"
                            onClick={() => onToggleTimer?.(t.id)}
                            title={`Stop timer "${t.name}"`}
                            aria-label={`Stop timer "${t.name}"`}
                            className="chip-stop"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </PopoverMenu>
                  )}
                </>
              )}
            </>
          );
        })()}

      {/* Something to point at while the guide shows this place and nothing runs */}
      {spotlightActive?.helpId === 'running-chips' &&
        (!showTimerBadges ||
          hiddenTimerBadges.length > 0 ||
          (!hasActiveTimers &&
            !antiIdleEnabled &&
            !alignmentTrackingEnabled &&
            !whoAutoRefreshEnabled)) && (
          <StatusBadge kind="scheduled" color={CHIP_ACCENT.timer} title="Example timer chip">
            <span>heal</span>
            <span className="text-text-label">0:25</span>
          </StatusBadge>
        )}

      {movementMode !== 'normal' && (
        <StatusBadge
          color={CHIP_ACCENT.movement}
          title={`Movement mode: ${movementMode}. Click to cycle (Numpad / or /movemode)`}
          onClick={onToggleMovementMode}
          animate
        >
          <span>{movementMode.charAt(0).toUpperCase() + movementMode.slice(1)}</span>
        </StatusBadge>
      )}

      {babelEnabled && babelLanguage && (
        <StatusBadge
          color={CHIP_ACCENT.babel}
          title={`Babel: training ${babelLanguage}`}
          onStop={onToggleBabel}
          stopTitle="Stop Babel"
          animate
        >
          <span>Babel</span>
          {babelNextAt && (
            <span className="opacity-70">
              <Countdown at={babelNextAt} />
            </span>
          )}
        </StatusBadge>
      )}

      {inscriberActive && (
        <StatusBadge
          color={CHIP_ACCENT.inscriber}
          title={`Autoinscribe: ${inscriberSpell ?? '?'}`}
          onStop={onStopInscriber}
          stopTitle="Stop autoinscribe"
          animate
        >
          <span>Autoinscribe</span>
          {inscriberCycleCount > 0 && <span className="opacity-70">x{inscriberCycleCount}</span>}
        </StatusBadge>
      )}

      {casterActive && (
        <StatusBadge
          color={casterWeightMode ? CHIP_ACCENT.casterWeight : CHIP_ACCENT.caster}
          title={
            casterWeightMode
              ? `Autocast: ${casterSpell ?? '?'} @${casterPower ?? '?'}, carrying ${casterCarriedWeight} ${casterWeightItem}`
              : `Autocast: ${casterSpell ?? '?'} @${casterPower ?? '?'}`
          }
          onStop={onStopCaster}
          stopTitle="Stop autocast"
          animate
        >
          <span>{casterWeightMode ? 'Autocast+Wt' : 'Autocast'}</span>
          {casterCycleCount > 0 && <span className="opacity-70">x{casterCycleCount}</span>}
        </StatusBadge>
      )}

      {concActive && (
        <StatusBadge
          color={CHIP_ACCENT.conc}
          title={`Autoconc: ${concAction ?? '?'}`}
          onStop={onStopConc}
          stopTitle="Stop autoconc"
          animate
        >
          <span>Autoconc</span>
          {concCycleCount > 0 && <span className="opacity-70">x{concCycleCount}</span>}
        </StatusBadge>
      )}

      {studyActive && (
        <StatusBadge
          color={CHIP_ACCENT.study}
          title={
            studyDelaySeconds > 0
              ? `Autostudy: ${studyLabel ?? '?'}, ${formatDelay(studyDelaySeconds)} between studies`
              : `Autostudy: ${studyLabel ?? '?'}`
          }
          onStop={onStopStudy}
          stopTitle="Stop autostudy"
          animate
        >
          <span>Autostudy</span>
          {studyCycleCount > 0 && <span className="opacity-70">x{studyCycleCount}</span>}
        </StatusBadge>
      )}

      {refreshActive && (
        <StatusBadge
          color={CHIP_ACCENT.refresh}
          title={
            refreshCurrentTarget
              ? `Autorefresh: casting on ${refreshCurrentTarget}`
              : `Autorefresh: ${refreshTargets.join(', ')} (waiting for full conc)`
          }
          onStop={onStopRefresh}
          stopTitle="Stop autorefresh"
          animate
        >
          <span>Autorefresh</span>
          {refreshCycleCount > 0 && <span className="opacity-70">x{refreshCycleCount}</span>}
        </StatusBadge>
      )}

      {powercastActive && (
        <StatusBadge
          color={CHIP_ACCENT.powercast}
          title={powercastLabel.title}
          onStop={onStopPowercast}
          stopTitle="Stop autopowercast"
          animate
        >
          <span>Autopowercast</span>
          <span className="opacity-70">{powercastLabel.short}</span>
          {powercastCycleCount > 0 && <span className="opacity-70">x{powercastCycleCount}</span>}
        </StatusBadge>
      )}

      {announceMode !== 'off' && (
        <StatusBadge
          color={CHIP_ACCENT.announce}
          title={`Announcing: ${announceMode}`}
          onStop={onStopAnnounce}
          stopTitle="Stop announcing"
        >
          <span>Announce {announceMode}</span>
        </StatusBadge>
      )}
    </div>
  );
}
