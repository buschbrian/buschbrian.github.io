// A mule deer, built in code after a photo of a doe: a blended-volume body, skeleton, walk and coat.
// Metres; x forward, y up, z to the side; hooves at y = 0. Proportions measured from a side-on photograph.
import * as THREE from "three";
const { sin, cos, abs, min, max, sqrt, hypot, atan2, PI, exp, floor } = Math;
const cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  ss = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  mix = (a, b, t) => a + (b - a) * t;

// ---- skeleton: name, parent, rest pivot
const LEGS = [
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
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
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
put("neck1", [0.285, 0.752, 0], [0.385, 0.88, 0], 0.092, 0.078, 0.74, 0.07);
put("neck1", [0.27, 0.785, 0], [0.385, 0.895, 0], 0.14, 0.102, 0.62, 0.06);
put("neck2", [0.385, 0.895, 0], [0.47, 0.99, 0], 0.101, 0.078, 0.66, 0.05);
put("neck3", [0.47, 0.99, 0], [0.555, 1.075, 0], 0.078, 0.064, 0.74, 0.04);
put("head", [0.597, 1.112, 0], [0.655, 1.092, 0], 0.06, 0.052, 0.84, 0.03);
put("head", [0.655, 1.08, 0], [0.78, 1.008, 0], 0.05, 0.0325, 0.78, 0.025);
put("head", [0.78, 1.006, 0], [0.797, 1.0, 0], 0.0295, 0.0225, 0.95, 0.014);
put("head", [0.615, 1.045, 0], [0.768, 0.974, 0], 0.037, 0.0175, 0.74, 0.018);
for (const s of [1, -1]) {
  put("head", [0.612, 1.064, 0.024 * s], [0.668, 1.044, 0.017 * s], 0.039, 0.028, 0.72, 0.03);
  put("head", [0.636, 1.13, 0.034 * s], [0.676, 1.118, 0.033 * s], 0.0165, 0.012, 1, 0.022);
  put("head", [0.583, 1.143, 0.036 * s], [0.572, 1.168, 0.052 * s], 0.024, 0.018, 1, 0.02);
}
for (const [n, s] of LEGS) {
  const p = (x, y, z) => [x, y, z * s];
  if (n[0] === "F") {
    put(n + "1", p(0.255, 0.85, 0.064), p(0.294, 0.68, 0.088), 0.042, 0.054, 0.8, 0.05);
    put(n + "1", p(0.294, 0.68, 0.088), p(0.19, 0.565, 0.09), 0.054, 0.052, 0.8, 0.045);
    put(n + "2", p(0.187, 0.56, 0.092), p(0.194, 0.368, 0.08), 0.05, 0.0228, 0.85, 0.034);
    put(n + "2", p(0.196, 0.343, 0.079), p(0.197, 0.314, 0.078), 0.0232, 0.0212, 0.95, 0.024);
    put(n + "3", p(0.193, 0.308, 0.078), p(0.187, 0.1, 0.076), 0.019, 0.0158, 0.88, 0.022);
    put(n + "3", p(0.183, 0.085, 0.076), p(0.19, 0.078, 0.076), 0.0182, 0.0178, 0.95, 0.01);
    put(n + "4", p(0.19, 0.078, 0.076), p(0.211, 0.036, 0.076), 0.0152, 0.0155, 1, 0.01);
    put(n + "4", p(0.166, 0.066, 0.087), p(0.162, 0.056, 0.088), 0.0055, 0.004, 1, 0.005);
    put(n + "4", p(0.166, 0.066, 0.065), p(0.162, 0.056, 0.064), 0.0055, 0.004, 1, 0.005);
    for (const t of [0.0115, -0.0115])
      put(n + "4", p(0.207, 0.02, 0.076 + t), p(0.243, 0.0125, 0.076 + t * 0.75), 0.0195, 0.0115, 0.62, 0.004);
  } else {
    put(n + "1", p(-0.335, 0.785, 0.06), p(-0.245, 0.622, 0.084), 0.124, 0.074, 0.66, 0.065);
    put(n + "1", p(-0.41, 0.745, 0.062), p(-0.345, 0.565, 0.082), 0.1, 0.058, 0.66, 0.05);
    put(n + "2", p(-0.237, 0.59, 0.086), p(-0.402, 0.4, 0.08), 0.07, 0.0265, 0.68, 0.045);
    put(n + "2", p(-0.35, 0.54, 0.086), p(-0.455, 0.405, 0.08), 0.038, 0.0125, 0.7, 0.03);
    put(n + "3", p(-0.458, 0.402, 0.08), p(-0.436, 0.355, 0.08), 0.0165, 0.0235, 0.88, 0.024);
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
const EYE = { x: 0.657, y: 1.105, z: 0.034, r: 0.021 };
const LIDS = [];
{
  const N = 14,
    rim = (i) => {
      const a = (i / N) * 2 * PI,
        up = sin(a) > 0,
        u = 0.0208 * cos(a),
        v = (up ? 0.0165 : 0.0135) * Math.sign(sin(a)) * Math.pow(abs(sin(a)), 0.85) - 0.18 * u,
        r = EYE.r + 0.0022;
      return [EYE.x + min(u, 0.0195), EYE.y + v, EYE.z + sqrt(max(1e-6, r * r - u * u - v * v))];
    };
  for (let i = 0; i < N; i++) {
    const t = i < N / 2 ? 0.0034 : 0.0028;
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
  back: C(96, 91, 85),
  side: C(112, 108, 101),
  low: C(100, 88, 70),
  pale: C(196, 184, 162),
  leg: C(150, 135, 114),
  shin: C(136, 121, 102),
  white: C(228, 222, 210),
  dark: C(62, 53, 45),
  black: C(24, 21, 20),
  hoof: C(40, 34, 30),
  face: C(128, 122, 113),
  crown: C(72, 62, 53),
  brisket: C(62, 53, 43),
  tan: C(156, 118, 78),
  nose: C(44, 38, 37),
};
function coat(x, y, z, nx, ny, nz) {
  const s = abs(z),
    out = nz * (z < 0 ? -1 : 1),
    wob = 0.007 * sin(x * 21 + y * 13 + s * 9) + 0.005 * sin(y * 37 - x * 17);
  let c,
    fur = 0.008;
  c = cm(K.low, K.side, ss(0.52, 0.7, y + wob));
  c = cm(c, K.back, ss(0.8, 0.945, y + wob) * ss(-0.1, 0.6, ny));
  c = cm(c, K.pale, ss(-0.35, -0.8, ny) * ss(0.62, 0.52, y) * ss(0.3, 0.16, x) * 0.9); // belly
  c = cm(c, K.brisket, ss(0.24, 0.34, x) * ss(0.8, 0.66, y) * ss(0.075, 0.03, s) * 0.8);
  c = cm(c, K.tan, ss(-0.44, -0.5, x) * ss(0.8, 0.7, y) * ss(0.46, 0.56, y) * 0.85);
  c = cm(c, K.tan, ss(0.06, 0.02, hypot(x - 0.13, (y - 0.575) * 0.8)) * 0.7);
  const leg = ss(0.56, 0.44, y + wob);
  if (leg) {
    c = cm(c, cm(K.leg, K.shin, ss(0.32, 0.22, y) * ss(0.0, 0.7, nx) * 0.8), leg);
    c = cm(c, K.pale, leg * ss(0.15, -0.7, out) * ss(0.1, 0.3, y) * 0.8);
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
  const hd = ss(0.545, 0.6, x) * ss(0.95, 0.98, y);
  if (hd) {
    let h = K.face;
    h = cm(h, K.crown, ss(0.25, 0.75, ny) * ss(0.045, 0.022, s) * ss(0.715, 0.665, x) * 0.95);
    h = cm(h, K.back, ss(0.3, 0.8, ny) * ss(0.74, 0.7, x) * ss(0.66, 0.71, x) * 0.5);
    h = cm(h, K.white, ss(0.0, -0.55, ny) * ss(1.05, 1.0, y - (x - 0.6) * -0.35) * 0.9); // throat and chin
    h = cm(h, K.pale, ss(0.715, 0.765, x) * 0.8);
    const e = hypot(x - 0.657, y - 1.107, (s - 0.045) * 0.6);
    h = cm(h, K.pale, ss(0.033, 0.024, e) * 0.55);
    h = cm(h, K.dark, ss(0.0045, 0.0018, abs(y - (0.992 - (x - 0.79) * 0.45))) * ss(0.735, 0.75, x) * 0.75); // mouth
    c = cm(c, h, hd);
    fur = mix(fur, 0.0028, hd);
    const ns = ss(0.797, 0.806, x + (y - 1.0) * 0.25) * ss(0.984, 0.99, y);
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
    ])
      ao -= w * cl(1 - field(far, x + n0 * r, y + n1 * r, z + n2 * r, fat) / r);
    ao = mix(0.34, 1, cl(ao));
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
    const ax = A3([-0.26, 0.76, 0.6 * s]).normalize(),
      fr = A3([0.8, 0.06, 0.42 * s]);
    fr.addScaledVector(ax, -fr.dot(ax)).normalize();
    const sd = new THREE.Vector3().crossVectors(ax, fr),
      base = A3([J.ear[0] - 0.012, J.ear[1] - 0.004, 0.046 * s]);
    const pt = (u, v, o) => {
      const w = 0.054 * Math.pow(sin(PI * Math.pow(cl(u * 0.965 + 0.035), 0.8)), 0.72) * (1 - 0.12 * u) + 0.004,
        cu = mix(2.15, 0.85, ss(0, 0.6, u)),
        a = v * cu,
        R = w / sin(min(cu, PI / 2)),
        r = R + o;
      return base
        .clone()
        .addScaledVector(ax, 0.232 * u)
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
              ? cm(cm(K.side, K.back, 0.45), K.dark, rim * 0.75)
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
        C(26, 16, 11),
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

// ---- motion: a four-beat walk, standing, and browsing, baked to a texture of bone matrices
export const FR = 48,
  STRIDE = 0.94;
const DUTY = 0.64,
  rot = ([x, y], a) => [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a)],
  sub = (a, b) => [a[0] - b[0], a[1] - b[1]],
  plus = (a, b) => [a[0] + b[0], a[1] + b[1]],
  ang = (a, b) => atan2(b[1] - a[1], b[0] - a[0]),
  rad = PI / 180;
const keys = (k, t) => {
  t = ((t % 1) + 1) % 1;
  let o = 0,
    wt = 0;
  for (let q = -3; q <= 3; q++) {
    const w = exp((-q * q) / 4),
      u = (((t + q * 0.014) % 1) + 1) % 1;
    let i = 0;
    while (i < k.length - 1 && k[i + 1][0] <= u) i++;
    const [a, va] = k[i],
      [b, vb] = k[i + 1] || [1 + k[0][0], k[0][1]];
    o += w * mix(va, vb, ss(0, 1, (u - a) / (b - a)));
    wt += w;
  }
  return o / wt;
};
const D0 = DUTY,
  sw = (s) => D0 + s * (1 - D0);
const HOOF = {
  F: [
    [0, 4],
    [0.05, 0],
    [D0 * 0.78, 0],
    [D0, -42],
    [sw(0.35), -82],
    [sw(0.85), 6],
  ],
  H: [
    [0, 3],
    [0.05, 0],
    [D0 * 0.74, 0],
    [D0, -46],
    [sw(0.35), -70],
    [sw(0.85), 5],
  ],
};
const CAN = {
  F: [
    [0, 17],
    [D0 * 0.5, 0],
    [D0 * 0.85, -17],
    [D0, -34],
    [sw(0.36), -84],
    [sw(0.72), -14],
    [sw(0.93), 18],
  ],
  H: [
    [0, 14],
    [D0 * 0.5, -4],
    [D0 * 0.85, -22],
    [D0, -40],
    [sw(0.34), -62],
    [sw(0.75), -4],
    [sw(0.94), 15],
  ],
};
function pose(clip, t) {
  const M = [],
    w = clip === 0,
    c2 = (o) => cos(4 * PI * (t + o)),
    c1 = (o) => cos(2 * PI * (t + o));
  const T = (rest, now, a, z = 0) => ({ rest, now, a, z }),
    ap = (m, p) => plus(rot(sub(p, m.rest), m.a), m.now);
  const br = sin(2 * PI * t) * 0.0025,
    pc = w ? 1.1 * rad * c2(0.08) : clip === 2 ? -1.5 * rad : 0,
    body = T([0, 0.75], [0, 0.75 + (w ? -0.016 + 0.009 * c2(0.05) : br * 0.5)], pc, w ? 0.008 * c1(0.1) : 0);
  M[B.chest] = body;
  M[B.pelvis] = T([-0.1, 0.8], ap(body, [-0.1, 0.8]), pc + (w ? 1.2 * rad * c2(0.3) : 0), body.z);
  const nk = w
      ? [-5, -1, 2].map((a, i) => a + (3.1 - i * 0.7) * c2(0.19 + i * 0.025))
      : clip === 1
        ? [0, 0, 0].map((a, i) => a + 1.2 * sin(2 * PI * t + i))
        : [-46, -33, -20].map((a, i) => a + 2.4 * sin(2 * PI * t * 2 + i)),
    hdA = w ? 5 - 4.4 * c2(0.23) : clip === 1 ? 2 * sin(2 * PI * t) : 62 + 4 * sin(2 * PI * t * 3);
  let par = body,
    a = pc;
  ["neck1", "neck2", "neck3"].forEach((n, i) => {
    a += nk[i] * rad;
    par = M[B[n]] = T(J[n], ap(par, J[n]), a, body.z);
  });
  const hd = (M[B.head] = T(J.head, ap(par, J.head), a + hdA * rad, body.z));
  const flick = (o) => {
    const u = (((t + o) % 1) + 1) % 1;
    return u < 0.12 ? sin((u / 0.12) * PI) : 0;
  };
  M[B.earL] = T(J.ear, ap(hd, J.ear), hd.a + 0.13 + (w ? 5 * c2(0.4) : 24 * flick(0.2)) * rad, body.z);
  M[B.earR] = T(J.ear, ap(hd, J.ear), hd.a - 0.15 + (w ? 5 * c2(0.46) : 24 * flick(0.63)) * rad, body.z);
  const pv = M[B.pelvis];
  M[B.tail] = T(J.tail, ap(pv, J.tail), pv.a + (w ? 4 * c2(0.2) : 9 * flick(0.4)) * rad, body.z + (w ? 0.006 * c1(0.3) : 0));
  LEGS.forEach(([n], i) => {
    const fr = n[0] === "F",
      R = fr ? J.F : J.H,
      up = fr ? body : pv,
      off = { HL: 0, FL: 0.22, HR: 0.5, FR: 0.72 }[n],
      ph = (((t - off) % 1) + 1) % 1,
      A = (STRIDE * DUTY) / 2;
    let toe = [...R[4]],
      hoof = 0,
      can = 0,
      dx = 0;
    if (w) {
      if (ph < DUTY) dx = A * (1 - (2 * ph) / DUTY);
      else {
        const s = (ph - DUTY) / (1 - DUTY);
        dx = -A + 2 * A * mix(s, ss(0, 1, s), 0.75);
        toe[1] = (fr ? 0.105 : 0.085) * Math.pow(sin(PI * Math.pow(s, 0.85)), 1.25);
      }
      toe[0] += dx + (fr ? -0.01 : 0.015);
      hoof = keys(fr ? HOOF.F : HOOF.H, ph) * rad;
      can = keys(fr ? CAN.F : CAN.H, ph) * rad;
    } else {
      const st = { FL: 0.035, FR: -0.05, HL: -0.05, HR: 0.045 }[n];
      toe[0] += st;
      can = st * (fr ? 0.9 : 1.3);
    }
    const fet = plus(toe, rot(sub(R[3], R[4]), hoof)),
      top = plus(ap(up, R[0]), [fr ? dx * 0.32 : dx * 0.07, 0]),
      l1 = hypot(...sub(R[1], R[0])),
      l2 = hypot(...sub(R[2], R[1]));
    let kn = plus(fet, rot(sub(R[2], R[3]), can));
    let v = sub(kn, top),
      d = hypot(...v);
    const mx = (l1 + l2) * 0.9985;
    if (d > mx) {
      kn = plus(top, [(v[0] * mx) / d, (v[1] * mx) / d]);
      d = mx;
    }
    const q = Math.acos(cl((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)),
      th = ang(top, kn) + (fr ? -q : q),
      mid = plus(top, [l1 * cos(th), l1 * sin(th)]);
    const b = B[n + "1"],
      ft = plus(kn, rot(sub(R[3], R[2]), ang(kn, fet) - ang(R[2], R[3])));
    M[b] = T(R[0], top, th - ang(R[0], R[1]), body.z);
    M[b + 1] = T(R[1], mid, ang(mid, kn) - ang(R[1], R[2]), body.z * 0.6);
    M[b + 2] = T(R[2], kn, ang(kn, fet) - ang(R[2], R[3]), body.z * 0.2);
    M[b + 3] = T(R[3], ft, hoof, 0);
  });
  return M;
}
export function motion() {
  const W = BONES.length * 2,
    D = new Float32Array(W * FR * 3 * 4);
  for (let c = 0; c < 3; c++)
    for (let f = 0; f < FR; f++)
      pose(c, f / FR).forEach((m, b) => {
        const C_ = cos(m.a),
          S_ = sin(m.a),
          o = ((c * FR + f) * W + b * 2) * 4;
        D.set([C_, S_, m.now[0] - C_ * m.rest[0] + S_ * m.rest[1], m.now[1] - S_ * m.rest[0] - C_ * m.rest[1], m.z, 0, 0, 0], o);
      });
  const t = new THREE.DataTexture(D, W, FR * 3, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  // where each hoof is through the walk, for its shade on the ground
  t.hooves = Array.from({ length: FR }, (_, f) => {
    const m = pose(0, f / FR);
    return LEGS.map(([n, s]) => {
      const q = m[B[n + "4"]],
        r = n[0] === "F" ? J.F[4] : J.H[4],
        v = plus(rot(sub(r, q.rest), q.a), q.now);
      return [v[0], v[1], s * 0.077];
    });
  });
  return t;
}

// ---- shading. Instances carry anim = (phase, clip A, clip B, blend) and tint = (light, warmth, unused)
export const SKIN =
  "attribute float fur,kind;attribute vec4 bi,bw,anim;attribute vec3 tint;uniform sampler2D rig;\n" +
  "void bone(float row,int b,float w,inout vec4 m,inout float z){ivec2 t=ivec2(b*2,int(row));m+=texelFetch(rig,t,0)*w;z+=texelFetch(rig,t+ivec2(1,0),0).x*w;}\n" +
  "void clipAt(float c,float ph,float w,inout vec4 m,inout float z){float f=fract(ph)*48.,a=floor(f),k=f-a;\nfor(int i=0;i<4;i++){float q=bw[i]*w;if(q<.004)continue;int b=int(bi[i]+.5);bone(c*48.+a,b,q*(1.-k),m,z);bone(c*48.+mod(a+1.,48.),b,q*k,m,z);}\n}\n" +
  "void rigAt(out vec4 m,out float z){m=vec4(0.);z=0.;clipAt(anim.y,anim.x,1.-anim.w,m,z);if(anim.w>.004)clipAt(anim.z,anim.x,anim.w,m,z);}\n";
// Hair and coat come from one photograph of a doe: a repeating patch of hair, and its whole side in the model's own coordinates.
const HAIR =
  "uniform sampler2D hairM,coatM;varying vec3 vH;float st1(vec2 p,vec2 f,float k){return texture2D(hairM,vec2(dot(p,f)*k*.17,dot(p,vec2(-f.y,f.x))*k)).r;}float strand(vec3 p,vec3 n,float k){vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;float l=1.-smoothstep(.46,.60,p.y),nk=smoothstep(.26,.40,p.x)*smoothstep(.70,.80,p.y),hd=smoothstep(.56,.62,p.x)*smoothstep(.93,.98,p.y);\nfloat s=mix(st1(p.xy,vec2(-.86,-.51),k),st1(p.xy,vec2(-.12,-.99),k),l);if(nk>.0)s=mix(s,st1(p.xy,vec2(-.62,-.78),k),nk);if(hd>.0)s=mix(s,st1(p.xy,vec2(-.90,.43),k),hd);\nreturn s*w.z+st1(p.xz,vec2(1.,0.),k)*w.y+st1(p.zy,vec2(0.,1.),k)*w.x;}float hr(vec3 p,vec3 n,float k){vec3 w=pow(abs(n),vec3(3.));w/=w.x+w.y+w.z;float l=(1.-smoothstep(.44,.58,p.y)),h=smoothstep(.30,.42,p.x)*smoothstep(.70,.80,p.y)*(1.-smoothstep(.55,.62,p.x));p*=k;" +
  "float s=texture2D(hairM,p.xy).r,v=texture2D(hairM,p.yx).r,d=texture2D(hairM,vec2(p.x*.62+p.y*.78,p.y*.62-p.x*.78)).r;s=mix(mix(s,d,h),v,l);return s*w.z+texture2D(hairM,p.xz).r*w.y+texture2D(hairM,p.yz).r*w.x;}\n";
// lids, tear line, nostrils and mouth, painted per pixel where the mesh is too coarse
const FACE =
  `if(vR.x>.6&&vK<1.5){vec3 q=vec3(vR.xy,abs(vR.z));vec2 e=q.xy-vec2(${EYE.x},${EYE.y});e.y+=.18*e.x;float er=length(e/vec2(.0232,e.y>0.?.0192:.0162));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.013,.011),1.-smoothstep(.93,1.10,er));` +
  "vec2 n=vec2(q.x-.801+(q.y-1.004)*.2,q.y-1.004);float ns=length(vec2(n.x/.0075,(n.y-n.x*.5)/.0052))+abs(q.z-.0125)*42.;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.004),(1.-smoothstep(.75,1.15,ns)));}";
export function deerMaterial(rig, tex, { rim = "#ffc48a" } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  const u = {
    rig: { value: rig },
    hairM: { value: tex.hair },
    coatM: { value: tex.coat },
    rimC: { value: new THREE.Color(rim) },
    rimK: { value: 0.9 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader =
      SKIN +
      "attribute float ao;varying vec3 vR,vT,vN0,vH;varying float vF,vK,vA;\n" +
      s.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          "vec4 rm;float rz;rigAt(rm,rz);vec2 cs=rm.xy/max(length(rm.xy),1e-4);vec3 objectNormal=vec3(cs.x*normal.x-cs.y*normal.y,cs.y*normal.x+cs.x*normal.y,normal.z);\n",
        )
        .replace(
          "#include <begin_vertex>",
          "vec3 q0=position;" +
            "vec3 transformed=vec3(rm.x*q0.x-rm.y*q0.y+rm.z,rm.y*q0.x+rm.x*q0.y+rm.w,q0.z+rz);{vec3 f=mix(vec3(-.86,-.50,0.),vec3(-.12,-1.,0.),(1.-smoothstep(.46,.60,position.y)));f=mix(f,vec3(-.62,-.78,0.),smoothstep(.26,.40,position.x)*smoothstep(.70,.80,position.y));f=mix(f,vec3(-.95,.45,0.),smoothstep(.56,.62,position.x)*smoothstep(.93,.98,position.y));f-=normal*dot(f,normal);if(kind>1.5)f=vec3(0.,0.,sign(position.z));vH=mat3(modelViewMatrix)*mat3(instanceMatrix)*vec3(rm.x*f.x-rm.y*f.y,rm.y*f.x+rm.x*f.y,f.z);}vR=position;vN0=normal;vT=tint;vF=fur;vK=kind;vA=ao;\n",
        );
    s.fragmentShader =
      "varying vec3 vR,vT,vN0;varying float vF,vK,vA;uniform vec3 rimC;uniform float rimK;\n" +
      HAIR +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\nfloat fz=vF>.0015?1.:0.;vec3 n0=normalize(vN0);" +
            "float h1=mix(hr(vR,n0,4.5),strand(vR,n0,16.),.65),h2=mix(hr(vR+.37,n0,11.),strand(vR+.37,n0,34.),.75);" +
            "float side=smoothstep(.42,.74,abs(n0.z))*(1.-smoothstep(.875,.925,vR.y))*step(0.,n0.z*vR.z+.002),reg=(1.-smoothstep(.215,.350,vR.x+smoothstep(.62,.9,vR.y)*.02))*smoothstep(.38,.48,vR.y)*smoothstep(-.545,-.50,vR.x)*fz;" +
            "vec2 cu=vec2((vR.x+.6)/1.024,1.-(1.-vR.y)/.768);vec3 ph=mix(texture2D(coatM,cu).rgb,textureLod(coatM,cu,5.).rgb,.15+.30*smoothstep(-.22,-.12,vR.x)*(1.-smoothstep(.16,.24,vR.x)));float pw=side*reg;" +
            "vec3 own=diffuseColor.rgb*mix(1.,(.62+.76*h1)*(.72+.56*h2),fz)*vA;diffuseColor.rgb=mix(own,ph*1.12*mix(1.,vA,.45)*(.70+.60*h2),pw);" +
            "diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))),diffuseColor.rgb,.8)*mix(1.,.78,fz);" +
            FACE +
            "diffuseColor.rgb*=vT.x*mix(vec3(1.),vec3(1.05,1.,.94),vT.y);\n",
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nif(vK>1.5)roughnessFactor=.06;else if(vK>.5)roughnessFactor=.42;\n",
        )
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\n{float hh_=mix(h1,h2,.5)*.0006*fz;vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,normal),r2=cross(normal,sx);float dt=dot(sx,r1);vec3 gr=sign(dt)*(dFdx(hh_)*r1+dFdy(hh_)*r2);if(abs(dt)>1e-14)normal=normalize(abs(dt)*normal-clamp(gr,-.6*abs(dt),.6*abs(dt)));}\n",
        )
        .replace(
          "#include <opaque_fragment>",
          "float fr=pow(max(0.,1.-abs(dot(normalize(vViewPosition),normal))),2.6);\n#if NUM_DIR_LIGHTS>0\n{vec3 T=normalize(vH+normal*(h2-.5)*.5),Lh=normalize(directionalLights[0].direction+normalize(vViewPosition));float th=dot(T,Lh),sn=sqrt(max(0.,1.-th*th)),wr=smoothstep(-.15,.45,dot(normal,directionalLights[0].direction));float sh=clamp(dot(reflectedLight.directDiffuse,vec3(.33))/(dot(diffuseColor.rgb,vec3(.33))+.02)*.6,0.,1.);outgoingLight+=directionalLights[0].color*fz*wr*sh*(pow(sn,60.)*.018+pow(sn,14.)*.085*diffuseColor.rgb*2.)*(.4+1.2*h2);}\n#endif\noutgoingLight+=rimC*fr*rimK*fz*(.25+.75*smoothstep(-.3,.7,(vec4(normal,0.)*viewMatrix).y))*(.5+h1)*(diffuseColor.rgb*1.3+.03);\nif(vK>1.5){vec3 vd=normalize(vViewPosition),rf=reflect(-vd,normal),up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;float sk=smoothstep(-.05,.75,dot(rf,up));outgoingLight+=vec3(.30,.33,.42)*sk*(.05+.6*pow(1.-max(dot(vd,normal),0.),3.))+vec3(1.,.95,.86)*(.85*smoothstep(.985,.991,dot(normal,normalize(vd*.45+normalize(vH)*.8+up*.34)))+.05*smoothstep(.80,1.,dot(normal,normalize(vd*.4+normalize(vH)*.8-up*.40))));}\n#include <opaque_fragment>",
        );
  };
  m.customProgramCacheKey = () => "deer";
  return m;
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
export function furMesh(geo, rig, tex, { count = 150000, seed = 7 } = {}) {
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
    set(0.021, 0.1, 1.25, 0.32, 1);
    set(0.026, 0.13, 1.25, 0.42, 1.1, ss(0.26, 0.4, x) * ss(0.68, 0.8, y) * (1 - head));
    set(0.026, 0.13, 1.25, 0.4, 1.1, ss(0.2, 0.3, x) * ss(0.86, 0.74, y) * (1 - leg));
    set(0.026, 0.17, 1.2, 0.45, 1.4, ss(-0.4, -0.46, x) * ss(0.6, 0.7, y) * ss(0.13, 0.1, s));
    set(0.0095, 0.09, 0.9, 0.12, 2.8, leg);
    set(mix(0.009, 0.004, muzzle), 0.09, 0.65, 0.12, mix(3.4, 4.8, muzzle), head);
    if (head) K_[0] *= mix(0.3, 1, ss(0.022, 0.05, hypot(x - EYE.x, y - EYE.y)));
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
      eye = X[a] > 0.6 && hypot(X[a] - EYE.x, (X[a + 1] - EYE.y + 0.18 * (X[a] - EYE.x)) * 1.2) < 0.0222;
    if (f > 0.0012 && !eye) {
      kind(X[a], X[a + 1], X[a + 2], top(t), f);
      sum += hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * K_[4];
    }
    cum[t] = sum;
  }
  const px = tex.coat.image,
    cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 192;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  cx.drawImage(px, 0, 0, 256, 192);
  const photo = cx.getImageData(0, 0, 256, 192).data,
    lin = (v) => Math.pow(v / 255, 2.2);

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
  const cell = 0.016,
    grid = new Map(),
    key = (a, b, c) => (floor(a / cell) + 64) * 65536 + (floor(b / cell) + 8) * 256 + floor(c / cell) + 64,
    leaders = floor(count / 14),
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
    if (bone === B.earL || bone === B.earR) [dx, dy, dz] = [-0.26, 0.76, bone === B.earL ? 0.6 : -0.6];
    else if (bone === B.tail) [dx, dy] = [-0.18, -1];
    let m = dx * nx + dy * ny + dz * nz;
    [dx, dy, dz] = [dx - m * nx, dy - m * ny, dz - m * nz];
    const dl = hypot(dx, dy, dz),
      dk = dl > 0.05 ? 1 / dl : 0,
      len = K_[0] * mix(0.62, 1.12, rnd()) * (guard ? 1.25 : 1) * mix(0.35, 1, ss(0.001, 0.0022, f)),
      lift = K_[1] * mix(0.6, 1.4, rnd()) * (guard ? 1.35 : 1),
      lk = 4 * max(best, 0);
    let wx = lean[lk] * 0.15 + bell() * 0.1,
      wy = lean[lk + 1] * 0.15 + bell() * 0.1,
      wz = lean[lk + 2] * 0.15 + bell() * 0.1;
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
      r = mix(at(A.color, 3, 0, u, v, t) * ao, lin(photo[j]) * 1.12 * mix(1, ao, 0.45), pw),
      gr = mix(at(A.color, 3, 1, u, v, t) * ao, lin(photo[j + 1]) * 1.12 * mix(1, ao, 0.45), pw),
      bl = mix(at(A.color, 3, 2, u, v, t) * ao, lin(photo[j + 2]) * 1.12 * mix(1, ao, 0.45), pw),
      grey = r * 0.3 + gr * 0.59 + bl * 0.11,
      tone = mix(0.9, 1.1, lean[lk + 3]) * mix(0.84, 1.16, rnd()) * (guard ? 0.85 : 1);
    data[4 * i] = sqrt(cl(mix(grey, r, 0.72))) * 255;
    data[4 * i + 1] = sqrt(cl(mix(grey, gr, 0.72))) * 255;
    data[4 * i + 2] = sqrt(cl(mix(grey, bl, 0.72))) * 255;
    data[4 * i + 3] = cl(tone - 0.5) * 255;
    size[2 * i] = K_[2] * 0.001 * mix(0.8, 1.2, rnd());
    size[2 * i + 1] = len;
    const w = I[3 * t + (u > 0.5 ? 1 : v > 0.5 ? 2 : 0)];
    for (let q = 0; q < 4; q++) {
      bi[4 * i + q] = A.bi[4 * w + q];
      bw[4 * i + q] = Math.round(A.bw[4 * w + q] * 255);
    }
  }
  const g = new THREE.InstancedBufferGeometry(),
    add = (n, a, w, norm = false) => g.setAttribute(n, new THREE.InstancedBufferAttribute(a, w, norm));
  // x is the side of the blade, y runs from root to tip
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 0.4, 0, 1, 0.4, 0, -1, 0.75, 0, 1, 0.75, 0, 0, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  add("hr", root, 3);
  add("ht", tip, 3);
  add("hn", nrm, 3);
  add("hc", data, 4, true);
  add("hs", size, 2);
  add("hb", bi, 4);
  add("hw", bw, 4, true);
  g.instanceCount = count;

  const nb = BONES.length,
    U = {
      pal: { value: Array.from({ length: nb }, () => new THREE.Vector4()) },
      pz: { value: new Float32Array(nb) },
      wide: { value: 1 },
      px: { value: 1 / 900 },
      calm: { value: 1 },
    };
  const mat = new THREE.ShaderMaterial({
    lights: true,
    fog: true,
    clipping: true,
    uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]), U),
    vertexShader: `
      attribute vec3 hr, ht, hn; attribute vec4 hc, hb, hw; attribute vec2 hs;
      uniform vec4 pal[${nb}]; uniform float pz[${nb}]; uniform float wide, px, calm;
      varying vec3 vCol, vSun;
      struct Hemi { vec3 direction, skyColor, groundColor; };
      struct Sun { vec3 direction, color; };
      #if NUM_HEMI_LIGHTS > 0
        uniform Hemi hemisphereLights[NUM_HEMI_LIGHTS];
      #endif
      #if NUM_DIR_LIGHTS > 0
        uniform Sun directionalLights[NUM_DIR_LIGHTS];
      #endif
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
        varying vec3 vShade;
      #endif
      #include <fog_pars_vertex>
      #include <clipping_planes_pars_vertex>
      void main() {
        vec4 rm = vec4(0.); float rz = 0.;
        for (int i = 0; i < 4; i++) { int b = int(hb[i] + .5); rm += pal[b] * hw[i]; rz += pz[b] * hw[i]; }
        vec2 cs = rm.xy / max(length(rm.xy), 1e-4);
        mat3 mv = mat3(modelViewMatrix);
        vec3 N = normalize(mv * vec3(cs.x * hn.x - cs.y * hn.y, cs.y * hn.x + cs.x * hn.y, hn.z));
        float s = position.y, bow = hs.y * .4;
        vec3 p = hr + ht * s + hn * (bow * s * (1. - s)), t = ht + hn * (bow * (1. - 2. * s));
        vec4 at = vec4(rm.x * p.x - rm.y * p.y + rm.z, rm.y * p.x + rm.x * p.y + rm.w, p.z + rz, 1.);
        vec4 mvPosition = modelViewMatrix * at;
        vec3 V = normalize(-mvPosition.xyz), T = normalize(mv * vec3(cs.x * t.x - cs.y * t.y, cs.y * t.x + cs.x * t.y, t.z));
        if (dot(N, normalize(-(modelViewMatrix * vec4(rm.x * hr.x - rm.y * hr.y + rm.z, rm.y * hr.x + rm.x * hr.y + rm.w, hr.z + rz, 1.)).xyz)) < -.35) { gl_Position = vec4(2., 2., 2., 1.); return; } // hidden behind the body
        vec3 side = normalize(cross(T, V) + 1e-5);
        float w = max(hs.x * wide, -mvPosition.z * px * .85) * (s < .5 ? 1. : 1. - 1.1 * (s - .5));
        mvPosition.xyz += side * (position.x * w * .5);
        gl_Position = projectionMatrix * mvPosition;

        vec3 base = hc.rgb * hc.rgb;
        float tone = mix(1., hc.a + .5, calm);
        base *= tone * mix(.60, 1.10, smoothstep(0., .6, s)) * (1. + calm * (s > .7 && s < .8 ? .22 : 0.) - calm * (s > .9 ? .16 : 0.));
        vec3 col = vec3(0.); vSun = vec3(0.);
        #if NUM_HEMI_LIGHTS > 0
          col += base * mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, .5 + .5 * dot(N, hemisphereLights[0].direction)) * .36;
        #endif
        #if NUM_DIR_LIGHTS > 0
          vec3 L = directionalLights[0].direction, S = directionalLights[0].color, H = normalize(L + V);
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
            vec3 wn = N * mat3(viewMatrix);
            vec4 sc = directionalShadowMatrix[0] * (modelMatrix * at + vec4(wn * .022, 0.));
            vShade = sc.xyz / sc.w - vec3(0., 0., .0006);
          #endif
          float nl = max(0., (dot(N, L) + .18) / 1.18), th = dot(normalize(T + N * (hc.a - .5) * .3), H), sn = sqrt(max(0., 1. - th * th));
          float edge = pow(1. - abs(dot(N, V)), 2.);
          vSun = S * (base * nl * .3183 + (pow(sn, 60.) * .012 + pow(sn, 14.) * .10 * base) * nl * s + base * s * edge * (.10 + .55 * pow(max(0., dot(-L, V)), 3.)));
        #endif
        vCol = col;
        #include <clipping_planes_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vCol, vSun;
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
        varying vec3 vShade;
      #endif
      #include <common>
      #include <fog_pars_fragment>
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        float lit = 1.;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          lit = texture(directionalShadowMap[0], vShade);
        #endif
        gl_FragColor = vec4(vCol + vSun * lit, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.side = THREE.DoubleSide;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.receiveShadow = true;
  m.renderOrder = -1; // before the skin, which then only fills the gaps
  const src = rig.image.data,
    W = rig.image.width * 4;
  // pose the hair like the skin: phase, clip a, clip b and their mix. pixels is how tall one metre is on screen,
  // view is the width of one pixel at one metre
  m.pose = (ph, a, b, w, pixels = 900, view = 1 / 900) => {
    const f = (((ph % 1) + 1) % 1) * FR,
      i = floor(f) % FR,
      k = f - floor(f),
      j = (i + 1) % FR;
    for (let q = 0; q < nb; q++) {
      const v = [0, 0, 0, 0, 0].map((_, e) => {
        const get = (c) => mix(src[(c * FR + i) * W + q * 8 + e], src[(c * FR + j) * W + q * 8 + e], k);
        return mix(get(a), get(b), w);
      });
      U.pal.value[q].set(v[0], v[1], v[2], v[3]);
      U.pz.value[q] = v[4];
    }
    // far away, fewer and wider hairs cover the same skin
    const part = cl(pixels / 620, 0.12, 1);
    g.instanceCount = floor(count * part);
    U.wide.value = 1 / sqrt(part);
    U.px.value = view;
    U.calm.value = mix(0.35, 1, ss(250, 1100, pixels));
  };
  return m;
}
export async function coatTextures(load, hair, coat) {
  const [h, c] = await Promise.all([load(hair), load(coat)]);
  h.wrapS = h.wrapT = THREE.RepeatWrapping;
  c.colorSpace = THREE.SRGBColorSpace;
  h.anisotropy = c.anisotropy = 8;
  return { hair: h, coat: c };
}
export function herdMesh(geo, mat, n) {
  const g = geo.clone();
  g.setAttribute("anim", new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
  g.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3));
  const m = new THREE.InstancedMesh(g, mat, n);
  m.frustumCulled = false;
  return m;
}
