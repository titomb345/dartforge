/** Look: the game's font and colors, with a piece of the game that shows each change */

import { useEffect, useState } from 'react';
import { HexColorPicker } from 'react-colorful';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { DEFAULT_DISPLAY, FONT_OPTIONS, type DisplaySettings } from '../hooks/useThemeColors';
import { cn } from '../lib/cn';
import {
  DEFAULT_THEME,
  THEME_COLOR_META,
  type TerminalTheme,
  type ThemeColorKey,
} from '../lib/defaultTheme';
import { LinkButton } from './AutomationBody';
import { fieldClass, LINE, selectClass, TONE } from './AutomationParts';
import {
  AsItWas,
  Heading,
  Hint,
  OnPage,
  Page,
  Part,
  Setting,
  Stepper,
  SwitchSetting,
} from './SettingsParts';
import { MudInput } from './shared';

export interface Look {
  theme: TerminalTheme;
  onColor: (key: ThemeColorKey, value: string) => void;
  onAllColorsBack: () => void;
  display: DisplaySettings;
  onDisplay: <K extends keyof DisplaySettings>(key: K, value: DisplaySettings[K]) => void;
  colorNames: boolean;
  onColorNames: () => void;
}

/** Where lines can break: at the edge, or at a width. The opening art needs 60 */
const WIDTHS = [0, 60, 70, 80, 90, 100, 110, 120, 140, 160, 200];
const PANEL_SIZE = 11;
/** The sign before what is typed is no color of the game's, but is picked like one */
type Picked = ThemeColorKey | 'sign';
const TEXT_KEYS = THEME_COLOR_META.filter((m) => m.group !== 'base');
const SHORT_NAMES: Partial<Record<ThemeColorKey, string>> = {
  foreground: 'Plain text',
  background: 'Behind the text',
};
const nameOf = (key: Picked) => {
  if (key === 'sign') return 'The sign';
  const label = SHORT_NAMES[key] ?? THEME_COLOR_META.find((m) => m.key === key)?.label ?? key;
  return label.charAt(0) + label.slice(1).toLowerCase();
};
export const hasOwnColors = (theme: TerminalTheme) =>
  THEME_COLOR_META.some((m) => theme[m.key] !== DEFAULT_THEME[m.key]);

const SAMPLE: [ThemeColorKey, string][][] = [
  [['foreground', 'A beaten path. (n, s and enter)']],
  [['red', 'You are hungry.']],
  [
    ['magenta', 'Neo, a black soul'],
    ['foreground', ' is here.'],
  ],
  [['brightGreen', 'You think you improved.']],
];

function Sample({ look, onPick }: { look: Look; onPick: (key: Picked) => void }) {
  const { theme, display } = look;
  const word = (key: Picked, color: string, text: string) => (
    <span
      key={key + text}
      title={`${nameOf(key)}: click to change it`}
      onClick={() => onPick(key)}
      style={{ color }}
      className="cursor-pointer"
    >
      {text}
    </span>
  );
  return (
    <div
      data-sample
      className="rounded border border-[#2a2724] px-2.5 py-2 overflow-hidden whitespace-pre leading-[1.25]"
      style={{
        background: theme.background,
        fontFamily: `'${display.fontFamily}', monospace`,
        fontSize: display.fontSize,
      }}
    >
      {SAMPLE.map((line, n) => (
        <div key={n}>{line.map(([key, text]) => word(key, theme[key], text))}</div>
      ))}
      <div>
        {word('sign', display.promptColor, display.promptChar)}{' '}
        {word('brightYellow', theme.brightYellow, 'look sword')}
      </div>
    </div>
  );
}

function Swatch({
  id,
  color,
  picked,
  onPick,
}: {
  id: Picked;
  color: string;
  picked: boolean;
  onPick: (key: Picked) => void;
}) {
  return (
    <button
      type="button"
      title={`${nameOf(id)} ${color}`}
      aria-label={nameOf(id)}
      aria-pressed={picked}
      onClick={() => onPick(id)}
      style={{ background: color }}
      className={cn(
        'h-[22px] rounded-[4px] border border-[#4a443e] cursor-pointer hover:brightness-125',
        picked && 'outline-2 outline-offset-1 outline-[#e8e2d8]'
      )}
    />
  );
}

