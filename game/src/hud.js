// hud.js — the lit instrument panel and flight HUD, drawn on a 2D canvas
// over the 3D view: compass tape, speed and altitude tapes, artificial
// horizon, round gauges (airspeed, altimeter, heading, vertical speed,
// fuel), throttle quadrant, minimap with the route, mission banner and
// warnings. Everything is sized to stay readable in a thumbnail.

import { clamp, lerp, DEG } from './rng.js';
import { ISLANDS, RUNWAY, TOWN } from './world.js';

const AMBER = '#ffd98a';
const CREAM = '#fff4e0';
const TEAL = '#7ef0d4';
const RED = '#ff6b5e';
const PANEL = 'rgba(16, 14, 34, 0.72)';
const PANEL_EDGE = 'rgba(255, 217, 138, 0.55)';

function panel(g, x, y, w, h, r = 12) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = PANEL;
  g.fill();
  g.strokeStyle = PANEL_EDGE;
  g.lineWidth = 1.5;
  g.stroke();
}

function label(g, text, x, y, size, colour = AMBER, align = 'center', weight = 700) {
  g.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = colour;
  g.fillText(text, x, y);
}

export function drawCompassTape(g, w, headingDeg, targetBearing) {
  const cx = w / 2, y = 34, halfW = Math.min(300, w * 0.32);
  panel(g, cx - halfW, 12, halfW * 2, 44, 10);
  g.save();
  g.beginPath(); g.rect(cx - halfW + 4, 14, halfW * 2 - 8, 40); g.clip();
  const pxPerDeg = 3.4;
  for (let d = -70; d <= 70; d += 5) {
    const heading = ((Math.round(headingDeg / 5) * 5 + d) % 360 + 360) % 360;
    const x = cx + (d - (headingDeg % 5)) * pxPerDeg;
    const major = heading % 30 === 0;
    g.strokeStyle = major ? CREAM : 'rgba(255,244,224,0.45)';
    g.lineWidth = major ? 2.5 : 1.5;
    g.beginPath(); g.moveTo(x, 44); g.lineTo(x, major ? 30 : 37); g.stroke();
    if (major) {
      const names = { 0: 'N', 30: '03', 60: '06', 90: 'E', 120: '12', 150: '15', 180: 'S', 210: '21', 240: '24', 270: 'W', 300: '30', 330: '33' };
      label(g, names[heading], x, 24, 17, heading % 90 === 0 ? AMBER : CREAM);
    }
  }
  if (targetBearing !== null && targetBearing !== undefined) {
    let rel = ((targetBearing - headingDeg + 540) % 360) - 180;
    const x = cx + clamp(rel, -68, 68) * pxPerDeg;
    g.fillStyle = TEAL;
    g.beginPath();
    g.moveTo(x, 52); g.lineTo(x - 8, 40); g.lineTo(x + 8, 40);
    g.closePath(); g.fill();
  }
  g.restore();
  g.fillStyle = RED;
  g.beginPath();
  g.moveTo(cx, 58); g.lineTo(cx - 9, 46); g.lineTo(cx + 9, 46);
  g.closePath(); g.fill();
  label(g, String(Math.round(headingDeg)).padStart(3, '0') + '°', cx, y - 0, 0); // spacing anchor
}

export function drawTape(g, x, y, h, value, step, format, title, colour) {
  panel(g, x, y, 92, h, 10);
  label(g, title, x + 46, y + 18, 15, AMBER);
  const cy = y + h / 2 + 8;
  g.save();
  g.beginPath(); g.rect(x + 3, y + 30, 86, h - 36); g.clip();
  const pxPerUnit = (h - 60) / (step * 4);
  const base = Math.round(value / step) * step;
  for (let i = -4; i <= 4; i++) {
    const v = base + i * step;
    if (v < 0) continue;
    const yy = cy - (v - value) * pxPerUnit;
    g.strokeStyle = 'rgba(255,244,224,0.6)';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + 62, yy); g.lineTo(x + 82, yy); g.stroke();
    label(g, format(v), x + 34, yy, 16, CREAM);
  }
  g.restore();
  g.fillStyle = colour;
  g.beginPath();
  g.moveTo(x + 88, cy); g.lineTo(x + 74, cy - 9); g.lineTo(x + 74, cy + 9);
  g.closePath(); g.fill();
  panel(g, x + 8, cy - 17, 62, 34, 6);
  label(g, format(Math.round(value)), x + 39, cy + 1, 21, colour);
}

