// flight.test.mjs — headless checks of the flight model, ring detection,
// touchdown judging, sortie planning and grading. Run: node tests/flight.test.mjs

import assert from 'node:assert/strict';
import { newPlaneState, stepPlane, ringPass, judgeTouchdown, sortieGrade, headingDeg, PLANE } from '../game/src/physics.js';
import { PLACES, terrainHeight, runwayLocal } from '../game/src/world.js';
import { planSortie, planWeather } from '../game/src/missions.js';

const dt = 1 / 120;
const calm = { windX: 0, windZ: 0, gust: 0 };
let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`ok ${passed} - ${name}`);
}

check('terrain: harbour strip is flat, volcano is tall, sea is wet', () => {
  assert.ok(Math.abs(terrainHeight(-1250, 1250) - 14) < 2);
  assert.ok(terrainHeight(1350, -1050) > 240, 'crater rim high');
  assert.ok(terrainHeight(0, 2600) < 0, 'open sea below zero');
  assert.ok(runwayLocal(-1250, 1250).onStrip);
  assert.ok(!runwayLocal(0, 0).onStrip);
});

check('takeoff roll: full throttle, rotate, climb away', () => {
  const s = newPlaneState(PLACES.runwayStart());
  let tookOff = false;
  for (let i = 0; i < 120 * 40 && !tookOff; i++) {
    const pull = s.speed >= PLANE.rotateSpeed + 2 ? 1 : 0;
    stepPlane(s, { pitch: pull, roll: 0, throttleDelta: 2 }, dt, calm);
    if ((s.events || []).includes('takeoff')) tookOff = true;
  }
  assert.ok(tookOff, 'plane left the strip');
  for (let i = 0; i < 120 * 12; i++) {
    stepPlane(s, { pitch: 0.35, roll: 0, throttleDelta: 0 }, dt, calm);
  }
  assert.ok(s.y > 90, `climbed to ${s.y.toFixed(0)} m`);
  assert.ok(s.speed > 45, `airspeed ${s.speed.toFixed(0)} m/s`);
  assert.ok(!s.crashed);
});

check('banked turn: right bank turns right, heading wraps', () => {
  const s = newPlaneState({ x: 0, y: 400, z: 0, headingDeg: 350 });
  Object.assign(s, { onGround: false, speed: 62, throttle: 0.8 });
  const before = headingDeg(s);
  for (let i = 0; i < 120 * 6; i++) {
    stepPlane(s, { pitch: 0.12, roll: 0.8, throttleDelta: 0 }, dt, calm);
  }
  const turned = ((headingDeg(s) - before) + 360) % 360;
  assert.ok(turned > 40 && turned < 320, `turned ${turned.toFixed(0)} degrees right`);
});

check('stall: slow and nose-high drops the nose', () => {
  const s = newPlaneState({ x: 0, y: 500, z: 0, headingDeg: 0 });
  Object.assign(s, { onGround: false, speed: 22, throttle: 0, pitch: 0.4 });
  let stalled = false;
  for (let i = 0; i < 120 * 3; i++) {
    stepPlane(s, { pitch: 0.6, roll: 0, throttleDelta: 0 }, dt, calm);
    if (s.stalled) stalled = true;
  }
  assert.ok(stalled, 'stall flag raised');
  assert.ok(s.pitch < 0.2, `nose dropped to ${s.pitch.toFixed(2)} rad`);
});

check('fuel burn: full throttle drinks, empty tank glides', () => {
  const s = newPlaneState({ x: 0, y: 600, z: 0, headingDeg: 90 });
  Object.assign(s, { onGround: false, speed: 70, throttle: 1, fuel: 3 });
  for (let i = 0; i < 120 * 20; i++) stepPlane(s, { pitch: 0, roll: 0, throttleDelta: 0 }, dt, calm);
  assert.equal(s.fuel, 0);
  assert.ok(s.speed < 70, 'speed decayed without power');
});

check('ring pass: through the disc scores, beside it does not', () => {
  const ring = { x: 0, y: 200, z: 0, heading: 0, radius: 46 };
  const hit = ringPass({ x: 4, y: 206, z: 30 }, { x: 4, y: 206, z: -30 }, ring);
  assert.ok(hit && hit.centred, 'centred pass detected');
  const edge = ringPass({ x: 40, y: 200, z: 30 }, { x: 40, y: 200, z: -30 }, ring);
  assert.ok(edge && !edge.centred, 'edge pass detected, not centred');
  assert.equal(ringPass({ x: 90, y: 200, z: 30 }, { x: 90, y: 200, z: -30 }, ring), null);
  assert.equal(ringPass({ x: 0, y: 200, z: 30 }, { x: 0, y: 200, z: 10 }, ring), null);
});

