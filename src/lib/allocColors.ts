import type { AllocSlot, MagicSlot } from '../types/alloc';

export interface SlotLook {
  name: string;
  /** Behind the names and numbers, dark */
  fill: string;
  /** The same color, for a thin strip */
  strip: string;
}

/** Far apart on purpose: two parts side by side must never look alike */
export const COMBAT_LOOK: Record<AllocSlot, SlotLook> = {
  bonus: { name: 'Bonus', fill: '#4d1f1d', strip: '#ae3b36' },
  daring: { name: 'Daring', fill: '#553445', strip: '#c26f9a' },
  speed: { name: 'Speed', fill: '#4b3c11', strip: '#a88218' },
  aiming: { name: 'Aim', fill: '#174432', strip: '#25966a' },
  parry: { name: 'Parry', fill: '#1f3f5b', strip: '#3989cf' },
  control: { name: 'Control', fill: '#2f2849', strip: '#6151a2' },
};

export const MAGIC_LOOK: Record<MagicSlot, SlotLook> = {
  air: { name: 'Air', fill: '#2c4342', strip: '#5b9592' },
  fire: { name: 'Fire', fill: '#4d231b', strip: '#ae4431' },
  water: { name: 'Water', fill: '#1f3f5b', strip: '#3989cf' },
  earth: { name: 'Earth', fill: '#3b4114', strip: '#80901f' },
};
