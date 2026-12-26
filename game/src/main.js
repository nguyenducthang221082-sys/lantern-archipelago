// Lantern Archipelago — Three Cats & a Mouse.
// An open world of five islands on one sea. You are Captain Mochi the cat:
// walk the islands, sail between them in your little boat, gather the lost
// lanterns, catch supper, and bring Pip the mouse home to the great beacon
// before the storm. Day turns to night, weather rolls in, villagers wander.
//
// Controls: WASD / arrows move · Shift sprint · E interact · Space meow /
// paddle burst · M big map · T weather · click sets a sailing waypoint ·
// touch drag steers. Everything is drawn on one canvas; no network, no files.

import { WORLD, ISLANDS, ROUTE, QUESTS, buildWorld, islandAt, mulberry32 } from './world.js';
import { initAudio, updateMusic, sfx } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const shot = params.get('shot'); // day | dusk | night | storm (screenshot staging)

const world = buildWorld();
const rng = mulberry32(777);

const state = {
  mode: shot ? 'play' : 'title', // title | play | win
  t: 0,
  clock: 0.32,          // 0..1 of a day; 0.25 sunrise, 0.5 noon, 0.75 sunset
  weather: 'clear',     // clear | rain | storm | mist
  weatherT: 26,
  quest: 0,
  lanterns: 0,
  fish: 0,
  stormTimer: 0,
  bigMap: false,
  toast: '',
  toastT: 0,
  lightning: 0,
  shake: 0,
};

const player = {
  x: 620, y: 1560, vx: 0, vy: 0, dir: 1, walk: 0, moving: false,
  inBoat: false, boatAngle: 0, coat: '#f7f3ea', scarf: '#e2543e',
};
const pip = { x: 660, y: 1600, dir: 1, walk: 0 }; // Pip the mouse, follows you
let waypoint = null;
const particles = [];
const floaters = []; // floating "+1 Lantern" texts
const keys = new Set();
let touchVec = null;

const WEATHERS = ['clear', 'clear', 'rain', 'mist', 'storm'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function toast(msg, secs = 3.4) {
  state.toast = msg; state.toastT = secs;
  statusEl.textContent = msg;
}
function floater(x, y, text, color = '#ffd76a') {
  floaters.push({ x, y, text, color, t: 0 });
}
function burst(x, y, color, n = 16, speed = 130) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, v = speed * (0.35 + rng());
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 50, t: 0, life: 0.7 + rng() * 0.7, color, r: 2 + rng() * 3.4 });
  }
}

// ---------- staging for screenshots (real game state, posed) ----------
function stageShot(name) {
  const spots = {
    day:   { x: 620, y: 1500, clock: 0.46, weather: 'clear', quest: 0, lanterns: 2, fish: 0 },
    dusk:  { x: 1080, y: 800, clock: 0.705, weather: 'clear', quest: 1, lanterns: 5, fish: 1 },
    night: { x: 1750, y: 1830, clock: 0.98, weather: 'clear', quest: 2, lanterns: 8, fish: 3 },
    storm: { x: 2620, y: 1180, clock: 0.58, weather: 'storm', quest: 2, lanterns: 9, fish: 3 },
  };
  const s = spots[name] || spots.day;
  player.x = s.x; player.y = s.y;
  pip.x = s.x + 46; pip.y = s.y + 30;
  state.clock = s.clock; state.weather = s.weather;
  state.quest = s.quest; state.lanterns = s.lanterns; state.fish = s.fish;
  state.stormTimer = s.quest === 2 ? 95 : 0;
  world.lanterns.forEach((l, i) => { l.taken = i < s.lanterns; });
  waypoint = name === 'storm' ? { x: 1750, y: 1750 } : null;
  if (name === 'storm') player.inBoat = true;
}
if (shot) stageShot(shot);

// ---------- input ----------
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  keys.add(k);
  initAudio();
  if (state.mode === 'title' && (k === 'enter' || k === ' ')) startGame();
  else if (state.mode === 'win' && k === 'enter') location.reload();
  else if (k === 'e') interact();
  else if (k === ' ') { sfx.meow(); burst(player.x, player.y - 26, '#ffffff', 6, 60); }
  else if (k === 'm') state.bigMap = !state.bigMap;
  else if (k === 't') cycleWeather();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));

