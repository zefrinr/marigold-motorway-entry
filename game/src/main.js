// Marigold Motorway — Petal Kart Cup
// An original top-down kart racer: eight karts on a flower-festival circuit,
// countdown grid start, drifting, item pickups (chili boost, bubble shield,
// soap slick, golden bell), three laps, live positions, a minimap, and a
// results podium. Procedural canvas art, generated WebAudio, no network.
import { KartAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280;
let H = 720;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.floor(W * dpr);
  canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---------- deterministic rng ----------
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const seed = parseInt(params.get('seed') || '7', 10) || 7;
const rng = mulberry(seed * 7919 + 13);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// ---------- track: a closed Catmull-Rom loop ----------
const CONTROL = [
  [0, -920], [620, -880], [1040, -470], [880, 30], [1140, 470], [720, 860],
  [160, 700], [-240, 960], [-810, 700], [-640, 190], [-1060, -170], [-760, -660],
];
const SAMPLES = 1400;
const track = []; // {x, y, tx, ty, s}
let trackLength = 0;
{
  const pts = CONTROL.map(([x, y]) => ({ x, y }));
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < SAMPLES; i++) {
    const u = (i / SAMPLES) * n;
    const i0 = Math.floor(u) % n;
    const t = u - Math.floor(u);
    const p0 = pts[(i0 + n - 1) % n];
    const p1 = pts[i0];
    const p2 = pts[(i0 + 1) % n];
    const p3 = pts[(i0 + 2) % n];
    const t2 = t * t;
    const t3 = t2 * t;
    raw.push({
      x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
      y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    });
  }
  let s = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const prev = raw[(i + SAMPLES - 1) % SAMPLES];
    const next = raw[(i + 1) % SAMPLES];
    if (i > 0) s += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y);
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    track.push({ x: raw[i].x, y: raw[i].y, tx: dx / len, ty: dy / len, s });
  }
  trackLength = s + Math.hypot(raw[0].x - raw[SAMPLES - 1].x, raw[0].y - raw[SAMPLES - 1].y);
}
const TRACK_HALF = 104; // half road width
const LAPS = 3;

function trackPoint(sDist, lateral) {
  const wrapped = ((sDist % trackLength) + trackLength) % trackLength;
  // binary search the sample at or before wrapped
  let lo = 0;
  let hi = SAMPLES - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (track[mid].s <= wrapped) lo = mid; else hi = mid - 1;
  }
  const a = track[lo];
  const b = track[(lo + 1) % SAMPLES];
  const segLen = ((b.s - a.s) + trackLength) % trackLength || 1;
  const t = clamp((wrapped - a.s) / segLen, 0, 1);
  const x = lerp(a.x, b.x, t);
  const y = lerp(a.y, b.y, t);
  let tx = lerp(a.tx, b.tx, t);
  let ty = lerp(a.ty, b.ty, t);
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl; ty /= tl;
  return { x: x - ty * lateral, y: y + tx * lateral, tx, ty, angle: Math.atan2(ty, tx), index: lo };
}

// curvature ahead (radians of heading change over the next stretch)
function curvatureAt(sDist) {
  const a = trackPoint(sDist, 0).angle;
  const b = trackPoint(sDist + 190, 0).angle;
  return Math.abs(angDiff(b, a));
}

// ---------- scenery (seeded, placed off the road) ----------
const trees = [];
const lanterns = [];
const flowerBeds = [];
const tents = [];
{
  const r = mulberry(4242);
  for (let i = 0; i < SAMPLES; i += 23) {
    const p = track[i];
    for (const side of [-1, 1]) {
      if (r() < 0.42) continue;
      const off = TRACK_HALF + 55 + r() * 260;
      trees.push({
        x: p.x - p.ty * side * off + (r() - 0.5) * 60,
        y: p.y + p.tx * side * off + (r() - 0.5) * 60,
        rad: 26 + r() * 30,
        hue: r(),
      });
    }
  }
  for (let i = 0; i < SAMPLES; i += 58) {
    const p = track[i];
    for (const side of [-1, 1]) {
      lanterns.push({
        x: p.x - p.ty * side * (TRACK_HALF + 26),
        y: p.y + p.tx * side * (TRACK_HALF + 26),
        hue: (i / 58 + (side > 0 ? 2 : 0)) % 5,
      });
    }
  }
  for (let i = 0; i < 90; i++) {
    const p = track[Math.floor(r() * SAMPLES)];
    const side = r() < 0.5 ? -1 : 1;
    const off = TRACK_HALF + 40 + r() * 190;
    flowerBeds.push({
      x: p.x - p.ty * side * off,
      y: p.y + p.tx * side * off,
      rad: 30 + r() * 55,
      hue: r(),
    });
  }
  for (let i = 0; i < 7; i++) {
    const p = trackPoint(-330 + i * 125, 0);
    tents.push({ x: p.x - p.ty * -1 * (TRACK_HALF + 190), y: p.y + p.tx * -1 * (TRACK_HALF + 190), hue: i % 4, angle: p.angle });
    tents.push({ x: p.x - p.ty * 1 * (TRACK_HALF + 205), y: p.y + p.tx * 1 * (TRACK_HALF + 205), hue: (i + 2) % 4, angle: p.angle });
  }
}

// ---------- racers ----------
const ROSTER = [
  { name: 'YOU · Poppy', short: 'POPPY', body: '#e63b2e', trim: '#ffd23f', helmet: '#fff3d6' },
  { name: 'Basil', short: 'BASIL', body: '#2e9e5b', trim: '#d8f3dc', helmet: '#1b4332' },
  { name: 'Indigo', short: 'INDIGO', body: '#3a4fd8', trim: '#a5d8ff', helmet: '#e7f5ff' },
  { name: 'Saffron', short: 'SAFFRON', body: '#f08c00', trim: '#ffe8cc', helmet: '#7a3b00' },
  { name: 'Violet', short: 'VIOLET', body: '#862e9c', trim: '#e5dbff', helmet: '#f3d9fa' },
  { name: 'Lagoon', short: 'LAGOON', body: '#1098ad', trim: '#c5f6fa', helmet: '#083b4c' },
  { name: 'Cocoa', short: 'COCOA', body: '#8a5a2b', trim: '#ffe3b3', helmet: '#3d2408' },
  { name: 'Petal', short: 'PETAL', body: '#e64980', trim: '#ffd6e7', helmet: '#fff0f6' },
];
const ITEMS = {
  chili: { label: 'CHILI BOOST', icon: '🌶', color: '#e63b2e' },
  bubble: { label: 'BUBBLE SHIELD', icon: '🫧', color: '#4dabf7' },
  slick: { label: 'SOAP SLICK', icon: '🧼', color: '#9775fa' },
  bell: { label: 'GOLDEN BELL', icon: '🔔', color: '#fab005' },
};
const DIFFS = [
  { name: 'PICNIC', ai: 0.90 },
  { name: 'FESTIVAL', ai: 0.97 },
  { name: 'GRAND PRIX', ai: 1.03 },
];

const audio = new KartAudio();
const G = {
  state: 'title', // title | countdown | race | finished
  paused: false,
  difficulty: 1,
  time: 0,
  raceTime: 0,
  countdown: 0,
  lastCount: 4,
  message: '',
  messageT: 0,
  karts: [],
  itemBoxes: [],
  slicks: [],
  particles: [],
  skids: [],
  floaters: [],
  playerItem: null,
  itemsUsed: 0,
  lapTimes: [],
  lapStart: 0,
  finalPosition: 0,
  finishOrder: [],
  shake: 0,
  shotMode: params.get('shot') || '',
};

