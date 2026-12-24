// The plants of Grand Wash, grown in code: Utah juniper, singleleaf ash, buffaloberry, Apache plume, sagebrush, rabbitbrush,
// green ephedra and dry grass. Twigs come from one sheet (twigs.js) and hang on grown branches. The junipers, sagebrush,
// grass, bark and fallen wood came from the mule deer scene. Which plants belong here is from the park's plant pages.
import * as THREE from "three";
import { ACROSS, CUT, DOWN, SHEET, TILE, drawTwigs, rnd } from "./twigs.js";
const { sin, cos, min, max, hypot, floor, sqrt, exp, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  ss = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  V3 = THREE.Vector3,
  up = new V3(0, 1, 0);

export async function twigSheet() {
  let work = null;
  const { levels, bump, w, h } = await new Promise((done, fail) => {
    work = new Worker(new URL("./twigs.js", import.meta.url), { type: "module" });
    work.onmessage = (e) => done(e.data);
    work.onerror = fail;
  }).catch(drawTwigs);
  work?.terminate();
  const map = new THREE.DataTexture(levels[0].data, w, h, THREE.RGBAFormat);
  map.mipmaps = levels;
  map.colorSpace = THREE.SRGBColorSpace;
  const turn = new THREE.DataTexture(bump, w, h, THREE.RGBAFormat);
  turn.generateMipmaps = true;
  for (const t of [map, turn]) {
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }
  return { map, turn };
}

// ---- growing
function sprout(seed) {
  const P = [],
    N = [],
    C = [],
    U = [],
    K = [],
    I = [];
  let q = 0;
  const R = () => rnd(q++, seed, 71),
    B = () => R() + R() - 1,
    dir = () => new V3(B(), B(), B());
  // a square of the twig sheet: root point, the way it grows, its size, the way its light falls
  const card = (n, p, g, L, normal, tint, wide = 1, side) => {
    const o = P.length / 3,
      s = side || new V3().crossVectors(g, dir()).normalize(),
      flip = R() < 0.5 ? 1 : -1,
      u0 = (n % ACROSS) / ACROSS,
      v0 = floor(n / ACROSS) / DOWN,
      in_ = 3 / TILE;
    for (const [f, e] of [
      [-1, 0],
      [1, 0],
      [-1, 1],
      [1, 1],
    ]) {
      const k = L * 0.5 * f * wide;
      P.push(p.x + g.x * L * e + s.x * k, p.y + g.y * L * e + s.y * k, p.z + g.z * L * e + s.z * k);
      const m = normal
        .clone()
        .addScaledVector(s, 0.35 * f)
        .addScaledVector(g, 0.3 * e)
        .normalize();
      N.push(m.x, m.y, m.z);
      C.push(...tint.map((v) => v * mix(0.62, 1.12, e)));
      U.push(u0 + mix(in_, 1 - in_, (f * flip + 1) / 2) / ACROSS, v0 + mix(in_, 1 - in_, e) / DOWN);
      K.push(0, 0);
    }
    I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  };
  // a stem. Its bark is laid out in cells: some number round it, and as many along it as keeps them in shape. The first
  // and last side share a place, so the pattern closes without a seam. flute presses grooves into the stem
  const tube = (pts, rad, sides, tint, cells = 3, flute = 0) => {
    const o = P.length / 3,
      n = pts.length,
      thin = 0.35 * max(...rad),
      turn = R() * 6,
      row = sides + 1;
    let s = null,
      v = R() * 90;
    pts.forEach((p, i) => {
      const d = pts[min(n - 1, i + 1)]
        .clone()
        .sub(pts[max(0, i - 1)])
        .normalize();
      s = s
        ? s.addScaledVector(d, -s.dot(d)).normalize()
        : new V3().crossVectors(d, Math.abs(d.y) > 0.9 ? new V3(1, 0, 0) : up).normalize();
      const t = new V3().crossVectors(d, s),
        c = typeof tint === "function" ? tint(i / (n - 1)) : tint;
      if (i) v += (p.distanceTo(pts[i - 1]) * cells) / (2 * PI * max(thin, (rad[i] + rad[i - 1]) / 2));
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * 2 * PI,
          w = 3 * a + turn + i * 0.35,
          x = 5 * a - 2 * turn + i * 0.22,
          r = rad[i] * (1 + flute * (sin(w) + 0.45 * sin(x))),
          m = s.clone().multiplyScalar(cos(a)).addScaledVector(t, sin(a)),
          b = flute * (3 * cos(w) + 2.25 * cos(x)),
          f = s
            .clone()
            .multiplyScalar(cos(a) + b * sin(a))
            .addScaledVector(t, sin(a) - b * cos(a))
            .normalize();
        P.push(p.x + m.x * r, p.y + m.y * r, p.z + m.z * r);
        N.push(f.x, f.y, f.z);
        C.push(...c);
        U.push(0.0005, 0.001);
        K.push(2 * cells + k / sides, v);
        if (i && k < sides) {
          const a0 = o + (i - 1) * row + k;
          I.push(a0, a0 + row, a0 + 1, a0 + 1, a0 + row, a0 + row + 1);
        }
      }
    });
  };
  const bend = (a, b, mid, n) => {
    const c = a.clone().lerp(b, 0.5).add(mid);
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      return a
        .clone()
        .multiplyScalar((1 - t) * (1 - t))
        .addScaledVector(c, 2 * t * (1 - t))
        .addScaledVector(b, t * t);
    });
  };
  const done = () => {
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of [
      ["position", P, 3],
      ["normal", N, 3],
      ["color", C, 3],
      ["uv", U, 2],
      ["rind", K, 2],
    ])
      g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    g.setIndex(I);
    return g;
  };
  return { R, B, dir, card, tube, bend, done };
}
// how much open sky each clump sees past the others
const sky = (list, reach) =>
  list.map((a) => {
    let s = 0;
    for (const b of list) {
      const x = b.p.x - a.p.x,
        y = b.p.y - a.p.y,
        z = b.p.z - a.p.z,
        l = hypot(x, y, z);
      if (l < 1e-5 || l > reach * 4) continue;
      s += max(0, (x * a.d.x + z * a.d.z) * 0.8 + y * 1.1 + 0.12 * l) / l / (1 + (l / reach) * (l / reach));
    }
    return s;
  });
const lin = (h) => new THREE.Color(h).toArray();