function Picker({
  id,
  color,
  usual,
  onColor,
}: {
  id: Picked;
  color: string;
  usual: string;
  onColor: (color: string) => void;
}) {
  const [typed, setTyped] = useState(color.slice(1));
  useEffect(() => setTyped(color.slice(1)), [color]);
  return (
    <div className="flex gap-4 py-1">
      <HexColorPicker
        color={color}
        onChange={onColor}
        style={{ width: 210, height: 130 }}
        className="[&_.react-colorful\_\_pointer]:w-[14px]! [&_.react-colorful\_\_pointer]:h-[14px]!"
      />
      <div className="flex-1 min-w-0 flex flex-col items-start gap-2">
        <span className={cn('text-[12.5px]', TONE.text)}>{nameOf(id)}</span>
        <MudInput
          size="sm"
          aria-label={`${nameOf(id)} as a code`}
          value={typed}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^0-9a-f]/gi, '').slice(0, 6);
            setTyped(digits);
            if (digits.length === 6) onColor(`#${digits.toLowerCase()}`);
          }}
          onBlur={() => setTyped(color.slice(1))}
          spellCheck={false}
          className={cn(fieldClass, 'h-6 w-[78px]')}
        />
        {color !== usual && <LinkButton onClick={() => onColor(usual)}>As it came</LinkButton>}
      </div>
    </div>
  );
}

