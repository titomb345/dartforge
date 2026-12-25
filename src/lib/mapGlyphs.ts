/**
 * The map icons' drawings, shared by the hex map, the town map and the icon
 * picker. Each is a handful of SVG paths on a 24x24 grid with a color of its
 * own: at map size (under 20 px) color and outline are what tells icons
 * apart, so no two share both, and detail finer than about 2 units is lost.
 * Check a change with scripts/render-map-glyphs.ts, which draws them all at
 * map size.
 */

/** A layer: `fill`/`line` in the icon's color, `cut`/`score` in the background's */
type Layer =
  | [mode: 'fill' | 'cut', path: string]
  | [mode: 'line' | 'score', path: string, w: number];

interface Glyph {
  color: string;
  layers: Layer[];
}

const dot = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const GLYPHS = {
  // --- Wilderness ---
  town: {
    color: '#f0cf7a',
    layers: [
      ['fill', 'M1 21.5V13L6.5 7.5L12 13V21.5Z'],
      ['score', 'M10 21.5V9.5L16.5 3L23 9.5V21.5Z', 2.5],
      ['fill', 'M10 21.5V9.5L16.5 3L23 9.5V21.5Z'],
      ['cut', 'M15 21.5V15.5h3v6ZM4.5 15h2.6v3H4.5Z'],
    ],
  },
  castle: {
    color: '#c9cedb',
    layers: [
      ['fill', 'M2 21.5V4h3v3h2.5V4h3v6h3V4h3v3H19V4h3V21.5Z'],
      ['cut', 'M9.3 21.5V17a2.7 2.7 0 0 1 5.4 0V21.5Z'],
    ],
  },
  tower: {
    color: '#b7a3e8',
    layers: [
      ['fill', 'M7.5 22L9 9.5H6.5V2.5h3V5H11V2.5h2V5h1.5V2.5h3V9.5H15L16.5 22Z'],
      ['cut', 'M10.8 12.5h2.4v4.5h-2.4Z'],
    ],
  },
  lighthouse: {
    color: '#fff0a0',
    layers: [
      ['fill', 'M8 22L9.8 10h4.4L16 22ZM9 8.5V5.5L12 2L15 5.5V8.5Z'],
      ['cut', 'M9.3 13.5h5.4l.4 2.8H8.9Z'],
      ['line', 'M6.5 5.5L1.5 3.5M6.5 8L1.5 10M17.5 5.5L22.5 3.5M17.5 8L22.5 10', 1.8],
    ],
  },
  house: {
    color: '#e0905c',
    layers: [
      ['fill', 'M16 3h3.2v7H16ZM1.5 12.5L12 2.5L22.5 12.5H19.5V21.5H4.5V12.5Z'],
      ['cut', 'M9.8 21.5V15h4.4v6.5Z'],
    ],
  },
  cave: {
    color: '#c39a78',
    layers: [
      ['fill', 'M1 21.5C2 10 6.5 3.5 12 3.5S22 10 23 21.5Z'],
      ['cut', 'M6.5 21.5C6.5 14 8.7 10.5 12 10.5S17.5 14 17.5 21.5Z'],
    ],
  },
  temple: {
    color: '#fbf3df',
    layers: [
      [
        'fill',
        'M1.5 9L12 2L22.5 9V10.8H1.5ZM3.5 12h3.4v6.5H3.5ZM10.3 12h3.4v6.5h-3.4ZM17.1 12h3.4v6.5h-3.4ZM1.5 19.5h21V22h-21Z',
      ],
    ],
  },
  grave: {
    color: '#aab0b8',
    layers: [
      ['fill', 'M5.5 20V8.5a6.5 6.5 0 0 1 13 0V20H22v2.2H2V20Z'],
      ['cut', 'M10.8 5.5h2.4v3.2h3.2V11h-3.2v6h-2.4v-6H7.6V8.7h3.2Z'],
    ],
  },
  camp: {
    color: '#ff9d4d',
    layers: [
      ['fill', 'M12 4.5L23 21.5H1Z'],
      ['cut', 'M12 11L16.5 21.5h-9Z'],
      ['line', 'M9.8 1.8L12 5.3L14.2 1.8', 1.8],
    ],
  },
  farm: {
    color: '#e8d44a',
    layers: [
      ['line', 'M12 22.5V7', 2],
      [
        'fill',
        'M12 1L14.2 4.2L12 7.5L9.8 4.2ZM11.2 11.5C7.5 11.3 5.5 9 5.5 5.5C9 5.7 11.2 8 11.2 11.5ZM12.8 11.5C16.5 11.3 18.5 9 18.5 5.5C15 5.7 12.8 8 12.8 11.5ZM11.2 18C7.5 17.8 5.5 15.5 5.5 12C9 12.2 11.2 14.5 11.2 18ZM12.8 18C16.5 17.8 18.5 15.5 18.5 12C15 12.2 12.8 14.5 12.8 18Z',
      ],
    ],
  },
  boat: {
    color: '#7fd0f5',
    layers: [['fill', 'M1 15.5H23L19 21.8H5ZM11.2 1.5V13.7H3ZM13 4.5L20.5 13.7H13Z']],
  },
  ruins: {
    color: '#b8ad95',
    layers: [
      [
        'fill',
        'M1 19.7h22v2.6H1ZM2.5 18.5V9L4.5 10.5L7 7.5V18.5ZM9.5 18.5V14.5L12 12.5L14 15.5V18.5ZM16.5 18.5V6h4.5V18.5ZM15.2 2h7.1v3h-7.1Z',
      ],
    ],
  },
  palm: {
    color: '#5fd08a',
    layers: [
      ['line', 'M12.5 8.5C13.3 13 12.5 17 11 20', 2.4],
      [
        'line',
        'M12.5 8.5C9 5 5 5.5 2.5 9.5M12.5 8.5C16 5 20 5.5 22.5 9.5M12.5 8.5C10.8 4.5 8.5 2.8 5.5 2.5M12.5 8.5C14.2 4.5 16.5 2.8 19.5 2.5',
        2.4,
      ],
      ['fill', 'M2.5 22.3C6 18.6 18 18.6 21.5 22.3Z'],
    ],
  },
  fountain: {
    color: '#86e0ff',
    layers: [
      ['line', 'M12 12V4.8M12 4.8C10 1 5.2 1.8 5 8.6M12 4.8C14 1 18.8 1.8 19 8.6', 2.2],
      [
        'fill',
        'M1.8 12H22.2C21.8 15.8 18.6 17.6 14.2 17.8V19.8H17.6V22.4H6.4V19.8H9.8V17.8C5.4 17.6 2.2 15.8 1.8 12Z',
      ],
    ],
  },
  mountain: {
    color: '#a9b4c4',
    layers: [
      ['fill', 'M.5 21.5L9 4L14 13L16.5 9.5L23.5 21.5Z'],
      ['cut', 'M7.2 11.5L9 7.8L11 11.5L9.8 13L8.8 11.6Z'],
    ],
  },
  mine: {
    color: '#d3b08c',
    layers: [
      ['line', 'M4 21.5L15.5 8.5', 3],
      ['fill', 'M4.5 4.5C12 .5 21.5 5.5 22.5 16C18.5 10 12.5 6.8 4.5 4.5Z'],
    ],
  },

  // --- Marks of the player's own, on both maps ---
  portal: {
    color: '#b98cff',
    layers: [
      ['line', 'M12 2.5C17 2.5 19.3 7 19.3 12S17 21.5 12 21.5S4.7 17 4.7 12S7 2.5 12 2.5Z', 2.8],
      [
        'line',
        'M12.3 17C9.8 16.8 8.9 14.5 8.9 12S10.3 7.5 12.6 7.5S15.3 9.8 15.3 11.7S14 14 12.3 13',
        2,
      ],
    ],
  },
  danger: {
    color: '#ff5f5f',
    layers: [
      [
        'fill',
        'M12 1.8C6.3 1.8 2.5 5.7 2.5 10.5C2.5 13.7 4.2 15.8 6.8 17V22H17.2V17C19.8 15.8 21.5 13.7 21.5 10.5C21.5 5.7 17.7 1.8 12 1.8Z',
      ],
      ['cut', `${dot(8, 10.5, 2.5)}${dot(16, 10.5, 2.5)}M12 13.3L13.6 16.2H10.4Z`],
      ['score', 'M10.2 22.5V19M13.8 22.5V19', 1.3],
    ],
  },
  treasure: {
    color: '#ffb52e',
    layers: [
      ['fill', 'M2 10.3C2 5.8 4 4 7.5 4H16.5C20 4 22 5.8 22 10.3ZM2 12H22V20.8H2Z'],
      ['cut', 'M9.3 9.5h5.4v6.2H9.3Z'],
      ['fill', 'M10.8 11h2.4v3.2h-2.4Z'],
    ],
  },
  star: {
    color: '#ffe14a',
    layers: [
      [
        'fill',
        'M12 1.2L15.2 8.4L23 9.2L17.1 14.4L18.8 22.1L12 18.1L5.2 22.1L6.9 14.4L1 9.2L8.8 8.4Z',
      ],
    ],
  },
  flag: {
    color: '#ff7a7a',
    layers: [
      ['line', 'M4.5 2V22.3', 2.5],
      ['fill', 'M6.5 3H22L18 8.5L22 14H6.5Z'],
    ],
  },

  // --- Towns ---
  bank: {
    color: '#ffd035',
    layers: [
      ['fill', dot(12, 12, 10.8)],
      [
        'score',
        'M16 8.7C15.5 7.2 14 6.5 12 6.5C9.8 6.5 8.2 7.5 8.2 9.2C8.2 13 16 11 16 14.8C16 16.6 14.2 17.5 12 17.5C9.8 17.5 8.2 16.7 7.8 15M12 3.8V20.2',
        2.1,
      ],
    ],
  },
  shop: {
    color: '#4fd3e6',
    layers: [
      ['line', 'M7.8 9V6.3a4.2 4.2 0 0 1 8.4 0V9', 2.2],
      ['fill', 'M3.5 8.5H20.5L22 22H2Z'],
      ['score', 'M8 12.5C8.5 16.5 15.5 16.5 16 12.5', 1.8],
    ],
  },
  market: {
    color: '#ff8c42',
    layers: [
      ['fill', 'M4 2.5H20L23 10.5H1ZM3 10.5h2.4V21.8H3ZM18.6 10.5H21V21.8h-2.4ZM3 14.8H21v3.4H3Z'],
      ['cut', 'M7.8 2.5H10.4L9.7 10.5H6ZM13.6 2.5h2.6L18 10.5h-3.7Z'],
    ],
  },
  inn: {
    color: '#eab04e',
    layers: [
      ['line', 'M16 10.5h2.7a2.2 2.2 0 0 1 2.2 2.2v2.8a2.2 2.2 0 0 1-2.2 2.2H16', 2.3],
      ['fill', 'M3.5 9H16.5V22H3.5Z'],
      ['fill', 'M2.5 8C1.8 5 4.5 3.2 6.5 4C7.5 1.6 11.5 1.4 12.7 3.7C15.3 2.8 18 5 17.3 8Z'],
      ['cut', 'M6.3 11.5h1.9v7.5H6.3ZM11.5 11.5h1.9v7.5h-1.9Z'],
    ],
  },
  food: {
    color: '#ff9f8a',
    layers: [
      ['line', 'M7 10V22.3', 2.8],
      ['line', 'M3.2 1.8V6.5a3.8 3.8 0 0 0 7.6 0V1.8M7 1.8V8', 2],
      ['fill', 'M14.8 1.5C19.8 3 21.3 8.5 20.6 14H17.9V22.3H14.8Z'],
    ],
  },
  smithy: {
    color: '#b4c0d2',
    layers: [
      [
        'fill',
        'M1 5.8H7V4.5H23V9.3C18.5 9.3 16 11 16 14V16.3H19.3V21H5.7V16.3H9V14C9 11.5 4 11.8 1 5.8Z',
      ],
    ],
  },
  stable: {
    color: '#cf9460',
    layers: [
      [
        'line',
        'M6.8 19C4.3 15 3.7 11.5 4.4 8.8C5.4 5 8.5 3.6 12 3.6S18.6 5 19.6 8.8C20.3 11.5 19.7 15 17.2 19',
        4,
      ],
      ['fill', 'M3.6 18.5h6.2v3.6H3.6ZM14.2 18.5h6.2v3.6h-6.2Z'],
    ],
  },
  board: {
    color: '#dcb987',
    layers: [
      ['fill', 'M1.5 2.5H22.5V17H1.5ZM4.5 17h2.6v5.3H4.5ZM16.9 17h2.6v5.3h-2.6Z'],
      ['cut', 'M4.2 5.2h6.4v9H4.2ZM13 5.2h6.8v3.4H13ZM13 11h6.8v3.2H13Z'],
    ],
  },
  post: {
    color: '#ffffff',
    layers: [
      ['fill', 'M1.2 4.5H22.8V19.5H1.2Z'],
      ['score', 'M1.5 5.5L12 14L22.5 5.5', 2],
    ],
  },
  healer: {
    color: '#ff4d5e',
    layers: [['fill', 'M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5Z']],
  },
  armor: {
    color: '#8fb0ea',
    layers: [
      ['fill', 'M12 1.5L21.8 4.7V11C21.8 16.8 18 21 12 23C6 21 2.2 16.8 2.2 11V4.7Z'],
      ['cut', 'M12 4.8L18.8 7V11C18.8 15.2 16.4 18.2 12 19.9Z'],
    ],
  },
  weapons: {
    color: '#dfe7f2',
    layers: [
      ['fill', 'M22.5 1.5L21.3 7.3L10.7 17.9L6.1 13.3L16.7 2.7Z'],
      ['line', 'M3.8 11.5L12.5 20.2M7.2 16.8L2.8 21.2', 2.7],
    ],
  },
  magic: {
    color: '#ff7ad0',
    layers: [
      [
        'fill',
        'M9.5 4.5C10.7 11 12.2 12.5 18.5 13.7C12.2 14.9 10.7 16.4 9.5 23C8.3 16.4 6.8 14.9 .5 13.7C6.8 12.5 8.3 11 9.5 4.5ZM18.5 .5C19.1 3.9 20 4.8 23.5 5.5C20 6.2 19.1 7.1 18.5 10.5C17.9 7.1 17 6.2 13.5 5.5C17 4.8 17.9 3.9 18.5 .5Z',
      ],
    ],
  },
  potion: {
    color: '#67e08f',
    layers: [
      [
        'fill',
        'M8 1.5h8v2.7h-1.5V9L21.3 19C22.3 20.8 21.3 22.5 19.3 22.5H4.7C2.7 22.5 1.7 20.8 2.7 19L9.5 9V4.2H8Z',
      ],
      ['cut', 'M11.5 9.6V4.2h1V9.6L15.3 14H8.7Z'],
    ],
  },
  library: {
    color: '#7da8ff',
    layers: [
      [
        'fill',
        'M11.2 6.2C8.5 3.8 5 3.2 1 3.7V19.5C5 19 8.5 19.6 11.2 21.8ZM12.8 6.2C15.5 3.8 19 3.2 23 3.7V19.5C19 19 15.5 19.6 12.8 21.8Z',
      ],
    ],
  },
  dock: {
    color: '#4fb4ff',
    layers: [
      ['line', dot(12, 4.2, 2.4), 2],
      ['line', 'M12 7V21.3M7 10.5h10', 2.5],
      ['line', 'M2.8 13.5C3.5 18.7 7.2 21.3 12 21.3S20.5 18.7 21.2 13.5', 2.7],
    ],
  },
  jeweler: {
    color: '#5cecd4',
    layers: [
      ['fill', 'M6 2.5H18L23.3 9.5L12 22.5L.7 9.5Z'],
      ['score', 'M2 9.5H22M8.2 9.5L12 20L15.8 9.5', 1.5],
    ],
  },
  clothes: {
    color: '#dd96ee',
    layers: [
      ['fill', 'M7.8 2C9 5 15 5 16.2 2L23.5 6.8L20.5 12.3L17.8 10.8V22H6.2V10.8L3.5 12.3L.5 6.8Z'],
    ],
  },
  pets: {
    color: '#e9b98f',
    layers: [
      [
        'fill',
        'M12 11.5C8.2 11.5 5 15.5 5 18.7C5 21.6 8 22.4 12 21.3C16 22.4 19 21.6 19 18.7C19 15.5 15.8 11.5 12 11.5ZM1.2 11a2.4 3.1 0 1 0 4.8 0a2.4 3.1 0 1 0-4.8 0ZM18 11a2.4 3.1 0 1 0 4.8 0a2.4 3.1 0 1 0-4.8 0ZM6 5.5a2.5 3.4 0 1 0 5 0a2.5 3.4 0 1 0-5 0ZM13 5.5a2.5 3.4 0 1 0 5 0a2.5 3.4 0 1 0-5 0Z',
      ],
    ],
  },
  key: {
    color: '#d9cf5a',
    layers: [
      ['line', dot(7, 7, 4.5), 3],
      ['line', 'M10.3 10.3L21 21M16.8 16.8L20.3 13.3M13.2 13.2L16 10.4', 2.8],
    ],
  },
  training: {
    color: '#ff7048',
    layers: [
      ['fill', dot(12, 12, 10.8)],
      ['cut', dot(12, 12, 7.6)],
      ['fill', dot(12, 12, 4.4)],
    ],
  },
  garden: {
    color: '#86d65c',
    layers: [
      ['line', 'M2.5 22L8 16.5', 2.5],
      ['fill', 'M22 2C22.5 14.5 17 21 7.8 19.3C2.5 13.5 6.5 3.5 22 2Z'],
      ['score', 'M7.5 17L16.5 7.5', 1.6],
    ],
  },
  water: {
    color: '#3f9dff',
    layers: [
      ['fill', 'M12 1C17 8 20 11.5 20 15.3A8 7.5 0 0 1 4 15.3C4 11.5 7 8 12 1Z'],
      ['score', 'M7.8 15C7.8 17.6 9.4 19.2 11.6 19.4', 1.8],
    ],
  },
  jail: {
    color: '#9ba3ae',
    layers: [
      [
        'fill',
        'M2 2h20v3.4H2ZM2 18.6h20V22H2ZM3.5 5h2.8v14H3.5ZM10.6 5h2.8v14h-2.8ZM17.7 5h2.8v14h-2.8Z',
      ],
    ],
  },
  hall: {
    color: '#a99bff',
    layers: [
      ['fill', 'M4 1.8H20V22.5L12 17.3L4 22.5Z'],
      ['cut', 'M12 4.7L16.3 9.5L12 14.3L7.7 9.5Z'],
    ],
  },
  bed: {
    color: '#a5bdf5',
    layers: [
      [
        'fill',
        'M1 4H4V13.2H23V21H20V18H4V21H1ZM5.5 7.5h4.8v4.3H5.5ZM12 7.5h7.5A3.5 3.5 0 0 1 23 11v.8H12Z',
      ],
    ],
  },
  ooc: {
    color: '#8ee6b4',
    layers: [
      ['fill', 'M2 2.5H22V16.5H12.5L6 22.5V16.5H2Z'],
      ['cut', `${dot(7, 9.5, 1.5)}${dot(12, 9.5, 1.5)}${dot(17, 9.5, 1.5)}`],
    ],
  },
} satisfies Record<string, Glyph>;

