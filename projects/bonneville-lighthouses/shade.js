// Shading shared by the ground, the water, the lights and the buildings. Distances are in kilometres.
import * as THREE from "three";

export const EARTH = 6371 / (1 - 0.13); // radius that allows for ordinary refraction, as in the sight lines

export const U = {
  uVE: { value: 5 }, // vertical exaggeration now
  uReal: { value: 0 }, // 0: the relief model on its table, 1: standing in the landscape
  uHour: { value: 12 },
  uDay: { value: 1 },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uMoon: { value: new THREE.Vector3(-0.52, 0.62, 0.58).normalize() },
  uSunCol: { value: new THREE.Color() },
  uZen: { value: new THREE.Color() },
  uHor: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uPlan: { value: new THREE.Vector4(0, 0, 1, 0) }, // the building being visited: its middle (km) and which way it is turned
  uSize: { value: new THREE.Vector4(10, 10, 20, 15) }, // half its length and width, its height and its lamp height, metres
  uHole: { value: new THREE.Vector4(1e9, 1e9, 1e9, 1e9) }, // where finer ground replaces the coarse ground
  uWarm: { value: new THREE.Color("#ffdda6") },
  uWin: { value: 0 },
  uFlood: { value: 0 },
  uWaves: { value: null },
  uDrop: { value: 0 }, // how far the lake has fallen, metres
  uToday: { value: 0 }, // 1: the whole model as it looks from space now
  uNow: { value: 0 }, // 1: photographed ground up close
  uBeams: { value: 1 },
  uUnder: { value: 0 }, // 1: the eye is under the lake
  uSea: { value: new THREE.Color() }, // the light that comes from all around down there
};

export const NOISE = /* glsl */ `
float hs(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + 1.), f.x), f.y); }
float nsf(vec2 p, float k) { return k <= 0. ? .5 : mix(.5, ns(p), k); }
float fbm(vec2 p) { float s = 0., a = .5; for (int k = 0; k < 4; k++) { s += a * ns(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= .5; } return s / .9375; }
float fbmf(vec2 p, float k) { return k <= 0. ? .5 : mix(.5, fbm(p), k); }`;

export const SKY = /* glsl */ `
uniform vec3 uSun, uMoon, uSunCol, uZen, uHor, uGlow, uSea; uniform float uReal, uDay, uUnder;
vec3 skyCol(vec3 d) {
  if (uUnder > .5) return uSea * mix(.30, 2.1, pow(smoothstep(-.6, 1., d.y), 1.6));
  float h = clamp(d.y, 0., 1.), s = max(dot(d, uSun), 0.), t = pow(h, .42);
  vec3 c = mix(uHor, uZen, t);
  c += uGlow * (.55 * pow(s, 5.) * (1. - t) + .5 * pow(s, 60.) * (1. - .7 * t));
  c += uSunCol * (.05 * pow(s, 420.));
  c += vec3(.10, .13, .19) * (1. - uDay) * .22 * pow(max(dot(d, uMoon), 0.), 24.);
  return c;
}
// what the air adds and takes away over a distance, a little more of the blue than the red
vec3 throughAir(vec3 col, vec3 toEye, float km) {
  if (uUnder > .5) return mix(skyCol(-toEye), col, exp(-km * vec3(11.5, 5.6, 4.7))); // far clearer than a real lake, so there is something to see
  vec3 away = -toEye; away.y = max(away.y, .012); vec3 keep = exp(-km * vec3(.0068, .0094, .0142));
  return mix(col, col * keep + skyCol(normalize(vec3(away.x, .035, away.z))) * (1. - keep), uReal);
}`;

// Vertical exaggeration, then the fall of the earth's surface away from the eye.
const PLACE = /* glsl */ `
#include <project_vertex>
{ vec4 w_ = modelMatrix * vec4(transformed, 1.); vec2 a_ = w_.xz - cameraPosition.xz;
  mvPosition.xyz -= (viewMatrix * vec4(0., dot(a_, a_) / ${(2 * EARTH).toFixed(1)} * uReal, 0., 0.)).xyz; gl_Position = projectionMatrix * mvPosition; }`;

