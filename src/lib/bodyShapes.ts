/**
 * The body as a drawing, made from the parts the game lists (Char.Body) and
 * the race: the parts say what there is to draw, the race gives the build and
 * the head (bodyHeads.ts). A part no plan has a place for comes back in
 * `rest`, so none goes missing.
 *
 * On a canvas 300 wide and about 210 tall, feet at 200, like in a mirror: the
 * left hand is on the left.
 */
import { HEADS, type HeadArt } from './bodyHeads';

export type Point = [number, number];

export interface Shape {
  d: string;
  /** Drawn under and over it, of the same part: ears; hair, beard, trunk; tusks */
  under?: string;
  over?: string;
  pale?: string;
  /** Where its words go, and which end of them is there */
  at: Point;
  end: 'start' | 'end' | 'middle';
  /** Behind the rest, a little darker */
  back?: boolean;
}

export interface BodyArt {
  /** By part, those behind first */
  shapes: Record<string, Shape>;
  /** Where each hand holds something */
  hands: Record<string, Point>;
  /** Markings on the body */
  marks: string;
  rest: string[];
}

type Move = (p: Point) => Point;
const FLOOR = 200;
const num = (x: number) => x.toFixed(1);
const xy = (p: Point) => p.map(num).join(' ');
const mirror: Move = ([x, y]) => [-x, y];

/** Moves every point of a path (M, L, C and Z, absolute) */
const warp = (d: string, move: Move) =>
  d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => xy(move([+x, +y])));

const both = (d: string) => d + warp(d, mirror);

/** Closes a right half, drawn from top to bottom, with its mirror image */
function whole(half: string): string {
  const points = [...half.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m): Point => [+m[1], +m[2]]);
  // Backwards, a curve's points come in the order its own steps end
  const steps = [...half.matchAll(/[LC]/g)].map((m) => m[0]);
  let at = points.length - 1;
  let back = '';
  for (const step of steps.reverse()) {
    const n = step === 'C' ? 3 : 1;
    back +=
      step +
      points
        .slice(at - n, at)
        .reverse()
        .map(mirror)
        .map(xy)
        .join(' ');
    at -= n;
  }
  return `${half}${back}Z`;
}

/** Tufts of fur point down the limb */
const TUFT = [0, 0.15, 0.35, 0.55, 0.8, 1, 0.1];

/**
 * A limb: a smooth line through the joints, as thick at each as `widths` says.
 * `bend` is how round it goes through them; `fur` how far tufts stick out.
 */
function limb(joints: Point[], widths: number[], bend = 0.5, fur = 0): string {
  const STEPS = 8;
  const last = joints.length - 1;
  const at = (i: number) => {
    const k = Math.max(0, Math.min(last, i));
    return [...joints[k], widths[k]];
  };
  const spine: number[][] = [];
  for (let i = 0; i < last; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < STEPS + (i === last - 1 ? 1 : 0); k++) {
      const t = k / STEPS;
      spine.push(
        b.map((_, q) => {
          const into = (c[q] - a[q]) * bend;
          const out = (d[q] - b[q]) * bend;
          return (
            (2 * t ** 3 - 3 * t * t + 1) * b[q] +
            (t ** 3 - 2 * t * t + t) * into +
            (3 * t * t - 2 * t ** 3) * c[q] +
            (t ** 3 - t * t) * out
          );
        })
      );
    }
  }
  const one: string[] = [];
  const other: string[] = [];
  spine.forEach(([x, y, w], i) => {
    const a = spine[Math.max(0, i - 1)];
    const b = spine[Math.min(spine.length - 1, i + 1)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const r = Math.max(0.3, w) + fur * TUFT[i % TUFT.length];
    const nx = ((b[1] - a[1]) / length) * r;
    const ny = (-(b[0] - a[0]) / length) * r;
    one.push(xy([x + nx, y + ny]));
    other.unshift(xy([x - nx, y - ny]));
  });
  const cap = (w: number) => `A${num(Math.max(0.3, w))} ${num(Math.max(0.3, w))} 0 0 1 `;
  return `M${one.join('L')}${cap(widths[last])}${other.join('L')}${cap(widths[0])}${one[0]}Z`;
}

