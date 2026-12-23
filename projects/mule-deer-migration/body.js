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
  "loin",
  "chest",
  "neck1",
  "neck2",
  "neck3",
  "head",
  "jaw",
  "tail",
  "tail2",
  "earL",
  "earR",
  "bladeL",
  "bladeR",
  ...LEGS.flatMap(([n]) => [n + "1", n + "2", n + "3", n + "4"]),
];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
export const J = {
  neck1: [0.27, 0.79],
  neck2: [0.39, 0.905],
  neck3: [0.475, 0.995],
  head: [0.565, 1.085],
  jaw: [0.608, 1.062],
  tail: [-0.493, 0.85],
  tail2: [-0.526, 0.77],
  blade: [0.225, 0.875], // the top of the shoulder blade, which slides on the ribs; F starts at the point of the shoulder
  ear: [0.585, 1.15],
  F: [
    [0.292, 0.69],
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

// ---- body volumes: bone, from, to, radii, sideways squash, blend. A blend of 0 carries on from the volume before it, so
// the joint between them does not swell
export const V = [];
export const filler = (V, link = 0) => (b, a, c, ra, rb, zs = 1, k = 0.03) => V.push({ b: B[b], a, c, ra, rb, zs, k: k || V[V.length - 1].k, link: k ? ++link : link });
const put = filler(V);
// barrel: deepest behind the elbow, drawn up toward the flank
put("chest", [0.2, 0.738, 0], [0.06, 0.728, 0], 0.178, 0.188, 0.63);
put("loin", [0.06, 0.728, 0], [-0.04, 0.743, 0], 0.188, 0.176, 0.7, 0);
put("loin", [-0.04, 0.743, 0], [-0.14, 0.782, 0], 0.176, 0.146, 0.78, 0);
put("pelvis", [-0.14, 0.782, 0], [-0.31, 0.795, 0], 0.146, 0.128, 0.8, 0);
// back: withers, a slight dip, a rise to the hip, then the croup falls away to the tail
put("chest", [0.262, 0.864, 0], [0.18, 0.872, 0], 0.05, 0.052, 0.62, 0.05);
put("chest", [0.18, 0.872, 0], [0.04, 0.861, 0], 0.052, 0.046, 0.8, 0);
put("loin", [0.04, 0.861, 0], [-0.13, 0.873, 0], 0.046, 0.05, 0.95, 0);
put("pelvis", [-0.13, 0.873, 0], [-0.26, 0.882, 0], 0.05, 0.05, 0.9, 0);
put("pelvis", [-0.26, 0.882, 0], [-0.37, 0.859, 0], 0.05, 0.048, 0.95, 0);
put("pelvis", [-0.37, 0.859, 0], [-0.46, 0.818, 0], 0.048, 0.042, 1, 0);
for (const s of [1, -1]) {
  const blade = s > 0 ? "bladeL" : "bladeR";
  // hip bone, pin bone, the top of the haunch between them, and the fold of skin from flank to stifle
  put("pelvis", [-0.235, 0.876, 0.07 * s], [-0.262, 0.852, 0.088 * s], 0.017, 0.02, 1, 0.04);
  put("pelvis", [-0.452, 0.83, 0.036 * s], [-0.468, 0.79, 0.04 * s], 0.03, 0.03, 1, 0.03);
  put("pelvis", [-0.27, 0.82, 0.05 * s], [-0.415, 0.79, 0.046 * s], 0.075, 0.062, 0.86, 0.045);
  put("loin", [-0.12, 0.665, 0.07 * s], [-0.175, 0.632, 0.082 * s], 0.026, 0.022, 0.5, 0.05);
  // ridge down the shoulder blade, with muscle in front of it and behind
  put(blade, [0.212, 0.888, 0.036 * s], [0.276, 0.72, 0.088 * s], 0.014, 0.016, 0.8, 0.03);
  put(blade, [0.17, 0.86, 0.05 * s], [0.225, 0.745, 0.088 * s], 0.028, 0.032, 0.7, 0.035);
}
// muscle from the neck to the point of the shoulder, so the shoulder slides under it as the leg swings
for (const s of [1, -1]) put("chest", [0.312, 0.8, 0.042 * s], [0.3, 0.715, 0.064 * s], 0.042, 0.044, 0.85, 0.05);
put("chest", [0.262, 0.728, 0], [0.18, 0.645, 0], 0.092, 0.088, 0.72, 0.06);
put("neck1", [0.292, 0.755, 0], [0.392, 0.878, 0], 0.083, 0.055, 0.7, 0.06);
put("neck1", [0.262, 0.795, 0], [0.385, 0.895, 0], 0.112, 0.073, 0.62, 0.055);
put("neck1", [0.225, 0.872, 0], [0.385, 0.93, 0], 0.036, 0.036, 0.7, 0.06);
put("neck2", [0.385, 0.895, 0], [0.47, 0.99, 0], 0.073, 0.055, 0.68, 0.045);
put("neck3", [0.47, 0.99, 0], [0.555, 1.075, 0], 0.055, 0.05, 0.76, 0.035);
put("head", [0.597, 1.112, 0], [0.645, 1.096, 0], 0.06, 0.05, 0.9, 0.03);
put("head", [0.65, 1.082, 0], [0.782, 1.008, 0], 0.047, 0.0255, 0.82, 0.026);
put("head", [0.782, 1.007, 0], [0.797, 1.001, 0], 0.025, 0.02, 0.95, 0.012);
put("jaw", [0.615, 1.045, 0], [0.774, 0.981, 0], 0.034, 0.0135, 0.88, 0.017);
for (const s of [1, -1]) {
  // cheek, brow, rim under the eye, root of the ear, wing of the nose, upper lip
  put("head", [0.605, 1.064, 0.028 * s], [0.668, 1.043, 0.018 * s], 0.039, 0.027, 0.76, 0.034);
  put("head", [0.632, 1.131, 0.036 * s], [0.664, 1.125, 0.041 * s], 0.0165, 0.0105, 1, 0.024);
  put("head", [0.642, 1.085, 0.0395 * s], [0.668, 1.082, 0.038 * s], 0.016, 0.0135, 1, 0.02);
  put("head", [0.583, 1.143, 0.039 * s], [0.572, 1.166, 0.057 * s], 0.024, 0.018, 1, 0.02);
  put("head", [0.786, 1.005, 0.0105 * s], [0.799, 1.003, 0.0105 * s], 0.0155, 0.0125, 1, 0.012);
  put("head", [0.765, 0.996, 0.012 * s], [0.792, 0.99, 0.0085 * s], 0.0165, 0.0135, 1, 0.012);
}
for (const [n, s] of LEGS) {
  const p = (x, y, z) => [x, y, z * s];
  // muscle ends well above the knee and the hock; below them a bone in front and a tendon behind
  if (n[0] === "F") {
    put(s > 0 ? "bladeL" : "bladeR", p(0.24, 0.83, 0.062), p(0.277, 0.705, 0.077), 0.036, 0.036, 0.8, 0.05);
    // upper arm, triceps, point of the elbow
    put(n + "1", p(0.278, 0.688, 0.078), p(0.2, 0.575, 0.086), 0.034, 0.042, 0.8, 0.035);
    put(n + "1", p(0.2, 0.715, 0.082), p(0.168, 0.6, 0.087), 0.046, 0.037, 0.72, 0.03);
    put(n + "2", p(0.152, 0.588, 0.084), p(0.164, 0.555, 0.084), 0.014, 0.018, 0.9, 0.03);
    // forearm, narrowing into a flat knee
    put(n + "2", p(0.184, 0.56, 0.086), p(0.194, 0.43, 0.081), 0.043, 0.0225, 0.8, 0.034);
    put(n + "2", p(0.194, 0.43, 0.081), p(0.2, 0.345, 0.078), 0.0225, 0.0176, 0.86, 0);
    put(n + "2", p(0.2, 0.345, 0.078), p(0.2, 0.312, 0.077), 0.0176, 0.0166, 0.93, 0);
    put(n + "3", p(0.2, 0.312, 0.077), p(0.1965, 0.255, 0.0765), 0.0166, 0.0132, 0.96, 0);
    put(n + "3", p(0.1965, 0.255, 0.0765), p(0.192, 0.095, 0.076), 0.0132, 0.0124, 0.94, 0);
    put(n + "2", p(0.203, 0.535, 0.09), p(0.204, 0.42, 0.083), 0.025, 0.0125, 0.8, 0.016);
    put(n + "2", p(0.18, 0.352, 0.078), p(0.1825, 0.33, 0.077), 0.0082, 0.008, 0.8, 0.012);
    put(n + "3", p(0.18, 0.318, 0.077), p(0.1735, 0.1, 0.076), 0.007, 0.0068, 0.78, 0.004);
    put(n + "3", p(0.187, 0.086, 0.076), p(0.19, 0.078, 0.076), 0.0165, 0.016, 0.95, 0.012);
    put(n + "4", p(0.191, 0.077, 0.076), p(0.212, 0.036, 0.076), 0.013, 0.0142, 1, 0.01);
    put(n + "4", p(0.174, 0.069, 0.086), p(0.1695, 0.058, 0.087), 0.005, 0.0036, 1, 0.005);
    put(n + "4", p(0.174, 0.069, 0.066), p(0.1695, 0.058, 0.065), 0.005, 0.0036, 1, 0.005);
    for (const t of [0.0108, -0.0108]) {
      put(n + "4", p(0.203, 0.018, 0.076 + t), p(0.246, 0.0085, 0.076 + t * 0.62), 0.0175, 0.0072, 0.6, 0.004);
      put(n + "4", p(0.214, 0.032, 0.076 + t * 0.8), p(0.232, 0.018, 0.076 + t * 0.75), 0.0125, 0.0095, 0.7, 0.008);
    }
  } else {
    // thigh in front, hamstrings behind; both run on into the gaskin
    put(n + "1", p(-0.3, 0.775, 0.062), p(-0.232, 0.62, 0.084), 0.098, 0.057, 0.62, 0.06);
    put(n + "1", p(-0.4, 0.755, 0.056), p(-0.338, 0.57, 0.08), 0.082, 0.055, 0.66, 0.05);
    put(n + "2", p(-0.222, 0.585, 0.086), p(-0.232, 0.565, 0.085), 0.034, 0.034, 0.8, 0.04); // kneecap
    put(n + "2", p(-0.25, 0.585, 0.084), p(-0.372, 0.44, 0.08), 0.06, 0.0245, 0.7, 0.045);
    put(n + "2", p(-0.372, 0.44, 0.08), p(-0.434, 0.37, 0.079), 0.0245, 0.0188, 0.76, 0);
    put(n + "3", p(-0.434, 0.37, 0.079), p(-0.424, 0.325, 0.079), 0.0188, 0.0165, 0.86, 0);
    put(n + "3", p(-0.424, 0.325, 0.079), p(-0.416, 0.25, 0.0785), 0.0165, 0.0136, 0.92, 0);
    put(n + "3", p(-0.416, 0.25, 0.0785), p(-0.4, 0.1, 0.078), 0.0136, 0.0127, 0.92, 0);
    // the calf, the cord above the hock, the point of the hock and the tendon below it
    put(n + "2", p(-0.33, 0.55, 0.083), p(-0.405, 0.46, 0.08), 0.052, 0.017, 0.6, 0.035);
    put(n + "2", p(-0.405, 0.46, 0.08), p(-0.46, 0.4, 0.079), 0.0125, 0.009, 0.75, 0.008);
    put(n + "2", p(-0.424, 0.425, 0.08), p(-0.446, 0.392, 0.079), 0.012, 0.012, 0.5, 0.008);
    put(n + "3", p(-0.46, 0.402, 0.079), p(-0.447, 0.34, 0.079), 0.0105, 0.0095, 0.85, 0.012);
    put(n + "3", p(-0.447, 0.34, 0.079), p(-0.4185, 0.105, 0.078), 0.0082, 0.007, 0.78, 0.005);
    put(n + "3", p(-0.407, 0.09, 0.078), p(-0.403, 0.083, 0.078), 0.0168, 0.0162, 0.95, 0.012);
    put(n + "4", p(-0.402, 0.082, 0.078), p(-0.38, 0.038, 0.078), 0.0132, 0.0142, 1, 0.01);
    put(n + "4", p(-0.42, 0.072, 0.088), p(-0.424, 0.06, 0.089), 0.005, 0.0036, 1, 0.005);
    put(n + "4", p(-0.42, 0.072, 0.068), p(-0.424, 0.06, 0.067), 0.005, 0.0036, 1, 0.005);
    for (const t of [0.0108, -0.0108]) {
      put(n + "4", p(-0.388, 0.018, 0.078 + t), p(-0.346, 0.0085, 0.078 + t * 0.62), 0.0175, 0.0072, 0.6, 0.004);
      put(n + "4", p(-0.377, 0.032, 0.078 + t * 0.8), p(-0.36, 0.018, 0.078 + t * 0.75), 0.0125, 0.0095, 0.7, 0.008);
    }
  }
}
put("tail", [-0.488, 0.85, 0], [-0.526, 0.77, 0], 0.0165, 0.0135, 0.9, 0.007);
put("tail2", [-0.526, 0.77, 0], [-0.541, 0.65, 0], 0.0135, 0.0095, 0.9, 0);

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
// the opening faces a little forward: c and s turn it about the upright axis
export const EYE = { x: 0.654, y: 1.105, z: 0.0405, r: 0.0178, c: cos(0.3), s: sin(0.3), k: 1 };
export const lids = (EYE) => {
  const { k } = EYE,
    L = [],
    N = 14,
    rim = (i) => {
      const a = (i / N) * 2 * PI,
        up = sin(a) > 0,
        u = 0.0178 * k * cos(a),
        v = (up ? 0.0122 : 0.0094) * k * Math.sign(sin(a)) * Math.pow(abs(sin(a)), 1.1) - 0.18 * u,
        r = EYE.r + 0.0008,
        w = sqrt(max(1e-6, r * r - u * u - v * v));
      return [EYE.x + u * EYE.c + w * EYE.s, EYE.y + v, EYE.z + w * EYE.c - u * EYE.s];
    };
  for (let i = 0; i < N; i++) {
    const t = i < N / 2 ? 0.0024 : 0.0018;
    L.push({ a: rim(i), c: rim(i + 1), ra: t, rb: t, zs: 1, k: 0.004 });
  }
  return L;
};
// the nose is cut flat in front and grooved down the middle; deer.js paints the nostrils, which are finer than the mesh
const snout = (d, x, y, s) => {
    const a = (x - 0.8) * 0.864 - (y - 1) * 0.503,
      e = a - 0.0125,
      g = abs(d - e);
    return max(d, e) + (g < 0.007 ? ((0.007 - g) * (0.007 - g)) / 0.028 : 0) + 0.0011 * exp(-(s * s) / 4e-6) * ss(0, 0.008, a);
  };
const further = (x) => own.long * ss(0.66, 0.76, x); // how much longer the muzzle is here than a deer's
const socket = (d, x, y, z) => {
  const s = abs(z),
    { EYE, LIDS } = own;
  if (x > 0.775) return snout(d, x - 0.864 * further(x), y + 0.503 * further(x), s);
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
    const { k, link } = L[i];
    let e = cone(L[i], x, y, z, fat);
    while (L[i + 1]?.link === link) e = min(e, cone(L[++i], x, y, z, fat));
    const g = abs(d - e);
    if (e < d) d = e;
    if (g < k) d -= (((k - g) * (k - g)) / k) * 0.25;
  }
  return fat ? d : socket(d, x, y, z);
};

// ---- the nose pad: a runs out along the muzzle, u up across its face
export const nose = (x, y, s) => {
  const a = (x - 0.8) * 0.864 - (y - 1) * 0.503,
    u = (x - 0.8) * 0.503 + (y - 1) * 0.864,
    w = u > 0 ? 0.0192 - 0.5 * max(0, u - 0.009) : mix(0.0192, 0.0042, ss(0, -0.015, u));
  return ss(-0.0015, 0.0015, w - s) * ss(-0.002, 0.002, a - mix(0.006, -0.004, ss(-0.006, 0.016, u))) * ss(-0.022, -0.018, u);
};
export const headed = (x, y) => ss(0.565, 0.62, x) * ss(0.9, 0.95, y);

// ---- coat color in rest pose
export const C = (r, g, b) => {
    const c = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
    return [c.r, c.g, c.b];
  },
  cm = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const K = {
  back: C(76, 69, 63),
  side: C(117, 107, 100),
  low: C(107, 97, 90),
  pale: C(196, 185, 170),
  leg: C(140, 127, 115),
  shin: C(119, 106, 95),
  white: C(236, 229, 218),
  dark: C(60, 53, 46),
  black: C(24, 21, 20),
  hoof: C(31, 28, 27),
  lobe: C(150, 124, 112),
  face: C(140, 131, 121),
  crown: C(52, 44, 37),
  brisket: C(72, 65, 57),
  tan: C(128, 114, 102),
  bridge: C(158, 148, 138),
  under: C(164, 152, 138),
  dust: C(170, 149, 124),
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
    ss(-0.34, -0.6, nx + wob * 3) *
    ss(-0.4, -0.435, x) *
    ss(0.59, 0.64, y + wob + s * 0.4) *
    ss(0.88, 0.846, y + s * s * 5) *
    ss(0.1, 0.078, s + wob * 0.6);
  c = cm(c, K.white, rump);
  fur = mix(fur, 0.012, rump);
  if (x < -0.473 && s < 0.034 && y > 0.6 && y < 0.87) {
    const e = mix(-0.495, -0.472, ss(0.8, 0.84, y)),
      t = ss(e, e - 0.014, x) * ss(0.864, 0.846, y);
    c = cm(c, cm(cm(K.pale, K.white, ss(0.86, 0.83, y)), K.black, ss(0.705, 0.688, y + wob * 0.4)), t);
  }
  const nk = ss(0.3, 0.42, x) * ss(0.74, 0.84, y);
  if (nk) {
    c = cm(c, cm(K.side, K.back, ss(0.1, 0.9, ny) * 0.55), nk * 0.8);
    fur = mix(fur, 0.011, nk);
  }
  c = cm(c, K.white, ss(0.47, 0.54, x) * ss(0.9, 0.97, y) * ss(-0.1, -0.5, ny) * ss(0.06, 0.03, s) * 0.85); // throat patch
  const hd = headed(x, y);
  if (hd) {
    let h = K.face;
    const w2 = wob * 0.35;
    // a dark cap that narrows between the eyes, a brown bridge, and a pale muzzle, chin and throat
    h = cm(h, K.crown, ss(0.12, 0.5, ny) * ss(0.011, -0.011, s - mix(-0.006, 0.041, ss(0.73, 0.645, x)) + w2) * 0.92);
    h = cm(h, K.bridge, ss(0.2, 0.7, ny) * ss(0.012, 0.022, s + (x - 0.69) * 0.5) * ss(0.67, 0.7, x) * 0.6);
    h = cm(h, K.pale, ss(0.69, 0.75, x + w2) * ss(0.62, 0.2, ny) * 0.75);
    h = cm(h, K.white, ss(0.0, -0.55, ny) * ss(1.05, 1.0, y - (x - 0.6) * -0.35) * 0.9);
    h = cm(h, K.white, ss(0.735, 0.772, x + w2) * ss(0.7, 0.3, ny) * 0.9);
    const e = hypot(x - EYE.x, y - EYE.y - 0.002, (s - 0.052) * 0.6);
    h = cm(h, K.pale, ss(0.04, 0.029, e) * ss(0.02, 0.026, e) * mix(0.3, 0.62, ss(1.105, 1.118, y)));
    h = cm(h, K.dark, ss(0.0065, 0.002, abs(y - 1.094 + (x - 0.68) * 0.75)) * ss(0.672, 0.68, x) * ss(0.712, 0.695, x) * 0.5); // tear duct
    c = cm(c, h, hd);
    fur = mix(fur, 0.0028, hd);
    fur *= 1 - nose(x, y, s); // deer.js paints the pad itself, pixel by pixel
  }
  // dust on the lower legs, and dried mud in patches there and on the belly
  const mud = max(ss(0.4, 0.1, y), ss(0.63, 0.57, y) * ss(-0.1, -0.6, ny) * 0.6);
  if (mud) c = cm(c, K.dust, mud * mix(0.1, 1, ss(0.42, 0.62, cloud(x * 34, y * 22, z * 34))));
  const hf = ss(0.04, 0.032, y);
  c = cm(c, K.hoof, hf);
  fur *= 1 - hf;
  return [c, fur];
}

// ---- the ears: axis, open side and width, for the left ear with s = 1
export const EARS = { long: 0.22, wide: 0.0525, point: 0.58, torn: 0.13, ax: [-0.2, 0.76, 0.58], fr: [0.78, 0.08, 0.5] };
const A3 = (a) => new THREE.Vector3(...a);
export const earAxes = (s, E = EARS) => {
  const ax = A3([E.ax[0], E.ax[1], E.ax[2] * s]).normalize(),
    fr = A3([E.fr[0], E.fr[1], E.fr[2] * s]);
  fr.addScaledVector(ax, -fr.dot(ax)).normalize();
  return { ax, fr, sd: new THREE.Vector3().crossVectors(ax, fr), base: A3([J.ear[0] - 0.012, J.ear[1] - 0.004, 0.05 * s]) };
};

// ---- muscles that swell under the skin: center line, radius, how far they stand out at full flex and slide along that
// line, in meters. gait.js says how hard each one works. Seven on the left, seven on the right, then the ribs, which breathe.
export const FLEX = [
  { a: [0.25, 0.85], c: [0.294, 0.745], r: 0.05, out: 0.0045, slide: 0.003 }, // front of the shoulder
  { a: [0.176, 0.73], c: [0.158, 0.615], r: 0.06, out: 0.008, slide: 0.006 }, // triceps
  { a: [0.196, 0.54], c: [0.2, 0.44], r: 0.045, out: 0.005, slide: 0.004 }, // forearm
  { a: [-0.24, 0.85], c: [-0.37, 0.825], r: 0.06, out: 0.006, slide: 0.005 }, // rump
  { a: [-0.24, 0.765], c: [-0.23, 0.665], r: 0.068, out: 0.009, slide: 0.006 }, // front of the thigh
  { a: [-0.405, 0.74], c: [-0.355, 0.6], r: 0.07, out: 0.009, slide: 0.006 }, // hamstrings
  { a: [-0.315, 0.535], c: [-0.38, 0.455], r: 0.05, out: 0.006, slide: 0.005 }, // gaskin
];
const RIBS = FLEX.length * 2,
  swell = (x, y, z) => {
    // the strongest muscle less the next one, so two neighbors meet in a groove
    let one = 0,
      two = 0,
      id = 0;
    const s = abs(z),
      put = (v, i) => (v > one ? ((two = one), (one = v), (id = i)) : v > two && (two = v));
    FLEX.forEach(({ a, c, r }, i) => {
      const bx = c[0] - a[0],
        by = c[1] - a[1],
        h = cl(((x - a[0]) * bx + (y - a[1]) * by) / (bx * bx + by * by)),
        d = ((x - a[0] - bx * h) ** 2 + (y - a[1] - by * h) ** 2) / (r * r);
      if (d < 1) put((1 - d) * ss(0.012, 0.045, s), i + (z < 0 ? FLEX.length : 0));
    });
    if (x > -0.2 && x < 0.2) put(ss(0.14, 0.02, x) * ss(-0.18, -0.06, x) * ss(0.56, 0.66, y) * ss(0.88, 0.76, y) * ss(0.05, 0.09, s), RIBS);
    return [id, ss(0, 1.05, one - two)];
  };
// for each point: how the swelling slopes, then the number of the muscle plus its share
export function muscles(P) {
  const out = new Float32Array((P.length / 3) * 4),
    h = 0.002;
  for (let i = 0; i < P.length / 3; i++) {
    const [x, y, z] = [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    if (x > 0.36 || y < 0.36) continue;
    const [id, w] = swell(x, y, z);
    if (!w) continue;
    out.set([[h, 0, 0], [0, h, 0], [0, 0, h]].map(([a, b, c]) => {
      const q = swell(x + a, y + b, z + c);
      return ((q[0] === id ? q[1] : 0) - w) / h;
    }), 4 * i);
    out[4 * i + 3] = id + w * 0.99;
  }
  return out;
}

// ---- mesh the volume (surface nets, then snapped to the true surface)
const rel = (x, y, z) => {
  const r = ss(-0.2, -0.1, x) * ss(0.2, 0.1, x) * ss(0.55, 0.64, y) * ss(0.9, 0.82, y);
  return r ? own.ribs * r * sin((x + 0.38 * (y - 0.7)) * 150) : 0;
};
export function build(cell = 0.008) {
  const { V, EYE, EARS, K, coat } = own,
    fat = cell * 0.95 > 0.0125 ? cell * 0.95 : 0,
    lo = [-0.6, -0.02 - cell, -0.215],
    hi = [0.86, 1.24, 0.215],
    // cells shrink where the detail is: the head, the lower legs, and near the middle plane
    size = fat
      ? [() => 1, () => 1, () => 1]
      : [
          (x) => mix(mix(1, 0.46, max(ss(0.13, 0.16, x) * ss(0.25, 0.22, x), ss(-0.49, -0.465, x) * ss(-0.36, -0.39, x))), 0.37, ss(0.5, 0.58, x)) * (1 - 0.3 * max(ss(0.62, 0.635, x) * ss(0.69, 0.675, x), ss(0.77, 0.785, x))),
          (y) => mix(mix(0.55, 1, ss(0.4, 0.56, y)), 0.37, ss(0.9, 1.0, y)) * (1 - 0.3 * max(ss(1.075, 1.09, y) * ss(1.135, 1.122, y), ss(0.975, 0.985, y) * ss(1.025, 1.015, y))),
          (z) => mix(mix(0.32, 0.5, ss(0.055, 0.07, abs(z))), 1, ss(0.09, 0.14, abs(z))),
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
        const inside = m < -rad * 1.7 - 0.01 && x < 0.77, // the nose is cut into below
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
  const TAIL = V.filter((v) => v.b === B.tail || v.b === B.tail2);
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
    const w = new Map(),
      off = min(...TAIL.map((v) => cone(v, x, y, z, 0))),
      free = ss(0.002, 0.02, off); // the tail hangs clear of the rump it touches at rest
    for (const v of far) {
      const name = BONES[v.b],
        leg = v.b >= B.FL1,
        side = leg ? name[1] : name.startsWith("blade") ? name[5] : "",
        t = leg ? mix(0.01, mix(0.045, 0.065, name[0] === "H" ? ss(-0.42, -0.3, x) : 0), ss(0.42, 0.64, y)) : name.startsWith("tail") ? 0.012 : 0.042;
      let q = exp(-max(cone(v, x, y, z, 0), -0.03) / t);
      if (side) q *= ss(-0.03, 0.03, side === "L" ? z : -z) * free; // a leg does not pull on the other side
      else if (v.b === B.pelvis) q *= mix(1, free, ss(0.85, 0.8, y));
      if (own.hold) q *= own.hold(v.b, x, y);
      if (q > 1e-4) w.set(v.b, max(w.get(v.b) || 0, q));
    }
    // small shares and the fifth largest fade to nothing, so no bone lets go at once, and the rest still add up to one: a
    // sum just below one pulls the skin millimeters away
    const all = [...w.values()].reduce((a, b) => a + b, 0),
      top = [...w].sort((a, b) => b[1] - a[1]),
      least = max(0.012, (top[4]?.[1] || 0) / all),
      o = top.slice(0, 4).map(([b, q]) => [b, max(0, q / all - least)]),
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
    if (x < -0.42 && y > 0.6) ao = max(ao, 0.78 * ss(0.11, 0.07, abs(z))); // the root of the tail lies in white hair, not in shade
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
  const EU = 30,
    EV = 20;
  for (const s of [1, -1]) {
    const { ax, fr, sd, base } = earAxes(s, EARS);
    const pt = (u, v, o) => {
      const w = EARS.wide * Math.pow(sin(PI * Math.pow(cl(u * 0.965 + 0.035), 0.8)), EARS.point) * (1 - 0.12 * u) + 0.004,
        cu = mix(2.15, 0.85, ss(0, 0.6, u)),
        nick = s > 0 ? 1 - EARS.torn * exp(-(((u - 0.66) / 0.028) ** 2)) * ss(0.5, 1, v) : 1, // torn long ago
        a = v * cu,
        R = (w * nick) / sin(min(cu, PI / 2)),
        r = R + o;
      return base
        .clone()
        .addScaledVector(ax, EARS.long * u)
        .addScaledVector(sd, r * sin(a))
        .addScaledVector(fr, R * 0.55 - r * cos(a) + 0.012 * u * u);
    };
    for (const side of [1, -1]) {
      const G = [];
      for (let i = 0; i <= EU; i++)
        for (let j = 0; j <= EV; j++) {
          const u = i / EU,
            v = (j / EV) * 2 - 1,
            // gristle: thick at the root, and the two skins meet at the rim
            thick = mix(0.0036, 0.0016, u) * sqrt(max(0, 1 - Math.pow(max(abs(v), ss(0.8, 1, u)), 6))),
            p = pt(u, v, side > 0 ? thick : -0.0008),
            a = v * mix(2.15, 0.85, ss(0, 0.6, u)),
            n = sd.clone().multiplyScalar(sin(a)).addScaledVector(fr, -cos(a)).multiplyScalar(side);
          const rim = max(ss(mix(0.88, 0.66, u), 0.99, abs(v)), ss(0.8, 0.97, u));
          let c =
            side > 0
              ? cm(EARS.tone || cm(K.side, K.back, 0.45), K.dark, rim * 0.55)
              : cm(cm(K.white, K.lobe, ss(0.62, 0.1, abs(v)) * 0.6 + ss(0.35, 0, u) * 0.3), K.dark, rim * 0.8);
          const q = side > 0 ? 1 : mix(0.42, 1, ss(0, 0.55, u));
          c = c.map((e) => e * q);
          G.push(push(p.toArray(), n.toArray(), c, side > 0 ? 0.004 : 0.006, s > 0 ? B.earL : B.earR, -1));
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
  geo.setAttribute("mus", new THREE.BufferAttribute(muscles(geo.attributes.position.array), 4));
  return geo;
}

// ---- fur: one instance per hair, combed along the body, tips drawn into locks. The hair rides the same bones as the skin.
export const comb = (x, y) => {
  const b = 1 - ss(0.44, mix(0.6, 0.78, ss(-0.2, -0.36, x)), y),
    n = ss(0.26, 0.4, x) * ss(0.7, 0.8, y),
    h = headed(x, y);
  let [u, v] = [mix(-0.86, -0.12, b), mix(-0.42, -1, b)];
  [u, v] = [mix(u, -0.62, n), mix(v, -0.78, n)];
  return [mix(u, -0.95, h), mix(v, 0.45, h)];
};
export const speck = (i, j, k) => {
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
// how near a point is to the line of the mouth, which deer.js paints
const lip = (x, y, a, b) => ss(b, a, abs(y - 0.9835 + (x - 0.79) * 0.42)) * ss(0.728, 0.745, x);
// ---- a season of weather. Where the coat stands up in rough locks, 0 to 1
export const shag = (x, y, z) => {
  const s = abs(z),
    hind = ss(-0.3, -0.42, x),
    where = max(
      ss(0.27, 0.36, x) * ss(0.72, 0.8, y), // neck
      ss(0.2, 0.28, x) * ss(0.84, 0.74, y), // brisket
      ss(0.835, 0.875, y) * ss(0.05, 0.02, s) * mix(0.35, 0.7, ss(-0.1, 0.05, x)), // withers and spine
      ss(0.1, 0.03, hypot(x + 0.15, (y - 0.66) * 0.8)) * 0.9, // fold of the flank
      hind * ss(0.5, 0.62, y) * 0.9, // back of the thigh
    );
  return mix(0.35, 1, where) * ss(0.44, 0.68, cloud(x * 15 + 3, y * 15, z * 15)) * ss(0.42, 0.56, y) * (1 - headed(x, y));
};
// places that rub: x, y, size, and how worn on the left and on the right
const WORN = [
  [0.298, 0.705, 0.05, 0.7, 0.95], // point of the shoulder
  [-0.245, 0.862, 0.042, 0.9, 0.6], // hip
  [0.16, 0.6, 0.036, 0.6, 0.85], // elbow
  [-0.425, 0.715, 0.042, 0.8, 0.5], // edge of the rump
];
const worn = (x, y, z) => {
  let w = 0;
  if (abs(z) > 0.03)
    for (const [a, b, r, l, q] of own.WORN) {
      const d = hypot(x - a, y - b) / r;
      if (d < 1.4) w = max(w, (z > 0 ? l : q) * ss(1, 0.25, d + (cloud(x * 60, y * 60, z * 30) - 0.5) * 0.9));
    }
  return w;
};
// two burrs: on the left of the brisket and the right of the neck
const BURRS = [
  [0.345, 0.742, 1],
  [0.402, 0.868, -1],
];
// how much of the photo shows in the coat on the side of the body
export const PHOTO = 0.6;
// ---- what one kind of animal has of its own. elk.js gives another; if set, more adds to how the hair grows and
// hold says how much of its pull a bone keeps at a point
export const DEER = { V, EYE, LIDS: lids(EYE), EARS, K, WORN, BURRS, PHOTO, coat, comb, shag, long: 0, ribs: 0.0004 };
let own = DEER;
export function hairs(geo, photo, count, seed = 7) {
  const { EYE, K, BURRS, PHOTO, coat, comb, shag, more } = own,
    eyed = (x, s) => (x - EYE.x) * EYE.c - (s - EYE.z) * EYE.s;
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
    if (bone === B.earL || bone === B.earR) return f > 0.005 ? set(mix(0.018, 0.006, ss(1.2, 1.3, y)), 0.2, 0.6, 0.3, 1.8) : set(0.0065, 0.07, 0.65, 0.1, 3.4);
    if (bone === B.tail || bone === B.tail2) return set(mix(0.014, 0.026, ss(0.74, 0.66, y)), 0.1, 0.85, 0.5, 3);
    const s = abs(z),
      hind = ss(-0.15, -0.3, x), // down the thigh the coat shortens slowly, to the hock
      leg = 1 - ss(0.42, mix(0.64, 0.8, hind), y),
      head = headed(x, y),
      muzzle = ss(0.69, 0.78, x);
    set(0.024, 0.075, 0.9, 0.26, 1);
    set(0.019, 0.08, 0.7, 0.3, 1.6, ss(0.26, 0.4, x) * ss(0.68, 0.8, y) * (1 - head));
    set(0.022, 0.085, 0.75, 0.3, 1.4, ss(0.2, 0.3, x) * ss(0.86, 0.74, y) * (1 - leg));
    set(0.024, 0.11, 0.9, 0.3, 1.6, ss(-0.36, -0.46, x) * ss(0.52, 0.76, y) * ss(0.13, 0.1, s));
    set(0.0065, 0.06, 0.6, 0.15, 2.8, leg);
    set(mix(0.0085, 0.0035, muzzle), 0.07, 0.55, 0.15, mix(3.4, 4.8, muzzle), head);
    more?.(set, x, y, z, head, leg);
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
      eu = eyed(X[a], abs(X[a + 2])),
      eye = X[a] > 0.6 && abs(X[a + 2]) > 0.03 && hypot(eu, (X[a + 1] - EYE.y + 0.18 * eu) * 1.35) < 0.0205 * EYE.k;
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
  const cell = 0.019,
    grid = new Map(),
    key = (a, b, c) => (floor(a / cell) + 64) * 65536 + (floor(b / cell) + 8) * 256 + floor(c / cell) + 64,
    leaders = floor(count / 18),
    lean = new Float32Array(leaders * 4),
    rough = new Float32Array(leaders);
  for (let i = 0; i < leaders; i++) {
    const q = key(root[3 * i], root[3 * i + 1], root[3 * i + 2]);
    if (!grid.has(q)) grid.set(q, []);
    grid.get(q).push(i);
    lean.set([bell(), bell(), bell(), rnd()], 4 * i);
    rough[i] = shag(root[3 * i], root[3 * i + 1], root[3 * i + 2]) * mix(0.5, 1.2, rnd());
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
      guard = rnd() < 0.04;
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
    else if (bone === B.tail || bone === B.tail2) [dx, dy] = [-0.18, -1];
    let m = dx * nx + dy * ny + dz * nz;
    [dx, dy, dz] = [dx - m * nx, dy - m * ny, dz - m * nz];
    const dl = hypot(dx, dy, dz),
      dk = dl > 0.05 ? 1 / dl : 0,
      ear = bone === B.earL || bone === B.earR,
      tail = bone === B.tail || bone === B.tail2,
      // a rough lock is longer, stands up and draws together
      wild = best < 0 || ear || tail ? 0 : rough[best],
      free = ear || tail ? 0 : mix(0.3, 1, ss(0.36, 0.52, y)) * (1 - headed(x, y)),
      part = free * ss(0.0035, 0.0095, sqrt(bd)), // the dark line where two locks part
      thin = ear ? 0 : worn(x, y, z),
      burr = BURRS.some(([a, b, q]) => z * q > 0 && hypot(x - a, y - b) < 0.006),
      len = burr ? 0.007 : (1 + 0.4 * wild) * (1 - 0.5 * thin) * mix(1, mix(0.86, 1.16, lean[4 * max(best, 0) + 1] / 3 + 0.5), free) * K_[0] * mix(0.6, 1.15, rnd()) * (guard ? 1.15 : 1) * mix(0.35, 1, ss(0.001, 0.0022, f)),
      lift = burr ? 1.6 * rnd() : (K_[1] + 0.13 * wild) * mix(0.7, 1.3, rnd()) * (guard ? 1.2 : 1),
      lk = 4 * max(best, 0),
      sway = burr ? 0.8 : 0.09 + 0.05 * free + 0.16 * wild;
    let wx = lean[lk] * sway + bell() * 0.07,
      wy = lean[lk + 1] * sway + bell() * 0.07,
      wz = lean[lk + 2] * sway + bell() * 0.07;
    m = wx * nx + wy * ny + wz * nz;
    [wx, wy, wz] = [wx - m * nx, wy - m * ny, wz - m * nz];
    let [qx, qy, qz] = best < 0 || guard ? [0, 0, 0] : [root[3 * best] - x, root[3 * best + 1] - y, root[3 * best + 2] - z];
    m = qx * nx + qy * ny + qz * nz;
    [qx, qy, qz] = [qx - m * nx, qy - m * ny, qz - m * nz];
    const pm = min(1, (len * 0.5) / (hypot(qx, qy, qz) + 1e-9)) * (burr ? 0 : min(0.75, K_[3] + 0.16 * free + 0.25 * wild));
    tip[3 * i] = (dx * dk + wx + nx * lift) * len + qx * pm;
    tip[3 * i + 1] = (dy * dk + wy + ny * lift) * len + qy * pm;
    tip[3 * i + 2] = (dz * dk + wz + nz * lift) * len + qz * pm;
    // hairs on the line of the mouth sink under the skin, so the line stays whole from far off
    const sunk = 0.004 * lip(x - 0.864 * further(x), y + 0.503 * further(x), 0.0026, 0.0036) * headed(x, y);
    if (sunk) for (let q = 0; q < 3; q++) root[3 * i + q] -= nrm[3 * i + q] * sunk;
    if (burr) for (let q = 0; q < 3; q++) root[3 * i + q] += nrm[3 * i + q] * 0.012; // caught in the tips of the coat
    // color: the skin's own, or the photo where the side of the body faces it
    const pw =
        PHOTO *
        ss(0.3, 0.8, abs(nz)) *
        (1 - ss(0.84, 0.925, y)) *
        (nz * z > -0.002 ? 1 : 0) *
        (1 - ss(0.15, 0.35, x)) *
        ss(0.38, 0.48, y) *
        ss(-0.53, -0.4, x),
      ao = at(A.ao, 1, 0, u, v, t),
      j = (cl(floor(((1 - y) / 0.768) * 192), 0, 191) * 256 + cl(floor(((x + 0.6) / 1.024) * 256), 0, 255)) * 4,
      // the photo gives light and dark; most of its color gives way to the gray-brown of a winter coat
      ph = [lin(photo[j]), lin(photo[j + 1]), lin(photo[j + 2])],
      pl = ph[0] * 0.3 + ph[1] * 0.59 + ph[2] * 0.11,
      // each hair takes the color of a spot close by, so one zone grades into the next
      jit = bone === B.tail || bone === B.tail2 || headed(x, y) > 0.5 ? 0.0035 : 0.011,
      own =
        bone === B.earL || bone === B.earR
          ? [0, 1, 2].map((i) => at(A.color, 3, i, u, v, t))
          : coat(x + bell() * jit, y + bell() * jit, z + bell() * jit, nx + bell() * 0.14, ny + bell() * 0.14, nz)[0],
      pale = burr ? 0 : thin * 0.55,
      [r, gr, bl] = [1.07, 0.99, 0.96].map((q, i) => mix(own[i] * ao, mix(pl * q, ph[i], 0.3) * 1.08 * mix(1, ao, 0.8), pw)).map((q, i) => (burr ? K.tan[i] * 0.7 : mix(q, K.under[i] * ao, pale))),
      grey = r * 0.3 + gr * 0.59 + bl * 0.11,
      // tone runs in streaks along the lie of the coat; one hair hardly differs from the next
      lie = dx * dk * x + dy * dk * y + dz * dk * z,
      across = dy * dk * x - dx * dk * y,
      long = 1 - max(0.45 * (1 - ss(0.4, 0.58, y)), 0.7 * headed(x, y)),
      streak = (cloud(lie * 24, across * 85, z * 40) - 0.5) * 0.2 + (cloud(lie * 9, across * 26, z * 14 + 7) - 0.5) * 0.16,
      tone = 1 + long * (streak + mix(-0.13, 0.13, lean[lk + 3]) - 0.04 * wild - 0.22 * part) + mix(-1, 1, rnd()) * mix(0.12, 0.07, free) - (guard ? 0.05 * long : 0);
    // each lock catches the light its own way, so the coat reads as hair from a few meters off
    const tilt = 0.27 * free;
    let [ax, ay, az] = [nx + lean[lk] * tilt, ny + lean[lk + 1] * tilt, nz + lean[lk + 2] * tilt];
    const al = hypot(ax, ay, az);
    nrm.set([ax / al, ay / al, az / al], 3 * i);
    data[4 * i] = sqrt(cl(mix(grey, r, 0.95))) * 255;
    data[4 * i + 1] = sqrt(cl(mix(grey, gr, 0.95))) * 255;
    data[4 * i + 2] = sqrt(cl(mix(grey, bl, 0.95))) * 255;
    data[4 * i + 3] = cl(tone - 0.5) * 255;
    size[2 * i] = (burr ? 2.2 : K_[2]) * 0.001 * mix(0.8, 1.2, rnd());
    size[2 * i + 1] = len;
    const w = I[3 * t + (u > 0.5 ? 1 : v > 0.5 ? 2 : 0)];
    for (let q = 0; q < 4; q++) {
      bi[4 * i + q] = A.bi[4 * w + q];
      bw[4 * i + q] = Math.round(A.bw[4 * w + q] * 255);
    }
    // the shares must add up to one, or the hair floats millimeters off the skin
    bw[4 * i] += 255 - bw[4 * i] - bw[4 * i + 1] - bw[4 * i + 2] - bw[4 * i + 3];
  }
  return { root, tip, nrm, data, size, bi, bw };
}

export function make({ cell, count, photo }, as = DEER) {
  own = as;
  try {
    const geo = build(cell),
      hair = count ? hairs(geo, photo, count) : null;
    if (hair) hair.mus = muscles(hair.root);
    return {
      index: geo.index.array,
      skin: Object.entries(geo.attributes).map(([name, a]) => [name, a.array, a.itemSize]),
      hair,
    };
  } finally {
    own = DEER;
  }
}
export const serve = (as) => {
  if (typeof document === "undefined" && typeof postMessage === "function")
    onmessage = (e) => {
      const o = make(e.data, as);
      postMessage(o, [o.index.buffer, ...o.skin.map((s) => s[1].buffer), ...Object.values(o.hair || {}).map((a) => a.buffer)]);
    };
};
serve(DEER);
