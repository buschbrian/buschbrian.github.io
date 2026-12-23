// The twig sheet: sprays of juniper, pine, sagebrush, rabbitbrush and grass, drawn strand by strand with their surface
// direction, a second sheet for the oak, and the tile of bare dirt. It takes a second or two, so plants.js runs this file in a worker.
const { sin, cos, min, max, hypot, floor, ceil, sqrt, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  ss = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
export const TILE = 512,
  ACROSS = 4,
  DOWN = 2,
  CUT = 0.42;
export const SHEET = { juniper: 0, juniperMass: 1, pine: 2, pineMass: 3, sage: 4, sageMass: 5, rabbit: 6, grass: 7 };
export const OAK = { leaf: 0, mass: 1, twig: 2, rust: 3 }; // a sheet of its own, two tiles by two
export const rnd = (i, j, s) => {
  const v = sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453;
  return v - floor(v);
};

export function drawTwigs(oak = false) {
  const [across, down] = oak ? [2, 2] : [ACROSS, DOWN],
    W = TILE * across,
    H = TILE * down,
    rgb = new Float32Array(W * H * 3),
    alpha = new Float32Array(W * H),
    deep = new Float32Array(W * H).fill(-1e9),
    bump = new Uint8Array(W * H * 4).fill(128);
  let q = 0,
    ox = 0,
    oy = 0;
  const R = () => rnd(q++, 7, 61),
    B = () => R() + R() - 1,
    hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255],
    blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t)),
    shade = (c, k) => c.map((v) => v * k);
  // one round strand from a to b, in tile units with y up and z toward the viewer
  const strand = (a, b, r0, r1, c0, c1 = c0) => {
    const x0 = a[0] * TILE,
      y0 = a[1] * TILE,
      dx = b[0] * TILE - x0,
      dy = b[1] * TILE - y0,
      l = hypot(dx, dy),
      n = max(1, ceil(l / max(1, min(r0, r1) * 0.7))),
      px = l > 0.01 ? -dy / l : 1,
      py = l > 0.01 ? dx / l : 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        cx = x0 + dx * t,
        cy = y0 + dy * t,
        cz = mix(a[2], b[2], t) * TILE,
        r = mix(r0, r1, t),
        m = ceil(r + 1);
      for (let y = floor(cy) - m; y <= cy + m; y++)
        for (let x = floor(cx) - m; x <= cx + m; x++) {
          if (x < 4 || y < 1 || x > TILE - 5 || y > TILE - 5) continue;
          const ex = x - cx,
            ey = y - cy,
            cov = cl(r + 0.5 - hypot(ex, ey));
          if (cov <= 0) continue;
          const e = cl((ex * px + ey * py) / max(r, 0.5), -0.95, 0.95),
            z = cz + r * sqrt(1 - e * e),
            k = (oy + y) * W + ox + x;
          if ((cov >= 0.5 || alpha[k] === 0) && z > deep[k]) {
            deep[k] = z;
            for (let c = 0; c < 3; c++) rgb[3 * k + c] = mix(c0[c], c1[c], t);
            bump[4 * k] = 128 + 120 * e * px;
            bump[4 * k + 1] = 128 + 120 * e * py;
          }
          alpha[k] = max(alpha[k], cov);
        }
    }
  };
  const norm = (v) => {
      const l = hypot(...v) || 1;
      return v.map((c) => c / l);
    },
    go = (p, d, l) => p.map((v, i) => v + d[i] * l),
    veer = (d, k, lift = 0) => norm([d[0] + k * B(), d[1] + k * B() + lift, d[2] + k * B()]);
  // juniper: an upright cord with short branchlets close round it that curve up along it, all covered in scales
  const cord = (p, d, len, r, tone, light = 1, bare = 0) => {
    const n = max(3, ceil(len / 0.021)),
      leaf = shade(blend(hex(0x4d5633), hex(0x79824f), tone), light),
      tip = blend(leaf, shade(hex(0xbcb877), light), 0.6),
      twig = (p, d, up_, l, r, deep) => {
        const n = max(2, ceil(l / 0.013));
        for (let i = 0; i < n; i++) {
          const e = go(p, d, l / n),
            c = shade(blend(leaf, tip, (i + 1) / n), 0.8 + 0.34 * R());
          strand(p, e, r * 1.12, r * 0.84, shade(c, 0.84), c);
          p = e;
          d = norm(go(veer(d, 0.16), up_, 0.3));
          if (deep && R() < 0.85) twig(p, veer(d, 0.95), up_, l * (0.32 + 0.3 * R()), r * 0.92, 0);
        }
      };
    for (let i = 0; i < n; i++) {
      const t = i / n,
        e = go(p, d, len / n);
      strand(p, e, r, r * 0.97, t < bare ? hex(0x6d5a48) : shade(leaf, 0.72));
      p = e;
      d = veer(d, 0.12, 0.03);
      if (t < bare) continue;
      for (let s = 0; s < 3; s++) {
        const a = R() * 2 * PI,
          side = norm([cos(a) * d[1] + 0.02, -cos(a) * d[0], sin(a)]);
        twig(p, norm(go(d, side, 1 + 0.5 * R())), d, len * mix(0.24, 0.11, t) * (0.6 + 0.7 * R()), r * 0.86, 1);
      }
    }
    twig(p, d, d, 0.04, r * 0.9, 1);
  };
  // ponderosa: needles in bundles of three, spread wide round the last of the twig. The old ones at the back lean out
  // and droop, the young ones at the tip point ahead
  const tuft = (p, d, len, n, r) => {
    for (let i = 0; i < n; i++) {
      const t = sqrt(R()),
        a = i * 2.39996 + 0.6 * B(),
        side = norm([cos(a) * d[1] + 0.02, -cos(a) * d[0], sin(a)]),
        o = go(p, d, len * 0.5 * (t - 1)),
        w = norm(go(d, side, mix(2.6, 0.18, t * t) * (0.7 + 0.6 * R()))),
        l = len * (0.62 + 0.42 * R()),
        old = R() < 0.05,
        c = old ? hex(0xa07c46) : blend(hex(0x44502f), hex(0x78834b), cl(0.25 + 0.5 * t + 0.5 * B()));
      for (let k = 0; k < 3; k++) {
        const v = veer(w, 0.13),
          m = go(o, v, l * 0.55),
          e = go(m, norm([v[0], v[1] - 0.12, v[2]]), l * (0.4 + 0.08 * R())),
          q = shade(c, 0.88 + 0.24 * R());
        strand(o, m, r, r, shade(q, 0.7), q);
        strand(m, e, r, r * 0.5, q, blend(q, hex(0xa8a65c), 0.3));
      }
    }
  };
  const tile = (n, draw, own = false) => {
    if (own !== oak) return;
    ox = (n % across) * TILE;
    oy = floor(n / across) * TILE;
    q = n * 7919;
    draw();
  };
  // the two juniper tiles are ragged pieces of crown with no root of their own, so no spray reads as a star
  const clump = (n, wide, high, len, r, groups) => {
    const at = Array.from({ length: groups }, (_, i) => {
      const a = i * 2.39996 + 0.7 * B(),
        u = sqrt((i + 0.4) / groups) * (0.8 + 0.3 * R());
      return [0.5 + sin(a) * wide * u, 0.41 + cos(a) * high * u, 0.16 * B(), R(), 0.72 + 0.42 * R()];
    });
    for (let i = 0; i < n; i++) {
      const [x, y, z, tone, light] = at[i % groups],
        l = len * (0.65 + 0.7 * R()),
        p = [x + 0.075 * B(), max(0.02, y + 0.08 * B() - 0.5 * l), z + 0.06 * B()];
      cord(p, norm([(x - 0.5) * 0.7 + 0.55 * B(), 1, 0.5 * B()]), l, r, cl(tone + 0.3 * B()), light, R() < 0.12 ? 0.3 : 0);
    }
  };
  tile(SHEET.juniper, () => {
    clump(64, 0.34, 0.33, 0.2, 1.75, 19);
    // dead gray twigs, and berries that are blue-gray with a waxy bloom
    for (let i = 0; i < 5; i++) {
      let p = [0.5 + 0.28 * B(), 0.25 + 0.4 * R(), 0.1 + 0.1 * R()],
        d = norm([B(), 0.8, 0.4 * B()]);
      for (let k = 0; k < 7; k++) {
        const e = go(p, d, 0.024);
        strand(p, e, 1.5 - 0.12 * k, 1.4 - 0.12 * k, hex(0x9d9585));
        if (k % 2) strand(e, go(e, veer(d, 1.2), 0.03), 0.9, 0.7, hex(0xa79f8f));
        p = e;
        d = veer(d, 0.4);
      }
    }
    for (let i = 0; i < 16; i++) {
      const p = [0.5 + 0.3 * B(), 0.42 + 0.32 * B(), 0.08 + 0.12 * R()];
      strand(p, go(p, [0, 1, 0], 0.002), 2.8, 2.6, shade(hex(0x7d8590), 0.8 + 0.3 * R()));
    }
  });
  // the mass tile is read small, so it keeps clear gaps between clusters that survive the smaller copies
  tile(SHEET.juniperMass, () => clump(120, 0.38, 0.36, 0.13, 1.7, 24));
  tile(SHEET.pine, () => {
    strand([0.5, 0.02, 0], [0.5, 0.5, 0], 3.4, 2.4, hex(0x7d6650), hex(0xa1845c));
    tuft([0.5, 0.52, 0], [0, 1, 0], 0.44, 62, 1.05);
  });
  tile(SHEET.pineMass, () => {
    // five tufts on thin twigs, with sky between them
    for (const [x, y] of [
      [0.52, 0.76],
      [0.23, 0.58],
      [0.78, 0.55],
      [0.46, 0.4],
      [0.68, 0.26],
    ]) {
      const p = [x + 0.025 * B(), y + 0.025 * B(), 0.2 * B()],
        elbow = [mix(0.5, p[0], 0.45), p[1] * 0.5, p[2] * 0.5],
        d = norm([p[0] - elbow[0], p[1] - elbow[1], p[2] - elbow[2] + 0.3 * B()]);
      strand([0.5, 0.01, 0], elbow, 3, 2.2, hex(0x6f5a46));
      strand(elbow, p, 2.2, 1.8, hex(0x8f7758));
      tuft(p, d, 0.25 * (0.85 + 0.3 * R()), 40, 1);
    }
  });
  // sagebrush: a stem hidden by small silver leaves, each a wedge with three teeth at its end
  const sprig = (p, d, len, size, stalk) => {
    const n = ceil(len / 0.017),
      cool = R();
    for (let i = 0; i < n; i++) {
      const t = i / n,
        e = go(p, d, len / n);
      strand(p, e, 1.8 * size, 1.4 * size, shade(hex(0x82766a), 0.75 + 0.5 * R()));
      p = e;
      d = veer(d, 0.13, 0.04);
      for (let s = 0; s < 3; s++) {
        if (R() < 0.35 - t) continue;
        const a = R() * 2 * PI,
          w = norm([cos(a) * 0.9 + d[0] * 0.8, 0.7 + 0.2 * B(), sin(a) * 0.9]),
          l = 0.05 * size * (0.55 + 0.75 * R()) * mix(1.15, 0.75, t),
          // old leaves low on the stem go dull and yellow, young ones at the tip are nearly white
          c = shade(blend(blend(hex(0x6c7354), hex(0x7c8474), cool), hex(0xa3a891), cl(0.6 * t + 0.6 * B())), 0.8 + 0.32 * R()),
          m = go(p, w, l * 0.66),
          k = 0.36 * l,
          f = R() * 0.5;
        strand(p, m, 0.8 * size, 2.3 * size, shade(c, 0.74), c);
        for (const j of [-1, 0, 1])
          strand(m, go(m, norm([w[0] - j * w[1] * (0.5 + f), w[1] + j * w[0] * (0.5 + f), w[2] + 0.1]), k), 1.35 * size, 1.15 * size, c, shade(c, 1.12));
      }
    }
    // a flower stalk stands well above the leaves, a loose plume of small dry heads
    if (stalk)
      for (let i = 0; i < 15; i++) {
        const e = go(p, d, 0.0215 * size),
          c = blend(hex(0x93855f), hex(0xc3b48a), R());
        strand(p, e, 1.3 * size, 1.1 * size, shade(c, 0.85));
        d = veer(d, 0.06);
        for (let s = 0; s < 4; s++) {
          const o = go(e, norm([d[0] + 0.9 * B(), d[1] * 0.9, 0.9 * B()]), 0.034 * size * (1.1 - i / 16) * (0.5 + R()));
          strand(e, o, 0.8, 0.8, shade(c, 0.8));
          strand(o, go(o, [0, 1, 0], 0.005), 2 * size, 1.5 * size, shade(c, 0.82 + 0.4 * R()));
        }
        p = e;
      }
  };
  tile(SHEET.sage, () => {
    for (let i = 0; i < 11; i++)
      sprig([0.5 + 0.05 * B(), 0.01, 0.06 * B()], norm([(i - 5) * 0.15, 1, 0.4 * B()]), 0.4 + 0.2 * R(), 1, i % 4 === 1);
  });
  tile(SHEET.sageMass, () => {
    for (let i = 0; i < 84; i++) {
      const a = (R() - 0.5) * 2.7,
        u = 0.72 * sqrt(R());
      sprig(
        [0.5 + sin(a) * 0.5 * u, 0.01 + cos(a) * 0.6 * u, 0.2 * B()],
        norm([sin(a) * 0.7, 1, 0.5 * B()]),
        0.2 + 0.06 * R(),
        0.72,
        R() < 0.2,
      );
    }
  });
  tile(SHEET.rabbit, () => {
    // fine pale stems that end on a rounded top, under dull yellow seed heads
    for (let i = 0; i < 170; i++) {
      const a = (R() - 0.5) * 2.9,
        u = 0.55 + 0.45 * sqrt(R()),
        end = [0.5 + sin(a) * 0.43 * u, 0.06 + (0.3 + cos(a) * 0.54) * u, 0.25 * B()],
        mid = [mix(0.5, end[0], 0.45), end[1] * 0.56, end[2] * 0.5],
        c = blend(hex(0x9aa386), hex(0xc6c9ad), R());
      strand([0.5 + 0.05 * B(), 0.01, 0.1 * B()], mid, 1.4, 1.2, shade(c, 0.62));
      strand(mid, end, 1.2, 0.9, shade(c, 0.82), c);
      for (let k = 0; k < 5; k++) {
        const o = go(mid, norm([end[0] - mid[0], end[1] - mid[1], end[2] - mid[2]]), R() * 0.2);
        strand(o, go(o, norm([B() + (o[0] - 0.5), 0.8, B()]), 0.05), 1.1, 0.8, shade(c, 0.9 + 0.2 * R()));
      }
      if (end[1] > 0.4 && R() < 0.92) {
        // a head is a soft rounded cluster of small brushes. Many have gone to pale fluff, a few still hold their yellow
        const ripe = ss(0.2, 0.75, R());
        for (let k = 0; k < 9; k++) {
          const h = [end[0] + 0.03 * B(), end[1] + 0.02 * B(), end[2] + 0.03 * B()];
          strand(go(end, [0, -1, 0], 0.03), h, 0.8, 0.8, shade(c, 0.75));
          for (let j = 0; j < 9; j++) {
            const y = shade(blend(blend(hex(0x9c8642), hex(0xc0a85a), R()), hex(0xc4bb9f), cl(ripe + 0.35 * B())), 0.72 + 0.32 * R()),
              d = norm([0.9 * B(), 0.75 + 0.3 * B(), 0.9 * B()]);
            strand(h, go(h, d, 0.011 + 0.009 * R()), 0.9, 1.25, shade(y, 0.82), y);
          }
        }
      }
    }
  });
  tile(SHEET.grass, () => {
    for (let i = 0; i < 126; i++) {
      let p = [0.5 + 0.24 * B(), 0.004, 0.1 * B()],
        d = norm([0.55 * B() + (p[0] - 0.5) * 1.3, 1, 0.5 * B()]);
      const tall = i > 107,
        l = tall ? 0.6 + 0.24 * R() : 0.2 + 0.4 * R() + 0.12 * R() * R(),
        // straw, with some blades bleached gray and some still rusty
        kind = R(),
        c = shade(
          blend(blend(hex(0xa18c62), hex(0xd2c194), R()), kind < 0.2 ? hex(0xb9b3a2) : hex(0xa9784a), kind < 0.2 ? 0.7 : kind > 0.8 ? 0.5 : 0),
          0.84 + 0.28 * R(),
        ),
        fall = (R() - 0.5) * 0.24,
        broad = 0.62 + 0.42 * R();
      for (let k = 0; k < 9; k++) {
        const e = go(p, d, l / 9),
          wide = (j) => (tall ? 1.15 : broad * (1.25 + 1.1 * sin(PI * min(1, 0.2 + j / 11))) * (j > 7 ? 0.6 : 1));
        strand(p, e, wide(k), wide(k + 1), shade(c, 0.6 + 0.052 * k), shade(c, 0.65 + 0.052 * k));
        if (tall && k > 5)
          // a narrow seed head: short awned spikelets pressed along the last third of the stalk
          for (let s = 0; s < 7; s++) {
            const o = go(p, d, (l / 9) * R()),
              h = go(o, norm([d[0] + 0.55 * B(), d[1], B()]), 0.02 + 0.012 * R()),
              g = shade(blend(c, hex(0xb08a5a), 0.35), 0.8 + 0.4 * R());
            strand(o, h, 1.7, 1.2, shade(g, 0.8), g);
            strand(h, go(h, norm([d[0] + 0.5 * B(), d[1], B()]), 0.025), 0.6, 0.5, shade(c, 1.1));
          }
        p = e;
        d = norm([d[0] + fall, d[1] - 0.035 * k * (tall ? 0.3 : 1), d[2]]);
      }
    }
  });

  // Gambel oak: a leaf from its stalk along a, with s across it. Rounded lobes lean forward, widest past the middle, and
  // the two halves fold up a little along the pale midrib
  const lobed = (p, a, s, len, c, fold = 0.35) => {
    const l = len * TILE,
      det = a[0] * s[1] - a[1] * s[0],
      n = [a[1] * s[2] - a[2] * s[1], a[2] * s[0] - a[0] * s[2], det].map((v) => v * (det < 0 ? -1 : 1)),
      up_ = det < 0 ? -1 : 1,
      [x0, y0] = [p[0] * TILE, p[1] * TILE],
      f = 3.4 + 0.7 * R(),
      wide = 0.3 + 0.07 * R(),
      deep_ = 0.56 + 0.2 * R(),
      off = 0.35 * B();
    if (Math.abs(det) < 0.16) return strand(p, go(p, a, len), 0.015 * l, 0.03 * l, c);
    const half = (t, v) => {
      const e = wide * sin(PI * cl(t * 1.04) ** 1.5) ** 0.62 + 0.012;
      return e * (1 - deep_ * (0.5 + 0.5 * cos(2 * PI * (f * t + 0.12 + (v > 0 ? off : 0)))) ** 1.9 * ss(1, 0.74, t));
    };
    for (let y = floor(y0 - l); y <= y0 + l; y++)
      for (let x = floor(x0 - l); x <= x0 + l; x++) {
        if (x < 4 || y < 1 || x > TILE - 5 || y > TILE - 5) continue;
        const u = ((x - x0) * s[1] - (y - y0) * s[0]) / det / l,
          v = ((y - y0) * a[0] - (x - x0) * a[1]) / det / l,
          w = Math.abs(v),
          t = u - 0.3 * w;
        if (u < 0 || u > 1.15 || w > 0.42 || t > 0.97) continue;
        const h = half(t, v),
          cov = cl((h - w) * l * 0.6 * Math.abs(det) ** 0.5 + 0.5);
        if (cov <= 0) continue;
        const z = p[2] * TILE + (u * a[2] + v * s[2] + fold * w) * l,
          k = (oy + y) * W + ox + x,
          rib = max(ss(0.02, 0.006, w), 0.45 * ss(0.12, 0.03, Math.abs(((f * t + 0.62) % 1) - 0.5)) * ss(0.02, 0.05, w)),
          tilt = (-fold * up_ * Math.sign(v) * ss(0, 0.03, w) + 0.3 * up_ * sin(2 * PI * f * t) * ss(0.03, 0.2, w)) * up_;
        if ((cov >= 0.5 || alpha[k] === 0) && z > deep[k]) {
          deep[k] = z;
          const m = (0.9 + 0.22 * u - 0.12 * ss(0.05, 0, h - w)) * (1 + 0.3 * rib);
          for (let i = 0; i < 3; i++) rgb[3 * k + i] = c[i] * m;
          bump[4 * k] = 128 + 120 * cl(n[0] * 0.8 + tilt * s[0] * up_, -1, 1);
          bump[4 * k + 1] = 128 + 120 * cl(n[1] * 0.8 + tilt * s[1] * up_, -1, 1);
        }
        alpha[k] = max(alpha[k], cov);
      }
  };
  // a crooked gray twig with side twigs. Leaves crowd at the ends. full is the share of ends in leaf, rust the share gone brown
  const oakTwig = (p, d, len, r, size, full, rust, fork) => {
    const n = max(2, Math.round(len / 0.075)),
      bark = shade(blend(hex(0x7c7168), hex(0xa29a8e), R()), 0.85 + 0.3 * R());
    for (let i = 0; i < n; i++) {
      const e = go(p, d, len / n),
        w = r * (1 - (0.5 * (i + 1)) / n);
      strand(p, e, i ? r * (1 - (0.5 * i) / n) : r, w, bark, shade(bark, 1.06));
      strand(e, go(e, d, 0.003), w * 1.3, w * 1.1, shade(bark, 0.86));
      p = e;
      if (fork && i < n - 1 && R() < 0.72)
        oakTwig(p, norm([d[0] + (i % 2 ? 1 : -1) * (0.7 + 0.5 * R()), d[1] + 0.25, d[2] + 0.8 * B()]), len * (0.36 + 0.3 * R()), w * 0.72, size, full, rust, fork - 1);
      d = veer(d, 0.34, 0.05);
    }
    if (R() > full) {
      // buds sit in a knot at the end of a bare twig
      for (let i = 0; i < 3; i++) strand(p, go(p, veer(d, 0.8), 0.011), 1.7, 0.9, hex(0x8a5d3e));
      return;
    }
    if (hypot(p[0] - 0.5, p[1] - 0.42) > 0.47) return;
    const dry = R() < rust,
      m = dry ? 2 + floor(3 * R()) : 4 + floor(4 * R()),
      a0 = R() * 6;
    for (let i = 0; i < m; i++) {
      const a = a0 + i * 2.39996,
        side = [cos(a), 0.25 * sin(a), sin(a)],
        g = norm([d[0] * 0.55 + side[0], d[1] * 0.55 + side[1] - (dry ? 0.75 : 0.12), d[2] * 0.4 + 0.7 * side[2]]),
        // the flat of a leaf looks up and out
        look = norm([0.8 * B() + 0.4 * d[0], 0.45 + 0.7 * B(), 0.75 + 0.3 * B()]),
        s = norm([g[1] * look[2] - g[2] * look[1], g[2] * look[0] - g[0] * look[2], g[0] * look[1] - g[1] * look[0]]),
        c = dry
          ? shade(blend(hex(0x75543f), hex(0xa58a68), R()), 0.8 + 0.35 * R())
          : shade(blend(blend(hex(0x66724a), hex(0x909b63), R()), hex(0xb39b63), 0.8 * max(0, B())), 0.82 + 0.3 * R()),
        q = go(p, g, 0.12 * size);
      if (Math.abs(q[0] + g[0] * size - 0.5) > 0.49 || q[1] + g[1] * size > 0.985 || q[1] + g[1] * size < 0.01) continue;
      strand(p, q, 0.9, 0.8, shade(c, 0.9));
      lobed(q, g, s, size * (0.7 + 0.45 * R()) * (dry ? 0.9 : 1), c, dry ? 0.7 : 0.35);
    }
  };
  const fan = (n, spread, len, r, size, full, rust, fork) => {
    for (let i = 0; i < n; i++) {
      const a = (n > 1 ? (i / (n - 1) - 0.5) * 2 : 0) * spread + 0.2 * B();
      oakTwig([0.5 + 0.02 * B(), 0.006, 0.03 * B()], norm([sin(a), cos(a), 0.5 * B()]), len * (0.8 + 0.4 * R()), r, size, full, rust, fork);
    }
  };
  tile(OAK.leaf, () => fan(3, 0.6, 0.52, 3, 0.175, 0.8, 0.1, 2), true);
  tile(OAK.mass, () => fan(6, 0.85, 0.56, 2.2, 0.11, 0.72, 0.22, 2), true);
  tile(OAK.twig, () => fan(7, 0.75, 0.56, 2.4, 0.15, 0.14, 0.75, 2), true);
  tile(OAK.rust, () => fan(3, 0.6, 0.54, 3, 0.17, 0.6, 0.88, 2), true);

  // sink the back of each spray into shade, and fill the empty part with its average color
  const S = 16;
  for (let n = 0; n < across * down; n++) {
    ox = (n % across) * TILE;
    oy = floor(n / across) * TILE;
    const m = TILE / S,
      top = new Float32Array(m * m).fill(-1e9),
      mean = [0, 0, 0, 0];
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        const k = (oy + y) * W + ox + x,
          c = floor(y / S) * m + floor(x / S);
        if (alpha[k] > 0.5) top[c] = max(top[c], deep[k]);
      }
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        const k = (oy + y) * W + ox + x;
        if (!alpha[k]) continue;
        const gx = cl(x / S - 0.5, 0, m - 1.001),
          gy = cl(y / S - 0.5, 0, m - 1.001),
          i0 = floor(gy) * m + floor(gx),
          z = max(-1e4, deep[k]),
          lid = (i) => max(0, top[i] - z),
          fx = gx - floor(gx),
          fy = gy - floor(gy),
          // the mass tiles have less overlap to shade them, so they are toned to match the sprays up close
          dull = oak ? 1 : n === SHEET.juniperMass ? 0.85 : n === SHEET.pineMass ? 0.68 : 1,
          f = dull * (1 - 0.6 * ss(2, 60, mix(mix(lid(i0), lid(i0 + 1), fx), mix(lid(i0 + m), lid(i0 + m + 1), fx), fy)));
        for (let c = 0; c < 3; c++) {
          rgb[3 * k + c] *= f;
          mean[c] += rgb[3 * k + c] * alpha[k];
        }
        mean[3] += alpha[k];
      }
    for (let y = 0; y < TILE; y++)
      for (let x = 0; x < TILE; x++) {
        const k = (oy + y) * W + ox + x;
        if (!alpha[k]) for (let c = 0; c < 3; c++) rgb[3 * k + c] = mean[c] / mean[3];
      }
  }
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      alpha[y * W + x] = 1;
      rgb.fill(255, 3 * (y * W + x), 3 * (y * W + x) + 3);
    }

  // smaller copies keep the same share of leaf, so distant trees do not go bald
  const levels = [];
  let w = W,
    h = H,
    a = alpha,
    c = rgb;
  const share = (a, w, n, k) => {
      const t = w / across;
      let s = 0;
      for (let y = 0; y < t; y++)
        for (let x = 0; x < t; x++) if (a[(floor(n / across) * t + y) * w + (n % across) * t + x] * k > CUT) s++;
      return s / (t * t);
    },
    goal = Array.from({ length: across * down }, (_, n) => share(alpha, W, n, 1));
  for (;;) {
    const t = max(1, w / across),
      gain = goal.map((g, n) => {
        if (w === W || t < 4) return 1.6 * (w === W ? 0.625 : 1);
        let lo = 0.5,
          hi = 8;
        for (let i = 0; i < 9; i++) {
          const k = (lo + hi) / 2;
          if (share(a, w, n, k) < g) lo = k;
          else hi = k;
        }
        return lo;
      }),
      d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = y * w + x,
          n = min(down - 1, floor(y / t)) * across + min(across - 1, floor(x / t));
        for (let i = 0; i < 3; i++) d[4 * k + i] = cl(c[3 * k + i], 0, 255);
        d[4 * k + 3] = cl(a[k] * gain[n]) * 255;
      }
    if (w >= 8 && h >= 8) for (const k of [0, 1, w, w + 1]) if (w > 256 || k === 0) d.fill(255, 4 * k, 4 * k + 4);
    levels.push({ data: d, width: w, height: h });
    if (w === 1 && h === 1) break;
    const w2 = max(1, w >> 1),
      h2 = max(1, h >> 1),
      a2 = new Float32Array(w2 * h2),
      c2 = new Float32Array(w2 * h2 * 3);
    for (let y = 0; y < h2; y++)
      for (let x = 0; x < w2; x++) {
        let s = 0;
        const o = [0, 0, 0],
          k2 = y * w2 + x;
        for (let j = 0; j < 2; j++)
          for (let i = 0; i < 2; i++) {
            const k = min(h - 1, 2 * y + j) * w + min(w - 1, 2 * x + i),
              v = a[k] + 1e-3;
            s += v;
            a2[k2] += a[k] / 4;
            for (let e = 0; e < 3; e++) o[e] += c[3 * k + e] * v;
          }
        for (let e = 0; e < 3; e++) c2[3 * k2 + e] = o[e] / s;
      }
    [w, h, a, c] = [w2, h2, a2, c2];
  }
  return { levels, bump, w: W, h: H };
}