export function patch(m, id, { ve = true, edit = () => {} } = {}) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vW; uniform float uVE, uReal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>" + (ve ? "\ntransformed.y *= uVE;" : ""))
      .replace("#include <project_vertex>", PLACE)
      .replace(
        "#include <fog_vertex>",
        `#include <fog_vertex>
#ifdef USE_INSTANCING
vW = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
#else
vW = (modelMatrix * vec4(transformed, 1.)).xyz;
#endif`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vW; uniform float uVE, uHour, uNight, uTime; uniform vec3 uWarm; uniform vec4 uPlan, uSize; uniform vec4 uHole; uniform float uDrop;\n" +
          NOISE +
          SKY,
      )
      .replace(
        "#include <opaque_fragment>",
        "{ vec3 e_ = cameraPosition - vW; float km_ = length(e_); outgoingLight = throughAir(outgoingLight, e_ / km_, km_); }\n#include <opaque_fragment>",
      );
    edit(s);
  };
  m.customProgramCacheKey = () => id + ve;
  return m;
}

// Light on the ground from every lamp. From above it is drawn wide enough to read; up close it shrinks to what a lit building really throws.
export const lampGLSL = (n, reach) => /* glsl */ `
uniform vec4 uLamp[${n}]; uniform float uAim[${n}], uBeams; uniform sampler2D uView;
vec3 lampLight(vec3 p, vec3 n, float wrapN) {
  vec3 sum = vec3(0.); if (uNight < .004) return sum;
  if (uReal < .995 && uBeams > 0.) for (int i = 0; i < ${n}; i++) {
    vec2 d = p.xz - uLamp[i].xz; float r = length(d); if (r > ${reach.toFixed(1)}) continue;
    float az = atan(d.x, -d.y), a = mod(az - uAim[i] + 1.5707963, 3.1415927) - 1.5707963;
    float seen = texture2D(uView, vec2(az / 6.2831853, (float(i) + clamp(r / ${reach.toFixed(1)}, .003, .996)) / float(${n}))).r;
    float core = exp(-a * a / .0016) + .16 * exp(-a * a / .016), fall = 1. / (1. + r * r / 900.) * smoothstep(${reach.toFixed(1)}, ${(reach * 0.72).toFixed(1)}, r);
    float nl = mix(1., clamp(dot(n, normalize(vec3(-d.x, 9., -d.y))) * 1.5 + .12, 0., 1.4), wrapN);
    sum += uBeams * (1. - uReal) * uWarm * (core * fall * seen * nl * 2.6 + .30 * exp(-r * r / 60.) * nl);
  }
  vec2 q = (p.xz - uPlan.xy) * 1000.; vec2 u = vec2(q.x * uPlan.z - q.y * uPlan.w, q.x * uPlan.w + q.y * uPlan.z), o = u - clamp(u, -uSize.xy, uSize.xy); // from the nearest lit wall
  sum += uReal * vec3(1., .70, .40) * .8 * exp(-length(o) / 15.) * clamp(dot(n, normalize(vec3(-o.x * uPlan.z - o.y * uPlan.w, 5., o.x * uPlan.w - o.y * uPlan.z))) * .7 + .3, 0., 1.);
  return sum * uNight;
}`;

