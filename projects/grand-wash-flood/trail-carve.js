// Turns the lidar heights into the ground and walls that are drawn, one piece at a time, away from the page's main thread.
// Gentle ground keeps its lidar heights exactly. On a steep wall a 1 m grid has only a point or two, so the wall is cut at level
// lines, its line is smoothed, it is brought out to where the raw lidar points stand (pipeline/pack_trail_ground.py), and joints, ledges
// and rounded forms of up to about 1 m are drawn in. Light is worked out here too: how much sky each point sees, and from which side.
import { TILT, TOPS, gn, gn3, relief, st } from "./rock-shape.js";
const { min, max, floor, hypot, abs, sin, cos, atan, PI, round } = Math,
  OFF = [1000, 800]; // from this frame to the one the rock beds are in
let D = null;

export function begin(d) {
  const { X0, Y1, NX, NY, T, G, Z, slot, wide, wx, ws } = d;
  // heights on the grid's own points, in whole meters from the northwest corner
  const w8 = (i, j) => {
      const u = min(max(i / ws, 0), wx - 1.001),
        v = min(max(j / ws, 0), wide.length / wx - 1.001),
        a = u | 0,
        b = v | 0,
        e = u - a,
        f = v - b,
        k = b * wx + a;
      return (wide[k] * (1 - e) + wide[k + 1] * e) * (1 - f) + (wide[k + wx] * (1 - e) + wide[k + wx + 1] * e) * f;
    },
    tile = (i, j) => (i < 0 || j < 0 || i >= NX || j >= NY ? -1 : slot[j * NX + i]),
    h1 = (i, j) => {
      const a = i >> 6,
        b = j >> 6,
        t = tile(a, b);
      if (t >= 0) return Z[t * G * G + (j & 63) * G + (i & 63)];
      // the last row and column belong to the tile before
      if (!(i & 63)) {
        const s = tile(a - 1, b);
        if (s >= 0) return Z[s * G * G + (j & 63) * G + 64];
      }
      if (!(j & 63)) {
        const s = tile(a, b - 1);
        if (s >= 0) return Z[s * G * G + 64 * G + (i & 63)];
        if (!(i & 63)) {
          const q = tile(a - 1, b - 1);
          if (q >= 0) return Z[q * G * G + 64 * G + 64];
        }
      }
      return w8(i, j);
    },
    // 4 m apart, for looking farther away
    n4 = NX * 16 + 1,
    m4 = NY * 16 + 1,
    H4 = new Float32Array(n4 * m4);
  for (let j = 0; j < m4; j++) for (let i = 0; i < n4; i++) H4[j * n4 + i] = max(h1(i * 4, j * 4), h1(i * 4 + 2, j * 4 + 1), h1(i * 4 + 1, j * 4 + 3)) - 0.3;
  const W = new Map();
  for (let i = 0; i < d.walls.length; i++) W.set(d.walls[i], d.off[i] / 25);
  D = { ...d, h1, w8, n4, m4, H4, W };
}

// how far the raw points stand in front of the 1 m heights here, in meters
function wallAt(x, y, z) {
  const { W, X0, Y1 } = D,
    u = (x - X0) / 2,
    v = (Y1 - y) / 2,
    w = (z + 40) / 4,
    i = floor(u),
    j = floor(v),
    k = floor(w);
  let s = 0,
    c = 0;
  for (let a = 0; a < 2; a++)
    for (let b = 0; b < 2; b++)
      for (let e = 0; e < 2; e++) {
        const q = W.get((k + a) * 4000000 + (j + b) * 2000 + i + e);
        if (q === undefined) continue;
        const f = (a ? w - k : 1 - w + k) * (b ? v - j : 1 - v + j) * (e ? u - i : 1 - u + i) + 1e-4;
        s += f * q;
        c += f;
      }
  return c ? s / c : 0;
}

