// Marigold Motorway — Petal Kart Cup.
// An original top-down kart racer on a flower-festival circuit: eight karts,
// a countdown grid start, drifting, gift-crate items, three laps, live
// standings, a minimap and a results podium. All art is painted on canvas
// at runtime and all sound is generated; the game loads no network assets.

import { Sound } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 7);

// Small deterministic RNG so festival dressing and item rolls are stable.
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry(SEED * 7919 + 13);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------------------------- track ---
// The Petal Circuit: a closed Catmull-Rom loop through these control points.
const CONTROL = [
  [0, -1500], [900, -1420], [1500, -900], [1420, -150], [1850, 420],
  [1400, 980], [620, 820], [250, 1320], [-420, 1480], [-1050, 1050],
  [-780, 380], [-1350, -80], [-1500, -760], [-850, -1280],
];
const TRACK_HALF = 150; // half width of the asphalt ribbon

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

const SAMPLES = [];
{
  const per = 60;
  for (let i = 0; i < CONTROL.length; i++) {
    const p0 = CONTROL[(i - 1 + CONTROL.length) % CONTROL.length];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % CONTROL.length];
    const p3 = CONTROL[(i + 2) % CONTROL.length];
    for (let j = 0; j < per; j++) {
      const [x, y] = catmull(p0, p1, p2, p3, j / per);
      SAMPLES.push({ x, y, dist: 0, tx: 1, ty: 0, nx: 0, ny: 1 });
    }
  }
  let total = 0;
  for (let i = 0; i < SAMPLES.length; i++) {
    const a = SAMPLES[i];
    const b = SAMPLES[(i + 1) % SAMPLES.length];
    a.dist = total;
    total += Math.hypot(b.x - a.x, b.y - a.y);
    const prev = SAMPLES[(i - 1 + SAMPLES.length) % SAMPLES.length];
    const dx = b.x - prev.x;
    const dy = b.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    a.tx = dx / len; a.ty = dy / len;
    a.nx = -a.ty; a.ny = a.tx;
  }
  SAMPLES.totalLength = total;
}
const TRACK_LENGTH = SAMPLES.totalLength;

function sampleAt(dist) {
  const d = ((dist % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  // Binary search the sample whose cumulative distance brackets d.
  let lo = 0;
  let hi = SAMPLES.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (SAMPLES[mid].dist <= d) lo = mid; else hi = mid - 1;
  }
  const a = SAMPLES[lo];
  const b = SAMPLES[(lo + 1) % SAMPLES.length];
  const segLen = ((b.dist - a.dist) + TRACK_LENGTH) % TRACK_LENGTH || 1;
  const t = clamp((d - a.dist) / segLen, 0, 1);
  return {
    x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t),
    tx: lerp(a.tx, b.tx, t), ty: lerp(a.ty, b.ty, t),
    nx: lerp(a.nx, b.nx, t), ny: lerp(a.ny, b.ny, t),
    index: lo,
  };
}

function trackPoint(dist, lateral = 0) {
  const s = sampleAt(dist);
  return { x: s.x + s.nx * lateral, y: s.y + s.ny * lateral, angle: Math.atan2(s.ty, s.tx) };
}

// Nearest centreline sample to a world point, searching near a hint index so
// progress tracking stays cheap and cannot jump across the circuit.
function nearestSample(x, y, hint) {
  let best = hint;
  let bestD = Infinity;
  for (let off = -40; off <= 60; off++) {
    const i = (hint + off + SAMPLES.length) % SAMPLES.length;
    const s = SAMPLES[i];
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  const s = SAMPLES[best];
  const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
  const along = (x - s.x) * s.tx + (y - s.y) * s.ty;
  return { index: best, dist: s.dist + along, lateral };
}

// ------------------------------------------------------------- dressing ---
const decor = [];
{
  const kinds = ['tree', 'tent', 'lantern', 'flowers', 'bale'];
  for (let i = 0; i < 340; i++) {
    const d = rng() * TRACK_LENGTH;
    const side = rng() < 0.5 ? -1 : 1;
    const lat = side * (TRACK_HALF + 70 + rng() * 620);
    const p = trackPoint(d, lat);
    decor.push({
      kind: kinds[Math.floor(rng() * kinds.length)],
      x: p.x, y: p.y,
      size: 0.7 + rng() * 0.9,
      hue: Math.floor(rng() * 360),
      phase: rng() * Math.PI * 2,
    });
  }
}
const hayBales = [];
for (let i = 0; i < 46; i++) {
  const d = (i / 46) * TRACK_LENGTH + rng() * 120;
  const side = i % 2 === 0 ? -1 : 1;
  const p = trackPoint(d, side * (TRACK_HALF + 26));
  hayBales.push({ x: p.x, y: p.y, r: 30 });
}

// ---------------------------------------------------------------- karts ---
const RACERS = [
  { name: 'You', color: '#f5a623', trim: '#7a3b06' },
  { name: 'Basil', color: '#58b368', trim: '#1e5c2e' },
  { name: 'Indigo', color: '#5b6ee1', trim: '#232c6b' },
  { name: 'Saffron', color: '#e8c832', trim: '#7a5c06' },
  { name: 'Violet', color: '#9b59d0', trim: '#4a2166' },
  { name: 'Lagoon', color: '#2bb3a3', trim: '#0d4f47' },
  { name: 'Cocoa', color: '#a9714b', trim: '#4c2c17' },
  { name: 'Petal', color: '#ef7fae', trim: '#7d2450' },
];
const DIFFICULTIES = [
  { name: 'Picnic', aiSpeed: 0.86, rubber: 0.10 },
  { name: 'Festival', aiSpeed: 0.93, rubber: 0.07 },
  { name: 'Grand Prix', aiSpeed: 1.0, rubber: 0.045 },
];
const ITEMS = ['chili', 'shield', 'soap', 'bell'];
const ITEM_LABEL = { chili: '🌶 Chili Boost', shield: '🫧 Bubble Shield', soap: '🧼 Soap Slick', bell: '🔔 Golden Bell' };

const G = {
  state: 'title', // title | countdown | racing | paused | finished
  difficulty: 1,
  karts: [],
  crates: [],
  slicks: [],
  particles: [],
  skids: [],
  raceTime: 0,
  countdown: 0,
  countdownStep: 4,
  playerItem: null,
  finalPosition: null,
  lapTimes: [],
  lapStart: 0,
  bestLap: null,
  message: '',
  messageUntil: 0,
  camera: { x: 0, y: 0, zoom: 1 },
  shake: 0,
};

function makeKart(i) {
  const r = RACERS[i];
  return {
    id: i, name: r.name, color: r.color, trim: r.trim,
    x: 0, y: 0, angle: 0, vx: 0, vy: 0, speed: 0,
    total: 0, sampleIndex: 0, lateral: 0,
    item: null, shield: 0, boost: 0, spin: 0, spinDir: 1,
    drift: 0, drifting: false, finished: false, finishTime: 0,
    aiOffset: (rng() - 0.5) * 150, aiSkill: 0.92 + rng() * 0.13,
    wobble: rng() * Math.PI * 2,
  };
}

function gridSlot(slot) {
  // Two columns behind the start line; slot 0 is pole, slot 7 is last.
  const row = Math.floor(slot / 2);
  const col = slot % 2 === 0 ? -62 : 62;
  return { dist: -90 - row * 95, lateral: col };
}

function resetRace() {
  G.karts = RACERS.map((_, i) => makeKart(i));
  // Player starts dead last; rivals fill the grid ahead in name order.
  const order = [1, 2, 3, 4, 5, 6, 7, 0];
  order.forEach((kartId, slot) => {
    const kart = G.karts[kartId];
    const g = gridSlot(slot);
    const p = trackPoint(g.dist, g.lateral);
    kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
    kart.total = g.dist;
    kart.sampleIndex = nearestSample(p.x, p.y, 0).index;
    kart.lateral = g.lateral;
  });
  G.crates = [];
  for (let row = 0; row < 9; row++) {
    const d = 500 + row * (TRACK_LENGTH / 9);
    for (const lat of [-85, 0, 85]) {
      const p = trackPoint(d, lat);
      G.crates.push({ x: p.x, y: p.y, dist: d, lateral: lat, active: true, respawn: 0, bob: rng() * 6 });
    }
  }
  G.slicks = [];
  G.particles = [];
  G.skids = [];
  G.raceTime = 0;
  G.playerItem = null;
  G.finalPosition = null;
  G.lapTimes = [];
  G.lapStart = 0;
  G.bestLap = null;
  G.message = '';
  const p = G.karts[0];
  G.camera.x = p.x; G.camera.y = p.y;
}

function playerLap() {
  const total = G.karts[0] ? G.karts[0].total : 0;
  return clamp(Math.floor(total / TRACK_LENGTH) + 1, 1, 3);
}

function standings() {
  return [...G.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.total - a.total;
  });
}
function playerPosition() {
  return standings().findIndex((k) => k.id === 0) + 1;
}

