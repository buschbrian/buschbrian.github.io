import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// Great Salt Lake, October 1847 to June 2025, as one solid: x east, z south, y up is time.
// A point is water when that month's lake level reaches the cell's threshold. The shader finds the first water along
// each screen ray. Two tables make the search exact enough that no month is skipped:
//   a 5 x 5 minimum of the thresholds and a 16-cell block minimum, which say where water cannot be,
//   a range-maximum table of the levels, which says in O(1) whether any month in a span can reach a threshold.

export const DATA = "/projects/great-salt-lake-sculpture/data/";
export const HEIGHT_KM = 120;
const NEVER = 65535;
const CAPV = 45000;
const BLOCK = 16;
const NEG = -1e9;

export async function loadData(onProgress = () => {}) {
  const [res, levels] = await Promise.all([
    fetch(DATA + "sculpture-cells.bin"),
    fetch(DATA + "sculpture-levels.json").then((r) => {
      if (!r.ok) throw new Error("The lake levels did not load (" + r.status + ").");
      return r.json();
    }),
  ]);
  if (!res.ok) throw new Error("The lake data did not load (" + res.status + ").");
  const total = Number(res.headers.get("Content-Length")) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) onProgress(got / total);
  }
  const stream = new Blob(chunks).stream().pipeThrough(new DecompressionStream("gzip"));
  const cells = new Uint16Array(await new Response(stream).arrayBuffer());
  return { cells, levels };
}

// minimum over a (2r + 1) square, per channel, for the first three of four channels
function minFilter(src, nx, ny, r) {
  const tmp = new Uint16Array(src.length), out = new Uint16Array(src.length);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const o = (y * nx + x) * 4;
    for (let c = 0; c < 3; c++) {
      let m = NEVER;
      for (let k = Math.max(0, x - r); k <= Math.min(nx - 1, x + r); k++) m = Math.min(m, src[(y * nx + k) * 4 + c]);
      tmp[o + c] = m;
    }
  }
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const o = (y * nx + x) * 4;
    for (let c = 0; c < 3; c++) {
      let m = NEVER;
      for (let k = Math.max(0, y - r); k <= Math.min(ny - 1, y + r); k++) m = Math.min(m, tmp[(k * nx + x) * 4 + c]);
      out[o + c] = m;
    }
  }
  return out;
}

function uintTexture(data, w, h) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
  t.internalFormat = "RGBA16UI";
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function floatTexture(data, w, h) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

