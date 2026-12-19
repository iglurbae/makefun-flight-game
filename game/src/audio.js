// audio.js — every sound is synthesised live with WebAudio: the radial
// engine's putter, slipstream wind, ring chimes, cargo thuds, radio blips
// and a slow dusk pad. No audio files, nothing to download.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }
  unlock() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineSub = ctx.createOscillator();
    this.engineSub.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineSub.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start(); this.engineSub.start();

    // Wind: looped filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    this.wind = ctx.createBufferSource();
    this.wind.buffer = buffer; this.wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.wind.start();

    this.startPad();
  }
  // A slow two-chord pad under the evening, quiet enough to forget.
  startPad() {
    const ctx = this.ctx;
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.035;
    this.padGain.connect(this.master);
    const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 196, 246.94]];
    let step = 0;
    const playChord = () => {
      if (!this.ctx) return;
      const t = ctx.currentTime;
      for (const freq of chords[step % chords.length]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.33, t + 2.4);
        g.gain.linearRampToValueAtTime(0, t + 7.5);
        osc.connect(g).connect(this.padGain);
        osc.start(t); osc.stop(t + 7.6);
      }
      step++;
      this.padTimer = setTimeout(playChord, 7000);
    };
    playChord();
  }
  setFlight(throttle, speed, stalled) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 38 + throttle * 95 + (stalled ? Math.sin(t * 31) * 6 : 0);
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineSub.frequency.setTargetAtTime(rpm * 0.5, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.028 + throttle * 0.075, t, 0.1);
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.11, speed * 0.0011), t, 0.15);
    this.windFilter.frequency.setTargetAtTime(420 + speed * 9, t, 0.2);
  }
  tone(freq, dur, type = 'sine', gain = 0.12, delay = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  noiseBurst(dur, freq, gain = 0.2) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  }
  ringChime(centred) {
    this.tone(centred ? 1318 : 1046, 0.5, 'sine', 0.14);
    this.tone(centred ? 1975 : 1568, 0.7, 'sine', 0.1, 0.09);
    if (centred) this.tone(2637, 0.9, 'sine', 0.07, 0.18);
  }
  radioBlip() { this.tone(880, 0.09, 'square', 0.045); this.tone(1174, 0.12, 'square', 0.045, 0.11); }
  cargoDrop() { this.tone(520, 0.55, 'sine', 0.08, 0, 180); }
  thud(hard) { this.noiseBurst(hard ? 0.5 : 0.22, hard ? 220 : 340, hard ? 0.4 : 0.18); }
  crash() { this.noiseBurst(1.1, 160, 0.5); this.tone(90, 1.0, 'sawtooth', 0.16, 0, 38); }
  stallHorn() { this.tone(466, 0.16, 'square', 0.05); }
  fanfare(good) {
    const notes = good ? [523, 659, 784, 1046] : [392, 370, 349, 311];
    notes.forEach((n, i) => this.tone(n, 0.55, 'triangle', 0.13, i * 0.16));
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.85;
    return this.muted;
  }
}