canvas.addEventListener('pointerdown', e => {
  initAudio();
  if (state.mode === 'title') { startGame(); return; }
  const cam = camera();
  waypoint = { x: e.clientX + cam.x, y: e.clientY + cam.y };
  touchVec = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', e => { if (touchVec) touchVec = { x: e.clientX, y: e.clientY }; });
addEventListener('pointerup', () => { touchVec = null; });

function startGame() {
  state.mode = 'play';
  toast('Welcome to the Lantern Archipelago! Gather 5 lost lanterns.', 4.5);
  sfx.quest();
}
function cycleWeather() {
  const order = ['clear', 'rain', 'mist', 'storm'];
  state.weather = order[(order.indexOf(state.weather) + 1) % order.length];
  state.weatherT = 30;
  toast(`Weather turns: ${state.weather}`, 2);
}

function questProgress() {
  if (state.quest === 0) return state.lanterns;
  if (state.quest === 1) return state.fish;
  return 0;
}
function advanceQuest() {
  state.quest++;
  sfx.quest();
  if (state.quest === 2) {
    state.stormTimer = 150;
    state.weather = 'rain'; state.weatherT = 40;
    toast('The storm is coming! Sail Pip home to the beacon on Lantern Island!', 5);
  } else if (state.quest < QUESTS.length) {
    toast(QUESTS[state.quest].text, 5);
  }
}

function interact() {
  if (state.mode !== 'play') return;
  for (const v of world.villagers) {
    if (dist(player.x, player.y, v.x, v.y) < 74) {
      const lines = {
        Miso: 'Miso: "The market lanterns went out in the wind. Five are still lost!"',
        Pepper: 'Pepper: "Sail the golden route, Captain. It never lies."',
        Bamboo: 'Bamboo: "The forest hums when rain is coming. Listen…"',
        Yuki: 'Yuki: "Snowpeak fish bite best at dusk, nya."',
        Sahara: 'Sahara: "Amber sand, warm paws. Mind the storm clouds, sailor."',
        Ember: 'Ember: "Light the beacon and the whole sea can find its way home."',
        Noodle: 'Noodle: "Pip is brave for a mouse. Bring him home safe!"',
      };
      toast(lines[v.name] || `${v.name}: "Nya!"`, 4);
      sfx.meow();
      return;
    }
  }
  for (const f of world.fishSpots) {
    if (f.cooldown <= 0 && dist(player.x, player.y, f.x, f.y) < 96) {
      f.cooldown = 14;
      state.fish++;
      sfx.fish(); sfx.splash();
      burst(f.x, f.y, '#bfe9ff', 22, 170);
      floater(f.x, f.y - 30, '+1 Fish', '#bfe9ff');
      if (state.quest === 1 && state.fish >= QUESTS[1].goal) advanceQuest();
      else toast(`Caught a silver fish! (${state.fish} in the basket)`, 2.6);
      return;
    }
  }
  toast(player.inBoat ? 'You paddle on. Click the sea to set a waypoint.' : 'Nothing here but paw prints. Try a villager or a fishing ripple.', 2.6);
}

// ---------- simulation ----------
function update(dt) {
  state.t += dt;
  if (!shot) state.clock = (state.clock + dt / 150) % 1; // a day in 2.5 minutes
  state.toastT = Math.max(0, state.toastT - dt);
  state.lightning = Math.max(0, state.lightning - dt * 3);
  state.shake = Math.max(0, state.shake - dt * 2);

  if (!shot) {
    state.weatherT -= dt;
    if (state.weatherT <= 0) {
      state.weather = state.quest === 2 && state.stormTimer < 45 ? 'storm' : WEATHERS[Math.floor(rng() * WEATHERS.length)];
      state.weatherT = 24 + rng() * 22;
    }
  }
  if (state.weather === 'storm' && rng() < dt * 0.22) {
    state.lightning = 1; state.shake = 0.55; sfx.thunder();
  }
  if (state.quest === 2 && state.mode === 'play' && !shot) {
    state.stormTimer -= dt;
    if (state.stormTimer <= 0) {
      state.stormTimer = 150;
      toast('The storm pushed you back — but Pip still believes in you. Sail again!', 4);
      player.x = 620; player.y = 1560;
    }
  }

  let mx = 0, my = 0;
  if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
  if (keys.has('d') || keys.has('arrowright')) mx += 1;
  if (keys.has('w') || keys.has('arrowup')) my -= 1;
  if (keys.has('s') || keys.has('arrowdown')) my += 1;
  if ((mx || my) && waypoint) waypoint = null;
  if (!mx && !my && waypoint) {
    const d = dist(player.x, player.y, waypoint.x, waypoint.y);
    if (d < 26) waypoint = null;
    else { mx = (waypoint.x - player.x) / d; my = (waypoint.y - player.y) / d; }
  }
  if (!mx && !my && touchVec) {
    const dx = touchVec.x - innerWidth / 2, dy = touchVec.y - innerHeight / 2;
    const d = Math.hypot(dx, dy);
    if (d > 40) { mx = dx / d; my = dy / d; }
  }
  const onLand = !!islandAt(player.x, player.y);
  player.inBoat = !onLand;
  const sprint = keys.has('shift') ? 1.55 : 1;
  const stormDrag = state.weather === 'storm' && player.inBoat ? 0.72 : 1;
  const speed = (player.inBoat ? 265 : 215) * sprint * stormDrag;
  const len = Math.hypot(mx, my) || 1;
  player.moving = !!(mx || my) && state.mode === 'play';
  if (player.moving) {
    player.vx = lerp(player.vx, (mx / len) * speed, 1 - Math.pow(0.001, dt));
    player.vy = lerp(player.vy, (my / len) * speed, 1 - Math.pow(0.001, dt));
    if (mx) player.dir = Math.sign(mx);
    player.boatAngle = Math.atan2(player.vy, player.vx);
    player.walk += dt * (player.inBoat ? 5 : 11);
    if (player.inBoat && rng() < dt * 22)
      particles.push({ x: player.x - player.vx * 0.14, y: player.y - player.vy * 0.14 + 8, vx: -player.vx * 0.25, vy: 12, t: 0, life: 0.9, color: 'rgba(255,255,255,0.75)', r: 2.6 + rng() * 2.6 });
  } else {
    player.vx = lerp(player.vx, 0, 1 - Math.pow(0.0005, dt));
    player.vy = lerp(player.vy, 0, 1 - Math.pow(0.0005, dt));
  }
  if (state.mode === 'play') {
    player.x = clamp(player.x + player.vx * dt, 60, WORLD.w - 60);
    player.y = clamp(player.y + player.vy * dt, 60, WORLD.h - 60);
  }

  const pd = dist(pip.x, pip.y, player.x, player.y);
  if (pd > 52) {
    const sp = player.inBoat ? 300 : 245;
    pip.x += ((player.x - pip.x) / pd) * sp * dt;
    pip.y += ((player.y - pip.y) / pd) * sp * dt;
    pip.dir = player.x >= pip.x ? 1 : -1;
    pip.walk += dt * 14;
  }

  for (const v of world.villagers) {
    v.wait -= dt;
    const d = dist(v.x, v.y, v.tx, v.ty);
    if (d < 12 && v.wait <= 0) {
      const isl = ISLANDS.find(i => i.id === v.isl);
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.62;
      v.tx = isl.x + Math.cos(a) * isl.rx * r;
      v.ty = isl.y + Math.sin(a) * isl.ry * r;
      v.wait = 2 + rng() * 4;
    } else if (d >= 12) {
      v.x += ((v.tx - v.x) / d) * 46 * dt;
      v.y += ((v.ty - v.y) / d) * 46 * dt;
      v.dir = v.tx >= v.x ? 1 : -1;
      v.walk += dt * 8;
    }
  }

  for (const l of world.lanterns) {
    if (!l.taken && state.mode === 'play' && dist(player.x, player.y, l.x, l.y) < 58) {
      l.taken = true;
      state.lanterns++;
      sfx.pickup();
      burst(l.x, l.y, '#ffd76a', 24, 160);
      floater(l.x, l.y - 34, '+1 Lantern');
      if (state.quest === 0 && state.lanterns >= QUESTS[0].goal) advanceQuest();
      else toast(`Lost lantern gathered! (${state.lanterns} of 12 in the world)`, 2.6);
    }
  }
  for (const f of world.fishSpots) f.cooldown = Math.max(0, f.cooldown - dt);

  const beacon = world.props.find(p => p.kind === 'beacon');
  if (state.quest === 2 && state.mode === 'play' && dist(player.x, player.y, beacon.x, beacon.y) < 105) {
    state.mode = 'win';
    state.weather = 'clear';
    sfx.win();
    for (let i = 0; i < 5; i++) burst(beacon.x + (rng() - 0.5) * 420, beacon.y - 120 - rng() * 160, ['#ffd76a', '#ff8a5c', '#7ee2a8', '#8ac6ff'][i % 4], 34, 230);
    toast('The beacon is lit! Pip is home. Press Enter to sail again.', 8);
  }

  for (const p of particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].t > particles[i].life) particles.splice(i, 1);
  for (const f of floaters) { f.t += dt; f.y -= 42 * dt; }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].t > 1.7) floaters.splice(i, 1);

  updateMusic(dt, darkness() > 0.45);
}

