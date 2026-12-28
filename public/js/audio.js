import { instrumentById, warmUp } from './instruments.js';

const MAX_HOLD = 20; // seconds, in case a note-off never arrives

/** One player's sound: their voices, and an analyser for their waveform. */
class Player {
  constructor(ctx, master) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.out.connect(this.analyser).connect(master);
    this.voices = new Map();
  }

  on(id, note, delayMs = 0) {
    this.off(id, note, delayMs);
    const when = this.ctx.currentTime + delayMs / 1000;
    const stop = instrumentById(id).play(this.ctx, this.out, note, when);
    const key = `${id}:${note}`;
    const timer = setTimeout(() => this.off(id, note), MAX_HOLD * 1000);
    this.voices.set(key, { stop, timer });
  }

  off(id, note, delayMs = 0) {
    const key = `${id}:${note}`;
    const voice = this.voices.get(key);
    if (!voice) return;
    this.voices.delete(key);
    clearTimeout(voice.timer);
    voice.stop(this.ctx.currentTime + delayMs / 1000);
  }

  silence() {
    for (const key of [...this.voices.keys()]) {
      const [id, note] = key.split(':');
      this.off(id, Number(note));
    }
  }
}

/** Must be called from a tap or click: browsers keep audio off until then. */
export function createAudio() {
  // Lets iPhones play even with the ring/silent switch on silent.
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  const master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(limiter).connect(ctx.destination);

  const wake = () => ctx.state !== 'running' && ctx.resume().catch(() => {});
  wake();
  addEventListener('pointerdown', wake, true);
  addEventListener('keydown', wake, true);
  document.addEventListener('visibilitychange', () => document.hidden || wake());
  warmUp(ctx);
  return { ctx, me: new Player(ctx, master), friend: new Player(ctx, master) };
}
