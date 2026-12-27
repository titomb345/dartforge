/** Sounds and alerts: which chat makes a sound or flashes the taskbar, and the sounds themselves */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAliasContext } from '../contexts/AliasContext';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useChatContext } from '../contexts/ChatContext';
import { useTimerContext } from '../contexts/TimerContext';
import { useTriggerContext } from '../contexts/TriggerContext';
import { cn } from '../lib/cn';
import { choose, invoke, isDesktop } from '../lib/desktop';
import { CHAT_SOUND_ROWS, soundNameError, soundNameFrom } from '../lib/settingsWords';
import { soundFilesChanged } from '../hooks/useSoundLibrary';
import { CHIMES, SOUND_FILES, soundTitle, type Chime } from '../lib/sounds';
import { LinkButton } from './AutomationBody';
import { fieldClass, FootButton, LINE, SmallSwitch, TONE } from './AutomationParts';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Heading, Hint, Marked, OnPage, Page, Part } from './SettingsParts';
import { MudInput } from './shared';
import { PlayIcon } from './icons';

function useTryOut() {
  const playing = useRef<HTMLAudioElement | null>(null);
  const stop = () => {
    playing.current?.pause();
    playing.current = null;
  };
  useEffect(() => stop, []);
  return async (id: string, own: boolean) => {
    stop();
    const file = own ? await invoke<string | null>('get_sound_base64', { soundId: id }) : null;
    if (!file && !(id in CHIMES)) throw new Error('Its file is gone');
    playing.current = new Audio(file ?? `/${id}.wav`);
    await playing.current.play();
  };
}

const chooseSound = (title: string) =>
  choose({ title, filters: [{ name: 'Sounds', extensions: SOUND_FILES }] });