// a unit juniper: one across and one tall. Every level grows the same skeleton from a seed, so a far tree keeps the
// outline of the near one: stems from one root, boughs that end in masses, and masses made of upright tufts
export function juniper(level = 0, seed = 1) {
  const { R, B, dir, card, tube, bend, done } = sprout(seed),
    bark = lin(level ? "#706f64" : "#89867b"),
    pale = lin("#bdb3a0");
  let q = 0;
  const r = () => rnd(q++, seed, 83),
    b = () => r() + r() - 1,
    v = () => new V3(b(), b(), b()),
    lop = r() * 6.28,
    [w2, w3] = [r() * 6.28, r() * 6.28],
    // how far the crown reaches at a height, more on one side than the other
    reach = (a, y) =>
      0.46 *
      sqrt(max(0.03, 1 - (y > 0.36 ? ((y - 0.36) / 0.62) ** 2 : 0.2 * ((0.36 - y) / 0.36) ** 2))) *
      (1 + 0.17 * cos(a - lop) + 0.1 * sin(2 * a + w2) + 0.1 * sin(3 * a + w3 + 4 * y)),
    stems = [],
    masses = [],
    tufts = [];
  for (let i = 0, n = 4 + floor(2 * r()); i < n; i++) {
    const a = (i / n) * 6.28 + 0.8 * b(),
      out = new V3(cos(a), 0, sin(a)),
      h = 0.4 + 0.36 * r(),
      wide = 0.1 + 0.16 * r(),
      side = new V3(-out.z, 0, out.x),
      k = r() * 6;
    stems.push({
      fat: 0.021 + 0.013 * r(),
      line: Array.from({ length: 9 }, (_, j) => {
        const t = j / 8;
        return new V3(0, -0.03 + h * t ** 1.15, 0)
          .addScaledVector(out, 0.028 + wide * sin(1.35 * t) + 0.018 * sin(5 * t + k) * t)
          .addScaledVector(side, 0.045 * sin(4.2 * t + 2 * k) * t + 0.018 * b() * (j ? 1 : 0));
      }),
    });
  }
  // these crowns are open: some of the masses are missing, and sky shows between the rest
  for (let i = 0; i < 24; i++) {
    const t = (i + 0.5) / 24,
      y = 0.05 + 0.77 * t ** 1.3 + 0.05 * b(),
      a = i * 2.39996 + 0.9 * b(),
      size = 0.075 + 0.1 * r() ** 1.5,
      far = max(0, reach(a, y) - size * 0.8) * (0.8 + 0.2 * r());
    if (r() > 0.3) masses.push({ p: new V3(cos(a) * far, y, sin(a) * far), size: size * 0.92 });
  }
  for (let i = 0; i < 3; i++) masses.push({ p: new V3(0.1 * b(), 0.7 + 0.075 * i + 0.03 * b(), 0.1 * b()), size: 0.12 - 0.012 * i });
  // every stem ends in leaves
  for (const { line } of stems) masses.push({ p: line[8].clone().add(new V3(0, 0.03, 0)), size: 0.085 + 0.03 * r() });
  for (const m of masses) {
    m.warm = b();
    m.light = b();
    const n = Math.round(1100 * m.size * m.size) + 4;
    for (let i = 0; i < n; i++) {
      const z = 1 - 1.72 * ((i + r()) / n),
        a = i * 2.39996 + r(),
        w = sqrt(max(0, 1 - z * z)),
        d = new V3(cos(a) * w, z, sin(a) * w),
        ragged = 0.86 + 0.34 * sin(3 * a + m.warm * 9) * sin(4 * z + m.warm * 5),
        p = m.p.clone().add(new V3(d.x, d.y * 1.25, d.z).multiplyScalar(m.size * ragged * (0.5 + 0.62 * r()))),
        long = 0.066 + 0.08 * r() * r(),
        g = d.clone().multiplyScalar(0.75).add(new V3(p.x * 0.8, 1.15, p.z * 0.8)).addScaledVector(v(), 0.5).normalize();
      p.y = max(0.045, p.y);
      // nothing grows in the dark inside a neighbor
      if (masses.some((o) => o !== m && o.p.distanceTo(p) < o.size * 0.62)) continue;
      const crown = new V3(p.x, (p.y - 0.4) * 0.7, p.z).normalize();
      tufts.push({ p, g, long, m, d: d.multiplyScalar(0.6).addScaledVector(crown, 0.6).addScaledVector(g, 0.3).normalize() });
    }
  }
  // dead wood: bleached, crooked and forked, it stands out of the crown
  const snags = [];
  for (let i = 0; i < 5; i++) {
    const from = stems[i % stems.length].line[4 + floor(4 * r())],
      a = Math.atan2(from.z, from.x) + 0.9 * b(),
      d = new V3(cos(a), 0.3 + 0.9 * r(), sin(a)).normalize(),
      grow = (p, d, l, w, deep) => {
        const line = [p];
        for (let j = 0; j < 4; j++) {
          d = d.clone().addScaledVector(v(), 0.34).normalize();
          p = p.clone().addScaledVector(d, l / 4);
          line.push(p);
          if (deep && j) grow(p, d.clone().addScaledVector(v(), 1.1).normalize(), l * (0.35 + 0.3 * r()), w * (0.62 - 0.1 * j), deep - 1);
        }
        snags.push({ line, w, deep });
      };
    grow(from, d, reach(a, from.y) * (0.62 + 0.36 * r()), 0.0064, 2);
  }

  // far trees keep only the wood that shows at their size
  if (level < 2) {
    for (const { fat, line } of stems) {
      const at = level ? [0, 2, 4, 7] : line.map((_, j) => j);
      tube(
        at.map((j) => line[j]),
        at.map((j) => fat * (1 - 0.075 * j - 0.4 * ss(5, 8, j)) + (j ? 0 : 0.014) + (j === 1 ? 0.003 : 0)),
        level ? 4 : 17,
        bark,
        22,
        0.17,
      );
      // strips of bark that have come loose and curl away from the stem
      for (let i = 0; !level && i < 7; i++) {
        const j = 1 + floor(4 * R()),
          along = line[j + 2].clone().sub(line[j]).normalize(),
          out = dir().cross(along).normalize(),
          ends = [0.96, 1.1, 1.16, 1.4 + 0.5 * R()];
        if (R() < 0.6) ends.reverse();
        tube(
          ends.map((e, k) => {
            const at = (k / 3) * 2,
              n = min(1, floor(at));
            return line[j + n]
              .clone()
              .lerp(line[j + n + 1], at - n)
              .addScaledVector(out, e * fat * (1 - 0.075 * (j + at)));
          }),
          [0.001, 0.0035, 0.003, 0.0008],
          3,
          bark,
          4,
        );
      }
    }
    masses.forEach((m, i) => {
      if (level && i % 3) return;
      let from = stems[0].line[3],
        best = 9;
      for (const { line } of stems)
        for (const p of line.slice(2)) {
          // boughs climb away from the stem
          const e = p.distanceTo(m.p) + 1.6 * max(0, p.y - m.p.y + 0.09);
          if (e < best) [best, from] = [e, p];
        }
      tube(
        bend(from, m.p, new V3(0.07 * B(), -0.05 * R(), 0.07 * B()), level ? 2 : 4),
        (level ? [0.012, 0.009, 0.003] : [0.0135, 0.012, 0.0095, 0.0065, 0.003]).map((w) => w * (0.6 + 3 * m.size)),
        level ? 3 : 6,
        bark,
        9,
        level ? 0 : 0.12,
      );
    });
    for (const [i, s] of snags.entries()) if (level ? s.deep > 1 : s.deep || i % 2) tube(s.line, [1, 0.85, 0.65, 0.45, 0.12].map((w) => w * s.w), level ? 3 : s.deep > 1 ? 5 : 3, pale, 5);
  }
  // the shaded middle of the crown, dark leaves that keep the sky from showing through
  for (let i = 0, n = [6, 4, 2][level]; i < n; i++) {
    const y = 0.17 + 0.62 * ((i + 0.5) / n),
      a = i * 2.39996,
      e = reach(a, y) * 0.42 * (y > 0.7 ? 0.5 : 1),
      g = new V3(0.5 * B(), 1, 0.5 * B()).normalize(),
      L = [0.24, 0.32, 0.5][level],
      p = new V3(cos(a) * e, y, sin(a) * e);
    card(SHEET.juniperMass, p.clone().addScaledVector(g, -L * 0.5), g, L, p.clone().setY(0.3).normalize(), [0.5, 0.47, 0.36]);
  }

  const shut = sky(tufts, 0.09),
    tree = rnd(seed, 3, 87),
    every = [1, 1, 8][level];
  tufts.forEach((t, i) => {
    if (i % every) return;
    const open = exp(-0.05 * shut[i]),
      // the inside of the crown is dark and brown, and each mass has its own tone
      brown = 0.12 * (1 - open),
      warm = 0.05 * t.m.warm + 0.05 * B() + 0.08 * (tree - 0.5),
      k = mix(0.36, 1.25, open) * mix(0.84, 1.1, t.p.y) * (1 + 0.24 * t.m.light) * (level ? 0.72 + 0.5 * R() : 0.8 + 0.4 * R()),
      tint = [k * (0.98 + warm + brown), k, k * (1.24 - 1.6 * warm - 1.3 * brown)];
    const hang = (tile, L, m, loose) => {
      for (let j = 0; j < m; j++) {
        const g = t.g.clone().addScaledVector(dir(), loose).normalize(),
          size = L * (0.7 + 0.6 * R());
        card(tile, t.p.clone().addScaledVector(g, -size * 0.5).addScaledVector(dir(), L * 0.3), g, size, t.d, tint);
      }
    };
    if (!level) {
      hang(SHEET.juniper, t.long * 1.22, 3, 0.55);
      hang(SHEET.juniperMass, t.long * 1.45, 1, 0.5);
    } else hang(SHEET.juniperMass, level === 1 ? 0.17 : 0.34, 1, 0.45);
  });
  return done();
}

