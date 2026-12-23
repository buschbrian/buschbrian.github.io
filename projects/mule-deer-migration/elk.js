// A cow elk in her winter coat, on the skeleton and the walk of the mule deer in body.js. Same units; at a scale of 1.4 she stands about 1.37 m at the shoulder.
// deer.js runs this file in its worker in place of body.js.
import { B, BONES, C, DEER, EARS, EYE, V as DOE, cloud, cm, comb, filler, headed, lids, mix, nose, serve, shag, ss } from "./body.js";
const { abs, max, sin, hypot } = Math;

// ---- body volumes, laid out as in body.js
const V = [],
  put = filler(V);
// a deep chest and a full belly, only a little drawn up at the flank
put("chest", [0.2, 0.712, 0], [0.06, 0.705, 0], 0.2, 0.212, 0.66);
put("loin", [0.06, 0.705, 0], [-0.04, 0.717, 0], 0.212, 0.204, 0.74, 0);
put("loin", [-0.04, 0.717, 0], [-0.14, 0.742, 0], 0.204, 0.182, 0.8, 0);
put("pelvis", [-0.14, 0.742, 0], [-0.32, 0.785, 0], 0.182, 0.138, 0.84, 0);
// high withers, a level back, and a croup that falls away late
put("chest", [0.262, 0.884, 0], [0.18, 0.899, 0], 0.056, 0.056, 0.7, 0.06);
put("chest", [0.18, 0.899, 0], [0.04, 0.866, 0], 0.056, 0.052, 0.85, 0);
put("loin", [0.04, 0.866, 0], [-0.13, 0.864, 0], 0.052, 0.055, 1, 0);
put("pelvis", [-0.13, 0.864, 0], [-0.26, 0.872, 0], 0.055, 0.056, 1, 0);
put("pelvis", [-0.26, 0.872, 0], [-0.38, 0.852, 0], 0.056, 0.054, 1.05, 0);
put("pelvis", [-0.38, 0.852, 0], [-0.462, 0.812, 0], 0.054, 0.046, 1.1, 0);
for (const s of [1, -1]) {
  const blade = s > 0 ? "bladeL" : "bladeR";
  put("pelvis", [-0.225, 0.858, 0.066 * s], [-0.27, 0.834, 0.086 * s], 0.026, 0.032, 1, 0.08);
  put("pelvis", [-0.45, 0.825, 0.042 * s], [-0.466, 0.785, 0.048 * s], 0.034, 0.034, 1, 0.035);
  put("pelvis", [-0.27, 0.81, 0.056 * s], [-0.415, 0.78, 0.054 * s], 0.084, 0.07, 0.88, 0.05);
  put("loin", [-0.12, 0.625, 0.078 * s], [-0.178, 0.6, 0.088 * s], 0.036, 0.03, 0.55, 0.06);
  put(blade, [0.212, 0.895, 0.042 * s], [0.276, 0.725, 0.104 * s], 0.02, 0.022, 0.85, 0.04);
  put(blade, [0.165, 0.86, 0.06 * s], [0.225, 0.735, 0.104 * s], 0.036, 0.04, 0.72, 0.045);
  put("chest", [0.318, 0.8, 0.05 * s], [0.306, 0.7, 0.07 * s], 0.052, 0.052, 0.88, 0.06);
}
put("chest", [0.282, 0.705, 0], [0.17, 0.62, 0], 0.112, 0.112, 0.74, 0.07);
// a heavy neck that runs straight from the throat to the brisket
put("neck1", [0.31, 0.752, 0], [0.41, 0.865, 0], 0.1, 0.082, 0.68, 0.07);
put("neck1", [0.272, 0.79, 0], [0.392, 0.892, 0], 0.135, 0.1, 0.62, 0.06);
put("neck1", [0.225, 0.888, 0], [0.392, 0.948, 0], 0.045, 0.044, 0.75, 0.07);
put("neck2", [0.392, 0.892, 0], [0.478, 0.985, 0], 0.1, 0.077, 0.66, 0.05);
put("neck3", [0.478, 0.985, 0], [0.56, 1.072, 0], 0.077, 0.066, 0.74, 0.04);
put("neck3", [0.515, 0.97, 0], [0.6, 1.042, 0], 0.066, 0.055, 0.7, 0.06);
const LONG = 0.034, // how much longer the muzzle is than the doe's, and a point on her muzzle moved out by that
  SLIM = 0.8, // a wider nose is painted as the doe's, drawn in by this
  tip = (x, y, z = 0) => [x + 0.864 * LONG, y - 0.503 * LONG, z];
