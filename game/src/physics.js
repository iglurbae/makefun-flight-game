// physics.js — the little mail plane's flight model. Pure functions over a
// plain state object, no DOM, so the headless tests fly the same code the
// browser does. Arcade-honest: throttle, drag, gravity and banked turns all
// push back, and a landing is judged the way it felt.

import { clamp, lerp, angleDelta, headingOf, DEG } from './rng.js';
import { terrainHeight, runwayLocal, RUNWAY } from './world.js';

export const PLANE = {
  maxSpeed: 96,        // m/s, ~186 kt flat out
  stallSpeed: 26,      // below this the wing lets go
  rotateSpeed: 34,     // takeoff rotation
  maxPitch: 0.62,      // rad
  maxRoll: 1.15,       // rad
  fuelCapacity: 100,   // litres on the gauge
  fuelBurn: 0.62,      // litres per second at full throttle
};

export function newPlaneState(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.headingDeg * DEG, // rad, 0 = north, clockwise
    pitch: 0, roll: 0,
    speed: 0, vspeed: 0,
    throttle: 0, fuel: PLANE.fuelCapacity, damage: 0,
    onGround: true, stalled: false, crashed: false, propAngle: 0,
    gearDown: true, flap: 0,
  };
}

export function forwardVector(s) {
  const cp = Math.cos(s.pitch);
  return { x: Math.sin(s.heading) * cp, y: Math.sin(s.pitch), z: -Math.cos(s.heading) * cp };
}

export function headingDeg(s) {
  const f = forwardVector(s);
  return headingOf(f.x, f.z);
}

