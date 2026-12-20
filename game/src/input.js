// input.js — keyboard and mouse flight controls. Arrows or WASD pitch and
// roll, Shift/Ctrl work the throttle, the mouse steers while held (or with
// pointer lock), the wheel trims throttle. One-shot keys are queued as
// actions for main.js: pause, camera, cargo, mute, help, restart.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.actions = [];
    this.mouseSteer = { active: false, pitch: 0, roll: 0 };
    this.wheelThrottle = 0;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      const action = {
        p: 'pause', escape: 'pause', c: 'camera', b: 'cargo', m: 'mute',
        h: 'help', r: 'restart', enter: 'confirm', ' ': 'confirm',
        f: 'flap', g: 'gear', 1: 'sortie0', 2: 'sortie1', 3: 'sortie2',
      }[k];
      if (action) this.actions.push(action);
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    let dragging = false, lastX = 0, lastY = 0;
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true; lastX = e.clientX; lastY = e.clientY;
      this.actions.push('pointer');
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
      this.mouseSteer.active = false;
      this.mouseSteer.pitch = 0; this.mouseSteer.roll = 0;
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      this.mouseSteer.active = true;
      this.mouseSteer.roll = clampUnit(this.mouseSteer.roll + dx * 0.012);
      this.mouseSteer.pitch = clampUnit(this.mouseSteer.pitch - dy * 0.012);
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheelThrottle += e.deltaY < 0 ? 0.09 : -0.09;
    }, { passive: false });
  }
  drainActions() {
    const out = this.actions;
    this.actions = [];
    return out;
  }
  // Continuous flight input for one physics step.
  flight() {
    const k = this.keys;
    let pitch = 0, roll = 0;
    if (k.has('arrowup') || k.has('w')) pitch -= 1;      // push: nose down
    if (k.has('arrowdown') || k.has('s')) pitch += 1;    // pull: nose up
    if (k.has('arrowleft') || k.has('a')) roll -= 1;
    if (k.has('arrowright') || k.has('d')) roll += 1;
    if (this.mouseSteer.active) {
      pitch += this.mouseSteer.pitch;
      roll += this.mouseSteer.roll;
    }
    let throttleDelta = 0;
    if (k.has('shift')) throttleDelta += 0.85;
    if (k.has('control')) throttleDelta -= 0.85;
    if (this.wheelThrottle !== 0) {
      throttleDelta += this.wheelThrottle * 4;
      this.wheelThrottle = 0;
    }
    return {
      pitch: clampUnit(pitch),
      roll: clampUnit(roll),
      throttleDelta,
      brake: k.has('x'),
    };
  }
}

function clampUnit(v) { return v < -1 ? -1 : v > 1 ? 1 : v; }