const COMMON = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp usampler2D;
  uniform usampler2D cells, min5, blk;
  uniform sampler2D lv, spt;
  uniform ivec2 N, BN;
  uniform float cellKm, blockKm, H, nM, quality;
  uniform vec3 boxMin, boxMax, sunDir, orthoDir;
  uniform float isOrtho;
  in vec3 vW;
  out vec4 fragColor;
  const float CAPV = 45000.0;

  vec3 cellAt(ivec2 i) { i = clamp(i, ivec2(0), N - ivec2(1)); return min(vec3(texelFetch(cells, i, 0).rgb), vec3(CAPV)); }
  // thresholds (feet above 4,180 x 1000) for the lake before the causeway, the North Arm and the South Arm
  vec3 thr(vec2 xz) {
    vec2 p = xz / cellKm - 0.5;
    vec2 fl = floor(p);
    ivec2 i = ivec2(fl);
    vec2 f = p - fl;
    return mix(mix(cellAt(i), cellAt(i + ivec2(1, 0)), f.x), mix(cellAt(i + ivec2(0, 1)), cellAt(i + ivec2(1, 1)), f.x), f.y);
  }
  vec3 thrMin(vec2 xz) {
    ivec2 i = clamp(ivec2(floor(xz / cellKm)), ivec2(0), N - ivec2(1));
    return min(vec3(texelFetch(min5, i, 0).rgb), vec3(CAPV));
  }
  vec3 blockMin(ivec2 b) { b = clamp(b, ivec2(0), BN - ivec2(1)); return min(vec3(texelFetch(blk, b, 0).rgb), vec3(CAPV)); }
  float monthF(float y) { return clamp(y / H, 0.0, 1.0) * (nM - 1.0); }
  float yOf(float m) { return m / (nM - 1.0) * H; }
  // levels blend between months; the causeway and estimate flags do not
  vec4 levelAt(float y) {
    float m = monthF(y);
    float fl = min(floor(m + 1e-3), nM - 1.0);
    int i = int(fl);
    int j = min(i + 1, int(nM) - 1);
    vec4 a = texelFetch(lv, ivec2(i, 0), 0);
    vec4 b = texelFetch(lv, ivec2(j, 0), 0);
    return vec4(mix(a.xy, b.xy, clamp(m - fl, 0.0, 1.0)), a.z, a.w);
  }
  // positive in water; arm 1 is the whole lake or the South Arm, 2 the North Arm; depth in the same units
  float field(vec3 p, out float arm, out float est, out float depth) {
    vec3 T = thr(p.xz);
    vec4 L = levelAt(p.y);
    float southEst = mod(L.w, 2.0), northEst = step(1.5, L.w);
    if (L.z < 0.5) { arm = 1.0; est = southEst; depth = L.x - T.r; return depth; }
    float fn = L.y - T.g, fs = L.x - T.b;
    arm = fn >= 0.0 ? 2.0 : 1.0;
    est = arm > 1.5 ? northEst : southEst;
    depth = max(fn, fs);
    return depth;
  }
  float fieldOnly(vec3 p) { float a, e, d; return field(p, a, e, d); }

  // the highest level in months a..b: (South Arm before the causeway, North Arm after, South Arm after)
  vec3 rangeMax(int a, int b) {
    int len = b - a + 1;
    int k = int(floor(log2(float(len))));
    if ((1 << (k + 1)) <= len) k++;
    if ((1 << k) > len) k--;
    vec3 x = texelFetch(spt, ivec2(a, k), 0).rgb;
    vec3 y = texelFetch(spt, ivec2(b - (1 << k) + 1, k), 0).rgb;
    return max(x, y);
  }
  bool possible(vec3 mx, vec3 t) { return mx.x >= t.x || mx.y >= t.y || mx.z >= t.z; }
  // the first month from a..b, in the ray's direction of time, that can reach the thresholds; -1 if none
  int firstWet(int a, int b, bool up, vec3 t) {
    if (a > b || !possible(rangeMax(a, b), t)) return -1;
    int lo = a, hi = b;
    for (int i = 0; i < 14; i++) {
      if (lo >= hi) break;
      int mid = (lo + hi) / 2;
      if (up) { if (possible(rangeMax(lo, mid), t)) hi = mid; else lo = mid + 1; }
      else { if (possible(rangeMax(mid + 1, hi), t)) lo = mid + 1; else hi = mid; }
    }
    return lo;
  }
  float bisect(vec3 ro, vec3 rd, float lo, float hi) {
    for (int i = 0; i < 12; i++) {
      float mid = 0.5 * (lo + hi);
      if (fieldOnly(ro + rd * mid) >= 0.0) hi = mid; else lo = mid;
    }
    return hi;
  }
  // one step of at most one cell across: find water in it without skipping a month
  bool stepHit(vec3 ro, vec3 rd, float t, float te, out float th) {
    vec3 pa = ro + rd * t, pb = ro + rd * te;
    // a near-vertical step stays in one spot, so its exact threshold is known; otherwise use the 5 x 5 minimum
    vec3 tm = length((pb - pa).xz) < 0.02 * cellKm ? thr(0.5 * (pa.xz + pb.xz)) : min(thrMin(pa.xz), thrMin(pb.xz));
    int a = max(int(floor(monthF(min(pa.y, pb.y)))), 0);
    int b = min(int(ceil(monthF(max(pa.y, pb.y)))), int(nM) - 1);
    if (!possible(rangeMax(a, b), tm)) return false;
    if (b - a <= 2) {
      float tp = t;
      for (int s = 1; s <= 4; s++) {
        float tc = mix(t, te, float(s) / 4.0);
        if (fieldOnly(ro + rd * tc) >= 0.0) { th = bisect(ro, rd, tp, tc); return true; }
        tp = tc;
      }
      return false;
    }
    bool up = rd.y > 0.0;
    int lo = a, hi = b;
    for (int c = 0; c < 24; c++) {
      int m = firstWet(lo, hi, up, tm);
      if (m < 0) return false;
      float tAt = clamp((yOf(float(m)) - ro.y) / rd.y, t, te);
      float tPrev = clamp((yOf(up ? float(m) - 1.0 : float(m) + 1.0) - ro.y) / rd.y, t, te);
      if (fieldOnly(ro + rd * tAt) >= 0.0) { th = bisect(ro, rd, tPrev, tAt); return true; }
      if (up) lo = m + 1; else hi = m - 1;
      if (lo > hi) return false;
    }
    return false;
  }
  float blockExit(vec3 ro, vec3 rd, ivec2 b, float tf) {
    vec2 lo = vec2(b) * blockKm, hi = lo + blockKm;
    float t = tf;
    if (abs(rd.x) > 1e-7) t = min(t, ((rd.x > 0.0 ? hi.x : lo.x) - ro.x) / rd.x);
    if (abs(rd.z) > 1e-7) t = min(t, ((rd.z > 0.0 ? hi.y : lo.y) - ro.z) / rd.z);
    return t;
  }
  bool march(vec3 ro, vec3 rd, float ts, float tf, int maxIt, out float th) {
  #ifdef LEGACY_MARCH
    float dt = (tf - ts) / 640.0, tp = ts;
    for (int k = 1; k <= 640; k++) {
      float tc = ts + dt * float(k);
      if (fieldOnly(ro + rd * tc) >= 0.0) { th = bisect(ro, rd, tp, tc); return true; }
      tp = tc;
    }
    return false;
  #else
    float dtH = cellKm / max(length(rd.xz), 1e-5);
    float t = ts;
    ivec2 last = ivec2(-1000000);
    // the grid is 1,652 cells long, and block edges add steps, so leave room for a ray across all of it
    for (int i = 0; i < 2600; i++) {
      if (i >= maxIt || t >= tf) break;
      vec3 p = ro + rd * (t + 1e-4);
      ivec2 bc = ivec2(floor(p.xz / blockKm));
      float tb = max(blockExit(ro, rd, bc, tf), t + 1e-4);
      if (bc != last) {
        last = bc;
        vec3 pe = ro + rd * tb;
        int a = max(int(floor(monthF(min(p.y, pe.y)))), 0);
        int b = min(int(ceil(monthF(max(p.y, pe.y)))), int(nM) - 1);
        if (!possible(rangeMax(a, b), blockMin(bc))) { t = tb; continue; }
      }
      float te = max(min(t + dtH, tb), t + 1e-4);
      if (stepHit(ro, rd, t, te, th)) return true;
      t = te;
    }
    return false;
  #endif
  }
  bool boxHit(vec3 ro, vec3 rd, out float tn, out float tf, out vec3 nE) {
    vec3 inv = 1.0 / rd;
    vec3 t0 = (boxMin - ro) * inv, t1 = (boxMax - ro) * inv;
    vec3 a = min(t0, t1), b = max(t0, t1);
    tn = max(max(a.x, a.y), a.z);
    tf = min(min(b.x, b.y), b.z);
    nE = tn == a.x ? vec3(-sign(rd.x), 0.0, 0.0) : (tn == a.y ? vec3(0.0, -sign(rd.y), 0.0) : vec3(0.0, 0.0, -sign(rd.z)));
    return tn <= tf && tf > 0.0;
  }
  float shadowAt(vec3 p) {
    float tn, tf, th; vec3 nE;
    if (!boxHit(p, sunDir, tn, tf, nE)) return 1.0;
    return march(p, sunDir, max(tn, 0.0), tf, 500, th) ? 0.0 : 1.0;
  }
