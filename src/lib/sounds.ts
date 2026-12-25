/** The two sounds DartForge comes with. Scripts and triggers call them by these ids */
export const CHIMES = { chime1: 'Drop', chime2: 'Two keys' } as const;
export type Chime = keyof typeof CHIMES;
export const SOUND_FILES = ['wav', 'mp3', 'ogg', 'webm'];

/** What a sound is called: its own name, or the file the player put in place of a chime */
export function soundTitle(name: string, files: Partial<Record<Chime, string | null>> = {}) {
  if (!(name in CHIMES)) return name;
  const file = files[name as Chime];
  return file ? file.replace(/\.[^.]*$/, '') : CHIMES[name as Chime];
}
