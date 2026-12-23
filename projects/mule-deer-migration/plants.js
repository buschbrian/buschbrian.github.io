// Juniper, ponderosa pine, sagebrush, rabbitbrush and dry grass, grown in code. Twigs come from one
// sheet (twigs.js) and hang on grown branches. Colors were matched to my own photos.
import * as THREE from "three";
import { ACROSS, CUT, DOWN, SHEET, TILE, drawDirt, drawTwigs, rnd } from "./twigs.js";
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
  const { levels, bump, w, h, dirt } = await new Promise((done, fail) => {
    work = new Worker(new URL("./twigs.js", import.meta.url), { type: "module" });
    work.onmessage = (e) => done(e.data);
    work.onerror = fail;
  }).catch(() => ({ ...drawTwigs(), dirt: drawDirt() }));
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
  const n = Math.sqrt(dirt.length / 4),
    soil = new THREE.DataTexture(dirt, n, n, THREE.RGBAFormat);
  soil.wrapS = soil.wrapT = THREE.RepeatWrapping;
  soil.generateMipmaps = true;
  soil.minFilter = THREE.LinearMipmapLinearFilter;
  soil.magFilter = THREE.LinearFilter;
  soil.anisotropy = 16;
  soil.needsUpdate = true;
  return { map, turn, dirt: soil };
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
          r = rad[i] * (1 + flute * sin(w)),
          m = s.clone().multiplyScalar(cos(a)).addScaledVector(t, sin(a)),
          b = 3 * flute * cos(w),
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

