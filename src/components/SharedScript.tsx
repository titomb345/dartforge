/** The script whose functions every other script can use */

import { useMemo, useState } from 'react';
import { cn } from '../lib/cn';
import { checkScript } from '../lib/scriptEngine';
import { functionsOf, whoCalls, type Source } from '../lib/whoUses';
import { LinkButton } from './AutomationBody';
import { chipClass, FootButton, LINE, TONE } from './AutomationParts';
import { ScriptEditor } from './ScriptEditor';
import { SCRIPT_API_HELP_ROWS, SyntaxHelpTable } from './SyntaxHelpTable';

const START = `// Shared functions for all scripts, for example:

async function buffUp() {
  await send('cast shield');
  await send('cast armor');
}`;

export function SharedScript({
  script,
  draft,
  sources,
  onDraft,
  onSave,
}: {
  script: string;
  /** Null: nothing changed */
  draft: string | null;
  sources: Source[];
  onDraft: (text: string | null) => void;
  onSave: (text: string) => void;
}) {
  const text = draft ?? script;
  const [goTo, setGoTo] = useState<{ line: number } | null>(null);
  const [help, setHelp] = useState(false);
  /** It has a mistake, and saving was asked for */
  const [sure, setSure] = useState(false);
  const bad = useMemo(() => checkScript(text), [text]);
  const names = useMemo(
    () => functionsOf(text).map((f) => ({ ...f, users: whoCalls(f.name, sources) })),
    [text, sources]
  );
  const save = () => {
    if (draft === null) return;
    if (bad && !sure) return setSure(true);
    setSure(false);
    onSave(draft);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-3 pt-2.5 pb-1 text-[12px] flex flex-wrap items-center gap-1.5 max-h-[84px] overflow-y-auto shrink-0">
        {names.length > 0 ? (
          <span className={TONE.dim}>Go to</span>
        ) : (
          <span className={TONE.dim}>
            Functions you write here work in every script: aliases, triggers, timers, macros and
            buttons.
          </span>
        )}
        {names.map(({ name, line, users }) => (
          <button
            key={`${name} ${line}`}
            type="button"
            onClick={() => setGoTo({ line })}
            title={
              users.length > 0
                ? `Used by: ${users.map((u) => `${u.kind} ${u.name}`).join(', ')}`
                : 'Only the shared script itself can be using it'
            }
            className={cn(chipClass, 'font-mono! text-[11.5px]! gap-1.5')}
          >
            {name}
            {users.length > 0 && <span className={TONE.dim}>{users.length}</span>}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 px-3 py-1.5">
        <ScriptEditor
          popout={false}
          value={text}
          onChange={(next) => {
            setSure(false);
            onDraft(next === script ? null : next);
          }}
          onSave={save}
          placeholder={START}
          errorLine={bad?.line}
          goTo={goTo}
        />
      </div>
      {help && (
        <div
          className={cn('max-h-[35%] overflow-y-auto mx-3 mb-1.5 rounded border shrink-0', LINE)}
        >
          <SyntaxHelpTable rows={SCRIPT_API_HELP_ROWS} />
        </div>
      )}
      <div
        className={cn(
          'flex items-center gap-2 px-3 py-2 border-t shrink-0 text-[12px]',
          sure ? 'border-[#f5b041] bg-[#f5b041]/10' : LINE
        )}
      >
        {sure ? (
          <>
            <span className={cn('flex-1', TONE.text)}>
              With this mistake in it, none of your scripts will run. Save it anyway?
            </span>
            <FootButton onClick={() => setSure(false)} autoFocus>
              Keep editing
            </FootButton>
            <FootButton go onClick={save}>
              Save
            </FootButton>
          </>
        ) : (
          <>
            <span
              className={cn('flex-1 min-w-0 truncate', bad ? TONE.bad : TONE.dim)}
              title={bad?.message}
            >
              {bad
                ? bad.message
                : draft !== null
                  ? 'Not saved yet'
                  : text.trim()
                    ? 'No mistakes in it'
                    : ''}
            </span>
            <LinkButton onClick={() => setHelp((v) => !v)}>
              {help ? 'Hide the help' : 'What can I write?'}
            </LinkButton>
            {draft !== null && <FootButton onClick={() => onDraft(null)}>Undo changes</FootButton>}
            <FootButton go disabled={draft === null} onClick={save} title="Ctrl+S">
              Save
            </FootButton>
          </>
        )}
      </div>
    </div>
  );
}
