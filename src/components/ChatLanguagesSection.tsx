import { useState } from 'react';
import { cn } from '../lib/cn';
import { MudButton, MudInput, ToggleSwitch } from './shared';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { VolumeIcon, VolumeOffIcon, EyeIcon, EyeOffIcon } from './icons';

/**
 * The chat window's Languages section: which languages play the speech
 * sound, and which are kept out of the chat window altogether. The ping
 * list is always shown and editable; with "Every language pings" on it is
 * greyed out and waits for the switch to go off. Speech with no language
 * (Creators, animals, NPCs) and OOC are never affected.
 */
export function ChatLanguagesSection({
  languages,
  pingEvery,
  pingLanguages,
  hiddenLanguages,
  forgettable,
  onPingEvery,
  onTogglePing,
  onAdd,
  onToggleHidden,
  onForget,
}: {
  /** Every language worth listing (common and magic first) */
  languages: string[];
  pingEvery: boolean;
  pingLanguages: string[];
  hiddenLanguages: string[];
  /** Languages that can be deleted (typed in or hidden, never spoken) */
  forgettable: Set<string>;
  onPingEvery: (every: boolean) => void;
  onTogglePing: (lang: string) => void;
  onAdd: (lang: string) => void;
  onToggleHidden: (lang: string) => void;
  onForget: (lang: string) => void;
}) {
  const [addValue, setAddValue] = useState('');

  // A language not heard yet: type it in to put it on the ping list. There
  // is no built-in list, since some DartMUD languages are secret.
  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addValue.trim()) return;
    onAdd(addValue);
    setAddValue('');
  };

  return (
    <div className="border-b border-border-faint shrink-0 bg-bg-canvas/50">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-dim">
        <span className="text-[11px] font-mono text-purple/80 uppercase tracking-wider">
          Languages
        </span>
        <label className="flex items-center gap-1.5 text-[10px] font-mono text-text-dim">
          Every language pings
          <ToggleSwitch checked={pingEvery} onChange={onPingEvery} accent="#a78bfa" />
        </label>
      </div>
      <div className="px-3 pt-1.5 pb-1 text-[9px] font-mono text-text-dim leading-relaxed">
        {pingEvery
          ? 'Every language pings right now. The speakers below are your list, used when you turn this off.'
          : 'Only languages with the speaker lit play a sound; any language not listed stays quiet.'}{' '}
        Languages show up here once someone speaks them. Hidden languages are not saved to chat.
        Speech with no language (Creators, animals) and OOC are not affected.
      </div>
      <form onSubmit={handleAdd} className="flex items-center gap-1.5 px-3 pb-1.5">
        <MudInput
          accent="purple"
          size="sm"
          value={addValue}
          onChange={(e) => setAddValue(e.target.value)}
          placeholder="Add a language to your ping list..."
          className="flex-1 min-w-0"
        />
        <MudButton
          type="submit"
          accent="purple"
          size="sm"
          disabled={!addValue.trim()}
          className="shrink-0"
        >
          Add
        </MudButton>
      </form>
      <div className="max-h-[180px] overflow-y-auto pb-1">
        {languages.map((lang) => {
          const onList = pingLanguages.includes(lang);
          const hidden = hiddenLanguages.includes(lang);
          return (
            <div
              key={lang}
              className={cn(
                'group flex items-center gap-2 px-3 py-0.5 text-[11px] font-mono',
                hidden ? 'text-text-dim line-through' : 'text-text-label'
              )}
            >
              <span className="flex-1 truncate">{lang}</span>
              {forgettable.has(lang) && (
                <ConfirmDeleteButton
                  onDelete={() => onForget(lang)}
                  size={10}
                  title={`Take ${lang} off the list`}
                />
              )}
              <button
                type="button"
                onClick={() => onTogglePing(lang)}
                title={
                  pingEvery
                    ? `${lang} is ${onList ? 'on' : 'off'} your ping list (used when "Every language pings" is off). Click to change`
                    : onList
                      ? `${lang} pings. Click to silence it`
                      : `${lang} is silent. Click to ping`
                }
                className={cn(
                  'p-0.5 rounded cursor-pointer transition-colors',
                  onList
                    ? 'text-purple hover:text-purple/70'
                    : 'text-text-dim hover:text-purple/70',
                  pingEvery && 'opacity-50'
                )}
              >
                {onList ? <VolumeIcon size={11} /> : <VolumeOffIcon size={11} />}
              </button>
              <button
                type="button"
                onClick={() => onToggleHidden(lang)}
                title={
                  hidden
                    ? `${lang} is kept out of chat. Click to show it again`
                    : `Click to keep ${lang} out of chat`
                }
                className={cn(
                  'p-0.5 rounded cursor-pointer transition-colors',
                  hidden ? 'text-red hover:text-red/70' : 'text-text-dim hover:text-text-label'
                )}
              >
                {hidden ? <EyeOffIcon size={11} /> : <EyeIcon size={11} />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
