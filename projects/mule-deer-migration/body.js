// The mule deer's body and hairs, built in code after a photo of a doe. This takes seconds, so deer.js runs this file in a worker.
// Metres; x forward, y up, z to the side; hooves at y = 0. Proportions measured from a side-on photograph.
import * as THREE from "../30-day-map-challenge-explorer/three/build/three.core.js"; // a worker cannot use the page's import map
const { sin, cos, abs, min, max, sqrt, hypot, PI, exp, floor } = Math;
export const cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  ss = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  mix = (a, b, t) => a + (b - a) * t;

// ---- skeleton: name, parent, rest pivot
export const LEGS = [
  ["FL", 1],
  ["FR", -1],
  ["HL", 1],
  ["HR", -1],
];
export const BONES = [
  "pelvis",
  "chest",
  "neck1",
  "neck2",
  "neck3",
  "head",
  "tail",
  "earL",
  "earR",
  ...LEGS.flatMap(([n]) => [n + "1", n + "2", n + "3", n + "4"]),
];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
export const J = {
  neck1: [0.27, 0.79],
  neck2: [0.39, 0.905],
  neck3: [0.475, 0.995],
  head: [0.565, 1.085],
  tail: [-0.505, 0.85],
  ear: [0.585, 1.15],
  F: [
    [0.27, 0.88],
    [0.166, 0.55],
    [0.195, 0.325],
    [0.188, 0.08],
    [0.232, 0],
  ],
  H: [
    [-0.34, 0.82],
    [-0.205, 0.575],
    [-0.432, 0.365],
    [-0.405, 0.085],
    [-0.358, 0],
  ],
};

// ---- body volumes: bone, from, to, radii, sideways squash, blend
export const V = [];
const put = (b, a, c, ra, rb, zs = 1, k = 0.03) => V.push({ b: B[b], a, c, ra, rb, zs, k });
put("chest", [0.21, 0.725, 0], [-0.04, 0.722, 0], 0.196, 0.208, 0.68, 0.04);
put("pelvis", [-0.04, 0.722, 0], [-0.31, 0.775, 0], 0.208, 0.16, 0.7, 0.01);
for (const s of [1, -1]) {
  put("pelvis", [-0.25, 0.893, 0.054 * s], [-0.29, 0.878, 0.07 * s], 0.026, 0.03, 1, 0.06);
  put("pelvis", [-0.455, 0.85, 0.04 * s], [-0.485, 0.835, 0.042 * s], 0.036, 0.03, 1, 0.03);
  put("chest", [0.245, 0.885, 0.046 * s], [0.285, 0.72, 0.098 * s], 0.024, 0.03, 0.8, 0.022);
}
put("pelvis", [-0.29, 0.785, 0], [-0.4, 0.765, 0], 0.163, 0.12, 0.82, 0.025);
put("chest", [0.25, 0.857, 0], [0.02, 0.872, 0], 0.068, 0.064, 0.66, 0.03);
put("pelvis", [0.02, 0.872, 0], [-0.29, 0.888, 0], 0.064, 0.056, 0.72, 0.012);
put("chest", [0.236, 0.712, 0], [0.165, 0.618, 0], 0.108, 0.1, 0.78, 0.07);
put("neck1", [0.285, 0.752, 0], [0.385, 0.88, 0], 0.09, 0.068, 0.72, 0.07);
put("neck1", [0.27, 0.785, 0], [0.385, 0.895, 0], 0.136, 0.094, 0.62, 0.06);
put("neck2", [0.385, 0.895, 0], [0.47, 0.99, 0], 0.093, 0.069, 0.68, 0.05);
put("neck3", [0.47, 0.99, 0], [0.555, 1.075, 0], 0.069, 0.055, 0.76, 0.04);
put("head", [0.597, 1.112, 0], [0.655, 1.092, 0], 0.06, 0.052, 0.84, 0.03);
put("head", [0.655, 1.08, 0], [0.782, 1.006, 0], 0.048, 0.0265, 0.76, 0.022);
put("head", [0.782, 1.006, 0], [0.799, 1.001, 0], 0.0255, 0.02, 0.95, 0.012);
put("head", [0.615, 1.045, 0], [0.772, 0.982, 0], 0.034, 0.0135, 0.72, 0.017);
for (const s of [1, -1]) {
  put("head", [0.612, 1.064, 0.024 * s], [0.668, 1.044, 0.017 * s], 0.039, 0.028, 0.72, 0.03);
  put("head", [0.636, 1.13, 0.034 * s], [0.676, 1.118, 0.033 * s], 0.0165, 0.012, 1, 0.022);
  put("head", [0.583, 1.143, 0.036 * s], [0.572, 1.168, 0.052 * s], 0.024, 0.018, 1, 0.02);
}
for (const [n, s] of LEGS) {
  const p = (x, y, z) => [x, y, z * s];
  if (n[0] === "F") {
    put(n + "1", p(0.255, 0.85, 0.064), p(0.294, 0.68, 0.088), 0.042, 0.054, 0.8, 0.05);
    put(n + "1", p(0.294, 0.68, 0.088), p(0.19, 0.565, 0.09), 0.059, 0.055, 0.8, 0.048);
    put(n + "2", p(0.187, 0.56, 0.092), p(0.194, 0.368, 0.08), 0.055, 0.0255, 0.85, 0.036);
    put(n + "2", p(0.196, 0.343, 0.079), p(0.197, 0.314, 0.078), 0.0252, 0.0232, 0.95, 0.024);
    put(n + "3", p(0.193, 0.308, 0.078), p(0.187, 0.1, 0.076), 0.0205, 0.0172, 0.9, 0.022);
    put(n + "3", p(0.183, 0.085, 0.076), p(0.19, 0.078, 0.076), 0.0182, 0.0178, 0.95, 0.01);
    put(n + "4", p(0.19, 0.078, 0.076), p(0.211, 0.036, 0.076), 0.0152, 0.0155, 1, 0.01);
    put(n + "4", p(0.166, 0.066, 0.087), p(0.162, 0.056, 0.088), 0.0055, 0.004, 1, 0.005);
    put(n + "4", p(0.166, 0.066, 0.065), p(0.162, 0.056, 0.064), 0.0055, 0.004, 1, 0.005);
    for (const t of [0.0115, -0.0115])
      put(n + "4", p(0.207, 0.02, 0.076 + t), p(0.243, 0.0125, 0.076 + t * 0.75), 0.0195, 0.0115, 0.62, 0.004);
  } else {
    put(n + "1", p(-0.335, 0.785, 0.06), p(-0.238, 0.617, 0.084), 0.124, 0.076, 0.66, 0.065);
    put(n + "1", p(-0.41, 0.745, 0.062), p(-0.31, 0.574, 0.084), 0.1, 0.062, 0.66, 0.06);
    put(n + "2", p(-0.237, 0.59, 0.086), p(-0.402, 0.4, 0.08), 0.072, 0.0305, 0.7, 0.05);
    put(n + "2", p(-0.335, 0.548, 0.085), p(-0.453, 0.403, 0.08), 0.043, 0.0175, 0.72, 0.037);
    put(n + "3", p(-0.458, 0.402, 0.08), p(-0.436, 0.355, 0.08), 0.0215, 0.0255, 0.88, 0.024);
    put(n + "3", p(-0.43, 0.35, 0.08), p(-0.406, 0.105, 0.078), 0.0212, 0.0166, 0.86, 0.022);
    put(n + "3", p(-0.41, 0.09, 0.078), p(-0.403, 0.083, 0.078), 0.0186, 0.0182, 0.95, 0.01);
    put(n + "4", p(-0.403, 0.083, 0.078), p(-0.38, 0.038, 0.078), 0.0154, 0.0157, 1, 0.01);
    put(n + "4", p(-0.428, 0.07, 0.089), p(-0.432, 0.06, 0.09), 0.0055, 0.004, 1, 0.005);
    put(n + "4", p(-0.428, 0.07, 0.067), p(-0.432, 0.06, 0.066), 0.0055, 0.004, 1, 0.005);
    for (const t of [0.0115, -0.0115])
      put(n + "4", p(-0.384, 0.02, 0.078 + t), p(-0.348, 0.0125, 0.078 + t * 0.75), 0.0195, 0.0115, 0.62, 0.004);
  }
}
put("tail", [-0.5, 0.85, 0], [-0.545, 0.76, 0], 0.021, 0.019, 0.9, 0.02);
put("tail", [-0.545, 0.76, 0], [-0.556, 0.64, 0], 0.019, 0.013, 0.9, 0.02);

