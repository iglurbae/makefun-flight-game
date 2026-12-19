// aircraft.js — the mail plane herself: a cream-and-crimson high-wing
// taildragger built from tapered sections, with a lit glass canopy, spatted
// wheels, navigation lights and a spinning propeller. Also the golden
// target rings and the cargo crate. Model space: nose toward -Z, up +Y.

import { Geo } from './engine.js';

const CREAM = [0.96, 0.90, 0.78];
const CRIMSON = [0.78, 0.16, 0.20];
const TEAL = [0.10, 0.48, 0.52];
const DARK = [0.16, 0.15, 0.20];
const GLASS = [0.55, 0.85, 0.95];
const BRASS = [0.85, 0.62, 0.28];

// One tapered fuselage section: an 8-sided ring pair.
function section(geo, z0, z1, w0, h0, w1, h1, y0, y1, color) {
  const ring = (z, w, h, cy) => {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      pts.push([Math.cos(a) * w, cy + Math.sin(a) * h, z]);
    }
    return pts;
  };
  const a = ring(z0, w0, h0, y0), b = ring(z1, w1, h1, y1);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    geo.quad(a[i], a[j], b[j], b[i], color);
  }
}

export function buildAircraftGeo() {
  const geo = new Geo();
  // Fuselage, nose (-5.4) to tail (5.6), with a crimson cheatline section.
  section(geo, -5.4, -4.4, 0.55, 0.62, 0.95, 1.0, 0.1, 0.1, CRIMSON);   // cowling
  section(geo, -4.4, -2.2, 0.95, 1.0, 1.05, 1.12, 0.1, 0.18, CREAM);   // cabin front
  section(geo, -2.2, 0.6, 1.05, 1.12, 0.92, 1.0, 0.18, 0.22, CREAM);   // cabin
  section(geo, 0.6, 3.2, 0.92, 1.0, 0.55, 0.68, 0.22, 0.42, CRIMSON);  // rear cheatline
  section(geo, 3.2, 5.6, 0.55, 0.68, 0.20, 0.34, 0.42, 0.72, CREAM);   // tail cone
  // Glass canopy with a warm instrument glow inside.
  section(geo, -2.9, -0.7, 0.78, 0.62, 0.80, 0.66, 1.02, 1.06, GLASS);
  geo.box(0, 0.78, -2.7, 1.05, 0.42, 0.24, [1.0, 0.72, 0.34], 0.9);    // lit panel
  geo.box(0, 1.62, -1.8, 0.16, 0.34, 1.9, CRIMSON);                    // canopy spine
  // High wing with crimson tips and teal underside flash.
  geo.box(0, 1.42, -1.15, 15.6, 0.34, 2.5, CREAM);
  geo.box(-7.15, 1.44, -1.15, 1.5, 0.38, 2.54, CRIMSON);
  geo.box(7.15, 1.44, -1.15, 1.5, 0.38, 2.54, CRIMSON);
  geo.box(0, 1.22, -1.15, 13.5, 0.1, 2.2, TEAL);
  // Wing struts.
  for (const s of [-1, 1]) {
    geo.box(s * 2.6, 0.55, -1.7, 0.16, 2.1, 0.16, DARK);
    geo.box(s * 2.6, 0.55, -0.6, 0.16, 2.1, 0.16, DARK);
  }
  // Tail feathers.
  geo.box(0, 0.95, 5.15, 5.4, 0.26, 1.7, CRIMSON);
  geo.box(0, 1.95, 5.35, 0.26, 2.3, 1.9, CRIMSON);
  geo.box(0, 2.9, 5.5, 0.3, 0.5, 1.5, CREAM);
  // Spatted main wheels and tail wheel.
  for (const s of [-1, 1]) {
    geo.box(s * 1.85, -1.15, -2.5, 0.62, 1.5, 2.3, CRIMSON);
    geo.cylinder(s * 1.85, -1.95, -2.5, 0.62, 0.62, 0.5, DARK, 0, 10);
    geo.box(s * 1.25, -0.55, -2.5, 1.3, 0.22, 0.22, DARK);
  }
  geo.cylinder(0, -0.35, 5.2, 0.34, 0.34, 0.3, DARK, 0, 8);
  // Exhaust stubs, pitot, aerial mast and wire.
  geo.box(0.8, -0.55, -4.5, 0.22, 0.22, 1.1, BRASS);
  geo.box(-3.4, 1.05, -2.2, 0.1, 0.1, 1.2, DARK);
  geo.box(0, 1.95, 0.4, 0.09, 0.8, 0.09, DARK);
  // Navigation lights: red port, green starboard, white tail, all lit.
  geo.box(-7.95, 1.44, -1.15, 0.34, 0.34, 0.5, [1.0, 0.15, 0.12], 1);
  geo.box(7.95, 1.44, -1.15, 0.34, 0.34, 0.5, [0.2, 1.0, 0.45], 1);
  geo.box(0, 1.0, 6.05, 0.3, 0.3, 0.3, [1.0, 0.97, 0.9], 1);
  geo.box(0, -0.2, -5.55, 0.5, 0.5, 0.3, [1.0, 0.9, 0.6], 1);           // landing lamp
  return geo;
}

