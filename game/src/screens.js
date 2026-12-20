// screens.js — title, briefing, pause and debrief overlays, drawn over the
// live 3D harbour so the game never leaves the evening. Buttons are real
// click targets; main.js owns the state, this file only paints and reports
// which button a click landed on.

import { panel, label, wrapText, AMBER, CREAM, TEAL, RED } from './hud.js';

export const buttons = [];

function button(g, id, x, y, w, h, text, primary = false) {
  buttons.push({ id, x, y, w, h });
  g.beginPath();
  g.roundRect(x, y, w, h, 12);
  g.fillStyle = primary ? '#c22a30' : 'rgba(24, 22, 52, 0.88)';
  g.fill();
  g.strokeStyle = primary ? '#ffd98a' : 'rgba(255,217,138,0.6)';
  g.lineWidth = 2;
  g.stroke();
  label(g, text, x + w / 2, y + h / 2 + 1, 21, primary ? '#fff4e0' : AMBER);
}

export function hitButton(x, y) {
  for (const b of buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
  }
  return null;
}

function titleBlock(g, w, y) {
  label(g, 'WATER BOMBER', w / 2, y, 74, CREAM);
  label(g, 'F I R E L I N E   R E S C U E', w / 2, y + 52, 26, AMBER);
  label(g, '7 islands · 3 sorties · scoop & drop chains · thermals · combo medals', w / 2, y + 92, 19, TEAL);
  label(g, 'PICK A SORTIE (1/2/3)      DROP WATER (B)      LAND GENTLE', w / 2, y + 124, 17, AMBER);
}