// a long head with a flat line from brow to nose
put("head", [0.592, 1.107, 0], [0.65, 1.085, 0], 0.06, 0.053, 0.86, 0.03);
put("head", [0.65, 1.079, 0], tip(0.78, 1.008), 0.051, 0.033, 0.76, 0.03);
put("head", [0.655, 1.108, 0], tip(0.768, 1.025), 0.0265, 0.019, 1.1, 0.03);
put("head", tip(0.78, 1.007), tip(0.797, 1), 0.032, 0.025, 0.92, 0.014);
put("jaw", [0.617, 1.034, 0], tip(0.774, 0.979), 0.043, 0.0175, 0.84, 0.02);
for (const s of [1, -1]) {
  put("head", [0.607, 1.06, 0.027 * s], [0.68, 1.035, 0.019 * s], 0.044, 0.032, 0.76, 0.036);
  put("head", [0.63, 1.118, 0.039 * s], [0.668, 1.111, 0.041 * s], 0.0155, 0.011, 1, 0.026);
  put("head", [0.64, 1.083, 0.041 * s], [0.668, 1.078, 0.039 * s], 0.016, 0.0135, 1, 0.022);
  put("head", [0.668, 1.066, 0.034 * s], [0.735, 1.035, 0.024 * s], 0.0135, 0.01, 1, 0.022);
  put("head", [0.583, 1.14, 0.04 * s], [0.572, 1.158, 0.056 * s], 0.024, 0.014, 1, 0.026);
  put("head", tip(0.785, 1.005, 0.012 * s), tip(0.799, 1.003, 0.012 * s), 0.0175, 0.014, 1, 0.013);
  put("head", tip(0.763, 0.996, 0.0135 * s), tip(0.792, 0.99, 0.01 * s), 0.0185, 0.0152, 1, 0.013);
}
// the doe's legs, sturdier; the hooves are raised by what they gain, so they still stand on the ground
const thick = (y) => (y < 0.04 ? 1.16 : mix(1.36, 1.3, ss(0.36, 0.58, y)) + 0.16 * ss(0.29, 0.32, y) * ss(0.41, 0.36, y));
for (const v of DOE.filter((v) => v.b >= B.FL1 || BONES[v.b].startsWith("blade"))) {
  if (v.b < B.FL1 && v.a[1] !== 0.83) continue; // of the shoulder blade, only the muscle over the arm
  const toe = BONES[v.b].endsWith("4"),
    sole = v.a[1] < 0.02,
    claw = v.ra === 0.005,
    [ra, rb] = [v.ra * (sole ? 1.02 : claw ? 1.1 : thick(v.a[1])), v.rb * (sole ? 1.5 : claw ? 1.1 : thick(v.c[1]))],
    at = ([x, y, z], r, r0) => [x, y < 0.04 ? y + r - r0 : y, Math.sign(z) * (0.077 + (abs(z) - 0.077) * (toe ? 1.3 : 1) + 0.014 * ss(0.5, 0.66, y))];
  V.push({ ...v, a: at(v.a, ra, v.ra), c: at(v.c, rb, v.rb), ra, rb, link: v.link + 1000 });
}
put("tail", [-0.486, 0.852, 0], [-0.512, 0.775, 0], 0.023, 0.013, 1, 0.006);

