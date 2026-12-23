// The twig sheet: sprays of juniper, pine, sagebrush, rabbitbrush and grass, drawn strand by strand with their surface
// direction, and the tile of bare dirt. It takes a second or two, so plants.js runs this file in a worker.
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
export const rnd = (i, j, s) => {
  const v = sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453;
  return v - floor(v);
};

export function drawTwigs() {
  const W = TILE * ACROSS,
    H = TILE * DOWN,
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
  // juniper: a stubby sprig that forks wide, pale at its tips
  const sprigs = (p, d, len, r, depth, tone) => {
    const n = max(2, ceil(len / 0.026)),
      leaf = blend(blend(hex(0x4d4c2a), hex(0x777347), tone), hex(0x8d8a5c), depth * 0.22);
    for (let i = 0; i < n; i++) {
      const t = (i + 1) / n,
        e = go(p, d, len / n),
        c = depth ? shade(leaf, 0.8 + 0.3 * R()) : hex(0x6d5a48);
      strand(p, e, r, r * (i === n - 1 ? 0.75 : 1), c, depth > 1 && i === n - 1 ? blend(c, hex(0xb3b07c), 0.55) : c);
      p = e;
      d = veer(d, 0.3, 0.03);
      if (depth < 3)
        for (let s = 0; s < (depth === 1 ? 1 : 2); s++)
          if (R() < 0.86) {
            const a = R() * 2 * PI,
              w = norm([cos(a), 0.25 * B(), sin(a)]);
            sprigs(
              p,
              norm(go(d, w, 1.15)),
              len * mix(0.5, 0.36, t) * (0.65 + 0.6 * R()),
              r * 0.93,
              depth + 1,
              cl(tone + 0.35 * B()),
            );
          }
    }
  };
  const brush = (p, d, len, n, r, stem) => {
    const base = go(p, d, -stem);
    strand(base, go(p, d, stem * 0.6), r * 2.6, r * 1.7, hex(0x9b8264), hex(0xa98a5a));
    for (let i = 0; i < n; i++) {
      const t = R(),
        a = R() * 2 * PI,
        o = go(base, d, stem * (0.45 + 1.15 * t)),
        side = norm([cos(a) * d[1] + sin(a) * 0.2, -cos(a) * d[0] + 0.1, sin(a)]),
        w = norm(go(d, side, mix(1.35, 0.28, t) * (0.75 + 0.5 * R()))),
        l = len * (0.72 + 0.4 * R()),
        m = go(o, w, l * 0.55),
        e = go(m, norm([w[0], w[1] - 0.16, w[2]]), l * 0.45),
        c = R() < 0.05 ? hex(0xa07c46) : blend(hex(0x545a34), hex(0x8b8c54), R());
      strand(o, m, r, r, shade(c, 0.72), c);
      strand(m, e, r, r * 0.55, c, blend(c, hex(0xb4ad68), 0.35));
    }
  };
  const tile = (n, draw) => {
    ox = (n % ACROSS) * TILE;
    oy = floor(n / ACROSS) * TILE;
    q = n * 7919;
    draw();
  };
  tile(SHEET.juniper, () => {
    for (let i = 0; i < 6; i++)
      sprigs(
        [0.5 + 0.03 * B(), 0.02, 0.05 * B()],
        norm([(i - 2.5) * 0.26 + 0.12 * B(), 1, 0.5 * B()]),
        0.4 + 0.12 * R(),
        3.2,
        0,
        R(),
      );
  });
  // the mass tiles are read small, so they keep clear gaps between clusters that survive the smaller copies
  tile(SHEET.juniperMass, () => {
    for (let i = 0; i < 96; i++) {
      const u = sqrt((i + 0.6) / 96),
        a = i * 2.39996 + 0.5 * B(),
        p = [0.5 + sin(a) * 0.34 * u * (0.85 + 0.3 * R()), 0.45 + cos(a) * 0.33 * u * (0.85 + 0.3 * R()), 0.12 * B()],
        out = norm([p[0] - 0.5 + 0.1 * B(), p[1] - 0.3, 0.3 * B()]),
        tone = R();
      if (i % 4 === 0) strand([0.5, 0.06, 0], p, 2.4, 1.2, hex(0x6d5a48));
      for (let s = 0; s < 3; s++)
        sprigs(go(p, out, -0.045), veer(out, 0.7), 0.075 + 0.04 * R(), 2.8, 2, cl(tone + 0.3 * B()));
    }
  });
  tile(SHEET.pine, () => brush([0.5, 0.3, 0], [0, 1, 0], 0.5, 330, 1.35, 0.27));
  tile(SHEET.pineMass, () => {
    // round bursts of long needles on thin twigs, with sky between them
    for (const [x, y] of [
      [0.52, 0.77],
      [0.22, 0.56],
      [0.79, 0.53],
      [0.48, 0.39],
      [0.3, 0.2],
    ]) {
      const p = [x + 0.025 * B(), y + 0.025 * B(), 0.2 * B()],
        r = 0.21 * (0.85 + 0.3 * R()),
        elbow = [mix(0.5, p[0], 0.45), p[1] * 0.5, p[2] * 0.5];
      strand([0.5, 0.01, 0], elbow, 3.2, 2.4, hex(0x7d6650));
      strand(elbow, p, 2.4, 2, hex(0x8f7758));
      for (let i = 0; i < 105; i++) {
        const a = R() * 2 * PI,
          w = norm([cos(a), sin(a) + 0.15, 0.7 * B()]),
          o = go(p, w, 0.012),
          c = R() < 0.05 ? hex(0xa07c46) : blend(hex(0x545a34), hex(0x8b8c54), R());
        strand(o, go(p, w, r * (0.45 + 0.65 * R())), 2.6, 0.9, shade(c, 0.75), blend(c, hex(0xb4ad68), 0.3));
      }
    }
  });
  const sprig = (p, d, len, size, stalk) => {
    const n = ceil(len / 0.016);
    for (let i = 0; i < n; i++) {
      const t = i / n,
        e = go(p, d, len / n);
      strand(p, e, 1.8 * size, 1.4 * size, hex(0x75695a));
      p = e;
      d = veer(d, 0.13, 0.04);
      for (let s = 0; s < 3; s++) {
        if (R() < 0.35 - t) continue;
        const a = R() * 2 * PI,
          w = norm([cos(a) * 0.8 + d[0] * 0.8, 0.75, sin(a) * 0.8]),
          l = 0.05 * size * (0.6 + 0.7 * R()),
          c = shade(blend(hex(0x7f8570), hex(0xaaae98), R()), 0.8 + 0.3 * R());
        strand(p, go(p, w, l), 0.9 * size, 2.5 * size, shade(c, 0.8), c);
      }
    }
    if (stalk)
      for (let i = 0; i < 9; i++) {
        const e = go(p, d, 0.024),
          c = blend(hex(0x9a8a62), hex(0xbfae80), R());
        strand(p, e, 1, 0.8, c);
        for (let s = 0; s < 3; s++) strand(e, go(e, norm([B(), 0.7, B()]), 0.02), 1.5, 1.1, shade(c, 0.8 + 0.35 * R()));
        p = e;
      }
  };
  tile(SHEET.sage, () => {
    for (let i = 0; i < 11; i++)
      sprig(
        [0.5 + 0.05 * B(), 0.01, 0.06 * B()],
        norm([(i - 5) * 0.14, 1, 0.4 * B()]),
        0.45 + 0.24 * R(),
        1,
        R() < 0.5,
      );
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
        R() < 0.35,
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
      if (end[1] > 0.42 && R() < 0.9)
        for (let k = 0; k < 6; k++) {
          const t = [end[0] + 0.026 * B(), end[1] + 0.018 * B(), end[2] + 0.02 * B()];
          strand(t, go(t, [0, 1, 0], 0.009), 3, 2.2, shade(blend(hex(0xa6965c), hex(0xc9b877), R()), 0.9 + 0.2 * R()));
        }
    }
  });
  tile(SHEET.grass, () => {
    for (let i = 0; i < 230; i++) {
      let p = [0.5 + 0.3 * B(), 0.004, 0.1 * B()],
        d = norm([0.55 * B() + (p[0] - 0.5) * 1.3, 1, 0.5 * B()]);
      const tall = i > 205,
        l = tall ? 0.66 + 0.24 * R() : 0.2 + 0.4 * R() + 0.12 * R() * R(),
        c = shade(blend(hex(0xa18c62), hex(0xd2c194), R()), 0.88 + 0.22 * R()),
        fall = (R() - 0.5) * 0.24;
      for (let k = 0; k < 9; k++) {
        const e = go(p, d, l / 9);
        strand(p, e, tall ? 1.35 : 2 - 0.14 * k, tall ? 1.3 : 1.9 - 0.14 * k, shade(c, 0.66 + 0.045 * k));
        if (tall && k > 5)
          for (let s = 0; s < 2; s++)
            strand(e, go(e, norm([0.35 * B(), 1, B()]), 0.034), 1.5, 0.9, shade(c, 0.86 + 0.25 * R()));
        p = e;
        d = norm([d[0] + fall, d[1] - 0.035 * k * (tall ? 0.3 : 1), d[2]]);
      }
    }
  });

  // sink the back of each spray into shade, and fill the empty part with its average color
  const S = 16;
  for (let n = 0; n < ACROSS * DOWN; n++) {
    ox = (n % ACROSS) * TILE;
    oy = floor(n / ACROSS) * TILE;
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
          dull = n === SHEET.juniperMass ? 0.85 : n === SHEET.pineMass ? 0.68 : 1,
          f =
            dull * (1 - 0.6 * ss(2, 60, mix(mix(lid(i0), lid(i0 + 1), fx), mix(lid(i0 + m), lid(i0 + m + 1), fx), fy)));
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
      const t = w / ACROSS;
      let s = 0;
      for (let y = 0; y < t; y++)
        for (let x = 0; x < t; x++) if (a[(floor(n / ACROSS) * t + y) * w + (n % ACROSS) * t + x] * k > CUT) s++;
      return s / (t * t);
    },
    goal = Array.from({ length: ACROSS * DOWN }, (_, n) => share(alpha, W, n, 1));
  for (;;) {
    const t = max(1, w / ACROSS),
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
          n = min(DOWN - 1, floor(y / t)) * ACROSS + min(ACROSS - 1, floor(x / t));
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
  const s = { ...drawTwigs(), dirt: drawDirt() };
  postMessage(s, [s.bump.buffer, s.dirt.buffer, ...s.levels.map((l) => l.data.buffer)]);
}