`;

const VERT = /* glsl */ `
  out vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const SOLID_FRAG = COMMON + /* glsl */ `
  uniform mat4 projectionMatrix;
  uniform vec3 colBlue, colRose;
  uniform float year0, yearSpan;
  vec3 normalAt(vec3 p, vec3 rd) {
    // over two cells and four months, so the lighting follows the form, not each monthly step
    float ex = 2.0 * cellKm, ey = 4.0 * H / nM;
    vec3 g = vec3(
      (fieldOnly(p + vec3(ex, 0.0, 0.0)) - fieldOnly(p - vec3(ex, 0.0, 0.0))) / ex,
      (fieldOnly(p + vec3(0.0, ey, 0.0)) - fieldOnly(p - vec3(0.0, ey, 0.0))) / ey,
      (fieldOnly(p + vec3(0.0, 0.0, ex)) - fieldOnly(p - vec3(0.0, 0.0, ex))) / ex);
    return length(g) > 1e-6 ? -normalize(g) : -rd;
  }
  float occlusion(vec3 p, vec3 n) {
    float occ = 0.0;
    for (int i = 1; i <= 4; i++) {
      vec3 q = p + n * (0.7 * float(i));
      if (all(greaterThan(q, boxMin)) && all(lessThan(q, boxMax)) && fieldOnly(q) >= 0.0) occ += 1.0 / float(i);
    }
    return clamp(1.0 - 0.3 * occ, 0.45, 1.0);
  }
  // a sample on the top face stays on the top plane; a step below it would read the month before
  vec3 onCap(vec3 q, vec3 nE) { if (nE.y > 0.5) q.y = boxMax.y; return q; }
  void main() {
    // perspective rays start at the camera; parallel rays (tests) start well behind the far face
    vec3 rd = isOrtho > 0.5 ? orthoDir : normalize(vW - cameraPosition);
    vec3 ro = isOrtho > 0.5 ? vW - rd * 1000.0 : cameraPosition;
    float tn, tf, th;
    vec3 nE, n;
    if (!boxHit(ro, rd, tn, tf, nE)) discard;
    bool cap = false;
    if (tn > 0.0 && fieldOnly(onCap(ro + rd * (tn + 1e-3), nE)) >= 0.0) { th = tn; cap = true; n = nE; }
    else {
      if (!march(ro, rd, max(tn, 0.0), tf, 2600, th)) discard;
      n = normalAt(ro + rd * th, rd);
    }
    vec3 p = ro + rd * th;
    vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.0);
    gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  #ifdef PICK
    fragColor = vec4(p, 1.0);
    return;
  #endif
    float arm, est, dep;
    field(cap ? onCap(p - nE * 1e-3, nE) : p, arm, est, dep);
    vec3 base = arm > 1.5 ? colRose : colBlue;
    if (est > 0.5) base = mix(base, vec3(0.86, 0.88, 0.88), 0.45);
    float sh = 1.0, occ = 1.0;
    if (quality > 0.5) { sh = mix(0.35, 1.0, shadowAt(p + n * 0.06)); occ = occlusion(p, n); }
    vec3 c;
    if (cap) {
      // a cut face shows the water that month: lighter where shallow, darker where deep
      float ft = dep / 1000.0;
      c = mix(base * 1.22, base * 0.8, smoothstep(0.0, 22.0, ft)) * (0.72 + 0.28 * sh);
    } else {
      float diff = max(dot(n, sunDir), 0.0);
      float yr = year0 + clamp(p.y / H, 0.0, 1.0) * yearSpan;
      float px = abs(fract(yr / 10.0 + 0.5) - 0.5) * 10.0 / max(fwidth(yr), 1e-4);
      float ring = 1.0 - 0.18 * (1.0 - smoothstep(0.4, 1.1, px));
      c = base * (0.42 * occ + 0.6 * diff * sh + 0.1 * (0.5 + 0.5 * n.y)) * ring;
    }
    fragColor = vec4(c, 1.0);
  }
`;

