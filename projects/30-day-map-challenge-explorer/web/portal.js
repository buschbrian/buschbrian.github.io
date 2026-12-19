// Portals as living jelly, after Adam Chernick's Codevember 2026, Day 29 "Portal"
// (github.com/acher249/codevember-2026: 29-portal/portal.ts and look.ts), ported from three/webgpu TSL to WebGL GLSL.
// The jelly (six wandering metaballs under a 128-mass rim held by tension), the five edges, the swirl a portal shows
// while it leads nowhere and the braided threads are his; the noise here is a hash gradient noise standing in for
// MaterialX's, with the hash after Dave Hoskins' "Hash without Sine" (MIT).
//
// MIT License. Copyright (c) 2026 Adam Chernick
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
// rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the following conditions:
// The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
// Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
// WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
import * as THREE from 'three';

export const RIM = 128;
export const HALF = new THREE.Vector2(0.66, 1.08);   // the oval's half width and height at size 1, in portal units
export const REACH = 2.7;                            // how far past the rim a free portal's quad reaches, for flames
export const CARRY_SCALE = 0.62;
export const MAX_PORTALS = 32;
export const BLOBS = 6;
const LAYOUT = [
  { x: 0, y: -0.05, r: 0.32, k: 90, wander: 0.06 },
  { x: 0.1, y: 0.5, r: 0.25, k: 38, wander: 0.14 },
  { x: -0.08, y: -0.62, r: 0.27, k: 48, wander: 0.12 },
  { x: 0.34, y: -0.22, r: 0.2, k: 22, wander: 0.18 },
  { x: -0.33, y: 0.2, r: 0.2, k: 26, wander: 0.18 },
  { x: -0.05, y: 0.86, r: 0.15, k: 12, wander: 0.2 },
];
export const BLOB_SPAN = Math.sqrt(LAYOUT.reduce((s, b) => s + b.r * b.r, 0));
const LAG = 0.35, STRAY = 0.6;

export const EDGES = [
  { value: 'ember', label: 'Ember', index: 0, a: ['#ff4a0a', '#ffd08a'], b: ['#2e52ff', '#b0dcff'] },
  { value: 'plasma', label: 'Plasma', index: 1, a: ['#0d8cff', '#d0f6ff'], b: ['#ff1f8c', '#ffd0ec'] },
  { value: 'pixels', label: 'Pixels', index: 3, a: ['#4dff66', '#1a99ff'], b: ['#d94dff', '#ff4d66'] },
  { value: 'mercury', label: 'Mercury', index: 4, a: ['#8cbfff', '#e6f2ff'], b: ['#ffbf59', '#fff0b3'] },
  { value: 'singularity', label: 'Singularity', index: 5, a: ['#ff7a1a', '#fff0d0'], b: ['#3a6bff', '#e0ecff'] },
];
export const BRAID = [1, 0.8, 0.55, 0, 0.6, 0.7, 0.9, 0.6];
export const edgeColours = (edge, end, turn = 0) => {
  const e = EDGES.find((x) => x.index === edge) ?? EDGES[0];
  const pair = end ? e.b : e.a;
  return [new THREE.Color(pair[0]).offsetHSL(turn, 0, 0), new THREE.Color(pair[1]).offsetHSL(turn * 0.5, 0, 0)];
};

export function makePortal(index) {
  return {
    index, scale: 0, scaleVel: 0, scaleGoal: 0, size: 1, sizeGoal: 1, closing: false,
    off: new THREE.Vector2(), offVel: new THREE.Vector2(), acc: new THREE.Vector2(),
    rim: new Float32Array(RIM).fill(1), rimVel: new Float32Array(RIM),
    blobs: new Float32Array(LAYOUT.flatMap((b) => [b.x, b.y, b.r])), blobVel: new Float32Array(BLOBS * 2),
    energy: 1, energyGoal: 1, seed: index * 17.3 + 4.1,
  };
}
export const extent = (p) => p.size * p.scale;