// Ground in natural colour: cold, open sagebrush country with bare rock on the steep faces, gravel at the shore.
export const GROUND = /* glsl */ `
float shrub(vec2 p) { vec2 i = floor(p), f = fract(p) - .3 - .4 * vec2(hs(i), hs(i + 17.3)); float r = .16 + .16 * hs(i + 5.7); return smoothstep(r, r * .6, length(f)) * step(.22, hs(i + 9.1)); }
vec3 groundCol(vec2 m, float elev, float rel, float steep, float rock, float px, out float bump) {
  float a = fbmf(m / 210., smoothstep(260., 50., px)), b = fbmf(m / 31. + 9., smoothstep(38., 7., px)), c = nsf(m / 6.3, smoothstep(7., 1.8, px)), d = nsf(m / 1.15, smoothstep(1.4, .3, px)), e = nsf(m / .21, smoothstep(.3, .06, px));
  vec3 soil = mix(vec3(.225, .175, .117), vec3(.292, .234, .162), a), brush = mix(vec3(.098, .102, .060), vec3(.142, .134, .078), b);
  float cover = (.35 + .65 * smoothstep(.34, .62, b * .6 + a * .25 + c * .22)) * (1. - smoothstep(.5, .95, steep));
  float ck = smoothstep(1.7, .45, px), clump = ck <= 0. ? .5 : mix(.5, max(shrub(m / 1.9), shrub(mat2(.8, .6, -.6, .8) * m / 2.7 + 31.)), ck), grit = nsf(m / .07, smoothstep(.10, .02, px));
  vec3 g = mix(soil, brush, cover * (.30 + .70 * clump)); g *= .70 + .26 * d + .22 * e + .14 * grit; g = mix(g, vec3(.36, .33, .29) * (.7 + .5 * e), .55 * smoothstep(.70, .80, px > .4 ? 0. : ns(m / .33 + 80.) * smoothstep(.4, .08, px))); // scattered gravel
  float bed = ns(vec2(dot(m, vec2(.8, .6)) / 34., elev / 2.1 + c)), r = smoothstep(.25, .75, rock + (c - .5) * .5 + (d - .5) * .45);
  vec3 stone = mix(vec3(.155, .136, .115), vec3(.275, .245, .207), .55 * bed + .45 * d) * (.80 + .26 * e);
  g = mix(g, stone, r);
  if (elev > 2000.) { float high = smoothstep(2150., 2500., elev + 260. * (b - .5)) * (1. - smoothstep(2850., 3050., elev)) * smoothstep(.40, .62, fbmf(m / 640. + 3., smoothstep(700., 160., px)));
  g = mix(g, vec3(.075, .098, .062), high * .8);
  g = mix(g, vec3(.80, .84, .90), smoothstep(2780., 3080., elev + 340. * (b - .5)) * (1. - smoothstep(.75, 1.25, steep))); }
  float beach = smoothstep(3.6, .8, rel + 1.2 * (c - .5)) * (1. - .6 * r); g = mix(g, vec3(.375, .335, .265) * (.82 + .30 * d), beach * .85);
  g *= mix(1., .62, smoothstep(.35, .02, rel) * step(-3., rel)); // wet stone at the waterline
  bump = (c - .5) * .5 * smoothstep(5., 1.5, px) + (d - .5) * .30 * (1. + r) + (e - .5) * .085 + (grit - .5) * .02 + clump * cover * .10 * smoothstep(1.4, .35, px);
  return g;
}`;

