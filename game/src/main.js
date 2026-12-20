// main.js — Aurora Harbor: Night Post Pilot. Owns the game state (menu,
// briefing, flying, paused, debrief), the cameras, particles, cargo and
// objective checks, and draws the world each frame. The flight model lives
// in physics.js, the route in missions.js, the islands in world.js.

import { Renderer, Geo, mat4Identity, mat4Multiply, mat4Perspective, mat4LookAt, mat4Compose } from './engine.js';
import { clamp, lerp, dailySeed, DEG } from './rng.js';
import { PLACES, LIGHTHOUSE, CARGO_DOCK, terrainHeight } from './world.js';
import { buildTerrainGeo, buildStaticWorld, buildClouds, makeWindowTexture, makeCloudTexture } from './scenery.js';
import { buildAircraftGeo, buildPropellerGeo, buildPropBlurGeo, buildRingGeo, buildCrateGeo } from './aircraft.js';
import { newPlaneState, stepPlane, forwardVector, headingDeg, ringPass, distanceTo, sortieGrade } from './physics.js';
import { planSortie, planWeather, BADGES, SORTIES, THERMALS } from './missions.js';
import { drawFlightHud } from './hud.js';
import { drawMenu, drawHowTo, drawPause, drawDebrief, hitButton } from './screens.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';
import { readShotRequest } from './shots.js';

const glCanvas = document.getElementById('gl');
const hudCanvas = document.getElementById('hud');
const hud = hudCanvas.getContext('2d');
const statusEl = document.getElementById('status');
const renderer = new Renderer(glCanvas);
const input = new Input(hudCanvas);
const sound = new SoundBank();

const shot = readShotRequest();
let seed = shot ? shot.seed : dailySeed();
let daily = true;

const meshes = {
  terrain: renderer.upload(buildTerrainGeo()),
  aircraft: renderer.upload(buildAircraftGeo()),
  propeller: renderer.upload(buildPropellerGeo()),
  propBlur: renderer.upload(buildPropBlurGeo()),
  ring: renderer.upload(buildRingGeo(46)),
  crate: renderer.upload(buildCrateGeo()),
};
const staticWorld = buildStaticWorld();
meshes.static = renderer.upload(staticWorld.geo);
const windowTexture = renderer.makeTexture(makeWindowTexture());
const cloudTexture = renderer.makeTexture(makeCloudTexture());
const clouds = buildClouds(seed);

// Lighthouse beam: a long translucent cone from the lamp room.
const beamGeo = new Geo();
{
  const sides = 14, len = 520, rad = 58;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    beamGeo.tri([0, 0, 0],
      [len, Math.cos(a0) * rad, Math.sin(a0) * rad],
      [len, Math.cos(a1) * rad, Math.sin(a1) * rad],
      [1.0, 0.88, 0.55], 1);
  }
}
meshes.beam = renderer.upload(beamGeo);

const game = {
  mode: 'menu',
  plane: newPlaneState(PLACES.runwayStart()),
  sortie: planSortie(seed),
  weather: planWeather(seed),
  legIndex: 0,
  subRing: false,
  score: 0,
  rings: 0,
  centred: 0,
  sortieId: 'fireline',
  combo: 0,
  bestCombo: 0,
  inThermal: '',
  cargo: { state: 'aboard', x: 0, y: 0, z: 0, vy: 0 },
  camera: 'chase',
  camPos: [-1450, 90, 1520],
  elapsed: 0,
  toast: '',
  toastUntil: 0,
  warning: '',
  result: null,
  particles: [],
  badgesEarned: new Set(loadJson('aurora-badges', [])),
  best: loadJson('aurora-best', null),
  stallHornAt: 0,
  finished: false,
};

function loadJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function saveJson(key, value) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

function currentLeg() { return game.sortie.legs[game.legIndex]; }
function activeRing() {
  const leg = currentLeg();
  if (!leg) return null;
  if (game.subRing && leg.then) return leg.then.ring;
  return leg.ring || null;
}
function objectiveTarget() {
  const leg = currentLeg();
  if (!leg) return null;
  const ring = activeRing();
  if (ring) return { x: ring.x, y: ring.y, z: ring.z, label: ring.label };
  if (leg.kind === 'photo') return { ...leg.target };
  if (leg.kind === 'land') return { x: -1250, y: 40, z: 1250, label: 'Harbour Strip' };
  if (leg.kind === 'takeoff') return { x: 420, y: 225, z: 760, label: 'Gull Rock' };
  return null;
}

