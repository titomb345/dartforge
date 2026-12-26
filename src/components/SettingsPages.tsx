/** Most pages of the Settings panel: what the player does, and what the game's text looks like */

import { useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import type { CharacterProfile, TimerBadgeKind } from '../hooks/useAppSettings';
import { useSecondTick } from '../hooks/useSecondTick';
import { cn } from '../lib/cn';
import { isDesktop } from '../lib/desktop';
import { formatCountdown } from '../lib/panelUtils';
import {
  chipClass,
  fieldClass,
  FootButton,
  GrowingText,
  SmallSwitch,
  TONE,
} from './AutomationParts';
import {
  Heading,
  Hint,
  NumberField,
  OnPage,
  Page,
  Part,
  Setting,
  SwitchSetting,
} from './SettingsParts';
import { MudInput } from './shared';

const input = cn(fieldClass, 'h-6');

/** The usual time to leave between two characters. A remark only: switching always works */
const BETWEEN_CHARACTERS_MS = 20 * 60_000;

function SwitchCharacter() {
  const s = useAppSettingsContext();
  const slot = s.autoLoginActiveSlot === 0 ? 1 : 0;
  const other = s.autoLoginCharacters[slot]?.name;
  // (The one that logged in last can always log in again)
  const waits = s.lastLoginTimestamp != null && s.lastLoginSlot != null && s.lastLoginSlot !== slot;
  useSecondTick(waits);
  const left = waits ? (s.lastLoginTimestamp ?? 0) + BETWEEN_CHARACTERS_MS - Date.now() : 0;
  if (!other) return null;
  return (
    <Part words={`switch to ${other} change character reconnect`} className="flex flex-col gap-1.5">
      <button type="button" onClick={s.onSwitchCharacter} className={cn(chipClass, 'self-start')}>
        {s.connected ? `Leave, and come back as ${other}` : `Play ${other} next`}
      </button>
      {left > 0 && (
        <Hint tone="warn">
          The usual time between two characters is 20 minutes: {formatCountdown(left)} left. You can
          switch anyway.
        </Hint>
      )}
      <OnPage>
        <Hint>
          {s.connected
            ? 'You leave the game and log in as the other one.'
            : `Counters, timers, skills and notes change to ${other}’s.`}
        </Hint>
      </OnPage>
    </Part>
  );
}

export function CharactersPage() {
  const s = useAppSettingsContext();
  const set = (slot: 0 | 1, change: Partial<CharacterProfile>) => {
    const both: typeof s.autoLoginCharacters = [...s.autoLoginCharacters];
    both[slot] = { ...(both[slot] ?? { name: '', password: '' }), ...change };
    s.updateAutoLoginCharacters(both);
  };
  const first = s.autoLoginCharacters[0];
  return (
    <Page id="characters">
      <SwitchSetting
        label="Sign in by itself"
        note="Sends the name and password when you connect."
        also="auto-login autologin account password"
        checked={s.autoLoginEnabled}
        onChange={s.updateAutoLoginEnabled}
      />
      {([0, 1] as const).map((slot) => {
        const off = slot === 1 && !(first?.name && first.password);
        return (
          <Part key={slot} words={`${slot ? 'second' : 'first'} character name password login`}>
            {/* (A form with these hints is what password managers look for) */}
            <form
              autoComplete="on"
              onSubmit={(e) => e.preventDefault()}
              className="flex flex-col gap-1.5 pt-1"
            >
              <Heading
                side={
                  s.autoLoginActiveSlot === slot && (
                    <span className={cn('text-[12px]', TONE.good)}>this one plays</span>
                  )
                }
              >
                {slot ? 'Second character' : 'First character'}
              </Heading>
              {(['name', 'password'] as const).map((part) => (
                <label key={part} className="flex items-center gap-2">
                  <span className={cn('w-[72px] text-[12px]', TONE.dim)}>
                    {part === 'name' ? 'Name' : 'Password'}
                  </span>
                  <MudInput
                    size="sm"
                    type={part === 'name' ? 'text' : 'password'}
                    name={`dartmud-char${slot}-${part === 'name' ? 'username' : 'password'}`}
                    autoComplete={`section-char${slot} ${part === 'name' ? 'username' : 'current-password'}`}
                    value={s.autoLoginCharacters[slot]?.[part] ?? ''}
                    onChange={(e) => set(slot, { [part]: e.target.value })}
                    disabled={off}
                    placeholder={off ? 'After the first one' : ''}
                    className={cn(input, 'flex-1 min-w-0')}
                  />
                </label>
              ))}
            </form>
          </Part>
        );
      })}
      <SwitchCharacter />
      <OnPage>
        <Hint>
          {isDesktop
            ? 'Windows keeps the passwords, with its own. They are in none of DartForge’s files.'
            : 'Your browser can remember the passwords. DartForge forgets them when you close this page.'}
        </Hint>
      </OnPage>
    </Page>
  );
}

export function LoginPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="login">
      <SwitchSetting
        label="Send commands after a login"
        note="The same for all your characters."
        also="login commands startup autorun post-sync"
        checked={s.postSyncEnabled}
        onChange={s.updatePostSyncEnabled}
      />
      <Part words="commands after login startup autorun">
        <GrowingText
          aria-label="Commands after a login"
          value={s.postSyncCommands}
          onChange={(e) => s.updatePostSyncCommands(e.target.value)}
          placeholder={'inventory\n/echo Ready!'}
          min={4}
          spellCheck={false}
          className={cn(!s.postSyncEnabled && 'opacity-60')}
        />
      </Part>
      <OnPage>
        <Hint>One a line. Your aliases and commands like /delay and /echo work here.</Hint>
      </OnPage>
    </Page>
  );
}