function darkness() {
  const sun = Math.sin((state.clock - 0.25) * Math.PI * 2);
  return clamp(0.62 - sun * 0.85, 0, 1);
}
function camera() {
  return {
    x: clamp(player.x - innerWidth / 2, 0, Math.max(0, WORLD.w - innerWidth)),
    y: clamp(player.y - innerHeight / 2, 0, Math.max(0, WORLD.h - innerHeight)),
  };
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function ellipse(x, y, rx, ry, fill) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}
function shadow(x, y, rx) { ellipse(x, y, rx, rx * 0.32, 'rgba(20,40,30,0.22)'); }
function glow(x, y, r, color, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(255,180,60,0)');
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function mixColor(a, b, t) {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(lerp(v, pb[i], t))).join(',')})`;
}

// Sky tint by time of day: noon teal, sunset amber, midnight indigo.
function seaColors() {
  const d = darkness();
  const sunset = clamp(1 - Math.abs(state.clock - 0.75) * 7, 0, 1) + clamp(1 - Math.abs(state.clock - 0.25) * 7, 0, 1);
  let top = mixColor('#2fa8c8', '#123a5e', d);
  let bottom = mixColor('#177a9e', '#0a2742', d);
  if (sunset > 0.15 && d < 0.75) {
    top = mixColor('#2fa8c8', '#e88a5c', sunset * 0.55);
    bottom = mixColor('#177a9e', '#7a5a8e', sunset * 0.5);
  }
  if (state.weather === 'storm') { top = mixColor('#3d5a6e', '#1c2f42', d); bottom = '#274b5e'; }
  return { top, bottom, sunset: clamp(sunset, 0, 1) };
}

function drawSea(cam) {
  const { top, bottom } = seaColors();
  const g = ctx.createLinearGradient(0, 0, 0, innerHeight);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  // Drifting wave strokes, seeded so they do not shimmer randomly.
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  const wrng = mulberry32(4242);
  for (let i = 0; i < 260; i++) {
    const x = wrng() * WORLD.w, y = wrng() * WORLD.h, s = 14 + wrng() * 30;
    const sx = x - cam.x + Math.sin(state.t * 0.9 + i) * 7, sy = y - cam.y;
    if (sx < -60 || sy < -30 || sx > innerWidth + 60 || sy > innerHeight + 30) continue;
    ctx.beginPath();
    ctx.arc(sx, sy, s, Math.PI * 1.12, Math.PI * 1.62);
    ctx.stroke();
  }
  // Golden route dotted line.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,205,90,0.75)';
  ctx.lineWidth = 3.4;
  ctx.setLineDash([2, 15]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ROUTE.forEach(([x, y], i) => {
    const sx = x - cam.x, sy = y - cam.y;
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  });
  ctx.stroke();
  ctx.restore();
}

function drawIsland(isl, cam) {
  const x = isl.x - cam.x, y = isl.y - cam.y;
  if (x + isl.rx < -80 || y + isl.ry < -80 || x - isl.rx > innerWidth + 80 || y - isl.ry > innerHeight + 80) return;
  const d = darkness();
  // Foam ring, sand rim, land, inner meadow.
  ellipse(x, y + 8, isl.rx * 1.06, isl.ry * 1.08, 'rgba(255,255,255,0.34)');
  ellipse(x, y, isl.rx, isl.ry, mixColor(isl.sand, '#5a6a86', d * 0.55));
  ellipse(x, y - 6, isl.rx * 0.9, isl.ry * 0.88, mixColor(isl.land, '#274a44', d * 0.55));
  ellipse(x - isl.rx * 0.14, y - isl.ry * 0.16, isl.rx * 0.58, isl.ry * 0.52, mixColor(isl.deep, '#1d3a38', d * 0.5));
  // Speckle texture.
  const srng = mulberry32(isl.x * 7 + isl.y);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  for (let i = 0; i < 90; i++) {
    const a = srng() * Math.PI * 2, r = Math.sqrt(srng()) * 0.84;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * isl.rx * r, y + Math.sin(a) * isl.ry * r, 2 + srng() * 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Name banner.
  ctx.save();
  ctx.font = '700 21px Georgia, serif';
  ctx.textAlign = 'center';
  const w = ctx.measureText(isl.name).width + 34;
  rr(x - w / 2, y - isl.ry - 40, w, 32, 16);
  ctx.fillStyle = 'rgba(24,42,52,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,90,0.85)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(isl.name, x, y - isl.ry - 17);
  ctx.restore();
}

function drawTree(p, x, y) {
  const s = p.s, sway = Math.sin(state.t * 1.4 + p.x * 0.02) * 2.4;
  shadow(x, y + 4, 22 * s);
  if (p.kind === 'palm') {
    ctx.strokeStyle = '#8a5a3b'; ctx.lineWidth = 6 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 8 * s, y - 30 * s, x + 16 * s + sway, y - 52 * s); ctx.stroke();
    ctx.strokeStyle = '#2f9e57'; ctx.lineWidth = 5 * s;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + p.v;
      ctx.beginPath();
      ctx.moveTo(x + 16 * s + sway, y - 52 * s);
      ctx.quadraticCurveTo(x + 16 * s + Math.cos(a) * 30 * s, y - 66 * s, x + 16 * s + Math.cos(a) * 44 * s, y - 44 * s + Math.abs(Math.sin(a)) * 10 * s);
      ctx.stroke();
    }
    ellipse(x + 12 * s, y - 46 * s, 5 * s, 5 * s, '#c98a4b');
    ellipse(x + 21 * s, y - 44 * s, 5 * s, 5 * s, '#b57a3e');
  } else if (p.kind === 'bamboo') {
    for (let i = -1; i <= 1; i++) {
      const bx = x + i * 11 * s;
      ctx.strokeStyle = i === 0 ? '#3f9e57' : '#57b96e';
      ctx.lineWidth = 5.4 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, y); ctx.lineTo(bx + sway + i * 4, y - 86 * s); ctx.stroke();
      ctx.strokeStyle = 'rgba(20,70,40,0.5)'; ctx.lineWidth = 2;
      for (let j = 1; j < 5; j++) {
        const yy = y - j * 17 * s;
        ctx.beginPath(); ctx.moveTo(bx - 3 * s + sway * j / 5, yy); ctx.lineTo(bx + 3 * s + sway * j / 5, yy); ctx.stroke();
      }
      ctx.fillStyle = '#2f8a4c';
      for (let j = 0; j < 4; j++) {
        const a = p.v * 6 + j * 1.7;
        ellipse(bx + sway + Math.cos(a) * 15 * s, y - (66 + j * 7) * s, 13 * s, 4.6 * s, j % 2 ? '#3fae62' : '#2f8a4c');
      }
    }
  } else if (p.kind === 'pine') {
    ctx.fillStyle = '#6e4a2f';
    ctx.fillRect(x - 3.4 * s, y - 16 * s, 6.8 * s, 16 * s);
    const tiers = [[30, -14], [23, -38], [15, -60]];
    for (const [w, oy] of tiers) {
      ctx.beginPath();
      ctx.moveTo(x - w * s, y + oy * s);
      ctx.lineTo(x + sway * 0.4, y + (oy - 34) * s);
      ctx.lineTo(x + w * s, y + oy * s);
      ctx.closePath();
      ctx.fillStyle = '#2c6e5e'; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - w * 0.55 * s, y + (oy - 16) * s);
      ctx.lineTo(x + sway * 0.4, y + (oy - 34) * s);
      ctx.lineTo(x + w * 0.55 * s, y + (oy - 16) * s);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fill();
    }
  } else { // willow
    ctx.strokeStyle = '#6e4a2f'; ctx.lineWidth = 7 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + sway * 0.4, y - 38 * s); ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const a = (i / 6 - 0.5) * 2.2;
      ctx.strokeStyle = i % 2 ? '#5fae72' : '#7cc48a';
      ctx.lineWidth = 4.4 * s;
      ctx.beginPath();
      ctx.moveTo(x + sway * 0.4, y - 44 * s);
      ctx.quadraticCurveTo(x + Math.sin(a) * 34 * s, y - 58 * s, x + Math.sin(a) * 40 * s + sway, y - 12 * s);
      ctx.stroke();
    }
    ellipse(x + sway * 0.4, y - 52 * s, 30 * s, 17 * s, 'rgba(95,174,114,0.9)');
  }
}

function drawHouse(p, x, y) {
  shadow(x, y + 16, 46);
  ctx.fillStyle = '#fdf6e9';
  rr(x - 34, y - 26, 68, 44, 5); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  rr(x - 34, y + 4, 68, 14, 5); ctx.fill();
  // Roof with ridge and chimney.
  ctx.beginPath();
  ctx.moveTo(x - 44, y - 24); ctx.lineTo(x, y - 62); ctx.lineTo(x + 44, y - 24); ctx.closePath();
  ctx.fillStyle = p.roof; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 44, y - 24); ctx.lineTo(x, y - 62); ctx.lineTo(x + 6, y - 24); ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fill();
  ctx.fillStyle = '#8a8fa3'; ctx.fillRect(x + 18, y - 58, 10, 18);
  if (darkness() > 0.3 || state.weather !== 'clear') {
    const puff = (state.t * 0.5 + p.v) % 1;
    ellipse(x + 23 + puff * 10, y - 66 - puff * 26, 5 + puff * 7, 4 + puff * 5, `rgba(255,255,255,${0.5 - puff * 0.42})`);
  }
  // Door and glowing windows.
  ctx.fillStyle = '#7a4a2c'; rr(x - 8, y - 8, 16, 26, 7); ctx.fill();
  const win = darkness() > 0.25 ? '#ffd76a' : '#bfe3f2';
  ctx.fillStyle = win;
  rr(x - 27, y - 14, 13, 13, 3); ctx.fill();
  rr(x + 15, y - 14, 13, 13, 3); ctx.fill();
  if (darkness() > 0.35) glow(x, y - 8, 62, 'rgba(255,190,80,0.55)', 0.5);
}

function drawStall(p, x, y) {
  shadow(x, y + 14, 40);
  ctx.fillStyle = '#a4713f';
  rr(x - 32, y - 6, 64, 22, 4); ctx.fill();
  // Goods: fruit piles.
  const fruits = ['#e2543e', '#f2a541', '#7ec850', '#d96c9e', '#ffd76a'];
  fruits.forEach((c, i) => {
    ellipse(x - 22 + i * 11, y - 10 - (i % 2) * 4, 6.4, 5.6, c);
    ellipse(x - 22 + i * 11, y - 16 - (i % 2) * 4, 4.6, 4.2, c);
  });
  ctx.strokeStyle = '#7a4a2c'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(x - 34, y + 14); ctx.lineTo(x - 34, y - 34); ctx.moveTo(x + 34, y + 14); ctx.lineTo(x + 34, y - 34); ctx.stroke();
  // Striped awning.
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? '#fff7ea' : p.roof;
    ctx.beginPath();
    ctx.moveTo(x - 42 + i * 14, y - 32);
    ctx.lineTo(x - 35 + i * 14, y - 50);
    ctx.lineTo(x - 21 + i * 14, y - 50);
    ctx.lineTo(x - 28 + i * 14, y - 32);
    ctx.closePath(); ctx.fill();
  }
}

function drawLanternPole(p, x, y) {
  const d = darkness();
  ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 54 * p.s); ctx.stroke();
  const sway = Math.sin(state.t * 1.8 + p.x * 0.05) * 3;
  const lx = x + sway, ly = y - 46 * p.s;
  if (d > 0.18) glow(lx, ly, 74, 'rgba(255,180,70,0.8)', 0.35 + d * 0.55);
  ellipse(lx, ly, 11, 13.5, d > 0.18 ? '#ffb03a' : '#f2c14e');
  ctx.strokeStyle = 'rgba(160,80,20,0.65)'; ctx.lineWidth = 1.4;
  for (const o of [-6, 0, 6]) { ctx.beginPath(); ctx.ellipse(lx, ly, Math.max(2, 11 - Math.abs(o)), 13.5, 0, 0, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = '#c94f38';
  ctx.fillRect(lx - 6, ly - 16, 12, 4);
  ctx.beginPath(); ctx.moveTo(lx, ly + 13); ctx.lineTo(lx, ly + 24); ctx.strokeStyle = '#c94f38'; ctx.lineWidth = 2.4; ctx.stroke();
}

function drawBeacon(p, x, y) {
  const d = darkness();
  shadow(x, y + 26, 58);
  // Stone tower with red bands.
  ctx.beginPath();
  ctx.moveTo(x - 30, y + 26); ctx.lineTo(x - 19, y - 118); ctx.lineTo(x + 19, y - 118); ctx.lineTo(x + 30, y + 26); ctx.closePath();
  ctx.fillStyle = '#fdf6e9'; ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#e2543e';
  ctx.fillRect(x - 32, y - 44, 64, 26);
  ctx.fillRect(x - 32, y - 104, 64, 24);
  ctx.restore();
  ctx.fillStyle = '#3a4a5a'; rr(x - 24, y - 146, 48, 30, 6); ctx.fill();
  const lit = state.mode === 'win' || d > 0.3;
  ellipse(x, y - 131, 15, 15, lit ? '#ffe29a' : '#cfe3ee');
  if (lit) {
    glow(x, y - 131, 150, 'rgba(255,200,90,0.9)', 0.55 + d * 0.4);
    // Rotating light beams.
    ctx.save();
    ctx.globalAlpha = 0.16 + d * 0.22;
    ctx.fillStyle = '#ffe9a8';
    for (const off of [0, Math.PI]) {
      const a = state.t * 0.5 + off;
      ctx.beginPath();
      ctx.moveTo(x, y - 131);
      ctx.lineTo(x + Math.cos(a - 0.09) * 620, y - 131 + Math.sin(a - 0.09) * 620);
      ctx.lineTo(x + Math.cos(a + 0.09) * 620, y - 131 + Math.sin(a + 0.09) * 620);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  ctx.beginPath();
  ctx.moveTo(x - 28, y - 146); ctx.lineTo(x, y - 176); ctx.lineTo(x + 28, y - 146); ctx.closePath();
  ctx.fillStyle = '#c94f38'; ctx.fill();
  ctx.fillStyle = '#7a4a2c'; rr(x - 9, y - 6, 18, 32, 8); ctx.fill();
  // Bunting from the tower.
  const cols = ['#e2543e', '#f2a541', '#7ec850', '#2e8b9a', '#d96c9e'];
  for (const side of [-1, 1]) {
    ctx.strokeStyle = 'rgba(60,40,20,0.6)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x, y - 140);
    ctx.quadraticCurveTo(x + side * 90, y - 96, x + side * 168, y - 118); ctx.stroke();
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const bx = x + side * 168 * t, by = y - 140 + Math.sin(t * Math.PI) * 26 + t * 22;
      ctx.fillStyle = cols[i % cols.length];
      ctx.beginPath(); ctx.moveTo(bx - 7, by); ctx.lineTo(bx + 7, by); ctx.lineTo(bx, by + 13); ctx.closePath(); ctx.fill();
    }
  }
}

function drawProp(p, cam) {
  const x = p.x - cam.x, y = p.y - cam.y;
  if (x < -190 || y < -230 || x > innerWidth + 190 || y > innerHeight + 190) return;
  switch (p.kind) {
    case 'palm': case 'bamboo': case 'pine': case 'willow': drawTree(p, x, y); break;
    case 'house': drawHouse(p, x, y); break;
    case 'stall': drawStall(p, x, y); break;
    case 'lanternPole': drawLanternPole(p, x, y); break;
    case 'beacon': drawBeacon(p, x, y); break;
    case 'rock':
      shadow(x, y + 4, 20 * p.s);
      ellipse(x, y - 6 * p.s, 20 * p.s, 13 * p.s, '#9aa5b1');
      ellipse(x - 6 * p.s, y - 12 * p.s, 12 * p.s, 8 * p.s, '#b7c1cc');
      break;
    case 'flower': {
      const cols = ['#ff8fb2', '#ffd76a', '#ffffff', '#c39bff'];
      ctx.fillStyle = cols[Math.floor(p.v * 4) % 4];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + p.v * 6;
        ellipse(x + Math.cos(a) * 4.6, y + Math.sin(a) * 4.6, 3.6, 3.6, cols[Math.floor(p.v * 4) % 4]);
      }
      ellipse(x, y, 2.8, 2.8, '#f2a541');
      break;
    }
    case 'cactus':
      shadow(x, y + 4, 14 * p.s);
      ctx.strokeStyle = '#3f9e57'; ctx.lineWidth = 11 * p.s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 44 * p.s); ctx.stroke();
      ctx.lineWidth = 8 * p.s;
      ctx.beginPath(); ctx.moveTo(x, y - 26 * p.s); ctx.lineTo(x - 15 * p.s, y - 26 * p.s); ctx.lineTo(x - 15 * p.s, y - 40 * p.s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y - 18 * p.s); ctx.lineTo(x + 15 * p.s, y - 18 * p.s); ctx.lineTo(x + 15 * p.s, y - 34 * p.s); ctx.stroke();
      ellipse(x, y - 50 * p.s, 5 * p.s, 5 * p.s, '#ff8fb2');
      break;
    case 'snowman':
      shadow(x, y + 4, 16 * p.s);
      ellipse(x, y - 10 * p.s, 15 * p.s, 12 * p.s, '#ffffff');
      ellipse(x, y - 30 * p.s, 10.5 * p.s, 10 * p.s, '#ffffff');
      ellipse(x - 3.4 * p.s, y - 33 * p.s, 1.7, 1.7, '#333');
      ellipse(x + 3.4 * p.s, y - 33 * p.s, 1.7, 1.7, '#333');
      ctx.fillStyle = '#f2822e';
      ctx.beginPath(); ctx.moveTo(x, y - 30 * p.s); ctx.lineTo(x + 11 * p.s, y - 27 * p.s); ctx.lineTo(x, y - 26 * p.s); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#e2543e'; ctx.lineWidth = 4.4 * p.s;
      ctx.beginPath(); ctx.moveTo(x - 8 * p.s, y - 22 * p.s); ctx.lineTo(x + 8 * p.s, y - 22 * p.s); ctx.stroke();
      break;
    case 'dock': {
      ctx.save();
      ctx.translate(x, y); ctx.rotate(p.v);
      ctx.fillStyle = '#a4713f';
      ctx.fillRect(-8, -15, 118, 30);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      for (let i = 0; i < 7; i++) ctx.fillRect(2 + i * 16, -15, 3, 30);
      ctx.fillStyle = '#7a4a2c';
      ctx.fillRect(96, -22, 8, 44);
      ctx.restore();
      break;
    }
    case 'peak': {
      ctx.beginPath();
      ctx.moveTo(x - 210, y + 120); ctx.lineTo(x, y - 190); ctx.lineTo(x + 210, y + 120); ctx.closePath();
      ctx.fillStyle = '#8fb4c9'; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 210, y + 120); ctx.lineTo(x, y - 190); ctx.lineTo(x + 40, y + 120); ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 74, y - 84); ctx.lineTo(x, y - 190); ctx.lineTo(x + 74, y - 84);
      ctx.lineTo(x + 34, y - 104); ctx.lineTo(x, y - 76); ctx.lineTo(x - 36, y - 106); ctx.closePath();
      ctx.fillStyle = '#ffffff'; ctx.fill();
      break;
    }
    case 'dune':
      ellipse(x, y, 150 * p.s, 44 * p.s, 'rgba(221,163,78,0.55)');
      ellipse(x - 30 * p.s, y - 12 * p.s, 100 * p.s, 30 * p.s, 'rgba(246,207,139,0.7)');
      break;
  }
}

// ---------- characters ----------
function drawCat(x, y, coat, dir, walk, moving, opts = {}) {
  const bob = moving ? Math.abs(Math.sin(walk)) * 3.4 : Math.sin(state.t * 2 + x * 0.01) * 1.1;
  const s = opts.scale || 1;
  shadow(x, y + 15 * s, 17 * s);
  ctx.save();
  ctx.translate(x, y - bob);
  ctx.scale(dir * s, s);
  // Tail.
  ctx.strokeStyle = coat; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-13, 6);
  ctx.quadraticCurveTo(-27, 2, -25 + Math.sin(state.t * 3 + x) * 4, -15);
  ctx.stroke();
  // Legs.
  ctx.strokeStyle = coat; ctx.lineWidth = 6.4;
  const step = moving ? Math.sin(walk) * 8 : 0;
  ctx.beginPath(); ctx.moveTo(-6, 10); ctx.lineTo(-6 + step, 19); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(7, 10); ctx.lineTo(7 - step, 19); ctx.stroke();
  // Body.
  ellipse(0, 2, 16, 12.5, coat);
  ellipse(3, 6, 9, 7.5, 'rgba(255,255,255,0.55)');
  // Head with ears.
  ctx.fillStyle = coat;
  for (const e of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(9 + e * 8, -18); ctx.lineTo(11 + e * 11, -31); ctx.lineTo(17 + e * 3, -21);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(10.4 + e * 8, -20.4); ctx.lineTo(11.6 + e * 9.6, -27.4); ctx.lineTo(15 + e * 3.6, -21.4);
    ctx.closePath(); ctx.fillStyle = '#ffb3c2'; ctx.fill(); ctx.fillStyle = coat;
  }
  ellipse(13, -13, 12.5, 11, coat);
  // Face: eye, nose, whiskers, blush.
  ellipse(18.5, -14.5, 2.1, 2.7, '#26303a');
  ellipse(19.2, -15.4, 0.75, 0.95, '#ffffff');
  ellipse(24.6, -10.6, 2, 1.5, '#e87a92');
  ctx.strokeStyle = 'rgba(60,60,70,0.55)'; ctx.lineWidth = 1.1;
  for (const o of [-2.6, 0.4]) {
    ctx.beginPath(); ctx.moveTo(21, -9 + o); ctx.lineTo(31, -10.6 + o * 1.7); ctx.stroke();
  }
  ellipse(14, -8.4, 3.6, 2.2, 'rgba(255,150,165,0.55)');
  if (opts.scarf) {
    ctx.fillStyle = opts.scarf;
    rr(2, -6.4, 17, 6.4, 3); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(3, -2); ctx.lineTo(-7 - (moving ? 5 : 0), 7 + Math.sin(state.t * 5) * 2.4); ctx.lineTo(4, 8);
    ctx.closePath(); ctx.fill();
  }
  if (opts.hat) { // captain hat
    ctx.fillStyle = '#fdf6e9';
    rr(3, -27, 21, 8, 4); ctx.fill();
    ctx.fillStyle = '#2e5a7a'; ctx.fillRect(3, -21, 21, 3.4);
    ellipse(13.5, -23.4, 2.6, 2.6, '#ffd76a');
  }
  ctx.restore();
  if (opts.name) {
    ctx.save();
    ctx.font = '700 13.5px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(24,42,52,0.66)';
    const w = ctx.measureText(opts.name).width + 16;
    rr(x - w / 2, y - 58 * s - bob, w, 20, 10); ctx.fill();
    ctx.fillStyle = '#ffe9b8';
    ctx.fillText(opts.name, x, y - 44 * s - bob);
    ctx.restore();
  }
}

function drawMouse(x, y, dir, walk) {
  const bob = Math.abs(Math.sin(walk)) * 2.6;
  shadow(x, y + 9, 11);
  ctx.save();
  ctx.translate(x, y - bob);
  ctx.scale(dir, 1);
  ctx.strokeStyle = '#d9a0ae'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-9, 4); ctx.quadraticCurveTo(-22, 6, -26, -3 + Math.sin(state.t * 6) * 3); ctx.stroke();
  ellipse(0, 2, 11, 8.4, '#a8adb8');
  ellipse(2, 5, 6.4, 4.8, '#e9ebf0');
  ellipse(4, -8, 5.6, 5.6, '#a8adb8');       // ear
  ellipse(4, -8, 3.2, 3.2, '#ffb3c2');
  ellipse(10, -3, 7.4, 6, '#b6bcc7');        // head
  ellipse(13.4, -4.6, 1.7, 2.2, '#26303a');
  ellipse(17.2, -1.4, 1.7, 1.3, '#e87a92');
  ctx.strokeStyle = 'rgba(60,60,70,0.5)'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(15, 0.4); ctx.lineTo(23, -0.6); ctx.stroke();
  // Tiny lantern Pip carries.
  const lx = 15, ly = 7 + Math.sin(state.t * 4) * 1.6;
  if (darkness() > 0.15) glow(lx, ly, 40, 'rgba(255,180,70,0.85)', 0.6);
  ellipse(lx, ly, 4.6, 5.6, '#ffb03a');
  ctx.restore();
}

function drawBoat(x, y, angle) {
  const bob = Math.sin(state.t * 2.6) * 2.6;
  ctx.save();
  ctx.translate(x, y + bob);
  // Wake rings.
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.ellipse(0, 14, 44 + Math.sin(state.t * 3) * 5, 13, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.rotate(clamp(Math.sin(angle) * 0.16, -0.18, 0.18));
  if (Math.cos(angle) < 0) ctx.scale(-1, 1);
  shadow(0, 16, 42);
  // Hull.
  ctx.beginPath();
  ctx.moveTo(-46, -4); ctx.lineTo(46, -4); ctx.lineTo(32, 16); ctx.lineTo(-30, 16); ctx.closePath();
  ctx.fillStyle = '#a4713f'; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-46, -4); ctx.lineTo(46, -4); ctx.lineTo(42, 3); ctx.lineTo(-41, 3); ctx.closePath();
  ctx.fillStyle = '#c98a4b'; ctx.fill();
  ctx.fillStyle = '#e2543e'; ctx.fillRect(-40, 6, 76, 4.6);
  // Mast, sail, flag.
  ctx.strokeStyle = '#7a4a2c'; ctx.lineWidth = 4.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4, -4); ctx.lineTo(-4, -74); ctx.stroke();
  const billow = 10 + Math.sin(state.t * 2.2) * 4 + (state.weather === 'storm' ? 8 : 0);
  ctx.beginPath();
  ctx.moveTo(-2, -72);
  ctx.quadraticCurveTo(26 + billow, -46, -2, -14);
  ctx.closePath();
  ctx.fillStyle = '#fff7ea'; ctx.fill();
  ctx.strokeStyle = 'rgba(160,120,70,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();
  ellipse(9, -44, 6.4, 6.4, '#e2543e'); // paw-print sun on the sail
  ctx.fillStyle = '#e2543e';
  ctx.beginPath();
  ctx.moveTo(-4, -74); ctx.lineTo(17 + Math.sin(state.t * 7) * 2.6, -69); ctx.lineTo(-4, -63);
  ctx.closePath(); ctx.fill();
  // Stern lantern.
  if (darkness() > 0.12) glow(-42, -20, 56, 'rgba(255,180,70,0.85)', 0.65);
  ellipse(-42, -20, 6.4, 7.8, '#ffb03a');
  ctx.restore();
}

function drawCollectables(cam) {
  const d = darkness();
  for (const l of world.lanterns) {
    if (l.taken) continue;
    const x = l.x - cam.x, y = l.y - cam.y + Math.sin(state.t * 2 + l.bob) * 5;
    if (x < -90 || y < -90 || x > innerWidth + 90 || y > innerHeight + 90) continue;
    glow(x, y, 66 + d * 40, 'rgba(255,190,80,0.9)', 0.5 + d * 0.45);
    ellipse(x, y, 14, 17, '#ffb03a');
    ctx.strokeStyle = 'rgba(160,80,20,0.7)'; ctx.lineWidth = 1.6;
    for (const o of [-8, 0, 8]) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(3, 14 - Math.abs(o)), 17, 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#c94f38'; ctx.fillRect(x - 8, y - 21, 16, 5);
    ctx.strokeStyle = '#c94f38'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(x, y + 17); ctx.lineTo(x, y + 30); ctx.stroke();
    // Sparkle cross.
    ctx.strokeStyle = 'rgba(255,240,190,0.95)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    const sp = 8 + Math.sin(state.t * 4 + l.bob) * 3;
    ctx.beginPath();
    ctx.moveTo(x + 20, y - 22 - sp); ctx.lineTo(x + 20, y - 22 + sp);
    ctx.moveTo(x + 20 - sp, y - 22); ctx.lineTo(x + 20 + sp, y - 22);
    ctx.stroke();
  }
  for (const f of world.fishSpots) {
    const x = f.x - cam.x, y = f.y - cam.y;
    if (x < -120 || y < -80 || x > innerWidth + 120 || y > innerHeight + 80) continue;
    const ready = f.cooldown <= 0;
    ctx.strokeStyle = ready ? 'rgba(190,240,255,0.85)' : 'rgba(190,240,255,0.3)';
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 3; i++) {
      const r = ((state.t * 26 + f.phase * 20 + i * 17) % 52) + 8;
      ctx.globalAlpha = ready ? 1 - r / 64 : 0.4;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (ready) {
      const jump = Math.max(0, Math.sin(state.t * 1.7 + f.phase)) ** 6;
      if (jump > 0.04) {
        ctx.save();
        ctx.translate(x, y - jump * 34);
        ctx.rotate(-0.7 + jump * 1.1);
        ellipse(0, 0, 15, 6.4, '#cfe9f7');
        ctx.fillStyle = '#8ac6e8';
        ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-23, -8); ctx.lineTo(-23, 8); ctx.closePath(); ctx.fill();
        ellipse(8, -2, 2, 2, '#26303a');
        ctx.restore();
      }
      ctx.font = '700 14px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(230,250,255,0.95)';
      ctx.fillText('fish here - press E', x, y - 34);
    }
  }
  if (waypoint) {
    const x = waypoint.x - cam.x, y = waypoint.y - cam.y;
    const pulse = 12 + Math.sin(state.t * 5) * 4;
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath(); ctx.moveTo(x, y - 30); ctx.lineTo(x + 17, y - 23); ctx.lineTo(x, y - 16); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#7a4a2c'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(x, y - 32); ctx.lineTo(x, y); ctx.stroke();
  }
}

// ---------- atmosphere ----------
function drawAtmosphere() {
  const d = darkness();
  const { sunset } = seaColors();
  if (sunset > 0.1 && d < 0.8) {
    ctx.fillStyle = `rgba(255,140,70,${sunset * 0.14})`;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
  }
  if (d > 0.03) {
    ctx.fillStyle = `rgba(10,18,54,${d * 0.42})`;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    // Stars.
    const srng = mulberry32(99);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 130; i++) {
      const x = srng() * innerWidth, y = srng() * innerHeight * 0.72;
      ctx.globalAlpha = d * (0.35 + 0.65 * Math.abs(Math.sin(state.t * 1.6 + i * 1.7)));
      ctx.beginPath(); ctx.arc(x, y, 1 + srng() * 1.7, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Moon.
    if (state.weather === 'storm' || state.weather === 'rain') { /* hidden behind cloud */ }
    const mx = innerWidth - 128, my = 104;
    glow(mx, my, 92, 'rgba(230,240,255,0.8)', d * 0.7);
    ellipse(mx, my, 30, 30, '#f4f1de');
    ellipse(mx - 10, my - 6, 6, 6, 'rgba(190,190,170,0.6)');
    ellipse(mx + 8, my + 10, 4.4, 4.4, 'rgba(190,190,170,0.6)');
  } else if (state.weather === 'clear' || state.weather === 'mist') {
    // Sun with rays.
    const sx = innerWidth - 128, sy = 104;
    glow(sx, sy, 120, 'rgba(255,220,120,0.9)', 0.75);
    ellipse(sx, sy, 34, 34, '#ffd76a');
    ellipse(sx, sy, 27, 27, '#ffe9a8');
  }
  // Drifting clouds (dark in a storm).
  const crng = mulberry32(31337);
  for (let i = 0; i < 9; i++) {
    const speed = state.weather === 'storm' ? 66 : 17;
    const cx = ((crng() * (WORLD.w + 700) + state.t * speed) % (innerWidth + 560)) - 280;
    const cy = 16 + crng() * 120;
    const dark = state.weather === 'storm' ? 'rgba(52,64,80,0.78)' : state.weather === 'rain' ? 'rgba(120,140,160,0.55)' : darkness() > 0.4 ? 'rgba(120,135,175,0.4)' : 'rgba(255,255,255,0.55)';
    ctx.fillStyle = dark;
    for (const [ox, oy, r] of [[0, 0, 30], [-30, 6, 21], [30, 6, 23], [-11, -11, 20], [14, -9, 18]]) {
      ctx.beginPath(); ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (state.weather === 'rain' || state.weather === 'storm') {
    ctx.strokeStyle = 'rgba(190,225,255,0.55)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    const rrng = mulberry32(555);
    const slant = state.weather === 'storm' ? 15 : 6;
    ctx.beginPath();
    for (let i = 0; i < (state.weather === 'storm' ? 240 : 150); i++) {
      const x = (rrng() * innerWidth + state.t * slant * 14) % innerWidth;
      const y = (rrng() * innerHeight + state.t * 780) % innerHeight;
      ctx.moveTo(x, y);
      ctx.lineTo(x - slant, y + 19);
    }
    ctx.stroke();
  }
  if (state.weather === 'mist') {
    const mrng = mulberry32(808);
    for (let i = 0; i < 12; i++) {
      const x = ((mrng() * (innerWidth + 600) + state.t * 22) % (innerWidth + 600)) - 300;
      const y = mrng() * innerHeight;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 230);
      g.addColorStop(0, 'rgba(240,248,252,0.34)');
      g.addColorStop(1, 'rgba(240,248,252,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, 230, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (state.lightning > 0) {
    ctx.fillStyle = `rgba(240,246,255,${state.lightning * 0.4})`;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
  }
  // Vignette.
  const vg = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, Math.min(innerWidth, innerHeight) * 0.42, innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(6,18,30,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
}

// ---------- HUD ----------
function panel(x, y, w, h) {
  rr(x, y, w, h, 16);
  ctx.fillStyle = 'rgba(18,36,48,0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,90,0.75)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
}
function drawMinimap(x, y, w, h, big = false) {
  panel(x, y, w, h);
  const sx = v => x + 12 + (v / WORLD.w) * (w - 24);
  const sy = v => y + 12 + (v / WORLD.h) * (h - 24);
  ctx.save();
  rr(x + 6, y + 6, w - 12, h - 12, 12);
  ctx.clip();
  ctx.fillStyle = '#17617f';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255,205,90,0.85)';
  ctx.lineWidth = big ? 3 : 2;
  ctx.setLineDash([1, 6]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ROUTE.forEach(([rx, ry], i) => { if (i === 0) ctx.moveTo(sx(rx), sy(ry)); else ctx.lineTo(sx(rx), sy(ry)); });
  ctx.stroke();
  ctx.setLineDash([]);
  for (const isl of ISLANDS) {
    ellipse(sx(isl.x), sy(isl.y), (isl.rx / WORLD.w) * (w - 24), (isl.ry / WORLD.h) * (h - 24), isl.land);
    ellipse(sx(isl.x), sy(isl.y), (isl.rx / WORLD.w) * (w - 24) * 0.62, (isl.ry / WORLD.h) * (h - 24) * 0.62, isl.deep);
    if (big) {
      ctx.font = '700 17px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(isl.name, sx(isl.x), sy(isl.y) + 6);
    }
  }
  for (const l of world.lanterns) if (!l.taken) ellipse(sx(l.x), sy(l.y), big ? 5 : 3.2, big ? 5 : 3.2, '#ffd76a');
  if (waypoint) ellipse(sx(waypoint.x), sy(waypoint.y), 5, 5, '#ff8a5c');
  // Player arrow.
  ctx.save();
  ctx.translate(sx(player.x), sy(player.y));
  ctx.rotate(player.inBoat ? player.boatAngle : (player.dir > 0 ? 0 : Math.PI));
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e2543e'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-7, -6.4); ctx.lineTo(-7, 6.4); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.font = '700 13px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(big ? 'The Lantern Archipelago' : 'map - M', x + 14, y + 24);
}

function drawHUD() {
  // Quest panel.
  const q = QUESTS[Math.min(state.quest, QUESTS.length - 1)];
  panel(18, 18, 408, 104);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a';
  ctx.font = '700 20px Georgia, serif';
  ctx.fillText(state.mode === 'win' ? 'The Beacon Is Lit!' : q.title, 38, 50);
  ctx.fillStyle = '#f4ecd9';
  ctx.font = '16.5px Georgia, serif';
  const words = (state.mode === 'win' ? 'Pip is home, the lanterns glow, and the festival can begin.' : q.text).split(' ');
  let line = '', ly = 76;
  for (const word of words) {
    if (ctx.measureText(line + word).width > 368 && line) { ctx.fillText(line, 38, ly); ly += 21; line = ''; }
    line += word + ' ';
  }
  if (line) ctx.fillText(line, 38, ly);
  // Progress pips.
  if (state.mode !== 'win') {
    const goal = q.goal, prog = Math.min(questProgress(), goal);
    for (let i = 0; i < goal; i++) {
      ellipse(48 + i * 26, 108, 8.4, 8.4, i < prog ? '#ffd76a' : 'rgba(255,255,255,0.22)');
      if (i < prog) ellipse(48 + i * 26, 108, 4, 4, '#e2543e');
    }
    ctx.font = '700 15px Georgia, serif';
    ctx.fillStyle = '#ffe9b8';
    ctx.fillText(`${prog} / ${goal}`, 56 + goal * 26, 113);
  }
  if (state.quest === 2 && state.mode === 'play') {
    const secs = Math.max(0, Math.ceil(state.stormTimer));
    ctx.font = '700 19px Georgia, serif';
    ctx.fillStyle = secs < 30 ? '#ff9a7a' : '#ffe9b8';
    ctx.fillText(`storm in ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, 300, 113);
  }

  // Satchel.
  panel(innerWidth - 252, 18, 234, 76);
  ctx.font = '700 19px Georgia, serif';
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(`Lanterns  ${state.lanterns} / 12`, innerWidth - 230, 50);
  ctx.fillText(`Fish basket  ${state.fish}`, innerWidth - 230, 78);

  // Clock + weather + where you are.
  const hour = Math.floor(state.clock * 24), min = Math.floor((state.clock * 24 - hour) * 60);
  const icons = { clear: 'clear', rain: 'rain', storm: 'STORM', mist: 'mist' };
  const here = islandAt(player.x, player.y);
  panel(18, innerHeight - 66, 342, 48);
  ctx.font = '700 17px Georgia, serif';
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(`${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}   ${icons[state.weather]}   ${here ? here.name : 'at sea'}`, 36, innerHeight - 36);

  // Controls hint.
  ctx.font = '15px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,246,225,0.92)';
  ctx.fillText('WASD sail & walk · Shift sprint · E talk / fish · Space meow · M map · T weather · click = waypoint', innerWidth / 2, innerHeight - 20);

  drawMinimap(innerWidth - 252, innerHeight - 196, 234, 160);
  if (state.bigMap) {
    ctx.fillStyle = 'rgba(8,22,34,0.55)';
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    const w = Math.min(innerWidth * 0.86, 1080), h = w * 0.66;
    drawMinimap((innerWidth - w) / 2, (innerHeight - h) / 2, w, h, true);
  }

  // Toast.
  if (state.toastT > 0 && state.toast) {
    ctx.font = '700 19px Georgia, serif';
    const w = Math.min(innerWidth - 80, ctx.measureText(state.toast).width + 52);
    const x = (innerWidth - w) / 2, y = innerHeight - 138;
    panel(x, y, w, 46);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3d6';
    ctx.fillText(state.toast, innerWidth / 2, y + 30, w - 36);
  }
}