function toast(text, seconds = 4.5) {
  game.toast = text;
  game.toastUntil = performance.now() / 1000 + seconds;
  statusEl.textContent = text;
}

function startSortie() {
  seed = daily ? dailySeed() : (Math.random() * 1e9) | 0;
  game.sortie = planSortie(seed, game.sortieId);
  game.combo = 0;
  game.bestCombo = 0;
  game.inThermal = '';
  game.weather = planWeather(seed);
  game.plane = newPlaneState(PLACES.runwayStart());
  game.legIndex = 0;
  game.subRing = false;
  game.score = 0;
  game.rings = 0;
  game.centred = 0;
  game.cargo = { state: 'aboard', x: 0, y: 0, z: 0, vy: 0 };
  game.elapsed = 0;
  game.finished = false;
  game.result = null;
  game.camera = 'chase';
  game.mode = 'flying';
  sound.unlock();
  toast('Leg 1 — full throttle (Shift), pull back at 65 kt', 6);
}

// Combo chain: quality hits (centred ring, direct drop, clean survey)
// build the chain; each link adds +25% up to double points. A plain leg
// keeps the chain, a missed leg breaks it.
function award(points, why, quality = false) {
  if (quality) {
    game.combo++;
    game.bestCombo = Math.max(game.bestCombo, game.combo);
  }
  const mult = 1 + 0.25 * Math.min(game.combo, 4);
  const total = Math.round(points * mult);
  game.score += total;
  toast(`+${total}${mult > 1 ? ` (combo x${mult.toFixed(2).replace(/0$/, '')})` : ''} · ${why}`, 4.5);
}

function advanceLeg() {
  const leg = currentLeg();
  if (leg && leg.then && !game.subRing) {
    game.subRing = true;
    sound.radioBlip();
    return;
  }
  game.subRing = false;
  game.legIndex++;
  if (game.legIndex >= game.sortie.legs.length) {
    finishSortie(true, 'Fireline held, back at base');
  } else {
    sound.radioBlip();
    const next = currentLeg();
    toast(`Leg ${game.legIndex + 1} — ${next.title}`, 5);
  }
}

function earnBadge(id) {
  if (!game.badgesEarned.has(id)) {
    game.badgesEarned.add(id);
    saveJson('aurora-badges', [...game.badgesEarned]);
    const badge = BADGES.find((b) => b.id === id);
    if (badge) toast(`Badge earned: ${badge.name}`, 5);
    return badge ? badge.name : null;
  }
  return null;
}

function finishSortie(good, title) {
  if (game.finished) return;
  game.finished = true;
  const s = game.plane;
  const grade = sortieGrade({
    score: game.score, parScore: game.sortie.parScore,
    seconds: game.elapsed, parSeconds: game.sortie.parSeconds,
    damage: s.damage, fuelLeft: s.fuel,
  });
  const newBadges = [];
  if (good && s.damage < 5) { const b = earnBadge('greased'); if (b) newBadges.push(b); }
  if (good && grade.letter === 'S') { const b = earnBadge('s-grade'); if (b) newBadges.push(b); }
  const mins = Math.floor(game.elapsed / 60), secs = Math.floor(game.elapsed % 60);
  game.result = {
    good,
    title,
    subtitle: good ? 'The ground crews cheer from the firebreak.' : 'The tanker is bent, but the pilot walks away.',
    grade: good ? grade.letter : '—',
    score: game.score,
    legsDone: Math.min(game.legIndex + (good ? 1 : 0), game.sortie.legs.length),
    legsTotal: game.sortie.legs.length,
    rings: game.rings,
    centred: game.centred,
    bestCombo: game.bestCombo,
    timeText: `${mins}:${String(secs).padStart(2, '0')}`,
    damage: s.damage,
    fuel: s.fuel,
    newBadges,
  };
  if (good && (!game.best || game.score > game.best.score)) {
    game.best = { score: game.score, grade: grade.letter };
    saveJson('aurora-best', game.best);
  }
  game.mode = 'debrief';
  sound.fanfare(good);
  statusEl.textContent = `${title}. Score ${game.score}, grade ${game.result.grade}.`;
}

