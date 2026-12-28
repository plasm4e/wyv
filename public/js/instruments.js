/**
 * Every instrument lives here. To add one, append an entry to INSTRUMENTS:
 *
 *   id      lowercase letters, sent over the wire
 *   layout  'keys' (piano keyboard, notes are MIDI numbers) or
 *           'pads' (grid, notes are indexes into `pads`)
 *   play    (ctx, out, note, when) => stop(when)
 *
 * All sounds are synthesised, so there are no samples to download.
 */

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (midi) => NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const oneShot = () => {};

// ---------- building blocks ----------

function gain(ctx, out, value = 1) {
  const node = ctx.createGain();
  node.gain.value = value;
  node.connect(out);
  return node;
}

function filter(ctx, out, type, frequency, Q = 0.7) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = Q;
  node.connect(out);
  return node;
}

/** Gain that jumps to `peak` and dies away over `decay` seconds. */
function hit(ctx, out, when, peak, decay) {
  const node = gain(ctx, out, 0);
  node.gain.setValueAtTime(0, when);
  node.gain.linearRampToValueAtTime(peak, when + 0.002);
  node.gain.exponentialRampToValueAtTime(0.0001, when + decay);
  return node;
}

function osc(ctx, out, type, frequency, when, duration, detune = 0) {
  const node = ctx.createOscillator();
  node.type = type;
  node.frequency.setValueAtTime(frequency, when);
  node.detune.value = detune;
  node.connect(out);
  node.start(when);
  if (duration) node.stop(when + duration);
  return node;
}

const noiseCache = new WeakMap();
function noise(ctx, out, when, duration) {
  let buffer = noiseCache.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buffer);
  }
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  node.loop = true;
  node.connect(out);
  node.start(when);
  node.stop(when + duration);
  return node;
}

/** Sound that lasts while held. `build(out)` returns its oscillators. */
function held(ctx, out, when, level, release, build) {
  const amp = gain(ctx, out, 0);
  amp.gain.setValueAtTime(0, when);
  amp.gain.linearRampToValueAtTime(level, when + 0.01);
  const off = gain(ctx, amp, 1); // separate node, so release never fights the attack
  const sources = build(off);
  return (at) => {
    off.gain.setTargetAtTime(0, at, release / 4);
    for (const s of sources) s.stop(at + release * 2);
  };
}

// ---------- piano ----------

const PIANO_LOW = 24;
const PIANO_STEP = 3; // one rendered string per 3 semitones, pitched in between
const pianoCache = new WeakMap();

function renderString(ctx, midi) {
  const rate = ctx.sampleRate;
  const f0 = hz(midi);
  const seconds = Math.min(5, Math.max(1.2, 6 - (midi - 24) * 0.065));
  const buffer = ctx.createBuffer(1, Math.floor(rate * seconds), rate);
  const data = buffer.getChannelData(0);
  const inharmonicity = 0.0002 * 2 ** ((midi - 48) / 18);
  for (let k = 1; k <= 14; k++) {
    const f = f0 * k * Math.sqrt(1 + inharmonicity * k * k);
    if (f > rate * 0.4) break;
    // Hammer strikes near 1/8 of the string, which softens every 8th partial.
    const level = (Math.abs(Math.sin((Math.PI * k) / 8.3)) / k ** 1.15) * Math.exp(-f / 5500);
    const decay = (5.5 / seconds) * (0.8 + k * 0.32);
    // Two slightly detuned strings, computed with a cheap sine recurrence.
    for (const cents of [-0.7, 0.7]) {
      const w = (2 * Math.PI * f * 2 ** (cents / 1200)) / rate;
      const c = 2 * Math.cos(w);
      const damp = Math.exp(-decay / rate);
      let a = 0;
      let b = Math.sin(w);
      let env = level;
      for (let i = 0; i < data.length; i++) {
        data[i] += a * env;
        const next = c * b - a;
        a = b;
        b = next;
        env *= damp;
      }
    }
  }
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const fade = Math.floor(rate * 0.1);
  for (let i = 0; i < data.length; i++) {
    const attack = Math.min(1, i / (rate * 0.002));
    data[i] *= (attack * Math.min(1, (data.length - i) / fade)) / peak;
  }
  return buffer;
}