// One step: the opening on its own spring (popping open with an overshoot), the size easing to what's asked with a
// wobble, a small in-plane offset on a loose spring (so a newly opened portal sloshes), then the rim and the blobs.
export function stepPortal(p, dt, time) {
  // The two springs are stiff for one Euler step at a slow frame (k = 140 at 1/20 s overshoots), so substep at 120 Hz.
  const k = 140, kc = 40, c = 2 * Math.sqrt(kc) * 0.48;
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  let ax = 0, ay = 0;
  for (let s = 0; s < n; s++) {
    p.scaleVel += ((p.scaleGoal - p.scale) * k - p.scaleVel * 2 * Math.sqrt(k) * (p.scaleGoal === 0 ? 0.9 : 0.42)) * h;
    p.scale = Math.max(0, p.scale + p.scaleVel * h);
    ax = -p.off.x * kc - p.offVel.x * c; ay = -p.off.y * kc - p.offVel.y * c;
    p.offVel.x += ax * h; p.offVel.y += ay * h;
    p.off.x += p.offVel.x * h; p.off.y += p.offVel.y * h;
  }
  if (p.scaleGoal === 0 && p.scale < 0.002) { p.scale = 0; p.scaleVel = 0; }
  p.acc.set(ax, ay);
  const grow = p.sizeGoal - p.size;
  p.size += grow * (1 - Math.exp(-dt * 9));
  if (Math.abs(grow) > 0.002) for (let i = 0; i < RIM; i++) p.rimVel[i] += grow * dt * 40 * (1 + 0.3 * Math.sin(i * 0.15 + time * 3));
  p.energy += (p.energyGoal - p.energy) * (1 - Math.exp(-dt * 6));
  if (p.scale > 0) { stepRim(p, dt, time); stepBlobs(p, dt, time); }
}

function stepBlobs(p, dt, time) {
  const ax = p.acc.x, ay = p.acc.y;
  const steps = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / steps;
  for (let i = 0; i < BLOBS; i++) {
    const b = LAYOUT[i], ph = p.seed * (i + 1) * 1.7;
    const hx = b.x + b.wander * (Math.sin(time * (0.31 + i * 0.07) + ph) + 0.45 * Math.sin(time * (0.83 + i * 0.11) + ph * 2.3));
    const hy = b.y + b.wander * (Math.cos(time * (0.27 + i * 0.09) + ph * 1.3) + 0.45 * Math.sin(time * (0.71 + i * 0.13) + ph * 0.7));
    const damp = 2 * Math.sqrt(b.k) * 0.3;
    for (let s = 0; s < steps; s++) {
      const x = p.blobs[i * 3], y = p.blobs[i * 3 + 1];
      p.blobVel[i * 2] += (-(x - hx) * b.k - p.blobVel[i * 2] * damp - ax * LAG) * h;
      p.blobVel[i * 2 + 1] += (-(y - hy) * b.k - p.blobVel[i * 2 + 1] * damp - ay * LAG) * h;
      p.blobs[i * 3] += p.blobVel[i * 2] * h;
      p.blobs[i * 3 + 1] += p.blobVel[i * 2 + 1] * h;
    }
    const dx = p.blobs[i * 3] - b.x, dy = p.blobs[i * 3 + 1] - b.y, d = Math.hypot(dx, dy);
    if (d > STRAY) {
      p.blobs[i * 3] = b.x + (dx / d) * STRAY; p.blobs[i * 3 + 1] = b.y + (dy / d) * STRAY;
      p.blobVel[i * 2] *= 0.5; p.blobVel[i * 2 + 1] *= 0.5;
    }
    p.blobs[i * 3 + 2] = b.r * (1 + 0.12 * Math.sin(time * (0.5 + i * 0.17) + ph * 3.1));
  }
}

