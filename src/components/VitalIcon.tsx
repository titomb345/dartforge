import type { Belief } from '../lib/alignmentPatterns';
import type { StatusReadoutKey } from './SortableStatusBar';

/** Drawn on 24 x 24, for about 12 px: a closed shape each, so that filled and
 *  outline are told apart at a glance */
interface Drawing {
  shape: string;
  /** Never filled */
  lines?: string;
  /** On top of the shape: cut out of a filled one */
  marks?: string;
  markWidth?: number;
}

const SHAPES: Record<StatusReadoutKey, Drawing> = {
  health: {
    shape:
      'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z',
  },
  // An apple
  hunger: {
    shape:
      'M12 7.5C10.5 6.3 8.8 6 7.3 6.3 4.3 7 3 9.8 3 12.7 3 17 6 21.5 9 21.5c1.2 0 1.9-.6 3-.6s1.8.6 3 .6c3 0 6-4.5 6-8.8 0-2.9-1.3-5.7-4.3-6.4-1.5-.3-3.2 0-4.7 1.200z',
    lines: 'M12 7c0-2.5 1-4 3-5',
  },
  thirst: { shape: 'M12 2.7l5.7 5.7a8 8 0 1 1-11.4 0z' },
  // A weight with its ring
  encumbrance: { shape: 'M6 10h12l3 11H3z', lines: 'M9.2 9.5a4 4 0 1 1 5.6 0' },
  // A bolt: the game speaks of energy
  movement: { shape: 'M13.5 2L4 14h7l-1.5 8L20 10h-7.500z' },
  // A flag, for one without a belief
  alignment: { shape: 'M5 4c3-2 6-1 8 0s4 1.5 7 0v10c-3 1.5-5 1-7 0s-5-2-8 0z', lines: 'M5 3v19' },
  aura: { shape: 'M12 2l2.7 7.300L22 12l-7.3 2.700L12 22l-2.7-7.300L2 12l7.3-2.700z' },
  // A target
  concentration: { shape: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z' },
  body: {
    shape: 'M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM4 21a8 7 0 0 1 16 0z',
  },
};

/** The six beliefs, each with a sign of its own */
const BELIEFS: Record<Belief, Drawing> = {
  // An axe
  war: {
    shape:
      'M12 4c-3-1-5.5-1.5-8.5-2C2 6.5 2 10.5 3.5 15c3-.5 5.5-1 8.5-2 3 1 5.5 1.5 8.5 2 1.5-4.5 1.5-8.5 0-13-3 .5-5.5 1-8.5 2z',
    lines: 'M12 1.5v21',
  },
  // A flame
  passion: {
    shape:
      'M12.5 2c.5 4 6.5 6.5 6.5 13a7 7 0 0 1-14 0c0-3 1.5-5 3-6.5.3 1.5 1 2.5 2 3C10 8 10.5 4.5 12.5 2z',
  },
  // A sprout
  renewal: {
    shape:
      'M12 13C12 8 8.5 5.5 2.5 5.5 2.5 11 6 13.5 12 13zM12 10.5C12 5.5 15.5 3 21.5 3c0 5.5-3.5 8-9.5 7.5z',
    lines: 'M12 22V10',
  },
  // The peace sign
  peace: {
    shape: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20z',
    marks: 'M12 3v18M12 12l-6.5 6M12 12l6.5 6',
  },
  // An hourglass
  fatalism: {
    shape: 'M5 2.5h14c0 5-3 7-5.5 9.5 2.5 2.5 5.5 4.5 5.5 9.5H5c0-5 3-7 5.5-9.5C8 9.5 5 7.5 5 2.5z',
    lines: 'M4 2.5h16M4 21.5h16',
  },
  // A skull
  destruction: {
    shape: 'M12 2a9 9 0 0 0-9 9c0 3 1.3 5 3.5 6.3V21.5h11v-4.2C19.7 16 21 14 21 11a9 9 0 0 0-9-9z',
    marks: 'M8.3 11.5h.01M15.7 11.5h.01M12 18v3',
    markWidth: 3.4,
  },
};

/** A vital's sign: filled while the game's lines about it are shown, an
 *  outline while they are hidden */
export function VitalIcon({
  id,
  belief,
  filled,
  size = 12,
}: {
  id: StatusReadoutKey;
  /** Which sign the alignment has */
  belief?: Belief | null;
  filled: boolean;
  size?: number;
}) {
  const { shape, lines, marks, markWidth } =
    id === 'alignment' && belief ? BELIEFS[belief] : SHAPES[id];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-filled={filled}
      data-sign={belief ?? id}
    >
      {lines && <path d={lines} />}
      <path d={shape} fill={filled ? 'currentColor' : 'none'} />
      {marks && (
        <path
          d={marks}
          stroke={filled ? 'var(--color-bg-primary)' : 'currentColor'}
          strokeWidth={markWidth}
        />
      )}
      {id === 'concentration' &&
        (filled ? (
          <circle cx="12" cy="12" r="4.5" stroke="var(--color-bg-primary)" strokeWidth="3" />
        ) : (
          <circle cx="12" cy="12" r="4" />
        ))}
    </svg>
  );
}
