// scenery.js — builds the Ember Isles once: heightfield terrain coloured by
// altitude and slope, the harbour town with lit windows, pine forests, the
// runway with edge lights, Lantern Light, the Pine Isle dock, Cinder Peak's
// lava, moored boats and the evening cloud deck. Static geometry is baked
// into a handful of buffers; only clouds and lights move.

import { Geo } from './engine.js';
import { clamp, lerp, smoothstep, fbm, mulberry32, DEG } from './rng.js';
import { terrainHeight, ISLANDS, RUNWAY, TOWN, LIGHTHOUSE, CARGO_DOCK, WORLD_SIZE, scatterPoints } from './world.js';

const PALETTE = {
  sand: [0.83, 0.66, 0.44],
  grass: [0.16, 0.42, 0.30],
  forest: [0.07, 0.30, 0.26],
  rock: [0.38, 0.30, 0.42],
  ash: [0.24, 0.20, 0.28],
  snow: [0.92, 0.88, 0.95],
  lava: [1.0, 0.36, 0.08],
  shallow: [0.10, 0.42, 0.46],
};

function mix3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

function terrainColour(x, y, z, slope) {
  let col;
  if (y < 1.5) col = mix3(PALETTE.shallow, PALETTE.sand, smoothstep(-6, 1.5, y));
  else if (y < 7) col = PALETTE.sand;
  else {
    const moist = fbm(x * 0.0022, z * 0.0022, 5, 3);
    col = mix3(PALETTE.grass, PALETTE.forest, smoothstep(0.35, 0.75, moist));
    col = mix3(col, PALETTE.rock, smoothstep(70, 190, y));
    col = mix3(col, PALETTE.snow, smoothstep(300, 410, y));
  }
  col = mix3(col, PALETTE.rock, smoothstep(0.55, 1.05, slope));
  // Cinder Peak: ash flanks, glowing lava seams near the crater.
  const volc = ISLANDS.find((i) => i.volcano);
  const vd = Math.hypot(x - volc.cx, z - volc.cz);
  if (vd < volc.r * 0.95 && y > 60) {
    col = mix3(col, PALETTE.ash, smoothstep(volc.r * 0.95, volc.r * 0.45, vd) * 0.85);
    const seam = fbm(x * 0.012, z * 0.012, 77, 3);
    if (y > 235 && seam > 0.58) col = mix3(col, PALETTE.lava, smoothstep(0.58, 0.78, seam));
  }
  const shade = 0.92 + fbm(x * 0.02, z * 0.02, 3, 2) * 0.16;
  return [col[0] * shade, col[1] * shade, col[2] * shade];
}

export function buildTerrainGeo(cells = 168) {
  const geo = new Geo();
  const size = WORLD_SIZE, step = size / cells;
  const heights = [];
  for (let j = 0; j <= cells; j++) {
    heights.push([]);
    for (let i = 0; i <= cells; i++) {
      heights[j].push(terrainHeight(-size / 2 + i * step, -size / 2 + j * step));
    }
  }
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = -size / 2 + i * step, z = -size / 2 + j * step;
      const h00 = heights[j][i], h10 = heights[j][i + 1];
      const h01 = heights[j + 1][i], h11 = heights[j + 1][i + 1];
      if (Math.max(h00, h10, h01, h11) < -7) continue; // deep sea floor: the sea plane covers it
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / step;
      const cx = x + step / 2, cz = z + step / 2, cy = (h00 + h10 + h01 + h11) / 4;
      const col = terrainColour(cx, cy, cz, slope);
      const lavaGlow = col[0] > 0.75 && col[1] < 0.45 && cy > 200 ? 0.85 : 0;
      geo.quad([x, h00, z], [x, h01, z + step], [x + step, h11, z + step], [x + step, h10, z], col, lavaGlow);
    }
  }
  return geo;
}

