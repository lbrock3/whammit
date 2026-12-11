// Voice chat: each player's device talks directly to every other player's
// device (WebRTC).  The game server only passes the connection setup
// messages along, so no audio goes through the server.

export class Voice {
  constructor() {
    this.socket = null;
    this.on = false;
    this.muted = false;
    this.stream = null;
    this.peers = new Map();     // socket id -> {name, muted, pc, audio, analyser, level, pending}
    this.roster = new Map();    // everyone in voice (from the server), even before we connect
    this.iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
    this.myLevel = 0;
    this.ac = null;
    this.myAnalyser = null;
    this.error = "";
  }

  // Hook up to a (new) socket.  Safe to call again after a reconnect.
  attach(socket) {
    if (this.socket === socket) return;
    this.socket = socket;
    socket.on("voice-roster", (list) => {
      this.roster = new Map(list.map(v => [v.id, { name: v.name, muted: v.muted }]));
      if (this.on && !list.some(v => v.id === socket.id)) this._rejoin();
    });
    socket.on("voice-peer-joined", ({ id, name, muted }) => {
      this.roster.set(id, { name, muted });
      if (this.on) this._peer(id, name, false);   // they will send us an offer
    });
    socket.on("voice-peer-left", ({ id }) => { this.roster.delete(id); this._close(id); });
    socket.on("voice-state", ({ id, muted }) => {
      const r = this.roster.get(id); if (r) r.muted = muted;
      const p = this.peers.get(id); if (p) p.muted = muted;
    });
    socket.on("voice-signal", ({ from, data }) => this._signal(from, data));
  }

  get supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.RTCPeerConnection); }

  async join() {
    this.error = "";
    if (!this.supported) {
      this.error = window.isSecureContext ? "This browser can't do voice chat." : "Voice chat needs the https:// address.";
      throw new Error(this.error);
    }
    try {
      const cfg = await (await fetch("/api/config")).json();
      if (cfg.iceServers) this.iceServers = cfg.iceServers;
    } catch { /* keep the default STUN server */ }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      this.error = "Microphone blocked. Allow it in the browser and try again.";
      throw e;
    }
    this._ensureAudio();
    this.myAnalyser = this._analyser(this.stream);
    this.on = true;
    this.muted = false;
    await this._rejoin();
  }

  _rejoin() {
    return new Promise((resolve) => {
      for (const id of [...this.peers.keys()]) this._close(id);
      this.socket.emit("voice-join", {}, (r) => {
        if (r && r.ok) for (const p of r.peers) { this.roster.set(p.id, { name: p.name, muted: p.muted }); this._peer(p.id, p.name, true); }
        if (this.muted) this.socket.emit("voice-state", { muted: true });
        resolve();
      });
    });
  }

  leave() {
    if (!this.on) return;
    this.on = false;
    if (this.socket) this.socket.emit("voice-leave");
    for (const id of [...this.peers.keys()]) this._close(id);
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.myAnalyser = null;
  }

  toggleMute() {
    if (!this.on) return;
    this.muted = !this.muted;
    this.stream.getAudioTracks().forEach(t => { t.enabled = !this.muted; });
    this.socket.emit("voice-state", { muted: this.muted });
  }

  // Unlock audio playback; call from a tap/click.
  resume() {
    this._ensureAudio();
    for (const p of this.peers.values()) if (p.audio && p.audio.paused) p.audio.play().catch(() => {});
  }

  // ---------------------------------------------------- internals
  _ensureAudio() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ac = new AC();
    }
    if (this.ac && this.ac.state === "suspended") this.ac.resume();
  }

  _analyser(stream) {
    if (!this.ac) return null;
    try {
      const src = this.ac.createMediaStreamSource(stream);
      const a = this.ac.createAnalyser();
      a.fftSize = 512;
      src.connect(a);                       // analyser only; not routed to speakers
      return { a, buf: new Uint8Array(a.fftSize) };
    } catch { return null; }
  }

  static _rms(an) {
    if (!an) return 0;
    an.a.getByteTimeDomainData(an.buf);
    let s = 0;
    for (const v of an.buf) { const x = (v - 128) / 128; s += x * x; }
    return Math.sqrt(s / an.buf.length);
  }

  _peer(id, name, initiator) {
    if (this.peers.has(id)) return this.peers.get(id);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer = { id, name, muted: this.roster.get(id)?.muted || false, pc, audio: null, analyser: null, level: 0, pending: [] };
    this.peers.set(id, peer);
    if (this.stream) this.stream.getTracks().forEach(t => pc.addTrack(t, this.stream));
    pc.onicecandidate = (e) => { if (e.candidate) this.socket.emit("voice-signal", { to: id, data: { candidate: e.candidate } }); };
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (!peer.audio) {
        peer.audio = document.createElement("audio");
        peer.audio.autoplay = true;
        peer.audio.playsInline = true;
        document.body.appendChild(peer.audio);
      }
      peer.audio.srcObject = stream;
      peer.audio.play().catch(() => {});
      peer.analyser = this._analyser(stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && initiator) this._restart(peer);
    };
    if (initiator) this._offer(peer);
    return peer;
  }

  async _offer(peer, iceRestart = false) {
    const offer = await peer.pc.createOffer({ iceRestart });
    await peer.pc.setLocalDescription(offer);
    this.socket.emit("voice-signal", { to: peer.id, data: { sdp: peer.pc.localDescription } });
  }

  _restart(peer) { this._offer(peer, true).catch(() => {}); }

  async _signal(from, data) {
    if (!this.on) return;
    let peer = this.peers.get(from);
    if (!peer) peer = this._peer(from, this.roster.get(from)?.name || "?", false);
    const pc = peer.pc;
    try {
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp);
        for (const c of peer.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (data.sdp.type === "offer") {
          await pc.setLocalDescription(await pc.createAnswer());
          this.socket.emit("voice-signal", { to: from, data: { sdp: pc.localDescription } });
        }
      } else if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
        else peer.pending.push(data.candidate);
      }
    } catch (e) { console.warn("voice signal", e); }
  }

  _close(id) {
    const p = this.peers.get(id);
    if (!p) return;
    try { p.pc.close(); } catch { /* already closed */ }
    if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
    this.peers.delete(id);
  }

  // Who is in voice and who is talking right now (call once per frame).
  status() {
    const smooth = (old, v) => Math.max(v, old * 0.85);
    this.myLevel = smooth(this.myLevel, this.muted ? 0 : Voice._rms(this.myAnalyser));
    const others = [];
    for (const [id, r] of this.roster) {
      if (this.socket && id === this.socket.id) continue;
      const p = this.peers.get(id);
      if (p) p.level = smooth(p.level, Voice._rms(p.analyser));
      others.push({ id, name: r.name, muted: r.muted, talking: !!p && p.level > 0.04 && !r.muted,
                    connected: !!p && (p.pc.connectionState === "connected" || p.pc.iceConnectionState === "connected") });
    }
    return { on: this.on, muted: this.muted, talking: this.on && this.myLevel > 0.04, others };
  }
}