const cone = (v, x, y, z, fat) => {
  // tapered capsule
  const { a, c, zs } = v,
    ra = max(v.ra, fat),
    rb = max(v.rb, fat),
    bx = c[0] - a[0],
    by = c[1] - a[1],
    bz = (c[2] - a[2]) / zs,
    px = x - a[0],
    py = y - a[1],
    pz = (z - a[2]) / zs;
  const h = cl((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-9));
  const ex = px - bx * h,
    ey = py - by * h,
    ez = pz - bz * h;
  return (sqrt(ex * ex + ey * ey + ez * ez) - mix(ra, rb, h)) * (zs < 1 ? mix(zs, 1, 0.5) : 1);
};
// eyeballs, and the lids that wrap them: points around the opening, then a thin roll of skin between each pair
export const EYE = { x: 0.657, y: 1.105, z: 0.0335, r: 0.0165 };
const LIDS = [];
{
  const N = 14,
    rim = (i) => {
      const a = (i / N) * 2 * PI,
        up = sin(a) > 0,
        u = 0.0156 * cos(a),
        v = (up ? 0.0102 : 0.0082) * Math.sign(sin(a)) * Math.pow(abs(sin(a)), 1.1) - 0.18 * u,
        r = EYE.r + 0.0018;
      return [EYE.x + u, EYE.y + v, EYE.z + sqrt(max(1e-6, r * r - u * u - v * v))];
    };
  for (let i = 0; i < N; i++) {
    const t = i < N / 2 ? 0.0032 : 0.0024;
    LIDS.push({ a: rim(i), c: rim(i + 1), ra: t, rb: t, zs: 1, k: 0.005 });
  }
}
const socket = (d, x, y, z) => {
  const s = abs(z);
  if (abs(x - EYE.x) > 0.045 || abs(y - EYE.y) > 0.045) return d;
  d = max(d, EYE.r - 0.0006 - hypot(x - EYE.x, y - EYE.y, s - EYE.z));
  for (const v of LIDS) {
    const e = cone(v, x, y, s, 0),
      g = abs(d - e);
    if (e < d) d = e;
    if (g < v.k) d -= (((v.k - g) * (v.k - g)) / v.k) * 0.25;
  }
  return d;
};
const field = (L, x, y, z, fat) => {
  let d = 9;
  for (let i = 0; i < L.length; i++) {
    const v = L[i],
      e = cone(v, x, y, z, fat),
      g = abs(d - e),
      k = v.k;
    if (e < d) d = e;
    if (g < k) d -= (((k - g) * (k - g)) / k) * 0.25;
  }
  return fat ? d : socket(d, x, y, z);
};