// Canvas texture: a facade of warm lit windows for the harbour town.
export function makeWindowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#8a7f96'; g.fillRect(0, 0, 128, 128);
  const rand = mulberry32(4242);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 6; col++) {
      const lit = rand() < 0.62;
      g.fillStyle = lit ? (rand() < 0.8 ? '#ffd98a' : '#bfe8ff') : '#3c3650';
      g.fillRect(8 + col * 20, 8 + row * 15, 11, 9);
    }
  }
  return c;
}

// Soft radial sprite for clouds and glow billboards.
export function makeCloudTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const rand = mulberry32(9182);
  for (let i = 0; i < 46; i++) {
    const x = 34 + rand() * 188, y = 44 + rand() * 44, r = 16 + rand() * 34;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,235,240,0.16)');
    grad.addColorStop(1, 'rgba(255,235,240,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return c;
}

function buildTown(geo, lampPoints) {
  const rand = mulberry32(20261219);
  const wallTints = [[0.95, 0.82, 0.70], [0.80, 0.72, 0.88], [0.98, 0.74, 0.62], [0.70, 0.84, 0.90]];
  for (let i = 0; i < 150; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.pow(rand(), 0.6) * TOWN.radius;
    const x = TOWN.cx + Math.cos(ang) * dist;
    const z = TOWN.cz + Math.sin(ang) * dist * 0.8;
    const y = terrainHeight(x, z);
    if (y < 4 || y > 60) continue;
    const w = 15 + rand() * 22, d = 15 + rand() * 22;
    const h = 11 + rand() * rand() * 38;
    const tint = wallTints[(rand() * wallTints.length) | 0];
    geo.box(x, y + h / 2 - 2, z, w, h, d, tint, 0, (rand() * 4 | 0) * Math.PI / 2 + 0.78);
    geo.box(x, y + h - 1, z, w * 1.04, 2.4, d * 1.04, [0.30, 0.20, 0.34], 0, 0.78); // roof slab
    if (rand() < 0.5) lampPoints.push(x + w * 0.7, y + 5, z + d * 0.7, 1.0, 0.78, 0.42, 2.6);
  }
  // Harbour pier, cranes and moored boats with riding lights.
  const pierY = 3;
  geo.box(TOWN.cx + 260, pierY, TOWN.cz + 190, 300, 5, 42, [0.42, 0.34, 0.30], 0, -0.5);
  for (let i = 0; i < 3; i++) {
    const x = TOWN.cx + 160 + i * 110, z = TOWN.cz + 150 + i * 46;
    geo.box(x, 26, z, 6, 52, 6, [0.85, 0.45, 0.20]);
    geo.box(x + 24, 50, z, 54, 5, 5, [0.85, 0.45, 0.20]);
    lampPoints.push(x, 54, z, 1.0, 0.4, 0.25, 3.2);
  }
  for (let i = 0; i < 14; i++) {
    const x = TOWN.cx + 120 + rand() * 420, z = TOWN.cz + 260 + rand() * 260;
    if (terrainHeight(x, z) > -2) continue;
    const yaw = rand() * Math.PI * 2;
    geo.box(x, 2.2, z, 7, 4.5, 26, [0.92, 0.88, 0.84], 0, yaw);
    geo.box(x, 6.5, z, 5.5, 4, 9, [0.75, 0.30, 0.24], 0, yaw);
    geo.cylinder(x, 4, z, 0.35, 0.35, 22, [0.5, 0.42, 0.36], 0, 5);
    lampPoints.push(x, 27, z, 1.0, 0.9, 0.6, 2.4);
  }
}