export function drawHorizon(g, cx, cy, r, pitch, roll) {
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip();
  g.translate(cx, cy);
  g.rotate(-roll);
  const pitchPx = clamp(pitch / DEG, -40, 40) * (r / 34);
  g.fillStyle = '#3a6ea8';
  g.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  g.fillStyle = '#7a4a2e';
  g.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  g.strokeStyle = CREAM; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(-r * 1.6, pitchPx); g.lineTo(r * 1.6, pitchPx); g.stroke();
  for (const deg of [-20, -10, 10, 20]) {
    const yy = pitchPx - deg * (r / 34);
    g.beginPath(); g.moveTo(-r * 0.34, yy); g.lineTo(r * 0.34, yy); g.stroke();
  }
  g.restore();
  g.strokeStyle = PANEL_EDGE; g.lineWidth = 2.5;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = AMBER; g.lineWidth = 4;
  g.beginPath();
  g.moveTo(cx - r * 0.62, cy); g.lineTo(cx - r * 0.2, cy); g.lineTo(cx - r * 0.2, cy + r * 0.14);
  g.moveTo(cx + r * 0.62, cy); g.lineTo(cx + r * 0.2, cy); g.lineTo(cx + r * 0.2, cy + r * 0.14);
  g.stroke();
  g.fillStyle = AMBER;
  g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill();
}

function drawGauge(g, cx, cy, r, title, valueText, frac, colour, ticks = 10) {
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = 'rgba(10, 10, 26, 0.88)'; g.fill();
  g.strokeStyle = PANEL_EDGE; g.lineWidth = 2; g.stroke();
  for (let i = 0; i <= ticks; i++) {
    const a = Math.PI * 0.75 + (i / ticks) * Math.PI * 1.5;
    const x0 = cx + Math.cos(a) * r * 0.78, y0 = cy + Math.sin(a) * r * 0.78;
    const x1 = cx + Math.cos(a) * r * 0.92, y1 = cy + Math.sin(a) * r * 0.92;
    g.strokeStyle = 'rgba(255,244,224,0.75)'; g.lineWidth = i % 5 === 0 ? 3 : 1.5;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  g.strokeStyle = colour; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx - Math.cos(a) * r * 0.18, cy - Math.sin(a) * r * 0.18);
  g.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8);
  g.stroke();
  g.fillStyle = AMBER;
  g.beginPath(); g.arc(cx, cy, r * 0.11, 0, Math.PI * 2); g.fill();
  label(g, title, cx, cy + r * 0.52, Math.max(11, r * 0.3), AMBER);
  label(g, valueText, cx, cy - r * 0.42, Math.max(13, r * 0.4), CREAM);
}

