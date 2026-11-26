'use strict';
/* Small synthesized sound engine (WebAudio) – no audio files needed. */
const Sound = {
  ctx: null, master: null, noiseBuf: null, muted: false, loops: {},
  gate: () => false,           // app.js sets this so nothing plays while skipping

  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
  },

  tone(freq, dur, { type = 'sine', vol = 0.2, delay = 0, slideTo = null } = {}) {
    if (!this.ctx || this.gate()) return;
    const c = this.ctx, t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  },

  noise(dur, { freq = 800, q = 1, vol = 0.3, type = 'bandpass', delay = 0 } = {}) {
    if (!this.ctx || this.gate()) return;
    const c = this.ctx, t0 = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t0); s.stop(t0 + dur + 0.05);
  },

  clank() { this.noise(0.12, { freq: 300, q: 2, vol: 0.5 }); this.tone(110, 0.15, { type: 'square', vol: 0.12 }); },
  thud()  { this.tone(75, 0.22, { vol: 0.5, slideTo: 40 }); this.noise(0.1, { freq: 200, type: 'lowpass', vol: 0.3 }); },
  horn()  { this.tone(311, 0.7, { type: 'square', vol: 0.10 }); this.tone(392, 0.7, { type: 'square', vol: 0.10 }); },
  fanfare() {
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.2, { type: 'triangle', vol: 0.25, delay: i * 0.13 }));
    this.tone(1047, 0.7, { type: 'triangle', vol: 0.3, delay: 0.4 });
  },

  startLoop(name) {
    if (!this.ctx || this.gate() || this.loops[name]) return;
    const c = this.ctx, now = c.currentTime;
    const g = c.createGain(); g.gain.value = 0; g.connect(this.master);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.connect(g);
    const o = c.createOscillator(); o.type = 'sawtooth';
    const lfo = c.createOscillator();
    const lg = c.createGain();
    let base = 0.2;
    if (name === 'rotor')      { o.frequency.value = 60;  f.frequency.value = 500; lfo.frequency.value = 14; lg.gain.value = 0.25; lfo.connect(lg); lg.connect(g.gain); base = 0.3; }
    else if (name === 'crane') { o.frequency.value = 95;  f.frequency.value = 260; lfo.frequency.value = 3;  lg.gain.value = 6;    lfo.connect(lg); lg.connect(o.frequency); base = 0.12; }
    else /* truck */           { o.frequency.value = 50;  f.frequency.value = 180; lfo.frequency.value = 11; lg.gain.value = 5;    lfo.connect(lg); lg.connect(o.frequency); base = 0.35; }
    o.connect(f);
    o.start(); lfo.start();
    g.gain.setTargetAtTime(base, now, 0.25);
    this.loops[name] = { g, nodes: [o, lfo] };
  },

  stopLoop(name) {
    const l = this.loops[name];
    if (!l) return;
    const now = this.ctx.currentTime;
    l.g.gain.cancelScheduledValues(now);
    l.g.gain.setTargetAtTime(0, now, 0.08);
    l.nodes.forEach(n => { try { n.stop(now + 0.5); } catch (e) {} });
    delete this.loops[name];
  },

  stopAll() { Object.keys(this.loops).forEach(n => this.stopLoop(n)); }
};