import { createAudio } from './audio.js';
import { INSTRUMENTS, instrumentById } from './instruments.js';
import { Connection } from './net.js';
import { Pad } from './pad.js';
import { EMOJIS, ROOM_CODE, newRoomCode } from './protocol.js';
import { Stage, floatEmoji } from './stage.js';
import { RhythmKeeper } from './timing.js';

const $ = (id) => document.getElementById(id);
const codeFrom = (text) => text.trim().split('#').pop().toLowerCase();
const invited = codeFrom(location.hash);

// Typing an invite over the current address only changes the #part, which
// doesn't load the page by itself.
addEventListener('hashchange', () => location.reload());

// ---------- home ----------

const badCode = () =>
  ($('code-error').textContent = 'That doesn’t look like an invite. Paste the whole link or the 10-character code.');

if (ROOM_CODE.test(invited)) {
  $('start').textContent = 'Join and play';
  $('lead').textContent = 'You’ve been invited to play. Turn your sound up, then join.';
  $('join').hidden = true;
} else if (invited) {
  badCode();
}
$('start').onclick = () => enter(ROOM_CODE.test(invited) ? invited : newRoomCode());
$('join').onsubmit = (e) => {
  e.preventDefault();
  const code = codeFrom($('code').value);
  if (ROOM_CODE.test(code)) return enter(code);
  badCode();
};

// ---------- room ----------

function enter(room) {
  const audio = createAudio();
  history.replaceState(null, '', `#${room}`);
  $('home').hidden = true;
  $('room').hidden = false;

  const stage = new Stage($('stage'), audio);
  const rhythm = new RhythmKeeper();
  let friendHere = false;
  let friendTimers = new Set();

  // Playing
  let current;
  const pad = new Pad($('pad'), (type, n) => {
    audio.me[type](current.id, n);
    if (type === 'on') stage.note('me', current, n);
    net.send({ type, i: current.id, n, t: performance.now() });
  });
  pad.onRender = () => {
    $('octaves').hidden = current.layout !== 'keys';
    $('down').disabled = !pad.canGoDown;
    $('up').disabled = !pad.canGoUp;
  };
  $('down').onclick = () => pad.shift(-1);
  $('up').onclick = () => pad.shift(1);

  const tabs = INSTRUMENTS.map((instrument) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<span aria-hidden="true"></span> ';
    b.firstChild.textContent = instrument.icon;
    b.append(instrument.label);
    b.onclick = () => choose(instrument);
    return b;
  });
  $('tabs').append(...tabs);
  function choose(instrument) {
    pad.releaseAll(); // while `current` still names the old instrument
    current = instrument;
    tabs.forEach((b, i) => b.setAttribute('aria-pressed', INSTRUMENTS[i] === instrument));
    pad.show(instrument);
    net.send({ type: 'instrument', i: instrument.id });
  }

  // Emojis
  $('emojis').append(
    ...EMOJIS.map((e) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = e;
      b.setAttribute('aria-label', `Send ${e}`);
      b.onclick = () => {
        floatEmoji($('floats'), e, 'me');
        net.send({ type: 'emoji', e });
      };
      return b;
    }),
  );

  // Inviting
  $('link').value = location.href;
  $('link').onfocus = () => $('link').select();
  const touch = matchMedia('(pointer: coarse)').matches;
  $('share').textContent = touch && navigator.share ? 'Send invite' : 'Copy link';
  $('share').onclick = async () => {
    if (touch && navigator.share) {
      return navigator.share({ title: 'Wyv', text: 'Come play music with me', url: location.href }).catch(() => {});
    }
    try {
      await navigator.clipboard.writeText(location.href);
      $('share').textContent = 'Copied';
      setTimeout(() => ($('share').textContent = 'Copy link'), 1800);
    } catch {
      $('link').focus(); // selected, ready to copy by hand
    }
  };
  $('leave').onclick = () => location.assign(location.pathname);

  // Friend
  function setFriend(present) {
    friendHere = present;
    $('invite').hidden = present;
    status(present ? 'on' : 'waiting', present ? 'Friend is here' : 'Waiting for your friend');
    if (present) return;
    for (const t of friendTimers) clearTimeout(t);
    friendTimers = new Set();
    audio.friend.silence();
    pad.clearFriend();
    rhythm.reset();
  }
  function status(state, text) {
    $('status').dataset.state = state;
    $('status').textContent = text;
  }
  function friendPlays(i) {
    const instrument = instrumentById(i);
    if (friendHere && instrument) status('on', `Friend on ${instrument.label.toLowerCase()} ${instrument.icon}`);
  }

  function receive(m) {
    switch (m.type) {
      case 'joined':
        setFriend(false);
        return net.send({ type: 'instrument', i: current.id });
      case 'peer':
        setFriend(m.present);
        return friendPlays(m.i);
      case 'full':
        $('room').hidden = true;
        $('full').hidden = false;
        return;
      case 'instrument':
        return friendPlays(m.i);
      case 'emoji':
        return floatEmoji($('floats'), m.e, 'friend');
      case 'on':
      case 'off': {
        const instrument = instrumentById(m.i);
        if (!instrument?.has(m.n)) return; // friend has a newer version
        const wait = rhythm.delay(m.t, performance.now());
        audio.friend[m.type](m.i, m.n, wait);
        const timer = setTimeout(() => {
          friendTimers.delete(timer);
          if (m.type === 'on') stage.note('friend', instrument, m.n);
          if (instrument === current) pad.friend(m.type === 'on', m.n);
        }, wait);
        friendTimers.add(timer);
      }
    }
  }

  const net = new Connection(room, receive, () => {
    setFriend(false);
    $('invite').hidden = true;
    status('lost', 'Reconnecting…');
  });
  choose(INSTRUMENTS[0]);
}

$('retry').onclick = () => location.reload();