function drawTitle() {
  ctx.fillStyle = 'rgba(8,26,40,0.42)';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.textAlign = 'center';
  glow(innerWidth / 2, innerHeight * 0.34, 340, 'rgba(255,190,80,0.75)', 0.55);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 74px Georgia, serif';
  ctx.fillText('Lantern Archipelago', innerWidth / 2, innerHeight * 0.34);
  ctx.font = 'italic 27px Georgia, serif';
  ctx.fillStyle = '#fff7ea';
  ctx.fillText('— Three Cats & a Mouse —', innerWidth / 2, innerHeight * 0.34 + 46);
  ctx.font = '20px Georgia, serif';
  ctx.fillStyle = '#eaf4f8';
  ctx.fillText('Five islands, one little boat, twelve lost lanterns, and a storm on the way.', innerWidth / 2, innerHeight * 0.34 + 92);
  ctx.fillText('Walk, sail, fish and talk your way home to the great beacon.', innerWidth / 2, innerHeight * 0.34 + 122);
  const pulse = 1 + Math.sin(state.t * 3.4) * 0.035;
  ctx.save();
  ctx.translate(innerWidth / 2, innerHeight * 0.34 + 190);
  ctx.scale(pulse, pulse);
  rr(-168, -30, 336, 60, 30);
  ctx.fillStyle = '#e2543e'; ctx.fill();
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 2.6; ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 25px Georgia, serif';
  ctx.fillText('Set sail  (Enter)', 0, 9);
  ctx.restore();
  ctx.font = '16px Georgia, serif';
  ctx.fillStyle = 'rgba(255,246,225,0.9)';
  ctx.fillText('WASD / arrows · Shift sprint · E talk & fish · M map · T weather · click sets a waypoint', innerWidth / 2, innerHeight - 34);
}