export function CommandsPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="commands">
      <Setting
        label="Between two commands"
        note={`“kill rat${s.commandSeparator}loot corpse” sends both. Put \\ before it to send it as it is. If you change it, change it in your aliases and triggers too.`}
        also="separator chain semicolon several at once"
      >
        <MudInput
          size="sm"
          aria-label="Between two commands"
          value={s.commandSeparator}
          onChange={(e) => e.target.value && s.updateCommandSeparator(e.target.value)}
          className={cn(input, 'w-[46px] text-center')}
        />
      </Setting>
      <SwitchSetting
        label="Show what I send in the game text"
        also="command echo"
        checked={s.commandEchoEnabled}
        onChange={s.updateCommandEchoEnabled}
      />
      <SwitchSetting
        label="Keep a command after sending it"
        note="It stays selected: Enter sends it again, typing replaces it."
        also="select on send"
        checked={s.selectOnSend}
        onChange={s.updateSelectOnSend}
      />
      <SwitchSetting
        label="Walk through closed doors"
        note="A direction with a closed door or gate in the way, typed or from the number pad, unlocks it, goes through, and closes and locks it behind you. It needs the town map."
        also="number pad opens doors keypad numpad gate locked unlock key lead"
        checked={s.keypadDoors}
        onChange={s.updateKeypadDoors}
      />
      <Setting
        label="Keys on your keyring"
        note="How many of them /door tries, and a walk on the town map that meets a locked door."
        also="doors lock unlock keyring slots"
      >
        <NumberField
          label="Keys on your keyring"
          value={s.doorKeys}
          onChange={s.updateDoorKeys}
          min={1}
          max={10}
        />
      </Setting>
    </Page>
  );
}

const CHIPS: { kind: TimerBadgeKind; label: string }[] = [
  { kind: 'custom', label: 'Your own timers' },
  { kind: 'who', label: 'Who list' },
  { kind: 'alignment', label: 'Alignment' },
  { kind: 'equip', label: 'Held things' },
  { kind: 'stats', label: 'Stats' },
  { kind: 'antiIdle', label: 'Keeping you logged in' },
];

/** A switch with the minutes between two times */
function Every({
  label,
  minutes,
  onMinutes,
  max,
  on,
  onSwitch,
  off = false,
  ...rest
}: {
  label: string;
  note: string;
  also: string;
  minutes: number;
  onMinutes: (minutes: number) => void;
  max: number;
  on: boolean;
  onSwitch: (on: boolean) => void;
  off?: boolean;
}) {
  return (
    <Setting label={label} off={off} {...rest}>
      <span className={cn('flex items-center gap-1.5 text-[12px]', on ? TONE.dim : TONE.off)}>
        every
        <NumberField
          label={label}
          value={minutes}
          onChange={onMinutes}
          min={1}
          max={max}
          width={36}
          disabled={!on}
        />
        min
      </span>
      <SmallSwitch title={label} checked={on} disabled={off} onChange={onSwitch} />
    </Setting>
  );
}