// a unit juniper: one across and one tall
export function juniper(level = 0, seed = 1) {
  const { R, B, dir, card, tube, bend, done } = sprout(seed),
    bark = lin("#83776c"),
    pale = lin("#b8ab9b"),
    n = [25, 21, 15][level],
    lobes = [],
    stems = [];
  for (let s = 0; s < 3; s++) {
    const a = s * 2.1 + R(),
      foot = new V3(cos(a) * 0.022, -0.03, sin(a) * 0.022),
      head = new V3(cos(a) * (0.1 + 0.1 * R()), 0.52 + 0.24 * R(), sin(a) * (0.1 + 0.1 * R())),
      line = bend(foot, head, new V3(0.16 * B(), 0, 0.16 * B()), 7);
    line.forEach((v, i) => i && v.add(new V3(0.022 * B(), 0, 0.022 * B())));
    stems.push(line);
    if (level < 2)
      tube(
        line,
        line.map((_, i) => 0.027 * (1 - 0.105 * i) + (i ? 0 : 0.006)),
        level ? 5 : 15,
        bark,
        22,
        0.16,
      );
  }
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n,
      y = 0.1 + 0.76 * t ** 1.12,
      a = i * 2.39996 + 0.7 * B(),
      wide = 0.41 * sqrt(max(0.02, 1 - ((y - 0.26) / 0.68) ** 2)),
      r = wide * (0.6 + 0.42 * R());
    lobes.push({ p: new V3(cos(a) * r, y, sin(a) * r), r: 0.095 + 0.07 * R() });
  }
  lobes.push({ p: new V3(0.03 * B(), 0.83, 0.03 * B()), r: 0.13 }, { p: new V3(0, 0.52, 0), r: 0.17 });
  const clumps = [];
  for (const o of lobes) {
    let from = stems[0][2],
      best = 9;
    for (const s of stems)
      for (const p of s) {
        const e = p.distanceTo(o.p) + (p.y > o.p.y ? 0.4 : 0);
        if (e < best) [best, from] = [e, p];
      }
    const bough = bend(from, o.p, new V3(0.05 * B(), 0.05 * R(), 0.05 * B()), 4);
    if (level < 2) tube(bough, [0.011, 0.009, 0.007, 0.005, 0.003], level ? 3 : 6, bark, 7);
    const m = [10, 4, 2][level];
    for (let i = 0; i < m; i++) {
      const z = 1 - 1.75 * ((i + R()) / m),
        a = i * 2.39996 + R(),
        w = sqrt(max(0, 1 - z * z)),
        d = new V3(cos(a) * w, z, sin(a) * w),
        p = o.p.clone().addScaledVector(d, o.r * (0.55 + 0.5 * R()));
      p.y = max(0.05, p.y);
      clumps.push({
        p,
        d: d
          .clone()
          .lerp(
            p
              .clone()
              .setY(p.y - 0.4)
              .normalize(),
            0.45,
          )
          .normalize(),
        o,
      });
      if (!level && i % 2) tube([o.p, o.p.clone().lerp(p, 0.6).addScaledVector(dir(), 0.02), p], [0.004, 0.003, 0.0015], 3, bark);
    }
    // the bare, bleached twigs an old juniper carries
    if (!level && R() < 0.45)
      for (let k = 0; k < 3; k++) {
        const d = o.p
            .clone()
            .setY((o.p.y - 0.25) * 0.8)
            .normalize()
            .addScaledVector(dir(), 0.75)
            .normalize(),
          e = o.p.clone().addScaledVector(d, o.r * (1.05 + 0.32 * R())),
          line = bend(o.p, e, dir().multiplyScalar(0.09), 4);
        line.forEach((v, i) => i && v.addScaledVector(dir(), 0.012));
        tube(line, [0.0036, 0.003, 0.0024, 0.0016, 0.0005], 3, pale);
        for (let j = 0; j < 3; j++) {
          const b = line[2 + (j % 2)];
          tube(
            [
              b,
              b.clone().addScaledVector(d, 0.03).addScaledVector(dir(), 0.05),
              b.clone().addScaledVector(d, 0.06).addScaledVector(dir(), 0.07),
            ],
            [0.002, 0.0015, 0.0005],
            3,
            pale,
          );
        }
      }
  }
  const shut = sky(clumps, 0.1),
    k0 = [0.055, 0.12, 0.3][level];
  clumps.forEach((c, i) => {
    const open = exp(-k0 * shut[i]),
      warm = B() * 0.06,
      // mid and far trees cast no shade on themselves, so they are toned down to match the near ones
      k = mix(0.3, 1.18, open) * mix(0.86, 1.1, c.p.y) * (0.9 + 0.2 * R()) * [1, 0.87, 0.83][level],
      tint = [k * (1 + warm), k, k * (1 - warm)];
    const hang = (tile, L, m) => {
      for (let j = 0; j < m; j++) {
        const g = c.d.clone().multiplyScalar(0.75).addScaledVector(up, 0.45).addScaledVector(dir(), 0.85).normalize(),
          size = L * (0.8 + 0.4 * R());
        card(
          tile,
          c.p
            .clone()
            .addScaledVector(g, -size * 0.42)
            .addScaledVector(dir(), L * 0.42),
          g,
          size,
          c.d,
          tint,
        );
      }
    };
    if (level === 0) {
      hang(SHEET.juniper, 0.085, 7);
      hang(SHEET.juniperMass, 0.115, 3);
    } else hang(SHEET.juniperMass, level === 1 ? 0.19 : 0.31, level === 1 ? 4 : 2);
  });
  return done();
}