// The rim: r'' = c² r_θθ − β r_θθθθ − k (r − rest) − γ r' + ν r'_θθ − inertia.
const WAVES = [{ k: 3, amp: 0.02, rate: -0.21 }, { k: 5, amp: 0.012, rate: -0.33 }, { k: 7, amp: 0.006, rate: 0.55 }];
const H = (Math.PI * 2) / RIM;
const TENSION = 7.5 / (H * H), BEND = 0.0016 / (H * H * H * H), PULL = 22, DAMP = 1.6, VISCOUS = 0.012 / (H * H), THROW = 0.12;
const rest = new Float32Array(RIM), lap = new Float32Array(RIM), thrown = new Float32Array(RIM);
const COS = new Float32Array(RIM), SIN = new Float32Array(RIM), THETA = new Float32Array(RIM);
for (let i = 0; i < RIM; i++) { THETA[i] = ((i + 0.5) / RIM) * Math.PI * 2 - Math.PI; COS[i] = Math.cos(THETA[i]); SIN[i] = Math.sin(THETA[i]); }
const M = RIM - 1;   // RIM is a power of two: neighbours wrap with & M
function stepRim(p, dt, time) {
  const ax = p.acc.x / HALF.x, ay = p.acc.y / HALF.y, vx = p.offVel.x / HALF.x, vy = p.offVel.y / HALF.y;
  for (let i = 0; i < RIM; i++) {
    let r = 1;
    for (const w of WAVES) r += w.amp * Math.sin(w.k * THETA[i] + time * w.rate + p.seed * w.k);
    rest[i] = r + Math.max(-0.14, Math.min(0.4, -(vx * COS[i] + vy * SIN[i]) * 0.05));
    thrown[i] = THROW * (ax * COS[i] + ay * SIN[i]);
  }
  const steps = Math.max(1, Math.ceil(dt / (1 / 480))), h = dt / steps;
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < RIM; i++) lap[i] = p.rim[(i - 1) & M] + p.rim[(i + 1) & M] - 2 * p.rim[i];
    for (let i = 0; i < RIM; i++) {
      const bend = lap[(i - 1) & M] + lap[(i + 1) & M] - 2 * lap[i];
      const visc = p.rimVel[(i - 1) & M] + p.rimVel[(i + 1) & M] - 2 * p.rimVel[i];
      const force = TENSION * lap[i] - BEND * bend - PULL * (p.rim[i] - rest[i]) - DAMP * p.rimVel[i] + VISCOUS * visc - thrown[i];
      p.rimVel[i] += force * h;
    }
    for (let i = 0; i < RIM; i++) {
      p.rim[i] += p.rimVel[i] * h;
      if (p.rim[i] < 0.45) { p.rim[i] = 0.45; p.rimVel[i] = Math.max(0, p.rimVel[i]); }
      else if (p.rim[i] > 2.1) { p.rim[i] = 2.1; p.rimVel[i] = Math.min(0, p.rimVel[i]); }
    }
  }
}

export function resetShape(p) {
  p.rim.fill(1); p.rimVel.fill(0); p.blobVel.fill(0);
  LAYOUT.forEach((b, i) => p.blobs.set([b.x, b.y, b.r], i * 3));
}
// A splat: the rim flung out unevenly, so the knock runs round it in waves, and the blobs kicked out.
export function splat(p, strength) {
  for (let i = 0; i < RIM; i++) p.rimVel[i] += strength * (0.7 + 0.5 * Math.sin(i * 0.2 + p.seed) + 0.25 * Math.sin(i * 0.53 + p.seed * 3));
  p.scaleVel += strength * 0.5;
  for (let i = 0; i < BLOBS; i++) {
    const x = p.blobs[i * 3], y = p.blobs[i * 3 + 1] - 0.06, d = Math.hypot(x, y) || 1;
    p.blobVel[i * 2] += (x / d) * strength * 0.5 * (0.6 + 0.4 * Math.sin(i * 2.1 + p.seed));
    p.blobVel[i * 2 + 1] += (y / d) * strength * 0.5 * (0.6 + 0.4 * Math.cos(i * 1.7 + p.seed));
  }
}

export function makeRimTexture() {
  const one = THREE.DataUtils.toHalfFloat(1);
  const tex = new THREE.DataTexture(new Uint16Array(RIM * MAX_PORTALS).fill(one), RIM, MAX_PORTALS, THREE.RedFormat, THREE.HalfFloatType);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}