function buildForest(geo) {
  const pines = scatterPoints(777, 520, (x, y, z, rand) =>
    y > 9 && y < 210 && fbm(x * 0.0022, z * 0.0022, 5, 3) > 0.42 &&
    Math.hypot(x - TOWN.cx, z - TOWN.cz) > TOWN.radius * 0.95 &&
    Math.hypot(x - RUNWAY.cx, z - RUNWAY.cz) > 430);
  for (const p of pines) {
    const h = 13 + p.r * 15;
    geo.cylinder(p.x, p.y - 1, p.z, 0.9, 0.7, 4, [0.32, 0.22, 0.16], 0, 5);
    geo.cone(p.x, p.y + 2, p.z, 5.2, h * 0.62, [0.06, 0.26, 0.22], 0, 7);
    geo.cone(p.x, p.y + 2 + h * 0.42, p.z, 3.6, h * 0.55, [0.09, 0.34, 0.26], 0, 7);
  }
  // Round harbour trees with dusk-blossom crowns near the town.
  const blossom = scatterPoints(778, 90, (x, y, z) =>
    y > 8 && y < 70 && Math.hypot(x - TOWN.cx, z - TOWN.cz) < 760 &&
    Math.hypot(x - TOWN.cx, z - TOWN.cz) > TOWN.radius * 0.8);
  for (const p of blossom) {
    geo.cylinder(p.x, p.y - 1, p.z, 0.8, 0.6, 5, [0.36, 0.24, 0.20], 0, 5);
    geo.cone(p.x, p.y + 3, p.z, 6.5, 9, [0.72, 0.36, 0.52], 0, 8);
  }
}

function buildRunway(geo, lampPoints) {
  const a = RUNWAY.headingDeg * DEG;
  const dirX = Math.sin(a), dirZ = -Math.cos(a);
  const sideX = Math.cos(a), sideZ = Math.sin(a);
  const y = RUNWAY.elevation + 0.35;
  const P = (along, across, yy = y) => [
    RUNWAY.cx + dirX * along + sideX * across, yy,
    RUNWAY.cz + dirZ * along + sideZ * across,
  ];
  const L = RUNWAY.length / 2, W = RUNWAY.width / 2;
  geo.quad(P(-L, W), P(L, W), P(L, -W), P(-L, -W), [0.16, 0.16, 0.22]);            // asphalt
  geo.quad(P(-L - 26, W + 14, y - 0.1), P(L + 26, W + 14, y - 0.1),
           P(L + 26, -W - 14, y - 0.1), P(-L - 26, -W - 14, y - 0.1), [0.30, 0.34, 0.30]); // apron
  for (let s = -L + 30; s < L - 20; s += 56) {                                    // centreline
    geo.quad(P(s, 1.6, y + 0.06), P(s + 30, 1.6, y + 0.06), P(s + 30, -1.6, y + 0.06), P(s, -1.6, y + 0.06), [0.95, 0.93, 0.85], 0.25);
  }
  for (const end of [-L + 16, L - 16]) {                                          // threshold bars
    for (let i = -3; i <= 3; i++) {
      geo.quad(P(end - 9, i * 6 + 1.8, y + 0.06), P(end + 9, i * 6 + 1.8, y + 0.06),
               P(end + 9, i * 6 - 1.8, y + 0.06), P(end - 9, i * 6 - 1.8, y + 0.06), [0.95, 0.93, 0.85], 0.25);
    }
  }
  for (let s = -L; s <= L; s += 52) {                                             // edge lights
    for (const side of [-W - 4, W + 4]) {
      const [lx, , lz] = P(s, side);
      geo.box(lx, y + 0.8, lz, 1.1, 1.6, 1.1, [1.0, 0.82, 0.45], 1);
      lampPoints.push(lx, y + 1.6, lz, 1.0, 0.82, 0.45, 3.4);
    }
  }
  for (let i = 0; i < 5; i++) {                                                   // approach lights
    const [lx, , lz] = P(-L - 40 - i * 42, 0);
    geo.box(lx, y + 1 + i * 0.4, lz, 1.4, 2, 1.4, [0.55, 1.0, 0.75], 1);
    lampPoints.push(lx, y + 2 + i * 0.4, lz, 0.55, 1.0, 0.75, 4.2);
  }
  // Small terminal, hangar and fuel drums beside the strip.
  const [tx, , tz] = P(-120, -95);
  geo.box(tx, y + 11, tz, 64, 22, 34, [0.88, 0.78, 0.66], 0, -a);
  geo.box(tx, y + 23.5, tz, 70, 3, 40, [0.62, 0.26, 0.30], 0, -a);
  const [hx, , hz] = P(150, -105);
  geo.box(hx, y + 13, hz, 78, 26, 48, [0.42, 0.52, 0.62], 0, -a);
  geo.cone(hx, y + 26, hz, 34, 12, [0.30, 0.38, 0.48], 0, 4);
  lampPoints.push(tx, y + 26, tz, 1.0, 0.85, 0.5, 4);
}