// The lake at life size: wind waves from a tiling normal map at three scales, sky reflection, shallows you can see into.
export const LAKE = /* glsl */ `
uniform sampler2D uWaves;
vec4 lakeReal(vec3 p, vec2 m, float deep) {
  vec3 V = cameraPosition - p; float km = length(V); V /= km; float t = uTime;
  float px = length(fwidth(m)); mat2 r1 = mat2(.829, .559, -.559, .829), r2 = mat2(.309, -.951, .951, .309); // each scale is turned and fades before its repeat can show
  vec2 w = (texture2D(uWaves, r1 * m / 211. + t * vec2(.0042, .0025)).xy - .5) * .15 * smoothstep(9., 1.5, px) + (texture2D(uWaves, r2 * m / 61. + t * vec2(-.011, .008)).xy - .5) * .36 * smoothstep(3.2, .5, px)
         + (texture2D(uWaves, m / 17.3 + t * vec2(.026, .020)).xy - .5) * .50 * smoothstep(1., .15, px) + (texture2D(uWaves, r1 * m / 5.1 + t * vec2(.06, -.05)).xy - .5) * .34 * smoothstep(.3, .04, px);
  w += (vec2(fbm(m / 1900. + t * .002), fbm(m / 1900. + 40.)) - .5) * .022 * smoothstep(1., 6., px);
  float gust = .55 + .75 * fbm(m / vec2(900., 420.) + t * .004); w *= gust;
  vec3 N = normalize(vec3(w.x, 1., w.y)); float nv = max(dot(N, V), .015), F = .02 + .98 * pow(1. - nv, 5.);
  F *= mix(1., .74, smoothstep(.2, 5., km)); // far waves tilt toward you, so distant water mirrors a higher sky
  vec3 R = reflect(-V, N); R.y = abs(R.y) + .05 + .10 * smoothstep(.1, 6., km); vec3 sky = skyCol(normalize(R));
  vec3 key = mix(uMoon, uSun, step(.002, uDay)), H = normalize(key + V); float rough = mix(420., 60., smoothstep(.1, 12., km)), nh = max(dot(N, H), 0.);
  vec3 lum = mix(vec3(.10, .125, .17), uSunCol, uDay); float glint = pow(nh, rough) * (rough + 2.) * .022 * smoothstep(-.01, .06, key.y);
  vec3 body = mix(vec3(.030, .118, .120), vec3(.0065, .036, .066), smoothstep(1., 26., deep)); vec3 amb = (uZen * .75 + uHor * .5) + uSunCol * max(key.y, 0.) * .16 * uDay;
  vec3 col = mix(body * amb * 1.15, sky, F) + lum * glint * (.12 + F) * 1.6;
  float a = max(1. - exp(-max(deep, 0.) / 2.3), F);
  float foam = deep > .6 || px > 2.5 ? 0. : smoothstep(.62, .86, ns(m / 1.7 + vec2(t * .25, -t * .1)) * .55 + ns(m / .45 - t * .2) * .3 + .32 * sin(deep * 9. - t * 1.1)) * smoothstep(.55, .06, deep) * smoothstep(2.5, .4, px);
  col = mix(col, (amb * .5 + uSunCol * .12 * uDay) * .9, foam * .6); a = max(a, foam * .7) * smoothstep(-.02, .10, deep);
  return vec4(col, a);
}`;

