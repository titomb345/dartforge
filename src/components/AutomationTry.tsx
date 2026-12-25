/** "Try it" in the editors: what would happen, without the game getting anything */

import { useEffect, useMemo, useState } from 'react';
import { useAutomationTools } from '../hooks/useAutomationTools';
import type { AutoItem, AutoKind, ItemScope } from '../lib/automationItems';
import { itemTitle, withDraft } from '../lib/automationList';
import { tryAlias, tryTimer, tryTrigger, type Trial, type Tried } from '../lib/automationPreview';
import { cn } from '../lib/cn';
import { NpcGagTracker, shouldGagLine } from '../lib/gagPatterns';
import { readHighlight, textHex } from '../lib/triggerColors';
import { previewTriggers } from '../lib/triggerEngine';
import type { Alias } from '../types/alias';
import type { Timer } from '../types/timer';
import type { Trigger } from '../types/trigger';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useCommandInputContext } from '../contexts/CommandInputContext';
import { useAliasContext } from '../contexts/AliasContext';
import { useTriggerContext } from '../contexts/TriggerContext';
import { chipClass, fieldClass, GrowingText, TONE } from './AutomationParts';
import { ChevronDownIcon, PlayIcon } from './icons';
import { menuItemClass, MenuButton } from './MenuButton';

function TriedLines({ tried }: { tried: Tried }) {
  return (
    <>
      {tried.lines.map((line, n) => (
        <div key={n} className={cn('whitespace-pre-wrap break-words', !line.sent && TONE.dim)}>
          {line.sent ? line.text : `(${line.text})`}
          {line.times > 1 && <span className={TONE.dim}> ({line.times} times)</span>}
        </div>
      ))}
      {tried.cut && <div className={TONE.warn}>and so on: it goes on for a long time</div>}
      {tried.error && <div className={TONE.bad}>{tried.error.message}</div>}
      {tried.lines.length === 0 && !tried.error && <div className={TONE.dim}>Sends nothing</div>}
    </>
  );
}

/** Commands show at once; a script runs when asked to */
export function TrialResult({ trial, lead }: { trial: Trial; lead?: string }) {
  const [tried, setTried] = useState<Tried | null>(null);
  useEffect(() => {
    let current = true;
    setTried(null);
    if (!trial.script) trial.tried.then((t) => current && setTried(t));
    return () => {
      current = false;
    };
  }, [trial]);
  const run = () => {
    if (trial.script) trial.run().then(setTried);
  };
  // (Before a script has run nobody knows what it sends)
  const says = trial.script && !tried ? (lead === 'Sends' ? null : 'Goes off') : lead;
  return (
    <>
      {(says || trial.script) && (
        <div className={cn('flex items-center gap-2', TONE.good)}>
          {lead && says && <span>{says}</span>}
          {trial.script && (
            <button type="button" onClick={run} className={cn(chipClass, 'gap-1.5')}>
              <PlayIcon size={9} />
              {tried ? 'Run it again' : 'Run the script'}
            </button>
          )}
          {trial.script && !tried && (
            <span className={cn('font-sans text-[12px]', TONE.dim)}>
              Nothing it sends reaches the game
            </span>
          )}
        </div>
      )}
      {tried && <TriedLines tried={tried} />}
    </>
  );
}

const Values = ({ values }: { values: [string, string][] }) =>
  values.length > 0 ? (
    <div className="break-words">
      {values.map(([name, value]) => (
        <span key={name} className="mr-3.5">
          <span className={TONE.dim}>{name} </span>
          {value}
        </span>
      ))}
    </div>
  ) : null;

/** The last lines of the game, to try one of them */
function RecentLines({ onPick }: { onPick: (line: string) => void }) {
  const { recentLinesRef } = useCommandInputContext();
  return (
    <MenuButton
      icon={<ChevronDownIcon size={9} />}
      title="One of the last lines of the game"
      className="max-w-none! w-[300px]"
    >
      {(close) => {
        const lines = [...new Set(recentLinesRef.current)].slice(0, 40);
        if (lines.length === 0)
          return <div className={cn('px-2 py-1', TONE.dim)}>No lines from the game yet</div>;
        return lines.map((line) => (
          <button
            key={line}
            onClick={() => {
              onPick(line);
              close();
            }}
            className={cn(menuItemClass, 'font-mono')}
          >
            <span className="truncate">{line}</span>
          </button>
        ));
      }}
    </MenuButton>
  );
}

