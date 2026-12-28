const RISE = 2600; // ms a note stays on stage
const FONT = '700 15px ui-rounded, "SF Pro Rounded", system-ui, sans-serif';

/** Draws both waveforms, with the notes rising out of them. */
export class Stage {
  constructor(canvas, audio) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.notes = [];
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const css = getComputedStyle(document.documentElement);
    // `line` is the resting height of each waveform, as a share of the stage.
    this.lanes = {
      friend: { analyser: audio.friend.analyser, color: css.getPropertyValue('--friend').trim(), line: 0.44 },
      me: { analyser: audio.me.analyser, color: css.getPropertyValue('--me').trim(), line: 0.82 },
    };
    this.samples = new Float32Array(audio.me.analyser.fftSize);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    const frame = (now) => {
      this.draw(now);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  note(who, instrument, n) {
    const born = performance.now();
    const text = instrument.noteLabel(n);
    this.g.font = FONT;
    const half = this.g.measureText(text).width / 2 + 11;
    const right = this.w - half - 8;
    let x = Math.min(right, Math.max(half + 8, instrument.position(n) * this.w));
    // Notes of a chord sit side by side instead of covering each other.
    const chord = this.notes.filter((o) => o.who === who && born - o.born < 350).sort((a, b) => a.x - b.x);
    let free = x;
    for (const o of chord) if (Math.abs(o.x - free) < o.half + half + 3) free = o.x + o.half + half + 3;
    if (free <= right) x = free;
    this.notes.push({ who, text, half, x, born });
    if (this.notes.length > 80) this.notes.shift();
  }

  draw(now) {
    const { g, w, h } = this;
    g.clearRect(0, 0, w, h);
    this.wave(this.lanes.friend);
    this.wave(this.lanes.me);

    this.notes = this.notes.filter((n) => now - n.born < RISE);
    g.font = FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const n of this.notes) {
      const age = Math.max(0, now - n.born) / RISE;
      const lane = this.lanes[n.who];
      const { x, half } = n;
      const climb = this.calm ? 0 : (1 - (1 - age) ** 2) * h * 0.36;
      const y = Math.max(16, lane.line * h - 24 - climb);
      g.globalAlpha = Math.min(1, (1 - age) * 1.8);
      g.fillStyle = lane.color;
      g.beginPath();
      g.roundRect(x - half, y - 14, half * 2, 28, 14);
      g.fill();
      g.fillStyle = '#1b1426';
      g.fillText(n.text, x, y + 1);
    }
    g.globalAlpha = 1;
  }

  wave({ analyser, color, line }) {
    const { g, w, h, samples } = this;
    analyser.getFloatTimeDomainData(samples);
    // Start at a rising zero crossing so held notes stand still.
    let start = 0;
    while (start < 1000 && !(samples[start] <= 0 && samples[start + 1] > 0)) start++;
    if (start === 1000) start = 0;
    const y = line * h;
    g.beginPath();
    for (let i = 0; i <= 160; i++) {
      const p = i / 160;
      const v = Math.tanh(samples[start + Math.floor(p * 1000)] * 2.2);
      g.lineTo(p * w, y - v * h * 0.17 * Math.sin(Math.PI * p) ** 0.6);
    }
    g.strokeStyle = color;
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.stroke();
  }
}

export function floatEmoji(layer, emoji, who) {
  const el = document.createElement('span');
  el.className = 'float';
  el.textContent = emoji;
  // Yours rise on the right, your friend's on the left, like a chat.
  el.style.left = `${(who === 'me' ? 58 : 8) + Math.random() * 30}%`;
  el.style.setProperty('--sway', `${Math.random() * 60 - 30}px`);
  el.addEventListener('animationend', () => el.remove());
  layer.append(el);
  if (layer.childElementCount > 40) layer.firstElementChild.remove();
}