export function drawMinimap(g, x, y, size, plane, target, ringsDone) {
  panel(g, x, y, size, size, 12);
  const scale = size / 6800;
  const px = (wx) => x + size / 2 + wx * scale;
  const pz = (wz) => y + size / 2 + wz * scale;
  g.save();
  g.beginPath(); g.roundRect(x + 3, y + 3, size - 6, size - 6, 10); g.clip();
  g.fillStyle = '#12264a';
  g.fillRect(x, y, size, size);
  for (const isl of ISLANDS) {
    g.fillStyle = isl.volcano ? '#5a4258' : '#2c6e52';
    g.beginPath();
    g.arc(px(isl.cx), pz(isl.cz), isl.r * scale * 0.92, 0, Math.PI * 2);
    g.fill();
    if (isl.volcano) {
      g.fillStyle = '#ff7a30';
      g.beginPath(); g.arc(px(isl.cx), pz(isl.cz), 5, 0, Math.PI * 2); g.fill();
    }
  }
  g.fillStyle = '#ffd98a';
  g.beginPath(); g.arc(px(TOWN.cx), pz(TOWN.cz), 4.5, 0, Math.PI * 2); g.fill();
  // Runway tick.
  const ra = RUNWAY.headingDeg * DEG;
  g.strokeStyle = CREAM; g.lineWidth = 3;
  g.beginPath();
  g.moveTo(px(RUNWAY.cx - Math.sin(ra) * 310), pz(RUNWAY.cz + Math.cos(ra) * 310));
  g.lineTo(px(RUNWAY.cx + Math.sin(ra) * 310), pz(RUNWAY.cz - Math.cos(ra) * 310));
  g.stroke();
  if (target) {
    const pulse = 6 + Math.sin(performance.now() / 240) * 2;
    g.strokeStyle = TEAL; g.lineWidth = 2.5;
    g.beginPath(); g.arc(px(target.x), pz(target.z), pulse, 0, Math.PI * 2); g.stroke();
    g.fillStyle = TEAL;
    g.beginPath(); g.arc(px(target.x), pz(target.z), 3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(126,240,212,0.5)'; g.lineWidth = 1.5;
    g.setLineDash([5, 5]);
    g.beginPath(); g.moveTo(px(plane.x), pz(plane.z)); g.lineTo(px(target.x), pz(target.z)); g.stroke();
    g.setLineDash([]);
  }
  // The plane arrow.
  g.save();
  g.translate(px(plane.x), pz(plane.z));
  g.rotate(plane.heading);
  g.fillStyle = '#fff4e0';
  g.strokeStyle = '#c22a30'; g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0, -10); g.lineTo(6.5, 7); g.lineTo(0, 3.5); g.lineTo(-6.5, 7);
  g.closePath(); g.fill(); g.stroke();
  g.restore();
  g.restore();
  label(g, 'FIRELINE ISLES', x + size / 2, y + 15, 13, AMBER);
  label(g, 'N', x + size - 16, y + 16, 15, CREAM);
  if (ringsDone) label(g, ringsDone, x + size / 2, y + size - 14, 13, TEAL);
}

