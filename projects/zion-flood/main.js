import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { packed } from "../grand-wash-flood/data.js";
import { makePlants } from "./plants.js";
import { driftwood, floodWater } from "./water.js";

const HOME = new URL("./data/", import.meta.url).href;

const T0 = Date.parse("2026-08-31T13:00:00-06:00");
const MDT = -6 * 3600e3;

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const still = params.has("still");
const reduced = still || matchMedia("(prefers-reduced-motion: reduce)").matches;
const small = Math.min(innerWidth, innerHeight) < 600;

const getJSON = async (u) => {
  const r = await fetch(HOME + u, { cache: "no-cache" });
  if (!r.ok) throw new Error(u + " " + r.status);
  return r.json();
};
const optional = async (u) => {
  try {
    return await getJSON(u);
  } catch {
    return null;
  }
};
function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  let a = 0,
    b = xs.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (xs[m] <= x) a = m;
    else b = m;
  }
  return ys[a] + ((ys[b] - ys[a]) * (x - xs[a])) / (xs[b] - xs[a]);
}

const renderer = new THREE.WebGLRenderer({ canvas: $("view"), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 2, 60000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.maxDistance = 14000;
controls.minDistance = 20;
controls.maxPolarAngle = Math.PI * 0.62;

const fairTop = new THREE.Color(0x6f93bd),
  fairLow = new THREE.Color(0xc3d0da);
const stormTop = new THREE.Color(0x59636d),
  stormLow = new THREE.Color(0xa3a9ab);
scene.fog = new THREE.FogExp2(fairLow.getHex(), 0.00011);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: { uTop: { value: fairTop.clone() }, uLow: { value: fairLow.clone() }, uStorm: { value: 0 }, uTime: { value: 0 } },
  vertexShader: `varying vec3 vDir;
    void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 uTop, uLow; uniform float uStorm, uTime; varying vec3 vDir;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      vec3 d = normalize(vDir);
      vec3 col = mix(uLow, uTop, smoothstep(0.0, 0.55, d.y));
      vec2 p = d.xz / (abs(d.y) + 0.18) * 2.2 + uTime * 0.01;
      float c = noise(p) * 0.6 + noise(p * 2.3) * 0.28 + noise(p * 5.1) * 0.12;
      col *= 1.0 + (c - 0.5) * (0.18 + 0.4 * uStorm) * smoothstep(0.02, 0.2, d.y);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), skyMat);
sky.frustumCulled = false;
scene.add(sky);
// Strong sky and warm ground bounce keep shaded walls readable under cloud.
const hemi = new THREE.HemisphereLight(0xdde6f0, 0xc09072, 2.5);
const sun = new THREE.DirectionalLight(0xfff0dc, 1.4);
sun.position.set(-0.6, 0.6, 0.5);
scene.add(hemi, sun);

const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
`;

async function main() {
  const meta = await getJSON("meta.json");
  const v = "?v=" + meta.v; // files from one build stay together in the browser's cache
  const [coarse, fine, gauge, falls, rain, model, creekModel] = await Promise.all([
    packed("coarse", meta.width / meta.coarse + 1, Uint16Array, HOME, v),
    packed("fine", meta.tile / meta.fine + 1, Uint16Array, HOME, v),
    getJSON("gauge.json"),
    getJSON("waterfalls.json"),
    getJSON("rain.json"),
    optional("river_flow.json"),
    optional("pine_creek_flow.json"),
  ]);
  const { width: W, height: H, tile: TILE, fine: FS, coarse: CS, zmin, scale } = meta;
  const x0 = meta.x0,
    y0 = meta.y0;
  // Local meters (east, north from the SW corner) to scene: X east, Y up, Z south.
  const world = (x, y, z) => new THREE.Vector3(x - W / 2, z - zmin, H / 2 - y);

  // ---- heights -------------------------------------------------------------
  const cnx = W / CS + 1,
    cny = H / CS + 1,
    tn = TILE / FS + 1;
  const rows = H / TILE;
  const tileAt = new Map(meta.tiles.map(([c, r], k) => [r * 10000 + c, k]));
  function heightAt(x, y) {
    x = Math.min(Math.max(x, 0), W - 0.01);
    const down = Math.min(Math.max(H - y, 0), H - 0.01);
    const tc = Math.floor(x / TILE),
      tr = Math.floor(down / TILE);
    const k = tileAt.get(tr * 10000 + tc);
    const [arr, base, nx, gx, gy] =
      k === undefined ? [coarse, 0, cnx, x / CS, down / CS] : [fine, k * tn * tn, tn, (x - tc * TILE) / FS, (down - tr * TILE) / FS];
    const i = Math.floor(gx),
      j = Math.floor(gy),
      fx = gx - i,
      fy = gy - j;
    const at = (a, b) => arr[base + b * nx + a];
    return zmin + scale * ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy);
  }

  // ---- terrain -------------------------------------------------------------
  const loader = new THREE.TextureLoader();
  const loadTex = async (u) => {
    const t = await loader.loadAsync(u);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return t;
  };
  // Aerial photos look straight down, so cliff faces come out as smeared streaks. On steep ground
  // the photo gives way to drawn sandstone: red-brown low, pale cream near the rims. Looks only.
  const ao = await loader.loadAsync(HOME + "ao.png" + v);
  const wet = { value: 0 };
  const rockWalls = (mat) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uWet: wet, uAO: { value: ao }, uZmin: { value: zmin }, uSize: { value: new THREE.Vector2(W, H) } });
      sh.vertexShader =
        "varying float vSteep; varying vec3 vAt;\n" +
        sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vSteep = 1.0 - normal.y; vAt = position;");
      sh.fragmentShader =
        "uniform float uWet, uZmin; uniform sampler2D uAO; uniform vec2 uSize; varying float vSteep; varying vec3 vAt;\n" +
        NOISE +
        sh.fragmentShader.replace(
          "#include <map_fragment>",
          `#include <map_fragment>
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
        float wall = smoothstep(0.2, 0.52, vSteep);
        float along = vAt.x * 0.8 + vAt.z * 0.6;
        float warp = noise(vec2(along * 0.006, vAt.y * 0.004)) * 90.0;
        float elev = vAt.y + uZmin + warp - 45.0;
        vec3 rock = mix(vec3(0.19, 0.085, 0.055), vec3(0.34, 0.16, 0.098), smoothstep(1320.0, 1470.0, elev));
        rock = mix(rock, vec3(0.48, 0.30, 0.21), smoothstep(1520.0, 1680.0, elev));
        rock = mix(rock, vec3(0.70, 0.59, 0.44), smoothstep(1680.0, 1880.0, elev));
        float bed = noise(vec2(elev * 0.09, along * 0.004)) + 0.5 * noise(vec2(elev * 0.31, along * 0.01));
        float varnish = smoothstep(0.5, 0.85, noise(vec2(along * 0.07, vAt.y * 0.005))) * noise(vec2(along * 0.25, vAt.y * 0.03));
        float crack = noise(vec2(along * 0.16, vAt.y * 0.045));
        rock *= (0.72 + 0.36 * bed) * (1.0 - 0.55 * varnish) * (0.86 + 0.28 * crack) * (0.85 + 0.6 * min(lum, 0.3));
        diffuseColor.rgb = mix(diffuseColor.rgb, rock, wall * 0.94);
        // Where the photo was in deep shade it holds no detail, so speckle it as scrub and soil.
        float blank = (1.0 - wall) * (1.0 - smoothstep(0.06, 0.13, lum));
        float scrub = smoothstep(0.42, 0.62, noise(vAt.xz * 0.16) * 0.7 + noise(vAt.xz * 0.53) * 0.3);
        vec3 ground_ = mix(vec3(0.17, 0.11, 0.070), vec3(0.11, 0.095, 0.055), scrub) * (0.8 + 0.4 * noise(vAt.xz * 0.04));
        diffuseColor.rgb = mix(diffuseColor.rgb, ground_, blank * 0.85);
        float sky = texture2D(uAO, vec2(vAt.x / uSize.x + 0.5, 0.5 - vAt.z / uSize.y)).r;
        diffuseColor.rgb *= mix(0.78, 1.12, smoothstep(0.2, 0.95, sky));
        // Wet rock is darker and richer.
        float g = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
        diffuseColor.rgb = mix(vec3(g), diffuseColor.rgb, 1.0 + 0.3 * uWet) * (1.0 - uWet * (0.16 + 0.16 * wall));`,
        );
    };
    return mat;
  };
  const overview = await loadTex(HOME + "overview.jpg" + v);
  const atlases = await Promise.all(Array.from({ length: meta.atlases }, (_, i) => loadTex(`${HOME}atlas${i}.jpg${v}`)));

  // Grid of nx*ny vertices. get(i,j) gives elevation; keep(i,j) drops cells.
  function grid(nx, ny, step, left, top, get, uv, keep, skirt) {
    const pos = [],
      nor = [],
      tex = [],
      idx = [];
    const push = (i, j, drop) => {
      const x = left + i * step,
        y = top - j * step;
      const p = world(x, y, get(i, j) - drop);
      pos.push(p.x, p.y, p.z);
      const n = new THREE.Vector3(get(i - 1, j) - get(i + 1, j), 2 * step, get(i, j - 1) - get(i, j + 1)).normalize();
      nor.push(n.x, n.y, n.z);
      tex.push(...uv(i, j, x, y));
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) push(i, j, 0);
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        if (keep && !keep(i, j)) continue;
        const a = j * nx + i;
        idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
      }
    if (skirt) {
      const edges = [
        Array.from({ length: nx }, (_, i) => [i, 0]),
        Array.from({ length: nx }, (_, i) => [nx - 1 - i, ny - 1]),
        Array.from({ length: ny }, (_, j) => [0, ny - 1 - j]),
        Array.from({ length: ny }, (_, j) => [nx - 1, j]),
      ];
      for (const e of edges) {
        const base = pos.length / 3;
        e.forEach(([i, j]) => push(i, j, skirt));
        for (let s = 0; s < e.length - 1; s++) {
          const a = e[s][1] * nx + e[s][0],
            b = e[s + 1][1] * nx + e[s + 1][0];
          idx.push(a, b, base + s, b, base + s + 1, base + s);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(tex, 2));
    g.setIndex(idx);
    return g;
  }

  // Coarse terrain, in blocks, leaving out cells that fine tiles cover.
  const cstride = small ? 2 : 1,
    cstep = CS * cstride;
  const ovMat = rockWalls(new THREE.MeshLambertMaterial({ map: overview, side: THREE.DoubleSide }));
  const block = TILE * 4;
  for (let bx = 0; bx < W; bx += block)
    for (let bd = 0; bd < H; bd += block) {
      const nx = Math.min(block, W - bx) / cstep + 1,
        ny = Math.min(block, H - bd) / cstep + 1;
      const gi = bx / CS,
        gj = bd / CS;
      const get = (i, j) => {
        const a = Math.min(Math.max(gi + i * cstride, 0), cnx - 1),
          b = Math.min(Math.max(gj + j * cstride, 0), cny - 1);
        return zmin + scale * coarse[b * cnx + a];
      };
      const g = grid(
        nx,
        ny,
        cstep,
        bx,
        H - bd,
        get,
        (i, j, x, y) => [x / W, y / H],
        (i, j) => !tileAt.has(Math.floor((bd + j * cstep) / TILE) * 10000 + Math.floor((bx + i * cstep) / TILE)),
      );
      scene.add(new THREE.Mesh(g, ovMat));
    }

  // Fine tiles along the river.
  const fstride = small ? 2 : 1,
    fstep = FS * fstride,
    fn = TILE / fstep + 1;
  const sheets = atlases.map((map) => rockWalls(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide })));
  meta.tiles.forEach(([tc, tr], k) => {
    const base = k * tn * tn;
    const get = (i, j) => {
      const a = i * fstride,
        b = j * fstride;
      // Edge normals read the neighbouring ground through heightAt, so seams do not show.
      if (a < 0 || b < 0 || a >= tn || b >= tn) return heightAt(tc * TILE + a * FS, H - tr * TILE - b * FS);
      return zmin + scale * fine[base + b * tn + a];
    };
    const sheet = Math.floor(k / 256),
      s = k % 256,
      img = atlases[sheet].image;
    const col = s % 16,
      row = Math.floor(s / 16);
    const uv = (i, j) => {
      const u = Math.min(Math.max((i / (fn - 1)) * 256, 0.5), 255.5),
        v = Math.min(Math.max((j / (fn - 1)) * 256, 0.5), 255.5);
      return [(col * 256 + u) / img.width, 1 - (row * 256 + v) / img.height];
    };
    scene.add(new THREE.Mesh(grid(fn, fn, fstep, tc * TILE, H - tr * TILE, get, uv, null, 8), sheets[sheet]));
  });

  // ---- river ---------------------------------------------------------------
  const S = meta.stations.map(([km, x, y, low, nx, ny, left, right, ...rise]) => ({ km, x, y, low, nx, ny, left, right, rise }));
  const gt = gauge.times.map(Date.parse);
  const gaugeQ = (t) => interp(gt, gauge.cfs, t);

  // Modeled flow per station and time. Without the model file the gauge record stands in, labeled.
  let modelQ,
    modelNote = "";
  if (model) {
    const mt = model.times.map(Date.parse),
      ks = model.km_above_temple;
    const order = ks.map((_, i) => i).sort((a, b) => ks[a] - ks[b]);
    const kms = order.map((i) => ks[i]),
      rows = order.map((i) => model.q_cfs[i]);
    modelQ = (km, t) =>
      interp(
        kms,
        rows.map((r) => interp(mt, r, t)),
        km,
      );
    const near = rows[kms.reduce((b, v, i) => (Math.abs(v - meta.gauge_km) < Math.abs(kms[b] - meta.gauge_km) ? i : b), 0)];
    modelNote = `Modeled peak near the gauge is about ${(Math.round(Math.max(...near) / 100) * 100).toLocaleString("en-US")} cfs; the gauge measured ${Math.max(...gauge.cfs).toLocaleString("en-US")} cfs.`;
  } else {
    modelQ = (km, t) => gaugeQ(t);
    modelNote = "The river model did not load, so the gauge record is drawn at every point.";
  }
  const riseAt = (s, q, flows = meta.flows) => (q < flows[0] ? s.rise[0] * Math.sqrt(Math.max(q, 0) / flows[0]) : interp(flows, s.rise, q));

  // Pine Creek: modeled flow every 300 m, drawn only when its own model file is there.
  let creek = [],
    creekQ = null,
    mouth = null;
  if (creekModel) {
    creek = meta.creek.stations.map(([m, x, y, low, nx, ny, left, right, ...rise]) => ({
      km: m / 1000,
      x,
      y,
      low,
      nx,
      ny,
      left,
      right,
      rise,
    }));
    const away = (s) => Math.hypot(s.x - creek[0].x, s.y - creek[0].y);
    mouth = S.reduce((b, s) => (away(s) < away(b) ? s : b));
    if (model) {
      // The river model has a point every 250 m. The creek's water joins at its mouth, not spread over that gap.
      const ks = model.km_above_temple,
        spread = modelQ;
      const above = Math.min(...ks.filter((k) => k > mouth.km)),
        below = Math.max(...ks.filter((k) => k <= mouth.km));
      modelQ = (km, t) => spread(km > below && km < above ? (km > mouth.km ? above : below) : km, t);
    }
    const ct = creekModel.times.map(Date.parse);
    creekQ = (km, t) =>
      interp(
        creekModel.m_above_mouth,
        creekModel.q_cfs.map((r) => interp(ct, r, t)),
        km * 1000,
      );
    const top = Math.max(...creekModel.q_cfs[0]);
    modelNote += ` In the model, Pine Creek (with Clear Creek, which joins it) peaks at about ${(Math.round(top / 100) * 100).toLocaleString("en-US")} cfs, most of this flood. No gauge on the creek confirms it.`;
  }

  // Ribbon: stations subdivided along the river, vertices bunched toward the channel.
  const ACROSS = 25,
    mixv = (a, b, f) => a + (b - a) * f;
  function makeRibbon(S, SUB, flow, level, speeds, flows) {
    const ROWS = (S.length - 1) * SUB + 1;
    const wpos = new Float32Array(ROWS * ACROSS * 3),
      wuv = new Float32Array(ROWS * ACROSS * 2),
      wdown = new Float32Array(ROWS * ACROSS * 2),
      wspeed = new Float32Array(ROWS * ACROSS);
    const wdepth = new Float32Array(ROWS * ACROSS),
      wq = new Float32Array(ROWS * ACROSS),
      ground = new Float32Array(ROWS * ACROSS),
      widx = [];
    for (let r = 0; r < ROWS; r++) {
      const i = Math.min(Math.floor(r / SUB), S.length - 2),
        f = r / SUB - i,
        a = S[i],
        b = S[i + 1];
      const cx = mixv(a.x, b.x, f),
        cy = mixv(a.y, b.y, f);
      let nx = mixv(a.nx, b.nx, f),
        ny = mixv(a.ny, b.ny, f);
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      for (let c = 0; c < ACROSS; c++) {
        const u = 1 - (2 * c) / (ACROSS - 1); // +1 is left of the upstream direction
        const off = Math.sign(u) * Math.pow(Math.abs(u), 1.6) * (u > 0 ? mixv(a.left, b.left, f) : mixv(a.right, b.right, f));
        const v = r * ACROSS + c,
          x = cx + nx * off,
          y = cy + ny * off;
        const p = world(x, y, zmin);
        wpos.set([p.x, 0, p.z], v * 3);
        wuv.set([off, mixv(a.km, b.km, f) * 1000], v * 2);
        wdown.set([-ny, -nx], v * 2);
        ground[v] = heightAt(x, y);
        if (r < ROWS - 1 && c < ACROSS - 1) widx.push(v, v + ACROSS, v + 1, v + 1, v + ACROSS, v + ACROSS + 1);
      }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.BufferAttribute(wpos, 3));
    wg.setAttribute("aUv", new THREE.BufferAttribute(wuv, 2));
    wg.setAttribute("aQ", new THREE.BufferAttribute(wq, 1));
    wg.setAttribute("aDepth", new THREE.BufferAttribute(wdepth, 1));
    wg.setAttribute("aV", new THREE.BufferAttribute(wspeed, 1));
    wg.setAttribute("aDown", new THREE.BufferAttribute(wdown, 2));
    wg.setIndex(widx);
    const water = new THREE.Mesh(wg, waterMat);
    water.frustumCulled = false;
    scene.add(water);
    // Average speed from the river model. Where one stream backs the other up, the same flow has more room and slows down.
    const speedAt = (i, z) => {
      const q = S[i].q,
        own = riseAt(S[i], q, flows),
        v = q < flows[0] ? speeds[i][0] * Math.pow(Math.max(q, 0) / flows[0], 0.4) : interp(flows, speeds[i], q);
      return v * Math.pow(Math.min(1, own / Math.max(z - S[i].low, 0.05)), 1.5);
    };
    const step = Math.hypot(S[1].x - S[0].x, S[1].y - S[0].y) / SUB;
    function set(t) {
      const qs = S.map((s) => flow(s.km, t));
      S.forEach((s, i) => {
        s.q = qs[i];
      });
      const ys = S.map((s, i) => level(s, qs[i])),
        vs = ys.map((z, i) => speedAt(i, z));
      for (let r = 0; r < ROWS; r++) {
        const i = Math.min(Math.floor(r / SUB), S.length - 2),
          f = r / SUB - i;
        const z = mixv(ys[i], ys[i + 1], f),
          q = mixv(qs[i], qs[i + 1], f);
        const muddy = THREE.MathUtils.smoothstep(Math.log10(Math.max(q, 1)), Math.log10(40), Math.log10(500));
        for (let c = 0; c < ACROSS; c++) {
          const v = r * ACROSS + c;
          wpos[v * 3 + 1] = z - zmin;
          wq[v] = muddy;
          wdepth[v] = z - ground[v];
        }
        // Across the stream, deep water runs faster than shallow water (Manning's formula), with the same flow in all.
        let area = 0,
          carried = 0;
        for (let c = 0; c < ACROSS; c++) {
          const v = r * ACROSS + c,
            d = Math.max(wdepth[v], 0),
            w = Math.abs(wuv[2 * (r * ACROSS + Math.max(c - 1, 0))] - wuv[2 * (r * ACROSS + Math.min(c + 1, ACROSS - 1))]);
          area += d * w;
          carried += Math.pow(d, 5 / 3) * w;
        }
        const mean = mixv(vs[i], vs[i + 1], f) * (carried > 0 ? area / carried : 0);
        for (let c = 0; c < ACROSS; c++) wspeed[r * ACROSS + c] = mean * Math.pow(Math.max(wdepth[r * ACROSS + c], 0), 2 / 3);
      }
      for (const k of ["position", "aQ", "aDepth", "aV"]) wg.attributes[k].needsUpdate = true;
    }
    return {
      set,
      // the water at a place: row along the stream, u from 1 on the left to -1 on the right
      at(row, u) {
        const c = ((1 - u) / 2) * (ACROSS - 1),
          j = Math.floor(row),
          i = Math.floor(c);
        if (j < 0 || i < 0 || j >= ROWS - 1 || i >= ACROSS - 1) return null;
        const g = row - j,
          e = c - i,
          v = j * ACROSS + i,
          get = (a, n, k) =>
            mixv(mixv(a[n * v + k], a[n * (v + 1) + k], e), mixv(a[n * (v + ACROSS) + k], a[n * (v + ACROSS + 1) + k], e), g);
        return {
          x: get(wpos, 3, 0),
          y: get(wpos, 3, 1),
          z: get(wpos, 3, 2),
          depth: get(wdepth, 1, 0),
          speed: get(wspeed, 1, 0),
          mud: get(wq, 1, 0),
          step,
        };
      },
      nearest(p) {
        let best = 0,
          far = Infinity;
        for (let r = 0; r < ROWS; r++) {
          const v = 3 * (r * ACROSS + (ACROSS >> 1)),
            d = (wpos[v] - p.x) ** 2 + (wpos[v + 2] - p.z) ** 2;
          if (d < far) [best, far] = [r, d];
        }
        return best;
      },
    };
  }
  const fogU = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const waterMat = floodWater({ aniso: renderer.capabilities.getMaxAnisotropy(), small });
  const mouthLevel = () => mouth.low + riseAt(mouth, mouth.q);
  // Where they meet, the river just upstream and the creek both back up to the level below the mouth.
  const river = makeRibbon(
    S,
    3,
    modelQ,
    (s, q) => Math.max(s.low + riseAt(s, q), mouth && s.km > mouth.km ? mouthLevel() : -Infinity),
    meta.speeds,
    meta.flows,
  );
  // The creek sits a little lower there, so the river is drawn on top.
  const creekWater =
    mouth &&
    makeRibbon(
      creek,
      2,
      creekQ,
      (s, q) => Math.max(s.low + riseAt(s, q, meta.creek.flows), mouthLevel() - 0.05),
      meta.creek.speeds,
      meta.creek.flows,
    );
  const drift = [river, creekWater].filter(Boolean).map((w) => driftwood(scene, w, { small }));
  function setWater(t) {
    river.set(t);
    if (creekWater) creekWater.set(t);
  }

  // ---- waterfalls ----------------------------------------------------------
  const ft = falls.times.map(Date.parse);
  const pixel = { value: 0.001 }; // world size of one screen pixel at 1 m distance
  const fallMat = new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...fogU(), uTime: { value: 0 }, uAlpha: { value: 0 }, uHalf: { value: 1 }, uPix: { value: 0.001 }, uMin: { value: 1 } },
    vertexShader: `
      attribute vec3 aTan; attribute float aSide, aT;
      uniform float uHalf, uPix, uMin;
      varying vec2 vUv; varying float vT, vHalf;
      #include <fog_pars_vertex>
      void main() {
        vec3 toEye = cameraPosition - position;
        float dist = length(toEye);
        vec3 view = toEye / dist;
        vec3 side = normalize(cross(aTan, view));
        // Never thinner than a few pixels, so a fall still reads from across the canyon.
        float half_ = max(uHalf * (0.55 + 0.75 * aT), dist * uPix * uMin);
        vec3 p = position + side * aSide * half_ + view * min(half_ + 4.0, 24.0);
        vUv = vec2(aSide, uv.y); vT = aT; vHalf = half_;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:
      `
      uniform float uTime, uAlpha; varying vec2 vUv; varying float vT, vHalf;
      #include <fog_pars_fragment>
      ` +
      NOISE +
      `
      void main() {
        float across = vUv.x * min(vHalf, 8.0);
        float s = noise(vec2(across * 0.9, (vUv.y - uTime * 38.0) / 11.0));
        float s2 = noise(vec2(across * 2.1 + 9.0, (vUv.y - uTime * 52.0) / 4.0));
        float ragged = (noise(vec2(vUv.x * 2.0, (vUv.y - uTime * 30.0) / 7.0)) - 0.5) * 0.7;
        float edge = 1.0 - smoothstep(0.35, 1.0, abs(vUv.x) + ragged);
        vec3 col = mix(vec3(0.55, 0.34, 0.17), vec3(0.93, 0.80, 0.58), clamp(s * 0.8 + s2 * 0.6 - 0.15, 0.0, 1.0));
        float a = uAlpha * edge * (0.62 + 0.55 * s) * smoothstep(0.0, 0.05, vT);
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const sprayMat = new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    uniforms: { ...fogU(), uTime: { value: 0 }, uAlpha: { value: 0 }, uR: { value: 5 }, uPix: { value: 0.001 }, uDpr: { value: 1 } },
    vertexShader: `
      attribute vec3 aSeed; uniform float uTime, uR, uPix; varying float vFade;
      #include <fog_pars_vertex>
      void main() {
        float life = fract(aSeed.x + uTime * (0.22 + 0.2 * aSeed.z));
        float ang = aSeed.y * 6.2831, rad = uR * (0.2 + 1.5 * life) * aSeed.z;
        vec3 p = position + vec3(cos(ang) * rad, uR * (1.5 * life - 0.9 * life * life), sin(ang) * rad);
        vec3 view = normalize(cameraPosition - p);
        p += view * min(uR * 1.5 + 4.0, 26.0);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(uR * (0.6 + life) / (-mvPosition.z) / uPix, 1.5, 180.0);
        vFade = (1.0 - life) * smoothstep(0.0, 0.15, life);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uAlpha; varying float vFade;
      #include <fog_pars_fragment>
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(0.86, 0.72, 0.52, uAlpha * vFade * pow(max(1.0 - d, 0.0), 1.5));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });

  // Each fall runs from its lip (x, y, z_top) to its foot (x2, y2, z_bottom). For each height on
  // the way down, find where the wall sits along that line and hang the water just outside it.
  function facePath(f) {
    const ax = f.x - x0,
      ay = f.y - y0,
      bx = (f.x2 ?? f.x + 30) - x0,
      by = (f.y2 ?? f.y) - y0;
    if (ax < 0 || ay < 0 || ax > W || ay > H) return null;
    const len = Math.hypot(bx - ax, by - ay) || 1,
      ox = (bx - ax) / len,
      oy = (by - ay) / len;
    const reach = Math.max(len, 30),
      N = 30,
      pts = [];
    let s = -30;
    for (let i = 0; i < N; i++) {
      const z = f.z_top + ((f.z_bottom - f.z_top) * i) / (N - 1);
      while (s < reach + 30 && heightAt(ax + ox * s, ay + oy * s) > z) s += 2;
      pts.push([ax + ox * (s + 3), ay + oy * (s + 3), z]);
    }
    return { pts, out: [ox, oy] };
  }

  const chutes = falls.falls
    .map((f) => {
      const path = facePath(f);
      if (!path) return null;
      const pts = path.pts.map(([x, y, z]) => world(x, y, z)),
        n = pts.length;
      const pos = [],
        tan = [],
        side = [],
        along = [],
        uv = [],
        idx = [];
      let run = 0;
      pts.forEach((p, i) => {
        if (i) run += p.distanceTo(pts[i - 1]);
        const d = pts[Math.min(n - 1, i + 1)]
          .clone()
          .sub(pts[Math.max(0, i - 1)])
          .normalize();
        for (const s of [-1, 1]) {
          pos.push(p.x, p.y, p.z);
          tan.push(d.x, d.y, d.z);
          side.push(s);
          along.push(i / (n - 1));
          uv.push(0, run);
        }
        if (i < n - 1) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("aTan", new THREE.Float32BufferAttribute(tan, 3));
      g.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1));
      g.setAttribute("aT", new THREE.Float32BufferAttribute(along, 1));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      const mat = fallMat.clone();
      mat.uniforms.uPix = pixel;
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;

      const foot = pts[n - 1],
        COUNT = small ? 30 : 60;
      const sg = new THREE.BufferGeometry();
      sg.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(Array.from({ length: COUNT }, () => [foot.x, foot.y, foot.z]).flat(), 3),
      );
      sg.setAttribute("aSeed", new THREE.Float32BufferAttribute(Array.from({ length: COUNT * 3 }, Math.random), 3));
      const smat = sprayMat.clone();
      smat.uniforms.uPix = pixel;
      const spray = new THREE.Points(sg, smat);
      spray.frustumCulled = false;
      spray.renderOrder = 3;
      scene.add(mesh, spray);
      return { f, path, mat, mesh, spray, smat };
    })
    .filter(Boolean);

  const fallQ = (f, t) => (t < ft[0] || t > ft[ft.length - 1] ? 0 : interp(ft, f.q_cms, t));
  function setFalls(t) {
    for (const c of chutes) {
      const q = fallQ(c.f, t);
      c.mesh.visible = c.spray.visible = q > 0.02;
      if (!c.mesh.visible) continue;
      const fade = THREE.MathUtils.smoothstep(q, 0.02, 0.6),
        big = THREE.MathUtils.smoothstep(q, 0.1, 8);
      // Drawn wider than life so it can be seen from across the canyon.
      const half = 0.8 + 2.1 * Math.sqrt(q);
      c.mat.uniforms.uHalf.value = half;
      c.mat.uniforms.uMin.value = 0.5 + 1.8 * big;
      c.mat.uniforms.uAlpha.value = fade * (0.55 + 0.45 * big);
      c.smat.uniforms.uR.value = 3 + half * 2;
      c.smat.uniforms.uAlpha.value = fade * (0.18 + 0.32 * big);
    }
  }

  // ---- rain ----------------------------------------------------------------
  const DROPS = small ? 2500 : 6000,
    BOX = 500;
  const seeds = Float32Array.from({ length: DROPS * 3 }, () => Math.random());
  const rpos = new Float32Array(DROPS * 6);
  const rg = new THREE.BufferGeometry();
  rg.setAttribute("position", new THREE.BufferAttribute(rpos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0xdbe6ee, transparent: true, opacity: 0.2, depthWrite: false });
  const drops = new THREE.LineSegments(rg, rainMat);
  drops.frustumCulled = false;
  drops.renderOrder = 4;
  scene.add(drops);
  const rt = rain.times.map(Date.parse);
  const rainAt = (t) => (t < rt[0] || t > rt[rt.length - 1] ? 0 : interp(rt, rain.mm_per_hr, t));
  const forward = new THREE.Vector3(),
    centre = new THREE.Vector3();
  const wrap = (v) => v - Math.floor(v);
  function drawRain(sec) {
    if (!drops.visible) return;
    // A box of rain just in front of the camera.
    camera.getWorldDirection(forward);
    centre.copy(camera.position).addScaledVector(forward, BOX * 0.55);
    for (let i = 0; i < DROPS; i++) {
      const x = centre.x + (wrap(seeds[i * 3] - centre.x / BOX) - 0.5) * BOX;
      const z = centre.z + (wrap(seeds[i * 3 + 2] - centre.z / BOX) - 0.5) * BOX;
      const y = centre.y + (wrap(seeds[i * 3 + 1] - sec * 0.11 - centre.y / BOX) - 0.5) * BOX;
      rpos.set([x, y, z, x + 0.5, y - 6, z], i * 6);
    }
    rg.attributes.position.needsUpdate = true;
  }
  function setWeather(t) {
    const mm = rainAt(t);
    const k = Math.min(1, mm / 30);
    // Rock stays wet for a while after the rain passes.
    let soak = 0;
    for (let back = 0; back <= 90; back += 5) soak += (rainAt(t - back * 60e3) * Math.exp(-back / 45)) / 12;
    wet.value = Math.min(1, soak / 4);
    const storm = Math.max(k, 0.65 * wet.value);
    skyMat.uniforms.uTop.value.lerpColors(fairTop, stormTop, storm);
    skyMat.uniforms.uLow.value.lerpColors(fairLow, stormLow, storm);
    skyMat.uniforms.uStorm.value = storm;
    scene.fog.color.copy(skyMat.uniforms.uLow.value);
    scene.fog.density = 0.00009 + 0.00006 * storm + 0.00004 * k;
    waterMat.uniforms.uSky.value.copy(scene.fog.color);
    waterMat.uniforms.uStorm.value = storm;
    sun.intensity = 1.5 - 1.0 * storm;
    drops.visible = mm > 0.2;
    rg.setDrawRange(0, Math.floor(DROPS * Math.sqrt(k)) * 2);
    rainMat.opacity = 0.1 + 0.17 * k;
  }

  // ---- time ----------------------------------------------------------------
  const slider = $("time");
  let minute = 0,
    dirty = true,
    here = S[0];
  const showHere = () => {
    $("here").textContent = Math.round(here.q ?? 0).toLocaleString("en-US");
  };
  function setTime(m) {
    minute = Math.min(180, Math.max(0, m));
    const t = T0 + minute * 60e3;
    slider.value = Math.round(minute);
    const clock = new Date(t + MDT).toISOString().slice(11, 16) + " MDT";
    $("clock").textContent = clock;
    slider.setAttribute("aria-valuetext", clock);
    $("cfs").textContent = Math.round(gaugeQ(t)).toLocaleString("en-US");
    setWater(t);
    setFalls(t);
    setWeather(t);
    showHere();
    dirty = true;
  }

  let playing = false,
    stepAcc = 0;
  const playBtn = $("play");
  const setPlaying = (p) => {
    playing = p;
    playBtn.textContent = p ? "Pause" : "Play";
    playBtn.setAttribute("aria-label", p ? "Pause" : "Play");
  };
  playBtn.onclick = () => {
    if (!playing && minute >= 180) setTime(0);
    setPlaying(!playing);
  };
  slider.oninput = () => {
    setPlaying(false);
    setTime(+slider.value);
  };

  // ---- camera --------------------------------------------------------------
  const clearLine = (ex, ey, ez, tx, ty, tz, from = 0.03, to = 0.93) => {
    for (let f = from; f <= to; f += 0.025) {
      if (mixv(ez, tz, f) < heightAt(mixv(ex, tx, f), mixv(ey, ty, f)) + 4 * (1 - f)) return false;
    }
    return true;
  };

  // The falls view is chosen from the data: the eye point over the river that sees the most
  // modeled falling water when the falls are strongest.
  function fallsView() {
    let peak = ft[0],
      most = -1;
    for (const t of ft) {
      const sum = falls.falls.reduce((a, f) => a + fallQ(f, t), 0);
      if (sum > most) {
        most = sum;
        peak = t;
      }
    }
    const list = chutes
      .map((c) => {
        const p = c.path.pts[Math.floor(c.path.pts.length * 0.4)];
        return { q: fallQ(c.f, peak), x: p[0], y: p[1], z: p[2], out: c.path.out };
      })
      .filter((f) => f.q > 0.1)
      .sort((a, b) => b.q - a.q);
    let best = { score: -1 };
    for (const main of list.slice(0, 10)) {
      for (let i = 0; i < S.length; i += 4) {
        const s = S[i],
          d = Math.hypot(s.x - main.x, s.y - main.y);
        if (d < 220 || d > 1100) continue;
        for (const up of [25, 80]) {
          const ez = s.low + up;
          if (!clearLine(s.x, s.y, ez, main.x, main.y, main.z)) continue;
          const tz = main.z - 55,
            hx = main.x - s.x,
            hy = main.y - s.y,
            hl = Math.hypot(hx, hy);
          let score = 0;
          for (const f of list) {
            const dx = f.x - s.x,
              dy = f.y - s.y,
              dl = Math.hypot(dx, dy);
            const turn = Math.acos(THREE.MathUtils.clamp((dx * hx + dy * hy) / (dl * hl), -1, 1));
            const tilt = Math.abs(Math.atan2(f.z - ez, dl) - Math.atan2(tz - ez, hl));
            if (turn > 0.55 || tilt > 0.35 || !clearLine(s.x, s.y, ez, f.x, f.y, f.z)) continue;
            const facing = Math.max(0, -(f.out[0] * dx + f.out[1] * dy) / dl);
            score += (Math.sqrt(f.q) * (0.3 + facing)) / (1 + dl / 500);
          }
          if (score > best.score) best = { score, i, up, main };
        }
      }
    }
    return best.score > 0 ? best : null;
  }
  const best = fallsView();
  // [stations of 25 m along the river (+ upstream), eye height above water, target height above water]
  const VIEWS = { gauge: [16, 70, 10], junction: [-16, 60, 45], pine: [0, 45, 15], patriarchs: [-20, 75, 90], temple: [-12, 40, 80] };
  let view = "falls";
  function setLens(key) {
    view = key;
    const portrait = camera.aspect < 0.8;
    camera.fov = key === "falls" ? (portrait ? 62 : 41) : portrait ? 70 : 52;
    camera.updateProjectionMatrix();
    pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / innerHeight;
    dirty = true;
  }
  function preset(key) {
    let eye, target;
    if (key === "falls" && best) {
      const s = S[best.i],
        m = best.main;
      eye = world(s.x, s.y, s.low + best.up);
      target = world(m.x, m.y, m.z - 55);
      here = s;
    } else {
      if (!VIEWS[key] || (key === "pine" && !mouth)) key = "junction";
      const [along, height, lift] = VIEWS[key],
        i = meta.presets[key];
      let s = S[i],
        e = S[Math.min(S.length - 1, Math.max(0, i + along))];
      if (key === "pine") {
        // from across the river, over the place where they meet, looking up the creek
        s = creek[22];
        const x = mouth.x - (s.x - mouth.x) * 0.9,
          y = mouth.y - (s.y - mouth.y) * 0.9;
        e = { x, y, low: heightAt(x, y) };
      }
      let h = height;
      // Raise the eye until the canyon wall no longer blocks the line to the river.
      while (h < 1200 && !clearLine(e.x, e.y, e.low + h, s.x, s.y, s.low + 6, 0.03, 0.97)) h += 15;
      eye = world(e.x, e.y, e.low + h);
      target = world(s.x, s.y, s.low + lift);
      here = s;
    }
    // Portrait screens are narrow, so stand a little farther back.
    if (camera.aspect < 0.8 && key !== "falls") eye.sub(target).multiplyScalar(1.15).add(target);
    setLens(key);
    camera.position.copy(eye);
    controls.target.copy(target);
    controls.update();
    showHere();
    document.querySelectorAll("#presets button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.p === key));
    dirty = true;
  }
  document.querySelector("[data-p=pine]").hidden = !mouth;
  document.querySelectorAll("#presets button").forEach((b) => {
    b.onclick = () => preset(b.dataset.p);
  });
  controls.addEventListener("change", () => {
    dirty = true;
  });

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    // Lift the picture so the controls cover ground near the eye, not the subject.
    const narrow = innerWidth <= 560;
    camera.setViewOffset(innerWidth, innerHeight, 0, narrow ? 70 : 40, innerWidth, innerHeight);
    setLens(view);
  }
  addEventListener("resize", resize);
  resize();

  $("modelnote").textContent = modelNote;

  const m = /^(\d\d):(\d\d)$/.exec(params.get("t") || "");
  setTime(m ? (+m[1] - 13) * 60 + +m[2] : 35);
  preset(params.get("preset") || "falls");
  if (params.has("about")) $("about").open = true;
  $("loading").remove();

  // The plants come in after the first view is up, nearest first.
  const wind = { value: 0 },
    tallPx = { value: renderer.domElement.height };
  let plants = null,
    growing = false;
  if (meta.plants)
    makePlants({
      scene,
      renderer,
      meta,
      file: `${HOME}plants.gz?v=${meta.plants.v}`,
      height: (x, y) => heightAt(x, y) - zmin,
      small,
      wind,
      tallPx,
    })
      .then((p) => {
        plants = p;
        growing = true;
      })
      .catch((e) => console.error(e));

  // As on the mule deer page, draw fewer pixels if a machine cannot keep up, and go back up when it can.
  const sharpest = renderer.getPixelRatio();
  let pace = 16,
    share = 1,
    frames = 0;
  function ease(ms) {
    if (document.visibilityState !== "visible" || ms > 400) return;
    pace += (ms - pace) * 0.05;
    if (++frames < 90) return;
    frames = 0;
    const s = pace > 28 ? Math.max(0.7, share - 0.1) : pace < 18 ? Math.min(1, share + 0.05) : share;
    if (s === share) return;
    share = s;
    renderer.setPixelRatio(sharpest * share);
    resize();
  }

  let last = performance.now(),
    sec = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    if (plants && !growing && !reduced) ease(now - last);
    last = now;
    if (playing) {
      if (reduced) {
        // step, do not sweep
        stepAcc += dt;
        if (stepAcc > 1) {
          stepAcc = 0;
          setTime(minute + 5);
        }
      } else setTime(minute + dt * 3);
      if (minute >= 180) setPlaying(false);
    }
    if (!reduced) {
      sec += dt;
      waterMat.uniforms.time.value = wind.value = sec;
      skyMat.uniforms.uTime.value = sec;
      for (const c of chutes) c.mat.uniforms.uTime.value = c.smat.uniforms.uTime.value = sec;
    } else if (!dirty && !growing) return;
    controls.update();
    if (growing) {
      const until = performance.now() + 12;
      do growing = plants.grow(camera);
      while (growing && performance.now() < until);
      if (!growing) document.body.dataset.plants = "ready";
    }
    tallPx.value = renderer.domElement.height;
    plants?.step(camera);
    for (const move of drift) move(reduced ? 0 : dt, camera);
    camera.near = Math.max(2, camera.position.distanceTo(controls.target) / 150);
    camera.updateProjectionMatrix();
    sky.position.copy(camera.position);
    drawRain(sec);
    renderer.render(scene, camera);
    dirty = false;
  });
}

main().catch((e) => {
  console.error(e);
  $("loading").textContent = "Could not load the scene: " + e.message;
});
