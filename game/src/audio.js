// Synthesised sound for Lantern Labyrinth: no audio files, no network.
// A soft pentatonic palette — footsteps are filtered noise taps, shards
// chime, the portal hums a low fifth, and a wisp brush is a cold detuned
// sigh. Everything is created lazily on the first user gesture so the
// browser's autoplay rules are respected.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  tone(freq, { type = 'sine', dur = 0.25, gain = 0.15, slide = 0, delay = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  step() {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.05);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const env = this.ctx.createGain();
    env.gain.value = 0.05;
    src.connect(filter).connect(env).connect(this.master);
    src.start(t0);
  }

  bump() { this.tone(90, { type: 'triangle', dur: 0.09, gain: 0.06 }); }
  shard(n) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    this.tone(scale[Math.min(n, scale.length - 1)], { dur: 0.5, gain: 0.16 });
    this.tone(scale[Math.min(n, scale.length - 1)] * 2, { dur: 0.35, gain: 0.05, delay: 0.04 });
  }
  wisp() {
    this.tone(311, { type: 'sawtooth', dur: 0.45, gain: 0.045, slide: -140 });
    this.tone(317, { type: 'sawtooth', dur: 0.45, gain: 0.04, slide: -150 });
  }
  hint() { this.tone(392, { dur: 0.3, gain: 0.08 }); this.tone(523.25, { dur: 0.4, gain: 0.08, delay: 0.12 }); }
  portal() {
    [261.63, 392, 523.25, 783.99].forEach((f, i) => this.tone(f, { dur: 0.9, gain: 0.11, delay: i * 0.09 }));
  }
  fanfare() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
      this.tone(f, { type: 'triangle', dur: 0.7, gain: 0.14, delay: i * 0.11 }));
  }
  ui() { this.tone(660, { dur: 0.08, gain: 0.06 }); }
}