function burst(x, y, z, colour, count = 42, speed = 16, life = 1.4, size = 2.6) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.acos(Math.random() * 2 - 1);
    const v = speed * (0.35 + Math.random() * 0.85);
    game.particles.push({
      x, y, z,
      vx: Math.sin(b) * Math.cos(a) * v, vy: Math.cos(b) * v + 4, vz: Math.sin(b) * Math.sin(a) * v,
      life: life * (0.6 + Math.random() * 0.7), maxLife: life,
      colour, size,
    });
  }
}

function checkObjectives(prev) {
  const leg = currentLeg();
  const s = game.plane;
  if (!leg) return;
  const ring = activeRing();
  if ((leg.kind === 'ring' || leg.kind === 'scoop') && ring) {
    const pass = ringPass(prev, s, ring);
    if (pass) {
      game.rings++;
      if (pass.centred) game.centred++;
      const base = game.subRing ? leg.then.score : leg.score;
      if (leg.kind === 'scoop') {
        game.cargo = { state: 'aboard', x: 0, y: 0, z: 0, vy: 0 };
        award(base + (pass.centred ? 250 : 0), 'Tank full — scoop run complete', pass.centred);
      } else {
        award(base + (pass.centred ? 250 : 0), pass.centred ? 'Centred it! Threaded the needle' : `${ring.label} gate cleared`, pass.centred);
      }
      burst(ring.x, ring.y, ring.z, pass.centred ? [1, 0.9, 0.45] : [0.5, 0.95, 0.85], 56, 20, 1.6, 3);
      sound.ringChime(pass.centred);
      if (game.centred >= 3) earnBadge('centred');
      advanceLeg();
    }
  } else if (leg.kind === 'photo') {
    const dist = distanceTo(s, leg.target);
    if (dist < 270 && s.y > 85 && s.y < 205) {
      award(leg.score, 'Smoke column surveyed for the crews', true);
      earnBadge('almanac');
      sound.ringChime(true);
      burst(leg.target.x, leg.target.y, leg.target.z, [1, 0.95, 0.7], 40, 14, 1.4, 3);
      advanceLeg();
    }
  } else if (leg.kind === 'land') {
    if (s.onGround && s.speed < 9 && game.elapsed > 20) {
      const gentle = s.damage < 12;
      award(leg.score + (gentle ? 300 : 0), gentle ? 'Greased it onto the strip' : 'Home, with stories to tell');
      finishSortie(true, 'Home before dark');
    }
  }
}

function updateCargo(dt) {
  const cargo = game.cargo;
  if (cargo.state !== 'falling') return;
  cargo.vy = Math.max(-7, cargo.vy - 9.8 * dt);
  cargo.y += cargo.vy * dt;
  cargo.x += game.weather.windX * 0.7 * dt;
  cargo.z += game.weather.windZ * 0.7 * dt;
  const ground = Math.max(terrainHeight(cargo.x, cargo.z), 0);
  if (cargo.y <= ground + 2) {
    cargo.y = ground + 2;
    cargo.state = 'landed';
    const leg = currentLeg();
    const ring = activeRing();
    const off = ring ? Math.hypot(cargo.x - ring.x, cargo.z - ring.z) : 9999;
    sound.thud(false);
    burst(cargo.x, cargo.y + 2, cargo.z, [0.35, 0.75, 1.0], 42, 11, 1.1, 2.6);
    if (leg && leg.kind === 'cargo') {
      if (off <= CARGO_DOCK.radius) {
        award(leg.score + (off < 45 ? 250 : 0), off < 45 ? 'Direct hit — fire knocked down!' : 'Water on the fire', off < 45);
        earnBadge('postman');
      } else if (off <= CARGO_DOCK.radius * 2.2) {
        award(250, 'Water ashore, crews will use what is left');
      } else {
        game.combo = 0;
        toast('The water fell in the pines. Leg lost, combo broken.', 5);
      }
      advanceLeg();
    }
  }
}