// a skin stretched over rings of points, for shapes a plain tube cannot make: flared roots and broken ends.
// at(i, a, k) gives the point of ring i at angle a, and tone(i, k) its color
function barrel(rings, sides, at, tone, cells) {
  const g = new THREE.BufferGeometry(),
    p = Array.from({ length: rings }, (_, i) => Array.from({ length: sides }, (_, k) => at(i, (k / sides) * 2 * PI, k))),
    out = { position: [], normal: [], color: [], uv: [], rind: [] },
    I = [];
  let v = 3;
  for (let i = 0; i < rings; i++) {
    const wide = p[i][0].distanceTo(p[i][sides >> 1]) / 2;
    if (i) v += (p[i][0].distanceTo(p[i - 1][0]) * cells) / (2 * PI * max(wide, 0.004));
    for (let k = 0; k <= sides; k++) {
      const q = p[i][k % sides],
        n = p[i][(k + 1) % sides]
          .clone()
          .sub(p[i][(k + sides - 1) % sides])
          .cross(
            p[min(rings - 1, i + 1)][k % sides].clone().sub(p[max(0, i - 1)][k % sides]),
          )
          .normalize();
      out.position.push(q.x, q.y, q.z);
      out.normal.push(n.x, n.y, n.z);
      out.color.push(...tone(i, k % sides));
      out.uv.push(0.0005, 0.001);
      out.rind.push(2 * cells + k / sides, v);
      if (i && k < sides) {
        const o = (i - 1) * (sides + 1) + k,
          u = o + sides + 1;
        I.push(o, u, o + 1, o + 1, u, u + 1);
      }
    }
  }
  for (const k in out) g.setAttribute(k, new THREE.Float32BufferAttribute(out[k], k === "uv" || k === "rind" ? 2 : 3));
  g.setIndex(I);
  return g;
}
const join = (a, b) => {
  const g = new THREE.BufferGeometry(),
    n = a.attributes.position.count;
  for (const k in a.attributes) {
    const [x, y] = [a.attributes[k], b.attributes[k]],
      v = new Float32Array(x.array.length + y.array.length);
    v.set(x.array);
    v.set(y.array, x.array.length);
    g.setAttribute(k, new THREE.BufferAttribute(v, x.itemSize));
  }
  g.setIndex([...a.index.array, ...Array.from(b.index.array, (i) => i + n)]);
  return g;
};

const mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

// what sets each shrub apart: stems, how high and wide they reach, sprays on a stem, how upright it is, the share of dead
// stems, the leaf tile near and far, its size at each level, and its tint
const KINDS = {
  sage: { n: 11, high: 0.34, wide: 0.27, m: 7, stiff: 0, dead: 1, wood: "#7f7d6c", tile: ["sage", "sageMass"], L: [0.185, 0.29, 0.42], tint: [1.04, 1, 0.9] },
  rabbit: { n: 12, high: 0.33, wide: 0.27, m: 4, stiff: 0, dead: 0.8, wood: "#857f69", tile: ["rabbit", "rabbit"], L: [0.25, 0.36, 0.52], tint: [0.98, 0.95, 0.82] },
  ephedra: { n: 15, high: 0.3, wide: 0.2, m: 3, stiff: 0.8, dead: 0.3, wood: "#7d7a58", tile: ["rabbit", "rabbit"], L: [0.26, 0.36, 0.5], tint: [1, 0.9, 0.6] },
  buffalo: { n: 15, high: 0.3, wide: 0.31, m: 8, stiff: 0, dead: 0.25, wood: "#8b8478", tile: ["leaf", "leaf"], L: [0.15, 0.22, 0.36], tint: [0.86, 0.84, 0.72] },
  plume: { n: 13, high: 0.4, wide: 0.24, m: 4, stiff: 0.4, dead: 0.6, wood: "#94897a", tile: ["plume", "plume"], L: [0.25, 0.34, 0.5], tint: [1.12, 1.1, 1.06] },
};
// shrubs about 0.7 m across at scale 1: crooked stems from one root, each with its own height and its own share of leaf.
// Every third seed is full, the next leggy, the next broken open with dead wood. All levels share one skeleton
export function shrub(kind, level = 0, seed = 1) {
  const { R, B, dir, card, tube, bend, done } = sprout(seed + 80),
    K = KINDS[kind],
    sage = kind === "sage",
    round = kind === "buffalo",
    wood = lin(K.wood),
    dead = lin("#a9a290"),
    [leggy, gaunt_] = [
      [0.12, 0.08],
      [0.5, 0.22],
      [0.3, 0.38],
    ][(seed - 1) % 3],
    gaunt = gaunt_ * K.dead,
    clumps = [];
  let q = 0;
  const r = () => rnd(q++, seed + (sage ? 0 : kind === "rabbit" ? 50 : K.n * 7), 89),
    b = () => r() + r() - 1,
    v = () => new V3(b(), b(), b()),
    lop = r() * 6.28,
    n = K.n;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + 0.7 * b(),
      u = sqrt((i + 0.35) / n),
      side = 1 + 0.28 * cos(a - lop),
      high = K.high * (1 - (round ? 0.72 : 0.42) * u * u) * (0.7 + 0.5 * r()) * (sage ? side : 1),
      wide = K.wide * u * side * (0.85 + 0.3 * r()),
      root = new V3(0.035 * b(), -0.02, 0.035 * b()),
      top = new V3(cos(a) * wide, high, sin(a) * wide),
      line = bend(root, top, new V3(cos(a) * 0.05, -0.05, sin(a) * 0.05).addScaledVector(v(), 0.045), 4),
      bare = i > 1 && r() < gaunt;
    line.forEach((p, j) => j && j < 4 && p.addScaledVector(v(), 0.014));
    if (level < 2 && (!level || i % 2 || bare))
      tube(line, [0.0105, 0.0085, 0.0065, 0.0045, bare ? 0.001 : 0.003], level ? 3 : 6, bare ? dead : wood, 6, level ? 0 : 0.14);
    if (bare) {
      if (level < 2)
        for (let k = 0; k < (level ? 2 : 6); k++) {
          const p = line[1 + (k % 4)],
            d = top.clone().normalize().addScaledVector(up, 0.4).addScaledVector(dir(), 0.8).normalize(),
            l = 0.07 + 0.08 * R();
          tube([p, p.clone().addScaledVector(d, l * 0.5).addScaledVector(dir(), 0.012), p.clone().addScaledVector(d, l).addScaledVector(dir(), 0.02)], [0.003, 0.002, 0.0006], 3, dead, 4);
        }
      continue;
    }
    // sprays along the upper part of the stem and in a loose head at its end
    const m = K.m;
    for (let k = 0; k < m; k++) {
      const t = k < m * 0.55 ? 1 : mix(leggy, 0.92, r()),
        j = min(3, floor(t * 4)),
        p = line[j].clone().lerp(line[j + 1], t * 4 - j),
        d = new V3(cos(a) * (0.25 + 0.6 * u), 0.75 + K.stiff, sin(a) * (0.25 + 0.6 * u)).addScaledVector(v(), sage || round ? 0.75 : 0.5).normalize();
      clumps.push({ p: p.addScaledVector(d, 0.03 * r()).addScaledVector(v(), t === 1 ? 0.045 : 0.02), d, t, poor: r(), k });
    }
  }
  const shut = sky(clumps, 0.1),
    every = level === 2 ? 14 : level ? (K.m > 5 ? 4 : 3) : 1;
  clumps.forEach((c, i) => {
    if (i % every) return;
    const open = exp(-(sage ? 0.07 : 0.05) * shut[i]),
      // shaded and old growth is duller and browner, and no two branches match
      k = mix(sage ? 0.34 : 0.5, 1.14, open) * (0.78 + 0.42 * R()),
      warm = 0.05 * B() + (sage ? 0.1 : 0.07) * (1 - open) + 0.12 * max(0, c.poor - 0.75),
      cool = 0.05 * B(),
      L = K.L[level] * (0.7 + 0.55 * R()),
      out = new V3(c.p.x * 2.2, 0.35 + c.p.y, c.p.z * 2.2).normalize().addScaledVector(c.d, 0.5).normalize();
    card(
      SHEET[K.tile[level ? 1 : 0]],
      c.p.clone().addScaledVector(c.d, -L * (c.t === 1 ? 0.45 : 0.3)).setY(max(-0.01, c.p.y - L * 0.45)),
      c.d,
      L,
      out,
      [k * K.tint[0] * (1 + warm), k * K.tint[1], k * K.tint[2] * (1 - warm + cool)],
    );
  });
  return done();
}