function drawWin() {
  ctx.fillStyle = 'rgba(8,26,40,0.34)';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.textAlign = 'center';
  glow(innerWidth / 2, innerHeight * 0.36, 380, 'rgba(255,190,80,0.85)', 0.65);
  ctx.fillStyle = '#ffe9b8';
  ctx.font = '700 66px Georgia, serif';
  ctx.fillText('The Beacon Is Lit!', innerWidth / 2, innerHeight * 0.36);
  ctx.font = '24px Georgia, serif';
  ctx.fillStyle = '#fff7ea';
  ctx.fillText(`Pip is home safe. You gathered ${state.lanterns} lanterns and caught ${state.fish} fish.`, innerWidth / 2, innerHeight * 0.36 + 52);
  ctx.fillText('The festival of lights can begin — every island glows tonight.', innerWidth / 2, innerHeight * 0.36 + 86);
  ctx.font = '700 22px Georgia, serif';
  ctx.fillStyle = '#ffd76a';
  ctx.fillText('Press Enter to sail the archipelago again', innerWidth / 2, innerHeight * 0.36 + 140);
}

// ---------- render ----------
function render() {
  const cam = camera();
  const shakeX = state.shake ? (rng() - 0.5) * 13 * state.shake : 0;
  const shakeY = state.shake ? (rng() - 0.5) * 13 * state.shake : 0;
  const view = { x: cam.x + shakeX, y: cam.y + shakeY };
  drawSea(view);
  for (const isl of ISLANDS) drawIsland(isl, view);
  drawCollectables(view);
  // Props and characters together, sorted by feet height for depth.
  const actors = [
    ...world.props.map(p => ({ y: p.y, draw: () => drawProp(p, view) })),
    ...world.villagers.map(v => ({
      y: v.y,
      draw: () => drawCat(v.x - view.x, v.y - view.y, v.coat, v.dir, v.walk, true, { name: v.name }),
    })),
    { y: pip.y, draw: () => drawMouse(pip.x - view.x, pip.y - view.y, pip.dir, pip.walk) },
    {
      y: player.y + 2,
      draw: () => {
        if (player.inBoat) {
          drawBoat(player.x - view.x, player.y - view.y, player.boatAngle);
          drawCat(player.x - view.x - 6, player.y - view.y - 20, player.coat, player.dir, player.walk, false, { scarf: player.scarf, hat: true, name: 'Captain Mochi' });
          drawMouse(player.x - view.x + 26, player.y - view.y - 8, player.dir, pip.walk);
        } else {
          drawCat(player.x - view.x, player.y - view.y, player.coat, player.dir, player.walk, player.moving, { scarf: player.scarf, hat: true, name: 'Captain Mochi' });
        }
      },
    },
  ].sort((a, b) => a.y - b.y);
  for (const a of actors) a.draw();
  for (const p of particles) {
    ctx.globalAlpha = 1 - p.t / p.life;
    ellipse(p.x - view.x, p.y - view.y, p.r, p.r, p.color);
  }
  ctx.globalAlpha = 1;
  ctx.font = '700 21px Georgia, serif';
  ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = 1 - f.t / 1.7;
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x - view.x, f.y - view.y);
  }
  ctx.globalAlpha = 1;
  drawAtmosphere();
  if (state.mode === 'title') drawTitle();
  else {
    drawHUD();
    if (state.mode === 'win') drawWin();
  }
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Small hook so automated play-tests can read the game state.
window.__lanternArchipelago = { state, player, pip, world, interact, startGame };
