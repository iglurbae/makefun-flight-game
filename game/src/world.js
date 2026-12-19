// world.js — the Ember Isles: one analytic heightfield shared by the
// renderer and the flight model, plus every named place the missions use.
// Coordinates are metres; north is -Z, east is +X, sea level is y = 0.

import { clamp, lerp, smoothstep, fbm, mulberry32, DEG } from './rng.js';

export const WORLD_SIZE = 6400;          // playable square, metres
export const SEA_Y = 0;

// Island chain: a harbour island in the south-west, a volcano in the
// north-east, and smaller islets between. cx/cz centre, r radius, h peak.
export const ISLANDS = [
  { name: 'Harbour Isle', cx: -1250, cz: 1250, r: 980, h: 92, seed: 11 },
  { name: 'Lantern Isle', cx: -350, cz: 250, r: 560, h: 150, seed: 23 },
  { name: 'Gull Rock', cx: 420, cz: 760, r: 340, h: 95, seed: 37 },
  { name: 'Cinder Peak', cx: 1350, cz: -1050, r: 1150, h: 430, seed: 41, volcano: true },
  { name: 'Pine Isle', cx: 250, cz: -620, r: 640, h: 175, seed: 53 },
  { name: 'Far Shoal', cx: -1550, cz: -750, r: 520, h: 85, seed: 67 },
  { name: 'Widow Rock', cx: 1750, cz: 550, r: 430, h: 140, seed: 71 },
];

// The home strip on Harbour Isle, heading 045. Flattened into the terrain.
export const RUNWAY = {
  cx: -1250, cz: 1250, headingDeg: 45, length: 760, width: 46, elevation: 14,
};

// The harbour town beside the strip, and the lighthouse on Lantern Isle.
export const TOWN = { cx: -1010, cz: 1480, radius: 330 };
export const LIGHTHOUSE = { x: -350, z: 60, baseY: 0 };   // baseY filled below
export const CARGO_DOCK = { x: 250, z: -420, radius: 130 }; // Pine Isle dock ring

function islandHeight(isl, x, z) {
  const dx = x - isl.cx, dz = z - isl.cz;
  const d = Math.sqrt(dx * dx + dz * dz) / isl.r;
  if (d >= 1.25) return -60;
  const fall = Math.pow(clamp(1 - d, 0, 1), 1.35);
  const ridged = 1 - Math.abs(2 * fbm(x * 0.0016 + isl.seed, z * 0.0016, isl.seed, 4) - 1);
  const detail = fbm(x * 0.006, z * 0.006, isl.seed + 7, 3);
  let h = isl.h * fall * (0.45 + 0.75 * ridged) + detail * 26 * fall - 14;
  if (isl.volcano) {
    // Cone with a crater bowl and one lava channel down the south flank.
    const cone = isl.h * Math.pow(clamp(1 - d, 0, 1), 1.15);
    const crater = -95 * Math.exp(-(d * d) / 0.012);
    h = Math.max(h, cone + crater - 10);
  }
  return h;
}

// Flattened pads: runway shelf and town shelf blend into the hills.
function padBlend(x, z, cx, cz, rx, rz, targetY, feather) {
  const dx = Math.abs(x - cx) / rx, dz = Math.abs(z - cz) / rz;
  const d = Math.max(dx, dz);
  return { t: 1 - smoothstep(1, 1 + feather, d), y: targetY };
}

export function terrainHeight(x, z) {
  let h = -46 + fbm(x * 0.0009, z * 0.0009, 99, 3) * 18; // sea floor
  for (const isl of ISLANDS) h = Math.max(h, islandHeight(isl, x, z));

  const town = padBlend(x, z, TOWN.cx, TOWN.cz, TOWN.radius, TOWN.radius * 0.8, 16, 1.1);
  if (town.t > 0) h = lerp(h, Math.max(town.y, Math.min(h, 42)), town.t * 0.92);

  const dock = padBlend(x, z, CARGO_DOCK.x, CARGO_DOCK.z, 150, 150, 10, 1.2);
  if (dock.t > 0) h = lerp(h, dock.y, dock.t * 0.9);

  // Runway shelf last, rotated to the strip heading, so no other pad can
  // swallow the asphalt.
  const a = RUNWAY.headingDeg * DEG;
  const rx = x - RUNWAY.cx, rz = z - RUNWAY.cz;
  const along = rx * Math.sin(a) - rz * Math.cos(a);
  const across = rx * Math.cos(a) + rz * Math.sin(a);
  const rw = padBlend(along, across, 0, 0, RUNWAY.length / 2 + 130, 175, RUNWAY.elevation, 2.1);
  if (rw.t > 0) h = lerp(h, rw.y, rw.t);

  // Soft world edge: open sea beyond the chain.
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h = lerp(h, -46, smoothstep(WORLD_SIZE / 2 - 500, WORLD_SIZE / 2, edge));
  return h;
}

LIGHTHOUSE.baseY = Math.max(6, terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z));

// Is (x,z) on the paved strip, and how far along it? Used by landing logic.
export function runwayLocal(x, z) {
  const a = RUNWAY.headingDeg * DEG;
  const rx = x - RUNWAY.cx, rz = z - RUNWAY.cz;
  const along = rx * Math.sin(a) - rz * Math.cos(a);
  const across = rx * Math.cos(a) + rz * Math.sin(a);
  return {
    along, across,
    onStrip: Math.abs(along) <= RUNWAY.length / 2 && Math.abs(across) <= RUNWAY.width / 2,
    headingDeg: RUNWAY.headingDeg,
  };
}

// Deterministic scatter helpers shared by renderer dressing.
export function scatterPoints(seed, count, accept) {
  const rand = mulberry32(seed);
  const out = [];
  let guard = count * 40;
  while (out.length < count && guard-- > 0) {
    const x = (rand() * 2 - 1) * (WORLD_SIZE / 2 - 200);
    const z = (rand() * 2 - 1) * (WORLD_SIZE / 2 - 200);
    const y = terrainHeight(x, z);
    if (accept(x, y, z, rand)) out.push({ x, y, z, r: rand() });
  }
  return out;
}

// Named waypoints the mission planner strings into a sortie.
export const PLACES = {
  runwayStart: () => {
    const a = RUNWAY.headingDeg * DEG;
    const back = RUNWAY.length / 2 - 70;
    return {
      x: RUNWAY.cx - Math.sin(a) * back,
      y: RUNWAY.elevation + 2.2,
      z: RUNWAY.cz + Math.cos(a) * back,
      headingDeg: RUNWAY.headingDeg,
    };
  },
  harbour: { x: TOWN.cx, y: 190, z: TOWN.cz, label: 'Harbour Town' },
  lantern: { x: LIGHTHOUSE.x, y: LIGHTHOUSE.baseY + 120, z: LIGHTHOUSE.z, label: 'Lantern Light' },
  pineDock: { x: CARGO_DOCK.x, y: 95, z: CARGO_DOCK.z, label: 'Pine Isle Dock' },
  cinder: { x: 1350, y: 520, z: -1050, label: 'Cinder Peak' },
  gull: { x: 420, y: 210, z: 760, label: 'Gull Rock' },
  widow: { x: 1750, y: 260, z: 550, label: 'Widow Rock' },
  shoal: { x: -1550, y: 170, z: -750, label: 'Far Shoal' },
};
