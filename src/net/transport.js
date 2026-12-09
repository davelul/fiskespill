// Network transports for co-op. Star topology: one host, everyone else
// connects to the host, who relays. Two interchangeable back ends:
//
//   'peer'  — WebRTC data channels, browser to browser. Peers find each other
//             through the public PeerJS broker using the room code; after that
//             the traffic is direct. No game server anywhere.
//   'local' — BroadcastChannel between tabs of the same browser. Used by the
//             automated tests and handy for trying co-op alone.
//
// Common interface:
//   t.host(code)            -> Promise, resolves once friends can join
//   t.join(code)            -> Promise, resolves once connected to the host
//   t.send(id | null, msg)  -> to one peer, or to everyone connected (null)
//   t.close()
//   t.onPeer(id) / t.onLeave(id) / t.onData(id, msg) / t.onDown(reason)
//   t.id                    -> own id ('host' for the host)

const PREFIX = 'saltwhistle-crew-1-';

class Base {
  constructor() { this.id = ''; this.isHost = false; this.onPeer = this.onLeave = this.onData = this.onDown = () => {}; }
}

// ---------------------------------------------------------------------------
class LocalTransport extends Base {
  host(code) {
    this.isHost = true; this.id = 'host';
    this.peers = new Set();
    this._open(code);
    return Promise.resolve();
  }

  join(code) {
    this.id = 'p' + Math.random().toString(36).slice(2, 8);
    this._open(code);
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => { this.close(); reject(new Error('No crew found with that code.')); }, 2500);
      this._joined = () => { clearTimeout(to); resolve(); };
      this.ch.postMessage({ k: 'join', from: this.id });
    });
  }

  _open(code) {
    this.ch = new BroadcastChannel(PREFIX + code);
    this.ch.onmessage = (e) => {
      const m = e.data;
      if (!m || (m.to && m.to !== this.id)) return;
      if (this.isHost) {
        if (m.k === 'join') { this.peers.add(m.from); this.ch.postMessage({ k: 'ok', to: m.from }); this.onPeer(m.from); }
        else if (m.k === 'bye' && this.peers.delete(m.from)) this.onLeave(m.from);
        else if (m.k === 'd' && this.peers.has(m.from)) this.onData(m.from, m.m);
      } else if (m.k === 'ok') this._joined?.();
      else if (m.k === 'd' && m.from === 'host') this.onData('host', m.m);
      else if (m.k === 'down') this.onDown('The host left.');
    };
    this._bye = () => this.close();
    addEventListener('pagehide', this._bye);
  }

  send(id, msg) {
    if (!this.ch) return;
    if (this.isHost) { if (id) this.ch.postMessage({ k: 'd', from: 'host', to: id, m: msg }); else for (const p of this.peers) this.ch.postMessage({ k: 'd', from: 'host', to: p, m: msg }); }
    else this.ch.postMessage({ k: 'd', from: this.id, to: 'host', m: msg });
  }

  close() {
    if (!this.ch) return;
    this.ch.postMessage(this.isHost ? { k: 'down' } : { k: 'bye', from: this.id, to: 'host' });
    this.ch.close(); this.ch = null;
    removeEventListener('pagehide', this._bye);
  }
}

// ---------------------------------------------------------------------------
let peerLib = null;
function loadPeerJs() {
  if (window.Peer) return Promise.resolve();
  return (peerLib ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = resolve;
    s.onerror = () => { peerLib = null; reject(new Error('Could not load the networking library.')); };
    document.head.appendChild(s);
  }));
}

// Extra PeerJS options, e.g. a self-hosted broker: set window.SALTWHISTLE_PEER
// = { host, port, path, secure } before hosting or joining.
const peerOpts = () => ({ debug: 0, ...(window.SALTWHISTLE_PEER || {}) });

class PeerTransport extends Base {
  constructor() { super(); this.conns = new Map(); }

  async host(code) {
    await loadPeerJs();
    this.isHost = true; this.id = 'host';
    await new Promise((resolve, reject) => {
      const peer = this.peer = new window.Peer(PREFIX + code, peerOpts());
      let opened = false;
      peer.on('open', () => { opened = true; resolve(); });
      peer.on('connection', (c) => this._wire(c, c.peer));
      peer.on('error', (e) => {
        if (!opened) {
          try { peer.destroy(); } catch { /* ignore */ }
          if (this.peer === peer) this.peer = null;
          reject(new Error(e.type === 'unavailable-id' ? 'TAKEN' : 'Could not reach the matchmaking service. Check your connection and try again.'));
        }
      });
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); }); // broker hiccup: existing crew stays connected
    });
  }

  async join(code) {
    await loadPeerJs();
    await new Promise((resolve, reject) => {
      const peer = this.peer = new window.Peer(peerOpts());
      let done = false;
      const fail = (msg) => { if (!done) { done = true; this.close(); reject(new Error(msg)); } };
      const to = setTimeout(() => fail('Could not connect. The code may be wrong, or one of you is behind a strict firewall.'), 15000);
      peer.on('open', (id) => {
        this.id = id;
        const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        c.on('open', () => { if (done) return; done = true; clearTimeout(to); this._wire(c, 'host', true); resolve(); });
        c.on('error', () => fail('Could not connect to that crew.'));
      });
      peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? 'No crew found with that code.' : 'Could not reach the matchmaking service. Check your connection and try again.'));
    });
  }

  _wire(c, id, already = false) {
    const up = () => { this.conns.set(id, c); if (this.isHost) this.onPeer(id); };
    if (already) up(); else c.on('open', up);
    c.on('data', (m) => this.onData(id, m));
    const gone = () => {
      if (this.conns.get(id) !== c) return;
      this.conns.delete(id);
      if (this.isHost) this.onLeave(id); else this.onDown('Lost the connection to the host.');
    };
    c.on('close', gone); c.on('error', gone);
  }

  send(id, msg) {
    if (id) { const c = this.conns.get(id); if (c?.open) c.send(msg); return; }
    for (const c of this.conns.values()) if (c.open) c.send(msg);
  }

  // Drop one peer (host only), e.g. after a timeout.
  drop(id) { const c = this.conns.get(id); if (c) { this.conns.delete(id); try { c.close(); } catch { /* already gone */ } } }

  close() {
    for (const c of this.conns.values()) try { c.close(); } catch { /* already gone */ }
    this.conns.clear();
    try { this.peer?.destroy(); } catch { /* already gone */ }
    this.peer = null;
  }
}

export function makeTransport(kind = 'peer') {
  return kind === 'local' ? new LocalTransport() : new PeerTransport();
}

// Room codes: five letters, no easily confused characters.
export function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
export function cleanCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5); }