/** Against a human */
interface Build {
  width: number;
  height: number;
  girth: number;
  head: HeadArt;
  headSize: number;
  /** How much of the girth is belly */
  belly: number;
  /** How far the head sits below the shoulders */
  hunch: number;
  /** Length of the arms */
  reach: number;
  fur: number;
}
const build = (head: HeadArt, how: Partial<Omit<Build, 'head'>> = {}): Build => ({
  width: 1,
  height: 1,
  girth: 1,
  headSize: 1,
  belly: 0,
  hunch: 0,
  reach: 1,
  fur: 0,
  ...how,
  head,
});

const RACES: Record<string, Build> = {
  human: build(HEADS.human),
  elf: build(HEADS.elf, { width: 0.92, girth: 0.82 }),
  rowan: build(HEADS.rowan, { width: 0.88, height: 1.03, girth: 0.7 }),
  halfling: build(HEADS.halfling, { width: 0.86, height: 0.7, girth: 0.98, belly: 0.12 }),
  gnome: build(HEADS.gnome, { width: 0.84, height: 0.68, girth: 0.86 }),
  dwarf: build(HEADS.dwarf, { width: 1.16, height: 0.74, girth: 1.34, belly: 0.16 }),
  mohnkee: build(HEADS.mohnkee, {
    width: 0.88,
    height: 0.78,
    girth: 0.8,
    hunch: 3,
    reach: 1.16,
  }),
  catfolk: build(HEADS.catfolk, { width: 1.02, girth: 0.98 }),
  kitsune: build(HEADS.kitsune, { width: 0.94, girth: 0.8 }),
  orc: build(HEADS.orc, { width: 1.16, girth: 1.32, hunch: 4, reach: 1.05 }),
  ogre: build(HEADS.ogre, {
    width: 1.34,
    height: 1.04,
    girth: 1.66,
    belly: 0.34,
    hunch: 6,
    reach: 1.06,
  }),
  troll: build(HEADS.troll, { width: 1.16, height: 1.04, girth: 1.08, hunch: 9, reach: 1.28 }),
  braman: build(HEADS.braman, { width: 1.2, girth: 1.52, belly: 0.36, hunch: 1 }),
  sasquatch: build(HEADS.sasquatch, {
    width: 1.18,
    height: 1.05,
    girth: 1.4,
    hunch: 5,
    reach: 1.14,
    fur: 2.8,
  }),
  centaur: build(HEADS.human),
  spyder: build(HEADS.spyder),
};

// Everything below is drawn around x = 0, a human's size

/** Neck to hips, the right half */
const TORSO =
  'M0 34L4.6 35C4.8 41 7.6 43.6 14 45.4C20.6 46.6 24.6 49.6 24.4 55C23.4 64 21.4 71 19.2 79C17.4 86 16.6 92 17.2 99C18.2 106 19.4 111 19.4 117C13 123 6 126 0 127.4';

const ARM: Point[] = [
  [-23, 53],
  [-29.5, 67],
  [-34, 84],
  [-38.5, 94],
  [-44, 110],
  [-46.5, 118],
  [-47.5, 124],
];
const ARM_WIDTHS = [7.4, 6.3, 4.3, 5, 2.9, 4.4, 3];
const LEG: Point[] = [
  [-10, 114],
  [-12, 132],
  [-13.5, 156],
  [-15.5, 168],
  [-16, 188],
  [-19, 196.5],
];
const LEG_WIDTHS = [9.6, 9.4, 5.9, 6.7, 3.5, 3.4];
/** Raised, ready to strike */
const ARM_UP: Point[] = [
  [-22, 53],
  [-32, 62],
  [-42, 72],
  [-45, 62],
  [-49.5, 47],
  [-51, 40],
  [-51.5, 35],
];
const ARM_UP_WIDTHS = [7.2, 6, 4.4, 4.8, 2.9, 4.4, 3];

interface Placed {
  back?: boolean;
  /** Its last joint but one holds things */
  hand?: boolean;
  bend?: number;
  fur?: number;
}

