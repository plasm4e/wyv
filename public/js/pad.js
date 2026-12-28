// Physical key positions, so it works on QWERTY, AZERTY, QWERTZ…
const PIANO_KEYS = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU',
  'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];
const PAD_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyA', 'KeyS', 'KeyD', 'KeyF'];
const keyHint = (code) => (code === 'Semicolon' ? ';' : code?.replace(/Key|Digit/, '') ?? '');

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (n) => BLACK.has(n % 12);
const LOWEST = 36;
const HIGHEST = 96;

/** The playing surface. Calls onNote('on' | 'off', note). */
export class Pad {
  constructor(root, onNote) {
    this.root = root;
    this.onNote = onNote;
    this.base = 60; // leftmost piano key
    this.held = new Map(); // pointer id or key code -> note
    this.friendHeld = new Set();

    root.addEventListener('pointerdown', (e) => {
      const n = this.noteAt(e);
      if (n === null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      this.press(e.pointerId, n);
    });
    // Sliding across keys plays them, like a real glissando.
    addEventListener('pointermove', (e) => {
      if (!this.held.has(e.pointerId)) return;
      const n = this.noteAt(e);
      if (n === this.held.get(e.pointerId)) return;
      this.press(e.pointerId, n);
    });
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => this.release(e.pointerId));

    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !this.instrument || e.target.matches('input')) return;
      if (this.instrument.layout === 'keys' && (e.code === 'KeyZ' || e.code === 'KeyX'))
        return this.shift(e.code === 'KeyZ' ? -1 : 1);
      const n = this.noteForKey(e.code);
      if (n !== null) this.press(e.code, n);
    });
    addEventListener('keyup', (e) => this.release(e.code));
    addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => document.hidden && this.releaseAll());

    // Enter/Space or a screen reader on a focused key: a short note.
    root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-n]');
      if (e.detail !== 0 || !el) return;
      this.press('click', Number(el.dataset.n));
      setTimeout(() => this.release('click'), 300);
    });
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    let width = 0;
    new ResizeObserver(() => {
      if (root.clientWidth === width) return;
      width = root.clientWidth;
      if (this.instrument?.layout === 'keys') this.render();
    }).observe(root);
  }

  show(instrument) {
    this.releaseAll();
    this.friendHeld.clear();
    this.instrument = instrument;
    this.render();
  }

  shift(octaves) {
    this.base += octaves * 12;
    this.render();
  }

  noteAt(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-n]');
    return el && this.root.contains(el) ? Number(el.dataset.n) : null;
  }

  noteForKey(code) {
    const keys = this.instrument.layout === 'keys';
    const i = (keys ? PIANO_KEYS : PAD_KEYS).indexOf(code);
    if (i < 0) return null;
    const n = keys ? this.base + i : i;
    return this.instrument.has(n) ? n : null;
  }

  /** `note` null means the finger is down but off the keys. */
  press(source, note) {
    const before = this.held.get(source) ?? null;
    this.held.set(source, note);
    this.settle(before);
    if (note === null) return;
    const others = [...this.held].some(([s, n]) => n === note && s !== source);
    if (others) return; // already sounding under another finger
    this.onNote('on', note);
    this.element(note)?.classList.add('me');
  }

  release(source) {
    if (!this.held.has(source)) return;
    const note = this.held.get(source);
    this.held.delete(source);
    this.settle(note);
  }

  releaseAll() {
    for (const source of [...this.held.keys()]) this.release(source);
  }

  settle(note) {
    if (note === null || [...this.held.values()].includes(note)) return;
    this.onNote('off', note);
    this.element(note)?.classList.remove('me');
  }

  /** Marks what the friend is playing, when both use the same instrument. */
  friend(on, note) {
    this.friendHeld[on ? 'add' : 'delete'](note);
    this.element(note)?.classList.toggle('friend', on);
  }

  clearFriend() {
    for (const n of [...this.friendHeld]) this.friend(false, n);
  }

  element(n) {
    return this.root.querySelector(`[data-n="${n}"]`);
  }

  key(n, label, code) {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.n = n;
    el.setAttribute('aria-label', this.instrument.noteLabel(n));
    if (this.friendHeld.has(n)) el.classList.add('friend');
    el.innerHTML = '<span class="name"></span><kbd></kbd>';
    el.firstChild.textContent = label;
    el.lastChild.textContent = keyHint(code);
    return el;
  }

  render() {
    this.releaseAll();
    this.root.dataset.layout = this.instrument.layout;
    this.root.dataset.instrument = this.instrument.id;
    if (this.instrument.layout === 'keys') this.renderKeys();
    else {
      this.root.style.removeProperty('--whites');
      this.root.replaceChildren(...this.instrument.pads.map((name, n) => this.key(n, name, PAD_KEYS[n])));
    }
    this.onRender?.();
  }

  renderKeys() {
    const whites = Math.min(22, Math.max(8, Math.floor(this.root.clientWidth / 54)));
    const span = Math.floor((whites - 1) / 7) * 12 + [0, 2, 4, 5, 7, 9, 11][(whites - 1) % 7];
    const highestBase = Math.floor((HIGHEST + 12 - span) / 12) * 12;
    this.base = Math.max(LOWEST, Math.min(highestBase, this.base));
    this.canGoDown = this.base > LOWEST;
    this.canGoUp = this.base < highestBase;

    const keys = [];
    let white = 0;
    for (let n = this.base; n <= this.base + span; n++) {
      const black = isBlack(n);
      const el = this.key(n, n % 12 === 0 ? this.instrument.noteLabel(n) : '', PIANO_KEYS[n - this.base]);
      el.classList.add(black ? 'black' : 'white');
      el.style.setProperty('--at', white);
      if (!black) white++;
      keys.push(el);
    }
    this.root.style.setProperty('--whites', white);
    this.root.replaceChildren(...keys);
  }
}
