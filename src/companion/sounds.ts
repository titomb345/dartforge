/**
 * The sounds of the computer, on the phone. The computer says when it plays
 * one; this plays the same file here. A browser keeps a page silent until it
 * is tapped once, so the first tap or key anywhere starts the audio, and the
 * speaker on the bar lights up once it can play.
 */

import { stored, store } from './storage';

interface Sound {
  buffer: AudioBuffer;
  gain: number;
}

export type SoundState = 'none' | 'off' | 'waiting' | 'on';
export const SOUND_WORDS: Record<SoundState, string> = {
  none: 'This browser plays no sounds',
  off: 'Sounds off',
  waiting: 'Tap to start sounds',
  on: 'Sounds on',
};

/** How much louder a sound can go before it distorts. The chimes are recorded
 *  very quietly: fine from a computer's speakers, not heard from a phone's.
 *  (The phone's own volume still decides how loud that is.) */
function fullVolume(buffer: AudioBuffer): number {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  }
  return peak > 0 ? Math.min(20, Math.max(1, 0.9 / peak)) : 1;
}

class Sounds {
  private on = stored('df-sound') !== '0';
  private audio: AudioContext | null = null;
  private ready = new Map<string, Sound>();
  private names: string[] = [];
  /** What waits for a file that is on its way */
  private loads = new Map<string, (() => void)[]>();
  private rev: number | null = null;
  private lastAt = new Map<string, number>();
  private listeners = new Set<() => void>();

  constructor() {
    const Context =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    try {
      if (Context) this.audio = new Context();
    } catch {
      // A browser that plays nothing
    }
    if (!this.audio) return;
    this.audio.onstatechange = this.changed;
    for (const event of ['touchend', 'click', 'keydown']) {
      document.addEventListener(
        event,
        (e) => {
          // (The speaker starts the audio itself, so that this tap doesn't also mute)
          if (!(e.target instanceof Element && e.target.closest('#sound-btn'))) this.start();
        },
        { capture: true, passive: true }
      );
    }
    // A phone call or the lock screen stops the audio; pick it up again
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.start();
    });
  }

  private running = () => this.audio?.state === 'running';
  private changed = () => this.listeners.forEach((listener) => listener());

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  state = (): SoundState =>
    !this.audio ? 'none' : !this.on ? 'off' : this.running() ? 'on' : 'waiting';

  private start(then?: () => void) {
    if (!this.audio || !this.on) return;
    if (this.running()) {
      then?.();
      return;
    }
    try {
      this.audio.resume().then(then, () => {});
    } catch {
      // Not allowed yet
    }
  }

  private fetch(name: string, done?: () => void) {
    const { audio, rev } = this;
    if (!audio) return;
    const under = this.loads.get(name);
    if (under) {
      if (done) under.push(done);
      return;
    }
    const waiting = done ? [done] : [];
    this.loads.set(name, waiting);
    const finish = (buffer: AudioBuffer | null) => {
      if (this.loads.get(name) === waiting) this.loads.delete(name);
      if (!buffer || rev !== this.rev) return;
      this.ready.set(name, { buffer, gain: fullVolume(buffer) });
      waiting.forEach((then) => then());
    };
    // (Told which one it is of, the browser may keep it for the next time)
    fetch(`/sound/${encodeURIComponent(name)}?rev=${rev}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((bytes) => audio.decodeAudioData(bytes, finish, () => finish(null)))
      .catch(() => finish(null));
  }

  /** The computer's list of sounds. A new `rev` means a file may have changed */
  load(data: { names?: string[]; rev?: number } | null) {
    if (!Array.isArray(data?.names)) return;
    if (data.rev !== this.rev) {
      this.rev = data.rev ?? null;
      this.ready.clear();
      this.loads.clear();
    }
    this.names = data.names;
    for (const name of data.names) if (!this.ready.has(name)) this.fetch(name);
  }

  play(name: string | undefined) {
    // Not kept for later while the audio is stopped: a late alert is a wrong one
    if (!this.on || !name || !this.audio || !this.running()) return;
    const now = Date.now();
    const sound = this.ready.get(name);
    if (!sound) {
      this.fetch(name, () => {
        if (Date.now() - now < 2000) this.play(name);
      });
      return;
    }
    // A page waking up gets its missed messages at once: one sound, not ten
    if (now - (this.lastAt.get(name) ?? 0) < 80) return;
    this.lastAt.set(name, now);
    const source = this.audio.createBufferSource();
    source.buffer = sound.buffer;
    const volume = this.audio.createGain();
    volume.gain.value = sound.gain;
    source.connect(volume);
    volume.connect(this.audio.destination);
    source.start();
  }

  /** The sounds a trigger can play */
  all = () => this.names;

  /** The speaker on the bar */
  toggle() {
    if (!this.on || this.running()) {
      this.on = !this.on;
      store('df-sound', this.on ? '1' : '0');
    }
    // Turned on: play one, so you hear that it works and how loud it is
    this.start(() => this.play(this.names[0]));
    this.changed();
  }
}

export const sounds = new Sounds();
