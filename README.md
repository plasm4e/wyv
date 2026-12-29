# Wyv

![Wyv on a laptop and a phone, two people playing together](docs/cover.png)

**Play now: https://wyv-vu9a.onrender.com**

A chat for two where the keyboard is a musical instrument. Nobody signs up: one
person starts a room, sends the link, and both hear each other play live.

- **Piano** keyboard, **drum** pads and **electro** pads, by touch, mouse or computer keyboard
- Both waveforms on screen, with the notes rising out of them
- Emoji reactions that float up both screens

## Run it

Needs Node 20 or newer.

```sh
npm install
npm run dev     # http://localhost:3000
npm test
```

To try it alone, open the invite link in a second browser window.

## Deploy

`render.yaml` is a Render Blueprint: in Render choose **New > Blueprint** and pick
this repo. No database or environment variables. Rooms live in memory, so run a
**single instance**. On the free plan the server sleeps when idle, and the first
visit afterwards takes a while to load.

## How it works

Only notes travel over the network, not audio. Each browser makes the sound
itself, which keeps the delay to little more than the connection's own.

| File | What it does |
| --- | --- |
| `server.js`, `rooms.js` | Static files, and a WebSocket relay for rooms of two |
| `public/js/instruments.js` | Every instrument and how it sounds |
| `public/js/pad.js` | The playing surface: touch, mouse, computer keys |
| `public/js/timing.js` | Evens out network jitter so rhythm survives |
| `public/js/stage.js` | Waveforms, rising notes, floating emojis |
| `public/js/main.js` | Ties it all together |

**Add an instrument:** append an entry to `INSTRUMENTS` in `instruments.js`. The
tab, the pads and the networking pick it up without other changes.

**Add an emoji:** edit `EMOJIS` in `public/js/protocol.js`.

---

Created with [Claude Code](https://claude.com/claude-code).