// bare dirt: pebbles, grit and dry litter in one repeating tile (slope x, slope z, brightness)
export function drawDirt(n = 1024) {
  const H = new Float32Array(n * n),
    T = new Float32Array(n * n).fill(1),
    w = n - 1,
    // value noise on a table of p by p random numbers, so the tile repeats
    noise = (p) => {
      const K = Float32Array.from({ length: p * p }, (_, i) => rnd(i % p, floor(i / p), p));
      return (x, y) => {
        const i = floor(x),
          j = floor(y),
          f = x - i,
          g = y - j,
          u = f * f * (3 - 2 * f),
          v = g * g * (3 - 2 * g),
          a = (j % p) * p,
          b = ((j + 1) % p) * p,
          l = i % p,
          r = (i + 1) % p;
        return (K[a + l] * (1 - u) + K[a + r] * u) * (1 - v) + (K[b + l] * (1 - u) + K[b + r] * u) * v;
      };
    },
    octaves = [
      [8, 0.9],
      [24, 0.5],
      [64, 0.28],
      [170, 0.16],
      [400, 0.1],
    ].map(([p, a]) => [p, a, noise(p)]);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let h = 0,
        t = 0;
      for (const [p, a, at] of octaves) {
        const v = at((x / n) * p, (y / n) * p) - 0.5;
        h += v * a * 7;
        t += v * a;
      }
      H[y * n + x] = h;
      T[y * n + x] = 1 + 0.35 * t;
    }
  for (let i = 0; i < 5200; i++) {
    const r = 1.6 + 15 * Math.pow(rnd(i, 1, 31), 9) + 3 * rnd(i, 2, 31),
      cx = rnd(i, 3, 31) * n,
      cy = rnd(i, 4, 31) * n,
      a = rnd(i, 5, 31) * PI,
      e = 0.6 + 0.4 * rnd(i, 6, 31),
      k = 0.72 + 0.62 * rnd(i, 7, 31),
      R = Math.ceil(r + 2),
      ca = cos(a),
      sa = sin(a);
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const u = x * ca + y * sa,
          v = (y * ca - x * sa) / e,
          d = hypot(u, v) / r,
          q = ((floor(cy) + y) & w) * n + ((floor(cx) + x) & w);
        if (d < 1) {
          H[q] = max(H[q], r * 0.75 * sqrt(1 - d * d) + H[q] * 0.3);
          T[q] = k;
        } else if (d < 1.35) T[q] *= 0.82;
      }
  }
  for (let i = 0; i < 1500; i++) {
    let x = rnd(i, 1, 41) * n,
      y = rnd(i, 2, 41) * n,
      a = rnd(i, 3, 41) * 6.283;
    const l = 10 + 34 * rnd(i, 4, 41),
      k = 0.62 + 0.9 * rnd(i, 5, 41);
    for (let s = 0; s < l; s++) {
      x += cos(a);
      y += sin(a);
      a += 0.03 * (rnd(i, s, 42) - 0.5);
      const q = ((floor(y) + n) & w) * n + ((floor(x) + n) & w);
      H[q] += 2.2;
      T[q] = k;
    }
  }
  const D = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const q = y * n + x,
        dx = H[y * n + ((x + 1) & w)] - H[y * n + ((x - 1) & w)],
        dy = H[((y + 1) & w) * n + x] - H[((y - 1) & w) * n + x];
      D.set([cl(0.5 + dx * 0.13) * 255, cl(0.5 + dy * 0.13) * 255, cl(T[q] * 0.5) * 255, 0], 4 * q);
    }
  // pine needles in pairs, each with its own shade, for the ground under the ponderosas
  for (let i = 0; i < 2600; i++) {
    const cx = rnd(i, 1, 43) * n,
      cy = rnd(i, 2, 43) * n,
      a = rnd(i, 3, 43) * 6.283,
      l = 44 + 48 * rnd(i, 4, 43),
      k = 110 + 145 * rnd(i, 5, 43);
    for (const fork of [-0.09, 0.09])
      for (let s = 0; s < l; s++) {
        const q = ((floor(cy + sin(a + fork) * s) + n) & w) * n + ((floor(cx + cos(a + fork) * s) + n) & w);
        for (const e of [q, q - (q % n) + (((q % n) + 1) & w), q - (q % n) + (((q % n) + 2) & w), (q + n) % (n * n)])
          D[4 * e + 3] = k;
      }
  }
  return D;
}

if (typeof document === "undefined" && typeof postMessage === "function") {
  const s = self.name === "oak" ? drawTwigs(true) : { ...drawTwigs(), dirt: drawDirt() };
  postMessage(s, [s.bump.buffer, ...(s.dirt ? [s.dirt.buffer] : []), ...s.levels.map((l) => l.data.buffer)]);
}