// a unit ponderosa: one tall, with a long bare trunk and an open crown
export function pine(level = 0, seed = 1) {
  const { R, B, dir, card, tube, bend, done } = sprout(seed + 40),
    twig = lin("#786655"),
    snag = lin("#94887a"),
    bark = (t) => mix3(lin("#8f6a53"), lin("#857362"), ss(0.45, 0.9, t)),
    lean = [0.02 * B(), 0.02 * B()],
    axis = (y) => new V3(lean[0] * y + 0.006 * sin(y * 7 + seed), y, lean[1] * y + 0.006 * cos(y * 6 + seed)),
    rings = [14, 7, 3][level],
    line = Array.from({ length: rings + 1 }, (_, i) => axis(-0.01 + 0.985 * (i / rings)));
  tube(
    line,
    line.map((_, i) => {
      const t = i / rings;
      return 0.0175 * (1 - t) ** 0.85 + 0.0008 + 0.006 * exp(-t * 45);
    }),
    [18, 7, 4][level],
    bark,
    16,
  );
  const n = [54, 38, 22][level],
    low = 0.27 + 0.1 * R(),
    clumps = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.6 * R()) / n,
      y = low + (0.955 - low) * t ** 0.92,
      a = i * 2.39996 + 0.5 * B(),
      reach = 0.168 * (ss(-0.35, 0.3, t) * (1 - t) ** 0.62 + 0.09) * (0.62 + 0.55 * R()),
      rise = mix(-0.22, 0.75, t) + 0.25 * B(),
      root = axis(y),
      out = new V3(cos(a), 0, sin(a)),
      tip = root
        .clone()
        .addScaledVector(out, reach)
        .addScaledVector(up, reach * rise),
      bough = bend(root, tip, new V3(0, -reach * 0.16, 0).addScaledVector(dir(), reach * 0.12), 4);
    if (level < 2)
      tube(
        bough,
        [0.0042, 0.0036, 0.003, 0.0022, 0.001].map((r) => r * mix(1.1, 0.5, t)),
        level ? 3 : 5,
        twig,
        4,
      );
    const m = [10, 5, 2][level];
    for (let j = 0; j < m; j++) {
      const u = j ? mix(0.38, 1, (j + R()) / m) : 1,
        b = bough[min(4, floor(u * 4))].clone().lerp(bough[min(4, floor(u * 4) + 1)], u * 4 - floor(u * 4)),
        d = out
          .clone()
          .multiplyScalar(0.7)
          .addScaledVector(up, 0.5)
          .addScaledVector(dir(), j ? 0.95 : 0.25)
          .normalize(),
        p = b.clone().addScaledVector(d, j ? reach * (0.14 + 0.24 * R()) : 0);
      if (!level && j) tube([b, p], [0.0015, 0.0007], 3, twig);
      clumps.push({ p, d, o: out });
    }
  }
  if (!level)
    for (let i = 0; i < 13; i++) {
      const y = low * (0.4 + 0.75 * R()),
        a = R() * 2 * PI,
        l = 0.012 + 0.04 * R(),
        p = axis(y),
        o = new V3(cos(a), -0.12 + 0.3 * B(), sin(a));
      tube(
        [
          p,
          p.clone().addScaledVector(o, 0.012 + l * 0.5),
          p
            .clone()
            .addScaledVector(o, 0.012 + l)
            .addScaledVector(dir(), 0.006),
        ],
        [0.0024, 0.0017, 0.0006],
        4,
        snag,
      );
    }
  const shut = sky(clumps, 0.03),
    k0 = [0.05, 0.1, 0.22][level];
  clumps.forEach((c, i) => {
    const open = exp(-k0 * shut[i]),
      warm = B() * 0.05,
      k = mix(0.42, 1.12, open) * (0.88 + 0.24 * R()) * [1, 0.88, 0.83][level],
      tint = [k * (1 + warm), k, k * (1 - warm)],
      light = c.o.clone().multiplyScalar(0.7).addScaledVector(up, 0.75).addScaledVector(c.d, 0.4).normalize();
    const hang = (tile, L, m, loose) => {
      for (let j = 0; j < m; j++) {
        const g = c.d.clone().addScaledVector(dir(), loose).addScaledVector(up, 0.15).normalize(),
          size = L * (0.8 + 0.4 * R());
        card(tile, c.p.clone().addScaledVector(g, -size * 0.32), g, size, light, tint);
      }
    };
    if (level === 0) {
      // each tuft is three cards crossed round one twig, so it is round from every side
      for (let j = 0; j < 2; j++) {
        const g = c.d.clone().addScaledVector(dir(), j ? 1.1 : 0.35).addScaledVector(up, 0.15).normalize(),
          s = new V3().crossVectors(g, dir()).normalize(),
          size = 0.036 * (0.8 + 0.4 * R()),
          foot = c.p.clone().addScaledVector(g, -size * 0.4);
        for (let k = 0; k < 3; k++) card(SHEET.pine, foot, g, size, light, tint, 1, s.clone().applyAxisAngle(g, (k * PI) / 3));
      }
      hang(SHEET.pineMass, 0.05, 1, 0.8);
    } else hang(SHEET.pineMass, level === 1 ? 0.094 : 0.14, 2, 0.8);
  });
  return done();
}
const mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