// Propeller as its own mesh so it can spin: two blades + spinner + blur disc.
export function buildPropellerGeo() {
  const geo = new Geo();
  geo.box(0, 1.55, 0, 0.42, 3.1, 0.12, [0.30, 0.20, 0.14]);
  geo.box(0, -1.55, 0, 0.42, 3.1, 0.12, [0.30, 0.20, 0.14]);
  geo.box(0, 2.95, 0, 0.46, 0.5, 0.14, [0.95, 0.78, 0.30], 0.3);
  geo.box(0, -2.95, 0, 0.46, 0.5, 0.14, [0.95, 0.78, 0.30], 0.3);
  geo.cone(0, 0, 0.55, 0.42, 0.9, CRIMSON, 0, 10);
  return geo;
}

export function buildPropBlurGeo() {
  const geo = new Geo();
  const sides = 28;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
    geo.tri([0, 0, 0],
      [Math.cos(a0) * 3.25, Math.sin(a0) * 3.25, 0],
      [Math.cos(a1) * 3.25, Math.sin(a1) * 3.25, 0],
      [0.85, 0.80, 0.75], 0.25);
  }
  return geo;
}

// Golden target ring: a torus of emissive segments with chevron markers.
export function buildRingGeo(radius = 46) {
  const geo = new Geo();
  const around = 36, tube = 8, tubeR = radius * 0.045;
  const gold = [1.0, 0.72, 0.22];
  for (let i = 0; i < around; i++) {
    const a0 = (i / around) * Math.PI * 2, a1 = ((i + 1) / around) * Math.PI * 2;
    for (let j = 0; j < tube; j++) {
      const b0 = (j / tube) * Math.PI * 2, b1 = ((j + 1) / tube) * Math.PI * 2;
      const P = (a, b) => [
        Math.cos(a) * (radius + Math.cos(b) * tubeR),
        Math.sin(a) * (radius + Math.cos(b) * tubeR),
        Math.sin(b) * tubeR,
      ];
      const col = i % 6 === 0 ? [1.0, 0.92, 0.62] : gold;
      geo.quad(P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1), col, 1);
    }
  }
  // Four inward chevrons so the gate reads at thumbnail size.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const cx = Math.cos(a) * radius * 0.86, cy = Math.sin(a) * radius * 0.86;
    geo.box(cx, cy, 0, radius * 0.16, radius * 0.07, radius * 0.07, [1.0, 0.95, 0.8], 1, -a);
  }
  return geo;
}

export function buildCrateGeo() {
  const geo = new Geo();
  geo.box(0, 0, 0, 2.2, 2.2, 2.2, [0.72, 0.52, 0.30]);
  geo.box(0, 0, 0, 2.34, 0.5, 2.34, [0.78, 0.16, 0.20]);
  geo.box(0, 0, 0, 0.5, 2.34, 2.34, [0.78, 0.16, 0.20]);
  geo.cone(0, 2.6, 0, 2.6, 1.6, [0.96, 0.90, 0.78], 0, 10);   // parachute canopy
  return geo;
}
