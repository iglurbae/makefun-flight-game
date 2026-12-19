// shots.js — deterministic photo positions for the entry screenshots:
// ?shot=hero|ring|cockpit|harbour&seed=7 parks the plane mid-sortie with
// the HUD live, so the cover images are real renders of this exact code.

export const SHOT_PRESETS = {
  // Cover: chase view, plane large in frame, golden ring ahead, volcano and
  // aurora beyond, harbour lights below.
  hero: {
    leg: 1, camera: 'chase',
    plane: { x: 130, y: 242, z: 945, headingDeg: 38, pitch: 0.05, roll: -0.16, speed: 68, throttle: 0.78 },
    ring: { x: 400, y: 230, z: 745, headingDeg: 38, radius: 54, label: 'Gull Rock' },
    score: 300, clock: '19:42', toast: 'Thread Gull Rock — centre it for the bonus',
  },
  // Cockpit on final approach: lit panel, runway edge lights ahead.
  cockpit: {
    leg: 5, camera: 'cockpit',
    plane: { x: -712, y: 152, z: 712, headingDeg: 225, pitch: -0.06, roll: 0.03, speed: 44, throttle: 0.34 },
    ring: null, score: 3850, clock: '20:17', toast: 'Final approach — heading 225, gentle wins the grade',
  },
  // Banked slalom beside Cinder Peak, lava seams and ash column.
  ring: {
    leg: 4, camera: 'chase',
    plane: { x: 760, y: 470, z: -420, headingDeg: 52, pitch: 0.08, roll: 0.42, speed: 74, throttle: 0.86 },
    ring: { x: 1120, y: 520, z: -760, headingDeg: 52, radius: 52, label: 'Cinder Peak' },
    score: 2450, clock: '20:03', toast: 'Cinder Peak slalom — mind the ash column',
  },
  // Low over the harbour town at dusk, cargo leg, minimap and route showing.
  harbour: {
    leg: 2, camera: 'chase',
    plane: { x: -700, y: 198, z: 1110, headingDeg: 232, pitch: 0.02, roll: -0.24, speed: 61, throttle: 0.7 },
    ring: { x: -1010, y: 182, z: 1430, headingDeg: 232, radius: 58, label: 'Harbour Town' },
    score: 1150, clock: '19:51', toast: 'Over Harbour Town — cargo secured, Pine Isle next',
  },
};

export function readShotRequest() {
  const params = new URLSearchParams(window.location.search);
  const name = params.get('shot');
  if (!name || !SHOT_PRESETS[name]) return null;
  return { name, preset: SHOT_PRESETS[name], seed: Number(params.get('seed') || 7) };
}