// A square of open-water waves that tiles without a seam: whole numbers of crests across it, running mostly downwind.
export function waveTile(n = 256) {
  const rnd = (
      (s) => () =>
        (s = (s * 16807) % 2147483647) / 2147483647
    )(77),
    W = [];
  while (W.length < 80) {
    const k = 1 + Math.floor(Math.pow(rnd(), 1.2) * 30),
      a = 0.5 + (rnd() + rnd() + rnd() - 1.5) * 1.5,
      x = Math.round(k * Math.cos(a)),
      y = Math.round(k * Math.sin(a)),
      l = Math.hypot(x, y);
    if (l) W.push([x, y, rnd() * 6.283, Math.pow(l, -0.3) / l]);
  }
  const d = new Uint8Array(n * n * 4),
    gx = new Float32Array(n * n),
    gy = new Float32Array(n * n);
  let top = 0;
  for (let j = 0, q = 0; j < n; j++)
    for (let i = 0; i < n; i++, q++) {
      for (const [x, y, p, h] of W) {
        const c = Math.cos(((x * i + y * j) / n) * 6.2831853 + p) * h;
        gx[q] += x * c;
        gy[q] += y * c;
      }
      top = Math.max(top, Math.abs(gx[q]), Math.abs(gy[q]));
    }
  for (let q = 0; q < n * n; q++) {
    d[4 * q] = 127.5 + (gx[q] / top) * 127;
    d[4 * q + 1] = 127.5 + (gy[q] / top) * 127;
    d[4 * q + 2] = d[4 * q + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 16;
  t.needsUpdate = true;
  return t;
}

// ---- masonry ----
// Joints, blocks, boards and slates are drawn here from the material's name, in the building's own metres, so walls stay
// sharp up close and settle to an even tone far away. kind 0: coursed blocks or brick, 1: random fieldstone, 2: lapped
// boards, slates or shingles, 3: plain. size: length, height, joint, unevenness. look: spread of tone, relief, speckle.
const PATTERN = {
  quartz: { kind: 0, size: [1.15, 0.5, 0.012, 0.3], look: [0.06, 0.006, 1], lo: "#f4efe8", hi: "#fbfdff", joint: "#b9b5ad" },
  quartz_trim: { kind: 3, size: [1.4, 0.6, 0.01, 0.2], look: [0.02, 0.002, 1] },
  oolite: { kind: 0, size: [0.95, 0.37, 0.008, 0.4], look: [0.07, 0.005, 0.2], lo: "#eddcb6", hi: "#fffefa", joint: "#c4b48f" },
  oolite_trim: { kind: 0, size: [1.3, 0.7, 0.006, 0.3], look: [0.03, 0.003, 0.2], lo: "#fbf0d6", hi: "#ffffff", joint: "#cfc2a2" },
  logan: { kind: 0, size: [0.62, 0.17, 0.012, 0.7], look: [0.2, 0.012, 0.3], lo: "#cdaea2", hi: "#e8edf0", joint: "#b9ab93" },
  logan_dress: { kind: 0, size: [0.55, 0.24, 0.01, 0.4], look: [0.1, 0.009, 0.3], lo: "#e4dcd6", hi: "#eef4fb", joint: "#b9ab93" },
  rubble: { kind: 1, size: [1.0, 0.62, 0.022, 0.3], look: [0.3, 0.018, 0.4], lo: "#e6ab8e", hi: "#d9e2e8", joint: "#c2b49c" },
  footing: { kind: 1, size: [1.5, 0.9, 0.022, 0.3], look: [0.13, 0.018, 0.4], lo: "#efe2d2", hi: "#eef3f8", joint: "#b9b0a2" },
  provobrick: { kind: 0, size: [0.215, 0.0715, 0.009, 0.06], look: [0.12, 0.004, 0], lo: "#e6b9a8", hi: "#fff5ea", joint: "#cfb79e" },
  provobrick_plain: { kind: 0, size: [0.215, 0.0715, 0.009, 0.06], look: [0.1, 0.004, 0], lo: "#ecc0ae", hi: "#fbeadb", joint: "#cfb79e" },
  redbrick: { kind: 0, size: [0.21, 0.07, 0.009, 0.06], look: [0.12, 0.004, 0], lo: "#dcab9f", hi: "#ffece2", joint: "#c9b3a2" },
  wardbrick: { kind: 0, size: [0.2, 0.067, 0.01, 0.06], look: [0.16, 0.004, 0], lo: "#d6b0a2", hi: "#fff0e6", joint: "#c4b8ac" },
  clap: { kind: 2, size: [3.7, 0.19, 0.006, 0.8], look: [0.018, 0.013, 0], lo: "#ffffff", hi: "#ffffff", joint: "#a5a29a" },
  greyslate: { kind: 2, size: [0.28, 0.19, 0.006, 0.12], look: [0.09, 0.008, 0], lo: "#e9ecf0", hi: "#ffffff", joint: "#8b8f94" },
  darkslate: { kind: 2, size: [0.28, 0.19, 0.006, 0.12], look: [0.1, 0.008, 0], lo: "#e6ebf2", hi: "#ffffff", joint: "#777b80" },
  shake: { kind: 2, size: [0.14, 0.19, 0.008, 0.8], look: [0.2, 0.016, 0], lo: "#f0dcc4", hi: "#eef0f2", joint: "#6a5f54" },
  roofing: { kind: 2, size: [0.32, 0.14, 0.005, 0.1], look: [0.08, 0.004, 0], lo: "#f4f0ea", hi: "#ffffff", joint: "#8c8881" },
  paving: { kind: 0, size: [1.3, 1.1, 0.012, 0.2], look: [0.06, 0.004, 0.2], lo: "#f4ecdf", hi: "#ffffff", joint: "#8f897f" },
};
const MASONRY = /* glsl */ `
uniform vec4 sSize; uniform vec3 sLook, sLo, sHi, sJoint; float sBump = 0.;
vec4 coursed(vec2 q) { // what stone this is, how far to its nearest joint, and where on it
  float row = floor(q.y / sSize.y), x = q.x / sSize.x + .5 * mod(row, 2.) + sSize.w * 1.7 * hs(vec2(row, 7.3)), c = floor(x);
  float b0 = c + sSize.w * .8 * (hs(vec2(c, row)) - .5), b1 = c + 1. + sSize.w * .8 * (hs(vec2(c + 1., row)) - .5);
  if (x < b0) { c -= 1.; b1 = b0; b0 = c + sSize.w * .8 * (hs(vec2(c, row)) - .5); } else if (x > b1) { c += 1.; b0 = b1; b1 = c + 1. + sSize.w * .8 * (hs(vec2(c + 1., row)) - .5); }
  float f = q.y / sSize.y - row; return vec4(hs(vec2(c + .5, row + 3.7)), min(x - b0, b1 - x) * sSize.x, min(f, 1. - f) * sSize.y, f);
}
vec4 fieldstone(vec2 q) { // each patch of wall is split two or three times into squared stones
  q += .05 * (vec2(ns(q * 2.6), ns(q * 2.6 + 9.)) - .5); float row = floor(q.y / sSize.y); q.x += row * .43 * sSize.x + hs(vec2(row, 2.)) * .7;
  vec2 c = floor(q / sSize.xy), f = q - c * sSize.xy, lo = vec2(0.), hi = sSize.xy; float id = hs(c + 11.);
  for (int k = 0; k < 4; k++) {
    if (k > 1 && hs(vec2(id * 97., float(k))) < .38) break; vec2 w = hi - lo; float s = mix(.32, .68, hs(vec2(id * 53., float(k) + 5.)));
    if (w.x > w.y * 1.15) { float m = lo.x + w.x * s; if (f.x < m) { hi.x = m; id = hs(vec2(id * 31., 1.)); } else { lo.x = m; id = hs(vec2(id * 31., 2.)); } }
    else { float m = lo.y + w.y * s; if (f.y < m) { hi.y = m; id = hs(vec2(id * 31., 3.)); } else { lo.y = m; id = hs(vec2(id * 31., 4.)); } }
  }
  vec2 d = min(f - lo, hi - f); return vec4(id, d.x, d.y, .5);
}
vec3 masonry(vec3 p, vec3 n) {
  bool level = abs(n.y) > .92; vec3 t = level ? vec3(1., 0., 0.) : normalize(vec3(-n.z, 0., n.x));
  vec2 q = level ? p.xz : vec2(dot(p, t), p.y / sqrt(max(1. - n.y * n.y, .05))); float px = max(length(fwidth(q)) * .6, .0004); vec3 c = vec3(1.);
#if STONE != 3
  if (!level || PAVED) {
  #if STONE == 1
    vec4 s = fieldstone(q);
  #else
    vec4 s = coursed(q);
  #endif
    float each = smoothstep(.75, .22, px / sSize.y), J = sSize.z, w = max(J, px * 1.6);
    c = mix(mix(sLo, sHi, .5), mix(sLo, sHi, smoothstep(.12, .88, hs(vec2(s.x * 71., 4.)))), each) * (1. + sLook.x * (s.x * 2. - 1.) * each);
    float cover = clamp(J / sSize.y + J / sSize.x, 0., 1.);
  #if STONE == 2
    float butt = (1. - s.w) * sSize.y, side = J / w * (1. - smoothstep(.3 * w, .8 * w, s.y)) * .55, L = max(J * 2.4, px * 3.), under_ = J * 2.4 / L * max(1. - smoothstep(.35, 1.1, butt / L), .6 - .6 * smoothstep(0., px * 1.8, s.w * sSize.y));
    float line = mix(cover, max(side, under_), each); c *= mix(1., .90 + .12 * (1. - s.w), each * smoothstep(.08, .02, px)); sBump = (1. - s.w) * smoothstep(0., px * 3.5, s.w * sSize.y) * sLook.y * smoothstep(.05, .012, px);
  #else
    float line = mix(cover, J / w * (1. - smoothstep(.3 * w, .8 * w, min(s.y, s.z))), each);
    sBump = smoothstep(J * .3, max(J * 1.4, px * 2.), min(s.y, s.z)) * (1. + .35 * s.x) * sLook.y * smoothstep(J * 3., J * .7, px);
    sBump += (ns(q * 9. + s.x * 40.) - .5) * sLook.y * .8 * smoothstep(.04, .01, px);
  #endif
    c = mix(c, sJoint, line);
  }
#endif
  float fleck = smoothstep(.006, .0015, px); if (sLook.z > 0. && fleck > 0.) { float a = ns(q * 210.), b = ns(q * 330. + 7.); c *= 1. + fleck * sLook.z * (.10 * smoothstep(.6, .8, b) - .26 * smoothstep(.68, .84, a)); }
  sBump += (ns(q * 60.) - .5) * .0009 * (.4 + sLook.z) * smoothstep(.014, .003, px);
  return c;
}`;
const ONE = new THREE.Color(1, 1, 1);
export const stoneKind = (name) => (PATTERN[name]?.kind ?? 3) + (name === "paving" ? "p" : ""); // materials of one kind share a program
export function dressStone(s, name, metres = 1000) {
  const p = PATTERN[name] ?? { kind: 3, size: [1, 1, 0.01, 0], look: [0, 0.001, 0] },
    c = (h) => (h ? new THREE.Color().setStyle(h, THREE.LinearSRGBColorSpace) : ONE);
  Object.assign(s.uniforms, {
    sSize: { value: new THREE.Vector4(...p.size) },
    sLook: { value: new THREE.Vector3(...p.look) },
    sLo: { value: c(p.lo) },
    sHi: { value: c(p.hi) },
    sJoint: { value: c(p.joint) },
  });
  s.vertexShader = s.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vO, vON;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvO = position; vON = normal;");
  s.fragmentShader = s.fragmentShader
    .replace(
      "void main() {",
      `#define STONE ${p.kind}\n#define PAVED ${name === "paving"}\nvarying vec3 vO, vON;\n${MASONRY}\nvoid main() {`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      { vec3 on_ = normalize(vON); diffuseColor.rgb *= masonry(vO, on_); bool up_ = abs(on_.y) > .7; vec2 w_ = up_ ? vO.xz : vec2(vO.x * abs(on_.z) + vO.z * abs(on_.x), vO.y);
        float mott = fbm(w_ * .35), fine = fbm(w_ * 1.7 + 5.), run = ns(vec2(w_.x * 2.3, w_.y * .13)) * (up_ ? 0. : 1.);
        diffuseColor.rgb *= (.93 + .07 * mott + .05 * fine) * (1. - .08 * smoothstep(.55, .95, run)) * mix(.80, 1., smoothstep(-.3, 1.6, vO.y + 1.2 * (mott - .5))); }`,
    )
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      { vec3 sx = dFdx(-vViewPosition) * ${metres.toFixed(1)}, sy = dFdy(-vViewPosition) * ${metres.toFixed(1)}, r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
        vec3 gr = sign(dt) * (dFdx(sBump) * r1 + dFdy(sBump) * r2); normal = normalize(abs(dt) * normal - clamp(gr, -abs(dt) * 1.2, abs(dt) * 1.2)); }`,
    );
}