// rounded forms of the Navajo Sandstone, at a size between the lidar and rock.js: flutes, bulges and alcoves
const form = (x, y, z, nx, ny) => {
  const b = z + TILT[0] * (x + OFF[0]) + TILT[1] * (y + OFF[1]),
    nv = st(-2, 6, b - TOPS.kayenta);
  let h = relief(x, y, z, nx, ny, OFF) * (1 - 0.25 * nv);
  if (nv > 0.01) {
    const q = gn3(x * 0.07 + 11, y * 0.07 + 3, b * 0.05),
      f = gn3(x * 0.33 + 2, y * 0.33 + 9, z * 0.045);
    h += nv * ((q - 0.5) * 1.5 + (f - 0.5) * 0.7 - 0.55 * st(0.66, 0.8, gn3(x * 0.05 + 31, y * 0.05, b * 0.11)));
  }
  return h;
};

const AZ = 16,
  DX = Float32Array.from({ length: AZ }, (_, i) => cos((i / AZ) * 2 * PI)),
  DY = Float32Array.from({ length: AZ }, (_, i) => sin((i / AZ) * 2 * PI));
// light from an even sky on a small flat piece, 1 where nothing is in the way. o: the mean way the light comes, then the light
function sky(x, y, z, nx, ny, nz, o) {
  const { X0, Y1, h1, H4, n4, m4 } = D;
  let E = 0,
    lx = 0,
    ly = 0,
    lz = 0;
  for (let a = 0; a < AZ; a++) {
    const dx = DX[a],
      dy = DY[a];
    let top = 0;
    for (let t = 1.2; t < 520; t *= 1.42) {
      const u = x + dx * t - X0,
        v = Y1 - y - dy * t;
      let h;
      if (t < 26) h = h1(round(u), round(v));
      else {
        const i = round(u / 4),
          j = round(v / 4);
        if (i < 0 || j < 0 || i >= n4 || j >= m4) break;
        h = H4[j * n4 + i];
      }
      const g = (h - z) / t;
      if (g > top) top = g;
    }
    // the sky from the skyline up to straight overhead, by the angle it falls on the piece
    let lo = atan(top),
      hi = PI / 2;
    const A = nx * dx + ny * dy;
    if (A < 0) {
      if (nz <= 0) continue;
      lo = max(lo, atan(-A / nz));
    } else if (nz < 0) hi = atan(A / -nz);
    if (hi <= lo) continue;
    const s0 = sin(lo),
      s1 = sin(hi),
      f = (hi - lo) / 2 + (sin(2 * hi) - sin(2 * lo)) / 4,
      e = A * f + (nz * (s1 * s1 - s0 * s0)) / 2;
    E += e;
    lx += dx * f;
    ly += dy * f;
    lz += (s1 * s1 - s0 * s0) / 2;
  }
  const l = hypot(lx, ly, lz) || 1;
  o[0] = lx / l;
  o[1] = ly / l;
  o[2] = lz / l;
  o[3] = (2 * E) / AZ;
}

