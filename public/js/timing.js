/**
 * Network delay varies from message to message, which would smear the rhythm.
 * Each note carries the time it was played on the sender's clock; we play it
 * at that time plus the fastest recent delivery plus a small cushion, so the
 * spacing between notes is what the other person actually played.
 */
export class RhythmKeeper {
  constructor({ cushion = 30, window = 24 } = {}) {
    this.cushion = cushion;
    this.window = window;
    this.reset();
  }

  reset() {
    this.offsets = [];
    this.last = -Infinity;
  }

  /** Milliseconds to wait before playing a note sent at `sent`, received at `now`. */
  delay(sent, now) {
    this.offsets.push(now - sent);
    if (this.offsets.length > this.window) this.offsets.shift();
    const due = sent + Math.min(...this.offsets) + this.cushion;
    this.last = Math.max(now, due, this.last); // never reorder on/off
    return this.last - now;
  }
}