const GROUND_FRAG = COMMON + /* glsl */ `
  void main() {
    ivec2 i = clamp(ivec2(floor(vW.xz / cellKm)), ivec2(0), N - ivec2(1));
    uvec4 u = texelFetch(cells, i, 0);
    float shade = float(u.a) / 65535.0;
    float lake = (u.r < 65535u || u.g < 65535u || u.b < 65535u) ? 1.0 : 0.0;
    vec3 land = mix(vec3(0.78, 0.72, 0.64), vec3(0.97, 0.94, 0.89), shade);
    vec3 bed = mix(vec3(0.80, 0.81, 0.80), vec3(0.94, 0.94, 0.92), shade);
    vec3 c = mix(land, bed, lake * 0.6);
    if (quality > 0.5) c *= mix(0.78, 1.0, shadowAt(vec3(vW.x, 0.01, vW.z)));
    // fade the ground into the paper at its edges
    vec2 e = min(vW.xz - boxMin.xz, vec2(float(N.x), float(N.y)) * cellKm - vW.xz);
    float edge = smoothstep(0.0, 6.0, min(e.x, e.y));
    fragColor = vec4(mix(vec3(0.937, 0.914, 0.875), c, edge), 1.0);
  }
`;

const QUAD_VERT = /* glsl */ `
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const BLEND_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tNew, tPrev;
  uniform float weight;
  in vec2 vUv;
  out vec4 fragColor;
  void main() { fragColor = mix(texture(tPrev, vUv), texture(tNew, vUv), weight); }
`;
const COPY_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D tSrc;
  in vec2 vUv;
  out vec4 fragColor;
  void main() { fragColor = texture(tSrc, vUv); }
