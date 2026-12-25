/** Where a variable or a function of the shared script is used */

import type { Alias } from '../types/alias';
import type { Macro } from '../types/macro';
import type { QuickButton } from '../types';
import type { Timer } from '../types/timer';
import type { Trigger } from '../types/trigger';
import { itemTitle } from './automationList';
import { macroTitle } from './macroKeys';
import { toggleSteps } from './quickButtons';

/** Something of the player's with commands or a script in it */
export interface Source {
  /** "alias", "button" */
  kind: string;
  name: string;
  text: string;
  /** All of it JavaScript */
  script: boolean;
}

export function sourcesOf(have: {
  aliases: readonly Alias[];
  triggers: readonly Trigger[];
  timers: readonly Timer[];
  macros: readonly Macro[];
  buttons: readonly QuickButton[];
  numpad: Record<string, string>;
  shared: string;
}): Source[] {
  const items = (['alias', 'trigger', 'timer'] as const).flatMap((kind) => {
    const list: readonly (Alias | Trigger | Timer)[] = {
      alias: have.aliases,
      trigger: have.triggers,
      timer: have.timers,
    }[kind];
    return list.map((item) => ({
      kind,
      name: itemTitle(kind, item),
      text: `${item.body}\n${(item as Trigger).replacement ?? ''}`,
      script: item.bodyMode === 'script',
    }));
  });
  const buttons = have.buttons.flatMap((b) =>
    (b.toggle ? toggleSteps(b.toggle) : [b]).map((step) => ({
      kind: 'button',
      // ("AFK: off" is the button AFK)
      name: (b.label || (b.toggle?.offLabel ?? '')).split(':')[0].trim(),
      text: `${step.body}${b.toggle ? `\n$${b.toggle.variable}` : ''}`,
      script: step.bodyMode === 'script',
    }))
  );
  return [
    ...items,
    ...have.macros.map((m) => ({
      kind: 'macro',
      name: macroTitle(m),
      text: m.body,
      script: m.bodyMode === 'script',
    })),
    ...buttons,
    ...Object.values(have.numpad).map((text) => ({
      kind: 'number pad',
      name: text,
      text,
      script: false,
    })),
    { kind: 'shared script', name: '', text: have.shared, script: true },
  ];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The ones that match, each once */
function found(sources: readonly Source[], wanted: RegExp): Source[] {
  const seen = new Set<string>();
  return sources.filter(({ kind, name, text }) => {
    const key = `${kind} ${name}`;
    if (seen.has(key) || !wanted.test(text)) return false;
    seen.add(key);
    return true;
  });
}

/** `$name` in commands; in a script its name in quotes; or /var that sets it */
export function whoUsesVariable(name: string, sources: readonly Source[]): Source[] {
  const n = escape(name);
  return found(
    sources,
    new RegExp(`\\$${n}(?!\\w)|(['"\`])${n}\\1|/var\\s+(?:-\\w+\\s+)*${n}(?!\\w)`, 'i')
  );
}

/** Scripts that call it (the shared script itself left out) */
export function whoCalls(name: string, sources: readonly Source[]): Source[] {
  return found(
    sources.filter((s) => s.script && s.kind !== 'shared script'),
    new RegExp(`(?<![\\w$.])${escape(name)}(?![\\w$])`)
  );
}

export interface SharedName {
  name: string;
  /** Where it is, the first line is 1 */
  line: number;
}

/** The functions of a shared script, but not its helpers that start with "_" */
export function functionsOf(script: string): SharedName[] {
  const out: SharedName[] = [];
  script.split('\n').forEach((text, n) => {
    const name =
      /^(?:async\s+)?function\s*\*?\s*([\w$]+)|^(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/.exec(
        text
      );
    const word = name?.[1] ?? name?.[2];
    if (word && !word.startsWith('_')) out.push({ name: word, line: n + 1 });
  });
  return out;
}