// ---- coat
const K = {
  ...DEER.K,
  back: C(130, 118, 106),
  side: C(164, 148, 128),
  low: C(126, 110, 94),
  belly: C(52, 42, 35),
  nape: C(86, 70, 57),
  mane: C(45, 34, 27),
  leg: C(61, 50, 42),
  hock: C(100, 87, 73),
  rump: C(208, 188, 152),
  tail: C(168, 138, 102),
  edge: C(74, 57, 45),
  face: C(100, 86, 74),
  nose: C(36, 30, 28),
  crown: C(66, 53, 44),
  dark: C(50, 40, 33),
  pale: C(158, 142, 122),
  white: C(178, 165, 145),
  lobe: C(140, 116, 98),
  under: C(176, 158, 134),
};
// how far a point lies ahead of the line where the mane ends at the shoulder, and how near the throat it is, 0 to 1
const ahead = (x, y) => x - 0.262 - max(0, 0.93 - y) * 0.27,
  throat = (x, y) => ss(-0.05, -0.2, y - 0.94 - (x - 0.24) * 0.68);
function coat(x, y, z, nx, ny) {
  const s = abs(z),
    wob = 0.007 * sin(x * 21 + y * 13 + s * 9) + 0.005 * sin(y * 37 - x * 17),
    hind = ss(-0.12, -0.24, x),
    blot = cloud(x * 9 + 2, y * 9, z * 9) - 0.5;
  let fur = 0.009,
    c = cm(K.low, K.side, ss(0.56, 0.74, y + wob + blot * 0.08));
  c = cm(c, K.back, ss(0.84, 0.94, y + wob) * ss(-0.1, 0.7, ny) * 0.8);
  // the hollows behind the shoulder and in front of the haunch
  const dip = max(ss(0.045, 0, abs(x - 0.115 - (y - 0.7) * 0.25)) * ss(0.84, 0.72, y), ss(0.05, 0, abs(x + 0.165 - (y - 0.7) * 0.3)) * ss(0.8, 0.68, y)) * ss(0.05, 0.09, s);
  c = c.map((q) => q * (1 + 0.16 * blot) * (1 - 0.24 * dip));
  // dark underneath, from the brisket back to the flank
  c = cm(c, K.belly, ss(-0.3, -0.75, ny) * ss(0.64, 0.56, y) * ss(-0.3, -0.2, x) * 0.92);
  // dark legs; on the hind leg the tan of the thigh reaches down to the stifle
  const leg = ss(mix(0.6, 0.62, hind), mix(0.5, 0.46, hind), y + wob);
  if (leg) {
    c = cm(c, cm(K.leg, K.hock, hind * ss(0.42, 0.34, y) * ss(0.06, 0.14, y) * ss(0.5, -0.5, nx) * 0.75), leg * 0.95);
    fur = mix(fur, 0.0026, leg);
  }
  // the rump patch climbs over the tail and has a dark edge
  const e = x + 0.372 + 0.56 * s + 0.04 * ss(0.8, 0.6, y) + wob * 0.8,
    down = ss(0.56, 0.6, y - s * 0.5 + wob);
  c = cm(c, K.edge, ss(0.05, 0.004, e) * ss(-0.03, -0.01, e) * down * mix(0.7, 0.12, ss(0.7, 0.86, y)));
  c = cm(c, K.rump, ss(0.006, -0.012, e) * down);
  if (x < -0.476 && s < 0.03 && y > 0.75) c = cm(c, K.tail, ss(0.03, 0.022, s) * ss(0.88, 0.85, y) * 0.85);
  const nk = ss(-0.012, 0.012, ahead(x, y) + wob * 0.9 + (cloud(x * 26, y * 26, z * 26) - 0.5) * 0.036) * ss(0.56, 0.6, y);
  if (nk) {
    c = cm(c, cm(K.nape, K.mane, throat(x, y + wob)).map((q) => q * (1 + 0.3 * blot)), nk);
    fur = mix(fur, 0.012, nk);
  }
  const hd = headed(x, y);
  if (hd) {
    const w = wob * 0.35;
    let h = cm(K.face, K.crown, ss(0.0, 0.6, ny + blot * 0.6) * mix(1, 0.7, ss(0.68, 0.76, x))).map((q) => q * (1 + 0.35 * blot));
    h = cm(h, K.dark, ss(0.0, -0.6, ny) * ss(0.72, 0.66, x) * 0.75);
    h = cm(h, K.dark, ss(0.71, 0.79, x + w) * ss(-0.2, 0.3, ny) * 0.55);
    h = cm(h, K.pale, ss(0.755, 0.785, x + w) * ss(0.985, 0.972, y + (x - 0.79) * 0.4) * 0.75); // chin
    const q = hypot(x - EYES.x, y - EYES.y - 0.001, (s - 0.052) * 0.6);
    h = cm(h, K.pale, ss(0.032, 0.022, q) * mix(0.42, 0.2, ss(1.09, 1.11, y)));
    h = cm(h, K.dark, ss(0.0065, 0.002, abs(y - 1.09 + (x - 0.68) * 0.75)) * ss(0.668, 0.676, x) * ss(0.712, 0.695, x) * 0.7);
    const m = LONG * ss(0.66, 0.76, x),
      [a, b] = [x - 0.864 * m, y + 0.503 * m];
    h = cm(h, K.nose, ss(-0.03, -0.01, (a - 0.8) * 0.864 - (b - 1) * 0.503) * ss(-0.014, -0.004, (a - 0.8) * 0.503 + (b - 1) * 0.864) * 0.9); // black around the nostrils
    c = cm(c, h, hd);
    fur = mix(fur, 0.003, hd) * (1 - nose(a, b, s * SLIM));
  }
  const mud = ss(0.36, 0.08, y);
  if (mud) c = cm(c, K.dust, mud * mix(0.03, 0.22, ss(0.45, 0.65, cloud(x * 34, y * 22, z * 34))));
  const hoof = max(ss(0.046, 0.039, y), ss(0.078, 0.072, y) * ss(0.176, 0.171, hind ? x + 0.594 : x)); // and the dewclaws
  return [cm(c, K.hoof, hoof), fur * (1 - hoof)];
}

