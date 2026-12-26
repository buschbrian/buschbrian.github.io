// The ground and the flood along the whole trail, from the upper trailhead to the Fremont River across Highway 24.
// Meters: x east, y north, z up, from 482000 E 4235800 N 1600 m, the same frame as the canyon view. In three.js that is (x, z, -y).
// The heights are USGS lidar and the water is the flood model. Both sit in 64 m tiles (pipeline/pack_trail.py, pack_trail_water.py).
import * as THREE from "three";
import { get, unzip } from "./data.js";
const { min, max, floor, hypot, ceil, sqrt, fround } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  G = 65, // height nodes across a tile, 1 m apart
  N = 33, // water nodes across a tile, 2 m apart
  FROM = 715, // the first and last minutes the page plays
  TO = 859;

const sheet = (w, h, format, n) => {
  const t = new THREE.DataTexture(new Float32Array(w * h * n), w, h, format, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
};

export async function loadTrail() {
  const [J, zb, wb] = await Promise.all([
      get("trail.json").then((r) => r.json()),
      unzip("trail_z.bin.gz"),
      unzip("trail_water.bin.gz"),
    ]),
    [X0, Y1, NX, NY, T] = J.box,
    slot = new Int16Array(NX * NY).fill(-1),
    wslot = new Int16Array(NX * NY).fill(-1),
    count = J.tiles.length,
    Z = new Float32Array(count * G * G);
  // heights
  const dz = new Int16Array(zb, 0, count * G * G);
  J.tiles.forEach(([i, j], t) => {
    slot[j * NX + i] = t;
    let k = t * G * G,
      left = 0;
    for (let r = 0; r < G; r++) {
      let v = (left += dz[k]);
      Z[k++] = v / 100;
      for (let c = 1; c < G; c++) Z[k++] = (v += dz[k - 1]) / 100;
    }
  });
  const [wx, wy, ws] = J.wide,
    wide = Float32Array.from(new Int16Array(zb, count * G * G * 2, wx * wy), (v) => v / 10),
    wideAt = (x, y) => {
      const u = cl((x - X0) / ws, 0, wx - 1.001),
        v = cl((Y1 - y) / ws, 0, wy - 1.001),
        i = u | 0,
        j = v | 0,
        a = u - i,
        b = v - j,
        k = j * wx + i;
      return (wide[k] * (1 - a) + wide[k + 1] * a) * (1 - b) + (wide[k + wx] * (1 - a) + wide[k + wx + 1] * a) * b;
    },
    tileAt = (x, y, s = slot) => {
      const i = floor((x - X0) / T),
        j = floor((Y1 - y) / T);
      return i < 0 || j < 0 || i >= NX || j >= NY ? -1 : s[j * NX + i];
    },
    // height of the ground in meters above 1600 m
    hAt = (x, y) => {
      const t = tileAt(x, y);
      if (t < 0) return wideAt(x, y);
      const u = (x - X0) % T,
        v = (Y1 - y) % T,
        i = u | 0,
        j = v | 0,
        a = u - i,
        b = v - j,
        k = t * G * G + j * G + i;
      return (Z[k] * (1 - a) + Z[k + 1] * a) * (1 - b) + (Z[k + G] * (1 - a) + Z[k + G + 1] * a) * b;
    },
    slopeAt = (x, y, e = 1) => hypot(hAt(x + e, y) - hAt(x - e, y), hAt(x, y + e) - hAt(x, y - e)) / (2 * e);
  // both sets of tiles go into one picture each. The index picture says where: red is the ground's place plus 1, green the water's
  const cols = ceil(sqrt(count)),
    rows = ceil(count / cols),
    hT = sheet(cols * G, rows * G, THREE.RedFormat, 1);
  for (let t = 0; t < count; t++)
    for (let r = 0; r < G; r++)
      hT.image.data.set(
        Z.subarray(t * G * G + r * G, t * G * G + (r + 1) * G),
        (floor(t / cols) * G + r) * cols * G + (t % cols) * G,
      );
  const W = J.water,
    wn = W.tiles.length,
    F = W.times.length,
    n2 = N * N,
    lev = new Int16Array(wn * F * n2),
    cur = new Int8Array(2 * wn * F * n2),
    arr = new Float32Array(wn * n2),
    wcols = ceil(sqrt(wn)),
    wrows = ceil(wn / wcols);
  W.tiles.forEach(([i, j], t) => {
    wslot[j * NX + i] = t;
    const at = t * F * n2 * 4,
      l = new Int16Array(wb, at, F * n2),
      c = new Int8Array(wb, at + F * n2 * 2, 2 * F * n2),
      o = t * F * n2;
    lev.set(l, o);
    cur.set(c, 2 * o);
    for (let k = n2; k < F * n2; k++) {
      lev[o + k] += lev[o + k - n2];
      cur[2 * o + k] += cur[2 * o + k - n2];
      cur[2 * o + F * n2 + k] += cur[2 * o + F * n2 + k - n2];
    }
    arr.set(Float32Array.from(new Uint16Array(wb, wn * F * n2 * 4 + t * n2 * 2, n2), (v) => v / 10), t * n2);
  });
  const ix = new THREE.DataTexture(new Float32Array(NX * NY * 4), NX, NY, THREE.RGBAFormat, THREE.FloatType);
  for (let k = 0; k < NX * NY; k++) {
    ix.image.data[4 * k] = slot[k] + 1;
    ix.image.data[4 * k + 1] = wslot[k] + 1;
  }
  ix.needsUpdate = true;
  const tA = sheet(wcols * N, wrows * N, THREE.RGBAFormat, 4),
    tB = sheet(wcols * N, wrows * N, THREE.RGBAFormat, 4),
    U = {
      trIx: { value: ix },
      trZ: { value: hT },
      trA: { value: tA },
      trB: { value: tB },
      trK: { value: 0 },
      trM: { value: 715 },
    };
  const fill = (t, f) => {
    const d = t.image.data;
    for (let s = 0; s < wn; s++) {
      const o = s * F * n2;
      for (let r = 0, k = 0; r < N; r++) {
        let q = 4 * ((floor(s / wcols) * N + r) * wcols * N + (s % wcols) * N);
        for (let c = 0; c < N; c++, k++, q += 4) {
          d[q] = lev[o + f * n2 + k] / 100;
          d[q + 1] = cur[2 * o + f * n2 + k] / 16;
          d[q + 2] = cur[2 * o + (F + f) * n2 + k] / 16;
          d[q + 3] = arr[s * n2 + k];
        }
      }
    }
    t.needsUpdate = true;
  };
  let shown = -1,
    now = 715;
  const set = (m) => {
    now = m;
    let f = 0;
    while (f < F - 2 && W.times[f + 1] <= m) f++;
    if (f !== shown) {
      fill(tA, f);
      fill(tB, f + 1);
      shown = f;
    }
    U.trK.value = cl((m - W.times[f]) / (W.times[f + 1] - W.times[f]));
    U.trM.value = m;
  };
  // the water at a place: level, current east and north, and the minute it arrives. null where water never comes
  const waterAt = (x, y) => {
    const s = tileAt(x, y, wslot);
    if (s < 0) return null;
    const u = ((x - X0) % T) / 2,
      v = ((Y1 - y) % T) / 2,
      i = u | 0,
      j = v | 0,
      a = u - i,
      b = v - j,
      base = 4 * ((floor(s / wcols) * N + j) * wcols * N + (s % wcols) * N + i),
      w = wcols * N * 4,
      k = U.trK.value,
      g = (c) => {
        const f = (d) =>
          (d[base + c] * (1 - a) + d[base + 4 + c] * a) * (1 - b) + (d[base + w + c] * (1 - a) + d[base + w + 4 + c] * a) * b;
        return f(tA.image.data) * (1 - k) + f(tB.image.data) * k;
      },
      come = g(3);
    return { level: g(0) - 3 * cl((come - now) / 1.5), u: g(1), v: g(2), come };
  };
  // the highest water at a place in the saved moments: its level, depth in meters, and the minute it comes. null where water never comes
  let tops = null;
  const peakAt = (x, y) => {
    const s = tileAt(x, y, wslot);
    if (s < 0) return null;
    if (!tops) {
      tops = { v: new Float32Array(wn * n2), f: new Uint8Array(wn * n2) };
      for (let t = 0; t < wn; t++)
        for (let k = 0; k < n2; k++) {
          let v = -1e9;
          for (let f = 0; f < F; f++) {
            const l = lev[(t * F + f) * n2 + k];
            if (l > v) {
              v = l;
              tops.f[t * n2 + k] = f;
            }
          }
          tops.v[t * n2 + k] = v / 100;
        }
    }
    const u = ((x - X0) % T) / 2,
      v = ((Y1 - y) % T) / 2,
      i = u | 0,
      j = v | 0,
      a = u - i,
      b = v - j,
      k = s * n2 + j * N + i,
      near = s * n2 + min(N - 1, Math.round(v)) * N + min(N - 1, Math.round(u));
    if (arr[near] > 6000) return null;
    const level = (tops.v[k] * (1 - a) + tops.v[k + 1] * a) * (1 - b) + (tops.v[k + N] * (1 - a) + tops.v[k + N + 1] * a) * b;
    return { level, depth: max(0, level - hAt(x, y)), time: W.times[tops.f[near]] };
  };
  // the highest level waterAt gives at a place at any minute the page plays. null where there is no water tile. peakAt mixes the peaks
  // of four nodes, which can come at different times, so it can stand higher than the water ever does. Between saved moments the level
  // runs straight, and it bends only where the water arrives, so those minutes and the two ends are enough. The clock is left alone
  const crestAt = (x, y) => {
    const s = tileAt(x, y, wslot);
    if (s < 0) return null;
    const u = ((x - X0) % T) / 2,
      v = ((Y1 - y) % T) / 2,
      i = u | 0,
      j = v | 0,
      a = u - i,
      b = v - j,
      k = j * N + i,
      n = s * n2 + k,
      mix = (p, q, r, t) => (p * (1 - a) + q * a) * (1 - b) + (r * (1 - a) + t * a) * b,
      come = mix(arr[n], arr[n + 1], arr[n + N], arr[n + N + 1]),
      late = (m) => 3 * cl((come - m) / 1.5),
      saved = (f) => {
        const o = (s * F + f) * n2 + k;
        // waterAt reads its levels from a picture of 32-bit numbers
        return mix(fround(lev[o] / 100), fround(lev[o + 1] / 100), fround(lev[o + N] / 100), fround(lev[o + N + 1] / 100));
      },
      at = (m) => {
        if (m < FROM || m > TO) return -Infinity;
        let f = 0;
        while (f < F - 2 && W.times[f + 1] <= m) f++;
        const e = cl((m - W.times[f]) / (W.times[f + 1] - W.times[f]));
        return saved(f) * (1 - e) + saved(f + 1) * e - late(m);
      };
    let top = max(at(FROM), at(TO), at(come - 1.5), at(come));
    for (let f = 0; f < F; f++) if (W.times[f] >= FROM && W.times[f] <= TO) top = max(top, saved(f) - late(W.times[f]));
    return top;
  };
  const levelAt = (x, y) => waterAt(x, y)?.level ?? -99,
    depthAt = (x, y) => max(0, levelAt(x, y) - hAt(x, y));
  // the trail as a line, by distance walked
  const L = J.line,
    S = [0];
  for (let i = 1; i < L.length; i++) S.push(S[i - 1] + hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]));
  const line = {
    length: S[S.length - 1],
    at(s) {
      s = cl(s, 0, S[S.length - 1]);
      let a = 0,
        b = L.length - 2;
      while (a < b) {
        const m = (a + b + 1) >> 1;
        if (S[m] <= s) a = m;
        else b = m - 1;
      }
      const k = (s - S[a]) / (S[a + 1] - S[a]),
        p = L[max(0, a - 2)],
        q = L[min(L.length - 1, a + 3)],
        d = hypot(q[0] - p[0], q[1] - p[1]) || 1,
        x = L[a][0] + (L[a + 1][0] - L[a][0]) * k,
        y = L[a][1] + (L[a + 1][1] - L[a][1]) * k;
      return { x, y, z: hAt(x, y), dx: (q[0] - p[0]) / d, dy: (q[1] - p[1]) / d };
    },
    // the nearest place on the trail: distance walked, and how far off the trail it is
    near(x, y) {
      let k = 0,
        best = 1e9,
        most = Infinity;
      // hypot is slow, so it is left for the points that squares show to be nearest
      for (const p of L) most = min(most, (p[0] - x) ** 2 + (p[1] - y) ** 2);
      most *= 1.000001;
      for (let i = 0; i < L.length; i++) {
        const a = L[i][0] - x,
          b = L[i][1] - y;
        if (a * a + b * b > most) continue;
        const d = hypot(a, b);
        if (d < best) {
          best = d;
          k = i;
        }
      }
      return { s: S[k], off: best };
    },
  };
  // for shaders. trGround(p) is the height, trWater(p) the level, current and arrival minute. p is east and north
  const GLSL = `uniform sampler2D trIx,trZ,trA,trB;uniform float trK,trM;
vec2 trSlot(vec2 p,out vec2 f){vec2 q=vec2(p.x-(${X0}.),${Y1}.-p.y)/${T}.;vec2 c=floor(q);f=q-c;if(min(c.x,c.y)<0.||c.x>=${NX}.||c.y>=${NY}.)return vec2(0.);return texelFetch(trIx,ivec2(c),0).rg;}
float trGround(vec2 p){vec2 f;float s=trSlot(p,f).r-1.;if(s<-.5)return -99.;return texture2D(trZ,(vec2(mod(s,${cols}.),floor(s/${cols}.))*${G}.+.5+f*${G - 1}.)/vec2(${cols * G}.,${rows * G}.)).r;}
vec4 trWater(vec2 p){vec2 f;float s=trSlot(p,f).g-1.;if(s<-.5)return vec4(-99.,0.,0.,9999.);vec2 u=(vec2(mod(s,${wcols}.),floor(s/${wcols}.))*${N}.+.5+f*${N - 1}.)/vec2(${wcols * N}.,${wrows * N}.);vec4 w=mix(texture2D(trA,u),texture2D(trB,u),trK);w.x-=3.*clamp((w.w-trM)/1.5,0.,1.);return w;}
`;
  set(715);
  return { J, X0, Y1, NX, NY, T, G, Z, slot, wslot, wide, wideAt, hAt, slopeAt, waterAt, levelAt, depthAt, peakAt, crestAt, line, set, U, GLSL };
}
