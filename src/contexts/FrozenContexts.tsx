import { useRef, type ReactNode } from 'react';
import { TerminalThemeProvider, useTerminalTheme } from './TerminalThemeContext';
import { AppSettingsProvider, useAppSettingsContext } from './AppSettingsContext';
import { VariableProvider, useVariableContext } from './VariableContext';
import { AliasProvider, useAliasContext } from './AliasContext';
import { TriggerProvider, useTriggerContext } from './TriggerContext';
import { TimerProvider, useTimerContext } from './TimerContext';
import { SignatureProvider, useSignatureContext } from './SignatureContext';
import { SkillTrackerProvider, useSkillTrackerContext } from './SkillTrackerContext';
import { ChatProvider, useChatContext } from './ChatContext';
import { ImproveCounterProvider, useImproveCounterContext } from './ImproveCounterContext';
import { MapProvider, useMapContext } from './MapContext';
import { AllocProvider, useAllocContext } from './AllocContext';
import { LoadoutProvider, useLoadoutContext } from './LoadoutContext';
import { BodyFightProvider, useBodyFightContext } from './BodyFightContext';
import { WhoProvider, useWhoContext } from './WhoContext';
import { WhoTitleProvider, useWhoTitleContext } from './WhoTitleContext';
import { SocialProvider, useSocialContext } from './SocialContext';

/**
 * While `frozen`, everything inside keeps the elements and the app's context
 * values it last had, so React has nothing to render there however much the
 * game does. Unfreezing hands over the current ones in the same render, so
 * nothing old is ever shown. State, scroll positions and running effects
 * inside are not touched.
 *
 * A context missing from this list is only a lost saving: it stays live.
 */
export function FrozenContexts({ frozen, children }: { frozen: boolean; children: ReactNode }) {
  const live = {
    children,
    theme: useTerminalTheme(),
    settings: useAppSettingsContext(),
    variables: useVariableContext(),
    aliases: useAliasContext(),
    triggers: useTriggerContext(),
    timers: useTimerContext(),
    signatures: useSignatureContext(),
    skills: useSkillTrackerContext(),
    chat: useChatContext(),
    counters: useImproveCounterContext(),
    map: useMapContext(),
    alloc: useAllocContext(),
    loadout: useLoadoutContext(),
    bodyFight: useBodyFightContext(),
    who: useWhoContext(),
    whoTitles: useWhoTitleContext(),
    social: useSocialContext(),
  };
  const heldRef = useRef(live);
  if (!frozen) heldRef.current = live;
  const c = heldRef.current;

  return (
    <TerminalThemeProvider value={c.theme}>
      <AppSettingsProvider value={c.settings}>
        <VariableProvider value={c.variables}>
          <AliasProvider value={c.aliases}>
            <TriggerProvider value={c.triggers}>
              <TimerProvider value={c.timers}>
                <SignatureProvider value={c.signatures}>
                  <SkillTrackerProvider value={c.skills}>
                    <ChatProvider value={c.chat}>
                      <ImproveCounterProvider value={c.counters}>
                        <MapProvider value={c.map}>
                          <AllocProvider value={c.alloc}>
                            <LoadoutProvider value={c.loadout}>
                              <BodyFightProvider value={c.bodyFight}>
                                <WhoProvider value={c.who}>
                                  <WhoTitleProvider value={c.whoTitles}>
                                    <SocialProvider value={c.social}>{c.children}</SocialProvider>
                                  </WhoTitleProvider>
                                </WhoProvider>
                              </BodyFightProvider>
                            </LoadoutProvider>
                          </AllocProvider>
                        </MapProvider>
                      </ImproveCounterProvider>
                    </ChatProvider>
                  </SkillTrackerProvider>
                </SignatureProvider>
              </TimerProvider>
            </TriggerProvider>
          </AliasProvider>
        </VariableProvider>
      </AppSettingsProvider>
    </TerminalThemeProvider>
  );
}