// True when the player is driving against the racing direction: heading
// opposed to the track tangent at the nearest sample, at real speed.
function playerWrongWay() {
  const p = G.karts[0];
  if (!p || G.state !== 'racing' || p.speed < 120) return false;
  const s = SAMPLES[p.sampleIndex % SAMPLES.length];
  if (!s) return false;
  const dot = Math.cos(p.angle) * s.tx + Math.sin(p.angle) * s.ty;
  return dot < -0.35;
}

// ---------------------------------------------------------------- input ---
const keys = new Set();
let mouseSteer = 0;
let mouseDown = false;

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  Sound.unlock();
  if (k === 'enter') {
    if (G.state === 'title' || G.state === 'finished') startCountdown();
  } else if (k === 'p') {
    if (G.state === 'racing') G.state = 'paused';
    else if (G.state === 'paused') G.state = 'racing';
  } else if (k === 'm') {
    showMessage(Sound.toggleMute() ? 'Sound off' : 'Sound on');
  } else if (k === 'r') {
    if (G.state !== 'title') startCountdown();
  } else if (k === 'e' || k === 'f') {
    useItem(G.karts[0]);
  } else if (['1', '2', '3'].includes(k) && G.state === 'title') {
    G.difficulty = Number(k) - 1;
    showMessage('Difficulty: ' + DIFFICULTIES[G.difficulty].name);
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  Sound.unlock();
  mouseDown = true;
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  if (G.state === 'title') {
    // Difficulty buttons live in the lower third of the title screen.
    const bw = Math.min(190, rect.width * 0.26);
    const bx = rect.width / 2 - bw * 1.6;
    const by = rect.height * 0.66;
    for (let i = 0; i < 3; i++) {
      if (x > bx + i * bw * 1.07 && x < bx + i * bw * 1.07 + bw && y > by && y < by + 52) {
        G.difficulty = i;
        return;
      }
    }
    startCountdown();
  } else if (G.state === 'finished') {
    startCountdown();
  } else {
    mouseSteer = x < rect.width / 2 ? -1 : 1;
  }
});
addEventListener('pointerup', () => { mouseDown = false; mouseSteer = 0; });

function showMessage(text, seconds = 2.2) {
  G.message = text;
  G.messageUntil = performance.now() / 1000 + seconds;
  if (statusEl) statusEl.textContent = text;
}

function startCountdown() {
  resetRace();
  G.state = 'countdown';
  G.countdown = 3.6;
  G.countdownStep = 4;
  Sound.unlock();
  Sound.startEngine();
  Sound.startMusic();
}

// -------------------------------------------------------------- physics ---
const MAX_SPEED = 560;
const ACCEL = 340;

function spawnParticles(x, y, n, color, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const s = speed * (0.3 + rng() * 0.7);
    G.particles.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: life * (0.5 + rng() * 0.8), maxLife: life, color, size: size * (0.6 + rng() * 0.8),
    });
  }
}

function rollItem(kart) {
  const pos = standings().findIndex((k) => k.id === kart.id) + 1;
  const r = rng();
  // Trailing karts draw stronger items; the leader mostly gets soap.
  if (pos >= 6 && r < 0.16) return 'bell';
  if (r < 0.42) return 'chili';
  if (r < 0.68) return 'shield';
  if (r < 0.92) return 'soap';
  return 'bell';
}

function useItem(kart) {
  if (!kart || G.state !== 'racing' || kart.spin > 0) return;
  const item = kart.id === 0 ? G.playerItem : kart.item;
  if (!item) return;
  if (kart.id === 0) G.playerItem = null; else kart.item = null;
  if (item === 'chili') {
    kart.boost = Math.max(kart.boost, 1.6);
    if (kart.id === 0) { Sound.boost(); showMessage('🌶 Chili Boost!'); }
  } else if (item === 'shield') {
    kart.shield = Math.max(kart.shield, 7);
    if (kart.id === 0) { Sound.shield(); showMessage('🫧 Bubble Shield up'); }
  } else if (item === 'soap') {
    const back = 46;
    G.slicks.push({
      x: kart.x - Math.cos(kart.angle) * back,
      y: kart.y - Math.sin(kart.angle) * back,
      owner: kart.id, life: 14,
    });
    if (kart.id === 0) { Sound.soapDrop(); showMessage('🧼 Soap dropped'); }
  } else if (item === 'bell') {
    kart.boost = Math.max(kart.boost, 1.3);
    kart.shield = Math.max(kart.shield, 5);
    if (kart.id === 0) { Sound.boost(); Sound.shield(); showMessage('🔔 Golden Bell!'); }
  }
}

function spinOut(kart) {
  if (kart.shield > 0) {
    kart.shield = 0;
    spawnParticles(kart.x, kart.y, 16, '#bfe9ff', 160, 0.5, 5);
    if (kart.id === 0) showMessage('🫧 Shield saved you!');
    return;
  }
  kart.spin = 1.15;
  kart.spinDir = rng() < 0.5 ? -1 : 1;
  kart.boost = 0;
  spawnParticles(kart.x, kart.y, 20, '#ffffff', 190, 0.6, 5);
  if (kart.id === 0) { Sound.spin(); G.shake = 7; showMessage('Spun out!'); }
}