// a unit singleleaf ash: one tall, a small tree of several crooked stems with its leaves in loose, open sprays
export function ash(level = 0, seed = 1) {
  const { R, B, dir, card, tube, bend, done } = sprout(seed + 300),
    bark = lin("#8c8478"),
    clumps = [];
  let q = 0;
  const r = () => rnd(q++, seed, 97),
    b = () => r() + r() - 1,
    v = () => new V3(b(), b(), b()),
    lop = 6.28 * r(),
    grow = (from, d, l, w, deep) => {
      const to = from.clone().addScaledVector(d, l),
        line = bend(from, to, v().multiplyScalar(0.2 * l).add(new V3(0, -0.06 * l, 0)), 4);
      if (level < 2 && (!level || deep)) tube(line, [1, 0.9, 0.78, 0.66, 0.5].map((k) => k * w), level ? 3 : deep > 1 ? 7 : 5, bark, 7, level ? 0 : 0.1);
      if (deep)
        for (let i = 0, n = 3; i < n; i++) {
          const at = line[2 + min(2, i)];
          grow(at, d.clone().addScaledVector(v(), 1.05).addScaledVector(up, 0.25).normalize(), l * (0.52 + 0.24 * r()), w * 0.55, deep - 1);
        }
      if (deep < 2)
        for (let i = 0; i < 5; i++) clumps.push({ p: line[floor(1.6 + 3.4 * r())].clone().addScaledVector(v(), 0.035), d: d.clone().addScaledVector(v(), 0.8).addScaledVector(up, 0.3).normalize() });
    };
  for (let i = 0, n = 3 + floor(3 * r()); i < n; i++) {
    const a = lop + (i / n) * 6.28 + 0.7 * b(),
      o = 0.22 + 0.42 * r();
    grow(new V3(0.03 * cos(a), -0.03, 0.03 * sin(a)), new V3(cos(a) * o, 1, sin(a) * o).normalize(), 0.42 + 0.13 * r(), 0.017 + 0.007 * r(), 2);
  }
  const shut = sky(clumps, 0.09),
    every = [1, 2, 7][level];
  clumps.forEach((c, i) => {
    if (i % every) return;
    const open = exp(-0.035 * shut[i]),
      k = mix(0.42, 1.12, open) * (0.8 + 0.4 * R()),
      out = new V3(c.p.x * 1.6, 0.2 + 0.6 * c.p.y, c.p.z * 1.6).normalize().addScaledVector(c.d, 0.5).normalize();
    for (let j = 0; j < (level ? 1 : 2); j++) {
      const g = c.d.clone().addScaledVector(dir(), j ? 0.8 : 0.2).normalize(),
        L = [0.12, 0.17, 0.3][level] * (0.75 + 0.5 * R());
      card(SHEET.leaf, c.p.clone().addScaledVector(g, -0.35 * L), g, L, out, [k * (0.71 + 0.06 * B()), k * 0.69, k * 0.48]);
    }
  });
  return done();
}

// how tall a grown shape stands and how far it reaches from its root, for scaling it to a height the lidar measured
export function extent(g) {
  const p = g.attributes.position;
  let top = 0,
    half = 0;
  for (let i = 0; i < p.count; i++) {
    top = max(top, p.getY(i));
    half = max(half, hypot(p.getX(i), p.getZ(i)));
  }
  return { top, half };
}

// a bunch of dry grass. Level 0 has real blades, the others use the sheet
export function bunch(level = 0, seed = 1) {
  const { R, B, card, done } = sprout(seed + 120);
  if (level) {
    for (let i = 0, n = level === 1 ? 6 : 3; i < n; i++) {
      const a = (i / n) * PI + 0.4 * B(),
        g = new V3(0.22 * B(), 1, 0.22 * B()).normalize(),
        k = 0.92 + 0.16 * R();
      card(
        SHEET.grass,
        new V3(cos(a) * 0.04 * B(), -0.012, sin(a) * 0.04 * B()),
        g,
        0.4 * (0.85 + 0.3 * R()),
        new V3(0.3 * B(), 1, 0.3 * B()).normalize(),
        // matched to the real blades, which show more of the sky
        [k * 1.25, k * 1.32, k * 1.5],
        1,
      );
    }
    return done();
  }
  const P = [],
    N = [],
    C = [],
    U = [],
    I = [],
    dark = lin("#7d6a48"),
    pale = lin("#c9b68b"),
    rust = lin("#9c6c42"),
    ash = lin("#b3ab99");
  const blade = (x, z, a, h, l, w, c, n, curl, tip = c) => {
    const o = P.length / 3;
    let e = [x, 0, z];
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        r = l * u ** 1.7,
        y = h * (u - curl * u ** 3),
        q = w * min(1, (1 - u) * 1.35) * (0.72 + 0.6 * u) + 0.0002,
        t = 0.4 + 0.78 * u;
      e = [x + cos(a) * r, y, z + sin(a) * r];
      for (const s of [1, -1]) {
        P.push(e[0] - sin(a) * q * s, y, e[2] + cos(a) * q * s);
        N.push(cos(a) * 0.45 - sin(a) * 0.3 * s, 0.85, sin(a) * 0.45 + cos(a) * 0.3 * s);
        C.push(...c.map((v, j) => mix(v, tip[j], 0.75 * u * u) * t));
        U.push(0.0005, 0.001);
      }
      if (i) {
        const k = o + 2 * i;
        I.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    }
    return e;
  };
  const wide = 0.05 + 0.03 * R();
  for (let i = 0; i < 40; i++) {
    const a = i * 2.39996,
      r = wide * sqrt(R()),
      low = i < 17,
      kind = R(),
      c = mix3(mix3(dark, pale, cl(0.25 + 0.6 * R())), kind < 0.5 ? ash : rust, kind < 0.2 ? 0.6 : kind > 0.82 ? 0.55 : 0).map(
        (v) => v * (0.85 + 0.3 * R()),
      );
    blade(
      cos(a) * r,
      sin(a) * r,
      a + 1.4 * B(),
      low ? 0.07 + 0.1 * R() : 0.17 + 0.17 * R(),
      low ? 0.08 + 0.1 * R() : 0.04 + 0.17 * R(),
      0.0018 + 0.0026 * R() * R(),
      c,
      4,
      low ? 0.55 : 0.25 * R(),
      R() < 0.4 ? rust : ash,
    );
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 2.39996,
      r = wide * 0.7 * sqrt(R()),
      b = a + B(),
      h = 0.25 + 0.14 * R(),
      e = blade(cos(a) * r, sin(a) * r, b, h, 0.03 + 0.09 * R(), 0.0014, pale, 5, 0.04);
    // a narrow head of spikelets pressed along the stalk, the lowest ones longest, each ending in a fine awn
    for (let k = 0; k < 13; k++) {
      const u = k / 13,
        n0 = P.length;
      blade(
        e[0] - cos(b) * 0.03 * u,
        e[2] - sin(b) * 0.03 * u,
        k * 2.39996 + R(),
        0.017 + 0.012 * R() + 0.006 * u,
        0.003 + 0.004 * u,
        0.0013,
        mix3(pale, rust, 0.5 * R()).map((v) => v * (0.85 + 0.4 * R())),
        2,
        0,
        pale,
      );
      for (let v = n0; v < P.length; v += 3) P[v + 1] += e[1] - 0.095 * u - 0.004;
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v, n] of [
    ["position", P, 3],
    ["normal", N, 3],
    ["color", C, 3],
    ["uv", U, 2],
  ])
    g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
  g.setIndex(I);
  return g;
}

