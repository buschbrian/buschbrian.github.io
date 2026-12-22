// Grass, sage and rocks for the life-size ground. All of it is decoration. None of it is surveyed.
import * as THREE from "three";
const { sin, cos, abs, min, max, hypot, PI, floor } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
export const rnd = (i, j, s) => {
  const v = sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453;
  return v - floor(v);
};
export const SUN = new THREE.Vector3(-0.83, 0.47, 0.3).normalize(); // the same sun that lit the ground texture

export function grass(count = 26) {
  // one tuft of bent blades
  const P = [],
    N = [],
    C = [],
    I = [];
  for (let b = 0; b < count; b++) {
    const a = rnd(b, 1, 1) * 6.283,
      r = 0.07 * Math.sqrt(rnd(b, 2, 1)),
      h = 0.2 + 0.24 * rnd(b, 3, 1),
      l = 0.05 + 0.2 * rnd(b, 4, 1),
      w = (0.0045 + 0.004 * rnd(b, 5, 1)) * (count < 20 ? 1.7 : 1),
      x = cos(b * 2.4) * r,
      z = sin(b * 2.4) * r,
      o = P.length / 3,
      t = 0.75 + 0.5 * rnd(b, 6, 1);
    for (let i = 0; i <= 3; i++) {
      const u = i / 3,
        q = w * (1 - u * 0.9),
        c = (0.35 + 0.75 * u) * t;
      for (const s of [1, -1]) {
        P.push(x + cos(a) * l * u * u - sin(a) * q * s, h * (u - 0.18 * u * u * l * 4), z + sin(a) * l * u * u + cos(a) * q * s);
        N.push(cos(a) * 0.3, 0.95, sin(a) * 0.3);
        C.push(c, c, c);
      }
      if (i) {
        const k = o + 2 * i;
        I.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    }
  }
  return geo(P, N, C, I);
}
export function sage(count = 1100) {
  // a rounded shrub of small upturned leaves on a few stems
  const P = [],
    N = [],
    C = [],
    I = [],
    up = new THREE.Vector3(0, 1, 0);
  for (let b = 0; b < count; b++) {
    const y = Math.pow(rnd(b, 1, 2), 0.7),
      a = b * 2.39996,
      r = Math.sqrt(max(0, 1 - ((y - 0.25) * (y - 0.25)) / 0.62)) * (0.72 + 0.28 * rnd(b, 2, 2)),
      lump = 1 + 0.22 * sin(a * 3 + y * 5),
      d = new THREE.Vector3(cos(a) * r, y * 0.82, sin(a) * r),
      n = d.clone().addScaledVector(up, 0.15).normalize(),
      g = n
        .clone()
        .lerp(up, 0.45 + 0.3 * rnd(b, 3, 2))
        .normalize(),
      s = new THREE.Vector3(-sin(a + b), 0.2, cos(a + b)).cross(g).normalize(),
      L = (0.02 + 0.022 * rnd(b, 4, 2)) * Math.sqrt(1000 / count) ** 0.8,
      w = L * 0.17,
      p = d.multiplyScalar(0.36 * lump);
    p.y += 0.03;
    const o = P.length / 3,
      c = (0.38 + 0.62 * y + 0.25 * (r - 0.7)) * (0.75 + 0.5 * rnd(b, 5, 2)) * 1.05;
    for (const [e, f] of [
      [0, 0],
      [0.55, 1],
      [0.55, -1],
      [1, 0],
    ]) {
      const v = p
        .clone()
        .addScaledVector(g, L * e)
        .addScaledVector(s, w * f);
      P.push(v.x, v.y, v.z);
      N.push(n.x, n.y, n.z);
      C.push(c * (0.75 + 0.35 * e), c * (0.75 + 0.35 * e), c * (0.75 + 0.35 * e));
    }
    I.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  }
  for (let b = 0; b < 9; b++) {
    const a = b * 0.7,
      o = P.length / 3;
    for (const [u, w] of [
      [0, 0.012],
      [1, 0.004],
    ])
      for (const s of [1, -1]) {
        P.push(cos(a) * 0.24 * u - sin(a) * w * s, 0.26 * u, sin(a) * 0.24 * u + cos(a) * w * s);
        N.push(cos(a), 0.4, sin(a));
        C.push(0.3, 0.24, 0.2);
      }
    I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
  return geo(P, N, C, I);
}
export function rock(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2),
    p = g.attributes.position,
    c = [];
  const cut = Array.from({ length: 11 }, (_, i) => [
      new THREE.Vector3(rnd(i, seed, 1) - 0.5, rnd(i, seed, 2) - 0.4, rnd(i, seed, 3) - 0.5).normalize(),
      0.55 + 0.3 * rnd(i, seed, 4),
    ]),
    v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of cut) {
      const e = v.dot(n) - d;
      if (e > 0) v.addScaledVector(n, -e);
    }
    v.set(v.x * 0.17, v.y * 0.1 + 0.025, v.z * 0.13);
    p.setXYZ(i, v.x, v.y, v.z);
    const k = 0.7 + 0.4 * cl(v.y / 0.09);
    c.push(k, k, k);
  }
  g.computeVertexNormals();
  g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  g.deleteAttribute("uv");
  return g;
}
export const geo = (P, N, C, I) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  return g;
};
