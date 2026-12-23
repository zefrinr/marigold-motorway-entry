// Marigold Motorway sound: every noise is synthesized with WebAudio.
// No audio files, no network. The context is created lazily on the first
// user gesture so browsers do not block it.

let ctx = null;
let master = null;
let engineOsc = null;
let engineGain = null;
let musicTimer = null;
let muted = false;

function ensureContext() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  return ctx;
}

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  const ac = ensureContext();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, vol = 0.15, filterFreq = 1200, delay = 0) {
  const ac = ensureContext();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = filterFreq;
  const gain = ac.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const Sound = {
  unlock() {
    ensureContext();
  },
  toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.5;
    return muted;
  },
  isMuted() {
    return muted;
  },
  beep(final) {
    tone(final ? 880 : 440, final ? 0.45 : 0.18, 'square', 0.12);
  },
  pickup() {
    tone(660, 0.09, 'triangle', 0.18);
    tone(990, 0.14, 'triangle', 0.18, null, 0.07);
  },
  boost() {
    noiseBurst(0.5, 0.2, 900);
    tone(220, 0.5, 'sawtooth', 0.08, 660);
  },
  shield() {
    tone(520, 0.3, 'sine', 0.16, 780);
  },
  soapDrop() {
    tone(300, 0.2, 'sine', 0.14, 140);
  },
  spin() {
    tone(700, 0.6, 'triangle', 0.16, 160);
    noiseBurst(0.4, 0.1, 600);
  },
  bump() {
    noiseBurst(0.12, 0.18, 300);
    tone(90, 0.15, 'sine', 0.2, 55);
  },
  lap() {
    tone(784, 0.12, 'triangle', 0.18);
    tone(1046, 0.2, 'triangle', 0.18, null, 0.1);
  },
  fanfare() {
    const notes = [523, 659, 784, 1046, 784, 1046];
    notes.forEach((n, i) => tone(n, 0.32, 'triangle', 0.2, null, i * 0.16));
  },
  startEngine() {
    const ac = ensureContext();
    if (!ac || engineOsc) return;
    engineOsc = ac.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    engineGain = ac.createGain();
    engineGain.gain.value = 0.0;
    engineOsc.connect(filter).connect(engineGain).connect(master);
    engineOsc.start();
  },
  setEngine(speedRatio, throttle) {
    if (!ctx || !engineOsc) return;
    const target = 50 + Math.abs(speedRatio) * 130 + (throttle ? 18 : 0);
    engineOsc.frequency.setTargetAtTime(target, ctx.currentTime, 0.08);
    engineGain.gain.setTargetAtTime(0.035 + Math.abs(speedRatio) * 0.03, ctx.currentTime, 0.1);
  },
  stopEngine() {
    if (!engineOsc) return;
    try { engineOsc.stop(); } catch { /* already stopped */ }
    engineOsc = null;
    engineGain = null;
  },
  startMusic() {
    const ac = ensureContext();
    if (!ac || musicTimer) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const pattern = [0, 2, 4, 2, 5, 4, 2, 1, 0, 2, 4, 5, 4, 2, 1, 2];
    let step = 0;
    const tick = () => {
      if (!muted) {
        tone(scale[pattern[step % pattern.length]], 0.22, 'triangle', 0.055);
        if (step % 4 === 0) tone(130.81, 0.4, 'sine', 0.07);
        if (step % 8 === 4) tone(196.0, 0.4, 'sine', 0.06);
      }
      step++;
    };
    tick();
    musicTimer = setInterval(tick, 240);
  },
  stopMusic() {
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = null;
  },
};
