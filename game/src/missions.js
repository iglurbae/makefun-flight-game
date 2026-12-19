// missions.js — one midday fireline sortie over the Fireline Isles: six legs
// with different goals (spotter gates, a water drop, a smoke survey, a
// firebreak slalom, a home landing), planned from the day's seed.

import { mulberry32, DEG } from './rng.js';
import { PLACES } from './world.js';

function ringAt(place, headingDeg, radius = 46) {
  return { x: place.x, y: place.y, z: place.z, heading: headingDeg * DEG, radius, label: place.label };
}

// The sortie: an ordered list of objectives. kind drives the checker in
// main.js: 'takeoff' | 'ring' | 'cargo' | 'photo' | 'land'.
export function planSortie(seed) {
  const rand = mulberry32(seed * 7919 + 13);
  const jitter = (place, spread, lift = 0) => ({
    x: place.x + (rand() * 2 - 1) * spread,
    y: place.y + lift + (rand() * 2 - 1) * 26,
    z: place.z + (rand() * 2 - 1) * spread,
    label: place.label,
  });
  const legs = [
    {
      kind: 'takeoff', title: 'Wheels up, Base Isle',
      brief: 'Full throttle (Shift), ease back at 65 kt. The fireline is moving.',
      score: 300,
    },
    {
      kind: 'ring', title: 'Spotter gate at Gull Rock',
      brief: 'First gate of the sortie. Centre it for the bonus.',
      ring: ringAt(jitter(PLACES.gull, 120), 35), score: 500,
    },
    {
      kind: 'cargo', title: 'Water drop on Pine Isle fire',
      brief: 'Release the water load through the fire ring, low and slow. Press B.',
      ring: ringAt(jitter(PLACES.pineDock, 60), 80, 58), score: 800,
    },
    {
      kind: 'photo', title: 'Smoke survey at the lookout',
      brief: 'Pass within 260 m of the lookout tower between 90 and 190 m up.',
      target: { ...PLACES.lantern }, score: 650,
    },
    {
      kind: 'ring', title: 'Firebreak slalom',
      brief: 'Two gates around the burning peak. Mind the smoke column and fuel.',
      ring: ringAt(jitter(PLACES.cinder, 260, 40), 120, 52), score: 700,
      then: { ring: ringAt(jitter(PLACES.widow, 140), 190, 48), score: 700 },
    },
    {
      kind: 'land', title: 'Back to base',
      brief: 'Land on the Base strip, heading 045 or 225. Gentle wins the grade.',
      score: 1000,
    },
  ];
  const parScore = legs.reduce((sum, l) => sum + l.score + (l.then ? l.then.score : 0), 0) + 900;
  return { legs, parScore, parSeconds: 620 };
}

// Weather for the evening: a steady breeze plus gust strength, from the seed.
export function planWeather(seed) {
  const rand = mulberry32(seed * 104729 + 7);
  const dir = rand() * Math.PI * 2;
  const strength = 1.5 + rand() * 4.5;
  return {
    windX: Math.sin(dir) * strength,
    windZ: -Math.cos(dir) * strength,
    windKt: Math.round(strength * 1.94),
    windFromDeg: Math.round(((dir / DEG) + 180) % 360),
    gustiness: 0.4 + rand() * 1.1,
    label: strength < 3 ? 'Calm midday' : strength < 5 ? 'Sea breeze' : 'Crosswind afternoon',
  };
}

export const BADGES = [
  { id: 'first-flight', name: 'First Flight', hint: 'Leave the strip once' },
  { id: 'centred', name: 'Threaded', hint: 'Centre three rings in one sortie' },
  { id: 'postman', name: 'Fireline Drop', hint: 'Drop water on the Pine Isle fire' },
  { id: 'almanac', name: 'Smoke Survey', hint: 'Survey the lookout tower' },
  { id: 'greased', name: 'Greased It', hint: 'Land with under 5 damage' },
  { id: 's-grade', name: 'S-Grade Pilot', hint: 'Finish a sortie with an S' },
];