export function LookPage({ look }: { look: Look }) {
  const s = useAppSettingsContext();
  const { theme, display, onDisplay } = look;
  const [picked, setPicked] = useState<Picked | null>(null);
  const [sure, setSure] = useState(false);
  const pick = (key: Picked) => setPicked((now) => (now === key ? null : key));
  const back = (key: 'fontFamily' | 'fontSize' | 'wrapColumn', says?: string) => (
    <AsItWas
      shown={display[key] !== DEFAULT_DISPLAY[key]}
      title={says ?? String(DEFAULT_DISPLAY[key])}
      onClick={() => onDisplay(key, DEFAULT_DISPLAY[key])}
    />
  );
  const size = (now: number, min: number, max: number, set: (to: number) => void) => ({
    value: now,
    onLess: now > min ? () => set(now - 1) : null,
    onMore: now < max ? () => set(now + 1) : null,
  });
  const width = display.wrapColumn;
  const wider = WIDTHS.find((w) => w > width);
  const narrower = [...WIDTHS].reverse().find((w) => w < width);
  const signChanged =
    display.promptChar !== DEFAULT_DISPLAY.promptChar ||
    display.promptColor !== DEFAULT_DISPLAY.promptColor;
  const swatch = (id: Picked, color: string) => (
    <Swatch key={id} id={id} color={color} picked={picked === id} onPick={pick} />
  );
  const picker = (id: Picked) => (
    <Picker
      key={id}
      id={id}
      color={id === 'sign' ? display.promptColor : theme[id]}
      usual={id === 'sign' ? DEFAULT_DISPLAY.promptColor : DEFAULT_THEME[id]}
      onColor={(to) => (id === 'sign' ? onDisplay('promptColor', to) : look.onColor(id, to))}
    />
  );
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || picked === null) return;
    e.preventDefault(); // only the picker, not the page too
    setPicked(null);
  };

  return (
    <div className="contents" onKeyDown={onKeyDown}>
      <Page id="look">
        <Setting label="Font of the game" also="typeface courier consolas">
          {back('fontFamily')}
          <select
            aria-label="Font of the game"
            value={display.fontFamily}
            onChange={(e) => onDisplay('fontFamily', e.target.value)}
            className={cn(selectClass, 'w-[150px]')}
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f} value={f} style={{ fontFamily: f }}>
                {f}
              </option>
            ))}
          </select>
        </Setting>
        <Setting label="Text size of the game" also="font zoom">
          {back('fontSize')}
          <Stepper
            label="Text size of the game"
            {...size(display.fontSize, 8, 28, (to) => onDisplay('fontSize', to))}
          />
        </Setting>
        {/* (Under what changes its height) */}
        <OnPage>
          <Sample look={look} onPick={setPicked} />
        </OnPage>
        <Setting
          label="Text size of the panels"
          note="Chat, Social and Allocations can have a size of their own, in their gear."
          also="font zoom"
        >
          <AsItWas
            shown={s.panelFontSize !== PANEL_SIZE}
            title={String(PANEL_SIZE)}
            onClick={() => s.updatePanelFontSize(PANEL_SIZE)}
          />
          <Stepper
            label="Text size of the panels"
            {...size(s.panelFontSize, 8, 18, s.updatePanelFontSize)}
          />
        </Setting>
        <Setting
          label="Break lines at"
          note={
            width > 0
              ? `Lines longer than ${width} letters go on below, between two words.`
              : 'Long lines run to the edge of the game screen.'
          }
          also="wrap at word wrap column width"
        >
          {back('wrapColumn', 'the edge')}
          <Stepper
            label="Break lines at"
            value={width > 0 ? width : 'edge'}
            onLess={narrower !== undefined ? () => onDisplay('wrapColumn', narrower) : null}
            onMore={wider !== undefined ? () => onDisplay('wrapColumn', wider) : null}
          />
        </Setting>
        <Setting
          label="Sign before what you type"
          also="prompt character color"
          below={picked === 'sign' && picker('sign')}
        >
          <AsItWas
            shown={signChanged}
            title={DEFAULT_DISPLAY.promptChar}
            onClick={() => {
              onDisplay('promptChar', DEFAULT_DISPLAY.promptChar);
              onDisplay('promptColor', DEFAULT_DISPLAY.promptColor);
            }}
          />
          <span className="w-6 grid">{swatch('sign', display.promptColor)}</span>
          <MudInput
            size="sm"
            aria-label="Sign before what you type"
            value={display.promptChar}
            onChange={(e) => onDisplay('promptChar', e.target.value.slice(0, 4))}
            spellCheck={false}
            maxLength={4}
            className={cn(fieldClass, 'h-6 w-[46px] text-center')}
          />
        </Setting>
        <SwitchSetting
          label="Monitor on its side"
          note="Panels pinned on the left go in a row above the game, those on the right in a tall column beside it."
          also="portrait mode vertical"
          checked={s.portraitMode}
          onChange={s.updatePortraitMode}
        />
        <Part
          words={`colors of the game theme colour dark mode background highlight ${THEME_COLOR_META.map((m) => nameOf(m.key)).join(' ')}`}
          className={cn('border-t -mx-3 px-3 pt-2.5 flex flex-col gap-2.5', LINE)}
        >
          <Heading
            side={
              hasOwnColors(theme) &&
              (sure ? (
                <span className="flex gap-3">
                  <LinkButton
                    onClick={() => {
                      look.onAllColorsBack();
                      setSure(false);
                    }}
                  >
                    Yes, all of them
                  </LinkButton>
                  <LinkButton onClick={() => setSure(false)}>No</LinkButton>
                </span>
              ) : (
                <LinkButton onClick={() => setSure(true)}>All as they came</LinkButton>
              ))
            }
          >
            Colors of the game
          </Heading>
          <div className="grid grid-cols-9 gap-[7px]">
            {TEXT_KEYS.slice(0, 8).map((m) => swatch(m.key, theme[m.key]))}
            {swatch('foreground', theme.foreground)}
            {TEXT_KEYS.slice(8).map((m) => swatch(m.key, theme[m.key]))}
            {swatch('background', theme.background)}
          </div>
          {picked === null || picked === 'sign' ? (
            <Hint>Click a color to change it, here or in the piece of the game above.</Hint>
          ) : (
            picker(picked)
          )}
        </Part>
        <SwitchSetting
          label="Write the color’s name in the game text"
          note="To find out which one a word has. Until you turn it off or restart."
          also="debug ansi color names colour"
          checked={look.colorNames}
          onChange={look.onColorNames}
        />
      </Page>
    </div>
  );
}