// a fallen, bleached limb about 1 m long, snapped at its thick end
export function limb(seed = 1) {
  const { R, B, dir, tube, bend, done } = sprout(seed + 160),
    c = (t) => lin("#a3978a").map((v) => v * (0.75 + 0.4 * t)),
    line = bend(new V3(-0.5, 0.02, 0), new V3(0.5, 0.05, 0.12 * B()), new V3(0, 0.05, 0.18 * B()), 11);
  line.forEach((v, i) => i && v.add(new V3(0, 0.012 * B(), 0.022 * B())));
  tube(
    [line[0].clone().add(new V3(-0.022, 0.012, 0.004)), ...line],
    [0.003, ...line.map((_, i) => 0.03 * (1 - i * 0.082) * (0.9 + 0.2 * R()))],
    7,
    c,
    12,
  );
  for (let i = 0; i < 7; i++) {
    const p = line[2 + i],
      snapped = R() < 0.4,
      e = p
        .clone()
        .add(new V3(0.18 + 0.12 * R(), 0.03 + 0.14 * R(), (i % 2 ? 1 : -1) * (0.08 + 0.16 * R())).multiplyScalar(snapped ? 0.35 : 1)),
      b = bend(p, e, dir().multiplyScalar(0.05), 4);
    tube(b, snapped ? [0.012, 0.01, 0.009, 0.008, 0.003] : [0.011, 0.009, 0.006, 0.004, 0.001], 4, c, 8);
    if (!snapped)
      for (const k of [2, 3])
        tube([b[k], b[k].clone().add(new V3(0.05 + 0.05 * R(), 0.05 * B() + 0.01, 0.09 * B()))], [0.004, 0.0008], 3, c, 8);
  }
  return done();
}

// a fallen, bleached log about 1 m long, splintered at both ends, with the stubs of its branches
export function log(seed = 1) {
  const { R, B, dir, tube, bend, done } = sprout(seed + 240),
    wood = lin("#b0a698"),
    raw = lin("#9c7e5e"),
    n = 16,
    sides = 22,
    line = bend(new V3(-0.5, 0.05, 0), new V3(0.5, 0.044, 0.05 * B()), new V3(0, 0.012 * B(), 0.09 * B()), n - 1),
    bump = Array.from({ length: n }, () => 0.94 + 0.12 * R()),
    twist = 6 * R(),
    split = (k, e) => rnd(k, seed, e) ** 2,
    // rings from the hollow of one broken end, over its splinters, along the log and into the other end
    ends = [
      [0.02, 0.05, 0],
      [0.38, 0.02, 0.05],
      [0.74, -0.012, 0.085],
      [0.97, 0.0, 0.06],
    ],
    ring = [
      ...ends.map((e) => [0, ...e, -1]),
      ...line.slice(1, -1).map((_, i) => [i + 1, 1, 0, 0, 0]),
      ...ends.map((e) => [n - 1, ...e, 1]).reverse(),
    ],
    body = barrel(
      ring.length,
      sides,
      (i, a, k) => {
        const [j, r, back, jag, way] = ring[i],
          c = line[j],
          w = (0.062 - 0.0014 * j) * bump[j] * r * (1 + 0.07 * sin(2 * a + twist) + 0.05 * sin(5 * a + j * 0.4) + 0.03 * (rnd(k, j, seed) - 0.5));
        return new V3(c.x + way * (jag * split(k, way + 5) * (seed % 2 ? 1 : 0.7) - back), c.y + w * cos(a), c.z + w * sin(a));
      },
      (i, k) => {
        const [, r, , , way] = ring[i],
          v = way ? mix(0.35, 1.05, r) * (0.85 + 0.3 * rnd(k, i, seed)) : 0.92 + 0.16 * R();
        return mix3(wood, raw, way && r < 0.9 ? 0.75 : 0.1).map((q) => q * v);
      },
      24,
    );
  for (let i = 0; i < 6; i++) {
    const p = line[2 + i * 2 + floor(R() * 2)],
      out = new V3(0.5 * B() + 0.35, 0.25 + R(), 1.2 * B()).normalize(),
      e = p.clone().addScaledVector(out, 0.075 + 0.02 * R() + (R() < 0.3 ? 0.12 * R() : 0));
    tube(bend(p, e, dir().multiplyScalar(0.015), 3), [0.02, 0.014, 0.011, 0.0065], 6, wood, 20);
  }
  return join(body, done());
}

// a gust is a front that crosses the field at about 5 m a second, uneven along its length
const GUST = `float along = dot(ip.xz, vec2(.86, .5)), over = dot(ip.xz, vec2(-.5, .86)),
            gust = smoothstep(.15, .95, .5 + .5 * sin(along * .36 - wind * 1.9 + 1.6 * sin(over * .21 + wind * .13))),
            g = .2 + 1.4 * gust + .16 * sin(wind * 2.7 + ip.x * 1.9 - ip.z * 1.3) + (.08 + .14 * gust) * sin(wind * 5.3 + dot(position, vec3(31., 17., 23.)));`;