// One piece of ground. i0, j0: its northwest corner in meters from the grid's. n cells across, each step meters wide.
// lev: how far apart the level lines on walls are. mode 0 is fine ground, 1 the ground between, 2 the hills past the edge
export function piece({ i0, j0, n, step, lev, mode, most = 1.35 }) {
  const { X0, Y1, NX, NY, T, h1, w8, slot, lay, line, cuts, hills } = D,
    M = mode ? 1 : step > 1 ? 4 : 7,
    w = n + 2 * M + 1,
    nn = w * w,
    zz = new Float64Array(nn),
    hillAt = (i, j) => hills.z[min(hills.h - 1, max(0, round((hills.y - Y1 + j) / hills.s))) * hills.w + min(hills.w - 1, max(0, round((i + X0 - hills.x) / hills.s)))],
    // the cells to leave out: a finer piece covers them
    skip = (c, r) => {
      const i = i0 + (c - M + 0.5) * step,
        j = j0 + (r - M + 0.5) * step;
      if (!mode) return false;
      const a = floor(i / T),
        b = floor(j / T);
      if (mode === 2) return a >= 0 && b >= 0 && a < NX && b < NY;
      return a < 0 || b < 0 || a >= NX || b >= NY || slot[b * NX + a] >= 0;
    };
  for (let r = 0, k = 0; r < w; r++)
    for (let c = 0; c < w; c++, k++) {
      const i = i0 + (c - M) * step,
        j = j0 + (r - M) * step;
      let z = mode === 2 ? hillAt(i, j) : mode ? w8(i, j) : h1(i, j);
      if (!mode)
        for (const q of cuts) {
          const d = hypot(i + X0 - q.x, Y1 - j - q.y) - q.r;
          if (!q.hole && d < 1.5) z = min(z, q.z + max(0, d) * 2);
        }
      zz[k] = z;
    }
  // corners first, then the points where the sides of the cells cross a level line
  const start = new Int32Array(nn * 3).fill(-1),
    count = new Uint8Array(nn * 3),
    diag = new Uint8Array(nn),
    px = [],
    py = [],
    pz = [];
  for (let r = 0, k = 0; r < w; r++)
    for (let c = 0; c < w; c++, k++) {
      px.push(X0 + i0 + (c - M) * step);
      py.push(Y1 - j0 - (r - M) * step);
      pz.push(zz[k]);
      if (c < w - 1 && r < w - 1) diag[k] = abs(zz[k] - zz[k + w + 1]) <= abs(zz[k + 1] - zz[k + w]) ? 1 : 0;
    }
  const cap = most * lev;
  const split = (id, a, b) => {
    if (zz[a] > zz[b]) [a, b] = [b, a];
    const lo = zz[a],
      hi = zz[b];
    if (hi - lo < cap) return;
    let q = floor(lo / lev) + 1;
    if (q * lev - lo < 0.18 * lev) q++;
    start[id] = px.length;
    let m = 0;
    for (; m < 250 && q * lev < hi - 0.18 * lev; q++, m++) {
      const f = (q * lev - lo) / (hi - lo);
      px.push(px[a] + (px[b] - px[a]) * f);
      py.push(py[a] + (py[b] - py[a]) * f);
      pz.push(q * lev);
    }
    count[id] = m;
  };
  for (let r = 0, k = 0; r < w; r++)
    for (let c = 0; c < w; c++, k++) {
      if (c < w - 1) split(3 * k, k, k + 1);
      if (r < w - 1) split(3 * k + 1, k, k + w);
      if (c < w - 1 && r < w - 1) split(3 * k + 2, diag[k] ? k : k + 1, diag[k] ? k + w + 1 : k + w);
    }
  const nv = px.length,
    next = new Int32Array(nv * 2).fill(-1), // its neighbors along the level line
    link = (a, b) => {
      if (a < nn || b < nn) return;
      next[next[2 * a] < 0 ? 2 * a : 2 * a + 1] = b;
      next[next[2 * b] < 0 ? 2 * b : 2 * b + 1] = a;
    },
    tri = [],
    own = [], // 1 where the triangle belongs to this piece, not its margin
    side = (a, b) => {
      // the side of a cell from corner a to corner b, as the id it was split under
      if (a > b) [a, b] = [b, a];
      const d = b - a;
      return d === 1 ? 3 * a : d === w ? 3 * a + 1 : d === w + 1 ? 3 * a + 2 : 3 * (a - 1) + 2;
    },
    L = new Int32Array(600),
    R = new Int32Array(600);
  const face = (a, b, c, mine) => {
    // a, b, c turn the way that faces up. Sort them by height and remember if that turned them over
    let lo = a,
      mi = b,
      hi = c;
    while (zz[lo] > zz[mi] || zz[lo] > zz[hi]) [lo, mi, hi] = [mi, hi, lo];
    let flip = false;
    if (zz[mi] > zz[hi]) {
      [mi, hi] = [hi, mi];
      flip = true;
    }
    const e0 = side(lo, hi),
      e1 = side(lo, mi),
      e2 = side(mi, hi);
    if (!count[e0] && !count[e1] && !count[e2]) {
      tri.push(a, b, c);
      own.push(mine);
      return;
    }
    let nl = 0,
      nr = 0;
    L[nl++] = lo;
    for (let q = 0; q < count[e0]; q++) L[nl++] = start[e0] + q;
    L[nl++] = hi;
    R[nr++] = lo;
    for (let q = 0; q < count[e1]; q++) R[nr++] = start[e1] + q;
    R[nr++] = mi;
    for (let q = 0; q < count[e2]; q++) R[nr++] = start[e2] + q;
    R[nr++] = hi;
    const put = (p, q, s) => {
      if (flip) tri.push(p, q, s);
      else tri.push(p, s, q);
      own.push(mine);
    };
    let i = 1,
      j = 1;
    put(lo, L[1], R[1]);
    for (;;) {
      if (abs(pz[L[i]] - pz[R[j]]) < 1e-6 && L[i] !== R[j]) link(L[i], R[j]);
      const li = i < nl - 2,
        rj = j < nr - 2;
      if (!li && !rj) break;
      if (li && (!rj || pz[L[i + 1]] <= pz[R[j + 1]])) {
        put(L[i], L[i + 1], R[j]);
        i++;
      } else {
        put(L[i], R[j + 1], R[j]);
        j++;
      }
    }
    if (L[i] !== hi && R[j] !== hi) put(L[i], hi, R[j]);
  };
  for (let r = 0; r < w - 1; r++)
    for (let c = 0; c < w - 1; c++) {
      if (mode && skip(c, r)) continue;
      const k = r * w + c,
        mine = c >= M && r >= M && c < M + n && r < M + n ? 1 : 0;
      if (!mode && mine && cuts.some((q) => q.hole && hypot(px[k] + step / 2 - q.x, py[k] - step / 2 - q.y) < q.r)) continue;
      if (diag[k]) {
        face(k, k + w, k + w + 1, mine);
        face(k, k + w + 1, k + 1, mine);
      } else {
        face(k, k + w, k + 1, mine);
        face(k + 1, k + w, k + w + 1, mine);
      }
    }
  // take the steps of the grid out of the line of each wall
  const x = Float64Array.from(px),
    y = Float64Array.from(py),
    z = Float64Array.from(pz),
    x2 = x.slice(),
    y2 = y.slice();
  for (let pass = 0; pass < (step > 1 ? 3 : 7); pass++) {
    for (let v = nn; v < nv; v++) {
      const a = next[2 * v],
        b = next[2 * v + 1];
      if (b < 0) continue;
      x2[v] = x[v] + 0.62 * ((x[a] + x[b]) / 2 - x[v]);
      y2[v] = y[v] + 0.62 * ((y[a] + y[b]) / 2 - y[v]);
    }
    x.set(x2);
    y.set(y2);
  }
  // the points above and below each one on the same side of a cell
  const up1 = new Int32Array(nv).fill(-1),
    dn1 = new Int32Array(nv).fill(-1);
  for (let q = 0; q < 3 * nn; q++)
    for (let c = 0, f = start[q]; c + 1 < count[q]; c++) {
      up1[f + c] = f + c + 1;
      dn1[f + c + 1] = f + c;
    }
  // where a level line stops short, go along with the last point that has neighbors
  const like = (v) => {
    const b = next[2 * v + 1];
    if (b >= 0) return -1;
    const a = next[2 * v];
    return a >= 0 ? a : up1[v] >= 0 ? up1[v] : dn1[v];
  };
  for (let v = nn; v < nv; v++) {
    const a = like(v);
    if (a < 0) continue;
    x[v] = px[v] + 0.85 * (x2[a] - px[a]);
    y[v] = py[v] + 0.85 * (y2[a] - py[a]);
  }
  // which way the wall faces: square to its level line, toward the lower ground
  const ux = new Float64Array(nv),
    uy = new Float64Array(nv),
    sheer = new Float64Array(nv), // 0 on slopes a person could climb, where nothing is moved, to 1 on walls
    grad = (i, j) => {
      const a = round(i - X0),
        b = round(Y1 - j),
        e = step;
      return mode ? [w8(a - 8, b) - w8(a + 8, b), w8(a, b + 8) - w8(a, b - 8)] : [h1(a - e, b) - h1(a + e, b), h1(a, b + e) - h1(a, b - e)];
    };
  for (let v = nn; v < nv; v++) {
    const a = next[2 * v],
      b = next[2 * v + 1],
      g = grad(px[v], py[v]);
    let gx = g[0],
      gy = g[1];
    sheer[v] = st(1.5, 3.4, hypot(gx, gy) / (2 * step));
    if (b >= 0) {
      const tx = y[b] - y[a],
        ty = x[a] - x[b],
        s = tx * gx + ty * gy < 0 ? -1 : 1;
      gx = tx * s;
      gy = ty * s;
    }
    const l = hypot(gx, gy) || 1;
    ux[v] = gx / l;
    uy[v] = gy / l;
  }
  // the lowest ground nearby on the trail, so the walls stay clear where people walk and water runs
  const near = [];
  for (const q of line) if (q[0] > px[0] - 90 && q[0] < px[nn - 1] + 90 && q[1] < py[0] + 90 && q[1] > py[nn - 1] - 90) near.push(q);
  let away = 1e9; // how far floorAt()'s place is from the trail's line
  const floorAt = (a, b) => {
    let d = 1e9,
      f = -99;
    for (const q of near) {
      const e = (q[0] - a) ** 2 + (q[1] - b) ** 2;
      if (e < d) {
        d = e;
        f = q[2];
      }
    }
    away = Math.sqrt(d);
    return d < 8100 ? f : -99;
  };
  if (!mode) {
    const push = new Float64Array(nv);
    for (let v = nn; v < nv; v++) {
      const nx = ux[v],
        ny = uy[v];
      let out = wallAt(px[v], py[v], z[v]);
      const h = form(x[v], y[v], z[v], nx, ny),
        up = z[v] - floorAt(x[v], y[v]);
      let r = h;
      // where the flood reaches, drawn relief only stands out, so no gap opens between the rock and the water
      if (up < 6) r = max(r, 0) * st(0, 2.5, up) * (1 - st(4, 6, up)) + r * st(4, 6, up);
      out = max(out, up < 6 ? -0.1 : -0.8) + r;
      if (up < 9 && out > 0.1) {
        // keep the narrowest places at least 3.2 m wide
        let clear = 0.5;
        const a = px[v] - X0,
          b = Y1 - py[v];
        while (clear < 13 && h1(round(a + nx * clear), round(b - ny * clear)) < z[v] - 0.2) clear += 0.5;
        // and the camera, which stays 1.5 m from the lidar's walls, out of the rock
        out = min(out, max(0, (clear - 3.6) / 2), max(0, away - 1.7), 0.9 + 1.2 * max(0, up - 5.5));
      }
      push[v] = out * sheer[v];
    }
    // even out the push along the wall and up it, so that it bends instead of tearing
    for (let pass = 0; pass < 4; pass++) {
      const p = push.slice();
      for (let v = nn; v < nv; v++) {
        const a = next[2 * v],
          b = next[2 * v + 1];
        if (b >= 0) push[v] = 0.36 * p[v] + 0.2 * (p[a] + p[b]) + 0.12 * ((up1[v] < 0 ? p[v] : p[up1[v]]) + (dn1[v] < 0 ? p[v] : p[dn1[v]]));
        else if (like(v) >= 0) push[v] = p[like(v)];
      }
    }
    for (let v = nn; v < nv; v++) {
      x[v] += ux[v] * push[v];
      y[v] += uy[v] * push[v];
    }
  }
  // corners of the grid that sit on a wall move with the wall around them
  if (!mode) {
    const mx = new Float64Array(nn),
      my = new Float64Array(nn),
      mc = new Float64Array(nn),
      brow = new Float64Array(nn), // sides on which the wall falls away from this corner
      add = (k, v) => {
        mx[k] += x[v] - px[v];
        my[k] += y[v] - py[v];
        mc[k]++;
      },
      both = (id, a, b) => {
        if (!count[id]) return;
        const f = start[id],
          l = f + count[id] - 1;
        add(zz[a] < zz[b] ? a : b, f);
        add(zz[a] < zz[b] ? b : a, l);
        brow[zz[a] < zz[b] ? b : a]++;
      };
    for (let r = 0; r < w - 1; r++)
      for (let c = 0; c < w - 1; c++) {
        const k = r * w + c;
        both(3 * k, k, k + 1);
        both(3 * k + 1, k, k + w);
        both(3 * k + 2, diag[k] ? k : k + 1, diag[k] ? k + w + 1 : k + w);
      }
    for (let k = 0; k < nn; k++)
      if (mc[k]) {
        const f = min(1, st(0, 2.5, brow[k]) + st(1.5, 5, mc[k])) / mc[k];
        x[k] += mx[k] * f;
        y[k] += my[k] * f;
      }
  }
  // the way each point faces
  const N = new Float64Array(nv * 3);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t],
      b = tri[t + 1],
      c = tri[t + 2],
      ax = x[b] - x[a],
      ay = y[b] - y[a],
      az = z[b] - z[a],
      bx = x[c] - x[a],
      by = y[c] - y[a],
      bz = z[c] - z[a],
      nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    for (let e = 0; e < 3; e++) {
      const v = 3 * tri[t + e];
      N[v] += nx;
      N[v + 1] += ny;
      N[v + 2] += nz;
    }
  }
  // keep what belongs to this piece, with a skirt under its edge that hides any gap to the next one
  const id = new Int32Array(nv).fill(-1),
    order = [],
    I = [],
    keep = (v) => (id[v] < 0 ? ((id[v] = order.length), order.push(v), id[v]) : id[v]);
  for (let t = 0; t < own.length; t++) if (own[t]) I.push(keep(tri[3 * t]), keep(tri[3 * t + 1]), keep(tri[3 * t + 2]));
  const skirt = [],
    hem = (a, b) => {
      const e = side(a, b),
        l = [zz[a] < zz[b] ? a : b];
      for (let q = 0; q < count[e]; q++) l.push(start[e] + q);
      l.push(zz[a] < zz[b] ? b : a);
      for (let q = 0; q < l.length - 1; q++) if (id[l[q]] >= 0 && id[l[q + 1]] >= 0) skirt.push(l[q], l[q + 1]);
    };
  if (mode)
    for (let r = M; r < M + n; r++)
      for (let c = M; c < M + n; c++) {
        if (skip(c, r)) continue;
        const k = r * w + c;
        if (r === M || skip(c, r - 1)) hem(k, k + 1);
        if (r === M + n - 1 || skip(c, r + 1)) hem(k + w, k + w + 1);
        if (c === M || skip(c - 1, r)) hem(k, k + w);
        if (c === M + n - 1 || skip(c + 1, r)) hem(k + 1, k + w + 1);
      }
  else
    for (let q = 0; q < n; q++) {
      hem(M * w + M + q, M * w + M + q + 1);
      hem((M + n) * w + M + q, (M + n) * w + M + q + 1);
      hem((M + q) * w + M, (M + q + 1) * w + M);
      hem((M + q) * w + M + n, (M + q + 1) * w + M + n);
    }
  const base = order.length,
    under = new Map(),
    low = (v) => {
      if (!under.has(v)) under.set(v, base + under.size);
      return under.get(v);
    };
  for (let q = 0; q < skirt.length; q += 2) {
    const a = id[skirt[q]],
      b = id[skirt[q + 1]],
      c = low(skirt[q]),
      d = low(skirt[q + 1]);
    // both sides, since either may be seen
    I.push(a, b, c, b, d, c, a, c, b, b, c, d);
  }
  const m = base + under.size,
    P = new Float32Array(3 * m),
    Q = new Int8Array(4 * m),
    S = new Int8Array(4 * m),
    A = new Uint8Array(4 * m),
    o = [0, 0, 1, 1],
    lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  order.forEach((v, i) => {
    let nx = N[3 * v],
      ny = N[3 * v + 1],
      nz = N[3 * v + 2];
    const l = hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const X = x[v],
      Y = y[v],
      H = z[v];
    P[3 * i] = X;
    P[3 * i + 1] = H;
    P[3 * i + 2] = -Y;
    Q[4 * i] = round(nx * 127);
    Q[4 * i + 1] = round(nz * 127);
    Q[4 * i + 2] = round(-ny * 127);
    if (mode === 2) {
      o[0] = o[1] = 0;
      o[2] = 1;
      o[3] = (1 + nz) / 2;
    } else sky(X + nx * 0.8, Y + ny * 0.8, H + 0.25 + 0.4 * max(nz, 0), nx, ny, nz, o);
    S[4 * i] = round(o[0] * 127);
    S[4 * i + 1] = round(o[2] * 127);
    S[4 * i + 2] = round(-o[1] * 127);
    S[4 * i + 3] = round(min(1, o[3]) * 127);
    // on the floor: channels, how coarse the gravel is, mud, and height above the channel
    if (!mode) {
      const a = (X - X0) / T,
        b = (Y1 - Y) / T,
        ti = min(NX - 1, max(0, floor(a))),
        tj = min(NY - 1, max(0, floor(b))),
        t = slot[tj * NX + ti];
      let rill = 0,
        up = 12.7;
      if (t >= 0) {
        const u = min(31.999, (a - ti) * 32),
          e = min(31.999, (b - tj) * 32),
          c = u | 0,
          r = e | 0,
          f = u - c,
          g = e - r,
          k = t * 1089 + r * 33 + c,
          read = (s) => (lay[s + k] * (1 - f) + lay[s + k + 1] * f) * (1 - g) + (lay[s + k + 33] * (1 - f) + lay[s + k + 34] * f) * g;
        up = read(0) / 20;
        rill = read(D.count * 1089) / 255;
      }
      const bar = gn(X * 0.11 + 3, Y * 0.13) * 0.6 + gn(X * 0.4, Y * 0.4 + 7) * 0.4,
        coarse = 0.1 + 0.9 * st(0.4, 0.66, bar) * st(0.02, 0.4, up) * (0.5 + 0.7 * gn(X * 0.05 + 11, Y * 0.06 + 2));
      A[4 * i] = 255 * rill;
      A[4 * i + 1] = 255 * min(1, coarse);
      A[4 * i + 2] = 255 * st(0.45, 0.62, gn(X * 0.09 + 30, Y * 0.12 + 9)) * (1 - st(0.2, 0.7, up)) * (1 - coarse);
      A[4 * i + 3] = min(255, up * 20);
    } else A[4 * i + 3] = 255;
    for (let e = 0; e < 3; e++) {
      lo[e] = min(lo[e], P[3 * i + e]);
      hi[e] = max(hi[e], P[3 * i + e]);
    }
  });
  const drop = mode === 2 ? 90 : mode ? 22 : 1.4;
  for (const [v, i] of under) {
    const s = id[v],
      l = hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1,
      // under a wall the skirt goes back into the rock
      back = mode ? 0 : 1.2;
    P[3 * i] = P[3 * s] - (N[3 * v] / l) * back;
    P[3 * i + 1] = P[3 * s + 1] - drop * (mode ? 1 : max(0.1, N[3 * v + 2] / l));
    P[3 * i + 2] = P[3 * s + 2] + (N[3 * v + 1] / l) * back;
    for (let e = 0; e < 4; e++) {
      Q[4 * i + e] = Q[4 * s + e];
      S[4 * i + e] = S[4 * s + e];
      A[4 * i + e] = A[4 * s + e];
    }
  }
  return { P, Q, S, A, I: m < 65536 ? new Uint16Array(I) : new Uint32Array(I), box: [...lo, ...hi] };
}

if (typeof document === "undefined" && typeof self !== "undefined")
  self.onmessage = ({ data }) => {
    if (data.begin) return begin(data.begin);
    const o = piece(data.ask);
    self.postMessage({ key: data.key, o }, [o.P.buffer, o.Q.buffer, o.S.buffer, o.A.buffer, o.I.buffer]);
  };
