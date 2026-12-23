// What grows along the Fremont River where Grand Wash meets it: Fremont cottonwood, coyote willow, common reed, Russian olive and
// tamarisk. The National Park Service names all five along this river in the park (nps.gov/articles/000/
// ncpn_fremont-river-monitoring-at-capitol-reef-21.htm). Where plants stand and how tall they are comes from lidar and an aerial
// photo. Which kind stands at each place, and every leaf, is drawn in.
import * as THREE from "three";
import { rnd } from "./twigs.js";
const { sin, cos, min, max, hypot, floor, sqrt, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  V3 = THREE.Vector3,
  up = new V3(0, 1, 0),
  TILE = 512,
  lin = (h) => new THREE.Color(h).toArray();

const LEAF = { cotton: 0, mass: 1, willow: 2, reed: 3, dry: 4, olive: 5, tamarisk: 6, wrack: 7 };

// sprays of leaves on one sheet, in the same layout as the twig sheet: four across, two down, roots at the top of each square
export function riverSheet() {
  const c = document.createElement("canvas"),
    W = (c.width = 4 * TILE),
    H = (c.height = 2 * TILE),
    x = c.getContext("2d", { willReadFrequently: true });
  let q = 0;
  const R = () => rnd(q++, 5, 23),
    B = () => R() + R() - 1,
    hsl = (h, s, l) => `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`,
    stem = (a, b, m, w, col) => {
      x.strokeStyle = col;
      x.lineWidth = w;
      x.beginPath();
      x.moveTo(...a);
      x.quadraticCurveTo(...m, ...b);
      x.stroke();
    },
    // a leaf from its stalk at (px, py). round is its width against its length
    leaf = (px, py, a, l, round, col, rib, broad = 0.4) => {
      x.save();
      x.translate(px, py);
      x.rotate(a);
      x.fillStyle = col;
      x.beginPath();
      x.moveTo(0, 0);
      x.bezierCurveTo(l * 0.1, l * round * 0.9, l * broad, l * round * 0.75, l, 0);
      x.bezierCurveTo(l * broad, -l * round * 0.75, l * 0.1, -l * round * 0.9, 0, 0);
      x.fill();
      if (rib) {
        x.strokeStyle = rib;
        x.lineWidth = 1.2;
        x.beginPath();
        x.moveTo(0, 0);
        x.lineTo(l * 0.9, 0);
        x.stroke();
      }
      x.restore();
    },
    tile = (n, draw) => {
      q = n * 5003;
      x.save();
      x.beginPath();
      x.rect((n % 4) * TILE + 3, floor(n / 4) * TILE + 1, TILE - 6, TILE - 5);
      x.clip();
      x.translate((n % 4) * TILE, floor(n / 4) * TILE);
      draw();
      x.restore();
    };
  const cotton = (sprays, size) => {
    for (let i = 0; i < sprays; i++) {
      const bx = 256 + 90 * B(),
        a = PI / 2 + 0.95 * B(),
        l = 250 + 210 * R(),
        t = [bx + cos(a) * l, 8 + sin(a) * l],
        m = [bx + cos(a) * l * 0.4 + 30 * B(), 8 + sin(a) * l * 0.5];
      stem([256 + 20 * B(), 0], t, m, 3, "#8b8064");
      for (let k = 0; k < 17; k++) {
        const u = 0.22 + (0.8 * k) / 17,
          px = mix(mix(256, m[0], u), mix(m[0], t[0], u), u),
          py = mix(mix(0, m[1], u), mix(m[1], t[1], u), u),
          b = a + (k % 2 ? 1 : -1) * (0.7 + 0.8 * R()),
          lx = px + cos(b) * 15,
          ly = py + sin(b) * 15,
          light = 25 + 22 * R();
        stem([px, py], [lx, ly], [px, py], 1.3, "#a5a469");
        leaf(lx, ly, b + 0.6 * B(), size * (0.75 + 0.5 * R()), 0.62, hsl(70 + 14 * R(), 25 + 13 * R(), light - 2), hsl(66, 28, light + 11), 0.32);
      }
    }
  };
  tile(LEAF.cotton, () => cotton(9, 44));
  tile(LEAF.mass, () => cotton(17, 40));
  tile(LEAF.willow, () => {
    // straight stems with narrow leaves held upward
    for (let i = 0; i < 11; i++) {
      const bx = 256 + 60 * B(),
        lean = 0.42 * B(),
        l = 380 + 110 * R();
      stem([bx, 0], [bx + lean * l, l], [bx + lean * l * 0.35, l * 0.5], 3.4, i % 3 ? "#8a6a4a" : "#9a7f58");
      for (let k = 0; k < 34; k++) {
        const u = 0.16 + (0.86 * k) / 34,
          px = bx + lean * l * (0.7 * u * (1 - u) + u * u),
          py = l * u,
          g = 27 + 20 * R();
        leaf(px, py, PI / 2 - lean + (k % 2 ? 1 : -1) * (0.35 + 0.45 * R()), 46 + 26 * R(), 0.085, hsl(74 + 16 * R(), 15 + 11 * R(), g), 0, 0.5);
      }
    }
  });
  const reed = (dry) => {
    for (let i = 0; i < (dry ? 8 : 12); i++) {
      const bx = 256 + 95 * B(),
        lean = 0.3 * B(),
        l = (dry ? 400 : 370) + 95 * R(),
        h = dry ? 38 + 8 * R() : 68 + 12 * R(),
        s = dry ? 28 : 21 + 11 * R();
      stem([bx, 0], [bx + lean * l, l], [bx + lean * l * 0.4, l * 0.5], 4.4, hsl(h - 14, s, dry ? 52 : 40));
      for (let k = 0; k < (dry ? 5 : 10); k++) {
        const u = 0.2 + (0.75 * k) / 10,
          px = bx + lean * l * u,
          py = l * u,
          d = k % 2 ? 1 : -1,
          a = 90 + 80 * R(),
          g = (dry ? 48 : 27) + 18 * R();
        x.fillStyle = hsl(h + 6 * B(), s, g);
        // a long blade that arches out and droops
        x.beginPath();
        x.moveTo(px - 4, py);
        x.quadraticCurveTo(px + d * a * 0.5, py + 74, px + d * a, py + 30 + 50 * R());
        x.quadraticCurveTo(px + d * a * 0.5, py + 58, px + 4, py);
        x.fill();
      }
      if (dry || i % 5 === 0)
        for (let k = 0; k < 90; k++) {
          const u = k / 90,
            w = 26 * sin(PI * min(1, u * 1.25 + 0.1));
          x.strokeStyle = hsl(30 + 8 * R(), 24, (dry ? 56 : 42) + 16 * R());
          x.lineWidth = 1.6;
          const px = bx + lean * l + lean * 60 * u,
            py = l - 22 + 78 * u;
          x.beginPath();
          x.moveTo(px, py - 8);
          x.lineTo(px + w * B() * 1.3, py + 12);
          x.stroke();
        }
    }
  };
  tile(LEAF.reed, () => reed(0));
  tile(LEAF.dry, () => reed(1));
  tile(LEAF.olive, () => {
    for (let i = 0; i < 12; i++) {
      const a = PI / 2 + 0.95 * B(),
        l = 260 + 210 * R(),
        t = [256 + cos(a) * l, sin(a) * l];
      stem([256 + 20 * B(), 0], t, [256 + cos(a) * l * 0.4 + 25 * B(), sin(a) * l * 0.5], 3, "#6b5646");
      for (let k = 0; k < 30; k++) {
        const u = 0.15 + (0.88 * k) / 30,
          b = a + (k % 2 ? 1 : -1) * (0.5 + 0.7 * R()),
          g = 40 + 24 * R();
        leaf(256 + cos(a) * l * u, sin(a) * l * u, b, 38 + 20 * R(), 0.15, hsl(78 + 20 * R(), 10 + 9 * R(), g), hsl(80, 10, g + 10), 0.5);
      }
    }
  });
  tile(LEAF.tamarisk, () => {
    for (let i = 0; i < 16; i++) {
      const a = PI / 2 + 0.8 * B(),
        l = 240 + 230 * R();
      stem([256 + 20 * B(), 0], [256 + cos(a) * l, sin(a) * l], [256 + cos(a) * l * 0.4 + 30 * B(), sin(a) * l * 0.5], 2.4, "#6f4a3a");
      for (let k = 0; k < 90; k++) {
        const u = 0.2 + (0.82 * k) / 90,
          b = a + (k % 2 ? 1 : -1) * (0.35 + 0.5 * R());
        x.strokeStyle = hsl(92 + 20 * R(), 18 + 10 * R(), 32 + 20 * R());
        x.lineWidth = 2.4;
        const px = 256 + cos(a) * l * u,
          py = sin(a) * l * u,
          n = 16 + 26 * R() * (1 - 0.5 * u);
        x.beginPath();
        x.moveTo(px, py);
        x.lineTo(px + cos(b) * n, py + sin(b) * n);
        x.stroke();
      }
    }
  });
  // what the water leaves in a line: broken reed, twigs and bark, seen from above
  tile(LEAF.wrack, () => {
    for (let k = 0; k < 420; k++) {
      const px = 256 + 200 * B(),
        py = 256 + 120 * B(),
        a = 0.5 * B() + (R() < 0.2 ? 1.2 * B() : 0),
        l = 16 + 90 * R() * R();
      x.strokeStyle = hsl(22 + 14 * R(), 18 + 22 * R(), 18 + 34 * R());
      x.lineWidth = 1.5 + 4.5 * R() * R();
      x.beginPath();
      x.moveTo(px - cos(a) * l, py - sin(a) * l);
      x.lineTo(px + cos(a) * l, py + sin(a) * l);
      x.stroke();
    }
  });
  // smaller copies must not take in black from around the leaves, so the empty parts of each square get its mean color
  const im = x.getImageData(0, 0, W, H),
    d = im.data;
  for (let n = 0; n < 8; n++) {
    const s = [0, 0, 0, 0],
      each = (f) => {
        for (let j = 0; j < TILE; j++)
          for (let i = 0, k = 4 * ((floor(n / 4) * TILE + j) * W + (n % 4) * TILE); i < TILE; i++, k += 4) f(k);
      };
    each((k) => {
      if (d[k + 3] > 200) for (const e of [0, 1, 2, 3]) s[e] += e < 3 ? d[k + e] : 1;
    });
    each((k) => {
      if (d[k + 3] < 20) for (const e of [0, 1, 2]) d[k + e] = s[e] / s[3];
    });
  }
  // the plain corner that bark and wood use
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) d.set([255, 255, 255, 255], 4 * (j * W + i));
  const map = new THREE.DataTexture(new Uint8Array(d.buffer), W, H, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  const turn = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
  turn.needsUpdate = true;
  return { map, turn };
}

function grow(seed) {
  const P = [],
    N = [],
    C = [],
    U = [],
    K = [],
    I = [];
  let q = 0;
  const R = () => rnd(q++, seed, 37),
    B = () => R() + R() - 1,
    dir = () => new V3(B(), B(), B());
  const card = (n, p, g, L, normal, tint, wide = 1, across) => {
    const o = P.length / 3,
      s = across || new V3().crossVectors(g, dir()).normalize(),
      flip = R() < 0.5 ? 1 : -1,
      m = 4 / TILE;
    for (const [f, e] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      const k = L * 0.5 * f * wide;
      P.push(p.x + g.x * L * e + s.x * k, p.y + g.y * L * e + s.y * k, p.z + g.z * L * e + s.z * k);
      const v = normal.clone().addScaledVector(s, 0.35 * f).addScaledVector(g, 0.3 * e).normalize();
      N.push(v.x, v.y, v.z);
      C.push(...tint.map((v) => v * mix(0.6, 1.1, e)));
      U.push(((n % 4) + mix(m, 1 - m, (f * flip + 1) / 2)) / 4, (floor(n / 4) + mix(m, 1 - m, e)) / 2);
      K.push(0, 0);
    }
    I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  };
  const tube = (pts, rad, sides, tint, cells = 6) => {
    const o = P.length / 3;
    let v = R() * 90;
    pts.forEach((p, i) => {
      const d = pts[min(pts.length - 1, i + 1)].clone().sub(pts[max(0, i - 1)]).normalize(),
        s = new V3().crossVectors(d, Math.abs(d.y) > 0.9 ? new V3(1, 0, 0) : up).normalize(),
        t = new V3().crossVectors(d, s);
      if (i) v += (p.distanceTo(pts[i - 1]) * cells) / (2 * PI * max(rad[0] * 0.35, rad[i]));
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * 2 * PI,
          m = s.clone().multiplyScalar(cos(a)).addScaledVector(t, sin(a));
        P.push(p.x + m.x * rad[i], p.y + m.y * rad[i], p.z + m.z * rad[i]);
        N.push(m.x, m.y, m.z);
        C.push(...tint);
        U.push(0.0005, 0.001);
        K.push(2 * cells + k / sides, v);
        if (i && k < sides) {
          const a0 = o + (i - 1) * (sides + 1) + k,
            b0 = a0 + sides + 1;
          I.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
        }
      }
    });
  };
  const done = () => {
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of [["position", P, 3], ["normal", N, 3], ["color", C, 3], ["uv", U, 2], ["rind", K, 2]])
      g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    g.setIndex(I);
    return g;
  };
  return { R, B, dir, card, tube, done };
}
const bow = (a, b, c, n) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return a.clone().lerp(b, t).addScaledVector(c, 4 * t * (1 - t));
  });