// In a flood a plant leans with the current, and more as the water gets deep and fast. root is where it stands, h how high a point is above
// that and tall the whole plant, in meters. What comes back is how far the point moves. flood holds the shader text of
// vec4 trWater(vec2 p), which gives the level, the current east and north and the minute it arrives at a place east and north, and its uniforms
const LEAN = `vec3 lean(vec3 root, float h, float tall, float t) {
  vec4 w = trWater(vec2(root.x, -root.z)); float deep = w.x - root.y, v = length(w.yz);
  if (deep < .04 || deep > 60.) return vec3(0.);
  float firm = tall > 1.9 ? 1.1 + .45 * tall : .12 + .30 * tall, a = 1.32 * smoothstep(.12, 1., deep * (.35 + .4 * v) / firm);
  a += .07 * a * sin(t * 3.1 + root.x * 2.3 + root.z) + .04 * a * sin(t * 7.3 + root.z * 3.1);
  vec2 d = v > .05 ? vec2(w.y, -w.z) / v : vec2(.8, -.6);
  // stems bend near the root and lie straight above it
  float k = h * smoothstep(-.1, .35, h / tall);
  return vec3(d.x * sin(a) * k, -(1. - cos(a)) * h, d.y * sin(a) * k);
}
`;
// ---- shading. near = distances over which a plant shrinks away from the camera, sway = how far its top moves
// within: the plant shows only nearer than this many meters, where its picture (portraitMesh, beyond) gives way to it
export function plantMaterial(sheet, { bark = 0, near = "", sway = 0, wind = { value: 0 }, bake = "", flood = null, within = 0 } = {}) {
  const m = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    map: sheet.map,
    alphaTest: CUT,
    alphaToCoverage: !bake,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.turn = { value: sheet.turn };
    s.uniforms.wind = wind;
    if (flood) Object.assign(s.uniforms, flood.uniforms);
    s.vertexShader =
      "attribute vec2 rind;varying vec2 vB;varying vec3 vL;uniform float wind;\n" +
      (flood ? flood.GLSL + LEAN : "") +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vB = rind;
        #ifdef USE_INSTANCING
        {
          vB.y += fract(dot(instanceMatrix[3].xz, vec2(.37, .73))) * 40.;
          vec3 big = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), ip = instanceMatrix[3].xyz;
          vL = position * big + ip * .37;
          ${GUST}
          ${bark ? "g *= .5;" : ""}
          vec3 push = vec3(.86, 0., .5) * (g * ${sway.toFixed(4)} * position.y * position.y);
          transformed += (push * mat3(instanceMatrix)) / (big * big) * big.y;
          ${flood ? "transformed += (lean(ip, position.y * big.y, big.y, wind) * mat3(instanceMatrix)) / (big * big);" : ""}
          float cd = length((modelViewMatrix * vec4(ip, 1.)).xyz);
          ${within ? `transformed *= step(cd, ${within.toFixed(1)});` : ""}
          transformed *= ${near ? "smoothstep(" + near + ", cd)" : "1."} * (1. - smoothstep(700., 1700., cd));
        }
        #endif`,
      );
    s.fragmentShader =
      `varying vec2 vB; varying vec3 vL; uniform sampler2D turn; float leafy = 1., rise = 0.;
      float bh(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
      float bn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(bh(i),bh(i+vec3(1,0,0)),f.x),mix(bh(i+vec3(0,1,0)),bh(i+vec3(1,1,0)),f.x),f.y),mix(mix(bh(i+vec3(0,0,1)),bh(i+vec3(1,0,1)),f.x),mix(bh(i+vec3(0,1,1)),bh(i+vec3(1,1,1)),f.x),f.y),f.z);}
      ${BARK}${bark > 1 ? WOOD : ""}
` +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `bool solid = vMapUv.x < .0012 && vMapUv.y < .0022;
          vec2 tp = vMapUv * vec2(${TILE * ACROSS}., ${TILE * DOWN}.);
          float fine = max(length(dFdx(tp)), length(dFdy(tp))), edge = abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition)));
          if (solid) leafy = 0.; else diffuseColor *= texture2D(map, vMapUv);`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          ${
            bark === 3
              ? "if (solid && vB.x > 40.) diffuseColor.rgb *= timber(vB, rise); else if (solid && vB.x < .5) { float a = bn(vL * 9.), b = bn(vL * vec3(34., 60., 34.)), c = bn(vL * 150.), e = smoothstep(.55, .7, bn(vL * 17. + 4.)); diffuseColor.rgb *= (.55 + .6 * a) * (.62 + .7 * b) * (.7 + .6 * c) * mix(vec3(1.), vec3(.62, .66, .60), e * .7); }"
              : bark === 1
                  ? "if (solid && vB.x > 0.) diffuseColor.rgb *= strips(vB, rise);"
                  : "if (vB.x > 0.) { float bare = step(16., vB.x); diffuseColor.rgb *= mix(strips(vB, rise), vec3(1.), .6 * bare); rise *= .3 - .3 * bare; } else leafy = 1.;"
          }`,
        )
        .replace(
          "#include <normal_fragment_begin>",
          `vec3 normal = normalize(vNormal);
          if (!solid) {
            vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vMapUv), s1 = dFdy(vMapUv);
            vec3 T = q0 * s1.y - q1 * s0.y, B = q1 * s0.x - q0 * s1.x; float k = 1. / max(1e-12, max(length(T), length(B)));
            vec2 e = texture2D(turn, vMapUv).xy * 2. - 1.;
            normal = normalize(normal + (T * e.x + B * e.y) * k * sign(s0.x * s1.y - s1.x * s0.y) * .95);
          } else {
            // rise is the height of the bark in meters
            vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), a = cross(q1, normal), b = cross(normal, q0);
            float k = dot(q0, a);
            normal = normalize(max(abs(k), 1e-9) * normal - sign(k) * (dFdx(rise) * a + dFdy(rise) * b));
          }
          vec3 nonPerturbedNormal = normal;`,
        )
        // leaves thinner than a pixel cover part of it, so they stay thin instead of merging. Cards seen edge on fade out
        .replace(
          "#include <alphatest_fragment>",
          `if (!solid) {
            float a = diffuseColor.a, grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + floor(fract(vL.yz * 3.) * 9.), vec2(.06711056, .00583715))));
            a = clamp((a - ${CUT}) / max(fwidth(a), mix(.02, .8, smoothstep(.8, 3., fine))) + .5 + .22 * smoothstep(4., 14., fine) * smoothstep(.12, .4, a), 0., 1.) * smoothstep(.02, .13, edge);
            ${bake ? "if (a <= grain) discard;" : "a += (grain - .5) * .22 * step(.001, a) * step(a, .999); if (a < .06) discard;"}
            diffuseColor.a = a;
          }`,
        )
        .replace("#include <lights_lambert_pars_fragment>", LEAFLIGHT)
        .replace("#include <lights_fragment_begin>", DAPPLE);
    // a picture of the plant keeps its plain color or its surface direction, not its light
    if (bake)
      s.fragmentShader = s.fragmentShader.replace(
        "#include <opaque_fragment>",
        bake === "color" ? "gl_FragColor = vec4(sqrt(diffuseColor.rgb), 1.);" : "gl_FragColor = vec4(normal * .5 + .5, leafy);",
      );
  };
  m.customProgramCacheKey = () => ["plant", bark, near, sway, bake, !!flood, within].join();
  return m;
}
// bark is drawn from cells laid round the stem. p.x counts them and starts again after n, so there is no seam.
// Each layer fades to its average color before its cells get smaller than a pixel
const BARK = `
      vec2 b2(vec2 i, float n){i.x=mod(i.x,n);vec3 p=fract(i.xyx*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.xx+p.yz)*p.zy);}
      float bw(vec2 p, float n){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(b2(i,n).x,b2(i+vec2(1,0),n).x,f.x),mix(b2(i+vec2(0,1),n).x,b2(i+vec2(1,1),n).x,f.x),f.y);}
      // x: how far inside its cell, y: a number for the cell
      vec2 cell(vec2 p, float n){
        vec2 i=floor(p),f=fract(p);float a=9.,b=9.,k=0.;
        for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 g=vec2(x,y),h=b2(i+g,n),r=g+.12+.76*h-f;float d=length(r);if(d<a){b=a;a=d;k=fract(h.x*7.3+h.y*3.7);}else b=min(b,d);}
        return vec2(b-a,k);
      }
      // juniper and sagebrush: long twisted strips of fiber that lift and shred, gray outside and brown where they have
      // torn away
      vec3 strips(vec2 q, out float rise){
        float n=floor(q.x*.5);vec2 p=vec2((q.x-2.*n)*n+q.y*.16,q.y);
        float w=fwidth(p.x),near=1.-smoothstep(.25,.8,w),close=1.-smoothstep(.06,.2,w);
        p.x+=.7*(bw(vec2(p.x,p.y*.09),n)-.5)+.35*(bw(vec2(p.x*3.,p.y*.4)+5.,3.*n)-.5);
        vec2 a=cell(p*vec2(1.,.07),n);
        float gap=max(.1+.45*bw(p*vec2(1.,.33)+13.,n),3.*w),edge=mix(.66,smoothstep(.0,gap,a.x),near),tone=mix(.5,a.y,near),f=.5,g=.5,torn=smoothstep(.52,.78,bw(p*vec2(.5,.12)+31.,n));
        if(near>0.)f=mix(.5,bw(p*vec2(4.,.16),4.*n),near);
        if(close>0.)g=mix(.5,.6*bw(p*vec2(13.,.6),13.*n)+.4*bw(p*vec2(27.,1.9)+7.,27.*n),close);
        float lift=edge*(.4+.6*tone);
        rise=(.012*lift+.008*f+.003*g)*min(1.,n/22.)*(1.-.8*smoothstep(.03,.14,w));
        return mix(vec3(.74,.70,.54),mix(vec3(1.42,1.45,1.40),vec3(1.12,.96,.76),torn),clamp(lift*.55+f*.75-.05,0.,1.))*mix(.4,1.,edge)*(.36+.6*f+.72*g);
      }`,
  // bare wood: silver grain with long checks along it, brown where it has weathered less
  WOOD = `
      vec3 timber(vec2 q, out float rise){
        float n=floor(q.x*.5),k=n<22.?6.:n;vec2 p=vec2((q.x-2.*n)*k,q.y*k/n);n=k;p.x+=p.y*.12;
        float w=fwidth(p.x),near=1.-smoothstep(.3,1.,w),close=1.-smoothstep(.06,.25,w);
        p.x+=.8*(bw(vec2(p.x,p.y*.13),n)-.5);
        float slow=bw(vec2(p.x*1.,p.y*.07)+9.,n),a=mix(.5,bw(vec2(p.x*2.,p.y*.09),2.*n),near),b=mix(.5,bw(vec2(p.x*7.,p.y*.3),7.*n),close),
          check=near*(1.-smoothstep(.02,.05+.6*w,abs(bw(vec2(p.x*2.,p.y*.05)+3.,2.*n)-.5)))*smoothstep(.45,.7,slow);
        rise=(.005*a+.0025*b-.012*check)*(n<7.?.2:1.);
        return mix(vec3(.62,.60,.58),vec3(1.12,1.1,1.07),a*.7+b*.4)*mix(vec3(1.),vec3(1.02,.80,.62),smoothstep(.5,.85,slow))*(1.-.62*check);
      }`;
// light passes through a leaf to its far side, and a little of it slips through the leaves that shade it
const LEAFLIGHT = `#include <lights_lambert_pars_fragment>
          void leafLight(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in LambertMaterial m, inout ReflectedLight r) {
            float nl = dot(n, l.direction), front = saturate(mix(nl, (nl + .22) / 1.22, leafy)), through = leafy * (.36 * saturate(.12 - nl) + .75 * pow(saturate(dot(v, -l.direction)), 4.));
            r.directDiffuse += l.color * BRDF_Lambert(m.diffuseColor) * front + l.color * BRDF_Lambert(m.diffuseColor * vec3(1.2, 1.12, .6)) * through;
          }
          #undef RE_Direct
          #define RE_Direct leafLight`,
  DAPPLE = THREE.ShaderChunk.lights_fragment_begin.replace(
    /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^;]*);/,
    "directLight.color *= mix(vec3(1.), vec3($1), 1. - vec3(.13, .15, .05) * leafy);",
  );