function pianoString(ctx, midi) {
  let strings = pianoCache.get(ctx);
  if (!strings) pianoCache.set(ctx, (strings = new Map()));
  const root = PIANO_LOW + Math.round((midi - PIANO_LOW) / PIANO_STEP) * PIANO_STEP;
  if (!strings.has(root)) strings.set(root, renderString(ctx, root));
  return { buffer: strings.get(root), rate: 2 ** ((midi - root) / 12) };
}

/** Renders the strings in small slices so the first notes don't stutter. */
export function warmUp(ctx) {
  const roots = [];
  for (let m = 36; m <= 96; m += PIANO_STEP) roots.push(m);
  roots.sort((a, b) => Math.abs(a - 66) - Math.abs(b - 66));
  const next = () => {
    if (!roots.length) return;
    pianoString(ctx, roots.shift());
    setTimeout(next);
  };
  next();
}

function playPiano(ctx, out, midi, when) {
  const { buffer, rate } = pianoString(ctx, midi);
  const amp = gain(ctx, out, 0.5);
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  node.playbackRate.value = rate;
  node.connect(amp);
  node.start(when);
  return (at) => {
    amp.gain.setTargetAtTime(0, at, 0.09);
    node.stop(at + 0.7);
  };
}

// ---------- drums ----------

const openHats = new WeakMap(); // out -> gain of the ringing open hat

function hat(ctx, out, when, decay) {
  openHats.get(out)?.gain.setTargetAtTime(0, when, 0.01); // a new hat chokes the open one
  const choke = gain(ctx, out, 1);
  openHats.set(out, choke);
  const amp = hit(ctx, choke, when, 0.4, decay);
  const high = filter(ctx, amp, 'highpass', 7000);
  noise(ctx, high, when, decay);
  const metal = gain(ctx, high, 0.12);
  for (const f of [2470, 3690, 4170, 5230, 6410, 8210]) osc(ctx, metal, 'square', f, when, decay);
}

function tom(ctx, out, when, f) {
  const o = osc(ctx, hit(ctx, out, when, 0.8, 0.45), 'sine', f * 1.6, when, 0.5);
  o.frequency.exponentialRampToValueAtTime(f, when + 0.08);
}

const DRUMS = [
  { name: 'Kick', play(ctx, out, when) {
    const o = osc(ctx, hit(ctx, out, when, 1, 0.45), 'sine', 160, when, 0.5);
    o.frequency.exponentialRampToValueAtTime(48, when + 0.09);
    noise(ctx, filter(ctx, hit(ctx, out, when, 0.25, 0.02), 'lowpass', 3000), when, 0.03);
  } },
  { name: 'Snare', play(ctx, out, when) {
    noise(ctx, filter(ctx, hit(ctx, out, when, 0.6, 0.2), 'highpass', 1400), when, 0.22);
    const o = osc(ctx, hit(ctx, out, when, 0.5, 0.12), 'triangle', 260, when, 0.15);
    o.frequency.exponentialRampToValueAtTime(170, when + 0.05);
  } },
  { name: 'Hi-hat', play: (ctx, out, when) => hat(ctx, out, when, 0.07) },
  { name: 'Open hat', play: (ctx, out, when) => hat(ctx, out, when, 0.5) },
  { name: 'Clap', play(ctx, out, when) {
    const band = filter(ctx, gain(ctx, out, 1.6), 'bandpass', 1500, 1.2);
    for (const [t, d] of [[0, 0.02], [0.011, 0.02], [0.022, 0.18]])
      noise(ctx, hit(ctx, band, when + t, 0.7, d), when + t, d);
  } },
  { name: 'Low tom', play: (ctx, out, when) => tom(ctx, out, when, 85) },
  { name: 'High tom', play: (ctx, out, when) => tom(ctx, out, when, 150) },
  { name: 'Crash', play(ctx, out, when) {
    noise(ctx, filter(ctx, hit(ctx, out, when, 0.45, 1.6), 'highpass', 4500), when, 1.6);
    noise(ctx, filter(ctx, hit(ctx, out, when, 0.3, 0.5), 'bandpass', 3200, 0.8), when, 0.5);
  } },
];

// ---------- electro (everything in A minor, so any combination fits) ----------

const bass = (midi) => (ctx, out, when) =>
  held(ctx, out, when, 0.55, 0.15, (o) => {
    const low = filter(ctx, o, 'lowpass', 900, 6);
    low.frequency.setValueAtTime(900, when);
    low.frequency.exponentialRampToValueAtTime(220, when + 0.25);
    return [osc(ctx, low, 'sawtooth', hz(midi), when), osc(ctx, o, 'sine', hz(midi), when)];
  });