export function TryIt({
  kind,
  item,
  scope,
  line,
  onLine,
}: {
  kind: AutoKind;
  item: AutoItem;
  scope: ItemScope;
  /** What is tried; null: not touched yet, so a fitting one is found */
  line: string | null;
  onLine: (line: string) => void;
}) {
  const tools = useAutomationTools();
  const { merged: triggers } = useTriggerContext();
  const aliasStore = useAliasContext();
  const { gagGroups, gaggedNpcs } = useAppSettingsContext();
  const { recentLinesRef } = useCommandInputContext();

  // One to begin with: a line of the game it goes off on, else the pattern itself
  const example = useMemo(() => {
    if (kind === 'timer') return '';
    if (kind === 'alias') {
      const { pattern, matchMode } = item as Alias;
      if (!pattern.trim() || matchMode === 'regex') return '';
      return matchMode === 'prefix' && /\$[\d*!-]/.test(item.body) ? `${pattern} sword` : pattern;
    }
    const trigger = { ...(item as Trigger), enabled: true };
    if (!trigger.pattern.trim()) return '';
    const seen = recentLinesRef.current.find((l) => previewTriggers(l, [trigger]).length > 0);
    return seen ?? (trigger.matchMode === 'regex' ? '' : trigger.pattern);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- from what the pattern says, not from each edit of the rest
  }, [kind, (item as Alias).pattern, (item as Alias).matchMode, recentLinesRef]);
  const text = line ?? example;

  const result = useMemo(() => {
    if (kind === 'timer') return { kind, trial: tryTimer(item as Timer, tools) } as const;
    if (!text.trim() || !(item as Alias).pattern.trim()) return null;
    if (kind === 'alias') {
      const draft = { ...(item as Alias), id: item.id || 'draft', enabled: true };
      const aliases = withDraft(draft, scope, aliasStore);
      return { kind, tried: tryAlias(draft, aliases, text, tools) } as const;
    }
    const tried = tryTrigger(item as Trigger, text, tools);
    const others = previewTriggers(
      text.split('\n')[0],
      triggers.filter((t) => t.id !== item.id)
    ).map((m) => itemTitle('trigger', m.trigger));
    const unseen = shouldGagLine(text.split('\n')[0], gagGroups, new NpcGagTracker(), gaggedNpcs);
    return { kind, tried, others: [...new Set(others)], unseen } as const;
  }, [kind, item, scope, aliasStore, text, tools, triggers, gagGroups, gaggedNpcs]);

  const trigger = kind === 'trigger' ? (item as Trigger) : null;
  const { text: color, behind } = readHighlight(trigger?.highlight);

  return (
    <>
      {kind !== 'timer' && (
        <div className="flex items-start gap-1">
          <GrowingText
            value={text}
            onChange={(e) =>
              onLine(trigger?.multiLine ? e.target.value : e.target.value.replace(/\n/g, ' '))
            }
            // Typing replaces the example it begins with
            onFocus={(e) => {
              const field = e.target;
              if (line === null)
                setTimeout(() => document.activeElement === field && field.select());
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !trigger?.multiLine) e.preventDefault();
            }}
            max={trigger?.multiLine ? 8 : 4}
            aria-label="Try it"
            placeholder={
              kind === 'alias'
                ? 'Type it as you would in the game'
                : trigger?.multiLine
                  ? 'Paste the lines from the game'
                  : 'Paste a line from the game'
            }
            className={fieldClass}
          />
          {trigger && <RecentLines onPick={onLine} />}
        </div>
      )}
      <div
        className={cn(
          'font-mono text-[11.5px] leading-[18px] mt-1 select-text max-h-[220px] overflow-y-auto',
          TONE.text
        )}
      >
        {result?.kind === 'timer' &&
          (result.trial ? (
            <TrialResult
              trial={result.trial}
              lead={result.trial.script ? undefined : 'Each time, it sends'}
            />
          ) : (
            <div className={TONE.dim}>Say what it does first</div>
          ))}
        {result?.kind === 'alias' &&
          (!item.body.trim() ? (
            <div className={TONE.dim}>Say what it does first</div>
          ) : result.tried.hit ? (
            <>
              <TrialResult trial={result.tried.trial} lead="Sends" />
              {(item as Alias).matchMode === 'regex' && (
                <Values
                  values={result.tried.args.slice(0, 9).map((arg, n) => [`$${n + 1}`, arg])}
                />
              )}
            </>
          ) : result.tried.other ? (
            <div className={TONE.warn}>
              Your alias “{itemTitle('alias', result.tried.other)}” goes first here, so this one
              does not run
            </div>
          ) : (
            <div className={TONE.dim}>Typing this does not start the alias</div>
          ))}
        {result?.kind === 'trigger' && (
          <>
            {result.unseen && (
              <div className={TONE.warn}>
                Your built-in gags hide this line, so triggers never get it
              </div>
            )}
            {!result.tried ? (
              <div className={TONE.dim}>
                It does not go off on {trigger!.multiLine ? 'these lines' : 'this line'}
                {trigger!.matchMode === 'exact' &&
                  ' (“is exactly” wants all of the line, with the same capitals)'}
              </div>
            ) : (
              <>
                {result.tried.open && (
                  <div className={TONE.warn}>It starts here, and waits for the last line</div>
                )}
                {result.tried.trial ? (
                  <TrialResult
                    trial={result.tried.trial}
                    lead={result.tried.open ? 'Then it sends' : 'Goes off, and sends'}
                  />
                ) : (
                  !result.tried.open && <div className={TONE.good}>Goes off</div>
                )}
                {trigger!.gag && <div className={TONE.dim}>(the line is hidden)</div>}
                {!trigger!.gag && (result.tried.shown !== null || trigger!.highlight) && (
                  <div className="break-words">
                    <span className={TONE.dim}>You see </span>
                    <span
                      style={{
                        color: textHex(color) ?? undefined,
                        background: behind ?? undefined,
                      }}
                    >
                      {result.tried.shown ?? result.tried.match.line}
                    </span>
                  </div>
                )}
                <Values
                  values={result.tried.match.captures
                    .slice(1, 10)
                    .map((value, n) => [`$${n + 1}`, value])}
                />
              </>
            )}
            {result.others.length > 0 && (
              <div className={TONE.warn}>
                {result.others
                  .slice(0, 3)
                  .map((name) => `“${name}”`)
                  .join(', ')}
                {result.others.length > 3 && ` and ${result.others.length - 3} more`}{' '}
                {result.others.length === 1 ? 'goes' : 'go'} off on this line too
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