export function SoundsPage() {
  const s = useAppSettingsContext();
  const chat = useChatContext();
  const files = { chime1: s.customChime1, chime2: s.customChime2 };
  return (
    <Page id="sounds">
      <Part
        words={`sound taskbar flash alert notifications beep mute noise alarm volume ${CHAT_SOUND_ROWS.map((r) => r.name).join(' ')}`}
      >
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className={cn('text-[12px]', TONE.dim)}>
              <td />
              <td className="text-center h-6 px-2">Sound</td>
              <td className="text-center px-2 whitespace-nowrap">Taskbar flash</td>
              <td className="pl-2">It plays</td>
            </tr>
          </thead>
          <tbody>
            {CHAT_SOUND_ROWS.map(({ type, name, chime }) => (
              <tr key={type}>
                <td className={cn('h-[27px]', TONE.text)}>
                  <Marked text={name} />
                </td>
                <td className="text-center leading-none">
                  <SmallSwitch
                    title={`${name}: sound`}
                    checked={chat.soundAlerts[type]}
                    onChange={() => chat.toggleSoundAlert(type)}
                  />
                </td>
                <td className="text-center leading-none">
                  <SmallSwitch
                    title={`${name}: taskbar flash`}
                    checked={s.chatNotifications[type]}
                    onChange={() => s.toggleChatNotification(type)}
                  />
                </td>
                <td
                  className={cn(
                    'pl-2 max-w-[90px] truncate',
                    chat.soundAlerts[type] ? TONE.mid : TONE.off
                  )}
                >
                  {chat.soundAlerts[type] ? soundTitle(chime, files) : 'nothing'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Part>
      <OnPage>
        <Hint>The taskbar flashes only while you are in another window.</Hint>
      </OnPage>
      {isDesktop && <Library />}
    </Page>
  );
}

function Library() {
  const s = useAppSettingsContext();
  const files = { chime1: s.customChime1, chime2: s.customChime2 };
  const tryOut = useTryOut();
  const [bad, setBad] = useState<string | null>(null);
  /** A file that was chosen and has no name yet */
  const [adding, setAdding] = useState<{ file: string; name: string } | null>(null);
  const { merged: aliases } = useAliasContext();
  const { merged: triggers } = useTriggerContext();
  const { merged: timers } = useTimerContext();

  const uses = useMemo(() => {
    const said = (body: string, name: string) =>
      ['"', "'", '`'].some((q) => body.includes(`${q}${name}${q}`));
    return (name: string) => {
      const inTriggers = triggers.filter((t) => t.soundName === name || said(t.body, name)).length;
      const others = [...aliases, ...timers].filter((i) => said(i.body, name)).length;
      const all = inTriggers + others;
      if (all === 0) return 'your own';
      if (others > 0) return `your own, in ${all} ${all === 1 ? 'script' : 'places'}`;
      return `your own, in ${all} ${all === 1 ? 'trigger' : 'triggers'}`;
    };
  }, [aliases, triggers, timers]);

  const attempt = async (what: () => Promise<unknown>) => {
    setBad(null);
    try {
      await what();
    } catch (e) {
      setBad(e instanceof Error ? e.message : String(e));
    }
  };
  const setChime = (id: Chime, file: string | null) =>
    id === 'chime1' ? s.updateCustomChime1(file) : s.updateCustomChime2(file);
  const replace = (id: Chime) =>
    attempt(async () => {
      const file = await chooseSound(`A sound in place of ${soundTitle(id, files)}`);
      if (!file) return;
      await invoke('import_sound_file', { sourcePath: file, soundId: id });
      setChime(id, file.split(/[\\/]/).pop() ?? file);
      soundFilesChanged();
    });
  const putBack = (id: Chime) =>
    attempt(async () => {
      await invoke('remove_custom_sound', { soundId: id });
      setChime(id, null);
    });
  const wrong =
    adding &&
    soundNameError(
      adding.name,
      s.customSounds.map((c) => c.name)
    );
  const add = () =>
    attempt(async () => {
      if (!adding || wrong) return;
      const { file, name } = adding;
      const fileName = await invoke<string>('import_sound_file', {
        sourcePath: file,
        soundId: name,
      });
      s.updateCustomSounds([...s.customSounds, { name, fileName }]);
      setAdding(null);
    });
  const remove = (name: string) =>
    attempt(async () => {
      await invoke('remove_custom_sound', { soundId: name });
      s.updateCustomSounds(s.customSounds.filter((c) => c.name !== name));
    });

  const line = (id: string, own: boolean, what: string, does: React.ReactNode) => (
    <div key={id} className="flex items-center gap-2 h-[27px] text-[12.5px]">
      <button
        type="button"
        title="Hear it"
        aria-label={`Hear ${soundTitle(id, files)}`}
        onClick={() => attempt(() => tryOut(id, own))}
        className={cn('cursor-pointer hover:text-white', TONE.text)}
      >
        <PlayIcon size={12} />
      </button>
      <span className={cn('w-[104px] shrink-0 truncate', TONE.text)}>{soundTitle(id, files)}</span>
      <span className={cn('flex-1 min-w-0 truncate text-[12px]', TONE.dim)}>{what}</span>
      {does}
    </div>
  );
  const chimeLine = (id: Chime) =>
    line(
      id,
      files[id] !== null,
      files[id] !== null ? 'your own file' : '',
      <>
        {files[id] !== null && (
          <LinkButton onClick={() => putBack(id)}>Back to {CHIMES[id]}</LinkButton>
        )}
        <LinkButton onClick={() => replace(id)}>Other file…</LinkButton>
      </>
    );

  return (
    <Part
      words={`sounds sound library audio file wav mp3 ogg chime custom play add ${s.customSounds.map((c) => c.name).join(' ')}`}
      className={cn('border-t -mx-3 px-3 pt-2.5 flex flex-col', LINE)}
    >
      <Heading
        side={
          <LinkButton
            onClick={() =>
              attempt(async () => {
                const file = await chooseSound('A sound of your own');
                if (file) setAdding({ file, name: soundNameFrom(file) });
              })
            }
          >
            Add one…
          </LinkButton>
        }
      >
        Sounds
      </Heading>
      {chimeLine('chime1')}
      {chimeLine('chime2')}
      {s.customSounds.map((c) =>
        line(
          c.name,
          true,
          uses(c.name),
          <ConfirmDeleteButton
            variant="fixed"
            title={`Remove ${c.name}`}
            icon={
              <span className="text-[12px] text-[#b5aea4] underline decoration-[#4a443e] underline-offset-2">
                Remove
              </span>
            }
            confirmText="Sure?"
            className="w-auto! shrink-0"
            onDelete={() => remove(c.name)}
          />
        )
      )}
      {adding && (
        <div className="flex flex-col gap-1.5 my-1.5">
          <span className="flex items-center gap-2">
            <MudInput
              size="sm"
              autoFocus
              aria-label="Its name"
              value={adding.name}
              onChange={(e) => setAdding({ ...adding, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void add();
                if (e.key !== 'Escape') return;
                e.preventDefault();
                e.stopPropagation();
                setAdding(null);
              }}
              placeholder="its name"
              spellCheck={false}
              className={cn(fieldClass, 'h-[25px] flex-1 min-w-0')}
            />
            <FootButton onClick={() => setAdding(null)}>Cancel</FootButton>
            <FootButton go onClick={add} disabled={wrong !== null}>
              Add
            </FootButton>
          </span>
          {wrong && <Hint tone="warn">{wrong}</Hint>}
        </div>
      )}
      {bad && <Hint tone="bad">{bad}</Hint>}
      <OnPage>
        <div className="pt-1.5">
          <Hint>
            A sound of your own can be picked in any trigger, or played from a script:{' '}
            <span className="font-mono text-[11.5px]">
              playSound('{s.customSounds[0]?.name ?? 'chime1'}')
            </span>
            . Files up to 5 MB.
          </Hint>
        </div>
      </OnPage>
    </Part>
  );
}
