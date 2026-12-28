import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { ROOM_CODE, newRoomCode } from '../public/js/protocol.js';
import { createServer } from '../server.js';

let app, port;
before(async () => {
  app = createServer();
  app.server.listen(0);
  await once(app.server, 'listening');
  port = app.server.address().port;
});
after(() => {
  for (const ws of app.wss.clients) ws.terminate();
  app.server.close();
});

let ids = 0;
async function join(room, client = `client-${ids++}-xx`) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const inbox = [];
  const waiting = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    waiting.length ? waiting.shift()(m) : inbox.push(m);
  });
  await once(ws, 'open');
  const self = {
    ws,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    next: () => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise((r) => waiting.push(r))),
  };
  self.send({ type: 'join', room, client });
  return self;
}

async function pair() {
  const room = newRoomCode();
  const a = await join(room);
  assert.equal((await a.next()).type, 'joined');
  const b = await join(room);
  assert.equal((await b.next()).type, 'joined');
  assert.equal((await a.next()).present, true);
  assert.equal((await b.next()).present, true);
  return { room, a, b };
}

test('relays notes and emojis to the other person only, dropping junk', async () => {
  const { a, b } = await pair();
  a.send('not json');
  a.send('null');
  a.send({ type: 'on', i: 'piano', n: 999, t: 1 });
  a.send({ type: 'on', i: '<b>', n: 60, t: 1 });
  a.send({ type: 'emoji', e: 'any text' });
  a.send({ type: 'on', i: 'piano', n: 60, t: 5, extra: 'x' });
  assert.deepEqual(await b.next(), { type: 'on', i: 'piano', n: 60, t: 5 });
  b.send({ type: 'emoji', e: '🔥' });
  assert.deepEqual(await a.next(), { type: 'emoji', e: '🔥' }); // and no echo of its own note
});

test('a third person is refused, and can enter once a seat frees up', async () => {
  const { room, a, b } = await pair();
  const c = await join(room);
  assert.equal((await c.next()).type, 'full');
  b.ws.close();
  assert.deepEqual(await a.next(), { type: 'peer', present: false });
  const d = await join(room);
  assert.equal((await d.next()).type, 'joined');
});

test('saying goodbye frees the seat before the socket closes', async () => {
  const { room, a, b } = await pair();
  b.send({ type: 'leave' });
  assert.deepEqual(await a.next(), { type: 'peer', present: false });
  const refreshed = await join(room);
  assert.equal((await refreshed.next()).type, 'joined');
});

test('a reconnecting page takes its own seat back', async () => {
  const room = newRoomCode();
  const a = await join(room, 'same-client');
  await a.next();
  const b = await join(room);
  await b.next();
  const closed = once(a.ws, 'close');
  const again = await join(room, 'same-client');
  assert.equal((await again.next()).type, 'joined');
  assert.equal((await closed)[0], 4001);
});

test('rooms are isolated and forgotten when empty', async () => {
  const one = await pair();
  const two = await pair();
  one.a.send({ type: 'emoji', e: '👍' });
  two.a.send({ type: 'emoji', e: '🎉' });
  assert.equal((await two.b.next()).e, '🎉');
  one.a.ws.close();
  await one.b.next();
  one.b.ws.close();
  while (app.rooms.rooms.has(one.room)) await new Promise((r) => setTimeout(r, 5));
});

test('flooding closes the connection', async () => {
  const { a } = await pair();
  const closed = once(a.ws, 'close');
  for (let i = 0; i < 400; i++) a.send({ type: 'emoji', e: '👍' });
  assert.equal((await closed)[0], 1008);
});

test('static files are served, and nothing outside public/', async () => {
  const get = (p) => fetch(`http://localhost:${port}${p}`).then((r) => r.status);
  assert.equal(await get('/'), 200);
  assert.equal(await get('/healthz'), 200);
  assert.equal(await get('/%2e%2e%2fserver.js'), 404);
  assert.equal(await get('/%zz'), 400);
  assert.equal(await get('/nope.js'), 404);
});

test('room codes match the accepted format', () => {
  for (let i = 0; i < 200; i++) assert.match(newRoomCode(), ROOM_CODE);
});