// One fixed step. input: {pitch -1..1, roll -1..1, throttleDelta, brake}
// env: {windX, windZ, gust} — weather the sortie rolled.
export function stepPlane(s, input, dt, env = { windX: 0, windZ: 0, gust: 0 }) {
  if (s.crashed) return s;
  const events = [];

  // Throttle lever and fuel: an empty tank is a glider with opinions.
  s.throttle = clamp(s.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  if (s.fuel > 0) s.fuel = Math.max(0, s.fuel - PLANE.fuelBurn * (0.25 + s.throttle) * dt);
  const power = s.fuel > 0 ? s.throttle : 0;
  s.propAngle += dt * (4 + power * 46);

  // Attitude: controls bite harder with airflow; on the ground, rudder only.
  const authority = clamp(s.speed / 55, 0.15, 1.15);
  if (!s.onGround) {
    s.pitch = clamp(s.pitch + (input.pitch || 0) * 1.05 * authority * dt, -PLANE.maxPitch, PLANE.maxPitch);
    s.roll = clamp(s.roll + (input.roll || 0) * 2.1 * authority * dt, -PLANE.maxRoll, PLANE.maxRoll);
    if (!input.roll) s.roll = lerp(s.roll, 0, Math.min(1, dt * 0.9)); // dihedral
    if (!input.pitch) s.pitch = lerp(s.pitch, 0, Math.min(1, dt * 0.35));
  } else {
    s.roll = lerp(s.roll, 0, Math.min(1, dt * 6));
    s.pitch = lerp(s.pitch, 0, Math.min(1, dt * 6));
    s.heading += (input.roll || 0) * 0.55 * clamp(s.speed / 22, 0, 1) * dt;
  }

  // Stall: slow and nose-high, the nose drops and the controls go woolly.
  s.stalled = !s.onGround && s.speed < PLANE.stallSpeed && s.pitch > 0.08;
  if (s.stalled) {
    s.pitch = Math.max(-0.34, s.pitch - dt * 0.85);
    s.roll += Math.sin(s.propAngle * 0.37) * dt * 0.22;
    events.push('stall');
  }

  // Energy: engine vs drag vs gravity along the flight path.
  const rolling = s.onGround ? 2.4 + (input.brake ? 6.5 : 0) : 0;
  const induced = Math.max(0, s.pitch) * s.speed * 0.16;
  const drag = 0.0026 * s.speed * s.speed + rolling + induced + Math.abs(s.roll) * 2.2;
  const accel = power * 21 - drag - Math.sin(s.pitch) * 9.81 * 1.15;
  s.speed = clamp(s.speed + accel * dt, 0, PLANE.maxSpeed + 26);

  // Banked turn: heading follows the roll, tighter when slow and steep.
  if (!s.onGround) {
    const turnRate = Math.tan(clamp(s.roll, -1.05, 1.05)) * 9.81 / Math.max(24, s.speed);
    s.heading += turnRate * dt;
  }

  // Move. Wind drifts the airframe; gusts nudge pitch and roll.
  const f = forwardVector(s);
  const prevY = s.y;
  s.x += (f.x * s.speed + env.windX) * dt;
  s.z += (f.z * s.speed + env.windZ) * dt;
  if (!s.onGround) {
    const sink = s.stalled ? 7.5 : Math.max(0, (PLANE.stallSpeed - s.speed)) * 0.16;
    s.y += (f.y * s.speed - sink + env.gust) * dt;
  }
  s.vspeed = dt > 0 ? (s.y - prevY) / dt : 0;

  // Ground contact: runway, hillside or sea, each with its own verdict.
  const groundY = Math.max(terrainHeight(s.x, s.z), 0);
  const bellyY = groundY + 2.2;
  if (s.onGround) {
    s.y = bellyY;
    if (s.speed >= PLANE.rotateSpeed && (input.pitch || 0) > 0.25) {
      s.onGround = false;
      s.pitch = 0.16;
      events.push('takeoff');
    }
    if (groundY <= 0.5 && s.speed > 6) { // rolled into the harbour
      s.crashed = true; s.damage = 100; events.push('ditched');
    }
  } else if (s.y <= bellyY) {
    const verdict = judgeTouchdown(s);
    s.y = bellyY;
    if (verdict.crash) {
      s.crashed = true; s.damage = 100; events.push('crash');
    } else {
      s.onGround = true;
      s.damage = clamp(s.damage + verdict.damage, 0, 100);
      if (verdict.damage > 0) events.push('hard-landing');
      else events.push('touchdown');
      s.pitch = 0; s.roll = 0;
    }
  }
  if (s.damage >= 100 && !s.crashed) { s.crashed = true; events.push('broke-up'); }
  s.events = events;
  return s;
}

// How a touchdown reads: sink rate, bank, speed and where the wheels are.
export function judgeTouchdown(s) {
  const local = runwayLocal(s.x, s.z);
  const overSea = terrainHeight(s.x, s.z) <= 0.5;
  const headingErr = Math.abs(angleDelta(s.heading, RUNWAY.headingDeg * DEG)) / DEG;
  const aligned = Math.min(headingErr, Math.abs(headingErr - 180)) < 24;
  let damage = 0;
  if (s.vspeed < -4.5) damage += (-s.vspeed - 4.5) * 7;
  if (Math.abs(s.roll) > 0.22) damage += (Math.abs(s.roll) - 0.22) * 55;
  if (s.speed > 62) damage += (s.speed - 62) * 0.9;
  if (!local.onStrip && !overSea) damage += 26;         // hillside arrival
  if (overSea) return { crash: s.speed > 30 || s.vspeed < -5, damage: 55, ditched: true, onStrip: false };
  const crash = s.vspeed < -11 || Math.abs(s.roll) > 0.72 || s.speed > 88 || damage >= 85;
  return { crash, damage: Math.round(damage), onStrip: local.onStrip, aligned };
}

// A ring is a disc in space; passing through it (either way) scores, with a
// centre bonus. prev/curr are plane positions either side of the step.
export function ringPass(prev, curr, ring) {
  const nx = Math.sin(ring.heading), nz = -Math.cos(ring.heading);
  const dPrev = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
  const dCurr = (curr.x - ring.x) * nx + (curr.z - ring.z) * nz;
  if (dPrev === 0 || Math.sign(dPrev) === Math.sign(dCurr)) return null;
  const t = Math.abs(dPrev) / (Math.abs(dPrev) + Math.abs(dCurr));
  const px = lerp(prev.x, curr.x, t), py = lerp(prev.y, curr.y, t), pz = lerp(prev.z, curr.z, t);
  const off = Math.hypot(px - ring.x, py - ring.y, pz - ring.z);
  if (off > ring.radius) return null;
  return { offset: off, centred: off < ring.radius * 0.38 };
}

export function distanceTo(s, p) {
  return Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z);
}

// End-of-sortie grade from score, time, damage and fuel discipline.
export function sortieGrade({ score, parScore, seconds, parSeconds, damage, fuelLeft }) {
  let points = 0;
  points += clamp(score / Math.max(1, parScore), 0, 1.15) * 55;
  points += clamp(parSeconds / Math.max(1, seconds), 0, 1.1) * 20;
  points += (1 - clamp(damage, 0, 100) / 100) * 15;
  points += clamp(fuelLeft / PLANE.fuelCapacity, 0, 1) * 10;
  const letter = points >= 88 ? 'S' : points >= 74 ? 'A' : points >= 58 ? 'B' : points >= 40 ? 'C' : 'D';
  return { points: Math.round(points), letter };
}