function makeKart(i, slot) {
  const row = Math.floor(slot / 2);
  const lat = slot % 2 === 0 ? -46 : 46;
  const s0 = -55 - row * 76 - (slot === 7 ? 12 : 0);
  const p = trackPoint(s0, lat);
  return {
    idx: i,
    isPlayer: i === 0,
    ...ROSTER[i],
    x: p.x, y: p.y,
    vx: 0, vy: 0,
    angle: p.angle,
    total: s0,
    lateral: lat,
    latTarget: lat,
    speed: 0,
    baseSpeed: 318 + rng() * 26,
    wobble: rng() * TAU,
    boostT: 0,
    shieldT: 0,
    spinT: 0,
    drift: 0,
    finishedAt: 0,
    sampleIndex: p.index,
    offroad: false,
    wheelSpin: 0,
  };
}

function resetRace() {
  // Player starts last on the grid: seven rivals to pass in three laps.
  const slots = [7, 0, 1, 2, 3, 4, 5, 6];
  G.karts = ROSTER.map((_, i) => makeKart(i, slots[i]));
  G.itemBoxes = [];
  for (let row = 0; row < 9; row++) {
    const s = 260 + row * (trackLength / 9);
    for (const lat of [-58, 0, 58]) {
      const p = trackPoint(s, lat);
      G.itemBoxes.push({ x: p.x, y: p.y, s, lat, active: true, respawn: 0, spin: rng() * TAU });
    }
  }
  G.slicks = [];
  G.particles = [];
  G.skids = [];
  G.floaters = [];
  G.playerItem = null;
  G.itemsUsed = 0;
  G.lapTimes = [];
  G.lapStart = 0;
  G.raceTime = 0;
  G.finalPosition = 0;
  G.finishOrder = [];
  G.message = '';
  G.messageT = 0;
  G.paused = false;
}
resetRace();

const player = () => G.karts[0];
const sortedKarts = () => [...G.karts].sort((a, b) => {
  if (a.finishedAt && b.finishedAt) return a.finishedAt - b.finishedAt;
  if (a.finishedAt) return -1;
  if (b.finishedAt) return 1;
  return b.total - a.total;
});
const playerPosition = () => sortedKarts().indexOf(player()) + 1;
const playerLap = () => clamp(Math.floor(player().total / trackLength) + 1, 1, LAPS);

function say(msg, dur = 2.2) {
  G.message = msg;
  G.messageT = dur;
  statusEl.textContent = msg;
}

function startCountdown() {
  resetRace();
  G.state = 'countdown';
  G.countdown = 3.6;
  G.lastCount = 4;
  audio.ensure();
}

// ---------- input ----------
const keys = {};
let mouseSteer = 0;
let mouseDown = false;
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  audio.ensure();
  if (k === 'm') audio.setMuted(!audio.muted);
  if (k === 'p' && (G.state === 'race' || G.state === 'countdown')) G.paused = !G.paused;
  if (k === 'enter' || k === ' ') {
    if (G.state === 'title') startCountdown();
    else if (G.state === 'finished') startCountdown();
  }
  if (k === 'r' && G.state !== 'title') startCountdown();
  if ((k === 'e' || k === 'f') && G.state === 'race') useItem();
  if (k >= '1' && k <= '3' && G.state === 'title') G.difficulty = Number(k) - 1;
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('pointerdown', (e) => {
  audio.ensure();
  mouseDown = true;
  const x = e.clientX;
  const y = e.clientY;
  for (const b of buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      b.action();
      return;
    }
  }
  if (G.state === 'race') mouseSteer = x < W / 2 ? -1 : 1;
});
window.addEventListener('pointerup', () => { mouseDown = false; mouseSteer = 0; });
canvas.addEventListener('pointermove', (e) => {
  if (mouseDown && G.state === 'race') mouseSteer = e.clientX < W / 2 ? -1 : 1;
});
let buttons = [];

const input = () => ({
  up: keys['arrowup'] || keys['w'],
  down: keys['arrowdown'] || keys['s'],
  left: keys['arrowleft'] || keys['a'],
  right: keys['arrowright'] || keys['d'],
  drift: keys['shift'] || keys[' '],
});

// ---------- items ----------
function grantItem() {
  const roll = rng();
  G.playerItem = roll < 0.42 ? 'chili' : roll < 0.68 ? 'bubble' : roll < 0.9 ? 'slick' : 'bell';
  say('Picked up ' + ITEMS[G.playerItem].label + ' — press E!', 1.8);
  audio.pickup();
}

function useItem() {
  if (!G.playerItem || G.state !== 'race') return;
  const p = player();
  const item = G.playerItem;
  G.playerItem = null;
  G.itemsUsed++;
  if (item === 'chili' || item === 'bell') {
    p.boostT = item === 'bell' ? 2.6 : 1.9;
    if (item === 'bell') p.shieldT = 6;
    say(item === 'bell' ? 'GOLDEN BELL — boost + shield!' : 'CHILI BOOST!', 1.4);
    audio.boost();
  } else if (item === 'bubble') {
    p.shieldT = 8;
    say('BUBBLE SHIELD up!', 1.4);
    audio.shield();
  } else if (item === 'slick') {
    const bx = p.x - Math.cos(p.angle) * 46;
    const by = p.y - Math.sin(p.angle) * 46;
    G.slicks.push({ x: bx, y: by, life: 22, owner: 0, armT: 1.2 });
    say('SOAP SLICK dropped!', 1.4);
    audio.slick();
  }
}

function spinKart(kart, cause) {
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    addFloater(kart.x, kart.y - 40, 'SHIELD SAVED ' + kart.short + '!', '#74c0fc');
    return;
  }
  kart.spinT = 1.15;
  kart.speed *= 0.25;
  kart.vx *= 0.25;
  kart.vy *= 0.25;
  addFloater(kart.x, kart.y - 40, kart.short + ' SPUN OUT!', '#ffd43b');
  if (kart.isPlayer) {
    say('You spun out on ' + cause + '!', 1.8);
    G.shake = 7;
    audio.spin();
  }
}

function addFloater(x, y, text, color) {
  G.floaters.push({ x, y, text, color, life: 1.6 });
}
function burst(x, y, color, n, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const a = rng() * TAU;
    const v = speed * (0.3 + rng() * 0.7);
    G.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: life * (0.5 + rng() * 0.5), maxLife: life, color, size: size * (0.6 + rng() * 0.8),
    });
  }
}