// ---- coat colour in rest pose
const C = (r, g, b) => {
    const c = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    return [c.r, c.g, c.b];
  },
  cm = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const K = {
  back: C(92, 81, 72),
  side: C(119, 105, 94),
  low: C(100, 84, 64),
  pale: C(196, 184, 162),
  leg: C(134, 116, 98),
  shin: C(114, 96, 80),
  white: C(228, 222, 210),
  dark: C(62, 53, 45),
  black: C(24, 21, 20),
  hoof: C(40, 34, 30),
  face: C(130, 114, 99),
  crown: C(50, 41, 33),
  brisket: C(62, 53, 43),
  tan: C(156, 118, 78),
  nose: C(24, 21, 21),
};
function coat(x, y, z, nx, ny, nz) {
  const s = abs(z),
    out = nz * (z < 0 ? -1 : 1),
    wob = 0.007 * sin(x * 21 + y * 13 + s * 9) + 0.005 * sin(y * 37 - x * 17);
  let c,
    fur = 0.008;
  c = cm(K.low, K.side, ss(0.52, 0.7, y + wob));
  c = cm(c, K.back, ss(0.8, 0.945, y + wob) * ss(-0.1, 0.6, ny));
  c = cm(c, K.pale, ss(-0.35, -0.8, ny) * ss(0.62, 0.52, y) * ss(0.3, 0.16, x) * 0.6); // belly
  c = cm(c, K.brisket, ss(0.24, 0.34, x) * ss(0.8, 0.66, y) * ss(0.075, 0.03, s) * 0.8);
  c = cm(c, K.tan, ss(-0.44, -0.5, x) * ss(0.8, 0.7, y) * ss(0.46, 0.56, y) * 0.85);
  c = cm(c, K.tan, ss(0.06, 0.02, hypot(x - 0.13, (y - 0.575) * 0.8)) * 0.7);
  const leg = ss(0.56, 0.44, y + wob);
  if (leg) {
    c = cm(c, cm(K.leg, K.shin, ss(0.32, 0.22, y) * ss(0.0, 0.7, nx) * 0.8), leg);
    c = cm(c, K.pale, leg * ss(0.15, -0.7, out) * ss(0.1, 0.3, y) * 0.5);
    fur = mix(fur, 0.0022, leg);
  }
  c = cm(c, K.pale, ss(-0.15, -0.27, x) * ss(0.64, 0.5, y) * ss(0.2, -0.4, out) * 0.8);
  const rump =
    ss(-0.3, -0.62, nx + wob * 4) *
    ss(-0.4, -0.445, x) *
    ss(0.56, 0.66, y + wob) *
    ss(0.915, 0.86, y) *
    ss(0.125, 0.095, s + wob);
  c = cm(c, K.white, rump);
  fur = mix(fur, 0.012, rump);
  if (x < -0.485 && s < 0.034 && y > 0.6 && y < 0.87) {
    const t = ss(-0.507, -0.522, x);
    c = cm(c, cm(cm(K.pale, K.white, ss(0.84, 0.79, y)), K.black, ss(0.712, 0.69, y + wob * 0.4)), t);
  }
  const nk = ss(0.3, 0.42, x) * ss(0.74, 0.84, y);
  if (nk) {
    c = cm(c, cm(K.side, K.back, ss(0.1, 0.9, ny) * 0.55), nk * 0.8);
    fur = mix(fur, 0.011, nk);
  }
  c = cm(c, K.white, ss(0.47, 0.54, x) * ss(0.9, 0.97, y) * ss(-0.1, -0.5, ny) * ss(0.06, 0.03, s) * 0.85); // throat patch
  const hd = ss(0.545, 0.6, x) * ss(0.95, 0.98, y);
  if (hd) {
    let h = K.face;
    h = cm(h, K.crown, ss(0.25, 0.75, ny) * ss(0.05, 0.03, s) * ss(0.735, 0.685, x));
    h = cm(h, K.back, ss(0.3, 0.8, ny) * ss(0.74, 0.7, x) * ss(0.66, 0.71, x) * 0.5);
    h = cm(h, K.white, ss(0.0, -0.55, ny) * ss(1.05, 1.0, y - (x - 0.6) * -0.35) * 0.9); // throat and chin
    h = cm(h, K.white, ss(0.755, 0.782, x) * ss(0.45, -0.2, ny) * 0.85); // the bridge of the nose stays brown
    const e = hypot(x - 0.657, y - 1.107, (s - 0.045) * 0.6);
    h = cm(h, K.pale, ss(0.04, 0.03, e) * ss(0.02, 0.026, e) * mix(0.08, 0.42, ss(1.105, 1.118, y)));
    h = cm(h, K.dark, ss(0.0065, 0.002, abs(y - 1.094 + (x - 0.68) * 0.75)) * ss(0.672, 0.68, x) * ss(0.712, 0.695, x) * 0.8); // tear duct
    h = cm(h, K.dark, ss(0.0045, 0.0018, abs(y - (0.992 - (x - 0.79) * 0.45))) * ss(0.735, 0.75, x) * 0.75); // mouth
    c = cm(c, h, hd);
    fur = mix(fur, 0.0028, hd);
    const ns = ss(0.782, 0.791, x + (y - 1.0) * 0.25) * ss(0.984, 0.99, y);
    c = cm(c, K.nose, ns);
    fur *= 1 - ns;
  }
  const hf = ss(0.04, 0.032, y);
  c = cm(c, K.hoof, hf);
  fur *= 1 - hf;
  return [c, fur];
}