const chord = (...notes) => (ctx, out, when) =>
  held(ctx, out, when, 0.13, 0.4, (o) => {
    const low = filter(ctx, o, 'lowpass', 3500, 1);
    low.frequency.setValueAtTime(4500, when);
    low.frequency.exponentialRampToValueAtTime(1300, when + 0.6);
    return notes.flatMap((n) => [-9, 9].map((d) => osc(ctx, low, 'sawtooth', hz(n), when, 0, d)));
  });

const ELECTRO = [
  { name: 'Bass A', play: bass(33) },
  { name: 'Bass F', play: bass(29) },
  { name: 'Bass G', play: bass(31) },
  { name: 'Wobble', play: (ctx, out, when) =>
    held(ctx, out, when, 0.4, 0.15, (o) => {
      const low = filter(ctx, o, 'lowpass', 700, 9);
      const lfo = osc(ctx, gain(ctx, low.frequency, 550), 'sine', 6, when);
      return [osc(ctx, low, 'sawtooth', hz(33), when, 0, -8), osc(ctx, low, 'square', hz(33), when, 0, 8), lfo];
    }) },
  { name: 'Chord Am', play: chord(57, 60, 64, 69) },
  { name: 'Chord F', play: chord(53, 57, 60, 65) },
  { name: 'Chord G', play: chord(55, 59, 62, 67) },
  { name: 'Arp', play: (ctx, out, when) =>
    held(ctx, out, when, 0.3, 0.1, (o) => {
      const node = osc(ctx, filter(ctx, o, 'lowpass', 2600, 4), 'square', hz(69), when);
      const steps = [69, 72, 76, 81, 76, 72];
      // Long enough for the longest hold the app allows (20 s).
      for (let i = 1; i < 180; i++) node.frequency.setValueAtTime(hz(steps[i % 6]), when + i * 0.115);
      return [node];
    }) },
  { name: 'Laser', play(ctx, out, when) {
    const o = osc(ctx, hit(ctx, out, when, 0.3, 0.35), 'sawtooth', 2800, when, 0.36);
    o.frequency.exponentialRampToValueAtTime(90, when + 0.3);
  } },
  { name: 'Zap', play(ctx, out, when) {
    const o = osc(ctx, hit(ctx, out, when, 0.35, 0.25), 'square', 180, when, 0.26);
    o.frequency.exponentialRampToValueAtTime(1900, when + 0.07);
    o.frequency.exponentialRampToValueAtTime(110, when + 0.24);
  } },
  { name: 'Riser', play: (ctx, out, when) =>
    held(ctx, out, when, 0.3, 0.15, (o) => {
      const band = filter(ctx, o, 'bandpass', 300, 3);
      band.frequency.setValueAtTime(300, when);
      band.frequency.exponentialRampToValueAtTime(7000, when + 3);
      const saw = osc(ctx, gain(ctx, o, 0.25), 'sawtooth', 110, when);
      saw.frequency.exponentialRampToValueAtTime(880, when + 3);
      return [noise(ctx, band, when, 25), saw];
    }) },
  { name: 'Boom', play(ctx, out, when) {
    const o = osc(ctx, hit(ctx, out, when, 0.95, 1.5), 'sine', 130, when, 1.5);
    o.frequency.exponentialRampToValueAtTime(33, when + 0.5);
  } },
];

const pads = (id, label, icon, list) => ({
  id,
  label,
  icon,
  layout: 'pads',
  pads: list.map((p) => p.name),
  has: (n) => n < list.length,
  noteLabel: (n) => list[n].name,
  position: (n) => (n + 0.5) / list.length,
  play: (ctx, out, n, when) => list[n].play(ctx, out, when) ?? oneShot,
});

export const INSTRUMENTS = [
  {
    id: 'piano',
    label: 'Piano',
    icon: '🎹',
    layout: 'keys',
    has: (n) => n >= 24 && n <= 108,
    noteLabel: noteName,
    position: (n) => (n - 40) / 52, // where it appears across the stage, 0–1
    play: playPiano,
  },
  pads('drums', 'Drums', '🥁', DRUMS),
  pads('electro', 'Electro', '⚡', ELECTRO),
];

export const instrumentById = (id) => INSTRUMENTS.find((i) => i.id === id);
