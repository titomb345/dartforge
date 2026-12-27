/**
 * The heads of the Body panel's drawing, one per race, from the game's race
 * helpfiles. In units of the canvas: chin at 0,0, a human's 27 tall and 20
 * wide, y downwards. Shapes only, no faces: the ears, the hair, a trunk or tusks
 * tell the races apart. `half` outlines are the right side from top to chin, and
 * `pair` ones the left of two; bodyShapes.ts mirrors both.
 */
export interface HeadArt {
  half: string;
  /** Behind the head: ears, long hair */
  pairBehind?: string;
  behind?: string;
  /** In front: hair, beard, trunk */
  front?: string;
  /** Pale, in front of all: tusks, fangs */
  pairPale?: string;
}

const HUMAN = 'M0 -27C7 -27 10.5 -22 10 -15C9.7 -9 6.5 -3 2.5 -.4C1.5 .3 .5 .4 0 .4';

export const HEADS = {
  human: {
    half: HUMAN,
    front:
      'M-10.6 -12C-12.8 -24 -6 -31 1 -30.4C8 -31 12.6 -24 10.6 -12C10 -17 8.6 -20 5.6 -21.6C1 -20 -5 -20 -7.6 -22.4C-9 -19.5 -10 -17 -10.6 -12Z',
  },
  halfling: {
    half: HUMAN,
    front:
      'M-10.8 -12C-14 -15 -13.5 -19 -11.5 -20C-13 -25 -9 -28 -6.5 -27C-5 -32 0 -32 1 -30C5 -33 9 -29 8.5 -26.5C13 -26 13.5 -21 11.5 -19C14 -17 13 -13 10.8 -12C10 -18 7 -21 3 -20.5C-2 -22 -8 -20 -10.8 -12Z',
  },
  elf: {
    half: 'M0 -27C6.6 -27 9.4 -22 8.8 -15C8.2 -8.5 4.6 -2 0 .8',
    pairBehind: 'M-8 -16L-21 -26L-8 -8Z',
    behind:
      'M0 -31C9.6 -31 12 -23 11 -13C10.6 -6 12.4 1 10.4 11C8 8 7 5 6 1L-6 1C-7 5 -8 8 -10.4 11C-12.4 1 -10.6 -6 -11 -13C-12 -23 -9.6 -31 0 -31Z',
  },
  rowan: {
    half: 'M0 -33C8 -33 11 -25 9.6 -16.5C8.4 -9.5 4 -2 0 .6',
    pairBehind: 'M-9 -16L-13 -21L-8.6 -10Z',
  },
  dwarf: {
    half: 'M0 -26C8 -26 11.5 -21 11 -14C10.6 -7 7 -1 0 0',
    pairBehind: 'M-10 -16C-15 -18 -15 -10 -10.4 -9Z',
    front:
      'M-11.4 -14C-13.6 -25 -7 -30.4 0 -30C7 -30.4 13.6 -25 11.4 -14C10 -18.6 7 -20.6 0 -20.4C-7 -20.6 -10 -18.6 -11.4 -14ZM-11.2 -13C-13 0 -9 10 -4 18L0 22L4 18C9 10 13 0 11.2 -13C8.6 -8.4 5.4 -7.6 3.6 -7.4C2 -9 -2 -9 -3.6 -7.4C-5.4 -7.6 -8.6 -8.4 -11.2 -13Z',
  },
  gnome: {
    half: 'M0 -26C7.6 -26 10.6 -21 10 -14C9.6 -8 6 -2 0 .4',
    pairBehind: 'M-9.4 -16L-19 -22C-18 -14 -14 -9.5 -9 -8Z',
    front:
      'M-10.4 -14L-14 -22L-9.4 -21.4L-11 -29L-5 -26.6L-2 -34L1.6 -27.6L8 -31.6L8 -24.6L14 -24L10.4 -14C8.6 -19 5 -21 0 -20.6C-5 -21 -8.6 -19 -10.4 -14Z',
  },
  mohnkee: {
    half: 'M0 -26C7.4 -26 11 -21.5 10.6 -15C10 -10 8.4 -8.4 7.6 -5C6.6 -.6 3 .8 0 .8',
    pairBehind: 'M-9.4 -19C-17 -23.4 -19.4 -12 -9.8 -9.6Z',
    front:
      'M-10.8 -15C-12.6 -24 -7 -28 -4 -27.4L-3.2 -32L-.4 -28.6L2.6 -33L3.8 -27.4C8 -28 12.6 -24 10.8 -15C9 -20 6 -21.2 0 -18.4C-6 -21.2 -9 -20 -10.8 -15Z',
  },
  catfolk: {
    half: 'M0 -25C4 -25.5 8 -24 10 -19C11 -15 14 -11 13 -7.4L10 -7.6L9.6 -3.6L6 -3.6C4 0 2 1.2 0 1.2',
    pairBehind: 'M-10.4 -15L-13 -30L-2.5 -24Z',
  },
  kitsune: {
    half: 'M0 -23C5 -23 9 -20 10.5 -14L14.5 -7L9 -7.5C6.5 -4 3.5 0 1.5 4C.8 5.2 .4 5.2 0 5.2',
    pairBehind: 'M-9.8 -14L-12.5 -33L-2 -22Z',
  },
  orc: {
    half: 'M0 -24C7 -24 10 -20.5 10 -15C10.4 -11 12.4 -7.5 11 -3.5C9 1 4 2.2 0 2.2',
    pairBehind: 'M-9.4 -16L-19 -20L-9.6 -8.5Z',
    front: 'M-3 -23C-4.5 -31 0 -36 6 -36.5C3.5 -33 4 -28 3 -23C1.5 -23.8 -1.5 -23.8 -3 -23Z',
    pairPale: 'M-6.2 -2.4L-6.8 -9L-3.6 -2.8Z',
  },
  ogre: {
    half: 'M0 -21C6 -21 9 -18 9.4 -13C10.4 -9 13.6 -6 12.6 -1C11 4.5 5 5.5 0 5.5',
    pairBehind: 'M-9 -13L-15.5 -14.5L-9.8 -6.5Z',
    pairPale: 'M-8 .6L-9.4 -7.5L-4.6 0Z',
  },
  troll: {
    half: 'M0 -28C6.6 -28 9 -23 8.6 -16C8.4 -10 9.4 -6 7.6 -2C5.6 2 2 2.6 0 2.6',
    pairBehind: 'M-8 -17L-26 -25L-20 -17L-8.4 -7Z',
    behind:
      'M0 -31.5C9 -31.5 12 -23 11 -12L13 8L9 4L8 13L4.5 7L-4.5 7L-8 13L-9 4L-13 8L-11 -12C-12 -23 -9 -31.5 0 -31.5Z',
    pairPale: 'M-6.4 -1L-6.6 -5.6L-4.4 -1.2Z',
  },
  braman: {
    half: 'M0 -27.5C4 -30 9 -27 10.4 -21C11.6 -15 9.6 -9.5 7 -5.5C5 -2 2 -1 0 -1',
    pairBehind:
      'M-8 -23C-18 -33 -31 -25 -29.5 -11C-28.5 -6 -29.5 -2 -25 4C-21 8 -15.5 5 -13 0C-11.5 -3.5 -9.5 -6 -8 -8Z',
    front:
      'M-4.6 -14C-5.4 -3 -4.8 6 -5.8 15C-6.8 23 -3 27.5 2 26C5.4 24.8 4.6 20.8 1.8 21C-.4 21.2 -.8 18 -.2 15C1.6 7 4.8 -2 4.6 -14C2 -16.5 -2 -16.5 -4.6 -14Z',
    pairPale: 'M-7 -5C-10.5 0 -11.5 6 -9 11C-8.6 6.5 -7 3 -5 .5Z',
  },
  sasquatch: {
    half: 'M0 -33L2 -29.5L5 -30.5L6.5 -26L10 -25L9.6 -20L13 -16.5L10.8 -13L13.6 -8L10 -6L10.4 0L6 -.5L4 5L0 2',
  },
  spyder: {
    half: 'M0 -28C7 -28.5 11.5 -23 11 -16C10.5 -9.5 7 -5 4 -4C2.5 -3.5 1 -3.6 0 -3.6',
    pairPale: 'M-4.6 -5C-6.6 -1 -5.6 4 -2.4 6.5C-3 3 -2 -1 -1 -4Z',
  },
  beast: {
    half: 'M0 -24C7 -24.5 12.5 -19.5 12.4 -13C12 -8.5 8.5 -7 7 -3.5C6.5 3 3 5 0 5',
    pairBehind: 'M-11 -16C-17.5 -21 -13 -31 -5 -24Z',
  },
} satisfies Record<string, HeadArt>;
