// The doors between the West and the days. A door opens in the land the way a hollow shows on a topographic map: an
// uneven oval with contour lines around it, every fifth one heavier. While its day is still loading, the contours run
// on across the inside.
// The idea of stepping through a door into another map came from Adam Chernick's Codevember 2026
// (github.com/acher249/codevember-2026).
import * as THREE from 'three';

export const HALF = new THREE.Vector2(0.66, 1.08);   // the oval's half width and height at size 1, in portal units
export const REACH = 2;                              // how far from the middle the contours can run, in ovals
export const CARRY_SCALE = 0.62;

export const makePortal = (seed = 0) => ({ scale: 0, scaleVel: 0, scaleGoal: 0, size: 1, sizeGoal: 1, energy: 1, energyGoal: 1, flow: 0, seed });
export const extent = (p) => p.size * p.scale;

// One step: the opening on a spring that settles with a slight overshoot, then the size, and the contours moving outward.
export function stepPortal(p, dt) {
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;   // short steps, so that a slow frame cannot throw the spring
  for (let i = 0; i < n; i++) {
    p.scaleVel += ((p.scaleGoal - p.scale) * 90 - p.scaleVel * (p.scaleGoal ? 13 : 19)) * h;
    p.scale = Math.max(0, p.scale + p.scaleVel * h);
  }
  if (p.scaleGoal === 0 && p.scale < 0.002) { p.scale = 0; p.scaleVel = 0; }
  p.size += (p.sizeGoal - p.size) * (1 - Math.exp(-dt * 9));
  p.energy += (p.energyGoal - p.energy) * (1 - Math.exp(-dt * 6));
  p.flow += dt * (0.25 + 5 * Math.max(0, p.energy - 1));
}

const FS = `
  uniform sampler2D view, cardMap;
  uniform vec2 res;
  uniform float ext, energy, clock, flow, seed, linked, hasCard, SW, SH, M, U, dim, live, hover;
  varying vec2 vUv;
  const vec2 HALF = vec2(${HALF.x.toFixed(3)}, ${HALF.y.toFixed(3)});
  const float REACH = ${REACH.toFixed(3)};
  const float INTERVAL = 0.085;
  const vec3 LINE = vec3(1.0, 0.57, 0.32);    // #ffc79a, the color of a live day
  const vec3 NIGHT = vec3(0.004, 0.006, 0.013);

  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  // The height of the land around the door: 0 on the rim, more outside, less inside.
  float height(vec2 q) {
    float a = atan(q.y, q.x);
    float rim = 1.0 + 0.045 * sin(2.0 * a + seed + clock * 0.21) + 0.032 * sin(3.0 * a - seed * 1.7 - clock * 0.17) + 0.018 * sin(5.0 * a + seed * 2.3 + clock * 0.13);
    float h = (length(q) / rim - 1.0) * max(1.0, sqrt(ext));
    return h + (noise(q * 2.4 + seed * 3.1) - 0.5) * 0.42 * smoothstep(0.0, 0.5, abs(h));
  }

  void main() {
    vec3 card = vec3(0.0);
    vec2 q = (vUv - 0.5) * REACH * 2.0;
    if (hasCard > 0.5) q = (vUv - 0.5) * vec2(SW, SH) / U / (HALF * max(ext, 0.003));
    float h = height(q), px = max(fwidth(h), 1e-5);   // before any branch, where derivatives hold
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
    }
    #ifdef DEPTH_ONLY
      if (h > 0.0) discard;
      gl_FragColor = vec4(0.0);
      return;
    #endif

    // contour lines a set number of pixels wide, thinned out where they would run together
    float f = h / INTERVAL - flow, n = floor(f + 0.5), w = px / INTERVAL;
    float index = 1.0 - step(0.5, mod(n, 5.0));
    float contour = (1.0 - smoothstep(0.0, 1.0, abs(f - n) / w - mix(0.35, 1.0, index))) * mix(0.55, 1.0, index) * (1.0 - smoothstep(0.25, 0.5, w));
    float inside = clamp(0.5 - h / px, 0.0, 1.0);
    float rim = 1.0 - smoothstep(1.2, 2.6, abs(h) / px), glow = exp(-abs(h) / 0.035) * 0.35 * energy;

    float outer = 1.0 - smoothstep(0.0, 0.55 * energy, max(h, 0.0));
    outer *= 1.0 - smoothstep(REACH * 0.8, REACH * 0.98, length(q) * step(hasCard, 0.5));
    float shade = outer * outer * 0.62;
    vec3 around = mix(NIGHT * shade, LINE * 1.15, contour * outer);
    float cover = max(shade, contour * outer);

    float lip = 1.0 - smoothstep(0.0, 0.3, -h);
    vec3 beyond = texture2D(view, gl_FragCoord.xy / res).rgb * (1.0 - 0.45 * lip * lip) + LINE * contour * lip * 0.3;
    vec3 waiting = NIGHT * 2.0 + LINE * contour * 0.4;
    vec3 within = mix(waiting, beyond, linked);

    vec4 o = vec4(mix(around, within, inside) + LINE * (rim * 1.5 + glow), max(mix(cover, 1.0, inside), rim));
    if (hasCard > 0.5) o = vec4(o.rgb + card * (1.0 - o.a), 1.0);
    else if (max(o.a, o.r) < 0.004) discard;
    gl_FragColor = o;
    #include <colorspace_fragment>
  }`;

export function portalMaterial({ seed = 0, card } = {}) {
  const u = {
    view: { value: null }, cardMap: { value: card?.map ?? null }, res: { value: new THREE.Vector2(1, 1) },
    ext: { value: 0 }, energy: { value: 1 }, clock: { value: 0 }, flow: { value: 0 }, seed: { value: seed }, linked: { value: 0 },
    hasCard: { value: card ? 1 : 0 }, SW: { value: card?.SW ?? 1 }, SH: { value: card?.SH ?? 1 }, M: { value: card?.M ?? 0 }, U: { value: card?.U ?? 1 },
    dim: { value: 1 }, live: { value: 0 }, hover: { value: 0 },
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
// across its contours. It shares the portal's uniforms, so it follows the portal's shape as it opens.
export function portalDepthMaterial(mat) {
  return new THREE.ShaderMaterial({
    uniforms: mat.uniforms, vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader,
    defines: { DEPTH_ONLY: 1 }, side: mat.side, colorWrite: false,
  });
}
// Writes a portal's state to its material; the caller sets the size of the view once a frame.
export function dressPortal(mat, p, time) {
  const u = mat.uniforms;
  u.ext.value = extent(p); u.energy.value = p.energy; u.flow.value = p.flow; u.clock.value = time;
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