function dropCargo() {
  const leg = currentLeg();
  if (!leg || leg.kind !== 'cargo' || game.cargo.state !== 'aboard') {
    toast(game.cargo.state !== 'aboard' ? 'The tank is already empty' : 'No water to drop on this leg', 3);
    return;
  }
  const s = game.plane;
  game.cargo = { state: 'falling', x: s.x, y: s.y - 3, z: s.z, vy: s.vspeed };
  sound.cargoDrop();
  toast('Water away — watch it drift with the wind', 4);
}

function handleActions() {
  for (const action of input.drainActions()) {
    if (action === 'pointer' || action === 'confirm') sound.unlock();
    if (game.mode === 'menu' && action.startsWith('sortie')) {
      game.sortieId = SORTIES[Number(action.slice(6))].id;
      toast(`Sortie: ${SORTIES[Number(action.slice(6))].name}`, 3);
    }
    else if (game.mode === 'menu' && (action === 'confirm')) startSortie();
    else if (game.mode === 'flying') {
      if (action === 'pause') game.mode = 'paused';
      else if (action === 'camera') {
        game.camera = game.camera === 'chase' ? 'cockpit' : game.camera === 'cockpit' ? 'orbit' : 'chase';
        toast(`Camera: ${game.camera}`, 2);
      } else if (action === 'cargo') dropCargo();
      else if (action === 'mute') toast(sound.toggleMute() ? 'Sound off' : 'Sound on', 2);
      else if (action === 'help') game.mode = 'howto';
      else if (action === 'restart') startSortie();
    } else if (game.mode === 'paused') {
      if (action === 'pause' || action === 'confirm') game.mode = 'flying';
      else if (action === 'restart') startSortie();
    } else if (game.mode === 'howto') {
      if (action === 'help' || action === 'pause' || action === 'confirm') game.mode = game.returnMode || 'menu';
    } else if (game.mode === 'debrief') {
      if (action === 'confirm' || action === 'restart') startSortie();
    }
  }
}

hudCanvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  const rect = hudCanvas.getBoundingClientRect();
  const id = hitButton(e.clientX - rect.left, e.clientY - rect.top);
  if (!id) return;
  if (id.startsWith('sortie')) { game.sortieId = SORTIES[Number(id.slice(6))].id; toast(`Sortie: ${SORTIES[Number(id.slice(6))].name}`, 3); }
  else if (id === 'fly' || id === 'again') startSortie();
  else if (id === 'howto') { game.returnMode = game.mode; game.mode = 'howto'; }
  else if (id === 'daily') { daily = !daily; toast(daily ? 'Daily route: same isles for everyone today' : 'Free route: a fresh sortie each flight', 3); }
  else if (id === 'back') game.mode = game.returnMode || 'menu';
  else if (id === 'resume') game.mode = 'flying';
  else if (id === 'restart') startSortie();
  else if (id === 'menu') { game.mode = 'menu'; game.plane = newPlaneState(PLACES.runwayStart()); }
});

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.resize(w, h);
  hudCanvas.width = w;
  hudCanvas.height = h;
}
window.addEventListener('resize', resize);
resize();

// Shot presets: park the sortie mid-leg for the entry screenshots.
if (shot) {
  const p = shot.preset;
  game.mode = 'flying';
  game.legIndex = p.leg;
  game.score = p.score;
  game.camera = p.camera;
  game.elapsed = 320;
  game.plane = newPlaneState({ x: p.plane.x, y: p.plane.y, z: p.plane.z, headingDeg: p.plane.headingDeg });
  Object.assign(game.plane, {
    pitch: p.plane.pitch, roll: p.plane.roll, speed: p.plane.speed,
    throttle: p.plane.throttle, onGround: false, fuel: 74, vspeed: p.plane.pitch * p.plane.speed,
  });
  if (p.ring) {
    const leg = game.sortie.legs[p.leg];
    leg.ring = { x: p.ring.x, y: p.ring.y, z: p.ring.z, heading: p.ring.headingDeg * DEG, radius: p.ring.radius, label: p.ring.label };
    if (leg.kind !== 'ring' && leg.kind !== 'cargo') leg.kind = 'ring';
    leg.title = leg.title || p.ring.label;
  }
  toast(p.toast, 9999);
}

