// Generated WebAudio for Marigold Motorway: a puttering kart engine, a
// marimba-ish race loop, and small effects. No audio files, no network.
export class KartAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.musicTimer = 0;
    this.step = 0;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      // Engine: two detuned saws through a lowpass, pitch follows speed.
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      this.oscA = this.ctx.createOscillator();
      this.oscB = this.ctx.createOscillator();
      this.oscA.type = 'sawtooth';
      this.oscB.type = 'square';
      this.oscA.frequency.value = 70;
      this.oscB.frequency.value = 35;
      this.oscA.connect(filter);
      this.oscB.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.oscA.start();
      this.oscB.start();
    } catch (e) {
      this.ctx = null;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.55;
  }

  engineUpdate(speedRatio, racing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = 62 + Math.abs(speedRatio) * 165;
    this.oscA.frequency.setTargetAtTime(base, t, 0.05);
    this.oscB.frequency.setTargetAtTime(base * 0.5 + 2, t, 0.05);
    this.engineGain.gain.setTargetAtTime(racing ? 0.045 + Math.abs(speedRatio) * 0.05 : 0, t, 0.1);
  }

  tone(freq, dur, type, vol, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  noise(dur, vol, freqFrom, freqTo) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freqFrom, t0);
    filter.frequency.exponentialRampToValueAtTime(freqTo, t0 + dur);
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0);
  }

  countBeep(final) {
    this.tone(final ? 880 : 440, final ? 0.45 : 0.16, 'square', 0.12);
    if (final) this.tone(1320, 0.4, 'triangle', 0.1, 0.02);
  }

  pickup() {
    this.tone(660, 0.09, 'triangle', 0.14);
    this.tone(990, 0.12, 'triangle', 0.14, 0.07);
    this.tone(1320, 0.16, 'triangle', 0.12, 0.14);
  }

  boost() {
    this.noise(0.55, 0.16, 500, 2400);
    this.tone(220, 0.5, 'sawtooth', 0.05, 0, 660);
  }

  shield() {
    this.tone(520, 0.35, 'sine', 0.14, 0, 1040);
  }

  slick() {
    this.tone(300, 0.25, 'sine', 0.12, 0, 120);
  }

  spin() {
    this.tone(700, 0.5, 'square', 0.07, 0, 180);
  }

  bump() {
    this.noise(0.12, 0.12, 300, 120);
  }

  lap() {
    this.tone(784, 0.12, 'triangle', 0.13);
    this.tone(1047, 0.2, 'triangle', 0.13, 0.1);
  }

  fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => {
      this.tone(f, 0.28, 'triangle', 0.15, i * 0.13);
      this.tone(f / 2, 0.28, 'sine', 0.08, i * 0.13);
    });
  }

  // Cheerful plucked loop while racing; called every frame with dt.
  music(dt, racing) {
    if (!this.ctx || !racing) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer = 0.21;
    const scale = [262, 294, 330, 392, 440, 523, 587, 659];
    const melody = [0, 2, 4, 7, 4, 5, 4, 2, 0, 2, 4, 4, 3, 2, 1, 2];
    const bass = [131, 98, 110, 98];
    const idx = melody[this.step % melody.length];
    this.tone(scale[idx], 0.18, 'triangle', 0.045);
    if (this.step % 4 === 0) this.tone(bass[(this.step / 4) % 4], 0.4, 'sine', 0.06);
    if (this.step % 2 === 0) this.noise(0.03, 0.012, 6000, 7000);
    this.step++;
  }
}