// ---- eyes, ears and hair
const EYES = { ...EYE, y: 1.102, z: 0.0432, r: 0.0148, k: 0.83 },
  // long hair on the neck, longest under the throat, that hangs more than it lies back
  more = (set, x, y, z, head, leg) => {
    const m = ss(-0.01, 0.014, ahead(x, y)) * ss(0.56, 0.62, y) * ss(1.14, 1.07, y) * (1 - head),
      t = throat(x, y) * (1 - 0.6 * ss(0.06, 0.11, abs(z)));
    set(0.028, 0.08, 1.1, 0.3, 1.1, (1 - leg) * (1 - head));
    set(mix(0.028, 0.06, t), mix(0.1, 0.13, t), mix(1.1, 1.5, t), 0.42, mix(1.4, 2.2, t), m);
    set(0.02, 0.06, 0.95, 0.24, 1.5, ss(-0.4, -0.44, x) * ss(0.56, 0.66, y));
  };
export const ELK = {
  V,
  EYE: EYES,
  LIDS: lids(EYES),
  EARS: { ...EARS, long: 0.136, wide: 0.036, point: 0.66, torn: 0, tone: C(104, 90, 77), ax: [-0.24, 0.66, 0.68], fr: [0.55, 0.05, 0.8] },
  K,
  WORN: [],
  BURRS: [],
  PHOTO: 0,
  long: LONG,
  slim: SLIM,
  ribs: 0.00005,
  coat,
  comb: (x, y) => {
    const [u, v] = comb(x, y),
      m = ss(-0.01, 0.03, ahead(x, y)) * throat(x, y) * (1 - headed(x, y));
    return [mix(u, -0.3, m), mix(v, -1, m)];
  },
  shag: (x, y, z) => shag(x, y, z) * ss(1.17, 1.09, y) * (1 + 0.5 * ss(0, 0.02, ahead(x, y))),
  more,
  // the heavy neck does not pull on the face, nor the jaw on the eye, or the lids would slide off the eyeball
  hold: (b, x, y) => (b < B.neck1 || b > B.jaw || b === B.head ? 1 : 1 - (b === B.jaw ? ss(1.05, 1.08, y) : ss(0.585, 0.635, x) * ss(0.97, 1.03, y))),
};
serve(ELK);