export function ItselfPage() {
  const s = useAppSettingsContext();
  const aligned = s.alignmentTrackingEnabled;
  return (
    <Page id="itself">
      <Every
        label="Who is on"
        note="Sends “who” for the Social panel. You do not see it."
        also="who list refresh interval timer"
        minutes={s.whoRefreshMinutes}
        onMinutes={s.updateWhoRefreshMinutes}
        max={30}
        on={s.whoAutoRefreshEnabled}
        onSwitch={s.updateWhoAutoRefreshEnabled}
      />
      <Every
        label="Your alignment"
        note="Sends “show alignment” for the bar at the bottom. It keeps you logged in as well."
        also="alignment tracking poll interval idle timer"
        minutes={s.alignmentTrackingMinutes}
        onMinutes={s.updateAlignmentTrackingMinutes}
        max={14}
        on={aligned}
        onSwitch={s.updateAlignmentTrackingEnabled}
      />
      <Every
        label="What you hold"
        note="Sends “equip held” for the Body panel."
        also="held equipment loadout refresh interval timer"
        minutes={s.equipRefreshMinutes}
        onMinutes={s.updateEquipRefreshMinutes}
        max={30}
        on={s.equipAutoRefreshEnabled}
        onSwitch={s.updateEquipAutoRefreshEnabled}
      />
      <Every
        label="Your stats"
        note="Sends “show stats” for the Body panel, also when a strength spell begins or ends."
        also="stats tracker attributes strength refresh interval timer"
        minutes={s.statsCheckMinutes}
        onMinutes={s.updateStatsCheckMinutes}
        max={30}
        on={s.statsCheckEnabled}
        onSwitch={s.updateStatsCheckEnabled}
      />
      <Every
        label="Keep me logged in"
        note={
          aligned
            ? 'Not needed while it asks for your alignment.'
            : `Sends “${s.antiIdleCommand}”, so the game does not put you out.`
        }
        also="anti-idle idle disconnect interval timer command keepalive afk"
        minutes={s.antiIdleMinutes}
        onMinutes={s.updateAntiIdleMinutes}
        max={14}
        on={s.antiIdleEnabled && !aligned}
        onSwitch={s.updateAntiIdleEnabled}
        off={aligned}
      />
      {!aligned && s.antiIdleEnabled && (
        <Setting label="What it sends to keep me logged in" also="anti-idle command">
          <MudInput
            size="sm"
            aria-label="What it sends to keep me logged in"
            value={s.antiIdleCommand}
            onChange={(e) => s.updateAntiIdleCommand(e.target.value)}
            placeholder="hp"
            className={cn(input, 'w-[110px]')}
          />
        </Setting>
      )}
      <OnPage>
        <div className="border-t border-[#2a2724] -mx-3" />
      </OnPage>
      <SwitchSetting
        label="Show the time left"
        note="Beside your buttons at the bottom. What you leave out keeps running."
        also="timer countdowns badges chips"
        checked={s.showTimerBadges}
        onChange={s.updateShowTimerBadges}
      />
      <Part
        words={`time left countdown timers badges ${CHIPS.map((c) => c.label).join(' ')}`}
        className="flex flex-col gap-1 pl-3"
      >
        {CHIPS.map(({ kind, label }) => {
          const hidden = s.hiddenTimerBadges.includes(kind);
          return (
            <div key={kind} className="flex items-center h-6">
              <span className={cn('flex-1 text-[12.5px]', s.showTimerBadges ? TONE.mid : TONE.off)}>
                {label}
              </span>
              <SmallSwitch
                title={`Time left: ${label}`}
                checked={!hidden}
                disabled={!s.showTimerBadges}
                onChange={(show) =>
                  s.updateHiddenTimerBadges(
                    show
                      ? s.hiddenTimerBadges.filter((k) => k !== kind)
                      : [...s.hiddenTimerBadges, kind]
                  )
                }
              />
            </div>
          );
        })}
      </Part>
    </Page>
  );
}

export function BlockedPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="blocked">
      <SwitchSetting
        label="Commands wait while I am busy"
        note="While you cast, study, hunt and the like, what you send waits until you are done, so it does not break it off. /block and /unblock do it by hand."
        also="action blocking blocked queue interrupt channel"
        checked={s.actionBlockingEnabled}
        onChange={s.updateActionBlockingEnabled}
      />
    </Page>
  );
}

