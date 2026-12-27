import { memo, useId, useMemo, useState } from 'react';
import { drawBody, type Shape } from '../lib/bodyShapes';
import type { PartHits } from '../lib/bodyFight';
import { isHurt, partLabel, type BodyPart, type BodyState } from '../lib/gmcpBody';
import { itemLabel } from '../lib/heldItems';
import { itemColor } from '../lib/itemColors';
import { readable } from '../lib/readable';
import type { LimbState, LoadoutState } from '../lib/loadout';
import { useTerminalTheme } from '../contexts/TerminalThemeContext';
import { HEALTH_LEVELS } from '../lib/healthPatterns';
import { HeldItemArt } from './HeldItemArt';

const WELL = '#4f8a63';
/** Health in words not known: neither well nor hurt */
const UNKNOWN = '#6b7280';
const LIGHT_HIT = '#fbbf24';
const HARD_HIT = '#ef4444';
/** The canvas the drawing needs around it, for weapons held up and words */
const TOP = -9;
const HEIGHT = 218;
const MIN_WIDTH = 283;
/** Width of a letter against its height, in the app's font */
const LETTER = 0.605;

/** Words in a few lines of `room` letters, cut off when they don't fit (`whole`: never) */
const MAX_LINES = 3;

export function fitWords(text: string, room: number, whole = false): string[] {
  if (text.length <= room) return [text];
  const lines = [''];
  for (const word of text.split(' ')) {
    const line = lines[lines.length - 1];
    if (!line) lines[lines.length - 1] = word;
    else if (lines.length < MAX_LINES && `${line} ${word}`.length > room) lines.push(word);
    else lines[lines.length - 1] = `${line} ${word}`;
  }
  if (whole) return lines;
  return lines.map((l) => (l.length > room ? `${l.slice(0, Math.max(1, room - 1))}…` : l));
}

/** Where words stand: from `left` to `right`, `lines` of them from `top` down */
interface WordBox {
  left: number;
  right: number;
  top: number;
  lines: number;
}

/** Words that would stand over others (two hands on one side, both full and
 *  hurt) go below them. Gives the new tops, in the order they came */
export function clearTops(boxes: readonly WordBox[], line: number): number[] {
  const tops = boxes.map((b) => b.top);
  const placed: number[] = [];
  for (const i of boxes.map((_, k) => k).sort((a, b) => boxes[a].top - boxes[b].top)) {
    const box = boxes[i];
    if (box.lines === 0) continue;
    // (Those above are placed, from the top down)
    for (const k of placed) {
      const other = boxes[k];
      const beside = box.right <= other.left || other.right <= box.left;
      const end = tops[k] + other.lines * line;
      if (!beside && tops[i] < end && tops[k] < tops[i] + box.lines * line) tops[i] = end;
    }
    placed.push(i);
    placed.sort((a, b) => tops[a] - tops[b]);
  }
  return tops;
}

interface FigureProps {
  body: BodyState;
  hits: Readonly<Record<string, PartHits>>;
  limbs: readonly LimbState[];
  paint: LoadoutState['paint'];
  width: number;
  height: number;
  fontSize: number;
  /** The color of a part's health */
  colorOf: (part: BodyPart) => string;
}

