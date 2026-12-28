import { EMOJIS, ROOM_CODE } from './public/js/protocol.js';

const SEATS = 2;
const BURST = 200; // messages a client may send at once…
const PER_SECOND = 100; // …and how fast that allowance refills

const CLIENT_ID = /^[\w-]{8,64}$/;
const INSTRUMENT = /^[a-z]{1,16}$/;
const EMOJI_SET = new Set(EMOJIS);

/** Returns a clean copy of a message that may be relayed, or null. */
export function sanitize(m) {
  const timed = Number.isFinite(m.t);
  switch (m.type) {
    case 'on':
    case 'off':
      return timed && INSTRUMENT.test(m.i) && Number.isInteger(m.n) && m.n >= 0 && m.n <= 127
        ? { type: m.type, i: m.i, n: m.n, t: m.t }
        : null;
    case 'emoji':
      return EMOJI_SET.has(m.e) ? { type: 'emoji', e: m.e } : null;
    case 'instrument':
      return INSTRUMENT.test(m.i) ? { type: 'instrument', i: m.i } : null;
    default:
      return null;
  }
}

/** In-memory rooms of two. Nothing that is played is ever stored. */
export class Rooms {
  rooms = new Map(); // code -> Set<ws>

  handle(ws, text) {
    if (!this.#allow(ws)) return ws.close(1008, 'Too many messages');
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (m.type === 'join') return this.#join(ws, m);
    if (!ws.room) return;
    if (m.type === 'leave') {
      this.leave(ws);
      return ws.close(1000);
    }

    const clean = sanitize(m);
    if (!clean) return;
    if (clean.type === 'instrument') ws.instrument = clean.i;
    this.#toPeer(ws, clean);
  }

  leave(ws) {
    const members = this.rooms.get(ws.room);
    if (!members?.delete(ws)) return;
    if (members.size === 0) this.rooms.delete(ws.room);
    for (const peer of members) send(peer, { type: 'peer', present: false });
  }

  #join(ws, { room, client }) {
    if (ws.room) return;
    if (!ROOM_CODE.test(room) || !CLIENT_ID.test(client)) return ws.close(1008, 'Bad join');

    // The same page reconnecting takes its own seat back.
    for (const old of this.rooms.get(room) ?? []) {
      if (old.client === client) {
        this.leave(old);
        old.close(4001, 'Replaced');
      }
    }

    const members = this.rooms.get(room) ?? new Set();
    if (members.size >= SEATS) {
      send(ws, { type: 'full' });
      return ws.close(4000, 'Room full');
    }
    const [peer] = members;
    members.add(ws);
    this.rooms.set(room, members);
    ws.room = room;
    ws.client = client;

    send(ws, { type: 'joined' });
    if (peer) {
      send(ws, { type: 'peer', present: true, i: peer.instrument });
      send(peer, { type: 'peer', present: true });
    }
  }

  #toPeer(ws, message) {
    for (const peer of this.rooms.get(ws.room) ?? []) if (peer !== ws) send(peer, message);
  }

  #allow(ws) {
    const now = Date.now();
    const refill = ((now - (ws.lastSeen ?? now)) / 1000) * PER_SECOND;
    ws.tokens = Math.min(BURST, (ws.tokens ?? BURST) + refill) - 1;
    ws.lastSeen = now;
    return ws.tokens >= 0;
  }
}

function send(ws, message) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
}