function cameraFor(time) {
  const s = game.plane;
  const f = forwardVector(s);
  if (game.mode === 'menu' || game.mode === 'howto') {
    const a = time * 0.045;
    const eye = [-1250 + Math.sin(a) * 560, 215 + Math.sin(time * 0.11) * 36, 1250 + Math.cos(a) * 560];
    return { eye, centre: [-1120, 60, 1330], up: [0, 1, 0], fov: 58 * DEG };
  }
  if (game.camera === 'cockpit') {
    const eye = [s.x + f.x * 1.6, s.y + 2.9 + f.y * 1.6, s.z + f.z * 1.6];
    const centre = [eye[0] + f.x * 120, eye[1] + f.y * 120 - 13, eye[2] + f.z * 120];
    const up = [Math.sin(s.roll) * 0.9, Math.cos(s.roll), 0];
    const right = [Math.cos(s.heading), 0, Math.sin(s.heading)];
    up[0] = -right[0] * Math.sin(s.roll);
    up[2] = -right[2] * Math.sin(s.roll);
    return { eye, centre, up, fov: 66 * DEG };
  }
  if (game.camera === 'orbit') {
    const a = time * 0.22;
    const eye = [s.x + Math.sin(a) * 46, s.y + 14, s.z + Math.cos(a) * 46];
    return { eye, centre: [s.x, s.y + 1, s.z], up: [0, 1, 0], fov: 55 * DEG };
  }
  // Chase: behind and above, smoothed, leaning into the bank a little.
  const back = 20 + s.speed * 0.04;
  const desired = [
    s.x - Math.sin(s.heading) * back,
    s.y + 7.2 - s.pitch * 8,
    s.z + Math.cos(s.heading) * back,
  ];
  const k = shot ? 1 : 0.085;
  game.camPos = [
    lerp(game.camPos[0], desired[0], k),
    lerp(game.camPos[1], desired[1], k),
    lerp(game.camPos[2], desired[2], k),
  ];
  const ground = Math.max(terrainHeight(game.camPos[0], game.camPos[2]), 0) + 3.5;
  if (game.camPos[1] < ground) game.camPos[1] = ground;
  const centre = [s.x + f.x * 42, s.y - 2.4 + f.y * 28, s.z + f.z * 42];
  const right = [Math.cos(s.heading), 0, Math.sin(s.heading)];
  const lean = Math.sin(s.roll) * 0.38;
  const up = [-right[0] * lean, Math.cos(s.roll * 0.38), -right[2] * lean];
  return { eye: game.camPos, centre, up, fov: (58 + clamp(s.speed - 55, 0, 45) * 0.16) * DEG };
}

function projectToScreen(viewProj, point, w, h) {
  const [x, y, z] = point;
  const m = viewProj;
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 0.1) return { x: w / 2, y: h * 0.3, onScreen: false };
  const sx = (cx / cw * 0.5 + 0.5) * w;
  const sy = (0.5 - cy / cw * 0.5) * h;
  return { x: sx, y: sy, onScreen: sx > 40 && sx < w - 40 && sy > 90 && sy < h - 190 };
}

function drawCloudBillboards(viewProj, cam) {
  const geo = new Geo();
  const fwd = [cam.centre[0] - cam.eye[0], cam.centre[1] - cam.eye[1], cam.centre[2] - cam.eye[2]];
  const fl = Math.hypot(...fwd) || 1;
  const f = fwd.map((v) => v / fl);
  let right = [f[2] * 0 - 1 * f[2], 0, f[0]]; // cross(up, f) simplified below
  right = [-f[2], 0, f[0]];
  const rl = Math.hypot(...right) || 1;
  right = right.map((v) => v / rl);
  for (const cloud of clouds) {
    const hw = cloud.w / 2, hh = cloud.w * 0.21;
    const c = [cloud.x, cloud.y, cloud.z];
    const tint = [0.94 * cloud.tint, 0.70 * cloud.tint, 0.90 * cloud.tint];
    const P = (sx, sy, u, v) => [c[0] + right[0] * sx * hw, c[1] + sy * hh, c[2] + right[2] * sx * hw, u, v];
    geo.quad(P(-1, -1, 0, 0), P(1, -1, 1, 0), P(1, 1, 1, 1), P(-1, 1, 0, 1), tint, 0.72);
  }
  const mesh = renderer.upload(geo);
  renderer.gl.depthMask(false);
  renderer.drawLit(mesh, viewProj, mat4Identity(), { texture: cloudTexture, alpha: 0.33 });
  renderer.gl.depthMask(true);
  renderer.gl.deleteBuffer(mesh.buf);
}