// The full flight HUD for one frame. view carries everything main.js knows.
export function drawFlightHud(g, w, h, view) {
  const s = view.plane;
  const speedKt = s.speed * 1.944;
  const altFt = Math.max(0, s.y) * 3.281;
  drawCompassTape(g, w, view.headingDeg, view.targetBearing);
  drawTape(g, 18, h * 0.30, h * 0.34, speedKt, 20, (v) => String(v), 'KNOTS', speedKt < 55 && !s.onGround ? RED : TEAL);
  drawTape(g, w - 110, h * 0.30, h * 0.34, altFt, 200, (v) => String(v), 'FEET', AMBER);

  // Mission banner, top-left under the compass.
  panel(g, 18, 70, Math.min(430, w * 0.42), 98, 12);
  label(g, `LEG ${view.legIndex + 1}/${view.legCount} · ${view.legTitle.toUpperCase()}`, 36, 91, 17, TEAL, 'left');
  g.font = '500 15px "Segoe UI", system-ui, sans-serif';
  g.fillStyle = CREAM; g.textAlign = 'left'; g.textBaseline = 'middle';
  wrapText(g, view.legBrief, 36, 114, Math.min(400, w * 0.42) - 24, 18, 2);
  label(g, `SCORE ${view.score}`, 36, 154, 16, AMBER, 'left');

  // Clock, wind and weather, top-right.
  panel(g, w - 288, 70, 270, 98, 12);
  label(g, view.clock, w - 153, 91, 19, CREAM);
  label(g, `${view.weatherLabel} · wind ${view.windFromDeg}°/${view.windKt} kt`, w - 153, 117, 14.5, TEAL);
  label(g, view.cameraLabel, w - 153, 142, 13.5, 'rgba(255,244,224,0.75)');

  // Bottom instrument panel: horizon + five lit gauges + throttle.
  const panelH = Math.min(168, h * 0.24);
  const panelY = h - panelH - 14;
  const panelW = Math.min(w - 420, 880);
  const panelX = (w - panelW) / 2;
  panel(g, panelX, panelY, panelW, panelH, 16);
  const cy = panelY + panelH / 2;
  const r = panelH * 0.33;
  drawHorizon(g, panelX + panelH * 0.62, cy, r + 8, s.pitch, s.roll);
  const gx = panelX + panelH * 1.35;
  const gap = (panelW - panelH * 1.7) / 5;
  drawGauge(g, gx + gap * 0.5, cy, r, 'KNOTS', String(Math.round(speedKt)), speedKt / 200, TEAL);
  drawGauge(g, gx + gap * 1.5, cy, r, 'ALT FT', String(Math.round(altFt)), (altFt % 1000) / 1000, AMBER);
  drawGauge(g, gx + gap * 2.5, cy, r, 'HEADING', String(Math.round(view.headingDeg)).padStart(3, '0') + '°', view.headingDeg / 360, CREAM);
  drawGauge(g, gx + gap * 3.5, cy, r, 'V/S FPM', String(Math.round(s.vspeed * 197)), 0.5 + clamp(s.vspeed / 18, -0.5, 0.5), s.vspeed < -6 ? RED : TEAL);
  drawGauge(g, gx + gap * 4.5, cy, r, 'FUEL', Math.round(s.fuel) + ' L', s.fuel / 100, s.fuel < 22 ? RED : '#ffb35e');
  // Throttle quadrant on the panel's right edge.
  const tx = panelX + panelW - 44;
  panel(g, tx, panelY + 16, 30, panelH - 32, 8);
  const th = (panelH - 44) * s.throttle;
  g.fillStyle = s.fuel > 0 ? '#ff9a3c' : '#8a8a96';
  g.beginPath();
  g.roundRect(tx + 5, panelY + panelH - 22 - th, 20, th, 5);
  g.fill();
  label(g, 'THR', tx + 15, panelY + panelH - 8, 11, AMBER);

  // Damage strip above the panel when the airframe has taken knocks.
  if (s.damage > 2) {
    const dw = 240;
    panel(g, w / 2 - dw / 2, panelY - 34, dw, 24, 8);
    g.fillStyle = s.damage > 60 ? RED : '#ffb35e';
    g.beginPath(); g.roundRect(w / 2 - dw / 2 + 5, panelY - 29, (dw - 10) * (s.damage / 100), 14, 5); g.fill();
    label(g, `AIRFRAME DAMAGE ${Math.round(s.damage)}%`, w / 2, panelY - 22, 13, CREAM);
  }

  drawMinimap(g, 18, h - 196, 178, s, view.target, view.ringsLabel);

  // Target marker projected into the 3D view.
  if (view.targetScreen) {
    const { x, y, dist, onScreen } = view.targetScreen;
    const mx = clamp(x, 70, w - 70), my = clamp(y, 120, h - panelH - 90);
    g.strokeStyle = TEAL; g.lineWidth = 3;
    g.beginPath(); g.arc(mx, my, onScreen ? 26 : 18, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    g.moveTo(mx - 38, my); g.lineTo(mx - 28, my);
    g.moveTo(mx + 28, my); g.lineTo(mx + 38, my);
    g.moveTo(mx, my - 38); g.lineTo(mx, my - 28);
    g.moveTo(mx, my + 28); g.lineTo(mx, my + 38);
    g.stroke();
    label(g, `${view.targetLabel} · ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'}`, mx, my + 48, 16, TEAL);
  }

  // Centre reticle and warnings.
  g.strokeStyle = 'rgba(255,244,224,0.65)'; g.lineWidth = 2;
  g.beginPath();
  g.moveTo(w / 2 - 26, h * 0.46); g.lineTo(w / 2 - 8, h * 0.46);
  g.moveTo(w / 2 + 8, h * 0.46); g.lineTo(w / 2 + 26, h * 0.46);
  g.stroke();
  if (view.warning) {
    const blink = Math.floor(performance.now() / 320) % 2 === 0;
    panel(g, w / 2 - 190, h * 0.20, 380, 48, 10);
    label(g, view.warning, w / 2, h * 0.20 + 25, 24, blink ? RED : CREAM);
  }
  if (view.toast) {
    panel(g, w / 2 - 280, h * 0.615, 560, 50, 12);
    label(g, view.toast, w / 2, h * 0.615 + 26, 21, AMBER);
  }
}

export function wrapText(g, text, x, y, maxWidth, lineHeight, maxLines = 4) {
  const words = text.split(' ');
  let line = '', lines = 0;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (g.measureText(test).width > maxWidth && line) {
      g.fillText(line, x, y + lines * lineHeight);
      lines++;
      if (lines >= maxLines) return;
      line = word;
    } else line = test;
  }
  if (line && lines < maxLines) g.fillText(line, x, y + lines * lineHeight);
}

export { panel, label, AMBER, CREAM, TEAL, RED, lerp };