// a soft leaf edge leaves its alpha in the canvas, and the page behind would show through. Drawn last, this makes the
// canvas solid again. Blending on every leaf would do the same at twice the cost
export function seal() {
  const o = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: "void main(){gl_FragColor=vec4(0.,0.,0.,1.);}",
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.ZeroFactor,
    }),
  );
  o.frustumCulled = false;
  o.renderOrder = 10;
  return o;
}

// ---- pictures of whole trees for the distance. Needles thinner than a pixel become soft edges in a picture, where the
// twig sheet would turn them into solid leaves. Each tree is drawn four times too large from eight sides, then reduced.
const SIDES = 8,
  FINE = 4;
// half is how far the widest one reaches from its root in its own units, size the pixels across one picture. skin makes the material, for
// plants from another scene
export function portraits(renderer, forms, sheet, { bark, half, size = 256, tall = 20, skin = plantMaterial }) {
  const TALL = size,
    // as many pixels to a meter across as up
    WIDE = 16 * Math.ceil((size * 2 * half) / 1.12 / 16),
    slim = 1;
  const rt = (w, h) =>
      new THREE.WebGLRenderTarget(w, h, {
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
      }),
    big = rt(WIDE * FINE, TALL * FINE),
    cam = new THREE.OrthographicCamera(-half * slim * tall, half * slim * tall, 1.11 * tall, -0.01 * tall, 1, 200),
    scene = new THREE.Scene(),
    flat = new THREE.Scene(),
    copy = new THREE.ShaderMaterial({
      uniforms: { src: { value: big.texture } },
      vertexShader: "varying vec2 q;void main(){q=uv;gl_Position=vec4(position.xy,0.,1.);}",
      fragmentShader: `uniform sampler2D src;varying vec2 q;void main(){gl_FragColor=textureLod(src,q,${Math.log2(FINE).toFixed(1)});}`,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
    page = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copy),
    clear = renderer.getClearColor(new THREE.Color()),
    clearA = renderer.getClearAlpha(),
    auto = renderer.autoClear;
  page.frustumCulled = false;
  flat.add(page);
  renderer.setClearColor(0, 0);
  const out = ["color", "turn"].map((bake) => {
    const mat = skin(sheet, { bark, bake }),
      sheet_ = rt(WIDE * SIDES, TALL * forms.length);
    forms.forEach((g, row) => {
      const tree = new THREE.InstancedMesh(g, mat, 1);
      tree.setMatrixAt(0, new THREE.Matrix4().makeScale(tall * slim, tall, tall * slim));
      tree.frustumCulled = false;
      scene.add(tree);
      for (let i = 0; i < SIDES; i++) {
        const a = (i / SIDES) * 2 * PI;
        cam.position.set(cos(a) * 100, 0, sin(a) * 100);
        cam.lookAt(0, 0, 0);
        renderer.autoClear = true;
        renderer.setRenderTarget(big);
        renderer.render(scene, cam);
        renderer.autoClear = !row && !i;
        sheet_.viewport.set(0, 0, sheet_.width, sheet_.height);
        if (!row && !i) {
          renderer.setRenderTarget(sheet_);
          renderer.clear();
          renderer.autoClear = false;
        }
        sheet_.viewport.set(i * WIDE, row * TALL, WIDE, TALL);
        renderer.setRenderTarget(sheet_);
        renderer.render(flat, cam);
      }
      scene.remove(tree);
      tree.dispose();
    });
    mat.dispose();
    sheet_.texture.anisotropy = 4;
    return sheet_.texture;
  });
  renderer.setRenderTarget(null);
  renderer.setClearColor(clear, clearA);
  renderer.autoClear = auto;
  big.dispose();
  copy.dispose();
  page.geometry.dispose();
  return { color: out[0], turn: out[1], rows: forms.length, half, size };
}

// upright pictures that turn to the camera and show the side it sees. show fades them in
// flood: see plantMaterial. beyond: nearer than this the plant itself is drawn instead. skin: use this material again
// tallPx: the height of the canvas in pixels, as a uniform. With it the size of picture to read comes from the distance. Without it the
// graphics card works that out, and Intel's Iris Xe draws a faint line round each picture
export function portraitMesh(pics, list, height, show, { flood = null, beyond = 0, wind = { value: 0 }, skin = null, tallPx = null } = {}) {
  const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
    m = skin || new THREE.MeshLambertMaterial({ alphaToCoverage: true, side: THREE.DoubleSide });
  if (!skin) m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { pics: { value: pics.color }, turn: { value: pics.turn }, show, wind }, tallPx && { tallPx }, flood?.uniforms);
    s.vertexShader =
      "uniform float wind;attribute vec2 row;attribute vec3 build;varying vec2 q0,q1;varying float blend,hand;varying vec3 vS,vF,vP;varying vec2 vR;\n" +
      (tallPx ? "uniform float tallPx;varying float vLod;\n" : "") +
      (flood ? flood.GLSL + LEAN : "") +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `vec3 ip = instanceMatrix[3].xyz, F = normalize(vec3(cameraPosition.x - ip.x, 0., cameraPosition.z - ip.z)), S = vec3(F.z, 0., -F.x);
        float wide = length(instanceMatrix[0].xyz), high = length(instanceMatrix[1].xyz),
          // half the trees are mirror pictures of the others
          a = row.y * (atan(F.z, F.x) + atan(-instanceMatrix[0].z, instanceMatrix[0].x)) / 6.2831853 * ${SIDES}., i = floor(a);
        blend = a - i;
        vec2 at = vec2(.5 + (uv.x - .5) * row.y, uv.y);
        hand = row.y;
        // each plant has its own width, lean and fullness
        wide *= build.x;
        vR = vec2(row.x, build.z);
        q0 = vec2((mod(i, ${SIDES}.) + at.x) / ${SIDES}., at.y);
        q1 = vec2((mod(i + 1., ${SIDES}.) + at.x) / ${SIDES}., at.y);
        vS = S; vF = F; vP = vec3(position.x * ${(2 * pics.half / 0.24).toFixed(2)}, position.y, 0.);
        ${beyond ? `if (distance(cameraPosition, ip) < ${beyond.toFixed(1)}) wide = high = 0.;` : ""}
        vec4 mvPosition = modelViewMatrix * vec4(ip ${flood ? "+ lean(ip, position.y * high, max(high, .01), wind) " : ""}+ S * (position.x * wide * ${(2 * pics.half).toFixed(3)} + build.y * position.y * high) + vec3(0., (position.y * 1.12 - .01) * high, 0.), 1.);
        gl_Position = projectionMatrix * mvPosition;${tallPx ? `
        vLod = log2(max(1., ${pics.size.toFixed(1)} * gl_Position.w / (.56 * max(high, .01) * projectionMatrix[1][1] * tallPx)));` : ""}`,
      );
    s.fragmentShader =
      (tallPx ? "varying float vLod;\n#define READ(T, P) textureLod(T, P, vLod)\n" : "#define READ(T, P) texture2D(T, P)\n") +
      "uniform sampler2D pics,turn;uniform float show;varying vec2 q0,q1;varying float blend,hand;varying vec3 vS,vF,vP;varying vec2 vR;float leafy=1.;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `if (q0.y > .97) discard; // the next picture starts above
          float row = (pow(max(q0.y, 1e-3), vR.y) + vR.x) / ${pics.rows}., t = smoothstep(.38, .62, blend);
          // from one side to the next, tufts shrink into their middles as the new ones grow out, so none is see-through
          vec2 p0 = vec2(q0.x, row), p1 = vec2(q1.x, row);
          float w0 = smoothstep(0., .06, textureLod(pics, p0, 4.5).a * 1.1 - t * 1.2 + .1), w1 = smoothstep(0., .06, textureLod(pics, p1, 4.5).a * 1.1 + t * 1.2 - 1.1);
          vec4 c0 = READ(pics, p0) * w0, c1 = READ(pics, p1) * w1;
          w0 *= mix(1., 1. - c1.a, step(.5, t)); w1 *= mix(1. - c0.a, 1., step(.5, t));
          vec4 px = READ(pics, p0) * w0 + READ(pics, p1) * w1;
          if (px.a < .03) discard;
          vec3 tone = px.rgb / px.a;
          tone = mix(tone, dot(tone, vec3(.3, .59, .11)) * vec3(1.09, 1., .87), .3 + .32 * smoothstep(40., 220., length(vViewPosition)));
          diffuseColor.rgb *= tone * tone;
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          diffuseColor.a = clamp(px.a * 1.12 + (grain - .5) * .22, 0., 1.) * show;`,
        )
        .replace(
          "#include <normal_fragment_begin>",
          `vec4 tn = (READ(turn, p0) * w0 + READ(turn, p1) * w1) / px.a;
          vec3 e = tn.xyz * 2. - 1.;
          leafy = tn.a;
          vec3 normal = normalize(mat3(viewMatrix) * (vS * e.x * hand + vec3(0., e.y, 0.) + vF * e.z));
          vec3 nonPerturbedNormal = normal;`,
        )
        .replace("#include <lights_lambert_pars_fragment>", LEAFLIGHT)
        .replace(
          "#include <lights_fragment_begin>",
          // a picture casts no shade on itself, so the side of the crown away from the sun is dimmed
          DAPPLE.replace(
            "getDirectionalLightInfo( directionalLight, directLight );",
            `getDirectionalLightInfo( directionalLight, directLight );
            directLight.color *= mix(1., mix(.3, .95, smoothstep(-.7, .8, dot(mat3(viewMatrix) * (vS * vP.x + vec3(0., 1.6 * vP.y - 1., 0.) + vF * sqrt(max(0., 1. - vP.x * vP.x))), directLight.direction))), leafy);`,
          ),
        );
  };
  if (!skin) m.customProgramCacheKey = () => "portrait" + pics.rows + pics.half + !!flood + beyond + (tallPx ? pics.size : "");
  const o = new THREE.InstancedMesh(g, m, list.length),
    row = new Float32Array(2 * list.length),
    build = new Float32Array(3 * list.length),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion();
  list.forEach((v, i) => {
    o.setMatrixAt(i, M.compose(new V3(v.x, height(v.x, v.z) - v.dip, v.z), Q.setFromAxisAngle(up, v.r), new V3(v.s, v.sy, v.s)));
    o.setColorAt(i, v.c);
    row[2 * i] = v.f % pics.rows;
    row[2 * i + 1] = rnd(i, 8, 77) < 0.5 ? -1 : 1;
    build.set([0.85 + 0.4 * rnd(i, 9, 77), 0.12 * (rnd(i, 10, 77) - 0.5), 0.85 + 0.3 * rnd(i, 11, 77)], 3 * i);
  });
  g.setAttribute("row", new THREE.InstancedBufferAttribute(row, 2));
  g.setAttribute("build", new THREE.InstancedBufferAttribute(build, 3));
  o.frustumCulled = false;
  return o;
}
