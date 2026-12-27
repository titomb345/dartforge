import { useSyncExternalStore } from 'react';
import { automationRuns } from '../lib/automationRuns';

const nothing = () => () => {};

/** Renders again when something goes off, while `active` */
export function useAutomationRuns(active = true) {
  useSyncExternalStore(active ? automationRuns.subscribe : nothing, () =>
    active ? automationRuns.version : -1
  );
  return automationRuns;
}

/** Whether the player stopped all triggers and timers (renders again only for that) */
export const useStopped = (): boolean =>
  useSyncExternalStore(automationRuns.subscribe, () => automationRuns.paused);