function drawWorld(time, w, h) {
  const cam = cameraFor(time);
  const proj = mat4Perspective(cam.fov, w / h, 0.4, 16000);
  const view = mat4LookAt(cam.eye, cam.centre, cam.up);
  const viewProj = mat4Multiply(proj, view);
  renderer.beginFrame();
  // Sky follows the camera orientation only.
  const skyView = mat4LookAt([0, 0, 0],
    [cam.centre[0] - cam.eye[0], cam.centre[1] - cam.eye[1], cam.centre[2] - cam.eye[2]], cam.up);
  renderer.drawSky(mat4Multiply(proj, skyView), time);
  renderer.drawSea(viewProj, cam.eye, time);
  renderer.drawLit(meshes.terrain, viewProj, mat4Identity());
  renderer.drawLit(meshes.static, viewProj, mat4Identity(), { texture: windowTexture });

  // Lighthouse beam sweeping the dusk.
  const beamYaw = time * 0.35;
  const beamModel = mat4Compose(LIGHTHOUSE.x, LIGHTHOUSE.baseY + 78, LIGHTHOUSE.z, -beamYaw, -0.045, 0);
  renderer.gl.depthMask(false);
  renderer.drawLit(meshes.beam, viewProj, beamModel, { alpha: 0.15 });
  const beamModel2 = mat4Compose(LIGHTHOUSE.x, LIGHTHOUSE.baseY + 78, LIGHTHOUSE.z, -beamYaw + Math.PI, -0.045, 0);
  renderer.drawLit(meshes.beam, viewProj, beamModel2, { alpha: 0.10 });
  renderer.gl.depthMask(true);

  // Target rings: active gold and pulsing, the next one faint.
  const ring = (game.mode === 'flying' || game.mode === 'paused' || game.mode === 'debrief') ? activeRing() : null;
  if (ring) {
    const pulse = 1 + Math.sin(time * 3.2) * 0.02;
    const model = mat4Compose(ring.x, ring.y, ring.z, Math.PI - ring.heading, 0, time * 0.25, (ring.radius / 46) * pulse);
    renderer.drawLit(meshes.ring, viewProj, model);
    const leg = currentLeg();
    if (leg && leg.then && !game.subRing) {
      const next = leg.then.ring;
      const m2 = mat4Compose(next.x, next.y, next.z, Math.PI - next.heading, 0, 0, next.radius / 46);
      renderer.drawLit(meshes.ring, viewProj, m2, { tint: [0.45, 0.55, 0.7], alpha: 0.75 });
    }
  }

  // Cargo crate under its parachute.
  if (game.cargo.state === 'falling' || game.cargo.state === 'landed') {
    const sway = game.cargo.state === 'falling' ? Math.sin(time * 1.7) * 0.16 : 0;
    const model = mat4Compose(game.cargo.x, game.cargo.y, game.cargo.z, time * 0.2, 0, sway);
    renderer.drawLit(meshes.crate, viewProj, model);
  }

  // The plane and her propeller.
  const s = game.plane;
  const planeModel = mat4Compose(s.x, s.y, s.z, -s.heading, s.pitch, -s.roll);
  renderer.drawLit(meshes.aircraft, viewProj, planeModel);
  const f = forwardVector(s);
  const propPos = [s.x + f.x * 5.75, s.y + 0.1 + f.y * 5.75, s.z + f.z * 5.75];
  const propModel = mat4Multiply(
    mat4Compose(propPos[0], propPos[1], propPos[2], -s.heading, s.pitch, -s.roll),
    mat4Compose(0, 0, 0, 0, 0, s.propAngle));
  if (game.camera !== 'cockpit') renderer.drawLit(meshes.propeller, viewProj, propModel);
  if (s.throttle > 0.12 && s.fuel > 0) {
    renderer.gl.depthMask(false);
    renderer.drawLit(meshes.propBlur, viewProj, propModel, {
      alpha: game.camera === 'cockpit' ? 0.09 : 0.16 + s.throttle * 0.2,
    });
    renderer.gl.depthMask(true);
  }

  drawCloudBillboards(viewProj, cam);

  // Lamps, particles and the volcano's ash column as point sprites.
  renderer.drawPoints(staticWorld.lampPoints, viewProj, 0.95);
  const pts = [];
  for (const p of game.particles) {
    const fade = clamp(p.life / p.maxLife, 0, 1);
    pts.push(p.x, p.y, p.z, p.colour[0] * fade, p.colour[1] * fade, p.colour[2] * fade, p.size);
  }
  // Ash drifting from Cinder Peak's crater.
  for (let i = 0; i < 26; i++) {
    const t = ((time * 0.05 + i / 26) % 1);
    pts.push(
      1350 + Math.sin(i * 7.3 + time * 0.4) * (14 + t * 90) + game.weather.windX * t * 26,
      395 + t * 300,
      -1050 + Math.cos(i * 5.1) * (14 + t * 70) + game.weather.windZ * t * 26,
      0.55, 0.48, 0.58, 7 + t * 22);
  }
  renderer.drawPoints(new Float32Array(pts), viewProj, 0.9);
  return { viewProj, cam };
}

