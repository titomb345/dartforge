import type { ReactNode } from 'react';
import { itemKind, type ItemKind } from '../lib/heldItems';

/** Each drawn with the hand at 0,0, pointing up; `c` is its color */
const ART: Record<ItemKind, { own: string; draw: (c: string) => ReactNode }> = {
  sword: {
    own: '#929aa2',
    draw: (c) => (
      <>
        <path d="M-1.8 -5L-1.5 -32L0 -36L1.5 -32L1.8 -5Z" fill={c} />
        <path d="M-5 -5H5M0 -5V6" />
      </>
    ),
  },
  dagger: {
    own: '#929aa2',
    draw: (c) => (
      <>
        <path d="M-1.6 -5L-1.2 -17L0 -20L1.2 -17L1.6 -5Z" fill={c} />
        <path d="M-4 -5H4M0 -5V5" />
      </>
    ),
  },
  tonfa: {
    own: '#d8cfb4',
    draw: (c) => <path d="M-1.8 9V-26H1.8V-3.5H8V0H1.8V9Z" fill={c} />,
  },
  pole: {
    own: '#929aa2',
    draw: (c) => (
      <>
        <path d="M0 18V-30" />
        <path d="M-2.5 -30L0 -39L2.5 -30Z" fill={c} />
      </>
    ),
  },
  wand: {
    own: '#d8cfb4',
    draw: (c) => <path d="M-1 5L-.7 -18H.7L1 5Z" fill={c} />,
  },
  axe: {
    own: '#929aa2',
    draw: (c) => (
      <>
        <path d="M0 10V-27" />
        <path d="M0 -25C6 -30 10 -28 11 -20C11 -13 6 -13 0 -17Z" fill={c} />
      </>
    ),
  },
  mace: {
    own: '#929aa2',
    draw: (c) => (
      <>
        <path d="M0 10V-22" />
        <path d="M-6 -30H6V-21H-6Z" fill={c} />
      </>
    ),
  },
  shovel: {
    own: '#929aa2',
    draw: (c) => (
      <>
        <path d="M0 12V-20M-3 12H3" />
        <path d="M-5 -20H5V-29L0 -34L-5 -29Z" fill={c} />
      </>
    ),
  },
  bow: {
    own: '#87663f',
    draw: (c) => (
      <>
        <path d="M-3 -24C8 -14 8 14 -3 24" fill="none" stroke={c} strokeWidth="2.6" />
        <path d="M-3 -24V24" strokeWidth=".7" />
      </>
    ),
  },
  chain: {
    own: '#929aa2',
    draw: (c) => (
      <path
        d="M0 0C10 4 10 16 0 16C-9 16 -8 6 0 7C6 8 5 22 -2 26"
        fill="none"
        stroke={c}
        strokeWidth="2.4"
        strokeDasharray="3.4 1.4"
      />
    ),
  },
  shield: {
    own: '#6b7280',
    draw: (c) => (
      <>
        <path d="M-10 -11C-4 -9 4 -9 10 -11C11 3 7 11 0 15C-7 11 -11 3 -10 -11Z" fill={c} />
        <path d="M0 -9V14M-10 0H10" strokeWidth=".8" strokeOpacity=".6" />
      </>
    ),
  },
  book: {
    own: '#7a583b',
    draw: (c) => (
      <path
        d="M0 -4L-9 -7V6L0 9L9 6V-7ZM0 -4V9M-7 -3L-2 -1.3M-7 0L-2 1.7M7 -3L2 -1.3M7 0L2 1.7"
        fill={c}
        strokeWidth="1"
      />
    ),
  },
  scroll: {
    own: '#d6c79c',
    draw: (c) => (
      <path d="M-5 -9H6V7H-5ZM-7 -9H8M-7 7H8M-2.5 -5H3.5M-2.5 -2H3.5M-2.5 1H1.5" fill={c} />
    ),
  },
  light: {
    own: '#e0d8c0',
    draw: (c) => (
      <>
        <circle cy="-19" r="9" fill="#fbbf24" fillOpacity=".22" stroke="none" />
        <path d="M-1.8 6V-12H1.8V6Z" fill={c} />
        <path
          d="M0 -13C-4 -17 -1 -20 0 -25C1 -20 4 -17 0 -13Z"
          fill="#ffb347"
          stroke="#ffe08a"
          strokeWidth=".8"
        />
      </>
    ),
  },
  bottle: {
    own: '#6fb0a8',
    draw: (c) => <path d="M-1.8 -11H1.8V-6C6 -3 6 8 3.5 8H-3.5C-6 8 -6 -3 -1.8 -6Z" fill={c} />,
  },
  cup: {
    own: '#c5ccd3',
    draw: (c) => <path d="M-5 -9H5C5 -2 3 0 0 0C-3 0 -5 -2 -5 -9ZM0 0V6M-3.5 6H3.5" fill={c} />,
  },
  pipe: {
    own: '#87663f',
    draw: (c) => <path d="M-8 -7L1 0V-6H8V2C8 6 2 6 0 3L-9 -5Z" fill={c} strokeWidth="1" />,
  },
  bag: {
    own: '#7a583b',
    draw: (c) => (
      <path d="M-3 -6H3L4.5 -10H-4.5ZM-3 -6C-12 0 -9 11 0 11C9 11 12 0 3 -6Z" fill={c} />
    ),
  },
  box: {
    own: '#87663f',
    draw: (c) => <path d="M-9 -7H9V8H-9ZM-9 -1H9M-1.5 -1V2H1.5V-1" fill={c} />,
  },
  gem: {
    own: '#a8d8e0',
    draw: (c) => (
      <path d="M-4 -7H4L8 -2L0 8L-8 -2ZM-8 -2H8M-4 -7L0 8L4 -7" fill={c} strokeWidth="1" />
    ),
  },
  fruit: {
    own: '#d8bd3c',
    draw: (c) => <path d="M-8 -7C-7 3 0 8 9 5L8 2C2 2 -3 -1 -5 -8Z" fill={c} />,
  },
  animal: {
    own: '#a5835c',
    draw: (c) => (
      <>
        <path
          d="M-9 7C-11 0 -5 -4 0 -3C1 -6 3 -8 4 -8L5 -6L7 -6L8 -8C10 -6 11 -3 9 -1C8 1 8 4 8 7ZM-9 6C-13 5 -13 1 -11 -1"
          fill={c}
        />
        <circle cx="6.6" cy="-3" r=".7" fill="#111" stroke="none" />
      </>
    ),
  },
  bundle: {
    own: '#6d6557',
    draw: (c) => <path d="M-7 -4C-4 -7 4 -7 7 -4L8 5C4 8 -4 8 -8 5ZM-7.5 0H7.5M0 -6V7" fill={c} />,
  },
};

const LONG: ReadonlySet<ItemKind> = new Set([
  'sword',
  'dagger',
  'tonfa',
  'pole',
  'wand',
  'axe',
  'mace',
  'shovel',
]);

/** What a hand holds. A raised hand points a weapon up, a lowered one down */
export function HeldItemArt({
  name,
  color,
  at: [x, y],
  raised,
}: {
  name: string;
  /** null: the usual one for its kind */
  color: string | null;
  at: [number, number];
  raised: boolean;
}) {
  const kind = itemKind(name);
  const { own, draw } = ART[kind];
  const turn = LONG.has(kind) ? (raised ? 12 : 168) * (x < 150 ? -1 : 1) : 0;
  return (
    <g
      data-item={kind}
      transform={`translate(${x} ${y}) rotate(${turn})`}
      stroke="#d9d2c6"
      strokeWidth="1.3"
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    >
      {draw(color ?? own)}
    </g>
  );
}