// a tree one tall: trunk, limbs, and leaves in rounded masses at the ends of the limbs. near is 1 for the full tree
function tree(seed, near, { tile, mass, bark, tint, trunk, wide, low, stems = 1, L, thick }) {
  const { R, B, dir, card, tube, done } = grow(seed),
    lobes = [];
  let q = 0;
  const r = () => rnd(q++, seed, 53),
    b = () => r() + r() - 1;
  for (let k = 0; k < stems; k++) {
    const a0 = r() * 6.28,
      foot = new V3(stems > 1 ? 0.05 * cos(a0) : 0, -0.02, stems > 1 ? 0.05 * sin(a0) : 0),
      fork = foot.clone().add(new V3(0.09 * b() + (stems > 1 ? 0.12 * cos(a0) : 0), trunk * (0.85 + 0.3 * r()), 0.09 * b() + (stems > 1 ? 0.12 * sin(a0) : 0))),
      line = bow(foot, fork, new V3(0.03 * b(), 0, 0.03 * b()), 4);
    tube(line, [1.5, 1.05, 0.95, 0.88, 0.8].map((v) => v * thick), near ? 9 : 5, bark, 9);
    const n = stems > 1 ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const a = a0 + i * 2.39996 + 0.5 * b(),
        // the first limbs reach out low, the last go up through the crown
        t = (i + 0.5) / n,
        out = wide * mix(0.95, 0.22, t) * (0.75 + 0.45 * r()),
        end = new V3(fork.x + cos(a) * out, mix(low + 0.12, 0.86, t) + 0.05 * b(), fork.z + sin(a) * out),
        from = line[4].clone().lerp(line[3], r()),
        limb = bow(from, end, new V3(-cos(a) * 0.03, -0.03 + 0.05 * b(), -sin(a) * 0.03), 5);
      tube(limb, [0.62, 0.5, 0.4, 0.3, 0.2, 0.08].map((v) => v * thick), near ? 6 : 3, bark, 6);
      lobes.push([end, 0.13 + 0.06 * r()]);
      for (let j = 0; j < 3; j++) {
        const p = limb[2 + j].clone().add(new V3(0.15 * b(), 0.05 + 0.1 * r(), 0.15 * b()));
        lobes.push([p, 0.09 + 0.07 * r()]);
        if (near) tube(bow(limb[2 + j], p, new V3(), 2), [0.22, 0.14, 0.05].map((v) => v * thick), 4, bark, 5);
      }
    }
  }
  const mid = new V3(0, (low + 1) / 2, 0),
    per = near ? mass : max(3, floor(mass / 6)),
    size = near ? L : L * 2.1;
  for (const [c, rad] of lobes)
    for (let i = 0; i < per; i++) {
      const d = dir().normalize(),
        p = c.clone().add(new V3(d.x * rad, d.y * rad * 0.72, d.z * rad).multiplyScalar(0.45 + 0.6 * R()));
      if (p.y < low) p.y = low + 0.06 * R();
      const out = p.clone().sub(mid).setY((p.y - mid.y) * 0.8 + 0.12),
        // leaves inside the crown and on its underside get less sky
        open = cl(0.32 + 0.9 * (out.length() / 0.5) * 0.55 + 0.5 * (p.y - low) + 0.22 * d.y),
        k = mix(0.42, 1.12, open) * (0.8 + 0.4 * R()),
        g = d.clone().multiplyScalar(0.7).add(new V3(0, 0.1 - 0.5 * R(), 0)).add(dir().multiplyScalar(0.6)).normalize(),
        s = size * (0.75 + 0.5 * R());
      card(tile[near ? 0 : 1], p.addScaledVector(g, -0.4 * s), g, s, out.normalize().addScaledVector(d, 0.5).normalize(), [k * tint[0] * (1 + 0.08 * B()), k * tint[1], k * tint[2]]);
    }
  return done();
}
export const cottonwood = (near, seed) =>
  tree(seed, near, { tile: [LEAF.cotton, LEAF.mass], mass: 20, bark: lin("#a79c8c"), tint: [0.92, 0.98, 0.8], trunk: 0.27, wide: 0.33, low: 0.24, L: 0.105, thick: 0.021 });