// ---- mesh the volume (surface nets, then snapped to the true surface)
const rel = (x, y, z) => {
  const r = ss(-0.2, -0.1, x) * ss(0.2, 0.1, x) * ss(0.55, 0.64, y) * ss(0.9, 0.82, y);
  return r ? 0.0004 * r * sin((x + 0.38 * (y - 0.7)) * 150) : 0;
};
export function build(cell = 0.008) {
  const fat = cell * 0.95 > 0.0125 ? cell * 0.95 : 0,
    lo = [-0.6, -0.02 - cell, -0.215],
    hi = [0.86, 1.24, 0.215],
    // cells shrink where the detail is: the head, the lower legs, and near the middle plane
    size = fat
      ? [() => 1, () => 1, () => 1]
      : [
          (x) => mix(1, 0.37, ss(0.5, 0.58, x)),
          (y) => mix(mix(0.55, 1, ss(0.4, 0.56, y)), 0.37, ss(0.9, 1.0, y)),
          (z) => mix(0.5, 1, ss(0.09, 0.14, abs(z))),
        ],
    G = lo.map((v, i) => {
      const o = [v];
      while (o[o.length - 1] < hi[i] || o.length % 4 !== 1) o.push(o[o.length - 1] + cell * size[i](o[o.length - 1]));
      return o;
    }),
    [GX, GY, GZ] = G,
    [nx, ny, nz] = G.map((g) => g.length),
    id = (i, j, k) => (k * ny + j) * nx + i;
  const D = new Float32Array(nx * ny * nz).fill(9);
  for (let k = 0; k < nz - 1; k += 4)
    for (let j = 0; j < ny - 1; j += 4)
      for (let i = 0; i < nx - 1; i += 4) {
        const x = (GX[i] + GX[i + 4]) / 2,
          y = (GY[j] + GY[j + 4]) / 2,
          z = (GZ[k] + GZ[k + 4]) / 2,
          rad = hypot(GX[i + 4] - x, GY[j + 4] - y, GZ[k + 4] - z),
          e = V.map((v) => cone(v, x, y, z, fat)),
          m = min(...e);
        if (m > rad + 0.035) continue;
        const inside = m < -rad * 1.7 - 0.01,
          L = inside ? null : V.filter((v, q) => e[q] < m + 2 * rad * 1.5 + 0.07);
        for (let c = 0; c <= 4; c++)
          for (let b = 0; b <= 4; b++)
            for (let a = 0; a <= 4; a++) {
              const q = id(i + a, j + b, k + c);
              if (D[q] === 9) D[q] = inside ? -0.05 : field(L, GX[i + a], GY[j + b], GZ[k + c], fat);
            }
      }
  const at = new Int32Array(nx * ny * nz).fill(-1),
    P = [],
    I = [];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0,
          sy = 0,
          sz = 0,
          n = 0;
        const d = (a, b, c) => D[id(i + a, j + b, k + c)];
        const s0 = d(0, 0, 0) < 0;
        let any = false;
        for (let q = 1; q < 8 && !any; q++) any = d(q & 1, (q >> 1) & 1, q >> 2) < 0 !== s0;
        if (!any) continue;
        for (let q = 0; q < 8; q++)
          for (const bit of [1, 2, 4])
            if (!(q & bit)) {
              const r = q | bit,
                u = d(q & 1, (q >> 1) & 1, q >> 2),
                v = d(r & 1, (r >> 1) & 1, r >> 2);
              if (u < 0 !== v < 0) {
                const t = u / (u - v);
                sx += mix(q & 1, r & 1, t);
                sy += mix((q >> 1) & 1, (r >> 1) & 1, t);
                sz += mix(q >> 2, r >> 2, t);
                n++;
              }
            }
        at[id(i, j, k)] = P.length / 3;
        P.push(mix(GX[i], GX[i + 1], sx / n), mix(GY[j], GY[j + 1], sy / n), mix(GZ[k], GZ[k + 1], sz / n));
      }
  const nv = P.length / 3,
    NR = new Float32Array(nv * 3),
    col = [],
    shade_ = [],
    fur = [],
    bi = [],
    bw = [],
    kind = [],
    g = [0, 0, 0],
    h = 0.0015;
  const E_ = new Float64Array(V.length);
  let far = V;
  const near = (x, y, z) => {
    let m = 9;
    for (let q = 0; q < V.length; q++) {
      E_[q] = cone(V[q], x, y, z, fat);
      if (E_[q] < m) m = E_[q];
    }
    far = V.filter((v, q) => E_[q] < m + 0.24);
    return V.filter((v, q) => E_[q] < m + 0.075);
  };
  const grad = (L, x, y, z) => {
    g[0] = field(L, x + h, y, z, fat) - field(L, x - h, y, z, fat);
    g[1] = field(L, x, y + h, z, fat) - field(L, x, y - h, z, fat);
    g[2] = field(L, x, y, z + h, fat) - field(L, x, y, z - h, fat);
    const l = hypot(...g) || 1;
    g[0] /= l;
    g[1] /= l;
    g[2] /= l;
    return l / (2 * h);
  };
  const skin = (x, y, z) => {
    const w = new Map();
    for (const v of far) {
      const t = v.b >= B.FL1 ? mix(0.01, 0.042, ss(0.42, 0.62, y)) : 0.042,
        d = cone(v, x, y, z, 0);
      const q = exp(-max(d, -0.03) / t);
      if (q > 1e-4) w.set(v.b, max(w.get(v.b) || 0, q));
    }
    const o = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4),
      s = o.reduce((a, b) => a + b[1], 0);
    while (o.length < 4) o.push([0, 0]);
    bi.push(...o.map((q) => q[0]));
    bw.push(...o.map((q) => q[1] / s));
  };
  for (let v = 0; v < nv; v++) {
    let x = P[3 * v],
      y = P[3 * v + 1],
      z = P[3 * v + 2];
    const L = near(x, y, z);
    for (let r = 0; r < 1; r++) {
      const l = grad(L, x, y, z),
        d = cl(field(L, x, y, z, fat) / l, -cell * 0.5, cell * 0.5);
      x -= g[0] * d;
      y -= g[1] * d;
      z -= g[2] * d;
    }
    grad(L, x, y, z);
    if (!fat) {
      const o = rel(x, y, z);
      if (o) {
        const gx = (rel(x + h, y, z) - o) / h,
          gy = (rel(x, y + h, z) - o) / h;
        x += g[0] * o;
        y += g[1] * o;
        z += g[2] * o;
        g[0] -= gx;
        g[1] -= gy;
        const l = hypot(...g);
        g[0] /= l;
        g[1] /= l;
        g[2] /= l;
      }
    }
    P[3 * v] = x;
    P[3 * v + 1] = y;
    P[3 * v + 2] = z;
    NR.set(g, 3 * v);
    const [n0, n1, n2] = g;
    let ao = 1;
    for (const [r, w] of [
      [0.03, 0.35],
      [0.08, 0.45],
      [0.16, 0.35],
      [0.24, 0.2],
    ])
      ao -= w * cl(1 - field(far, x + n0 * r, y + n1 * r, z + n2 * r, fat) / r);
    ao = mix(0.26, 1, cl(ao)) * mix(1, mix(0.6, 1, ss(-0.55, 0.25, n2 * (z < 0 ? -1 : 1))), ss(0.66, 0.48, y));
    const [c, f] = coat(x, y, z, n0, n1, n2);
    col.push(c[0], c[1], c[2]);
    shade_.push(ao);
    fur.push(f);
    kind.push(f < 0.001 ? 1 : 0);
    skin(x, y, z);
  }
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const u = D[id(i, j, k)] < 0;
        for (let ax = 0; ax < 3; ax++) {
          const q = [i, j, k];
          q[ax]++;
          if (D[id(...q)] < 0 === u) continue;
          const e = [0, 0, 0],
            f = [0, 0, 0];
          e[(ax + 1) % 3] = 1;
          f[(ax + 2) % 3] = 1;
          const a = at[id(i, j, k)],
            b = at[id(i - e[0], j - e[1], k - e[2])],
            c = at[id(i - e[0] - f[0], j - e[1] - f[1], k - e[2] - f[2])],
            d = at[id(i - f[0], j - f[1], k - f[2])];
          if (min(a, b, c, d) < 0) continue;
          if (u) I.push(a, b, c, a, c, d);
          else I.push(a, c, b, a, d, c);
        }
      }

  // ears: cupped leaves with a furred back, pale inside and dark rim
  const push = (p, n, c, f, b, kd = 0) => {
      P.push(...p);
      nrm.push(...n);
      col.push(...c);
      shade_.push(1);
      fur.push(f);
      kind.push(kd);
      bi.push(b, 0, 0, 0);
      bw.push(1, 0, 0, 0);
      return P.length / 3 - 1;
    },
    nrm = Array.from(NR);
  const EU = 20,
    EV = 14,
    A3 = (a) => new THREE.Vector3(...a);
  for (const s of [1, -1]) {
    const ax = A3([-0.2, 0.84, 0.48 * s]).normalize(),
      fr = A3([0.78, 0.08, 0.5 * s]);
    fr.addScaledVector(ax, -fr.dot(ax)).normalize();
    const sd = new THREE.Vector3().crossVectors(ax, fr),
      base = A3([J.ear[0] - 0.012, J.ear[1] - 0.004, 0.046 * s]);
    const pt = (u, v, o) => {
      const w = 0.05 * Math.pow(sin(PI * Math.pow(cl(u * 0.965 + 0.035), 0.8)), 0.72) * (1 - 0.12 * u) + 0.004,
        cu = mix(2.15, 0.85, ss(0, 0.6, u)),
        a = v * cu,
        R = w / sin(min(cu, PI / 2)),
        r = R + o;
      return base
        .clone()
        .addScaledVector(ax, 0.218 * u)
        .addScaledVector(sd, r * sin(a))
        .addScaledVector(fr, R * 0.55 - r * cos(a) + 0.012 * u * u);
    };
    for (const side of [1, -1]) {
      const o = side > 0 ? 0.0032 : -0.0008,
        G = [];
      for (let i = 0; i <= EU; i++)
        for (let j = 0; j <= EV; j++) {
          const u = i / EU,
            v = (j / EV) * 2 - 1,
            p = pt(u, v, o),
            a = v * mix(2.15, 0.85, ss(0, 0.6, u)),
            n = sd.clone().multiplyScalar(sin(a)).addScaledVector(fr, -cos(a)).multiplyScalar(side);
          const rim = max(ss(0.8, 0.97, abs(v)), ss(0.86, 0.97, u));
          let c =
            side > 0
              ? cm(cm(K.side, K.back, 0.45), K.dark, rim * 0.55)
              : cm(cm(K.white, K.face, ss(0.25, 0.0, abs(v)) * 0.55 + ss(0.35, 0, u) * 0.4), K.dark, rim * 0.8);
          const q = side > 0 ? 1 : mix(0.42, 1, ss(0, 0.55, u));
          c = c.map((e) => e * q);
          G.push(push(p.toArray(), n.toArray(), c, side > 0 ? 0.004 : 0.006, s > 0 ? B.earL : B.earR));
        }
      for (let i = 0; i < EU; i++)
        for (let j = 0; j < EV; j++) {
          const a = G[i * (EV + 1) + j],
            b = G[(i + 1) * (EV + 1) + j],
            c = b + 1,
            d = a + 1,
            pa = A3(P.slice(3 * a, 3 * a + 3)),
            f = A3(P.slice(3 * b, 3 * b + 3))
              .sub(pa)
              .cross(A3(P.slice(3 * c, 3 * c + 3)).sub(pa));
          if (f.dot(A3(nrm.slice(3 * a, 3 * a + 3))) > 0) I.push(a, b, c, a, c, d);
          else I.push(a, c, b, a, d, c);
        }
    }
    // eye
    const eg = new THREE.SphereGeometry(EYE.r, 28, 20),
      ep = eg.attributes.position,
      en = eg.attributes.normal,
      o0 = P.length / 3;
    for (let i = 0; i < ep.count; i++)
      push(
        [ep.getX(i) + EYE.x, ep.getY(i) + EYE.y, ep.getZ(i) + EYE.z * s],
        [en.getX(i), en.getY(i), en.getZ(i)],
        C(15, 10, 7),
        0,
        B.head,
        2,
      );
    for (const q of eg.index.array) I.push(o0 + q);
  }
  const geo = new THREE.BufferGeometry(),
    F = (n, a, s) => geo.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
  F("position", P, 3);
  F("normal", nrm, 3);
  F("color", col, 3);
  F("ao", shade_, 1);
  F("fur", fur, 1);
  F("kind", kind, 1);
  F("bi", bi, 4);
  F("bw", bw, 4);
  geo.setIndex(I);
  return geo;
}