function buildLighthouse(geo, lampPoints) {
  const { x, z, baseY } = LIGHTHOUSE;
  geo.cylinder(x, baseY - 4, z, 15, 12, 12, [0.45, 0.40, 0.48], 0, 10);
  const bands = [[0.94, 0.92, 0.90], [0.80, 0.22, 0.20], [0.94, 0.92, 0.90], [0.80, 0.22, 0.20], [0.94, 0.92, 0.90]];
  bands.forEach((col, i) => {
    geo.cylinder(x, baseY + 6 + i * 13, z, 8.5 - i * 0.8, 7.7 - i * 0.8, 13, col, 0, 12);
  });
  geo.cylinder(x, baseY + 71, z, 6.4, 6.4, 3, [0.2, 0.2, 0.28], 0, 12);
  geo.cylinder(x, baseY + 74, z, 4.6, 4.6, 8, [1.0, 0.86, 0.5], 1, 10);       // lamp room
  geo.cone(x, baseY + 82, z, 6.2, 8, [0.62, 0.20, 0.22], 0, 10);
  geo.box(x + 22, baseY + 5, z + 8, 26, 11, 18, [0.90, 0.84, 0.74], 0, 0.4);   // keeper's cottage
  geo.cone(x + 22, baseY + 10.5, z + 8, 15, 8, [0.62, 0.26, 0.30], 0, 4);
  lampPoints.push(x, baseY + 78, z, 1.0, 0.88, 0.55, 9);
}

function buildDock(geo, lampPoints) {
  const { x, z } = CARGO_DOCK;
  const y = terrainHeight(x, z);
  geo.box(x, y + 1.5, z, 120, 3, 70, [0.48, 0.38, 0.30], 0, 0.35);
  for (let i = 0; i < 9; i++) {
    const cx = x - 44 + (i % 3) * 40, cz = z - 20 + ((i / 3) | 0) * 22;
    geo.box(cx, y + 8, cz, 17, 11, 15, [[0.80, 0.45, 0.22], [0.25, 0.55, 0.60], [0.85, 0.68, 0.30]][i % 3], 0, 0.35);
  }
  geo.box(x + 52, y + 16, z - 30, 5, 34, 5, [0.85, 0.45, 0.20]);
  geo.box(x + 30, y + 32, z - 30, 48, 4, 4, [0.85, 0.45, 0.20]);
  for (const [lx, lz] of [[-56, -32], [56, -32], [-56, 32], [56, 32]]) {
    lampPoints.push(x + lx, y + 7, z + lz, 1.0, 0.82, 0.45, 3.6);
    geo.box(x + lx, y + 3.5, z + lz, 1, 7, 1, [0.3, 0.3, 0.36]);
  }
}

// Everything static in one geometry, plus the lamp point cloud.
export function buildStaticWorld() {
  const geo = new Geo();
  const lampPoints = [];
  buildTown(geo, lampPoints);
  buildForest(geo);
  buildRunway(geo, lampPoints);
  buildLighthouse(geo, lampPoints);
  buildDock(geo, lampPoints);
  return { geo, lampPoints: new Float32Array(lampPoints) };
}

export function buildClouds(seed = 2026) {
  const rand = mulberry32(seed);
  const clouds = [];
  for (let i = 0; i < 74; i++) {
    clouds.push({
      x: (rand() * 2 - 1) * 3100,
      y: 430 + rand() * 330,
      z: (rand() * 2 - 1) * 3100,
      w: 420 + rand() * 620,
      drift: 1.2 + rand() * 2.4,
      tint: 0.82 + rand() * 0.3,
    });
  }
  return clouds;
}

export { clamp };
