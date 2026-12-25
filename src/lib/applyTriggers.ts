import type { TriggerMatch } from '../types/trigger';
import { substituteCaptures, expandTriggerBody } from './triggerEngine';
import { runScript, triggerWords } from './scriptEngine';
import { executeCommands, type CommandRunner } from './commandUtils';

export interface TriggerRunContext {
  activeCharacter: string | null;
  /** Where the trigger bodies' commands, echoes and sounds go */
  runner: CommandRunner;
  globalScript: string;
  separator: string;
  playSound: (name: number | string) => void;
}

export interface TriggerLineEffect {
  gag: boolean;
  highlight: string | null;
  replacement?: string;
}

/**
 * What the triggers that matched a line do: gag, highlight or rewrite it
 * (the last matching rewrite wins over `replacement`, e.g. skill-count
 * injection), play their sound, and run their body in the background.
 */
export function applyTriggerMatches(
  matches: TriggerMatch[],
  ctx: TriggerRunContext,
  replacement?: string
): TriggerLineEffect {
  let gag = false;
  let highlight: string | null = null;

  for (const match of matches) {
    if (match.trigger.gag) gag = true;
    if (match.trigger.highlight) highlight = match.trigger.highlight;
    // Optional line rewrite — substitutes captures, overrides any earlier
    // replacement (e.g. skill-count injection). Last matching trigger wins.
    if (match.trigger.replacement) {
      replacement = substituteCaptures(match.trigger.replacement, match, ctx.activeCharacter);
    }
    // Play sound: new soundName field takes priority, fall back to legacy soundAlert
    const soundToPlay = match.trigger.soundName ?? (match.trigger.soundAlert ? 'chime1' : null);
    if (soundToPlay) {
      ctx.playSound(soundToPlay);
    }

    // Expand and execute trigger body asynchronously
    if (match.trigger.body.trim()) {
      const work =
        match.trigger.bodyMode === 'script'
          ? runScript(
              {
                kind: 'trigger',
                id: match.trigger.id,
                name: match.trigger.name || match.trigger.pattern,
              },
              match.trigger.body,
              triggerWords(match, ctx.activeCharacter),
              ctx.runner,
              ctx.globalScript
            )
          : (() => {
              const raw = expandTriggerBody(
                match.trigger.body,
                match,
                ctx.activeCharacter,
                ctx.separator
              );
              const commands = raw.flatMap((cmd) =>
                cmd.type === 'send' ? ctx.runner.expand(cmd.text) : [cmd]
              );
              return executeCommands(commands, ctx.runner);
            })();
      work.catch(() => {});
    }
  }

  return { gag, highlight, replacement };
}