check('touchdown judging: gentle on strip, brutal off it', () => {
  const gentle = newPlaneState({ x: -1250, y: 16, z: 1250, headingDeg: 45 });
  Object.assign(gentle, { speed: 38, vspeed: -1.8, roll: 0.02 });
  const g = judgeTouchdown(gentle);
  assert.ok(!g.crash && g.damage === 0 && g.onStrip && g.aligned);

  const brutal = newPlaneState({ x: -1250, y: 16, z: 1250, headingDeg: 45 });
  Object.assign(brutal, { speed: 80, vspeed: -12, roll: 0.5 });
  assert.ok(judgeTouchdown(brutal).crash, 'crash verdict');

  const hillside = newPlaneState({ x: 250, y: 120, z: -620, headingDeg: 0 });
  Object.assign(hillside, { speed: 40, vspeed: -2.5, roll: 0 });
  const h = judgeTouchdown(hillside);
  assert.ok(!h.onStrip && h.damage >= 26, 'hillside arrival costs damage');
});

check('landing rollout: approach, touch, stop on the strip', () => {
  const s = newPlaneState({ x: -1620, y: 108, z: 1620, headingDeg: 45 });
  Object.assign(s, { onGround: false, speed: 42, throttle: 0.32, pitch: -0.07 });
  let touched = false;
  for (let i = 0; i < 120 * 60 && !s.crashed; i++) {
    // Simple pilot: proportional pitch to a descent profile, flare, brake.
    const agl = s.y - 16;
    const targetPitch = agl > 42 ? -0.15 : agl > 9 ? -0.075 : 0.012;
    const pitch = s.onGround ? 0 : Math.max(-1, Math.min(1, (targetPitch - s.pitch) * 3.2));
    stepPlane(s, {
      pitch, roll: 0,
      throttleDelta: s.onGround || agl < 62 ? -2 : 0,
      brake: s.onGround,
    }, dt, calm);
    if ((s.events || []).includes('touchdown') || (s.events || []).includes('hard-landing')) touched = true;
    if (touched && s.onGround && s.speed < 3) break;
  }
  assert.ok(touched, 'touched down');
  assert.ok(!s.crashed, 'survived the landing');
  assert.ok(runwayLocal(s.x, s.z).onStrip, `stopped on strip at ${s.x.toFixed(0)},${s.z.toFixed(0)}`);
});

check('sortie plan: six legs, sane par, deterministic per seed', () => {
  const a = planSortie(20261219);
  const b = planSortie(20261219);
  assert.equal(a.legs.length, 6);
  assert.deepEqual(a.legs.map((l) => l.kind), ['takeoff', 'ring', 'cargo', 'photo', 'ring', 'land']);
  assert.ok(a.parScore > 4000);
  assert.equal(a.legs[1].ring.x, b.legs[1].ring.x);
  const w = planWeather(20261219);
  assert.ok(w.windKt >= 0 && w.label.length > 0);
});

check('grade: clean fast sortie earns S, wreck earns D', () => {
  const good = sortieGrade({ score: 5200, parScore: 5050, seconds: 480, parSeconds: 620, damage: 0, fuelLeft: 38 });
  assert.equal(good.letter, 'S');
  const bad = sortieGrade({ score: 600, parScore: 5050, seconds: 1100, parSeconds: 620, damage: 85, fuelLeft: 2 });
  assert.equal(bad.letter, 'D');
});

check('three sorties: scoop chain refills, survey doubles up', () => {
  const scoop = planSortie(7, 'scoop');
  assert.deepEqual(scoop.legs.map((l) => l.kind), ['takeoff', 'scoop', 'cargo', 'scoop', 'cargo', 'land']);
  const survey = planSortie(7, 'survey');
  assert.equal(survey.legs.filter((l) => l.kind === 'photo').length, 2);
  assert.ok(scoop.parScore > 4000 && survey.parScore > 4000);
});

console.log(`\n${passed} checks passed`);