`;

// a 2D Halton sequence for sub-pixel jitter
function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }

export function createEngine(canvas, data, opts = {}) {
  // the shaders write display colors as they are, so no color conversion anywhere
  THREE.ColorManagement.enabled = false;
  const { cells, levels: L } = data;
  const { nx, ny, cell_m: cellM } = L.grid;
  const cellKm = cellM / 1000;
  const W = nx * cellKm, D = ny * cellKm, H = HEIGHT_KM;
  const months = L.months, nM = months.length;
  const enc = (f) => (f - L.encoding.base_ft) * L.encoding.scale;

  // levels: South Arm, North Arm, causeway flag, estimate flags (1 South Arm or whole lake, 2 North Arm)
  const lvData = new Float32Array(nM * 4);
  months.forEach((m, i) => lvData.set([enc(m[1]), enc(m[2]), m[3], (m[4] ? 1 : 0) + (m[3] && m[5] ? 2 : 0)], i * 4));
  // range-maximum table; a month before the causeway also counts the next month, which its blend can reach
  const K = Math.floor(Math.log2(nM)) + 1;
  const spt = new Float32Array(nM * K * 4).fill(NEG);
  for (let i = 0; i < nM; i++) {
    const m = months[i], next = months[Math.min(i + 1, nM - 1)];
    const o = i * 4;
    if (m[3]) { spt[o + 1] = enc(m[2]); spt[o + 2] = enc(m[1]); }
    else spt[o] = Math.max(enc(m[1]), enc(next[1]));
  }
  for (let k = 1; k < K; k++) {
    const half = 1 << (k - 1);
    for (let i = 0; i < nM; i++) {
      const o = (k * nM + i) * 4, a = ((k - 1) * nM + i) * 4, bIdx = i + half < nM ? ((k - 1) * nM + i + half) * 4 : a;
      for (let c = 0; c < 3; c++) spt[o + c] = Math.max(spt[a + c], spt[bIdx + c]);
    }
  }
  const min5 = minFilter(cells, nx, ny, 2);
  const bnx = Math.ceil(nx / BLOCK), bny = Math.ceil(ny / BLOCK);
  const blk = new Uint16Array(bnx * bny * 4).fill(NEVER);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const s = (y * nx + x) * 4, o = (Math.floor(y / BLOCK) * bnx + Math.floor(x / BLOCK)) * 4;
    for (let c = 0; c < 3; c++) if (min5[s + c] < blk[o + c]) blk[o + c] = min5[s + c];
  }

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  // the level textures are one month per texel, wider than the 2,048 that WebGL 2 guarantees
  if (renderer.capabilities.maxTextureSize < nM) {
    renderer.dispose();
    throw new Error("This graphics card cannot hold the " + nM + " months of lake levels in one texture.");
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.autoClear = true;

  const uniforms = {
    cells: { value: uintTexture(cells, nx, ny) }, min5: { value: uintTexture(min5, nx, ny) },
    blk: { value: uintTexture(blk, bnx, bny) }, lv: { value: floatTexture(lvData, nM, 1) },
    spt: { value: floatTexture(spt, nM, K) },
    N: { value: new THREE.Vector2(nx, ny) }, BN: { value: new THREE.Vector2(bnx, bny) },
    cellKm: { value: cellKm }, blockKm: { value: BLOCK * cellKm }, H: { value: H }, nM: { value: nM },
    quality: { value: 0 }, sunDir: { value: new THREE.Vector3(-0.5, 0.72, 0.48).normalize() },
    boxMin: { value: new THREE.Vector3(0, 0, 0) }, boxMax: { value: new THREE.Vector3(W, H, D) },
    colBlue: { value: new THREE.Vector3(0x4f / 255, 0x8f / 255, 0xa6 / 255) },
    colRose: { value: new THREE.Vector3(0xb0 / 255, 0x6a / 255, 0x8a / 255) },
    year0: { value: months[0][0] }, yearSpan: { value: months[nM - 1][0] - months[0][0] },
    isOrtho: { value: 0 }, orthoDir: { value: new THREE.Vector3(0, -1, 0) },
  };
  // integer uniforms: ivec2 from Vector2 works in three for ivec2 declarations

  const defines = opts.legacy ? { LEGACY_MARCH: 1 } : {};
  const solidGeo = new THREE.BoxGeometry(W, H, D).translate(W / 2, H / 2, D / 2);
  const solidMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, defines, vertexShader: VERT, fragmentShader: SOLID_FRAG, side: THREE.BackSide });
  const pickMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, defines: { ...defines, PICK: 1 }, vertexShader: VERT, fragmentShader: SOLID_FRAG, side: THREE.BackSide });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xefe9df);
  const pad = 30;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 2 * pad, D + 2 * pad).rotateX(-Math.PI / 2).translate(W / 2, -0.4, D / 2),
    new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, fragmentShader: GROUND_FRAG, depthWrite: false }));
  // the ground draws first and writes no depth, so it never hides the lowest year label
  ground.renderOrder = -1;
  scene.add(ground);
  const solid = new THREE.Mesh(solidGeo, solidMat);
  scene.add(solid);
  const pickScene = new THREE.Scene();
  pickScene.add(new THREE.Mesh(solidGeo, pickMat));

  // the year axis: a line, tick marks and labels at the south-west corner; the solid hides them when in front
  const axis = new THREE.Group();
  const axisMat = new THREE.LineBasicMaterial({ color: 0x8a7f70 });
  const axisLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, H, 0)]), axisMat);
  axis.add(axisLine);
  const tAt = (yr) => ((yr - months[0][0]) / (months[nM - 1][0] - months[0][0])) * H;
  const ticks = [];
  function labelSprite(text, y) {
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d");
    // drawn at twice the size the label shows, so the glyphs stay clean on any screen
    const font = "400 68px Inter, system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.font = font;
    cv.width = Math.ceil(ctx.measureText(text).width) + 32;
    cv.height = 96;
    ctx.font = font;
    ctx.fillStyle = "#5b5146";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 16, 50);
    // a thin stroke fills the small gaps that some renderers leave where the variable font's outlines overlap
    ctx.strokeStyle = "#5b5146";
    ctx.lineWidth = 2.0;
    ctx.lineJoin = "round";
    ctx.strokeText(text, 16, 50);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.NoColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthWrite: false, transparent: true }));
    sprite.center.set(1, 0.5);
    sprite.position.set(-4.5, y, 0);
    sprite.userData.aspect = cv.width / cv.height;
    sprite.visible = false;
    axis.add(sprite);
    return sprite;
  }
  for (const [yr, text, short] of [[1850, "1850"], [1875, "1875"], [1900, "1900"], [1925, "1925"], [1959.6, "1959 causeway", "1959"], [1975, "1975"], [2000, "2000"], [2025, "2025"]]) {
    const y = tAt(yr);
    const full = labelSprite(text, y);
    ticks.push({ yr, y, full, short: short ? labelSprite(short, y) : full, sprite: full });
  }
  // on a narrow canvas the long label gives way to its short form
  const labelSet = () => ticks.map((t) => (canvas.clientWidth < 520 ? t.short : t.full));

  scene.add(axis);

  const camera = new THREE.PerspectiveCamera(32, 1, 1, 20000);
  const controls = new OrbitControls(camera, canvas);
  // with reduced motion, the camera stops where the reader lets go
  controls.enableDamping = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  controls.minDistance = 30;
  controls.maxDistance = 6000;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(W / 2, H * 0.45, D / 2);

  // render targets: a low-resolution one while the view moves, and two for averaging jittered frames when it rests
  const rtOpts = { type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const rtLow = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const rtNew = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const rtAcc = [new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: false }), new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: false })];
  const rtPick = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: true });
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quadScene.add(quad);
  const blendMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { tNew: { value: null }, tPrev: { value: null }, weight: { value: 1 } }, vertexShader: QUAD_VERT, fragmentShader: BLEND_FRAG, depthTest: false, depthWrite: false });
  const copyMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { tSrc: { value: null } }, vertexShader: QUAD_VERT, fragmentShader: COPY_FRAG, depthTest: false, depthWrite: false });

  const state = { month: nM - 1, cutAxis: "none", cutAt: 0.5, accum: 0, accCur: 0, moving: 0, playing: false, dirty: true, maxAccum: opts.maxAccum ?? 16, lowScale: 0.75, lastMove: 0, slow: 0 };
  const listeners = new Set();
  const invalidate = () => { state.dirty = true; state.accum = 0; };
  controls.addEventListener("change", () => { state.moving = performance.now(); invalidate(); });

  function applyBox() {
    const top = (state.month / (nM - 1)) * H;
    uniforms.boxMax.value.set(W, Math.max(top, 1e-3), D);
    if (state.cutAxis === "ew") uniforms.boxMax.value.z = Math.max(D * state.cutAt, 1e-3);
    if (state.cutAxis === "ns") uniforms.boxMax.value.x = Math.max(W * state.cutAt, 1e-3);
    axis.position.set(0, 0, uniforms.boxMax.value.z);
    for (const t of ticks) t.below = t.y <= top + 1e-6;
    axisLine.scale.y = Math.max(top, 1e-3) / H;
    state.moving = performance.now();
    invalidate();
  }

  // show the labels in order of rank and skip any that would touch one already shown
  const RANK = [1850, 2025, 1959.6, 1900, 2000, 1925, 1875, 1975];
  const _v = new THREE.Vector3();
  let declutterKey = "";
  function declutter() {
    const h = canvas.clientHeight, shown = [];
    let key = "";
    for (const yr of RANK) {
      const t = ticks.find((k) => k.yr === yr);
      let on = t.below !== false;
      if (on) {
        _v.set(0, t.y, 0).add(axis.position).project(camera);
        const py = (-_v.y * 0.5 + 0.5) * h;
        on = shown.every((q) => Math.abs(q - py) > 19);
        if (on) shown.push(py);
      }
      const use = canvas.clientWidth < 520 ? t.short : t.full;
      key += (on ? "1" : "0") + (use === t.short ? "s" : "");
      t.full.visible = on && use === t.full;
      t.short.visible = on && use === t.short;
    }
    if (key !== declutterKey) { declutterKey = key; invalidate(); }
  }

  function size() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const pr = renderer.getPixelRatio();
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
    const fw = Math.max(1, Math.round(w * pr)), fh = Math.max(1, Math.round(h * pr));
    for (const rt of [rtNew, ...rtAcc]) rt.setSize(fw, fh);
    rtLow.setSize(Math.max(1, Math.round(fw * state.lowScale)), Math.max(1, Math.round(fh * state.lowScale)));
    scaleLabels();
    // until the reader turns the solid, keep it fitted to the canvas
    if (!userMoved && !tween && camera.position.lengthSq() > 0) setView(viewName, false);
  }

  // labels about 15 CSS pixels tall at any canvas size and lens
  function scaleLabels() {
    const s = (15 / Math.max(canvas.clientHeight, 1)) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (48 / 34);
    for (const t of ticks) for (const sp of [t.full, t.short]) sp.scale.set(s * sp.userData.aspect, s, 1);
    invalidate();
  }

  // a long lens from above and from the south keeps the walls from splaying, so those views read like a map and a profile
  const FOV = { oblique: 32, top: 8, south: 16 };
  function setFov(f) {
    if (Math.abs(camera.fov - f) < 1e-3) return;
    camera.fov = f;
    camera.updateProjectionMatrix();
    scaleLabels();
  }

  const viewDir = { oblique: new THREE.Vector3(0.62, 0.42, 0.66), top: new THREE.Vector3(0, 1, 0.002), south: new THREE.Vector3(0.05, 0.12, 1) };
  function viewPose(name) {
    const dir = viewDir[name].clone().normalize();
    const target = new THREE.Vector3(W / 2, name === "top" ? 0 : fitTop * 0.45, D / 2);
    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV[name] / 2)) / 1.06, tanU = tanV * camera.aspect;
    // move back until every corner of the solid, and the year labels on its west side, is in view
    const up0 = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(up0, dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
    // the year labels sit left of the axis at a fixed size in pixels, so the axis needs that much room on screen
    const labelPx = name === "top" ? 0 : Math.max(...labelSet().map((sp) => 15 * (48 / 34) * sp.userData.aspect)) + 16;
    // the page's panels cover the edges of the canvas, so fit the solid into the open area between them
    const cssW = Math.max(1, canvas.clientWidth), cssH = Math.max(1, canvas.clientHeight);
    // keep at least a fifth of the canvas open in each direction, then measure each side from the center
    const shrink = (a, b, size) => { const s = Math.min(1, (0.8 * size) / Math.max(1, a + b)); return [a * s, b * s]; };
    const [iL, iR] = shrink(insets.left + labelPx, insets.right, cssW), [iT, iB] = shrink(insets.top, insets.bottom, cssH);
    const k = (px, size) => 1 - (2 * px) / size;
    const kAxis = k(iL, cssW), kL = k(Math.max(0, iL - labelPx), cssW), kR = k(iR, cssW), kT = k(iT, cssH), kB = k(iB, cssH);
    const pts = [];
    for (const x of [0, W]) for (const y of [0, fitTop]) for (const z of [0, D]) {
      const o = new THREE.Vector3(x, y, z).sub(target);
      pts.push({ u: o.dot(right), v: o.dot(up), w: o.dot(dir), axis: x === 0 && z === D && name !== "top" });
    }
    // the nearest distance at which a sideways shift lets every point fit, and that shift
    const fits = (d) => {
      let lo = -Infinity, hi = Infinity, vlo = -Infinity, vhi = Infinity;
      for (const p of pts) {
        const r = d - p.w;
        if (r <= 0) return null;
        lo = Math.max(lo, p.u - kR * tanU * r);
        hi = Math.min(hi, p.u + (p.axis ? kAxis : kL) * tanU * r);
        vlo = Math.max(vlo, p.v - kT * tanV * r);
        vhi = Math.min(vhi, p.v + kB * tanV * r);
      }
      return lo <= hi && vlo <= vhi ? [(lo + hi) / 2, (vlo + vhi) / 2] : null;
    };
    let a = 1, b = 20000;
    for (let i = 0; i < 50; i++) { const c = (a + b) / 2; if (fits(c) === null) a = c; else b = c; }
    const [su, sv] = fits(b) ?? [0, 0];
    target.addScaledVector(right, su).addScaledVector(up, sv);
    return { target, position: target.clone().addScaledVector(dir, b) };
  }
  let tween = null, insets = { top: 56, right: 0, bottom: 0, left: 0 }, viewName = "oblique", userMoved = false, fitTop = H;
  // a view fits the solid up to a month, so a low month fills the screen instead of sitting small at the bottom
  function setView(name, animate = true, month) {
    if (month !== undefined) fitTop = Math.max(0.15 * H, (Math.min(nM - 1, Math.max(0, month)) / (nM - 1)) * H);
    viewName = name;
    userMoved = false;
    const to = viewPose(name);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!animate || reduce) { setFov(FOV[name]); camera.position.copy(to.position); controls.target.copy(to.target); controls.update(); invalidate(); return; }
    tween = { t0: performance.now(), dur: 900, fromP: camera.position.clone(), fromT: controls.target.clone(), fromF: camera.fov, toF: FOV[name], to };
  }

  function renderScene(target, jitter) {
    if (jitter) {
      const w = target.width, h = target.height;
      camera.setViewOffset(w, h, jitter[0], jitter[1], w, h);
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (jitter) camera.clearViewOffset();
  }
  function present(src) {
    copyMat.uniforms.tSrc.value = src.texture;
    quad.material = copyMat;
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
  }

  function frame(now) {
    if (tween) {
      const u = Math.min(1, (now - tween.t0) / tween.dur), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      camera.position.lerpVectors(tween.fromP, tween.to.position, e);
      controls.target.lerpVectors(tween.fromT, tween.to.target, e);
      // change the lens in step with the distance so the solid keeps its size on screen through the move
      const tf = (f) => Math.tan(THREE.MathUtils.degToRad(f / 2));
      const d = camera.position.distanceTo(controls.target);
      const want = tween.fromP.distanceTo(tween.fromT) * tf(tween.fromF) * (1 - e) + tween.to.position.distanceTo(tween.to.target) * tf(tween.toF) * e;
      setFov(THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(want / d)), 4, 60));
      state.moving = now;
      invalidate();
      if (u >= 1) tween = null;
    }
    controls.update();
    // the year labels would pile up when the view looks straight down
    const steep = controls.getPolarAngle() < 0.45;
    if (axis.visible === steep) { axis.visible = !steep; invalidate(); }
    declutter();
    for (const fn of listeners) fn(now);
    const moving = state.playing || now - state.moving < 160 || tween;
    if (moving) {
      // keep moving frames near 60 a second: lower their resolution on a slow GPU, raise it on a fast one
      if (state.lastMove) {
        const dt = Math.min(now - state.lastMove, 100);
        state.slow = 0.9 * state.slow + 0.1 * dt;
        const s = state.slow > 30 ? Math.max(0.35, state.lowScale * 0.85) : state.slow < 14 ? Math.min(0.85, state.lowScale + 0.05) : state.lowScale;
        if (Math.abs(s - state.lowScale) > 0.01) {
          state.slow = 16; state.lowScale = s; rtLow.setSize(Math.max(1, Math.round(rtNew.width * s)), Math.max(1, Math.round(rtNew.height * s))); }
      }
      state.lastMove = now;
      if (state.dirty) {
        uniforms.quality.value = 0;
        renderScene(rtLow, null);
        present(rtLow);
        state.dirty = false;
        state.accum = 0;
      }
    } else if (state.accum < state.maxAccum) {
      state.lastMove = 0;
      state.slow = 16;
      uniforms.quality.value = state.maxAccum > 1 ? 1 : 0;
      const k = state.accum + 1;
      renderScene(rtNew, state.accum === 0 ? null : [halton(k, 2) - 0.5, halton(k, 3) - 0.5]);
      const prev = rtAcc[state.accCur], next = rtAcc[1 - state.accCur];
      blendMat.uniforms.tNew.value = rtNew.texture;
      blendMat.uniforms.tPrev.value = prev.texture;
      blendMat.uniforms.weight.value = 1 / k;
      quad.material = blendMat;
      renderer.setRenderTarget(next);
      renderer.render(quadScene, quadCam);
      state.accCur = 1 - state.accCur;
      present(next);
      state.accum = k;
      state.dirty = false;
    }
    requestAnimationFrame(frame);
  }

  new ResizeObserver(size).observe(canvas);
  size();
  setView("oblique", false);
  controls.addEventListener("start", () => { tween = null; userMoved = true; });
  applyBox();
  requestAnimationFrame(frame);

  // the hit under a pixel in CSS pixels: { x, y, z, month } or null
  const pickBuf = new Float32Array(4);
  function pick(cssX, cssY) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    camera.setViewOffset(w, h, cssX, cssY, 1, 1);
    renderer.setRenderTarget(rtPick);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(pickScene, camera);
    renderer.readRenderTargetPixels(rtPick, 0, 0, 1, 1, pickBuf);
    camera.clearViewOffset();
    renderer.setClearColor(0xefe9df, 1);
    renderer.setRenderTarget(null);
    state.dirty = true;
    if (pickBuf[3] < 0.5) return null;
    return { x: pickBuf[0], y: pickBuf[1], z: pickBuf[2], month: Math.min(nM - 1, Math.max(0, Math.round((pickBuf[1] / H) * (nM - 1)))) };
  }
  // hits for a whole view (for tests): Float32Array of w * h * 4 (x, y, z, hit)
  function hitBuffer(cam, w, h) {
    const ortho = cam.isOrthographicCamera;
    uniforms.isOrtho.value = ortho ? 1 : 0;
    if (ortho) cam.getWorldDirection(uniforms.orthoDir.value);
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: true });
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(pickScene, cam);
    const buf = new Float32Array(w * h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    renderer.setClearColor(0xefe9df, 1);
    renderer.setRenderTarget(null);
    rt.dispose();
    uniforms.isOrtho.value = 0;
    state.dirty = true;
    return buf;
  }
  // the same field on the CPU, for tests
  function cellCPU(i, j, c) { i = Math.min(Math.max(i, 0), nx - 1); j = Math.min(Math.max(j, 0), ny - 1); return Math.min(cells[(j * nx + i) * 4 + c], CAPV); }
  function thrCPU(c, i, j, fx, fz) {
    return (cellCPU(i, j, c) * (1 - fx) + cellCPU(i + 1, j, c) * fx) * (1 - fz) + (cellCPU(i, j + 1, c) * (1 - fx) + cellCPU(i + 1, j + 1, c) * fx) * fz;
  }
  function fieldCPU(x, y, z) {
    const px = x / cellKm - 0.5, pz = z / cellKm - 0.5, i = Math.floor(px), j = Math.floor(pz), fx = px - i, fz = pz - j;
    const m = Math.min(Math.max(y / H, 0), 1) * (nM - 1), fl = Math.min(Math.floor(m + 1e-3), nM - 1), a = months[fl], b = months[Math.min(fl + 1, nM - 1)], f = Math.min(Math.max(m - fl, 0), 1);
    const S = enc(a[1] + (b[1] - a[1]) * f);
    if (!a[3]) return S - thrCPU(0, i, j, fx, fz);
    const Nn = enc(a[2] + (b[2] - a[2]) * f);
    return Math.max(Nn - thrCPU(1, i, j, fx, fz), S - thrCPU(2, i, j, fx, fz));
  }

  return {
    W, D, H, nM, months, cellKm, camera, controls, renderer, state, uniforms,
    setMonth(i) { state.month = Math.min(nM - 1, Math.max(0, Math.round(i))); applyBox(); },
    setCut(axisName, at) { state.cutAxis = axisName; if (at !== undefined) state.cutAt = at; applyBox(); },
    setView, invalidate, pick, hitBuffer, fieldCPU,
    setPlaying(on) { state.playing = on; invalidate(); },
    setInsets(o) {
      insets = { ...insets, ...o };
      // a camera move in progress heads for the refitted pose instead
      if (tween) tween.to = viewPose(viewName);
      else if (!userMoved) setView(viewName, false);
    },
    get view() { return viewName; },
    // which arm is water at a point, and whether that month's level is an estimate
    infoAt(x, y, z) {
      // the name and level come from the nearest month; the arm and estimate flags use the same month and test as field()
      const mf = Math.min(Math.max(y / H, 0), 1) * (nM - 1);
      const m = Math.min(nM - 1, Math.max(0, Math.round(mf))), r = months[m];
      const fl = Math.min(Math.floor(mf + 1e-3), nM - 1), a = months[fl];
      let north = false;
      if (a[3]) {
        const px = x / cellKm - 0.5, pz = z / cellKm - 0.5, i = Math.floor(px), j = Math.floor(pz);
        const b = months[Math.min(fl + 1, nM - 1)], f = Math.min(Math.max(mf - fl, 0), 1);
        north = enc(a[2] + (b[2] - a[2]) * f) - thrCPU(1, i, j, px - i, pz - j) >= 0;
      }
      return { month: m, arm: a[3] ? (north ? "North Arm" : "South Arm") : "Whole lake", level: north ? r[2] : r[1], estimated: north ? !!a[5] : !!a[4] };
    },
    onFrame(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