export function drawMenu(g, w, h, info) {
  buttons.length = 0;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(10,8,32,0.42)');
  grad.addColorStop(0.55, 'rgba(10,8,32,0.10)');
  grad.addColorStop(1, 'rgba(10,8,32,0.55)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  titleBlock(g, w, h * 0.16);

  const bw = 340, bx = w / 2 - bw / 2;
  let by = h * 0.36;
  // Three sortie cards, selected one lit.
  const cw = 300, gap = 18, totalW = cw * 3 + gap * 2, cx0 = w / 2 - totalW / 2;
  (info.sorties || []).forEach((s, i) => {
    const x = cx0 + i * (cw + gap);
    buttons.push({ id: 'sortie' + i, x, y: by, w: cw, h: 86 });
    g.beginPath(); g.roundRect(x, by, cw, 86, 14);
    g.fillStyle = info.sortieId === s.id ? 'rgba(194,42,48,0.92)' : 'rgba(24,22,52,0.88)';
    g.fill();
    g.strokeStyle = info.sortieId === s.id ? '#ffd98a' : 'rgba(255,217,138,0.55)';
    g.lineWidth = 2; g.stroke();
    label(g, `${i + 1} · ${s.name.toUpperCase()}`, x + cw / 2, by + 26, 19, '#fff4e0');
    g.font = '500 14px "Segoe UI", system-ui, sans-serif';
    g.fillStyle = 'rgba(255,244,224,0.9)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    wrapText(g, s.blurb, x + cw / 2, by + 52, cw - 32, 17, 2);
  });
  by += 102;
  button(g, 'fly', bx, by, bw, 62, '✈  FLY THE SORTIE', true); by += 78;
  button(g, 'howto', bx, by, bw, 54, 'HOW TO FLY'); by += 68;
  button(g, 'daily', bx, by, bw, 54, info.daily ? 'DAILY ROUTE: ON' : 'DAILY ROUTE'); by += 78;

  panel(g, bx - 90, by, bw + 180, 118, 14);
  label(g, `TODAY: ${info.weatherLabel.toUpperCase()} · WIND ${info.windFromDeg}°/${info.windKt} KT`, w / 2, by + 28, 17, TEAL);
  label(g, info.best ? `Best sortie: ${info.best.score} pts · grade ${info.best.grade}` : 'No sorties flown yet. The tanker is fuelled and loaded.', w / 2, by + 58, 17, CREAM);
  const badgeText = info.badges.length ? 'Badges: ' + info.badges.join(' · ') : 'Badges: none yet — thread a ring, grease a landing.';
  g.font = '500 15px "Segoe UI", system-ui, sans-serif';
  g.fillStyle = AMBER; g.textAlign = 'center'; g.textBaseline = 'middle';
  wrapText(g, badgeText, w / 2 - (bw + 140) / 2, by + 88, bw + 140, 19, 2);
  label(g, 'Keyboard + mouse · sound on for the radial engine · M mutes', w / 2, h - 30, 15, 'rgba(255,244,224,0.8)');
}

export function drawHowTo(g, w, h) {
  buttons.length = 0;
  g.fillStyle = 'rgba(8,6,26,0.78)';
  g.fillRect(0, 0, w, h);
  const pw = Math.min(860, w - 80), ph = Math.min(620, h - 70);
  const px = (w - pw) / 2, py = (h - ph) / 2;
  panel(g, px, py, pw, ph, 18);
  label(g, 'HOW TO FLY THE WATER BOMBER', w / 2, py + 44, 32, AMBER);
  const rows = [
    ['Shift / Ctrl', 'Throttle up / down (or mouse wheel)'],
    ['↓ / S  ·  ↑ / W', 'Pull back to climb · push to descend'],
    ['← → / A D', 'Bank left / right — banked turns, like a real wing'],
    ['Mouse drag', 'Steer: drag up to climb, sideways to bank'],
    ['B', 'Release the water load through the fire ring'],
    ['C', 'Camera: chase → cockpit → orbit'],
    ['X', 'Wheel brakes on the strip'],
    ['P / Esc', 'Pause        M  mute        H  this page'],
  ];
  let y = py + 102;
  for (const [key, what] of rows) {
    label(g, key, px + 56, y, 19, TEAL, 'left');
    label(g, what, px + 300, y, 19, CREAM, 'left', 500);
    y += 40;
  }
  y += 8;
  g.font = '500 17px "Segoe UI", system-ui, sans-serif';
  g.fillStyle = CREAM; g.textAlign = 'left'; g.textBaseline = 'middle';
  wrapText(g, 'Six legs: take off, thread the spotter gate, drop water on the Pine Isle fire, survey the smoke, slalom the firebreak, and land at base on heading 045. Fuel burns faster at full throttle, slow flight stalls, and the grade remembers every hard arrival. Centre the rings for bonuses.', px + 56, y, pw - 112, 24, 4);
  button(g, 'back', w / 2 - 130, py + ph - 76, 260, 54, 'BACK', true);
}

export function drawPause(g, w, h) {
  buttons.length = 0;
  g.fillStyle = 'rgba(8,6,26,0.62)';
  g.fillRect(0, 0, w, h);
  label(g, 'PAUSED', w / 2, h * 0.30, 56, CREAM);
  label(g, 'The fireline waits for no one.', w / 2, h * 0.30 + 48, 19, TEAL);
  const bw = 320, bx = w / 2 - bw / 2;
  let by = h * 0.44;
  button(g, 'resume', bx, by, bw, 58, 'RESUME FLIGHT', true); by += 74;
  button(g, 'restart', bx, by, bw, 54, 'RESTART SORTIE'); by += 68;
  button(g, 'menu', bx, by, bw, 54, 'BACK TO BASE MENU');
}

export function drawDebrief(g, w, h, result) {
  buttons.length = 0;
  g.fillStyle = 'rgba(8,6,26,0.58)';
  g.fillRect(0, 0, w, h);
  const pw = Math.min(720, w - 80), ph = Math.min(600, h - 60);
  const px = (w - pw) / 2, py = (h - ph) / 2;
  panel(g, px, py, pw, ph, 18);
  label(g, result.title, w / 2, py + 48, 38, result.good ? AMBER : RED);
  label(g, result.subtitle, w / 2, py + 88, 18, TEAL);
  // Big grade stamp.
  g.save();
  g.translate(px + pw - 118, py + 118);
  g.rotate(-0.16);
  g.strokeStyle = result.good ? TEAL : RED;
  g.lineWidth = 5;
  g.beginPath(); g.arc(0, 0, 62, 0, Math.PI * 2); g.stroke();
  label(g, result.grade, 0, -6, 72, result.good ? TEAL : RED);
  label(g, 'GRADE', 0, 38, 15, result.good ? TEAL : RED);
  g.restore();

  const rows = [
    ['Score', `${result.score} pts`],
    ['Legs completed', `${result.legsDone} / ${result.legsTotal}`],
    ['Rings threaded', `${result.rings} (${result.centred} centred)`],
    ['Best combo chain', `${result.bestCombo || 0} quality hits`],
    ['Sortie time', result.timeText],
    ['Airframe damage', `${Math.round(result.damage)}%`],
    ['Fuel remaining', `${Math.round(result.fuel)} L`],
  ];
  let y = py + 142;
  for (const [k, v] of rows) {
    label(g, k, px + 64, y, 20, CREAM, 'left', 500);
    label(g, v, px + pw - 240, y, 20, AMBER, 'right');
    y += 42;
  }
  if (result.newBadges.length) {
    label(g, 'NEW BADGE: ' + result.newBadges.join(' · '), w / 2, y + 6, 19, TEAL);
    y += 40;
  }
  const bw = 300;
  button(g, 'again', w / 2 - bw - 14, py + ph - 80, bw, 58, 'FLY AGAIN', true);
  button(g, 'menu', w / 2 + 14, py + ph - 80, bw, 58, 'BASE MENU');
}