// shrubs about 0.7 m across at scale 1
export function shrub(kind, level = 0, seed = 1) {
  const { R, B, dir, card, tube, bend, done } = sprout(seed + 80),
    sage = kind === "sage",
    n = (sage ? [64, 17, 5] : [46, 14, 5])[level],
    clumps = [];
  for (let i = 0; i < n; i++) {
    const z = 0.08 + 0.92 * ((i + R()) / n),
      a = i * 2.39996 + 0.5 * B(),
      w = sqrt(max(0, 1 - z * z)),
      d = new V3(cos(a) * w, z, sin(a) * w),
      lump = 1 + 0.2 * sin(a * 3 + seed) + 0.12 * B();
    clumps.push({
      d,
      p: new V3(d.x * 0.25 * lump, 0.05 + z * 0.24 * lump, d.z * 0.25 * lump),
    });
  }
  if (level < 2)
    for (let i = 0; i < (level ? 4 : 9); i++) {
      const c = clumps[floor(R() * n)],
        e = c.p;
      tube(
        bend(new V3(0.03 * B(), -0.02, 0.03 * B()), e, dir().multiplyScalar(0.05), 3),
        [0.011, 0.008, 0.005, 0.002],
        level ? 4 : 6,
        lin("#7d6f60"),
        6,
        level ? 0 : 0.14,
      );
    }
  const shut = sky(clumps, 0.1);
  clumps.forEach((c, i) => {
    const open = exp(-(sage ? 0.09 : 0.04) * shut[i] * (64 / n)),
      // shaded and old growth is duller and browner, and no two branches match
      k = mix(sage ? 0.36 : 0.56, 1.16, open) * (0.8 + 0.4 * R()),
      warm = 0.05 * B() + (sage ? 0.12 : 0.07) * (1 - open),
      cool = 0.05 * B(),
      g = c.d.clone().addScaledVector(up, 0.7).addScaledVector(dir(), 0.3).normalize(),
      L = (sage ? [0.2, 0.3, 0.42] : [0.28, 0.4, 0.56])[level] * (0.85 + 0.3 * R());
    card(
      sage ? (level ? SHEET.sageMass : SHEET.sage) : SHEET.rabbit,
      c.p.clone().addScaledVector(g, -L * 0.4),
      g,
      L,
      c.d.clone().addScaledVector(up, 0.35).normalize(),
      [k * (1 + warm), k, k * (1 - warm + cool)],
    );
  });
  return done();
}