export function TextPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="text">
      <SwitchSetting
        label="Fold lines that repeat"
        note="Repeats become one line with a count."
        also="anti-spam spam duplicate collapse"
        checked={s.antiSpamEnabled}
        onChange={s.updateAntiSpamEnabled}
      />
      <Setting
        label="Fold from this many on"
        also="anti-spam spam threshold collapse after repeats fold lines"
        off={!s.antiSpamEnabled}
      >
        <NumberField
          label="Fold from this many on"
          value={s.antiSpamThreshold}
          onChange={s.updateAntiSpamThreshold}
          min={2}
          max={99}
          disabled={!s.antiSpamEnabled}
        />
      </Setting>
      <SwitchSetting
        label="Hide the game’s >"
        note="The sign it sends when it waits for you."
        also="strip prompts prompt"
        checked={s.stripPromptsEnabled}
        onChange={s.updateStripPromptsEnabled}
      />
      <SwitchSetting
        label="Real dates on the boards"
        note="In place of the game’s own calendar."
        also="convert board dates bulletin"
        checked={s.boardDatesEnabled}
        onChange={s.updateBoardDatesEnabled}
      />
      <SwitchSetting
        label="Counts in “show skills”"
        note="Your count of improves behind each skill."
        also="skill counts readout quick skills"
        checked={s.showSkillCounts}
        onChange={s.updateShowSkillCounts}
      />
    </Page>
  );
}

export function MapPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="map">
      <SwitchSetting
        label="Map towns and buildings"
        note="Off: only the world map. The towns you have mapped are kept for when you turn it on again."
        also="town mapper automap indoors rooms hex"
        checked={s.townMapperEnabled}
        onChange={s.updateTownMapperEnabled}
      />
      <OnPage>
        <Hint>What the map shows is set on the map itself, with its gear.</Hint>
      </OnPage>
    </Page>
  );
}

export function CountersPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="counters">
      <Setting
        label="A skill is hot from"
        note="This many improves in a period: amber. 0: never."
        also="threshold rate"
      >
        <NumberField
          label="A skill is hot from"
          value={s.counterHotThreshold}
          onChange={s.updateCounterHotThreshold}
          min={0}
          max={99}
          step={0.5}
          parse={parseFloat}
        />
      </Setting>
      <Setting label="A skill is cold up to" note="So few: blue. 0: never." also="threshold rate">
        <NumberField
          label="A skill is cold up to"
          value={s.counterColdThreshold}
          onChange={s.updateCounterColdThreshold}
          min={0}
          max={99}
          step={0.5}
          parse={parseFloat}
        />
      </Setting>
    </Page>
  );
}

/** How many of the newest are kept. Fewer throws the others away, so it asks */
function Newest({
  label,
  value,
  onChange,
  max,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  max: number;
}) {
  const [fewer, setFewer] = useState<number | null>(null);
  const say = (n: number) => n.toLocaleString('en-US');
  return (
    <Setting
      label={label}
      also="history buffer size limit"
      below={
        fewer !== null && (
          <div className="-mx-3 px-3 py-2 my-1 bg-[#2a2010] flex flex-col gap-2">
            <Hint tone="mid">
              Only the newest {say(fewer)} would stay. Older ones are gone for good.
            </Hint>
            <span className="flex gap-2">
              <FootButton
                go
                onClick={() => {
                  onChange(fewer);
                  setFewer(null);
                }}
              >
                Keep {say(fewer)}
              </FootButton>
              <FootButton onClick={() => setFewer(null)}>Leave it at {say(value)}</FootButton>
            </span>
          </div>
        )
      }
    >
      <NumberField
        label={label}
        value={fewer ?? value}
        onChange={(to) => {
          setFewer(to < value ? to : null);
          if (to > value) onChange(to);
        }}
        min={50}
        max={max}
        width={72}
      />
    </Setting>
  );
}

export function KeepPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="keep">
      <Setting
        label="Lines of the game to scroll back"
        note="More takes more memory: about 200 MB for 100,000 lines on a wide screen."
        also="scrollback buffer size limit memory terminal"
      >
        <NumberField
          label="Lines of the game to scroll back"
          value={s.terminalScrollback}
          onChange={s.updateTerminalScrollback}
          min={1000}
          max={500000}
          width={72}
        />
      </Setting>
      <Newest
        label="Chat messages"
        value={s.chatHistorySize}
        onChange={s.updateChatHistorySize}
        max={50000}
      />
      <Newest
        label="Commands you typed"
        value={s.commandHistorySize}
        onChange={s.updateCommandHistorySize}
        max={5000}
      />
    </Page>
  );
}