function clockText() {
  if (shot) return shot.preset.clock;
  const start = 11 * 60 + 36;
  const total = start + Math.floor(game.elapsed * 0.1);
  const hh = Math.floor(total / 60) % 24, mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

let lastTime = performance.now() / 1000;
let accumulator = 0;

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now() / 1000;
  const dt = Math.min(0.05, now - lastTime);
  lastTime = now;
  const w = hudCanvas.width, h = hudCanvas.height;
  handleActions();

  if (game.mode === 'flying' && !shot) {
    accumulator += dt;
    const step = 1 / 120;
    while (accumulator >= step) {
      accumulator -= step;
      game.elapsed += step;
      const prev = { x: game.plane.x, y: game.plane.y, z: game.plane.z };
      const gust = Math.sin(game.elapsed * 1.7) * game.weather.gustiness * 0.55
        + Math.sin(game.elapsed * 4.3) * game.weather.gustiness * 0.3;
      stepPlane(game.plane, input.flight(), step, {
        windX: game.weather.windX, windZ: game.weather.windZ,
        gust: game.plane.onGround ? 0 : gust,
      });
      // Midday thermals: free lift inside the column over each island.
      game.inThermal = '';
      if (!game.plane.onGround) {
        for (const th of THERMALS) {
          if (Math.hypot(game.plane.x - th.x, game.plane.z - th.z) < th.radius) {
            game.plane.y += th.lift * step;
            game.inThermal = th.label;
            break;
          }
        }
      }
      const events = game.plane.events || [];
      for (const ev of events) {
        if (ev === 'takeoff') {
          award(currentLeg().kind === 'takeoff' ? currentLeg().score : 0, 'Wheels up — the evening is yours');
          earnBadge('first-flight');
          if (currentLeg().kind === 'takeoff') advanceLeg();
        } else if (ev === 'touchdown') {
          sound.thud(false);
          toast('Touchdown. Roll out and brake with X', 3.5);
        } else if (ev === 'hard-landing') {
          sound.thud(true);
          toast(`Hard arrival — airframe damage ${Math.round(game.plane.damage)}%`, 4);
          burst(game.plane.x, game.plane.y, game.plane.z, [0.8, 0.7, 0.55], 30, 10, 1.1, 2.6);
        } else if (ev === 'crash' || ev === 'ditched' || ev === 'broke-up') {
          sound.crash();
          burst(game.plane.x, game.plane.y + 2, game.plane.z, [1, 0.55, 0.25], 90, 22, 1.8, 3.4);
          finishSortie(false, ev === 'ditched' ? 'Ditched in the harbour' : 'The evening ends early');
        }
      }
      if (game.mode === 'flying') checkObjectives(prev);
      updateCargo(step);
      // Exhaust puffs and wingtip vapour in hard turns.
      const s = game.plane;
      if (s.throttle > 0.25 && Math.random() < 0.5) {
        const f = forwardVector(s);
        game.particles.push({
          x: s.x - f.x * 6, y: s.y - 0.4, z: s.z - f.z * 6,
          vx: -f.x * 6, vy: 1.2, vz: -f.z * 6,
          life: 0.9, maxLife: 0.9, colour: [0.75, 0.72, 0.8], size: 2.2,
        });
      }
    }
    const s = game.plane;
    sound.setFlight(s.throttle, s.speed, s.stalled);
    if (s.stalled && now - game.stallHornAt > 0.7) {
      game.stallHornAt = now;
      sound.stallHorn();
    }
    game.warning = s.crashed ? '' :
      s.stalled ? '⚠ STALL — nose down, add power' :
      s.fuel <= 0 ? '⚠ FUEL EMPTY — glide for the strip' :
      s.fuel < 20 ? '⚠ LOW FUEL' :
      (!s.onGround && s.y - Math.max(terrainHeight(s.x, s.z), 0) < 26 && s.vspeed < -7) ? '⚠ SINK RATE' : '';
    if (s.fuel <= 0 && s.onGround && s.speed < 4 && !game.finished) {
      finishSortie(false, 'Out of fuel, out of evening');
    }
  }

  // Clouds drift; particles age.
  for (const cloud of clouds) {
    cloud.x += (game.weather.windX * 0.6 + cloud.drift) * dt;
    if (cloud.x > 3400) cloud.x = -3400;
  }
  game.particles = game.particles.filter((p) => (p.life -= dt) > 0);
  for (const p of game.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vy -= 3.5 * dt;
  }
  if (game.mode === 'menu') {
    game.plane.propAngle += dt * 2.2; // idling on the strip
  }

  const { viewProj } = drawWorld(now, w, h);
  hud.clearRect(0, 0, w, h);

  if (game.mode === 'menu') {
    drawMenu(hud, w, h, {
      weatherLabel: game.weather.label,
      windFromDeg: game.weather.windFromDeg,
      windKt: game.weather.windKt,
      best: game.best,
      badges: BADGES.filter((b) => game.badgesEarned.has(b.id)).map((b) => b.name),
      daily,
      sorties: SORTIES,
      sortieId: game.sortieId,
    });
  } else if (game.mode === 'howto') {
    drawHowTo(hud, w, h);
  } else {
    const s = game.plane;
    const leg = currentLeg() || game.sortie.legs[game.sortie.legs.length - 1];
    const target = objectiveTarget();
    let targetBearing = null, targetScreen = null;
    if (target) {
      targetBearing = ((Math.atan2(target.x - s.x, -(target.z - s.z)) / DEG) + 360) % 360;
      const projected = projectToScreen(viewProj, [target.x, target.y, target.z], w, h);
      targetScreen = { ...projected, dist: distanceTo(s, target) };
    }
    drawFlightHud(hud, w, h, {
      plane: s,
      headingDeg: headingDeg(s),
      legIndex: Math.min(game.legIndex, game.sortie.legs.length - 1),
      legCount: game.sortie.legs.length,
      legTitle: leg.title,
      legBrief: leg.brief,
      score: game.score,
      clock: clockText(),
      weatherLabel: game.weather.label,
      windFromDeg: game.weather.windFromDeg,
      windKt: game.weather.windKt,
      cameraLabel: `Camera: ${game.camera} (C) · water B · pause P`,
      target, targetBearing, targetScreen,
      targetLabel: target ? target.label : '',
      ringsLabel: `RINGS ${game.rings} · CENTRED ${game.centred} · COMBO x${(1 + 0.25 * Math.min(game.combo, 4)).toFixed(2).replace(/0$/, '')}${game.inThermal ? ' · ↑ ' + game.inThermal.toUpperCase() : ''}`,
      warning: game.warning,
      toast: now < game.toastUntil ? game.toast : '',
    });
    if (game.mode === 'paused') drawPause(hud, w, h);
    if (game.mode === 'debrief' && game.result) drawDebrief(hud, w, h, game.result);
  }
}
requestAnimationFrame(frame);