function aiControls(kart, dt) {
  const diff = DIFFICULTIES[G.difficulty];
  kart.wobble += dt * 0.7;
  const look = 230 + Math.abs(kart.speed) * 0.55;
  const targetLat = clamp(kart.aiOffset + Math.sin(kart.wobble) * 34, -105, 105);
  const target = trackPoint(kart.total + look, targetLat);
  const desired = Math.atan2(target.y - kart.y, target.x - kart.x);
  const turn = clamp(angleDelta(desired, kart.angle) * 2.4, -1, 1);
  // Rubber-banding keeps the pack honest but close.
  const gap = G.karts[0].total - kart.total;
  const rubber = clamp(gap / 2600, -1, 1) * diff.rubber;
  const topSpeed = MAX_SPEED * diff.aiSpeed * kart.aiSkill * (1 + rubber);
  const corner = Math.abs(angleDelta(desired, kart.angle));
  const throttle = corner > 0.85 && kart.speed > topSpeed * 0.55 ? 0.25 : 1;
  if (!kart.item && rng() < dt * 0.22) kart.item = rollItem(kart);
  if (kart.item && rng() < dt * 0.35) useItem(kart);
  return { throttle, brake: 0, steer: turn, drift: corner > 0.55 && kart.speed > 330, topSpeed };
}

function playerControls() {
  const up = keys.has('arrowup') || keys.has('w');
  const down = keys.has('arrowdown') || keys.has('s');
  let steer = 0;
  if (keys.has('arrowleft') || keys.has('a')) steer -= 1;
  if (keys.has('arrowright') || keys.has('d')) steer += 1;
  if (mouseDown && mouseSteer) steer = mouseSteer;
  return {
    throttle: up ? 1 : 0,
    brake: down ? 1 : 0,
    steer,
    drift: keys.has('shift') || keys.has(' '),
    topSpeed: MAX_SPEED,
  };
}

function stepKart(kart, ctl, dt) {
  const wasLap = Math.floor(kart.total / TRACK_LENGTH);
  if (kart.spin > 0) {
    kart.spin -= dt;
    kart.angle += kart.spinDir * 9 * dt;
    kart.vx *= Math.pow(0.12, dt);
    kart.vy *= Math.pow(0.12, dt);
  } else {
    const boosting = kart.boost > 0;
    if (boosting) kart.boost -= dt;
    const top = ctl.topSpeed * (boosting ? 1.45 : 1);
    const offRoad = Math.abs(kart.lateral) > TRACK_HALF;
    const gripTop = offRoad ? top * 0.52 : top;
    if (ctl.throttle) {
      const power = ACCEL * (boosting ? 1.7 : 1) * ctl.throttle;
      kart.vx += Math.cos(kart.angle) * power * dt;
      kart.vy += Math.sin(kart.angle) * power * dt;
    }
    if (ctl.brake) {
      const forward = kart.vx * Math.cos(kart.angle) + kart.vy * Math.sin(kart.angle);
      const power = forward > 30 ? 520 : 240;
      kart.vx -= Math.cos(kart.angle) * power * dt;
      kart.vy -= Math.sin(kart.angle) * power * dt;
    }
    // Steering bites harder at speed; drifting loosens the rear end.
    const speedNow = Math.hypot(kart.vx, kart.vy);
    kart.drifting = ctl.drift && speedNow > 240 && ctl.steer !== 0;
    const steerRate = (kart.drifting ? 3.1 : 2.15) * clamp(speedNow / 260, 0, 1);
    const forwardSign = (kart.vx * Math.cos(kart.angle) + kart.vy * Math.sin(kart.angle)) < -10 ? -1 : 1;
    kart.angle += ctl.steer * steerRate * forwardSign * dt;
    kart.drift = lerp(kart.drift, kart.drifting ? ctl.steer : 0, 1 - Math.pow(0.001, dt));
    // Split velocity into forward/lateral; lateral bleeds off with grip.
    const fx = Math.cos(kart.angle);
    const fy = Math.sin(kart.angle);
    let fwd = kart.vx * fx + kart.vy * fy;
    let lat = -kart.vx * fy + kart.vy * fx;
    const grip = kart.drifting ? 1.6 : 7.5;
    lat *= Math.exp(-grip * dt);
    const drag = offRoad ? 0.9 : 0.32;
    fwd -= fwd * drag * dt;
    if (fwd > gripTop) fwd = lerp(fwd, gripTop, 1 - Math.exp(-2.2 * dt));
    if (fwd < -170) fwd = -170;
    kart.vx = fx * fwd - fy * lat;
    kart.vy = fy * fwd + fx * lat;
    if (kart.drifting) {
      spawnParticles(kart.x - fx * 20, kart.y - fy * 20, 2, 'rgba(240,240,240,0.8)', 60, 0.55, 7);
      G.skids.push({ x: kart.x - fx * 16 - fy * 12, y: kart.y - fy * 16 + fx * 12, life: 6 });
      G.skids.push({ x: kart.x - fx * 16 + fy * 12, y: kart.y - fy * 16 - fx * 12, life: 6 });
    }
    if (boosting) {
      spawnParticles(kart.x - fx * 26, kart.y - fy * 26, 3, rng() < 0.5 ? '#ff7b2f' : '#ffc42f', 120, 0.35, 8);
    }
  }
  if (kart.shield > 0) kart.shield -= dt;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.speed = Math.hypot(kart.vx, kart.vy);

  // Hay bales are soft walls.
  for (const bale of hayBales) {
    const dx = kart.x - bale.x;
    const dy = kart.y - bale.y;
    const d2 = dx * dx + dy * dy;
    const min = bale.r + 20;
    if (d2 < min * min && d2 > 0.01) {
      const d = Math.sqrt(d2);
      kart.x = bale.x + (dx / d) * min;
      kart.y = bale.y + (dy / d) * min;
      kart.vx *= 0.55; kart.vy *= 0.55;
      if (kart.id === 0 && kart.speed > 200) { Sound.bump(); G.shake = Math.max(G.shake, 4); }
    }
  }

  const near = nearestSample(kart.x, kart.y, kart.sampleIndex);
  kart.sampleIndex = near.index;
  kart.lateral = near.lateral;
  // Unwrap progress across the start line.
  let delta = near.dist - (kart.total % TRACK_LENGTH);
  if (delta > TRACK_LENGTH / 2) delta -= TRACK_LENGTH;
  if (delta < -TRACK_LENGTH / 2) delta += TRACK_LENGTH;
  kart.total += clamp(delta, -40, 40);

  const lapNow = Math.floor(kart.total / TRACK_LENGTH);
  if (kart.id === 0 && lapNow > wasLap && G.state === 'racing') {
    const lapTime = G.raceTime - G.lapStart;
    if (wasLap >= 0 && lapTime > 5) {
      G.lapTimes.push(lapTime);
      if (!G.bestLap || lapTime < G.bestLap) G.bestLap = lapTime;
    }
    G.lapStart = G.raceTime;
    if (lapNow < 3) {
      Sound.lap();
      showMessage(lapNow === 2 ? 'Final lap!' : 'Lap ' + (lapNow + 1) + ' of 3');
    }
  }
  if (!kart.finished && kart.total >= TRACK_LENGTH * 3) {
    kart.finished = true;
    kart.finishTime = G.raceTime;
    if (kart.id === 0) finishRace();
  }
}