export const olive = (near, seed) =>
  tree(seed, near, { tile: [LEAF.olive, LEAF.olive], mass: 15, bark: lin("#75655a"), tint: [0.9, 0.95, 0.9], trunk: 0.2, wide: 0.36, low: 0.12, stems: 3, L: 0.17, thick: 0.02 });
export const tamarisk = (near, seed) =>
  tree(seed, near, { tile: [LEAF.tamarisk, LEAF.tamarisk], mass: 12, bark: lin("#7a5a4a"), tint: [0.86, 0.95, 0.76], trunk: 0.14, wide: 0.34, low: 0.05, stems: 4, L: 0.24, thick: 0.013 });

// a clump of stems one tall. Willow and reed grow in thickets of many clumps
export function clump(kind, near, seed) {
  const { R, B, card, done } = grow(seed + 40),
    willow = kind === "willow",
    n = near ? (willow ? 30 : 22) : 5;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + B(),
      u = sqrt((i + 0.4) / n) * (near ? 0.5 : 0.3),
      lean = (willow ? 0.7 : 0.4) * u + 0.16 * B(),
      dry = !willow && (near ? i % 4 === 1 : i === 1),
      g = new V3(cos(a) * lean, 1, sin(a) * lean).normalize(),
      s = (0.5 + 0.55 * R()) * (dry ? 1.04 : 1),
      k = (0.78 + 0.4 * R()) * mix(0.86, 1.08, u * 2);
    card(
      willow ? LEAF.willow : dry ? LEAF.dry : LEAF.reed,
      new V3(cos(a) * u, -0.03, sin(a) * u),
      g,
      s,
      new V3(cos(a) * 0.5, 0.85, sin(a) * 0.5).normalize(),
      willow ? [k * 0.95, k, k * 0.86] : [k * 0.96, k, k * 0.82],
      near ? (willow ? 0.6 : 0.75) : 1.4,
      new V3(-sin(a), 0, cos(a)).applyAxisAngle(up, near ? 0.9 * B() : i * 0.8),
    );
  }
  return done();
}
// a flat mat of litter about 1 m across, lying on the ground
export function wrack(seed) {
  const { R, B, card, done } = grow(seed + 90);
  for (let i = 0; i < 3; i++) {
    const a = 0.5 * B(),
      g = new V3(sin(a), 0.06 * B(), cos(a)).normalize();
    card(LEAF.wrack, new V3(-0.5 * g.x + 0.12 * B(), 0.025 + 0.022 * i, -0.5 * g.z + 0.1 * B()), g, 1, up, [0.8 + 0.3 * R(), 0.8 + 0.2 * R(), 0.75], 1.3, new V3(cos(a), 0.05 * B(), -sin(a)));
  }
  return done();
}

