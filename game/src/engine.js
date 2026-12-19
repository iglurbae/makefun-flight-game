// engine.js — a small raw-WebGL1 renderer: one lit vertex-colour shader
// with dusk fog, a sky-dome shader (gradient, sun afterglow, aurora, stars),
// a glittering sea shader and a point-sprite shader for sparks and spray.
// No library, no network: every pixel is procedural.

export function mat4Identity() { return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); }

export function mat4Multiply(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

export function mat4Perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect,0,0,0, 0,f,0,0, 0,0,(far + near) * nf,-1, 0,0,2 * far * near * nf,0]);
}

export function mat4LookAt(eye, centre, up) {
  let zx = eye[0] - centre[0], zy = eye[1] - centre[1], zz = eye[2] - centre[2];
  let len = Math.hypot(zx, zy, zz) || 1; zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1; xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1,
  ]);
}

// Model matrix from position + yaw/pitch/roll (radians) + uniform scale.
export function mat4Compose(x, y, z, yaw, pitch, roll, scale = 1) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // R = Ry(yaw) * Rx(-pitch) * Rz(roll); forward is -Z in model space.
  const m = new Float32Array(16);
  m[0] = (cy * cr - sy * sp * sr) * scale;
  m[1] = (cp * sr) * scale;
  m[2] = (-sy * cr - cy * sp * sr) * scale;
  m[4] = (-cy * sr - sy * sp * cr) * scale;
  m[5] = (cp * cr) * scale;
  m[6] = (sy * sr - cy * sp * cr) * scale;
  m[8] = (sy * cp) * scale;
  m[9] = (-sp) * scale;
  m[10] = (cy * cp) * scale;
  m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
  return m;
}

const LIT_VERT = `
attribute vec3 aPos; attribute vec3 aNormal; attribute vec3 aColor;
attribute float aEmissive; attribute vec2 aUv;
uniform mat4 uMvp; uniform mat4 uModel;
varying vec3 vColor; varying vec3 vNormal; varying float vEmissive;
varying vec2 vUv; varying float vDepth;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  gl_Position = uMvp * world;
  vColor = aColor; vEmissive = aEmissive; vUv = aUv;
  vNormal = mat3(uModel) * aNormal;
  vDepth = gl_Position.w;
}`;

const LIT_FRAG = `
precision mediump float;
varying vec3 vColor; varying vec3 vNormal; varying float vEmissive;
varying vec2 vUv; varying float vDepth;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uAmbient;
uniform vec3 uFogColor; uniform float uFogDensity; uniform vec3 uTint;
uniform sampler2D uTex; uniform float uUseTex; uniform float uAlpha;
void main() {
  vec3 base = vColor * uTint;
  float alpha = uAlpha;
  if (uUseTex > 0.5) { vec4 tex = texture2D(uTex, vUv); base *= tex.rgb * 1.18; alpha *= tex.a; }
  vec3 n = normalize(vNormal);
  float diff = max(dot(n, normalize(uSunDir)), 0.0);
  vec3 lit = base * (uAmbient + uSunColor * diff);
  vec3 col = mix(lit, base * 1.55, vEmissive);
  float fog = 1.0 - exp(-uFogDensity * vDepth);
  gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), alpha);
}`;

const SKY_VERT = `
attribute vec3 aPos; uniform mat4 uMvp; varying vec3 vDir;
void main() { vDir = aPos; vec4 p = uMvp * vec4(aPos, 1.0); gl_Position = p.xyww; }`;