// ---- fur: one instance per hair, combed along the body, tips drawn into locks. The hair rides the same bones as the skin.
const comb = (x, y) => {
  const b = 1 - ss(0.46, 0.6, y),
    n = ss(0.26, 0.4, x) * ss(0.7, 0.8, y),
    h = ss(0.56, 0.62, x) * ss(0.93, 0.98, y);
  let [u, v] = [mix(-0.86, -0.12, b), mix(-0.42, -1, b)];
  [u, v] = [mix(u, -0.62, n), mix(v, -0.78, n)];
  return [mix(u, -0.95, h), mix(v, 0.45, h)];
};
const speck = (i, j, k) => {
    const v = sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return v - floor(v);
  },
  cloud = (x, y, z) => {
    const i = floor(x),
      j = floor(y),
      k = floor(z),
      u = ss(0, 1, x - i),
      v = ss(0, 1, y - j),
      w = ss(0, 1, z - k),
      flat = (q) => mix(mix(speck(i, j, q), speck(i + 1, j, q), u), mix(speck(i, j + 1, q), speck(i + 1, j + 1, q), u), v);
    return mix(flat(k), flat(k + 1), w);
  };
export function hairs(geo, photo, count, seed = 7) {
  let r_ = seed;
  const rnd = () => {
    r_ = (r_ + 0x6d2b79f5) | 0;
    let t = Math.imul(r_ ^ (r_ >>> 15), 1 | r_);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const bell = () => rnd() + rnd() + rnd() - 1.5,
    A = Object.fromEntries(["position", "normal", "color", "ao", "fur", "bi", "bw"].map((n) => [n, geo.attributes[n].array])),
    I = geo.index.array,
    nt = I.length / 3;
  // what grows where: length, lift, width in mm, how strongly it clumps, and hairs per area
  const K_ = new Float64Array(5),
    set = (a, b, c, e, f, t = 1) => {
      K_[0] += (a - K_[0]) * t;
      K_[1] += (b - K_[1]) * t;
      K_[2] += (c - K_[2]) * t;
      K_[3] += (e - K_[3]) * t;
      K_[4] += (f - K_[4]) * t;
    };
  const kind = (x, y, z, bone, f) => {
    if (bone === B.earL || bone === B.earR) return f > 0.005 ? set(0.018, 0.3, 0.7, 0.4, 1.6) : set(0.0075, 0.1, 0.7, 0.15, 3.2);
    if (bone === B.tail) return set(mix(0.016, 0.034, ss(0.74, 0.66, y)), 0.16, 1, 0.5, 3);
    const s = abs(z),
      leg = 1 - ss(0.4, 0.58, y),
      head = ss(0.55, 0.62, x) * ss(0.95, 1.0, y),
      muzzle = ss(0.69, 0.78, x);
    set(0.029, 0.11, 1.05, 0.5, 1);
    set(0.036, 0.14, 1.05, 0.55, 1.15, ss(0.26, 0.4, x) * ss(0.68, 0.8, y) * (1 - head));
    set(0.035, 0.14, 1.05, 0.52, 1.1, ss(0.2, 0.3, x) * ss(0.86, 0.74, y) * (1 - leg));
    set(0.026, 0.17, 1.2, 0.45, 1.4, ss(-0.4, -0.46, x) * ss(0.6, 0.7, y) * ss(0.13, 0.1, s));
    set(0.0075, 0.07, 0.75, 0.12, 2.8, leg);
    set(mix(0.009, 0.004, muzzle), 0.09, 0.65, 0.12, mix(3.4, 4.8, muzzle), head);
    if (head) K_[0] *= mix(0.3, 1, ss(0.016, 0.04, hypot(x - EYE.x, y - EYE.y)));
  };
  const cum = new Float64Array(nt),
    at = (a, w, i, u, v, t) => a[w * I[3 * t] + i] * (1 - u - v) + a[w * I[3 * t + 1] + i] * u + a[w * I[3 * t + 2] + i] * v;
  const top = (t) => {
    const v = I[3 * t];
    let q = 0;
    for (let i = 1; i < 4; i++) if (A.bw[4 * v + i] > A.bw[4 * v + q]) q = i;
    return A.bi[4 * v + q];
  };
  let sum = 0;
  const X = A.position;
  for (let t = 0; t < nt; t++) {
    const a = 3 * I[3 * t],
      b = 3 * I[3 * t + 1],
      c = 3 * I[3 * t + 2],
      [ux, uy, uz] = [X[b] - X[a], X[b + 1] - X[a + 1], X[b + 2] - X[a + 2]],
      [vx, vy, vz] = [X[c] - X[a], X[c + 1] - X[a + 1], X[c + 2] - X[a + 2]],
      f = A.fur[a / 3],
      eye = X[a] > 0.6 && hypot(X[a] - EYE.x, (X[a + 1] - EYE.y + 0.18 * (X[a] - EYE.x)) * 1.45) < 0.0172;
    if (f > 0.0012 && !eye) {
      kind(X[a], X[a + 1], X[a + 2], top(t), f);
      sum += hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * K_[4];
    }
    cum[t] = sum;
  }
  const lin = (v) => Math.pow(v / 255, 2.2);
  const root = new Float32Array(count * 3),
    tip = new Float32Array(count * 3),
    nrm = new Float32Array(count * 3),
    from = new Uint32Array(count),
    uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const w = rnd() * sum;
    let lo = 0,
      hi = nt - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m] < w) lo = m + 1;
      else hi = m;
    }
    let u = rnd(),
      v = rnd();
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const l = hypot(at(A.normal, 3, 0, u, v, lo), at(A.normal, 3, 1, u, v, lo), at(A.normal, 3, 2, u, v, lo)) || 1;
    for (let q = 0; q < 3; q++) {
      root[3 * i + q] = at(X, 3, q, u, v, lo);
      nrm[3 * i + q] = at(A.normal, 3, q, u, v, lo) / l;
    }
    from[i] = lo;
    uv[2 * i] = u;
    uv[2 * i + 1] = v;
  }
  // locks: every hair leans toward the tip of the nearest of a few thousand leaders
  const cell = 0.026,
    grid = new Map(),
    key = (a, b, c) => (floor(a / cell) + 64) * 65536 + (floor(b / cell) + 8) * 256 + floor(c / cell) + 64,
    leaders = floor(count / 45),
    lean = new Float32Array(leaders * 4);
  for (let i = 0; i < leaders; i++) {
    const q = key(root[3 * i], root[3 * i + 1], root[3 * i + 2]);
    if (!grid.has(q)) grid.set(q, []);
    grid.get(q).push(i);
    lean.set([bell(), bell(), bell(), rnd()], 4 * i);
  }
  const data = new Uint8Array(count * 4),
    bi = new Uint8Array(count * 4),
    bw = new Uint8Array(count * 4),
    size = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const t = from[i],
      u = uv[2 * i],
      v = uv[2 * i + 1],
      x = root[3 * i],
      y = root[3 * i + 1],
      z = root[3 * i + 2],
      nx = nrm[3 * i],
      ny = nrm[3 * i + 1],
      nz = nrm[3 * i + 2],
      bone = top(t),
      f = at(A.fur, 1, 0, u, v, t),
      guard = rnd() < 0.05;
    kind(x, y, z, bone, f);
    let best = -1,
      bd = 1;
    for (let a = -1; a < 2; a++)
      for (let b = -1; b < 2; b++)
        for (let c = -1; c < 2; c++) {
          const list = grid.get(key(x + a * cell, y + b * cell, z + c * cell));
          if (list)
            for (let q = 0; q < list.length; q++) {
              const j = 3 * list[q],
                e = (root[j] - x) * (root[j] - x) + (root[j + 1] - y) * (root[j + 1] - y) + (root[j + 2] - z) * (root[j + 2] - z);
              if (e < bd && nrm[j] * nx + nrm[j + 1] * ny + nrm[j + 2] * nz > 0.3) [best, bd] = [list[q], e];
            }
        }
    // comb direction, laid flat on the skin
    let [dx, dy] = comb(x, y),
      dz = 0;
    if (bone === B.earL || bone === B.earR) [dx, dy, dz] = [-0.2, 0.84, bone === B.earL ? 0.48 : -0.48];
    else if (bone === B.tail) [dx, dy] = [-0.18, -1];
    let m = dx * nx + dy * ny + dz * nz;
    [dx, dy, dz] = [dx - m * nx, dy - m * ny, dz - m * nz];
    const dl = hypot(dx, dy, dz),
      dk = dl > 0.05 ? 1 / dl : 0,
      len = K_[0] * mix(0.62, 1.12, rnd()) * (guard ? 1.25 : 1) * mix(0.35, 1, ss(0.001, 0.0022, f)),
      lift = K_[1] * mix(0.6, 1.4, rnd()) * (guard ? 1.35 : 1),
      lk = 4 * max(best, 0);
    let wx = lean[lk] * 0.2 + bell() * 0.05,
      wy = lean[lk + 1] * 0.2 + bell() * 0.05,
      wz = lean[lk + 2] * 0.2 + bell() * 0.05;
    m = wx * nx + wy * ny + wz * nz;
    [wx, wy, wz] = [wx - m * nx, wy - m * ny, wz - m * nz];
    let [qx, qy, qz] = best < 0 || guard ? [0, 0, 0] : [root[3 * best] - x, root[3 * best + 1] - y, root[3 * best + 2] - z];
    m = qx * nx + qy * ny + qz * nz;
    [qx, qy, qz] = [qx - m * nx, qy - m * ny, qz - m * nz];
    const pm = min(1, (len * 0.5) / (hypot(qx, qy, qz) + 1e-9)) * K_[3];
    tip[3 * i] = (dx * dk + wx + nx * lift) * len + qx * pm;
    tip[3 * i + 1] = (dy * dk + wy + ny * lift) * len + qy * pm;
    tip[3 * i + 2] = (dz * dk + wz + nz * lift) * len + qz * pm;
    // colour: the skin's own, or the photo where the side of the body faces it
    const pw =
        ss(0.42, 0.74, abs(nz)) *
        (1 - ss(0.875, 0.925, y)) *
        (nz * z > -0.002 ? 1 : 0) *
        (1 - ss(0.215, 0.35, x + ss(0.62, 0.9, y) * 0.02)) *
        ss(0.38, 0.48, y) *
        ss(-0.545, -0.5, x),
      ao = at(A.ao, 1, 0, u, v, t),
      j = (cl(floor(((1 - y) / 0.768) * 192), 0, 191) * 256 + cl(floor(((x + 0.6) / 1.024) * 256), 0, 255)) * 4,
      r = mix(at(A.color, 3, 0, u, v, t) * ao, lin(photo[j]) * 1.16 * mix(1, ao, 0.8), pw),
      gr = mix(at(A.color, 3, 1, u, v, t) * ao, lin(photo[j + 1]) * 1.06 * mix(1, ao, 0.8), pw),
      bl = mix(at(A.color, 3, 2, u, v, t) * ao, lin(photo[j + 2]) * 1.0 * mix(1, ao, 0.8), pw),
      grey = r * 0.3 + gr * 0.59 + bl * 0.11,
      // tone runs in streaks along the lie of the coat; one hair hardly differs from the next
      lie = dx * dk * x + dy * dk * y + dz * dk * z,
      across = dy * dk * x - dx * dk * y,
      long = 1 - 0.7 * max(1 - ss(0.4, 0.58, y), ss(0.55, 0.62, x) * ss(0.95, 1, y)),
      streak = (cloud(lie * 24, across * 85, z * 40) - 0.5) * 0.34 + (cloud(lie * 9, across * 26, z * 14 + 7) - 0.5) * 0.26,
      tone = 1 + long * (streak + mix(-0.11, 0.11, lean[lk + 3])) + mix(-0.06, 0.06, rnd()) - (guard ? 0.1 * long : 0);
    data[4 * i] = sqrt(cl(mix(grey, r, 0.95))) * 255;
    data[4 * i + 1] = sqrt(cl(mix(grey, gr, 0.95))) * 255;
    data[4 * i + 2] = sqrt(cl(mix(grey, bl, 0.95))) * 255;
    data[4 * i + 3] = cl(tone - 0.5) * 255;
    size[2 * i] = K_[2] * 0.001 * mix(0.8, 1.2, rnd());
    size[2 * i + 1] = len;
    const w = I[3 * t + (u > 0.5 ? 1 : v > 0.5 ? 2 : 0)];
    for (let q = 0; q < 4; q++) {
      bi[4 * i + q] = A.bi[4 * w + q];
      bw[4 * i + q] = Math.round(A.bw[4 * w + q] * 255);
    }
  }
  return { root, tip, nrm, data, size, bi, bw };
}

export function make({ cell, count, photo }) {
  const geo = build(cell);
  return {
    index: geo.index.array,
    skin: Object.entries(geo.attributes).map(([name, a]) => [name, a.array, a.itemSize]),
    hair: count ? hairs(geo, photo, count) : null,
  };
}
if (typeof document === "undefined" && typeof postMessage === "function")
  onmessage = (e) => {
    const o = make(e.data);
    postMessage(o, [o.index.buffer, ...o.skin.map((s) => s[1].buffer), ...Object.values(o.hair || {}).map((a) => a.buffer)]);
  };
