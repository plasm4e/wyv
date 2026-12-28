/** WebSocket to the room, reconnecting by itself until told to stop. */
export class Connection {
  constructor(room, onMessage, onStatus) {
    this.room = room;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    // One id per page load: lets a reconnect reclaim its own seat.
    this.client = [...crypto.getRandomValues(new Uint8Array(12))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    this.retries = 0;
    this.open();
    // Hosting proxies can take ~10 s to report a closed page. Saying goodbye
    // frees the seat at once, so a refresh doesn't find its own room full.
    addEventListener('pagehide', () => this.send({ type: 'leave' }));
  }

  open() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', room: this.room, client: this.client }));
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'joined') this.retries = 0;
      this.onMessage(message);
    };
    ws.onclose = ({ code }) => {
      if (code === 4000 || code === 4001) return; // full, or replaced by a newer socket
      this.onStatus('reconnecting');
      setTimeout(() => this.open(), Math.min(8000, 500 * 2 ** this.retries++));
    };
  }

  send(message) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }
}