// Many copies of a few shapes. Copies near the eye use the full shape and the rest a light one. Moving 3 m sorts them again
const M = new THREE.Matrix4(),
  qt = new THREE.Quaternion(),
  e3 = new THREE.Euler(),
  a3 = new V3(),
  b3 = new V3();
export function crowd(S, forms, mat, list, { near = 34, far = 900, order = 0 } = {}) {
  const n = list.length;
  if (!n) return () => {};
  const place = new Float32Array(16 * n),
    tone = new Float32Array(3 * n),
    size = new Float32Array(n),
    meshes = forms.map((g) => {
      const o = new THREE.InstancedMesh(g, mat, n);
      o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * n), 3);
      o.frustumCulled = false;
      o.receiveShadow = true;
      o.renderOrder = order;
      S.add(o);
      return o;
    });
  list.forEach((v, i) => {
    qt.setFromEuler(e3.set(v.tx || 0, v.r, v.tz || 0));
    M.compose(a3.set(v.x, v.z, -v.y), qt, b3.set(v.s, v.sy ?? v.s, v.sz ?? v.s)).toArray(place, 16 * i);
    v.c.toArray(tone, 3 * i);
    size[i] = max(v.s, v.sy ?? v.s);
  });
  let ox = 1e9,
    oy = 0,
    oz = 0;
  return (cam) => {
    const x = cam.position.x,
      y = -cam.position.z,
      z = cam.position.y;
    if (hypot(x - ox, y - oy, z - oz) < 3) return;
    ox = x;
    oy = y;
    oz = z;
    const c = [0, 0];
    for (let i = 0; i < n; i++) {
      const d = hypot(place[16 * i + 12] - x, place[16 * i + 14] + y, place[16 * i + 13] - z);
      if (d > far * cl(size[i], 0.35, 4)) continue;
      const k = d < near * cl(size[i] * 0.6, 0.6, 2.6) ? 0 : 1,
        j = c[k]++;
      meshes[k].instanceMatrix.array.set(place.subarray(16 * i, 16 * i + 16), 16 * j);
      meshes[k].instanceColor.array.set(tone.subarray(3 * i, 3 * i + 3), 3 * j);
    }
    meshes.forEach((o, k) => {
      o.count = c[k];
      o.visible = c[k] > 0;
      o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true;
    });
  };
}