export type MarkerGlyph = keyof typeof GLYPHS;

export const MARKER_GLYPHS = Object.keys(GLYPHS) as MarkerGlyph[];

/** An icon's own color (a map saved by a newer version may name one unknown here) */
export function glyphColor(glyph: MarkerGlyph): string {
  return (GLYPHS[glyph] as Glyph | undefined)?.color ?? '#e8c97a';
}

/** Path2D per path, made on first use: a map draws the same few all the time */
const paths = new Map<string, Path2D>();
function pathOf(d: string): Path2D {
  let p = paths.get(d);
  if (!p) paths.set(d, (p = new Path2D(d)));
  return p;
}

/**
 * Paint a glyph centered at (x, y); `s` is half its size. `bg` cuts out the
 * openings and edges the whole, so it stands off any room or terrain color.
 */
export function paintMarkerGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: MarkerGlyph,
  x: number,
  y: number,
  s: number,
  bg: string
): void {
  const g = GLYPHS[glyph] as Glyph | undefined;
  if (!g) return;
  ctx.save();
  ctx.transform(s / 12, 0, 0, s / 12, x - s, y - s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // The edge first, under every layer
  ctx.strokeStyle = bg;
  for (const [mode, d, w] of g.layers) {
    if (mode !== 'fill' && mode !== 'line') continue;
    ctx.lineWidth = (w ?? 0) + 3;
    ctx.stroke(pathOf(d));
  }
  for (const [mode, d, w] of g.layers) {
    const paint = mode === 'fill' || mode === 'line' ? g.color : bg;
    if (mode === 'fill' || mode === 'cut') {
      ctx.fillStyle = paint;
      ctx.fill(pathOf(d));
    } else {
      ctx.strokeStyle = paint;
      ctx.lineWidth = w ?? 1;
      ctx.stroke(pathOf(d));
    }
  }
  ctx.restore();
}