function kartCollisions() {
  for (let i = 0; i < G.karts.length; i++) {
    for (let j = i + 1; j < G.karts.length; j++) {
      const a = G.karts[i];
      const b = G.karts[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 42 * 42 && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const push = (42 - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          a.vx += nx * rel * 0.6; a.vy += ny * rel * 0.6;
          b.vx -= nx * rel * 0.6; b.vy -= ny * rel * 0.6;
          if ((a.id === 0 || b.id === 0) && Math.abs(rel) > 120) {
            Sound.bump();
            G.shake = Math.max(G.shake, 3);
          }
        }
      }
    }
  }
}

function updatePickups(dt) {
  for (const crate of G.crates) {
    if (!crate.active) {
      crate.respawn -= dt;
      if (crate.respawn <= 0) crate.active = true;
      continue;
    }
    for (const kart of G.karts) {
      const held = kart.id === 0 ? G.playerItem : kart.item;
      if (held) continue;
      const dx = kart.x - crate.x;
      const dy = kart.y - crate.y;
      if (dx * dx + dy * dy < 44 * 44) {
        crate.active = false;
        crate.respawn = 9;
        const item = rollItem(kart);
        if (kart.id === 0) {
          G.playerItem = item;
          Sound.pickup();
          showMessage('Got ' + ITEM_LABEL[item] + ' — press E');
        } else {
          kart.item = item;
        }
        spawnParticles(crate.x, crate.y, 14, '#ffd94d', 170, 0.5, 5);
        break;
      }
    }
  }
  for (let i = G.slicks.length - 1; i >= 0; i--) {
    const slick = G.slicks[i];
    slick.life -= dt;
    if (slick.life <= 0) { G.slicks.splice(i, 1); continue; }
    for (const kart of G.karts) {
      if (kart.id === slick.owner && slick.life > 13.2) continue;
      if (kart.spin > 0) continue;
      const dx = kart.x - slick.x;
      const dy = kart.y - slick.y;
      if (dx * dx + dy * dy < 36 * 36) {
        G.slicks.splice(i, 1);
        spinOut(kart);
        break;
      }
    }
  }
}

function finishRace() {
  G.finalPosition = playerPosition();
  G.state = 'finished';
  Sound.fanfare();
  Sound.setEngine(0, false);
  const p = G.karts[0];
  spawnParticles(p.x, p.y, 90, '#ffd94d', 320, 1.4, 6);
  spawnParticles(p.x, p.y, 60, '#ef7fae', 260, 1.4, 6);
  showMessage('Finished ' + ordinal(G.finalPosition) + '!', 5);
}

function ordinal(n) {
  return n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');
}

function update(dt) {
  for (let i = G.particles.length - 1; i >= 0; i--) {
    const p = G.particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-2 * dt);
    p.vy *= Math.exp(-2 * dt);
    if (p.life <= 0) G.particles.splice(i, 1);
  }
  for (let i = G.skids.length - 1; i >= 0; i--) {
    G.skids[i].life -= dt;
    if (G.skids[i].life <= 0) G.skids.splice(i, 1);
  }
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 22);

  if (G.state === 'countdown') {
    G.countdown -= dt;
    const step = Math.ceil(G.countdown - 0.6);
    if (step !== G.countdownStep && step >= 0) {
      G.countdownStep = step;
      Sound.beep(step === 0);
    }
    if (G.countdown <= 0.6) {
      G.state = 'racing';
      G.lapStart = 0;
      showMessage('GO!', 1.2);
    }
  } else if (G.state === 'racing') {
    G.raceTime += dt;
    stepKart(G.karts[0], playerControls(), dt);
    for (let i = 1; i < G.karts.length; i++) {
      const kart = G.karts[i];
      if (kart.finished) {
        stepKart(kart, aiControls(kart, dt), dt);
      } else {
        stepKart(kart, aiControls(kart, dt), dt);
      }
    }
    kartCollisions();
    updatePickups(dt);
    const p = G.karts[0];
    Sound.setEngine(clamp(p.speed / MAX_SPEED, 0, 1.4), keys.has('arrowup') || keys.has('w'));
  } else if (G.state === 'finished') {
    // Rivals keep circulating behind the podium.
    for (let i = 1; i < G.karts.length; i++) stepKart(G.karts[i], aiControls(G.karts[i], dt), dt);
    const p = G.karts[0];
    p.vx *= Math.exp(-1.5 * dt);
    p.vy *= Math.exp(-1.5 * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }

  // Camera follows the player with a little look-ahead.
  const focus = G.karts[0] || { x: 0, y: 0, vx: 0, vy: 0 };
  const lookX = focus.x + (focus.vx || 0) * 0.32;
  const lookY = focus.y + (focus.vy || 0) * 0.32;
  const ease = 1 - Math.exp(-4.5 * dt);
  G.camera.x = lerp(G.camera.x, lookX, ease);
  G.camera.y = lerp(G.camera.y, lookY, ease);
}

// ------------------------------------------------------------- rendering ---
let viewW = 1280;
let viewH = 720;
let dpr = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
}
addEventListener('resize', resize);
resize();

