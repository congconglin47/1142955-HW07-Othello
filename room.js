'use strict';

// A room lasts for one connection. Only the host registers the shareable ID.
class GameRoom {
  constructor(events, api = globalThis) {
    this.events = events;
    this.api = api;
    this.closed = false;
    this.connected = false;
    this.attempts = 0;
  }

  open(code) {
    this.host = !code;
    if (!this.api.Peer || !this.api.RTCPeerConnection) {
      return this.fail('這個瀏覽器無法連線，請改用新版 Chrome、Edge 或 Safari。');
    }
    const random = crypto.getRandomValues(new Uint32Array(4));
    this.code = code || String(100000 + random[0] % 900000);
    // Keep clients using the earlier restart-only protocol out of these rooms.
    const address = 'hw07-othello-2-' + this.code;
    const id = this.host ? address : 'guest-' + random.join('-');
    this.attempts++;
    const peer = this.peer = new this.api.Peer(id, { secure: true });
    const current = () => !this.closed && this.peer === peer;
    this.timeout = setTimeout(() => this.fail('連線逾時，請確認網路及房號後再試。'), 20000);

    peer.on('open', () => {
      if (!current()) return;
      if (this.host) {
        clearTimeout(this.timeout);
        this.events.waiting(this.code);
      } else {
        const link = peer.connect(address, { serialization: 'json', reliable: true });
        if (!link) return this.fail('無法加入房間，請重新連線。');
        this.bind(link);
      }
    });
    peer.on('connection', link => {
      if (current() && this.host) this.bind(link);
      else link.close();
    });
    peer.on('error', error => {
      if (!current() || this.connected) return;
      if (error.type === 'unavailable-id' && this.host && this.attempts < 4) {
        clearTimeout(this.timeout);
        this.peer = null;
        peer.destroy();
        this.open();
      } else if (error.type === 'peer-unavailable') {
        if (!this.host) this.fail('找不到房間，請確認房號或請房主重新建立。');
      } else {
        this.fail('連不上配對服務，請檢查網路並重試。');
      }
    });
    // A running game uses the data channel independently of signaling.
    peer.on('disconnected', () => {
      if (current() && !this.connected) this.fail('配對連線已中斷，請重新連線。');
    });
  }

  bind(link) {
    const timeout = setTimeout(() => {
      if (link !== this.link) link.close();
    }, 18000);
    link.on('open', () => {
      if (this.closed) return link.close();
      if (!this.host) link.send({ type: 'join' });
    });
    link.on('data', packet => {
      if (this.closed || !packet || typeof packet.type !== 'string') return;
      if (link !== this.link) {
        if (this.host && packet.type === 'join') {
          if (this.link) {
            link.send({ type: 'full' });
            return;
          }
          link.send({ type: 'ready' });
        } else if (!this.host && packet.type === 'full') {
          return this.fail('房間已滿，請使用另一個房號。');
        } else if (this.host || packet.type !== 'ready') {
          return;
        }
        clearTimeout(timeout);
        clearTimeout(this.timeout);
        this.link = link;
        this.connected = true;
        this.events.start(this.host, this.code);
        return;
      }
      if (packet.type === 'leave') return this.fail('對手已離開');
      this.events.message(packet);
    });
    const dropped = () => {
      clearTimeout(timeout);
      if (!this.closed && (this.link === link || !this.host)) {
        this.fail(this.connected ? '連線已中斷' : '無法連線，請確認房主仍在等待。');
      }
    };
    link.on('error', dropped);
    link.on('close', dropped);
    link.on('iceStateChanged', state => {
      if (state === 'failed' || state === 'closed') dropped();
    });
  }

  send(packet) {
    if (this.closed) return false;
    if (this.link?.open) {
      try {
        this.link.send(packet);
        return !this.closed;
      } catch {
        // The channel may have been closed since the last open check.
      }
    }
    this.fail('連線已中斷');
    return false;
  }

  fail(message) {
    if (this.closed) return;
    const inGame = this.connected;
    this.close(false);
    this.events.error(message, inGame);
  }

  close(notify = true) {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;
    clearTimeout(this.timeout);
    if (notify && this.link?.open) {
      try { this.link.send({ type: 'leave' }); } catch { /* already gone */ }
      // Allow the LEAVE message to leave the local send buffer.
      setTimeout(() => this.peer.destroy(), 200);
    } else {
      this.peer?.destroy();
    }
  }
}

if (typeof module !== 'undefined') module.exports = GameRoom;