const SKY_FRAG = `
precision mediump float;
varying vec3 vDir; uniform float uTime; uniform vec3 uSunDir;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.12, 1.0);
  vec3 zenith = vec3(0.05, 0.07, 0.24);
  vec3 mid = vec3(0.36, 0.16, 0.44);
  vec3 horizon = vec3(0.98, 0.45, 0.26);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
  col = mix(col, zenith, smoothstep(0.18, 0.75, h));
  float sunAmt = pow(max(dot(d, normalize(uSunDir)), 0.0), 18.0);
  col += vec3(1.0, 0.52, 0.22) * sunAmt * 0.85;
  col += vec3(1.0, 0.75, 0.45) * pow(max(dot(d, normalize(uSunDir)), 0.0), 220.0) * 1.6;
  // Aurora curtains over the northern sky.
  float north = smoothstep(0.1, 0.75, -d.z) * smoothstep(0.08, 0.3, d.y) * (1.0 - smoothstep(0.55, 0.95, d.y));
  float wave = sin(d.x * 9.0 + uTime * 0.14 + sin(d.x * 23.0 - uTime * 0.07) * 1.6);
  float curtain = north * (0.38 + 0.62 * smoothstep(0.1, 0.95, wave * 0.5 + 0.5));
  col += vec3(0.15, 0.95, 0.55) * curtain * 0.58;
  col += vec3(0.45, 0.25, 0.95) * curtain * smoothstep(0.3, 0.8, d.y) * 0.36;
  // Early stars up high.
  vec3 cell = floor(d * 160.0);
  float star = step(0.997, hash(cell)) * smoothstep(0.25, 0.8, d.y);
  col += vec3(star) * (0.55 + 0.45 * sin(uTime * 2.0 + hash(cell + 1.0) * 40.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const SEA_VERT = `
attribute vec3 aPos; uniform mat4 uMvp; varying vec3 vWorld; varying float vDepth;
void main() { vWorld = aPos; vec4 p = uMvp * vec4(aPos, 1.0); gl_Position = p; vDepth = p.w; }`;

const SEA_FRAG = `
precision mediump float;
varying vec3 vWorld; varying float vDepth;
uniform float uTime; uniform vec3 uCam; uniform vec3 uSunDir; uniform vec3 uFogColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 deep = vec3(0.03, 0.10, 0.24);
  vec3 shallow = vec3(0.06, 0.30, 0.42);
  float ripple = hash(floor(vWorld.xz * 0.55) + floor(uTime * 1.6));
  float ripple2 = hash(floor(vWorld.xz * 0.13) - floor(uTime * 0.7));
  vec3 col = mix(deep, shallow, ripple2 * 0.65);
  vec3 viewDir = normalize(vWorld - uCam);
  vec3 refl = reflect(viewDir, vec3(0.0, 1.0, 0.0));
  float glitter = pow(max(dot(refl, normalize(uSunDir)), 0.0), 90.0);
  col += vec3(1.0, 0.55, 0.28) * glitter * (1.4 + ripple * 2.2);
  col += vec3(0.35, 0.2, 0.55) * pow(max(dot(refl, vec3(0.0, 0.4, -0.9)), 0.0), 6.0) * 0.35;
  col += vec3(0.9) * step(0.986, ripple) * 0.35;
  float fog = 1.0 - exp(-0.000115 * vDepth);
  gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
}`;

const POINT_VERT = `
attribute vec3 aPos; attribute vec3 aColor; attribute float aSize;
uniform mat4 uMvp; varying vec3 vColor;
void main() {
  vec4 p = uMvp * vec4(aPos, 1.0);
  gl_Position = p;
  gl_PointSize = clamp(aSize * 320.0 / max(1.0, p.w), 1.0, 42.0);
  vColor = aColor;
}`;

const POINT_FRAG = `
precision mediump float;
varying vec3 vColor; uniform float uAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.05, length(c)) * uAlpha;
  gl_FragColor = vec4(vColor, a);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('shader: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

function program(gl, vert, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
  const uniforms = {}, attribs = {};
  const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i); uniforms[info.name] = gl.getUniformLocation(p, info.name); }
  const na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < na; i++) { const info = gl.getActiveAttrib(p, i); attribs[info.name] = gl.getAttribLocation(p, info.name); }
  return { p, uniforms, attribs };
}