export const BodyFigure = memo(function BodyFigure({
  body,
  hits,
  limbs,
  paint,
  width,
  height,
  fontSize,
  colorOf,
}: FigureProps) {
  const id = useId();
  const theme = useTerminalTheme();
  // Hits from before the drawing came up (another tab was open) flash no more
  const [seen] = useState(() => Math.max(0, ...Object.values(hits).map((h) => h.id)));
  // Char.Body comes with every change of health, the parts stay the same
  const names = body.parts.map((p) => p.name).join('|');
  const art = useMemo(() => drawBody(names.split('|'), body.form), [names, body.form]);
  const scale = Math.min(height / HEIGHT, width / MIN_WIDTH);
  if (!(scale > 0)) return null;
  const canvas = width / scale;
  const left = 150 - canvas / 2;
  const font = fontSize / scale;
  const line = font * 1.2;
  const parts = new Map(body.parts.map((p) => [p.name, p]));
  const limbOf = new Map(limbs.map((l) => [l.limb, l]));
  const drawn = Object.entries(art.shapes).map(([name, shape]) => ({
    name,
    shape,
    part: parts.get(name)!,
    hit: hits[name],
    held: limbOf.get(name)?.held ?? [],
  }));

  const tint = (part: BodyPart) => {
    if (isHurt(part)) return colorOf(part);
    return part.status === 'ok' && !HEALTH_LEVELS.some((l) => l.label === part.condition)
      ? UNKNOWN
      : WELL;
  };
  const wordsOf = ({ name, shape, part, hit, held }: (typeof drawn)[number]) => {
    const [x, y] = shape.at;
    const free = shape.end === 'middle' ? 130 : shape.end === 'end' ? x - left : left + canvas - x;
    const room = Math.max(4, Math.floor((free - 2) / (font * LETTER)));
    // (The body as bad as the line above the drawing says: once is enough)
    const told = name === 'body' && part.status === 'ok' && part.condition === body.overall;
    const hurt = isHurt(part) && !told;
    const count = hit && hit.count > 1 ? ` ×${hit.count}` : '';
    const lines = [
      ...(held.length > 0 && part.status !== 'destroyed'
        ? fitWords(held.map((h) => itemLabel(h.name)).join(', '), room).map((text) => ({
            text,
            color: '#cfc8bd',
          }))
        : []),
      ...(hurt
        ? fitWords(partLabel(part), room - (room > 8 ? count.length : 0), true).map((text) => ({
            text,
            color: readable(colorOf(part)),
          }))
        : []),
    ];
    // A health word is never cut: one too long for the edge moves inward
    const longest = Math.max(0, ...lines.map((l) => l.text.length + 1)) * font * LETTER;
    const over = shape.end === 'middle' ? 0 : Math.max(0, longest - free);
    const inward = shape.end === 'end' ? x + over : x - over;
    // The head's words stand above it, so they grow upwards
    const top = y - (name === 'head' ? (lines.length - 1) * line : 0) + font * 0.35;
    const [from, to] = { end: [1, 0], middle: [0.5, 0.5], start: [0, 1] }[shape.end];
    return {
      ...{ name, shape, hit, count, lines, x, inward, top },
      left: inward - longest * from,
      right: inward + longest * to,
    };
  };
  const wordy = drawn.map(wordsOf);
  const tops = clearTops(
    wordy.map((w) => ({ ...w, lines: w.lines.length })),
    line
  );
  const words = (
    { name, shape, hit, count, lines, x, inward }: (typeof wordy)[number],
    n: number
  ) => {
    const top = tops[n];
    return (
      <g key={name} textAnchor={shape.end}>
        {hit && hit.id > seen && (
          <text
            key={hit.id}
            x={x}
            y={top - line}
            className="body-hit-word"
            fill={hit.light ? LIGHT_HIT : HARD_HIT}
          >
            {hit.word}
          </text>
        )}
        {lines.map((l, i) => (
          <text key={i} x={inward} y={top + i * line} fill={l.color}>
            {l.text}
            {i === lines.length - 1 && count && <tspan fill="#8a8378">{count}</tspan>}
          </text>
        ))}
        {lines.length === 0 && count && (
          <text x={x} y={top} fill="#8a8378">
            {count.trim()}
          </text>
        )}
      </g>
    );
  };

  return (
    <svg
      width={width}
      height={height}
      viewBox={`${left} ${TOP} ${canvas} ${height / scale}`}
      className="block font-mono"
      role="img"
      aria-label={`Your body: ${body.form}`}
    >
      <defs>
        <radialGradient id={`${id}floor`}>
          <stop offset="0" stopColor="#8be9fd" stopOpacity=".1" />
          <stop offset="1" stopColor="#8be9fd" stopOpacity="0" />
        </radialGradient>
        <pattern
          id={`${id}stripes`}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="5" height="5" fill={HARD_HIT} fillOpacity=".1" />
          <path d="M0 0V5" stroke={HARD_HIT} strokeOpacity=".55" strokeWidth="1.6" />
        </pattern>
        <filter id={`${id}glow`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <ellipse cx="150" cy="194" rx="110" ry="15" fill={`url(#${id}floor)`} />
      {drawn.map(({ name, shape, part, hit, held }) => (
        <g key={name} data-part={name}>
          <title>{aboutPart(part, held, limbOf.get(name)?.worn ?? [], hit)}</title>
          <PartArt shape={shape} part={part} color={tint(part)} id={id} name={name} />
          {name === 'body' && part.status !== 'destroyed' && (
            <path d={art.marks} fill={tint(part)} fillOpacity=".3" />
          )}
          {hit && hit.id > seen && (
            <path
              key={hit.id}
              d={shape.d}
              className="body-hit"
              fill={hit.light ? LIGHT_HIT : HARD_HIT}
              stroke="#fff"
              strokeWidth="1.5"
            />
          )}
        </g>
      ))}
      <g pointerEvents="none">
        {drawn.map(({ name, part, held }) =>
          held.length > 0 && art.hands[name] && part.status !== 'destroyed' ? (
            <HeldItemArt
              key={name}
              name={held[0].name}
              color={itemColor(held[0].name, paint, theme)}
              at={art.hands[name]}
              raised={art.hands[name][1] < 60}
            />
          ) : null
        )}
        <g fontSize={font} stroke="#0f0e0d" strokeWidth={3 / scale} paintOrder="stroke">
          {wordy.map(words)}
        </g>
      </g>
    </svg>
  );
});

function PartArt({
  shape,
  part,
  color,
  id,
  name,
}: {
  shape: Shape;
  part: BodyPart;
  color: string;
  id: string;
  name: string;
}) {
  if (part.status === 'destroyed') {
    return (
      <path
        d={shape.d}
        fill="transparent"
        stroke={HARD_HIT}
        strokeOpacity=".5"
        strokeDasharray="3 3"
        strokeWidth="1"
      />
    );
  }
  const hurt = isHurt(part);
  const paint = `${id}${name.replace(/ /g, '-')}`;
  const shade = (strength: number) =>
    `color-mix(in srgb, ${color} ${shape.back ? strength * 0.6 : strength}%, #0c1310)`;
  const behind = shape.under?.match(/M[^M]*/g) ?? [];
  // The outlines first and one paint over them all, so hair and head are one shape
  const front = shape.over ? [shape.d, shape.over] : [shape.d];
  return (
    <g strokeLinejoin="round">
      <linearGradient id={paint} gradientUnits="userSpaceOnUse" x1="0" y1="10" x2="0" y2="200">
        <stop offset="0" style={{ stopColor: shade(hurt ? 72 : 52) }} />
        <stop offset="1" style={{ stopColor: shade(hurt ? 42 : 22) }} />
      </linearGradient>
      {hurt && <path d={shape.d} fill={color} opacity=".35" filter={`url(#${id}glow)`} />}
      <g stroke={color} strokeWidth="1.1" strokeOpacity=".8" fill={shade(hurt ? 48 : 30)}>
        {behind.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g stroke={color} strokeWidth="2.2" strokeOpacity=".8" fill="none">
        {front.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      {[`url(#${paint})`, ...(part.status === 'disabled' ? [`url(#${id}stripes)`] : [])].map(
        (fill) => (
          <g key={fill} fill={fill}>
            {front.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
        )
      )}
      {shape.pale && <path d={shape.pale} fill="#cfc8b4" />}
    </g>
  );
}

export function aboutPart(
  part: BodyPart,
  held: LimbState['held'],
  worn: readonly string[],
  hit: PartHits | undefined
): string {
  const status = part.status === 'ok' ? part.condition : `${part.status}, ${part.condition}`;
  return [
    `${part.name}: ${part.status === part.condition ? part.status : status}`,
    hit && `Hit ${hit.count === 1 ? 'once' : `${hit.count} times`} lately`,
    held.length > 0 && `Holding: ${held.map((h) => h.name).join(', ')}`,
    worn.length > 0 && `Wearing: ${worn.join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n');
}