// Writes one portal's row; the caller sets tex.needsUpdate once a frame, and only if a row was written.
export function writeRim(tex, row, rim) {
  const data = tex.image.data;
  for (let i = 0; i < RIM; i++) data[row * RIM + i] = THREE.DataUtils.toHalfFloat(rim[i]);
}

const FS = `
  #define TAU 6.28318530718
  uniform sampler2D rimTex, view, cardMap;
  uniform vec4 blobs[6];
  uniform vec3 deep, hot;
  uniform vec2 res, cen;
  uniform float row, ext, energy, clock, edge, braid, linked, hasCard, SW, SH, M, U, dim, live, hover, soft;
  varying vec2 vUv;
  const vec2 HALF = vec2(${HALF.x.toFixed(3)}, ${HALF.y.toFixed(3)});
  const float REACH = ${REACH.toFixed(3)};
  const float BLOB_SPAN = ${BLOB_SPAN.toFixed(5)};

  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return -1.0 + 2.0 * fract((p.xxy + p.yxx) * p.zyx);
  }
  float gnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    #define G(o) dot(hash33(i + o), f - o)
    float n = mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
                  mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
    #undef G
    return n * 1.7;
  }
  float fbm(vec3 p, int oct) { float s = 0.0, a = 1.0; for (int i = 0; i < 4; i++) { if (i >= oct) break; s += a * gnoise(p); p *= 2.0; a *= 0.5; } return s; }
  float hash(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
  vec3 palette(float h) { return 0.5 + 0.5 * cos((vec3(h) + vec3(0.0, 0.33, 0.67)) * TAU); }

  float rimAt(vec2 qq) { return texture2D(rimTex, vec2(atan(qq.y, qq.x) / TAU + 0.5, row)).r; }
  float outlineDistance(vec2 qq, float size) {
    vec2 m = qq * HALF;
    float f = 0.0;
    for (int k = 0; k < 6; k++) { vec2 d = m - blobs[k].xy; f += blobs[k].z * blobs[k].z / (dot(d, d) + 4e-4); }
    return (1.0 / sqrt(f) / rimAt(qq) - 1.0) * BLOB_SPAN * size;
  }

  vec3 swirlCol; vec2 suv;
  vec3 beyond(vec2 off) { return mix(swirlCol, texture2D(view, suv + off).rgb, linked); }

  void main() {
    vec3 card = vec3(0.0);
    vec2 q;
    if (hasCard > 0.5) {
      vec2 iuv = (vUv * vec2(SW, SH) - M) / vec2(SW - 2.0 * M, SH - 2.0 * M);
      card = pow(vec3(0.957, 0.937, 0.902), vec3(2.2));
      if (live > 0.5) card = mix(card, pow(vec3(1.0, 0.62, 0.32), vec3(2.2)), 0.75 + 0.2 * sin(clock * 2.2));
      if (gl_FrontFacing && all(greaterThanEqual(iuv, vec2(0.0))) && all(lessThanEqual(iuv, vec2(1.0)))) card = texture2D(cardMap, iuv).rgb;
      if (!gl_FrontFacing) card = pow(vec3(0.88, 0.85, 0.80), vec3(2.2));
      card *= dim;
      if (live > 0.5) {
        float bx = min(min(vUv.x, 1.0 - vUv.x) * SW, min(vUv.y, 1.0 - vUv.y) * SH);
        card += vec3(1.0, 0.68, 0.40) * (1.0 - smoothstep(0.0, M * 1.4, bx)) * 0.9 * hover;
      }
      if (ext < 0.003 || !gl_FrontFacing) {
        gl_FragColor = vec4(card, 1.0);
        #include <colorspace_fragment>
        return;
      }
      q = (vUv - 0.5) * vec2(SW, SH) / U / (HALF * ext);
    } else {
      q = (vUv - 0.5) * REACH * 2.0;
    }
    float rho = length(q), theta = atan(q.y, q.x);
    float size = sqrt(max(ext, 0.02));
    float dm = outlineDistance(q, size);
    #ifdef DEPTH_ONLY
      if (dm > 0.0) discard;
      gl_FragColor = vec4(0.0);
      return;
    #endif
    if (hasCard < 0.5 && rho > REACH * 0.98) discard;
    // Beyond the reach of this edge's flames, halo or lip there is only the card (or nothing): skip the noise.
    float outerCut = (edge < 1.5 ? 1.2 : edge < 3.5 ? 0.7 : 0.95) * max(energy, 1.0) + 0.1;
    if (dm > outerCut) {
      if (hasCard < 0.5) discard;
      gl_FragColor = vec4(card, 1.0);
      #include <colorspace_fragment>
      return;
    }
    // Deep inside, past every edge's lip, charring and heat shimmer, only the view beyond shows.
    float innerCut = edge < 0.5 ? -0.16 : edge < 1.5 ? -0.32 : edge < 3.5 ? -0.16 : edge < 4.5 ? -0.52 : -0.14;
    if (dm < innerCut && linked > 0.999) {
      gl_FragColor = vec4(texture2D(view, gl_FragCoord.xy / res).rgb, 1.0);
      #include <colorspace_fragment>
      return;
    }
    vec2 p = q * HALF * size;
    vec2 dir = normalize(p + vec2(1e-5, 0.0));
    float t = clock;
    suv = gl_FragCoord.xy / res;
    swirlCol = vec3(0.0);
    if (linked < 0.999) {
      float a = theta + t * 0.45 - rho * 2.4;
      float n = fbm(vec3(cos(a) * rho * 2.2, sin(a) * rho * 2.2, t * 0.2), 3);
      float s = pow(clamp(n * 0.5 + 0.5, 0.0, 1.0), 2.0);
      swirlCol = deep * (s * 0.55 + 0.03) * max(1.25 - rho * 0.6, 0.0) + hot * pow(s, 5.0) * 0.9;
    }
    vec4 o = vec4(0.0);
    if (edge < 0.5) {
      // Ember: the lip burns like paper, flames lick off it, a smouldering crust and a broad warm halo.
      vec2 flow = p * 1.6 - dir * (t * 0.3);
      float n = fbm(vec3(flow, t * 0.15), 3);
      float fray = gnoise(vec3(p * 9.0 - dir * (t * 0.8), t * 0.5));
      float e = dm + n * 0.03 + fray * 0.01;
      float inside = 1.0 - smoothstep(-0.003, 0.003, e);
      float lick = fbm(vec3(vec2(cos(theta), sin(theta)) * 3.0, rho * 3.2 - t * 1.3), 3) * 0.5 + 0.5;
      float reach = lick * lick * 0.6 * (dir.y * 0.5 + 0.75) * energy + 0.05;
      float flame = (1.0 - smoothstep(0.0, reach, e)) * smoothstep(-0.01, 0.01, e);
      float glow = exp(-abs(e) / 0.055) * energy, core = exp(-abs(e) / 0.012);
      float crust = (1.0 - smoothstep(0.04, n * 0.05 + 0.13, e)) * step(0.0, e) * (pow(fray * 0.5 + 0.5, 2.0) * 1.6 + 0.3);
      float halo = exp(-max(e, 0.0) / 0.32) * step(0.0, e) * 0.5 * energy * soft;
      float charred = smoothstep(-0.07, -0.004, e) * inside;
      vec3 fire = mix(deep, hot, clamp(glow + core, 0.0, 1.0));
      vec3 light = fire * (glow * 3.5 + core * 5.0 + halo + flame * 2.2) + mix(deep, hot, crust * 0.4) * (crust * 2.2 * energy);
      float sparks = pow(fray * 0.5 + 0.5, 8.0) * smoothstep(0.0, 0.04, e) * (1.0 - smoothstep(0.06, 0.5, e)) * 8.0;
      vec3 ash = beyond(vec2(0.0)) * (1.0 - charred * 0.95) + deep * (charred * charred * 0.6);
      o = vec4(ash * inside + light + hot * sparks, inside + (1.0 - inside) * min(halo * 0.2 + flame * 0.2 + crust * 0.6, 1.0));
    } else if (edge < 1.5) {
      // Plasma: long tongues of flame running outward, a blazing core, arcs crackling, the view wavering in the heat.
      vec2 ring = vec2(cos(theta), sin(theta));
      float n = fbm(vec3(ring * 2.3, rho * 2.4 - t * 1.9), 4);
      float tongue = clamp(n * 0.5 + 0.5, 0.0, 1.0);
      float reach = tongue * tongue * 1.05 * energy + 0.08;
      float flame = (1.0 - smoothstep(0.0, reach, dm)) * smoothstep(-0.02, 0.0, dm);
      float core = exp(-abs(dm) / 0.03) + exp(-abs(dm - 0.03) / 0.06) * 0.5;
      float crackle = abs(gnoise(vec3(p * 6.0, t * 2.6)));
      float arc = (1.0 - smoothstep(0.0, 0.03, crackle)) * (1.0 - smoothstep(0.0, 0.7, dm)) * step(0.0, dm);
      float inside = 1.0 - smoothstep(-0.002, 0.002, dm);
      float heat = gnoise(vec3(p * 9.0, t * 2.2)) * smoothstep(-0.3, 0.0, dm) * inside * 0.01;
      vec3 light = mix(deep, hot, clamp(core + flame * flame * 0.5, 0.0, 1.0)) * (flame * 3.0 + core * 4.5 + arc * 4.0) * energy;
      o = vec4(beyond(vec2(heat, -heat * 0.7)) * inside + light, inside + (1.0 - inside) * min(flame * 0.3 + core * 0.3, 1.0));
    } else if (edge < 3.5) {
      // Pixels: the edge broken into glowing blocks flickering on a fast tick.
      float cell = 0.06;
      vec2 index = floor(p / cell);
      vec2 centre = (index + 0.5) * cell;
      vec2 cq = centre / (HALF * size);
      float cdm = outlineDistance(cq, size);
      float tick = floor(t * 9.0);
      float h = hash(index + vec2(tick * 17.3, tick * 3.1)), h2 = hash(index);
      float scatter = smoothstep(0.05, 0.55, cdm);
      float solid = step(cdm, 0.1) * step(0.12, h);
      float on = max(solid, step(scatter, h * 0.96)) * step(0.0, cdm);
      float band = smoothstep(-0.07, 0.0, cdm) * step(cdm, 0.0);
      float hole = step(h, band * 0.45);
      float inside = step(dm, 0.0) * max(step(cdm, 0.0), step(dm, -0.08)) * (1.0 - hole);
      vec2 f = fract(p / cell);
      float bevel = smoothstep(0.0, 0.12, f.x) * smoothstep(0.0, 0.12, 1.0 - f.x) * smoothstep(0.0, 0.12, f.y) * smoothstep(0.0, 0.12, 1.0 - f.y);
      vec3 block = mix(deep, hot, h2) * (h * 2.4 + 0.8) * mix(0.4, 1.0, bevel) * energy;
      vec2 jump = (vec2(hash(index + 7.0), hash(index + 13.0)) - 0.5) * 0.015 * band * step(0.6, hash(index + tick));
      vec3 seen = beyond(jump) + deep * (band * step(0.85, h) * 0.8);
      o = vec4(seen * inside + block * on * (1.0 - inside), inside + on * (1.0 - inside) * 0.92);
    } else if (edge < 4.5) {
      // Mercury: a lip of liquid chrome riding the rim, mirroring the view, with a thin-film sheen.
      float ripple = sin(theta * 7.0 + t * 2.1) * 0.014 + sin(theta * 12.0 - t * 3.3) * 0.007 + sin(theta * 3.0 + t * 0.7) * 0.012;
      float swell = fbm(vec3(cos(theta) * 1.6, sin(theta) * 1.6, t * 0.35), 3);
      float width = swell * 0.07 + 0.2;
      float d = dm + ripple * 1.4;
      float x = (d - width * 0.38) / width;
      float tube = 1.0 - smoothstep(0.85, 1.0, abs(x));
      float lift = sqrt(max(1.0 - x * x, 0.0));
      vec3 nrm = normalize(vec3(dir * x, lift + 0.05));
      float spec = pow(max(dot(nrm, normalize(vec3(-0.4, 0.7, 0.6))), 0.0), 60.0) * 4.0 + pow(max(dot(nrm, normalize(vec3(0.5, -0.35, 0.8))), 0.0), 16.0) * 0.7;
      vec3 mirrored = beyond(dir * (x * -0.09));
      float grey = dot(mirrored, vec3(0.3, 0.59, 0.11));
      vec3 chrome = mix(vec3(grey), mirrored, 0.35) * 1.25 + deep * 0.12;
      vec3 sheen = palette(x * 0.9 + theta * 0.08 + t * 0.05);
      float fresnel = pow(abs(x), 2.5);
      vec3 lip = (mix(chrome, chrome * sheen * 1.8, fresnel * 0.45 + 0.12) + hot * spec) * (energy * 0.3 + 0.7);
      float inner = 1.0 - smoothstep(-0.002, 0.002, d);
      float glow = exp(-max(d - width * 1.38, 0.0) / 0.12) * step(width * 1.38, d) * 0.5;
      vec2 bend = dir * (smoothstep(-0.5, width * -0.5, d) * -0.03);
      vec3 seen = beyond(bend) * inner;
      o = vec4(mix(seen, lip, tube) + deep * glow, max(inner, tube));
    } else {
      // Singularity: a hot accretion ring spirals into the rim, brighter on the side swinging toward you.
      float band = (1.0 - smoothstep(0.0, 0.55, dm)) * smoothstep(-0.02, 0.0, dm);
      float swirlAngle = theta - t * 1.2 + dm * 9.0;
      float streak = fbm(vec3(cos(swirlAngle) * 3.0, sin(swirlAngle) * 3.0, dm * 13.0), 3) * 0.5 + 0.5;
      float doppler = dir.x * 0.6 + 1.0;
      float disc = band * (streak * streak * 2.5 + 0.3) * doppler * energy;
      float horizon = smoothstep(-0.07, -0.005, dm) * step(dm, 0.0) * 0.85;
      float photon = exp(-abs(dm - 0.01) / 0.014) * 2.2;
      float inside = 1.0 - smoothstep(-0.002, 0.002, dm);
      float fade = 1.0 - smoothstep(0.5, 0.85, dm);
      vec3 light = mix(deep, hot, streak * band) * (disc * 3.0 + photon);
      vec3 seen = beyond(vec2(0.0)) * (1.0 - horizon);
      o = vec4(seen * inside + light, max(inside, band * fade * 0.35));
    }
    // Shared by every edge: two threads braiding round the outline with beads of light, and a shadowed lip inside.
    float offA = sin(theta * 5.0 - t * 1.7 + sin(theta * 2.0 + t * 0.6) * 1.5) * 0.02;
    float offB = sin(theta * 7.0 + t * 2.3 + 1.3) * 0.016;
    float thread = exp(-abs(dm - offA) / 0.003) + exp(-abs(dm + offB) / 0.003);
    float bead = pow(sin(theta * 3.0 - t * 2.6) * 0.5 + 0.5, 10.0) + pow(sin(theta * 4.0 + t * 1.9 + 2.0) * 0.5 + 0.5, 14.0);
    float lipShade = smoothstep(-0.1, 0.0, dm) * step(dm, 0.0) * 0.35 * braid;
    vec3 threadLight = mix(deep, hot, clamp(bead, 0.0, 1.0)) * (thread * (bead * 3.0 + 0.7)) * braid * energy;
    o = vec4(o.rgb * (1.0 - lipShade) + threadLight, min(o.a + thread * 0.3 * braid, 1.0));
    o *= 1.0 - smoothstep(REACH * 0.82, REACH * 0.98, rho);
    // Roll off hot portal light above a high knee by its brightest channel, preserving hue while letting the
    // selective bloom pass catch the brightest embers, arcs, and beads.
    // Only the edge's light is rolled off; the world seen through the hole passes through as it is.
    float L = max(o.r, max(o.g, o.b));
    vec3 kneed = L > 0.9 ? o.rgb * (0.9 + (L - 0.9) / (1.0 + (L - 0.9) / 0.75)) / L : o.rgb;
    o.rgb = mix(kneed, o.rgb, 1.0 - smoothstep(-0.05, -0.02, dm));
    if (hasCard > 0.5) {
      gl_FragColor = vec4(o.rgb + card * (1.0 - clamp(o.a, 0.0, 1.0)), 1.0);
    } else {
      if (max(o.a, max(o.r, max(o.g, o.b))) < 0.004) discard;
      gl_FragColor = o;
    }
    #include <colorspace_fragment>
  }`;