// ---------- simulation ----------
function nearestSample(kart) {
  // local search around the last known sample
  let best = kart.sampleIndex;
  let bestD = Infinity;
  for (let o = -90; o <= 90; o++) {
    const i = (kart.sampleIndex + o + SAMPLES) % SAMPLES;
    const dx = kart.x - track[i].x;
    const dy = kart.y - track[i].y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

function updatePlayer(dt) {
  const p = player();
  const inp = input();
  const steer = (inp.left ? -1 : 0) + (inp.right ? 1 : 0) + mouseSteer;
  const fwdX = Math.cos(p.angle);
  const fwdY = Math.sin(p.angle);
  const fwdSpeed = p.vx * fwdX + p.vy * fwdY;
  p.speed = fwdSpeed;

  if (p.spinT > 0) {
    p.spinT -= dt;
    p.angle += dt * 9;
    p.vx *= Math.pow(0.12, dt);
    p.vy *= Math.pow(0.12, dt);
  } else {
    const speedRatio = clamp(Math.abs(fwdSpeed) / 360, 0, 1);
    const drifting = inp.drift && Math.abs(fwdSpeed) > 130 && steer !== 0;
    p.drift = lerp(p.drift, drifting ? steer : 0, 1 - Math.pow(0.001, dt));
    const turnRate = (drifting ? 2.9 : 2.15) * clamp(speedRatio * 1.6, 0, 1) * (fwdSpeed < 0 ? -1 : 1);
    p.angle += steer * turnRate * dt;

    const boost = p.boostT > 0;
    const maxSpeed = (p.offroad ? 175 : 362) + (boost ? 150 : 0);
    if (inp.up || mouseDown) {
      const power = boost ? 520 : 330;
      p.vx += Math.cos(p.angle) * power * dt;
      p.vy += Math.sin(p.angle) * power * dt;
    }
    if (inp.down) {
      if (fwdSpeed > 25) {
        p.vx -= Math.cos(p.angle) * 460 * dt;
        p.vy -= Math.sin(p.angle) * 460 * dt;
      } else {
        p.vx -= Math.cos(p.angle) * 190 * dt;
        p.vy -= Math.sin(p.angle) * 190 * dt;
      }
    }
    // grip: kill lateral velocity (less while drifting, so the kart slides)
    const fx = Math.cos(p.angle);
    const fy = Math.sin(p.angle);
    const f = p.vx * fx + p.vy * fy;
    let lx = p.vx - fx * f;
    let ly = p.vy - fy * f;
    const grip = drifting ? 1.6 : 7.5;
    const keep = Math.pow(0.5, grip * dt);
    lx *= keep; ly *= keep;
    let nf = f;
    if (nf > maxSpeed) nf = lerp(nf, maxSpeed, 1 - Math.pow(0.02, dt));
    if (nf < -120) nf = -120;
    p.vx = fx * nf + lx;
    p.vy = fy * nf + ly;
    // rolling drag
    const drag = p.offroad ? 0.55 : 0.16;
    p.vx *= Math.pow(1 - drag, dt);
    p.vy *= Math.pow(1 - drag, dt);
    if (drifting && rng() < 0.75) {
      burst(p.x - fx * 22, p.y - fy * 22, 'rgba(255,255,255,0.85)', 2, 46, 0.55, 7);
      G.skids.push({ x: p.x - fx * 20 - fy * 14, y: p.y - fy * 20 + fx * 14, life: 5 });
      G.skids.push({ x: p.x - fx * 20 + fy * 14, y: p.y - fy * 20 - fx * 14, life: 5 });
    }
    if (boost) {
      burst(p.x - fx * 30, p.y - fy * 30, rng() < 0.5 ? '#ff922b' : '#ffd43b', 3, 90, 0.32, 9);
    }
  }
  if (p.boostT > 0) p.boostT -= dt;
  if (p.shieldT > 0) p.shieldT -= dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.wheelSpin += fwdSpeed * dt * 0.05;

  // progress + offroad from nearest centreline sample
  const near = nearestSample(p);
  const prevS = track[p.sampleIndex].s;
  const newS = track[near.index].s;
  let delta = newS - prevS;
  if (delta > trackLength / 2) delta -= trackLength;
  if (delta < -trackLength / 2) delta += trackLength;
  const oldLap = playerLap();
  p.total += delta;
  p.sampleIndex = near.index;
  p.offroad = near.dist > TRACK_HALF - 6;
  // hay-bale soft wall far off the road
  if (near.dist > TRACK_HALF + 150) {
    const c = track[near.index];
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const d = Math.hypot(dx, dy) || 1;
    p.x = c.x + (dx / d) * (TRACK_HALF + 150);
    p.y = c.y + (dy / d) * (TRACK_HALF + 150);
    p.vx *= 0.6; p.vy *= 0.6;
  }
  const newLap = playerLap();
  if (newLap > oldLap && p.total < LAPS * trackLength) {
    G.lapTimes.push(G.raceTime - G.lapStart);
    G.lapStart = G.raceTime;
    say(newLap === LAPS ? 'FINAL LAP!' : 'LAP ' + newLap + ' of ' + LAPS, 2.0);
    audio.lap();
  }
}

function updateAI(kart, dt) {
  if (kart.finishedAt) {
    kart.total += 120 * dt; // victory roll past the line
  } else if (kart.spinT > 0) {
    kart.spinT -= dt;
    kart.speed = lerp(kart.speed, 40, dt * 3);
    kart.total += kart.speed * dt;
    kart.angle += dt * 8;
  } else {
    const curve = curvatureAt(kart.total + 60);
    let target = kart.baseSpeed * DIFFS[G.difficulty].ai * (1 - clamp(curve * 0.55, 0, 0.34));
    // gentle rubber-banding keeps the pack in the fight
    const gap = kart.total - player().total;
    if (gap < -650) target += 26;
    if (gap > 650) target -= 22;
    if (kart.boostT > 0) { target += 130; kart.boostT -= dt; }
    kart.speed = lerp(kart.speed, target, 1 - Math.pow(0.05, dt));
    kart.total += kart.speed * dt;
    // racing line: swing toward the inside, avoid neighbours a little
    kart.wobble += dt * 0.35;
    kart.latTarget = Math.sin(kart.wobble + kart.idx * 1.7) * 52;
    for (const other of G.karts) {
      if (other === kart) continue;
      const ds = other.total - kart.total;
      if (ds > 0 && ds < 95 && Math.abs(other.lateral - kart.lateral) < 42) {
        kart.latTarget = clamp(kart.lateral + (kart.lateral <= other.lateral ? -46 : 46), -72, 72);
        if (ds < 46) kart.speed = Math.min(kart.speed, (other.speed || 300) + 14);
      }
    }
    kart.lateral = lerp(kart.lateral, kart.latTarget, 1 - Math.pow(0.08, dt));
    // rivals grab boosts sometimes
    if (rng() < dt * 0.012 && kart.total > 0) kart.boostT = 1.4;
  }
  if (kart.shieldT > 0) kart.shieldT -= dt;
  const p = trackPoint(kart.total, kart.lateral);
  kart.x = p.x;
  kart.y = p.y;
  if (kart.spinT <= 0) kart.angle = p.angle + clamp((kart.latTarget - kart.lateral) * 0.004, -0.22, 0.22);
  kart.sampleIndex = p.index;
  kart.wheelSpin += kart.speed * dt * 0.05;
  if (kart.boostT > 0 && rng() < 0.6) {
    burst(kart.x - Math.cos(kart.angle) * 30, kart.y - Math.sin(kart.angle) * 30, '#ffa94d', 2, 70, 0.3, 8);
  }
  if (!kart.finishedAt && kart.total >= LAPS * trackLength) {
    kart.finishedAt = G.raceTime;
    G.finishOrder.push(kart);
    addFloater(kart.x, kart.y - 46, kart.short + ' FINISHED!', '#ffe066');
  }
}

function updateCollisions(dt) {
  const p = player();
  for (const kart of G.karts) {
    if (kart.isPlayer) continue;
    const dx = p.x - kart.x;
    const dy = p.y - kart.y;
    const d = Math.hypot(dx, dy);
    if (d > 0 && d < 52) {
      const push = (52 - d) / 2;
      p.x += (dx / d) * push;
      p.y += (dy / d) * push;
      p.vx += (dx / d) * 60 * dt * 8;
      p.vy += (dy / d) * 60 * dt * 8;
      if (Math.abs(p.speed) > 200) { audio.bump(); G.shake = Math.max(G.shake, 3); }
      burst((p.x + kart.x) / 2, (p.y + kart.y) / 2, '#ffe8cc', 4, 80, 0.3, 5);
    }
  }
  // item pickups
  for (const box of G.itemBoxes) {
    if (!box.active) {
      box.respawn -= dt;
      if (box.respawn <= 0) box.active = true;
      continue;
    }
    box.spin += dt * 2.4;
    if (!G.playerItem && Math.hypot(p.x - box.x, p.y - box.y) < 46) {
      box.active = false;
      box.respawn = 9;
      grantItem();
      burst(box.x, box.y, '#ffd43b', 14, 130, 0.5, 6);
    }
  }
  // soap slicks
  for (const slick of G.slicks) {
    slick.life -= dt;
    if (slick.armT > 0) slick.armT -= dt;
    if (slick.armT <= 0 && Math.hypot(p.x - slick.x, p.y - slick.y) < 38 && p.spinT <= 0) {
      slick.life = 0;
      spinKart(p, 'a soap slick');
    }
    for (const kart of G.karts) {
      if (kart.isPlayer || kart.spinT > 0 || kart.finishedAt) continue;
      if (Math.hypot(kart.x - slick.x, kart.y - slick.y) < 38) {
        slick.life = 0;
        spinKart(kart, 'soap');
        break;
      }
    }
  }
  G.slicks = G.slicks.filter((s) => s.life > 0);
}

function finishRace() {
  const p = player();
  p.finishedAt = G.raceTime;
  G.lapTimes.push(G.raceTime - G.lapStart);
  G.finishOrder.push(p);
  G.finalPosition = G.finishOrder.length;
  G.state = 'finished';
  const ord = ['1st', '2nd', '3rd'][G.finalPosition - 1] || G.finalPosition + 'th';
  say('FINISH — ' + ord + ' place!', 4);
  audio.fanfare();
  for (let i = 0; i < 5; i++) {
    burst(p.x + (rng() - 0.5) * 260, p.y + (rng() - 0.5) * 260,
      ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2'][i], 34, 220, 1.5, 7);
  }
}

function update(dt) {
  G.time += dt;
  if (G.messageT > 0) G.messageT -= dt;
  for (const pt of G.particles) {
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= Math.pow(0.1, dt);
    pt.vy *= Math.pow(0.1, dt);
  }
  G.particles = G.particles.filter((pt) => pt.life > 0);
  for (const sk of G.skids) sk.life -= dt;
  G.skids = G.skids.filter((sk) => sk.life > 0);
  for (const f of G.floaters) { f.life -= dt; f.y -= dt * 34; }
  G.floaters = G.floaters.filter((f) => f.life > 0);
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 16);

  if (G.paused) return;
  if (G.state === 'countdown') {
    G.countdown -= dt;
    const count = Math.ceil(G.countdown - 0.6);
    if (count !== G.lastCount && count >= 0) {
      G.lastCount = count;
      audio.countBeep(count === 0);
      if (count === 0) say('GO!', 1.1);
    }
    if (G.countdown <= 0.6) {
      G.state = 'race';
      G.lapStart = 0;
    }
    // revving wobble on the grid
    for (const kart of G.karts) kart.wheelSpin += dt * 2;
  } else if (G.state === 'race') {
    G.raceTime += dt;
    updatePlayer(dt);
    for (const kart of G.karts) if (!kart.isPlayer) updateAI(kart, dt);
    updateCollisions(dt);
    if (player().total >= LAPS * trackLength && !player().finishedAt) finishRace();
  } else if (G.state === 'finished') {
    G.raceTime += dt;
    // coast to a stop while rivals roll home
    const p = player();
    p.vx *= Math.pow(0.25, dt);
    p.vy *= Math.pow(0.25, dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    for (const kart of G.karts) if (!kart.isPlayer) updateAI(kart, dt);
    if (rng() < dt * 2.2) {
      burst(p.x + (rng() - 0.5) * 420, p.y + (rng() - 0.5) * 320,
        ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7'][Math.floor(rng() * 4)], 18, 180, 1.2, 6);
    }
  }
  const p = player();
  audio.engineUpdate(clamp(Math.abs(p.speed) / 420, 0, 1), G.state === 'race' || G.state === 'countdown');
  audio.music(dt, G.state === 'race');
}

// ---------- rendering ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function panel(x, y, w, h, fill) {
  ctx.fillStyle = fill || 'rgba(16,32,22,0.78)';
  roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 800) + ' ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function shadowText(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 800) + ' ' + size + 'px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillText(str, x + 3, y + 3);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
const fmtTime = (t) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
};

function drawWorld(cam) {
  // meadow
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#3f9142');
  grad.addColorStop(1, '#2c6e35');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2 + (rng() - 0.5) * G.shake, H * 0.64 + (rng() - 0.5) * G.shake);
  ctx.rotate(-cam.angle - Math.PI / 2);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);
  const viewR = Math.hypot(W, H) / cam.scale;

  // mown stripes + grass speckles in world space
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  const stripe = 190;
  const x0 = Math.floor((cam.x - viewR) / stripe) * stripe;
  for (let x = x0; x < cam.x + viewR; x += stripe * 2) {
    ctx.fillRect(x, cam.y - viewR, stripe, viewR * 2);
  }
  for (const bed of flowerBeds) {
    if (Math.hypot(bed.x - cam.x, bed.y - cam.y) > viewR) continue;
    const cols = ['#ffd43b', '#ff8787', '#da77f2', '#ffa8a8'];
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.arc(bed.x, bed.y, bed.rad, 0, TAU); ctx.fill();
    const r = mulberry(Math.floor(bed.x * 3 + bed.y));
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = cols[Math.floor(r() * 4)];
      const a = r() * TAU;
      const d = r() * bed.rad;
      ctx.beginPath();
      ctx.arc(bed.x + Math.cos(a) * d, bed.y + Math.sin(a) * d, 3.4, 0, TAU);
      ctx.fill();
    }
  }

  // track: kerbs, asphalt, edge lines, centre dashes
  const step = 4;
  const drawBand = (width, style, dash) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= SAMPLES; i += step) {
      const p = track[i % SAMPLES];
      if (Math.hypot(p.x - cam.x, p.y - cam.y) > viewR + 160) { pen = false; continue; }
      if (!pen) { ctx.moveTo(p.x, p.y); pen = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  };
  drawBand(TRACK_HALF * 2 + 34, '#c92a2a');
  // white kerb teeth over the red band
  ctx.lineCap = 'butt';
  for (let i = 0; i < SAMPLES; i += 14) {
    const p = track[i];
    if (Math.hypot(p.x - cam.x, p.y - cam.y) > viewR + 160) continue;
    if ((i / 14) % 2 === 0) continue;
    for (const side of [-1, 1]) {
      const ex = p.x - p.ty * side * (TRACK_HALF + 9);
      const ey = p.y + p.tx * side * (TRACK_HALF + 9);
      ctx.strokeStyle = '#f8f9fa';
      ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.moveTo(ex - p.tx * 26, ey - p.ty * 26);
      ctx.lineTo(ex + p.tx * 26, ey + p.ty * 26);
      ctx.stroke();
    }
  }
  drawBand(TRACK_HALF * 2, '#495057');
  drawBand(TRACK_HALF * 2 - 26, '#565e66');
  // edge lines
  for (const side of [-1, 1]) {
    ctx.strokeStyle = 'rgba(248,249,250,0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= SAMPLES; i += step) {
      const p = track[i % SAMPLES];
      const ex = p.x - p.ty * side * (TRACK_HALF - 8);
      const ey = p.y + p.tx * side * (TRACK_HALF - 8);
      if (Math.hypot(ex - cam.x, ey - cam.y) > viewR + 160) { pen = false; continue; }
      if (!pen) { ctx.moveTo(ex, ey); pen = true; } else ctx.lineTo(ex, ey);
    }
    ctx.stroke();
  }
  drawBand(6, 'rgba(255,212,59,0.75)', [34, 40]);

  // grid slots
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2);
    const lat = slot % 2 === 0 ? -46 : 46;
    const p = trackPoint(-55 - row * 76 - (slot === 7 ? 12 : 0), lat);
    if (Math.hypot(p.x - cam.x, p.y - cam.y) > viewR) continue;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-30, -24, 60, 48);
    ctx.restore();
  }

  // start/finish checkers + gantry posts
  {
    const p = trackPoint(0, 0);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    const cell = 17;
    for (let rI = 0; rI < 4; rI++) {
      for (let cI = 0; cI < 12; cI++) {
        ctx.fillStyle = (rI + cI) % 2 ? '#212529' : '#f8f9fa';
        ctx.fillRect(-cell * 2 + rI * cell, -TRACK_HALF + 4 + cI * ((TRACK_HALF * 2 - 8) / 12), cell, (TRACK_HALF * 2 - 8) / 12);
      }
    }
    ctx.restore();
  }

  // skid marks
  ctx.fillStyle = 'rgba(20,20,20,0.4)';
  for (const sk of G.skids) {
    ctx.globalAlpha = clamp(sk.life / 5, 0, 1) * 0.55;
    ctx.beginPath(); ctx.arc(sk.x, sk.y, 5, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // soap slicks
  for (const slick of G.slicks) {
    ctx.save();
    ctx.translate(slick.x, slick.y);
    ctx.fillStyle = 'rgba(151,117,250,0.55)';
    ctx.beginPath(); ctx.ellipse(0, 0, 34, 24, slick.x * 0.01, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(Math.sin(i * 2.4 + slick.x) * 20, Math.cos(i * 1.9) * 13, 4.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // item boxes: spinning gift crates with a star
  for (const box of G.itemBoxes) {
    if (!box.active) continue;
    if (Math.hypot(box.x - cam.x, box.y - cam.y) > viewR) continue;
    const bob = Math.sin(G.time * 3 + box.spin) * 4;
    ctx.save();
    ctx.translate(box.x, box.y + bob);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 22 - bob, 20, 7, 0, 0, TAU); ctx.fill();
    ctx.rotate(Math.sin(box.spin) * 0.35);
    const g = ctx.createLinearGradient(-20, -20, 20, 20);
    g.addColorStop(0, '#ffe066');
    g.addColorStop(0.5, '#fab005');
    g.addColorStop(1, '#f08c00');
    ctx.fillStyle = g;
    roundRect(-21, -21, 42, 42, 9);
    ctx.fill();
    ctx.strokeStyle = '#fff3bf';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#e63b2e';
    ctx.fillRect(-21, -5, 42, 10);
    ctx.fillRect(-5, -21, 10, 42);
    shadowText('?', 0, 1, 26, '#ffffff', 'center', 900);
    ctx.restore();
  }

  // tents by the start straight
  const tentCols = [['#e63b2e', '#fff5f5'], ['#1971c2', '#e7f5ff'], ['#f08c00', '#fff4e6'], ['#2b8a3e', '#ebfbee']];
  for (const tent of tents) {
    if (Math.hypot(tent.x - cam.x, tent.y - cam.y) > viewR) continue;
    ctx.save();
    ctx.translate(tent.x, tent.y);
    ctx.rotate(tent.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(5, 8, 44, 29, 0, 0, TAU); ctx.fill();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = tentCols[tent.hue][i % 2];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 42, (i / 6) * TAU, ((i + 1) / 6) * TAU);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#ffd43b';
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // trees (canopy blobs with blossom)
  for (const tree of trees) {
    if (Math.hypot(tree.x - cam.x, tree.y - cam.y) > viewR) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.beginPath(); ctx.ellipse(tree.x + 8, tree.y + 12, tree.rad, tree.rad * 0.72, 0, 0, TAU); ctx.fill();
    const greens = ['#2b8a3e', '#37b24d', '#40c057', '#2f9e44'];
    ctx.fillStyle = greens[Math.floor(tree.hue * 4) % 4];
    ctx.beginPath(); ctx.arc(tree.x, tree.y, tree.rad, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.arc(tree.x - tree.rad * 0.3, tree.y - tree.rad * 0.3, tree.rad * 0.55, 0, TAU); ctx.fill();
    if (tree.hue > 0.72) {
      ctx.fillStyle = '#ffa8c5';
      const r = mulberry(Math.floor(tree.x + tree.y * 2));
      for (let i = 0; i < 9; i++) {
        ctx.beginPath();
        ctx.arc(tree.x + (r() - 0.5) * tree.rad * 1.5, tree.y + (r() - 0.5) * tree.rad * 1.5, 4.5, 0, TAU);
        ctx.fill();
      }
    }
  }

  // festival lanterns on poles along the kerbs
  const lanternCols = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2'];
  for (const lan of lanterns) {
    if (Math.hypot(lan.x - cam.x, lan.y - cam.y) > viewR) continue;
    ctx.strokeStyle = '#5c3d1e';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(lan.x, lan.y + 14); ctx.lineTo(lan.x, lan.y - 8); ctx.stroke();
    ctx.fillStyle = lanternCols[lan.hue];
    ctx.beginPath(); ctx.ellipse(lan.x, lan.y - 16, 10, 13, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(lan.x - 3, lan.y - 20, 3.5, 5, 0, 0, TAU); ctx.fill();
  }

  // particles under karts (smoke) then karts sorted by y
  for (const pt of G.particles) {
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  const drawOrder = [...G.karts].sort((a, b) => a.y - b.y);
  for (const kart of drawOrder) drawKart(kart);

  // floating labels, counter-rotated so they read upright
  for (const f of G.floaters) {
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(cam.angle + Math.PI / 2);
    ctx.globalAlpha = clamp(f.life, 0, 1);
    shadowText(f.text, 0, 0, 21, f.color, 'center', 900);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawGantry(cam);
}

function drawKart(kart) {
  ctx.save();
  ctx.translate(kart.x, kart.y);
  // name tag for rivals (upright-ish: drawn before rotating the kart body)
  ctx.rotate(kart.angle);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(3, 7, 34, 22, 0, 0, TAU); ctx.fill();
  // wheels
  ctx.fillStyle = '#212529';
  const wheel = (x, y, w, h) => { roundRect(x - w / 2, y - h / 2, w, h, 4); ctx.fill(); };
  wheel(19, -19, 15, 10);
  wheel(19, 19, 15, 10);
  wheel(-19, -20, 17, 11);
  wheel(-19, 20, 17, 11);
  ctx.fillStyle = '#adb5bd';
  for (const [x, y] of [[19, -19], [19, 19], [-19, -20], [-19, 20]]) {
    ctx.beginPath(); ctx.arc(x, y, 3.6, 0, TAU); ctx.fill();
  }
  // body: nose, side pods, seat
  const bodyGrad = ctx.createLinearGradient(-30, 0, 34, 0);
  bodyGrad.addColorStop(0, kart.body);
  bodyGrad.addColorStop(1, kart.trim);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(36, 0);
  ctx.quadraticCurveTo(30, -13, 12, -15);
  ctx.lineTo(-16, -17);
  ctx.quadraticCurveTo(-30, -16, -30, -6);
  ctx.lineTo(-30, 6);
  ctx.quadraticCurveTo(-30, 16, -16, 17);
  ctx.lineTo(12, 15);
  ctx.quadraticCurveTo(30, 13, 36, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // racing stripe + number roundel
  ctx.fillStyle = kart.trim;
  ctx.fillRect(-28, -4, 56, 8);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(14, 0, 9.5, 0, TAU); ctx.fill();
  ctx.save();
  ctx.translate(14, 0);
  ctx.rotate(Math.PI / 2);
  text(String(kart.idx + 1), 0, 1, 13, '#212529', 'center', 900);
  ctx.restore();
  // spoiler
  ctx.fillStyle = kart.body;
  roundRect(-36, -22, 9, 44, 3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.stroke();
  // seat + driver
  ctx.fillStyle = '#343a40';
  roundRect(-20, -11, 22, 22, 6);
  ctx.fill();
  ctx.fillStyle = kart.body; // suit shoulders
  ctx.beginPath(); ctx.ellipse(-6, 0, 11, 13, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = kart.helmet;
  ctx.beginPath(); ctx.arc(-4, 0, 10.5, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = kart.trim; // helmet stripe
  ctx.fillRect(-14, -3, 20, 6);
  ctx.fillStyle = '#212529'; // visor
  ctx.beginPath(); ctx.ellipse(4, 0, 4.5, 7.5, 0, 0, TAU); ctx.fill();
  // steering wheel + arms
  ctx.strokeStyle = '#212529';
  ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.arc(9, 0, 6.5, 0, TAU); ctx.stroke();
  // exhausts
  ctx.fillStyle = '#868e96';
  ctx.fillRect(-34, -12, 7, 5);
  ctx.fillRect(-34, 7, 7, 5);
  if (kart.boostT > 0) {
    const flame = 26 + Math.sin(G.time * 40 + kart.idx) * 8;
    const fg = ctx.createLinearGradient(-34, 0, -34 - flame, 0);
    fg.addColorStop(0, '#fff3bf');
    fg.addColorStop(0.45, '#ff922b');
    fg.addColorStop(1, 'rgba(230,59,46,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-34, -9);
    ctx.lineTo(-34 - flame, 0);
    ctx.lineTo(-34, 9);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  if (kart.shieldT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    ctx.strokeStyle = 'rgba(116,192,252,0.9)';
    ctx.fillStyle = 'rgba(116,192,252,0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 44 + Math.sin(G.time * 5) * 2.5, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.ellipse(-16, -20, 9, 5, -0.6, 0, TAU); ctx.fill();
    ctx.restore();
  }
  if (kart.isPlayer) {
    // bouncing marker so the player is unmistakable
    ctx.save();
    ctx.translate(kart.x, kart.y - 58 + Math.sin(G.time * 4) * 4);
    ctx.fillStyle = '#ffd43b';
    ctx.strokeStyle = '#7a4d00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 14); ctx.lineTo(-11, -4); ctx.lineTo(11, -4);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

// Start gantry drawn in screen space when the line is in view: two posts and
// a banner, projected from world points.
function project(cam, x, y) {
  const dx = x - cam.x;
  const dy = y - cam.y;
  const rot = -cam.angle - Math.PI / 2;
  const rx = dx * Math.cos(rot) - dy * Math.sin(rot);
  const ry = dx * Math.sin(rot) + dy * Math.cos(rot);
  return { x: W / 2 + rx * cam.scale, y: H * 0.64 + ry * cam.scale };
}
function drawGantry(cam) {
  const a = trackPoint(0, -(TRACK_HALF + 34));
  const b = trackPoint(0, TRACK_HALF + 34);
  const pa = project(cam, a.x, a.y);
  const pb = project(cam, b.x, b.y);
  if (pa.x < -260 && pb.x < -260) return;
  if (pa.x > W + 260 && pb.x > W + 260) return;
  if (pa.y < -220 && pb.y < -220) return;
  if (pa.y > H + 220 && pb.y > H + 220) return;
  const lift = 118;
  ctx.strokeStyle = '#5c3d1e';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pa.x, pa.y - lift); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(pb.x, pb.y); ctx.lineTo(pb.x, pb.y - lift); ctx.stroke();
  // banner with checker trim
  const x0 = Math.min(pa.x, pb.x);
  const x1 = Math.max(pa.x, pb.x);
  const yTop = Math.min(pa.y, pb.y) - lift - 30;
  const grad = ctx.createLinearGradient(x0, yTop, x1, yTop);
  grad.addColorStop(0, '#c2255c');
  grad.addColorStop(0.5, '#e64980');
  grad.addColorStop(1, '#c2255c');
  ctx.fillStyle = grad;
  roundRect(x0 - 8, yTop, (x1 - x0) + 16, 46, 10);
  ctx.fill();
  ctx.strokeStyle = '#ffd6e7';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  const cell = 11;
  for (let i = 0; i * cell < (x1 - x0) + 16; i++) {
    ctx.fillStyle = i % 2 ? '#212529' : '#f8f9fa';
    ctx.fillRect(x0 - 8 + i * cell, yTop + 38, cell, 8);
  }
  shadowText('🌼 MARIGOLD MOTORWAY 🌼', (x0 + x1) / 2, yTop + 20, clamp((x1 - x0) / 15, 17, 30), '#ffffff', 'center', 900);
}

function drawMinimap() {
  const mw = 196;
  const mh = 168;
  const x = W - mw - 18;
  const y = 96;
  panel(x, y, mw, mh, 'rgba(13,38,24,0.72)');
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const p of track) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const sc = Math.min((mw - 26) / (maxX - minX), (mh - 44) / (maxY - minY));
  const ox = x + mw / 2 - ((minX + maxX) / 2) * sc;
  const oy = y + (mh - 22) / 2 - ((minY + maxY) / 2) * sc;
  ctx.strokeStyle = '#e9ecef';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i <= SAMPLES; i += 10) {
    const p = track[i % SAMPLES];
    const px = ox + p.x * sc;
    const py = oy + p.y * sc;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.strokeStyle = '#495057';
  ctx.lineWidth = 4;
  ctx.stroke();
  const start = trackPoint(0, 0);
  ctx.fillStyle = '#ffd43b';
  ctx.fillRect(ox + start.x * sc - 4, oy + start.y * sc - 4, 8, 8);
  for (const kart of G.karts) {
    ctx.fillStyle = kart.body;
    ctx.strokeStyle = kart.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.4)';
    ctx.lineWidth = kart.isPlayer ? 2.6 : 1.2;
    ctx.beginPath();
    ctx.arc(ox + kart.x * sc, oy + kart.y * sc, kart.isPlayer ? 6.5 : 5, 0, TAU);
    ctx.fill(); ctx.stroke();
  }
  text('PETAL CIRCUIT', x + mw / 2, y + mh - 13, 12, '#d3f9d8', 'center', 800);
}

function drawHUD() {
  const p = player();
  // lap + time, top-left
  panel(18, 16, 232, 76);
  text('LAP', 36, 40, 15, '#a9e34b', 'left', 800);
  shadowText(playerLap() + ' / ' + LAPS, 92, 42, 36, '#ffffff', 'left', 900);
  text('TIME  ' + fmtTime(G.raceTime), 36, 74, 16, '#e7f5e9', 'left', 700);
  if (G.lapTimes.length) {
    text('BEST  ' + fmtTime(Math.min(...G.lapTimes)), 150, 74, 14, '#ffe066', 'left', 700);
  }
  // position, top-right
  panel(W - 214, 16, 196, 68);
  const pos = playerPosition();
  const ord = ['1st', '2nd', '3rd'][pos - 1] || pos + 'th';
  shadowText(ord, W - 196, 50, 42, pos === 1 ? '#ffd43b' : '#ffffff', 'left', 900);
  text('of 8 karts', W - 96, 54, 15, '#d3f9d8', 'left', 700);
  drawMinimap();

  // item slot, bottom-left
  panel(18, H - 118, 218, 100);
  text('ITEM  [E]', 36, H - 98, 14, '#a9e34b', 'left', 800);
  if (G.playerItem) {
    const item = ITEMS[G.playerItem];
    ctx.fillStyle = item.color;
    roundRect(36, H - 84, 56, 56, 12);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    text(item.icon, 64, H - 55, 32, '#ffffff', 'center', 400);
    text(item.label, 104, H - 66, 16, '#ffffff', 'left', 900);
    text('press E to use', 104, H - 42, 13, '#ced4da', 'left', 600);
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.setLineDash([6, 6]);
    roundRect(36, H - 84, 56, 56, 12);
    ctx.stroke();
    ctx.setLineDash([]);
    text('?', 64, H - 55, 30, 'rgba(255,255,255,0.5)', 'center', 900);
    text('grab a gift crate!', 104, H - 56, 15, '#ced4da', 'left', 700);
  }
  if (p.shieldT > 0) text('🫧 shield ' + p.shieldT.toFixed(0) + 's', 36, H - 128, 15, '#74c0fc', 'left', 800);

  // speed + drift/boost, bottom-right
  panel(W - 236, H - 118, 218, 100);
  const kmh = Math.round(Math.abs(p.speed) * 0.42);
  shadowText(String(kmh), W - 218, H - 72, 46, p.boostT > 0 ? '#ffa94d' : '#ffffff', 'left', 900);
  text('km/h', W - 118, H - 62, 16, '#d3f9d8', 'left', 700);
  // boost / drift bar
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(W - 218, H - 40, 182, 13, 6);
  ctx.fill();
  const fill = p.boostT > 0 ? clamp(p.boostT / 2.6, 0, 1) : clamp(Math.abs(p.drift), 0, 1);
  ctx.fillStyle = p.boostT > 0 ? '#ff922b' : '#4dabf7';
  if (fill > 0.02) {
    roundRect(W - 218, H - 40, 182 * fill, 13, 6);
    ctx.fill();
  }
  text(p.boostT > 0 ? 'BOOST!' : Math.abs(p.drift) > 0.25 ? 'DRIFTING…' : p.offroad ? 'OFF-ROAD!' : '',
    W - 127, H - 100, 15, p.offroad && p.boostT <= 0 ? '#ff8787' : '#ffe066', 'center', 900);

  // centre message banner
  if (G.messageT > 0 && G.message) {
    ctx.globalAlpha = clamp(G.messageT, 0, 1);
    panel(W / 2 - 260, 22, 520, 52, 'rgba(90,20,50,0.82)');
    shadowText(G.message, W / 2, 49, 23, '#ffe3ec', 'center', 900);
    ctx.globalAlpha = 1;
  }
  // standings strip, left under lap panel (hidden on results)
  if (G.state !== 'finished') {
  panel(18, 104, 196, 8 * 24 + 16, 'rgba(13,38,24,0.62)');
  sortedKarts().forEach((kart, i) => {
    const y = 128 + i * 24;
    ctx.fillStyle = kart.body;
    ctx.beginPath(); ctx.arc(38, y, 8, 0, TAU); ctx.fill();
    text((i + 1) + '. ' + kart.short, 54, y, 15, kart.isPlayer ? '#ffd43b' : '#e7f5e9', 'left', kart.isPlayer ? 900 : 700);
    if (kart.finishedAt) text('🏁', 188, y, 14, '#fff', 'center', 400);
  });
  }
}

function drawCountdown() {
  const count = Math.ceil(G.countdown - 0.6);
  // start lights
  const cx = W / 2;
  panel(cx - 150, 96, 300, 92, 'rgba(20,20,24,0.85)');
  for (let i = 0; i < 3; i++) {
    const lit = count <= 3 - i && count > 0;
    ctx.fillStyle = count === 0 ? '#51cf66' : lit ? '#fa5252' : '#495057';
    ctx.beginPath(); ctx.arc(cx - 84 + i * 84, 142, 30, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(cx - 94 + i * 84, 132, 9, 0, TAU); ctx.fill();
  }
  if (count > 0) {
    shadowText(String(count), cx, H * 0.34, 150, '#ffffff', 'center', 900);
    shadowText('GET READY — you start 8th, pass them all!', cx, H * 0.34 + 104, 25, '#ffe066', 'center', 900);
  }
}

function drawTitle() {
  // dim the left half for the menu; the grid stays visible on the right
  const grad = ctx.createLinearGradient(0, 0, W * 0.72, 0);
  grad.addColorStop(0, 'rgba(10,34,20,0.88)');
  grad.addColorStop(1, 'rgba(10,34,20,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  shadowText('🌼 MARIGOLD', 56, 104, 64, '#ffd43b', 'left', 900);
  shadowText('MOTORWAY', 56, 168, 64, '#ffffff', 'left', 900);
  text('PETAL KART CUP · 8 karts · 3 laps · one very smug trophy', 58, 212, 19, '#d3f9d8', 'left', 700);
  const lines = [
    '🏁  Start 8th on the grid — drift the bends,',
    '      grab gift crates, and cross the line first.',
    '🌶  Chili boost · 🫧 bubble shield · 🧼 soap slick · 🔔 golden bell',
    '⌨  WASD / arrows drive · SHIFT drift · E use item',
    '🖱  Hold mouse left/right to steer · P pause · M mute',
  ];
  lines.forEach((line, i) => text(line, 58, 262 + i * 34, 19, '#f1f8e9', 'left', 600));
  // difficulty buttons
  text('DIFFICULTY', 58, 452, 15, '#a9e34b', 'left', 800);
  DIFFS.forEach((d, i) => {
    const x = 58 + i * 168;
    const active = G.difficulty === i;
    ctx.fillStyle = active ? '#e64980' : 'rgba(255,255,255,0.14)';
    roundRect(x, 470, 156, 44, 12);
    ctx.fill();
    ctx.strokeStyle = active ? '#ffd6e7' : 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(d.name, x + 78, 493, 17, '#ffffff', 'center', 900);
    buttons.push({ x, y: 470, w: 156, h: 44, action: () => { G.difficulty = i; } });
  });
  // start button
  const bx = 58;
  const by = 540;
  const pulse = 1 + Math.sin(G.time * 4) * 0.015;
  ctx.save();
  ctx.translate(bx + 190, by + 36);
  ctx.scale(pulse, pulse);
  const g = ctx.createLinearGradient(-190, 0, 190, 0);
  g.addColorStop(0, '#e63b2e');
  g.addColorStop(1, '#f08c00');
  ctx.fillStyle = g;
  roundRect(-190, -36, 380, 72, 18);
  ctx.fill();
  ctx.strokeStyle = '#ffe8cc';
  ctx.lineWidth = 3;
  ctx.stroke();
  shadowText('🏎  START RACE  (Enter)', 0, 2, 29, '#ffffff', 'center', 900);
  ctx.restore();
  buttons.push({ x: bx, y: by, w: 380, h: 72, action: () => startCountdown() });
  // rival roster chips
  text('ON THE GRID', W - 330, 452, 15, '#ffe066', 'left', 800);
  [1, 2, 3, 4, 5, 6, 7, 0].forEach((ri, i) => {
    const r = ROSTER[ri];
    const x = W - 330 + (i % 2) * 164;
    const y = 478 + Math.floor(i / 2) * 40;
    ctx.fillStyle = r.body;
    roundRect(x, y, 152, 32, 9);
    ctx.fill();
    text((i + 1) + '  ' + r.short + (ri === 0 ? ' (YOU)' : ''), x + 12, y + 17, 15, '#ffffff', 'left', 800);
  });
}

function drawResults() {
  const pw = 560;
  const ph = 520;
  const x = 34;
  const y = H / 2 - ph / 2;
  panel(x, y, pw, ph, 'rgba(24,16,40,0.90)');
  const ord = ['1st', '2nd', '3rd'][G.finalPosition - 1] || G.finalPosition + 'th';
  shadowText(G.finalPosition === 1 ? '🏆 YOU WIN THE PETAL CUP!' : '🏁 FINISH — ' + ord + ' place',
    x + pw / 2, y + 48, 34, G.finalPosition === 1 ? '#ffd43b' : '#ffffff', 'center', 900);
  text('Marigold Motorway · ' + DIFFS[G.difficulty].name + ' · your time ' + fmtTime(player().finishedAt || G.raceTime),
    x + pw / 2, y + 86, 17, '#d0bfff', 'center', 700);
  sortedKarts().forEach((kart, i) => {
    const ry = y + 128 + i * 38;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,212,59,0.20)';
      roundRect(x + 28, ry - 17, pw - 56, 34, 9);
      ctx.fill();
    }
    ctx.fillStyle = kart.body;
    ctx.beginPath(); ctx.arc(x + 62, ry, 12, 0, TAU); ctx.fill();
    text((i + 1) + '.', x + 92, ry, 19, '#ffffff', 'left', 900);
    text(kart.name, x + 132, ry, 19, kart.isPlayer ? '#ffd43b' : '#f1f3f5', 'left', kart.isPlayer ? 900 : 700);
    const detail = kart.finishedAt ? fmtTime(kart.finishedAt) : '+' + Math.round((LAPS * trackLength - kart.total) / 10) + 'm to go';
    text(detail, x + pw - 44, ry, 17, '#ced4da', 'right', 700);
  });
  const best = G.lapTimes.length ? fmtTime(Math.min(...G.lapTimes)) : '—';
  text('Best lap ' + best + ' · items used ' + G.itemsUsed + ' · laps ' + G.lapTimes.map(fmtTime).join('  '),
    x + pw / 2, y + ph - 78, 16, '#a9e34b', 'center', 700);
  const bx = x + pw / 2 - 170;
  const by = y + ph - 62;
  const g = ctx.createLinearGradient(bx, 0, bx + 340, 0);
  g.addColorStop(0, '#2b8a3e');
  g.addColorStop(1, '#37b24d');
  ctx.fillStyle = g;
  roundRect(bx, by, 340, 50, 14);
  ctx.fill();
  ctx.strokeStyle = '#d3f9d8';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  shadowText('↻  RACE AGAIN  (Enter)', x + pw / 2, by + 26, 22, '#ffffff', 'center', 900);
  buttons.push({ x: bx, y: by, w: 340, h: 50, action: () => startCountdown() });
}

function drawPaused() {
  ctx.fillStyle = 'rgba(8,20,12,0.55)';
  ctx.fillRect(0, 0, W, H);
  shadowText('⏸ PAUSED', W / 2, H / 2 - 30, 54, '#ffffff', 'center', 900);
  text('P to resume · R to restart · M mute', W / 2, H / 2 + 26, 20, '#d3f9d8', 'center', 700);
}

function render() {
  buttons = [];
  const p = player();
  const speedZoom = G.state === 'race' ? clamp(1.06 - Math.abs(p.speed) / 2600, 0.9, 1.06) : 1.02;
  const cam = { x: p.x, y: p.y, angle: p.angle, scale: Math.min(W / 1280, H / 720) * 1.02 * speedZoom };
  if (G.state === 'title') {
    // slow orbit over the grid for the menu backdrop
    const gridC = trackPoint(-150, -330);
    cam.x = gridC.x;
    cam.y = gridC.y;
    cam.angle = gridC.angle + Math.sin(G.time * 0.11) * 0.16;
    cam.scale = Math.min(W / 1280, H / 720) * 0.92;
  }
  drawWorld(cam);
  if (G.state === 'title') drawTitle();
  else {
    drawHUD();
    if (G.state === 'countdown') drawCountdown();
    if (G.state === 'finished') drawResults();
  }
  if (G.paused) drawPaused();
}

// ---------- screenshot poses (real game states, posed deterministically) ----------
function placeKart(kart, total, lateral, speed) {
  kart.total = total;
  kart.lateral = lateral;
  kart.latTarget = lateral;
  kart.speed = speed || 0;
  const p = trackPoint(total, lateral);
  kart.x = p.x;
  kart.y = p.y;
  kart.angle = p.angle;
  kart.sampleIndex = p.index;
  kart.vx = Math.cos(p.angle) * (speed || 0);
  kart.vy = Math.sin(p.angle) * (speed || 0);
}
function applyShot(shot) {
  resetRace();
  const L = trackLength;
  if (shot === 'title') {
    G.state = 'title';
  } else if (shot === 'grid') {
    G.state = 'countdown';
    G.countdown = 2.6; // shows "2" with two red lights
    G.raceTime = 0;
    say('', 0);
  } else if (shot === 'race') {
    G.state = 'race';
    G.raceTime = 83.4;
    G.lapStart = 41.2;
    G.lapTimes = [42.18];
    const base = L + L * 0.30; // lap 2
    placeKart(player(), base, -34, 338);
    player().drift = 0.85;
    player().boostT = 1.6;
    player().shieldT = 5;
    G.playerItem = 'slick';
    const offsets = [150, 78, 30, -64, -128, -196, -270];
    const lats = [-40, 38, -6, 52, -52, 18, -24];
    G.karts.slice(1).forEach((kart, i) => placeKart(kart, base + offsets[i], lats[i], 320));
    // a soap slick and skid marks behind the player, gift crates ahead
    const behind = trackPoint(base - 90, 30);
    G.slicks.push({ x: behind.x, y: behind.y, life: 20, owner: 3, armT: 0 });
    for (let i = 0; i < 26; i++) {
      const sp = trackPoint(base - 14 - i * 7, -34 + i * 1.6);
      G.skids.push({ x: sp.x - 13, y: sp.y, life: 5 });
      G.skids.push({ x: sp.x + 13, y: sp.y, life: 5 });
    }
    burst(player().x - Math.cos(player().angle) * 34, player().y - Math.sin(player().angle) * 34, '#ffffff', 16, 70, 0.7, 8);
    say('LAP 2 of 3 — Chili boost burning!', 3);
  } else if (shot === 'finish') {
    G.state = 'finished';
    G.raceTime = 128.42;
    G.lapTimes = [43.10, 42.55, 42.77];
    G.itemsUsed = 5;
    placeKart(player(), LAPS * L + 26, -12, 210);
    player().finishedAt = 128.42;
    G.finishOrder = [player()];
    G.finalPosition = 1;
    const offsets = [-120, -210, -330, -470, -620, -790, -980];
    G.karts.slice(1).forEach((kart, i) => placeKart(kart, LAPS * L + offsets[i], [-44, 40, -8, 54, -54, 16, -26][i], 300));
    for (let i = 0; i < 90; i++) {
      const cp = trackPoint((rng() - 0.5) * 420, (rng() - 0.5) * 260);
      G.particles.push({
        x: cp.x, y: cp.y, vx: (rng() - 0.5) * 60, vy: (rng() - 0.5) * 60,
        life: 1.4, maxLife: 1.4,
        color: ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2'][i % 5],
        size: 6 + rng() * 4,
      });
    }
    say('FINISH — 1st place!', 4);
  }
}
if (G.shotMode) applyShot(G.shotMode);

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!G.shotMode) update(dt);
  else G.time += dt; // posed shots: only ambient animation advances
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// hooks for the headless play-test
window.__marigold = {
  G, trackLength, LAPS, startCountdown, useItem, playerPosition, playerLap, applyShot, trackPoint,
};