export function drawBody(parts: readonly string[], form: string): BodyArt {
  const arms = parts.filter((p) => /left (hand|arm|claw)$/.test(p)).length;
  const fourLegs = parts.some((p) => /left (foreleg|front leg|hind leg)/.test(p));
  const plan = !fourLegs ? 'biped' : arms >= 2 ? 'spyder' : arms === 1 ? 'centaur' : 'beast';
  const r =
    RACES[form.toLowerCase()] ??
    build(plan === 'beast' ? HEADS.beast : plan === 'spyder' ? HEADS.spyder : HEADS.human);

  const art: BodyArt = { shapes: {}, hands: {}, marks: '', rest: [] };
  const move: Move = ([x, y]) => [x * r.width, FLOOR - (FLOOR - y) * r.height];
  const place: Move = ([x, y]) => [150 + x, y];
  const thick = 0.35 + 0.65 * r.girth;

  /** The parts whose names match: "left" as given, "right" mirrored */
  const pair = (
    name: RegExp,
    joints: Point[],
    widths: number[],
    words: Point,
    { back, hand, bend, fur = r.fur }: Placed = {}
  ) => {
    for (const part of parts) {
      if (!name.test(part) || art.shapes[part]) continue;
      const right = part.includes('right');
      const side: Move = (p) => place(right ? mirror(p) : p);
      const at = joints.map(move).map(side);
      art.shapes[part] = {
        d: limb(
          at,
          widths.map((w) => w * thick),
          bend,
          fur
        ),
        at: side([Math.min(move(words)[0], words[0] + 6), move(words)[1]]),
        end: right ? 'start' : 'end',
        back,
      };
      if (hand) art.hands[part] = at[Math.max(0, at.length - 2)];
    }
  };
  const one = (part: string, d: string, words: Point, end: Shape['end'], back?: boolean) => {
    if (parts.includes(part)) art.shapes[part] = { d, at: place(words), end, back };
  };

  /** Where the chin is */
  let chin = move([0, 38])[1] + r.hunch;
  if (plan === 'spyder') {
    const knees = { back: true, bend: 0.3 };
    pair(
      /(left|right) hind leg/,
      [
        [-12, 132],
        [-34, 110],
        [-49, 150],
        [-43, 201],
      ],
      [6.4, 5.4, 3.6, 0.5],
      [-90, 180],
      knees
    );
    pair(
      /(left|right) (foreleg|front leg)/,
      [
        [-20, 120],
        [-53, 89],
        [-74, 138],
        [-80, 190],
      ],
      [7.4, 6.2, 4, 0.5],
      [-88, 146],
      knees
    );
    pair(
      /lower (left|right) (hand|arm|claw)/,
      [
        [-19, 72],
        [-30, 84],
        [-40, 93],
        [-47, 86],
        [-54, 77],
        [-56, 72],
      ],
      [6.2, 5.2, 4, 4.2, 4.2, 2.8],
      [-67, 73],
      { hand: true }
    );
    pair(
      /(left|right) (hand|arm|claw)/,
      [
        [-22, 53],
        [-33, 58],
        [-45, 61],
        [-50, 50],
        [-53, 35],
        [-53.5, 30],
      ],
      [7, 5.8, 4.4, 4.6, 4.4, 3],
      [-70, 36],
      { hand: true }
    );
    one(
      'body',
      warp(
        whole(
          'M0 34L4.4 35C4.6 41 7.6 43.6 13 45.2C19 46.6 22.6 49 22.4 54.5C21 65 16.5 76 12.5 88C30 92 39 107 37 125C34 150 16 165 0 168'
        ),
        place
      ),
      [0, 124],
      'middle'
    );
    art.marks = warp('M0 99L-6 110L0 124L6 110ZM0 128L-5 139L0 153L5 139Z', place);
  } else if (plan === 'centaur' || plan === 'beast') {
    const beast = plan === 'beast';
    const tail = [
      [15, 112],
      [32, 108],
      [46, 120],
      [50, 142],
      [48, 166],
    ] as Point[];
    one('tail', limb(tail.map(place), [3, 5, 6, 5, 0.6]), [62, 138], 'start', true);
    pair(
      /(left|right) wing/,
      [
        [-18, 96],
        [-54, 44],
        [-80, 60],
        [-96, 104],
      ],
      [9, 9, 14, 1],
      [-100, 70],
      { back: true }
    );
    pair(
      /(left|right) hind leg/,
      [
        [-22, 120],
        [-33, 138],
        [-37, 156],
        [-31, 172],
        [-34, 190],
        [-35.5, 198],
      ],
      [13, 11, 6.5, 4.2, 3.4, 4.8],
      [-54, 186],
      { back: true }
    );
    pair(
      /(left|right) (foreleg|front leg)/,
      [
        [-12, 128],
        [-14.5, 146],
        [-14, 164],
        [-13.5, 184],
        [-14.5, 197],
      ],
      [10, 8, 5.4, 3.5, 5],
      [-40, 160]
    );
    const outline = beast
      ? 'M0 62C16 61 27 72 32 92C36 114 30 136 0 150'
      : 'M0 34L4.6 35C4.8 41 7.6 43.6 14 45.4C20.6 46.6 24.6 49.6 24.4 55C23.4 66 20 76 18.4 86C28 92 34 104 33 120C30 140 14 149 0 151';
    one('body', warp(whole(outline), place), [0, 114], 'middle');
    pair(/(left|right) (hand|arm|claw)/, ARM_UP, ARM_UP_WIDTHS, [-68, 44], { hand: true });
    if (beast) chin = 92;
  } else {
    const bushy = form === 'kitsune';
    const tail: Point[] = bushy
      ? [
          [4, 112],
          [26, 134],
          [52, 142],
          [68, 122],
          [62, 92],
        ]
      : form === 'mohnkee'
        ? [
            [4, 112],
            [28, 138],
            [58, 146],
            [76, 124],
            [64, 104],
            [52, 114],
            [58, 124],
          ]
        : [
            [4, 112],
            [24, 142],
            [50, 160],
            [66, 144],
            [60, 118],
            [68, 104],
          ];
    const tailWidths = bushy ? [3, 7, 11, 9, 0.6] : [3.6, 3.4, 3, 2.8, 2.6, 2.4, 1.6];
    one(
      'tail',
      limb(tail.map(move).map(place), tailWidths.slice(0, tail.length), 0.5, bushy ? 0.8 : r.fur),
      [76, 152],
      'start',
      true
    );
    pair(
      /(left|right) wing/,
      [
        [-18, 58],
        [-54, 24],
        [-84, 44],
        [-100, 96],
      ],
      [8, 9, 14, 1],
      [-100, 60],
      { back: true }
    );
    pair(/(left|right) (leg|foot)/, LEG, LEG_WIDTHS, [-36, 170]);
    // Four arms on two legs: one pair up
    if (arms > 1)
      pair(/upper (left|right) (hand|arm|claw)/, ARM_UP, ARM_UP_WIDTHS, [-68, 40], { hand: true });
    // Longer arms hang lower and further out; a big body holds them away
    const out = (r.girth - 1) * 5;
    const arm = ARM.map(([x, y]): Point => {
      const down = (y - ARM[0][1]) * r.reach;
      return [x * (1 + (r.reach - 1) * 0.35) - out * Math.min(1, down / 40), ARM[0][1] + down];
    });
    const hand = arm[arm.length - 2];
    pair(/(left|right) (hand|arm|claw)/, arm, ARM_WIDTHS, [hand[0] - 13, hand[1]], { hand: true });
    const round: Move = ([x, y]) => {
      const low = Math.exp(-(((y - 94) / 26) ** 2));
      return move([x * (0.72 + 0.28 * r.girth + r.belly * 1.5 * low), y + r.belly * 8 * low]);
    };
    const torso = (d: string) => warp(warp(d, round), place);
    one('body', torso(whole(TORSO)), move([0, 90]), 'middle');
  }

  const { head, headSize } = r;
  const wear: Move = ([x, y]) => [150 + x * headSize, chin + y * headSize];
  const up = (d: string) => warp(d, wear);
  if (parts.includes('head')) {
    const behind = [head.behind, head.pairBehind && both(head.pairBehind)].filter(Boolean).join('');
    const outline = whole(head.half);
    const top = Math.min(
      ...[...(outline + (head.front ?? '')).matchAll(/-?[\d.]+ (-?[\d.]+)/g)].map((m) => +m[1])
    );
    art.shapes.head = {
      d: up(outline),
      under: behind ? up(behind) : undefined,
      over: head.front && up(head.front),
      pale: head.pairPale && up(both(head.pairPale)),
      at: [150, wear([0, top])[1] - 8],
      end: 'middle',
    };
  }
  art.rest = parts.filter((p) => !art.shapes[p]);
  return art;
}