// a bunch of dry grass. Level 0 has real blades, the others use the sheet
export function bunch(level = 0, seed = 1) {
  const { R, B, card, done } = sprout(seed + 120);
  if (level) {
    for (let i = 0; i < (level === 1 ? 4 : 2); i++) {
      const a = (i / (level === 1 ? 4 : 2)) * PI + 0.4 * B(),
        g = new V3(0.22 * B(), 1, 0.22 * B()).normalize(),
        k = 0.92 + 0.16 * R();
      card(
        SHEET.grass,
        new V3(cos(a) * 0.04 * B(), -0.012, sin(a) * 0.04 * B()),
        g,
        0.4 * (0.85 + 0.3 * R()),
        new V3(0.3 * B(), 1, 0.3 * B()).normalize(),
        [k, k, k],
        1.15,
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

// a fallen, bleached limb about 1 m long
export function limb(seed = 1) {
  const { R, B, dir, tube, bend, done } = sprout(seed + 160),
    c = (t) => lin("#a3978a").map((v) => v * (0.75 + 0.4 * t)),
    line = bend(new V3(-0.5, 0.02, 0), new V3(0.5, 0.05, 0.12 * B()), new V3(0, 0.05, 0.18 * B()), 9);
  tube(
    line,
    line.map((_, i) => 0.03 * (1 - i * 0.09)),
    7,
    c,
    12,
  );
  for (let i = 0; i < 6; i++) {
    const p = line[2 + i],
      e = p.clone().add(new V3(0.18 + 0.12 * R(), 0.03 + 0.14 * R(), (i % 2 ? 1 : -1) * (0.08 + 0.16 * R())));
    tube(bend(p, e, dir().multiplyScalar(0.05), 4), [0.011, 0.009, 0.006, 0.004, 0.001], 4, c, 8);
  }
  return done();
}

// a dry ponderosa cone, in metres, lying on its side
export function cone(seed = 1) {
  const { R, tube, done } = sprout(seed + 200),
    c = lin("#65513f"),
    at = Array.from({ length: 8 }, (_, i) => new V3(-0.05 + i * 0.0145, 0.028, 0.004 * R()));
  tube(at, [0.008, 0.03, 0.022, 0.036, 0.024, 0.029, 0.014, 0.003], 7, (t) =>
    c.map((v) => v * (0.7 + 0.8 * ((t * 7) % 2 < 1 ? 1 : 0.4))),
  );
  return done();
}

// a fallen, bleached log about 1 m long, broken at both ends, with the stubs of its branches
export function log(seed = 1) {
  const { R, B, dir, tube, bend, done } = sprout(seed + 240),
    tone = (t) => lin("#b4aa9c").map((v) => v * (0.8 + 0.25 * sin(t * 23 + seed))),
    line = bend(new V3(-0.5, 0.045, 0), new V3(0.5, 0.04, 0.05 * B()), new V3(0, 0.012 * B(), 0.07 * B()), 9),
    rad = line.map((_, i) => (0.062 - 0.0028 * i) * (0.9 + 0.2 * R()));
  tube(
    [line[0].clone().add(new V3(-0.03, 0.02, 0.01)), ...line, line[9].clone().add(new V3(0.05, 0.012, -0.008))],
    [0.004, ...rad, 0.004],
    9,
    tone,
  );
  for (let i = 0; i < 5; i++) {
    const p = line[1 + i + floor(R() * 3)],
      out = new V3(0.5 * B() + 0.3, 0.3 + R(), B()).normalize(),
      e = p.clone().addScaledVector(out, 0.08 + 0.1 * R());
    tube(bend(p, e, dir().multiplyScalar(0.025), 3), [0.018, 0.012, 0.009, 0.004], 5, tone);
  }
  return done();
}

// ---- shading. near = distances over which a plant shrinks away from the camera, sway = how far its top moves
export function plantMaterial(sheet, { bark = 0, near = "", sway = 0, wind = { value: 0 }, bake = "" } = {}) {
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
    s.vertexShader =
      "attribute vec2 rind;varying vec2 vB;varying vec3 vL;uniform float wind;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vB = rind;
        #ifdef USE_INSTANCING
        {
          vB.y += fract(dot(instanceMatrix[3].xz, vec2(.37, .73))) * 40.;
          vec3 big = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), ip = instanceMatrix[3].xyz;
          vL = position * big + ip * .37;
          float g = .5 + sin(wind * 1.1 + ip.x * .31 + ip.z * .17) * .6 + sin(wind * 2.7 + ip.x * 1.9 - ip.z * 1.3) * .3 + sin(wind * 5.3 + dot(position, vec3(31., 17., 23.))) * .12;
          vec3 push = vec3(.86, 0., .5) * (g * ${sway.toFixed(4)} * position.y * position.y);
          transformed += (push * mat3(instanceMatrix)) / (big * big) * big.y;
          float cd = length((modelViewMatrix * vec4(ip, 1.)).xyz);
          transformed *= ${near ? "smoothstep(" + near + ", cd)" : "1."} * (1. - smoothstep(700., 1700., cd));
        }
        #endif`,
      );
    s.fragmentShader =
      `varying vec2 vB; varying vec3 vL; uniform sampler2D turn; float leafy = 1., rise = 0.;
      float bh(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
      float bn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(bh(i),bh(i+vec3(1,0,0)),f.x),mix(bh(i+vec3(0,1,0)),bh(i+vec3(1,1,0)),f.x),f.y),mix(mix(bh(i+vec3(0,0,1)),bh(i+vec3(1,0,1)),f.x),mix(bh(i+vec3(0,1,1)),bh(i+vec3(1,1,1)),f.x),f.y),f.z);}
      ${bark === 3 ? "" : BARK}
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
              ? "if (solid) { float a = bn(vL * 9.), b = bn(vL * vec3(34., 60., 34.)), c = bn(vL * 150.), e = smoothstep(.55, .7, bn(vL * 17. + 4.)); diffuseColor.rgb *= (.55 + .6 * a) * (.62 + .7 * b) * (.7 + .6 * c) * mix(vec3(1.), vec3(.62, .66, .60), e * .7); }"
              : bark === 2
                ? "if (solid) diffuseColor.rgb *= plates(vB, rise);"
                : bark === 1
                  ? "if (solid) diffuseColor.rgb *= strips(vB, rise);"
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
            // rise is the height of the bark in metres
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
  m.customProgramCacheKey = () => ["plant", bark, near, sway, bake].join();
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
      // ponderosa: flat plates about four times taller than wide, made of thin flakes, between wide dark furrows
      vec3 plates(vec2 q, out float rise){
        float n=floor(q.x*.5),old=smoothstep(5.,10.,n);
        vec2 p=vec2(q.x-2.*n,q.y);p.x*=n;
        float w=max(fwidth(p.x),fwidth(p.y)*.5),near=1.-smoothstep(.22,.7,w),close=1.-smoothstep(.07,.22,w);
        p+=vec2(.75,1.3)*(vec2(bw(p*vec2(1.,.45),n),bw(p*vec2(1.,.45)+7.,n))-.5)+vec2(.34,.9)*(vec2(bw(p*vec2(4.,1.7)+3.,4.*n),bw(p*vec2(4.,1.7)+11.,4.*n))-.5);
        vec2 a=cell(p*vec2(1.,.27),n);
        float gap=.10+.28*bw(p*vec2(1.,.4)+19.,n),edge=mix(.66,smoothstep(.02,gap,a.x),near),tone=mix(.5,a.y,near),flake=.5,rim=.8,grit=.5;
        if(close>0.){vec2 b=cell(p*vec2(3.,1.15)+vec2(0.,a.y*31.),3.*n);flake=mix(.5,b.y,close);rim=mix(.8,smoothstep(.0,.2,b.x),close);grit=mix(.5,bw(p*vec2(12.,5.),12.*n),close);}
        rise=(.024+.004*flake+.003*grit)*edge*mix(.25,1.,old);
        vec3 top=mix(vec3(.98,.92,.86),vec3(1.40,1.52,1.58),flake*.6+tone*.4)*mix(.8,1.,rim)*(.86+.28*grit);
        return mix(vec3(.30,.24,.22),top,mix(.45+.55*edge,edge,old))*mix(.82,1.,old);
      }
      // juniper and sagebrush: long twisted strips of fiber, grey outside and red-brown where they have torn away
      vec3 strips(vec2 q, out float rise){
        float n=floor(q.x*.5);vec2 p=vec2((q.x-2.*n)*n+q.y*.16,q.y);
        float w=fwidth(p.x),near=1.-smoothstep(.25,.8,w),close=1.-smoothstep(.06,.2,w);
        p.x+=.9*(bw(vec2(p.x,p.y*.21),n)-.5)+.3*(bw(vec2(p.x*2.,p.y*.6)+5.,2.*n)-.5);
        vec2 a=cell(p*vec2(1.,.10),n);
        float edge=mix(.62,smoothstep(.0,.26,a.x),near),tone=mix(.5,a.y,near),f=.5,g=.5;
        if(near>0.)f=mix(.5,bw(p*vec2(5.,.42),5.*n),near);
        if(close>0.)g=mix(.5,bw(p*vec2(15.,1.1),15.*n),close);
        float lift=edge*(.45+.55*tone);
        rise=(.017*lift+.008*f+.003*g)*min(1.,n/22.);
        return mix(vec3(.72,.50,.40),vec3(1.34,1.36,1.36),clamp(lift*.8+f*.8-.12,0.,1.))*mix(.36,1.,edge)*(.62+.5*f+.36*g);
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
  WIDE = 512,
  TALL = 1024,
  FINE = 4;
// half is how far the tree reaches from its trunk in its own units, slim its width against its height
export function portraits(renderer, forms, sheet, { bark, half, slim, tall = 20 }) {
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
    const mat = plantMaterial(sheet, { bark, bake }),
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
  return { color: out[0], turn: out[1], rows: forms.length, half };
}

// upright pictures that turn to the camera and show the side it sees. show fades them in
export function portraitMesh(pics, list, height, show) {
  const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
    m = new THREE.MeshLambertMaterial({ alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { pics: { value: pics.color }, turn: { value: pics.turn }, show });
    s.vertexShader =
      "attribute float row;varying vec2 q0,q1;varying float blend;varying vec3 vS,vF;\n" +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `vec3 ip = instanceMatrix[3].xyz, F = normalize(vec3(cameraPosition.x - ip.x, 0., cameraPosition.z - ip.z)), S = vec3(F.z, 0., -F.x);
        float wide = length(instanceMatrix[0].xyz), high = length(instanceMatrix[1].xyz),
          a = (atan(F.z, F.x) + atan(-instanceMatrix[0].z, instanceMatrix[0].x)) / 6.2831853 * ${SIDES}., i = floor(a);
        blend = smoothstep(.45, .55, a - i);
        vec2 at = vec2(uv.x, (uv.y + row) / ${pics.rows}.);
        q0 = vec2((mod(i, ${SIDES}.) + at.x) / ${SIDES}., at.y);
        q1 = vec2((mod(i + 1., ${SIDES}.) + at.x) / ${SIDES}., at.y);
        vS = S; vF = F;
        vec4 mvPosition = modelViewMatrix * vec4(ip + S * (position.x * wide * ${(2 * pics.half).toFixed(3)}) + vec3(0., (position.y * 1.12 - .01) * high, 0.), 1.);
        gl_Position = projectionMatrix * mvPosition;`,
      );
    s.fragmentShader =
      "uniform sampler2D pics,turn;uniform float show;varying vec2 q0,q1;varying float blend;varying vec3 vS,vF;float leafy=1.;\n" +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `vec4 px = mix(texture2D(pics, q0), texture2D(pics, q1), blend);
          if (px.a < .03 || fract(q0.y * float(${pics.rows})) > .97) discard; // the next picture starts above
          vec3 tone = px.rgb / px.a;
          diffuseColor.rgb *= tone * tone;
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          diffuseColor.a = clamp(px.a * 1.12 + (grain - .5) * .22, 0., 1.) * show;`,
        )
        .replace(
          "#include <normal_fragment_begin>",
          `vec4 tn = mix(texture2D(turn, q0), texture2D(turn, q1), blend) / px.a;
          vec3 e = tn.xyz * 2. - 1.;
          leafy = tn.a;
          vec3 normal = normalize(mat3(viewMatrix) * (vS * e.x + vec3(0., e.y, 0.) + vF * e.z));
          vec3 nonPerturbedNormal = normal;`,
        )
        .replace("#include <lights_lambert_pars_fragment>", LEAFLIGHT)
        .replace("#include <lights_fragment_begin>", DAPPLE);
  };
  m.customProgramCacheKey = () => "portrait" + pics.rows + pics.half;
  const o = new THREE.InstancedMesh(g, m, list.length),
    row = new Float32Array(list.length),
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion();
  list.forEach((v, i) => {
    o.setMatrixAt(i, M.compose(new V3(v.x, height(v.x, v.z) - v.dip, v.z), Q.setFromAxisAngle(up, v.r), new V3(v.s, v.sy, v.s)));
    o.setColorAt(i, v.c);
    row[i] = floor(rnd(i, 5, 77) * pics.rows) % pics.rows;
  });
  g.setAttribute("row", new THREE.InstancedBufferAttribute(row, 1));
  o.frustumCulled = false;
  return o;
}