function ribbonPath(halfWidth) {
  ctx.beginPath();
  for (let i = 0; i <= SAMPLES.length; i += 2) {
    const s = SAMPLES[i % SAMPLES.length];
    const x = s.x + s.nx * halfWidth;
    const y = s.y + s.ny * halfWidth;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawDecorItem(d, time) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.scale(d.size, d.size);
  if (d.kind === 'tree') {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath(); ctx.ellipse(8, 12, 34, 14, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#6b4423';
    ctx.fillRect(-5, -6, 10, 26);
    const greens = ['#2e7d46', '#37975a', '#43ad6b'];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = greens[i];
      ctx.beginPath();
      ctx.arc((i - 1) * 17, -26 - (i === 1 ? 14 : 0), 27 - i * 3, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = 'hsl(' + d.hue + ',85%,78%)';
    for (let i = 0; i < 7; i++) {
      const a = d.phase + i * 2.4;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 24, -34 + Math.sin(a) * 18, 4.5, 0, 7);
      ctx.fill();
    }
  } else if (d.kind === 'tent') {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath(); ctx.ellipse(6, 30, 58, 16, 0, 0, 7); ctx.fill();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#f6f1e3' : 'hsl(' + d.hue + ',72%,55%)';
      ctx.beginPath();
      ctx.moveTo(0, -64);
      ctx.lineTo(-58 + i * 19.4, 28);
      ctx.lineTo(-58 + (i + 1) * 19.4, 28);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#8a6a3b';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, -64); ctx.lineTo(0, -86); ctx.stroke();
    ctx.fillStyle = 'hsl(' + ((d.hue + 140) % 360) + ',85%,60%)';
    ctx.beginPath();
    ctx.moveTo(0, -86); ctx.lineTo(24, -79); ctx.lineTo(0, -72);
    ctx.closePath(); ctx.fill();
  } else if (d.kind === 'lantern') {
    ctx.strokeStyle = '#4c3a22';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 26); ctx.lineTo(0, -34); ctx.stroke();
    const sway = Math.sin(time * 1.6 + d.phase) * 4;
    const glow = ctx.createRadialGradient(sway, -42, 2, sway, -42, 34);
    glow.addColorStop(0, 'hsla(' + d.hue + ',95%,72%,0.85)');
    glow.addColorStop(1, 'hsla(' + d.hue + ',95%,60%,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(sway, -42, 34, 0, 7); ctx.fill();
    ctx.fillStyle = 'hsl(' + d.hue + ',88%,62%)';
    ctx.beginPath(); ctx.ellipse(sway, -42, 13, 16, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(90,40,10,0.55)';
    ctx.lineWidth = 1.6;
    for (const off of [-8, 0, 8]) {
      ctx.beginPath(); ctx.ellipse(sway + off * 0.4, -42, Math.abs(off) + 3, 16, 0, 0, 7); ctx.stroke();
    }
  } else if (d.kind === 'flowers') {
    for (let i = 0; i < 16; i++) {
      const a = d.phase + i * 2.399;
      const r = 8 + (i % 5) * 9;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.72;
      ctx.fillStyle = 'hsl(' + ((d.hue + i * 23) % 360) + ',88%,68%)';
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(pa) * 4.4, y + Math.sin(pa) * 4.4, 3.6, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
    }
  } else {
    // hay bale
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath(); ctx.ellipse(5, 12, 30, 11, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e3b959';
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, 7); ctx.fill();
    ctx.strokeStyle = '#b98c33';
    ctx.lineWidth = 3;
    for (const r of [19, 12, 5]) {
      ctx.beginPath(); ctx.arc(0, 0, r, d.phase, d.phase + 5.2); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawWorld(time) {
  // Meadow base with soft mowing stripes.
  ctx.fillStyle = '#3f8f4f';
  ctx.fillRect(G.camera.x - viewW, G.camera.y - viewH, viewW * 2, viewH * 2);
  ctx.save();
  ctx.globalAlpha = 0.10;
  ctx.fillStyle = '#ffffff';
  const stripe = 260;
  const startX = Math.floor((G.camera.x - viewW) / stripe) * stripe;
  for (let x = startX; x < G.camera.x + viewW; x += stripe * 2) {
    ctx.fillRect(x, G.camera.y - viewH, stripe, viewH * 2);
  }
  ctx.restore();

  // Kerbs: alternating red/white dashes just outside the asphalt.
  for (const side of [-1, 1]) {
    for (let i = 0; i < SAMPLES.length; i += 4) {
      const s = SAMPLES[i];
      const x = s.x + s.nx * side * (TRACK_HALF + 13);
      const y = s.y + s.ny * side * (TRACK_HALF + 13);
      if (Math.abs(x - G.camera.x) > viewW * 0.85 || Math.abs(y - G.camera.y) > viewH * 0.85) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(s.ty, s.tx));
      ctx.fillStyle = (i / 4) % 2 ? '#d64541' : '#f7f3e8';
      ctx.fillRect(-17, -13, 34, 26);
      ctx.restore();
    }
  }

  // Asphalt ribbon: draw as a thick stroked centreline for smooth joins.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const traceCentre = () => {
    ctx.beginPath();
    for (let i = 0; i <= SAMPLES.length; i += 2) {
      const s = SAMPLES[i % SAMPLES.length];
      if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
    }
    ctx.closePath();
  };
  ctx.strokeStyle = '#5b5f6b';
  ctx.lineWidth = TRACK_HALF * 2 + 10;
  traceCentre(); ctx.stroke();
  ctx.strokeStyle = '#6d7280';
  ctx.lineWidth = TRACK_HALF * 2 - 14;
  traceCentre(); ctx.stroke();
  // Centre dashes.
  ctx.strokeStyle = 'rgba(255,244,200,0.75)';
  ctx.lineWidth = 6;
  ctx.setLineDash([42, 46]);
  traceCentre(); ctx.stroke();
  ctx.setLineDash([]);

  // Start gantry + checkered line + grid slots.
  const start = sampleAt(0);
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(Math.atan2(start.ty, start.tx));
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 12; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#20242c' : '#f7f3e8';
      ctx.fillRect(-14 + r * 14, -TRACK_HALF + c * (TRACK_HALF * 2 / 12), 14, TRACK_HALF * 2 / 12);
    }
  }
  ctx.restore();
  for (let slot = 0; slot < 8; slot++) {
    const g = gridSlot(slot);
    const p = trackPoint(g.dist, g.lateral);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-26, -19, 52, 38);
    ctx.restore();
  }
  const gantryL = trackPoint(0, -TRACK_HALF - 34);
  const gantryR = trackPoint(0, TRACK_HALF + 34);
  ctx.strokeStyle = '#7a4a21';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(gantryL.x, gantryL.y);
  ctx.lineTo(gantryR.x, gantryR.y);
  ctx.stroke();
  ctx.save();
  ctx.translate(start.x, start.y);
  ctx.rotate(Math.atan2(start.ty, start.tx) + Math.PI / 2);
  ctx.fillStyle = '#c0392b';
  ctx.fillRect(-150, -30, 300, 44);
  ctx.fillStyle = '#fff8e6';
  ctx.font = 'bold 27px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🌼 PETAL CUP 🌼', 0, -7);
  ctx.restore();

  // Dressing, culled to the camera.
  for (const d of decor) {
    if (Math.abs(d.x - G.camera.x) > viewW * 0.9 || Math.abs(d.y - G.camera.y) > viewH * 0.9) continue;
    drawDecorItem(d, time);
  }
  for (const bale of hayBales) {
    if (Math.abs(bale.x - G.camera.x) > viewW * 0.85 || Math.abs(bale.y - G.camera.y) > viewH * 0.85) continue;
    drawDecorItem({ kind: 'bale', x: bale.x, y: bale.y, size: 1.05, hue: 45, phase: bale.x * 0.01 }, time);
  }

  // Skid marks.
  ctx.fillStyle = 'rgba(25,25,30,0.5)';
  for (const s of G.skids) {
    ctx.globalAlpha = clamp(s.life / 6, 0, 1) * 0.55;
    ctx.beginPath(); ctx.arc(s.x, s.y, 4.4, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Soap slicks.
  for (const slick of G.slicks) {
    ctx.save();
    ctx.translate(slick.x, slick.y);
    ctx.globalAlpha = clamp(slick.life / 3, 0, 1);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    grad.addColorStop(0, 'rgba(190,240,255,0.95)');
    grad.addColorStop(0.7, 'rgba(140,210,245,0.65)');
    grad.addColorStop(1, 'rgba(140,210,245,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(0, 0, 32, 22, 0.4, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (const [bx, by, br] of [[-10, -5, 5], [7, 3, 7], [14, -8, 4], [-2, 9, 4]]) {
      ctx.beginPath(); ctx.arc(bx, by, br, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  // Gift crates.
  for (const crate of G.crates) {
    if (!crate.active) continue;
    if (Math.abs(crate.x - G.camera.x) > viewW * 0.85 || Math.abs(crate.y - G.camera.y) > viewH * 0.85) continue;
    const bob = Math.sin(time * 3 + crate.bob) * 4;
    ctx.save();
    ctx.translate(crate.x, crate.y + bob);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(0, 20 - bob, 24, 8, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e4572e';
    ctx.beginPath(); ctx.roundRect(-21, -21, 42, 42, 7); ctx.fill();
    ctx.fillStyle = '#f2a03d';
    ctx.fillRect(-21, -5, 42, 10);
    ctx.fillRect(-5, -21, 10, 42);
    ctx.strokeStyle = '#8f2f12';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(-21, -21, 42, 42, 7); ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.font = 'bold 21px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 1);
    ctx.restore();
  }
}

function drawKart(kart, time) {
  ctx.save();
  ctx.translate(kart.x, kart.y);
  // Shadow + shield bubble under the bodywork.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(4, 8, 27, 17, kart.angle, 0, 7); ctx.fill();
  ctx.rotate(kart.angle + kart.drift * 0.22);
  if (kart.shield > 0) {
    const pulse = 1 + Math.sin(time * 6 + kart.id) * 0.05;
    ctx.fillStyle = 'rgba(150,220,255,0.30)';
    ctx.strokeStyle = 'rgba(200,240,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 38 * pulse, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(-13, -15, 6, 0, 7); ctx.fill();
  }
  // Wheels.
  ctx.fillStyle = '#22252c';
  for (const [wx, wy] of [[15, -17], [15, 17], [-16, -18], [-16, 18]]) {
    ctx.save();
    ctx.translate(wx, wy);
    ctx.beginPath(); ctx.roundRect(-8, -5, 16, 10, 3); ctx.fill();
    ctx.restore();
  }
  // Body.
  ctx.fillStyle = kart.color;
  ctx.beginPath(); ctx.roundRect(-24, -16, 48, 32, 11); ctx.fill();
  ctx.fillStyle = kart.trim;
  ctx.beginPath(); ctx.roundRect(8, -13, 17, 26, 7); ctx.fill();
  ctx.beginPath(); ctx.roundRect(-26, -19, 10, 38, 4); ctx.fill();
  // Seat + driver helmet.
  ctx.fillStyle = '#2d3038';
  ctx.beginPath(); ctx.roundRect(-13, -11, 18, 22, 6); ctx.fill();
  ctx.fillStyle = '#f2c79b';
  ctx.beginPath(); ctx.arc(-3, 0, 9.5, 0, 7); ctx.fill();
  ctx.fillStyle = kart.color;
  ctx.beginPath(); ctx.arc(-4, 0, 10, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
  ctx.fillStyle = 'rgba(30,40,60,0.9)';
  ctx.beginPath(); ctx.roundRect(1, -7, 7, 14, 3); ctx.fill();
  // Exhaust puffs at full chat.
  if (kart.boost > 0) {
    ctx.fillStyle = 'rgba(255,140,40,0.9)';
    ctx.beginPath();
    ctx.moveTo(-27, -6); ctx.lineTo(-46 - rng() * 16, 0); ctx.lineTo(-27, 6);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // Name plate.
  ctx.save();
  ctx.translate(kart.x, kart.y - 42);
  ctx.font = 'bold 13px system-ui, sans-serif';
  const label = kart.id === 0 ? '▼ YOU' : kart.name;
  const w = ctx.measureText(label).width + 14;
  ctx.fillStyle = kart.id === 0 ? 'rgba(245,166,35,0.92)' : 'rgba(20,26,34,0.62)';
  ctx.beginPath(); ctx.roundRect(-w / 2, -11, w, 21, 10); ctx.fill();
  ctx.fillStyle = kart.id === 0 ? '#3a2200' : '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 0);
  ctx.restore();
}

// ------------------------------------------------------------------ HUD ---
function formatTime(seconds) {
  if (seconds == null || !isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return m + ':' + s.toFixed(1).padStart(4, '0');
}

function panel(x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = 'rgba(16,24,20,' + alpha + ')';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.stroke();
}

function drawMinimap(x, y, w, h) {
  panel(x, y, w, h, 0.55);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of SAMPLES) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  const scale = Math.min((w - 24) / (maxX - minX), (h - 24) / (maxY - minY));
  const ox = x + w / 2 - ((minX + maxX) / 2) * scale;
  const oy = y + h / 2 - ((minY + maxY) / 2) * scale;
  ctx.beginPath();
  for (let i = 0; i <= SAMPLES.length; i += 3) {
    const s = SAMPLES[i % SAMPLES.length];
    const px = ox + s.x * scale;
    const py = oy + s.y * scale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(90,95,110,0.9)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  for (const kart of G.karts) {
    ctx.fillStyle = kart.color;
    ctx.strokeStyle = kart.id === 0 ? '#ffffff' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = kart.id === 0 ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.arc(ox + kart.x * scale, oy + kart.y * scale, kart.id === 0 ? 6 : 4.4, 0, 7);
    ctx.fill(); ctx.stroke();
  }
}

function drawHUD(time) {
  const p = G.karts[0];
  // Lap + position, top left.
  panel(16, 14, 238, 92);
  ctx.fillStyle = '#ffd94d';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('LAP ' + playerLap() + '/3', 32, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(ordinal(playerPosition()) + ' of 8', 32, 90);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText('⏱ ' + formatTime(G.raceTime) + '   best ' + formatTime(G.bestLap), 128, 90);

  // Standings strip, top right.
  const order = standings();
  panel(viewW - 216, 14, 200, 34 + order.length * 24);
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText('STANDINGS', viewW - 198, 38);
  order.forEach((kart, i) => {
    const y = 64 + i * 24;
    ctx.fillStyle = kart.color;
    ctx.beginPath(); ctx.arc(viewW - 188, y - 5, 7, 0, 7); ctx.fill();
    ctx.fillStyle = kart.id === 0 ? '#ffd94d' : '#ffffff';
    ctx.font = (kart.id === 0 ? 'bold ' : '') + '16px system-ui, sans-serif';
    const lap = clamp(Math.floor(kart.total / TRACK_LENGTH) + 1, 1, 3);
    ctx.fillText((i + 1) + '. ' + kart.name + (kart.finished ? ' 🏁' : ' · L' + lap), viewW - 174, y);
  });

  drawMinimap(16, viewH - 196, 220, 180);

  // Speed + drift/boost meter, bottom right.
  panel(viewW - 252, viewH - 118, 236, 102);
  const kmh = Math.round(Math.abs(p.speed) * 0.36);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(kmh), viewW - 96, viewH - 58);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText('km/h', viewW - 34, viewH - 58);
  const meterW = 204;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.roundRect(viewW - 236, viewH - 44, meterW, 13, 6); ctx.fill();
  const fill = p.boost > 0 ? clamp(p.boost / 1.6, 0, 1) : clamp(Math.abs(p.drift), 0, 1);
  ctx.fillStyle = p.boost > 0 ? '#ff7b2f' : '#ffd94d';
  if (fill > 0.01) {
    ctx.beginPath(); ctx.roundRect(viewW - 236, viewH - 44, meterW * fill, 13, 6); ctx.fill();
  }
  ctx.textAlign = 'left';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(p.boost > 0 ? 'BOOST' : 'DRIFT', viewW - 236, viewH - 52);

  // Item slot, bottom centre.
  const slotW = 250;
  panel(viewW / 2 - slotW / 2, viewH - 76, slotW, 60, G.playerItem ? 0.78 : 0.5);
  ctx.textAlign = 'center';
  if (G.playerItem) {
    const pulse = 1 + Math.sin(time * 5) * 0.03;
    ctx.save();
    ctx.translate(viewW / 2, viewH - 46);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px system-ui, sans-serif';
    ctx.fillText(ITEM_LABEL[G.playerItem], 0, -2);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText('press E to use', 0, 18);
    ctx.restore();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('🎁 drive through a gift crate', viewW / 2, viewH - 40);
  }
  ctx.textAlign = 'left';

  if (G.message && performance.now() / 1000 < G.messageUntil) {
    ctx.font = 'bold 30px system-ui, sans-serif';
    const w = ctx.measureText(G.message).width + 44;
    panel(viewW / 2 - w / 2, 26, w, 54, 0.72);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(G.message, viewW / 2, 63);
    ctx.textAlign = 'left';
  }

  // Wrong-way warning, pulsing under the message banner.
  if (playerWrongWay()) {
    const pulse = 0.72 + Math.sin(time * 8) * 0.28;
    ctx.font = 'bold 26px system-ui, sans-serif';
    const label = '⚠ WRONG WAY';
    const w = ctx.measureText(label).width + 44;
    panel(viewW / 2 - w / 2, 92, w, 48, 0.78);
    ctx.fillStyle = 'rgba(255,92,72,' + pulse.toFixed(2) + ')';
    ctx.textAlign = 'center';
    ctx.fillText(label, viewW / 2, 125);
    ctx.textAlign = 'left';
  }
}

function drawCountdown() {
  const n = Math.ceil(G.countdown - 0.6);
  const label = n > 0 ? String(n) : 'GO!';
  ctx.save();
  ctx.textAlign = 'center';
  // Start lights.
  const lx = viewW / 2;
  const ly = viewH * 0.2;
  panel(lx - 110, ly - 34, 220, 68, 0.8);
  for (let i = 0; i < 3; i++) {
    const lit = n <= 3 - i;
    ctx.fillStyle = n === 0 ? '#39d353' : lit ? '#e63946' : 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(lx - 62 + i * 62, ly, 24, 0, 7); ctx.fill();
  }
  ctx.font = 'bold 120px system-ui, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(20,30,20,0.85)';
  ctx.strokeText(label, viewW / 2, viewH * 0.46);
  ctx.fillStyle = n === 0 ? '#7bf79b' : '#ffd94d';
  ctx.fillText(label, viewW / 2, viewH * 0.46);
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('You start 8th — claw your way to the Petal Cup!', viewW / 2, viewH * 0.46 + 46);
  ctx.restore();
}

function drawTitle(time) {
  // Slow orbit over the circuit behind the title card.
  const t = time * 0.045;
  const centre = trackPoint((t % 1) * TRACK_LENGTH, 0);
  G.camera.x = centre.x;
  G.camera.y = centre.y;
  ctx.save();
  ctx.scale(1 / dpr, 1 / dpr);
  drawScene(time, 0.62);
  ctx.restore();

  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, 'rgba(18,42,26,0.25)');
  grad.addColorStop(0.55, 'rgba(18,42,26,0.08)');
  grad.addColorStop(1, 'rgba(10,28,16,0.72)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(viewW / 2, viewH * 0.2);
  ctx.rotate(Math.sin(time * 0.8) * 0.012);
  ctx.font = 'bold ' + Math.min(86, viewW * 0.075) + 'px system-ui, sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(74,36,4,0.9)';
  ctx.strokeText('🌼 MARIGOLD MOTORWAY 🌼', 0, 0);
  const titleGrad = ctx.createLinearGradient(0, -70, 0, 16);
  titleGrad.addColorStop(0, '#ffe98a');
  titleGrad.addColorStop(1, '#f58a1f');
  ctx.fillStyle = titleGrad;
  ctx.fillText('🌼 MARIGOLD MOTORWAY 🌼', 0, 0);
  ctx.restore();
  ctx.font = 'bold ' + Math.min(34, viewW * 0.032) + 'px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('— Petal Kart Cup —', viewW / 2, viewH * 0.2 + 52);
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText('8 karts · 3 laps · gift-crate items · you start dead last', viewW / 2, viewH * 0.2 + 88);

  // Difficulty buttons.
  const bw = Math.min(190, viewW * 0.26);
  const bx = viewW / 2 - bw * 1.6;
  const by = viewH * 0.66;
  DIFFICULTIES.forEach((d, i) => {
    const x = bx + i * bw * 1.07;
    const selected = G.difficulty === i;
    ctx.fillStyle = selected ? '#f5a623' : 'rgba(16,24,20,0.72)';
    ctx.beginPath(); ctx.roundRect(x, by, bw, 52, 14); ctx.fill();
    ctx.strokeStyle = selected ? '#fff3d6' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x, by, bw, 52, 14); ctx.stroke();
    ctx.fillStyle = selected ? '#3a2200' : '#ffffff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText((i + 1) + ' · ' + d.name, x + bw / 2, by + 34);
  });

  const blink = Math.sin(time * 3.4) > -0.25;
  if (blink) {
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText('Press ENTER or click to race', viewW / 2, viewH * 0.66 + 104);
  }
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText('WASD / arrows drive · Shift drift · E use item · P pause · M mute', viewW / 2, viewH - 34);
  ctx.textAlign = 'left';
}

function drawPodium(time) {
  ctx.save();
  ctx.scale(1 / dpr, 1 / dpr);
  drawScene(time, 1);
  ctx.restore();
  ctx.fillStyle = 'rgba(10,24,16,0.45)';
  ctx.fillRect(0, 0, viewW, viewH);
  const order = standings();
  const cardW = Math.min(560, viewW * 0.9);
  const cardX = viewW / 2 - cardW / 2;
  const cardY = viewH * 0.1;
  panel(cardX, cardY, cardW, viewH * 0.78, 0.88);
  ctx.textAlign = 'center';
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText('🏆 PETAL CUP 🏆', viewW / 2, cardY + 62);
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  const verdict = G.finalPosition === 1 ? 'You lift the cup!' : 'You finished ' + ordinal(G.finalPosition);
  ctx.fillText(verdict, viewW / 2, cardY + 102);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('Race time ' + formatTime(G.raceTime) + ' · best lap ' + formatTime(G.bestLap) +
    (G.lapTimes.length ? ' · laps ' + G.lapTimes.map(formatTime).join(' / ') : ''), viewW / 2, cardY + 130);

  // Podium blocks for the top three.
  const heights = [118, 82, 58];
  const slots = [1, 0, 2]; // left silver, centre gold, right bronze
  const baseY = cardY + viewH * 0.78 - 118;
  slots.forEach((rank, col) => {
    const kart = order[rank];
    if (!kart) return;
    const bw = 118;
    const x = viewW / 2 + (col - 1) * (bw + 16) - bw / 2;
    const h = heights[rank];
    ctx.fillStyle = ['#f5c542', '#c9d1d9', '#d08a4e'][rank];
    ctx.beginPath(); ctx.roundRect(x, baseY - h, bw, h, 8); ctx.fill();
    ctx.fillStyle = 'rgba(40,26,4,0.9)';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText(String(rank + 1), x + bw / 2, baseY - h + 44);
    // Mini kart on top.
    ctx.save();
    ctx.translate(x + bw / 2, baseY - h - 26 + Math.sin(time * 3 + rank) * 3);
    ctx.scale(0.85, 0.85);
    ctx.fillStyle = kart.color;
    ctx.beginPath(); ctx.roundRect(-24, -16, 48, 32, 11); ctx.fill();
    ctx.fillStyle = kart.trim;
    ctx.beginPath(); ctx.roundRect(8, -13, 17, 26, 7); ctx.fill();
    ctx.fillStyle = '#f2c79b';
    ctx.beginPath(); ctx.arc(-3, 0, 9.5, 0, 7); ctx.fill();
    ctx.restore();
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillStyle = kart.id === 0 ? '#ffd94d' : '#ffffff';
    ctx.fillText(kart.name, x + bw / 2, baseY - h - 58);
  });

  // Full classification under the podium.
  ctx.font = '16px system-ui, sans-serif';
  order.forEach((kart, i) => {
    const y = baseY + 34 + i * 0; // single line summary below
    if (i === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(order.map((k, j) => (j + 1) + ' ' + k.name).join('   '), viewW / 2, y);
    }
  });
  if (Math.sin(time * 3.4) > -0.25) {
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText('Press ENTER to race again', viewW / 2, cardY + viewH * 0.78 - 26);
  }
  ctx.textAlign = 'left';
}

function drawScene(time, zoom) {
  ctx.save();
  ctx.scale(dpr, dpr);
  const shakeX = G.shake ? (rng() - 0.5) * G.shake : 0;
  const shakeY = G.shake ? (rng() - 0.5) * G.shake : 0;
  ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
  ctx.scale(zoom, zoom);
  ctx.translate(-G.camera.x, -G.camera.y);
  drawWorld(time);
  const sorted = [...G.karts].sort((a, b) => a.y - b.y);
  for (const kart of sorted) drawKart(kart, time);
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function draw(time) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#2c6e3e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (G.state === 'title') {
    ctx.save();
    ctx.scale(dpr, dpr);
    drawTitle(time);
    ctx.restore();
    return;
  }
  const zoom = clamp(Math.min(viewW / 1250, viewH / 760), 0.55, 1.15);
  drawScene(time, zoom);
  ctx.save();
  ctx.scale(dpr, dpr);
  drawHUD(time);
  if (G.state === 'countdown') drawCountdown();
  if (G.state === 'paused') {
    ctx.fillStyle = 'rgba(10,24,16,0.55)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.textAlign = 'center';
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('PAUSED', viewW / 2, viewH / 2);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('P to resume · R to restart', viewW / 2, viewH / 2 + 44);
    ctx.textAlign = 'left';
  }
  if (G.state === 'finished') {
    ctx.restore();
    ctx.save();
    ctx.scale(dpr, dpr);
    // Podium draws its own scene; avoid double HUD by clearing first.
    ctx.fillStyle = '#2c6e3e';
    ctx.fillRect(0, 0, viewW, viewH);
    drawPodium(time);
  }
  ctx.restore();
}

// ------------------------------------------------------------ shot poses ---
function applyShotPose() {
  resetRace();
  if (SHOT === 'title') {
    G.state = 'title';
    return;
  }
  if (SHOT === 'grid') {
    G.state = 'countdown';
    G.countdown = 2.6;
    G.countdownStep = 2;
    const p = G.karts[0];
    G.camera.x = p.x; G.camera.y = p.y;
    return;
  }
  if (SHOT === 'race') {
    G.state = 'racing';
    G.raceTime = 74.2;
    G.playerItem = 'chili';
    G.karts.forEach((kart, i) => {
      const spread = [0, 260, 190, 120, 60, -90, -180, -300][i];
      const lat = [0, -70, 65, -40, 80, -85, 45, -20][i];
      const dist = TRACK_LENGTH * 1.42 + spread;
      const p = trackPoint(dist, lat);
      kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
      kart.total = dist;
      kart.lateral = lat;
      kart.speed = 430;
      kart.sampleIndex = nearestSample(p.x, p.y, 0).index;
      if (i === 0) kart.boost = 1.2;
      if (i === 2) kart.shield = 4;
    });
    G.lapStart = G.raceTime - 31;
    G.bestLap = 41.8;
    const p = G.karts[0];
    G.camera.x = p.x; G.camera.y = p.y;
    return;
  }
  if (SHOT === 'finish') {
    G.state = 'racing';
    G.raceTime = 128.4;
    G.lapTimes = [43.1, 42.2];
    G.bestLap = 42.2;
    G.karts.forEach((kart, i) => {
      const spread = [30, -160, -260, -380, -520, -700, -900, -1150][i];
      const lat = [0, -60, 55, -30, 70, -80, 40, -15][i];
      const dist = TRACK_LENGTH * 3 + spread;
      const p = trackPoint(dist, lat);
      kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
      kart.total = dist;
      kart.lateral = lat;
      kart.speed = 380;
      kart.sampleIndex = nearestSample(p.x, p.y, 0).index;
    });
    const p = G.karts[0];
    G.camera.x = p.x; G.camera.y = p.y;
    finishRace();
  }
}

// ----------------------------------------------------------------- loop ---
resetRace();
if (SHOT) applyShotPose();

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!SHOT) update(dt);
  draw(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Hooks for the headless play-test.
window.__marigold = {
  G,
  trackLength: TRACK_LENGTH,
  trackPoint,
  playerLap,
  playerPosition,
  playerWrongWay,
};