export function portalMaterial({ rimTex, row, card }) {
  const u = {
    rimTex: { value: rimTex }, view: { value: null }, cardMap: { value: card?.map ?? null },
    blobs: { value: Array.from({ length: BLOBS }, () => new THREE.Vector4()) },
    deep: { value: new THREE.Color() }, hot: { value: new THREE.Color() },
    res: { value: new THREE.Vector2(1, 1) }, cen: { value: new THREE.Vector2(0.5, 0.5) },
    row: { value: (row + 0.5) / MAX_PORTALS }, ext: { value: 0 }, energy: { value: 1 }, clock: { value: 0 }, edge: { value: 0 },
    braid: { value: 1 }, linked: { value: 0 }, hasCard: { value: card ? 1 : 0 },
    SW: { value: card?.SW ?? 1 }, SH: { value: card?.SH ?? 1 }, M: { value: card?.M ?? 0 }, U: { value: card?.U ?? 1 },
    dim: { value: 1 }, live: { value: 0 }, hover: { value: 0 },
    soft: { value: card ? 0.2 : 0.7 },   // wide halo: a hole in a card or across the screen reads better with less of it
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u, fragmentShader: FS, side: card ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    transparent: !card, depthWrite: !!card,
  });
  if (!card) Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  return m;
}
// Depth for the hole alone, under a portal drawn without depth, so depth of field reads it where it is solid and not
// across its glow. It shares the portal's uniforms, so it follows the portal's shape as it breathes.
export function portalDepthMaterial(mat) {
  return new THREE.ShaderMaterial({
    uniforms: mat.uniforms, vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader,
    defines: { DEPTH_ONLY: 1 }, side: mat.side, colorWrite: false,
  });
}
export function writeBlobs(mat, p) {
  const b = mat.uniforms.blobs.value;
  for (let i = 0; i < BLOBS; i++) b[i].set(p.blobs[i * 3], p.blobs[i * 3 + 1], p.blobs[i * 3 + 2], 0);
}
export function setEdge(mat, edge, end, turn = 0) {
  const [deep, hot] = edgeColours(edge, end, turn);
  mat.uniforms.deep.value.copy(deep); mat.uniforms.hot.value.copy(hot);
  mat.uniforms.edge.value = edge; mat.uniforms.braid.value = BRAID[edge] ?? 1;
}

// Bends a camera's near plane onto a plane (Lengyel's oblique frustum, OpenGL depth range, as three's Reflector does),
// so nothing between the camera and the exit portal gets in the way. `normal` points into the part that stays.
const _plane = new THREE.Plane(), _v4 = new THREE.Vector4(), _q4 = new THREE.Vector4();
export function oblique(camera, normal, point) {
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  _plane.setFromNormalAndCoplanarPoint(normal, point).applyMatrix4(camera.matrixWorldInverse);
  if (_plane.constant > -1e-4) return false;    // the camera is not behind the plane
  _v4.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
  const e = camera.projectionMatrix.elements;
  _q4.set((Math.sign(_v4.x) + e[8]) / e[0], (Math.sign(_v4.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  _v4.multiplyScalar(2 / _v4.dot(_q4));
  e[2] = _v4.x; e[6] = _v4.y; e[10] = _v4.z + 1; e[14] = _v4.w;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return true;
}
