import { createContext, useContext, useMemo } from 'react';
import { useAliasContext } from '../contexts/AliasContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useSkillTrackerContext } from '../contexts/SkillTrackerContext';
import type { Reads, TryTools } from '../lib/automationPreview';

export interface AutomationApp {
  /** What scripts may look at in the running app */
  reads: Reads;
  globalScript: string;
  playSound: (name: string) => void;
}

export const AutomationAppContext = createContext<AutomationApp | null>(null);

export function useAutomationApp(): AutomationApp {
  const app = useContext(AutomationAppContext);
  if (!app) throw new Error('useAutomationApp must be used within the automation panel');
  return app;
}

/** What "Try it" works with: the aliases, the settings, and the app to look at */
export function useAutomationTools(): TryTools {
  const { reads, globalScript } = useAutomationApp();
  const { merged: aliases, enableSpeedwalk } = useAliasContext();
  const { commandSeparator: separator } = useAppSettingsContext();
  const { activeCharacter } = useSkillTrackerContext();
  return useMemo(
    () => ({ aliases, separator, enableSpeedwalk, activeCharacter, globalScript, reads }),
    [aliases, separator, enableSpeedwalk, activeCharacter, globalScript, reads]
  );
}