// Geometry accumulator: position(3) normal(3) colour(3) emissive(1) uv(2).
export class Geo {
  constructor() { this.data = []; }
  vertex(x, y, z, nx, ny, nz, color, emissive = 0, u = 0, v = 0) {
    this.data.push(x, y, z, nx, ny, nz, color[0], color[1], color[2], emissive, u, v);
  }
  tri(a, b, c, color, emissive = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    for (const p of [a, b, c]) this.vertex(p[0], p[1], p[2], nx, ny, nz, color, emissive, p[3] || 0, p[4] || 0);
  }
  quad(a, b, c, d, color, emissive = 0) { this.tri(a, b, c, color, emissive); this.tri(a, c, d, color, emissive); }
  box(cx, cy, cz, w, h, d, color, emissive = 0, yaw = 0) {
    const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2, z0 = -d / 2, z1 = d / 2;
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x, y, z, u, v) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs, u, v];
    this.quad(P(x0,y1,z1,0,1), P(x1,y1,z1,1,1), P(x1,y1,z0,1,0), P(x0,y1,z0,0,0), color, emissive); // top
    this.quad(P(x0,y0,z0,0,0), P(x1,y0,z0,1,0), P(x1,y0,z1,1,1), P(x0,y0,z1,0,1), color, emissive); // bottom
    this.quad(P(x0,y0,z1,0,0), P(x1,y0,z1,1,0), P(x1,y1,z1,1,1), P(x0,y1,z1,0,1), color, emissive);
    this.quad(P(x1,y0,z0,0,0), P(x0,y0,z0,1,0), P(x0,y1,z0,1,1), P(x1,y1,z0,0,1), color, emissive);
    this.quad(P(x1,y0,z1,0,0), P(x1,y0,z0,1,0), P(x1,y1,z0,1,1), P(x1,y1,z1,0,1), color, emissive);
    this.quad(P(x0,y0,z0,0,0), P(x0,y0,z1,1,0), P(x0,y1,z1,1,1), P(x0,y1,z0,0,1), color, emissive);
  }
  cone(cx, cy, cz, radius, height, color, emissive = 0, sides = 8) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      this.tri(
        [cx + Math.cos(a0) * radius, cy, cz + Math.sin(a0) * radius],
        [cx + Math.cos(a1) * radius, cy, cz + Math.sin(a1) * radius],
        [cx, cy + height, cz], color, emissive);
    }
  }
  cylinder(cx, cy, cz, r0, r1, height, color, emissive = 0, sides = 10) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const p = (a, r, y) => [cx + Math.cos(a) * r, cy + y, cz + Math.sin(a) * r];
      this.quad(p(a0, r0, 0), p(a1, r0, 0), p(a1, r1, height), p(a0, r1, height), color, emissive);
    }
  }
  get count() { return this.data.length / 12; }
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this.lit = program(gl, LIT_VERT, LIT_FRAG);
    this.sky = program(gl, SKY_VERT, SKY_FRAG);
    this.sea = program(gl, SEA_VERT, SEA_FRAG);
    this.points = program(gl, POINT_VERT, POINT_FRAG);
    this.sunDir = [-0.62, 0.20, 0.38];   // low in the south-west: afterglow
    this.fogColor = [0.42, 0.24, 0.42];
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  upload(geo) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.data), gl.STATIC_DRAW);
    return { buf, count: geo.count };
  }
  uploadDynamic(floats) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, floats, gl.DYNAMIC_DRAW);
    return buf;
  }
  makeTexture(canvas) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }
  resize(w, h) {
    const gl = this.gl;
    gl.canvas.width = w; gl.canvas.height = h;
    gl.viewport(0, 0, w, h);
  }
  beginFrame() {
    const gl = this.gl;
    gl.clearColor(this.fogColor[0], this.fogColor[1], this.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  drawSky(viewProj, time) {
    const gl = this.gl, prog = this.sky;
    if (!this.skyMesh) {
      const g = new Geo();
      g.box(0, 0, 0, 2, 2, 2, [1, 1, 1]);
      this.skyMesh = this.upload(g);
    }
    gl.useProgram(prog.p);
    gl.depthMask(false);
    gl.uniformMatrix4fv(prog.uniforms.uMvp, false, viewProj);
    gl.uniform1f(prog.uniforms.uTime, time);
    gl.uniform3fv(prog.uniforms.uSunDir, this.sunDir);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyMesh.buf);
    gl.enableVertexAttribArray(prog.attribs.aPos);
    gl.vertexAttribPointer(prog.attribs.aPos, 3, gl.FLOAT, false, 48, 0);
    gl.drawArrays(gl.TRIANGLES, 0, this.skyMesh.count);
    gl.disableVertexAttribArray(prog.attribs.aPos);
    gl.depthMask(true);
  }
  drawSea(viewProj, camPos, time, size = 14000) {
    const gl = this.gl, prog = this.sea;
    if (!this.seaMesh) {
      const g = new Geo();
      const s = size / 2;
      g.quad([-s, 0, -s], [s, 0, -s], [s, 0, s], [-s, 0, s], [1, 1, 1]);
      this.seaMesh = this.upload(g);
    }
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.uniforms.uMvp, false, viewProj);
    gl.uniform1f(prog.uniforms.uTime, time);
    gl.uniform3fv(prog.uniforms.uCam, camPos);
    gl.uniform3fv(prog.uniforms.uSunDir, this.sunDir);
    gl.uniform3fv(prog.uniforms.uFogColor, this.fogColor);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.seaMesh.buf);
    gl.enableVertexAttribArray(prog.attribs.aPos);
    gl.vertexAttribPointer(prog.attribs.aPos, 3, gl.FLOAT, false, 48, 0);
    gl.drawArrays(gl.TRIANGLES, 0, this.seaMesh.count);
    gl.disableVertexAttribArray(prog.attribs.aPos);
  }
  // mesh: {buf,count}; opts: {tint, texture}
  drawLit(mesh, viewProj, model, opts = {}) {
    const gl = this.gl, prog = this.lit;
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.uniforms.uMvp, false, viewProj);
    gl.uniformMatrix4fv(prog.uniforms.uModel, false, model);
    gl.uniform3fv(prog.uniforms.uSunDir, this.sunDir);
    gl.uniform3fv(prog.uniforms.uSunColor, [1.15, 0.68, 0.44]);
    gl.uniform3fv(prog.uniforms.uAmbient, [0.50, 0.43, 0.62]);
    gl.uniform3fv(prog.uniforms.uFogColor, this.fogColor);
    gl.uniform1f(prog.uniforms.uFogDensity, 0.000115);
    gl.uniform3fv(prog.uniforms.uTint, opts.tint || [1, 1, 1]);
    gl.uniform1f(prog.uniforms.uUseTex, opts.texture ? 1 : 0);
    gl.uniform1f(prog.uniforms.uAlpha, opts.alpha === undefined ? 1 : opts.alpha);
    if (opts.texture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, opts.texture);
      gl.uniform1i(prog.uniforms.uTex, 0);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const stride = 48;
    const bind = (name, size, off) => {
      const loc = prog.attribs[name];
      if (loc === undefined || loc < 0) return;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
    };
    bind('aPos', 3, 0); bind('aNormal', 3, 12); bind('aColor', 3, 24);
    bind('aEmissive', 1, 36); bind('aUv', 2, 40);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    for (const name of ['aPos', 'aNormal', 'aColor', 'aEmissive', 'aUv']) {
      const loc = prog.attribs[name];
      if (loc !== undefined && loc >= 0) gl.disableVertexAttribArray(loc);
    }
  }
  // points: Float32Array of x,y,z,r,g,b,size
  drawPoints(points, viewProj, alpha = 1) {
    if (!points.length) return;
    const gl = this.gl, prog = this.points;
    if (!this.pointBuf) this.pointBuf = gl.createBuffer();
    gl.useProgram(prog.p);
    gl.depthMask(false);
    gl.uniformMatrix4fv(prog.uniforms.uMvp, false, viewProj);
    gl.uniform1f(prog.uniforms.uAlpha, alpha);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuf);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.DYNAMIC_DRAW);
    const stride = 28;
    const bind = (name, size, off) => {
      const loc = prog.attribs[name];
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
    };
    bind('aPos', 3, 0); bind('aColor', 3, 12); bind('aSize', 1, 24);
    gl.drawArrays(gl.POINTS, 0, points.length / 7);
    for (const name of ['aPos', 'aColor', 'aSize']) gl.disableVertexAttribArray(prog.attribs[name]);
    gl.depthMask(true);
  }
}
