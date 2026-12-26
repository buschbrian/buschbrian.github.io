// Interactive companion to the recap reel. The thirty posted maps stand folded on a paper map of the West (hub.js).
// A map unfolds and lies down. Twenty of them then give way to that day's world: the same terrain carrying the day's own
// data. On the way back the world folds up into its map again.
// Units: kilometres. x = east, z = south, y = up (3x vertical, as in the reel).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { isPacked, unpack } from './packed.js';
import { HALF, REACH, dressPortal, extent, makePortal, oblique, portalMaterial, stepPortal } from './portal.js';
import { HALF as UPRIGHT, MEET, OPEN, PAPER, PEEK, blend, buildHub, ease, from, gateSheet } from './hub.js';

const EX = 3;
const VIEW_AZ = 30 * Math.PI / 180;
const FWD = new THREE.Vector3(Math.sin(VIEW_AZ), 0, -Math.cos(VIEW_AZ));
const RIGHT = new THREE.Vector3(Math.cos(VIEW_AZ), 0, Math.sin(VIEW_AZ));
const UP = new THREE.Vector3(0, 1, 0);
let LIVE = [];
// Days built as their own modules (web/days/dayNN.js, default export `build(ctx)` returning a world). A missing or failing
// module is skipped, and its map only opens to be read.
const MODULE_DAYS = [3, 4, 5, 6, 8, 10, 11, 13, 14, 17, 19, 20, 21, 22, 24, 25, 26, 27, 28];

// Single scenes that bring their own ground, so they load none of the West.
const OWN_GROUND = [5, 6];
// Scenes that shade the West themselves, so on their own page they do not load its picture.
const OWN_LIGHT = [24];

const $ = (id) => document.getElementById(id);
const getJson = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
const easeIO = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const once = (make) => { let v; return () => v ??= make(); };
const fmt = (v) => v.toLocaleString('en-US');

// Selective HDR bloom passes (bright-pass extraction + separable 9-tap Gaussian blur) for glowing
// embers, stream pulses, and sunlit highlights without washing out daylit maps.
const FULL_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const BLOOM_PRE_FS = `
  uniform sampler2D tex; uniform float threshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tex, vUv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float soft = clamp(br - threshold + 0.18, 0.0, 0.36);
    float w = max(br - threshold, soft * soft / 0.72) / max(br, 1e-4);
    gl_FragColor = vec4(c * clamp(w, 0.0, 1.5), 1.0);
  }`;
const BLOOM_BLUR_FS = `
  uniform sampler2D tex; uniform vec2 dir;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tex, vUv).rgb * 0.227027;
    c += (texture2D(tex, vUv + dir * 1.384615).rgb + texture2D(tex, vUv - dir * 1.384615).rgb) * 0.316216;
    c += (texture2D(tex, vUv + dir * 3.230769).rgb + texture2D(tex, vUv - dir * 3.230769).rgb) * 0.070270;
    gl_FragColor = vec4(c, 1.0);
  }`;

// Depth of field, at half resolution: a scatter-as-gather bokeh on a golden-angle spiral (after Dennis Gustafsson's
// single-pass bokeh), with a six-bladed aperture and the focus band set as in kajukabla/three-cinematic-dof (MIT).
// The circle of confusion grows with |1 - focus / distance|, so the look holds from a canyon wall to the whole West.
// Alpha carries how much of the blur the post pass shows: the pixel's own blur, or a nearer blurred edge spilling over it.
const DOF_FS = `
  #include <packing>
  uniform sampler2D tex, depthTex; uniform float near, far, focus, aperture, maxCoc, blades, bladeTurn; uniform vec2 texel;
  varying vec2 vUv;
  float dist(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(depthTex, uv).x, near, far); }
  float coc(float z) { return clamp((abs(1.0 - focus / z) - 0.04) * aperture, 0.0, 1.0) * maxCoc; }
  void main() {
    float cz = dist(vUv), cs = coc(cz);
    vec3 col = texture2D(tex, vUv).rgb;
    float tot = 1.0, fg = 0.0, r = 0.75, ang = 0.0;
    float seg = 6.2831853 / blades, edge = cos(seg * 0.5);
    for (int i = 0; i < 96; i++) {
      if (r >= maxCoc) break;
      float rr = r * edge / cos(mod(ang + bladeTurn, seg) - seg * 0.5);
      vec2 uv = vUv + vec2(cos(ang), sin(ang)) * texel * rr;
      vec3 sc = texture2D(tex, uv).rgb;
      float sz = dist(uv), ss = coc(sz);
      if (sz > cz) ss = min(ss, cs * 2.0);   // a sharp pixel is not covered by blur from behind it
      float m = smoothstep(r - 0.5, r + 0.5, ss);
      col += mix(col / tot, sc, m); tot += 1.0;
      if (sz < cz) fg += m;
      ang += 2.39996323; r += 0.75 / r;
    }
    gl_FragColor = vec4(col / tot, max(smoothstep(0.4, 1.6, cs), clamp(fg / tot * 3.0, 0.0, 1.0)));
  }`;

// The pass that puts the frame on screen. While a map opens or folds, it lays the paper over the world behind it: the
// alpha of the paper's own frame says how much of it is left.
const POST_FS = `
  uniform sampler2D tex, bloomTex, dofTex, sheetTex; uniform float bloomStrength, dofMix, sheetOn;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tex, vUv).rgb;
    if (dofMix > 0.001) { vec4 b = texture2D(dofTex, vUv); c = mix(c, b.rgb, b.a * dofMix); }
    if (bloomStrength > 0.001) c += texture2D(bloomTex, vUv).rgb * bloomStrength;
    if (sheetOn > 0.5) { vec4 s = texture2D(sheetTex, vUv); c = mix(c, s.rgb, clamp(s.a, 0.0, 1.0)); }
    // Soft highlight rolloff above 0.92 so HDR bloom preserves warm/cool hues without hard clipping
    float hi = max(c.r, max(c.g, c.b));
    if (hi > 0.92) c *= (0.92 + (hi - 0.92) / (1.0 + (hi - 0.92) * 1.4)) / hi;
    c *= 1.0 - 0.35 * smoothstep(0.45, 1.1, length(vUv - 0.5));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

// solo: one day's scene on a page of its own, without the hub, the maps that open other days, the tours or the index.
export async function startExplorer(startDay, { solo = false } = {}) {
  const VERSION = "?v=3";   // change it when a data file changes, so that no browser mixes old and new files
  const parts = getJson(XB + "assets/parts.json" + VERSION);
  const fetchBytes = async (path) => {
    const response = await fetch(XB + path + VERSION);
    if (!response.ok) throw new Error(path + " " + response.status);
    return response.arrayBuffer();
  };
  // The .bin files are gzip, to keep the published site small. A file that is not packed also works.
  const open = async (blob) => {
    const [a, b] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    return a === 0x1f && b === 0x8b ? new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : blob.arrayBuffer();
  };
  const fetchBuffer = async (path) => {
    const data = await open(new Blob([await fetchBytes(path)]));
    return isPacked(data) ? unpack(data) : data;
  };
  async function getBuffer(path) {
    const lengths = (await parts)[path];
    if (!lengths) return fetchBuffer(path);
    if (typeof lengths === "number") {   // one packed file, cut into parts
      const names = Array.from({ length: lengths }, (_, i) => path.replace(/\.bin$/, "." + String(i + 1).padStart(2, "0") + ".bin"));
      return unpack(await open(new Blob(await Promise.all(names.map(fetchBytes)))));
    }
    const chunks = await Promise.all(lengths.map(async (length, i) => {
      const name = path.replace(/\.bin$/, "." + String(i + 1).padStart(2, "0") + ".bin");
      const content = await fetchBuffer(name);
      if (content.byteLength !== length) throw new Error("Unexpected asset size for " + name);
      return new Uint8Array(content);
    }));
    const joined = new Uint8Array(lengths.reduce((total, length) => total + length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      joined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return joined.buffer;
  }
  // The day the page opens on names its first files, so they download beside the West instead of after it.
  const early = new Map();
  const claim = (url, get) => { const kept = early.get(url); early.delete(url); return kept ?? get(); };
  const json = (url) => claim(url, () => getJson(url));
  const buffer = (path) => claim(XB + path, () => getBuffer(path));
  const askEarly = (path) => {
    const wait = path.endsWith(".json") ? getJson(XB + path) : getBuffer(path);
    early.set(XB + path, wait);
    wait.catch(() => early.delete(XB + path));   // the day then asks again, and reports a failure itself
  };
  // A picture opens from a small copy ("name-small.webp"). The sharp one replaces it once the scene is on screen.
  const loader = new THREE.TextureLoader();
  const unsharp = [];
  let flight = null;
  function pictureLater(path, tex = new THREE.CanvasTexture(Object.assign(document.createElement("canvas"), { width: 1, height: 1 }))) {
    unsharp.push(async () => {
      while (flight) await new Promise(requestAnimationFrame);   // no large upload in the middle of a flight
      const full = await loader.loadAsync(XB + path);
      await full.image.decode?.();
      tex.dispose();   // the graphics card keeps the first size of a texture, so it needs a new one
      tex.source = full.source;
      tex.needsUpdate = true;
    });
    return tex;
  }
  const picture = async (path) => pictureLater(path, await loader.loadAsync(XB + path.replace(/\.\w+$/, "-small.webp")));
  let sharpening = false;
  async function sharpen() {
    if (sharpening) return;
    sharpening = true;
    const missed = [];
    while (unsharp.length) {
      const next = unsharp.pop();   // the newest day first
      await next().catch((e) => { missed.push(next); console.warn("A sharp picture did not load:", e); });
    }
    unsharp.push(...missed);   // asked for again when another day opens or the connection returns
    sharpening = false;
  }
  addEventListener("online", sharpen);

  const dayModules = Promise.all(MODULE_DAYS.filter((n) => !solo || n === startDay).map(async (n) => {
    try {
      const day = await import(XB + `web/days/day${String(n).padStart(2, '0')}.js`);
      if (n === startDay) day.files?.forEach(askEarly);
      return [n, day.default];
    } catch (e) { console.warn(`day ${n} not loaded: ${e.message}`); return null; }
  }));
  const tourModule = solo ? null : import('./tour.js').catch((e) => e);
  const dummy = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true;
  const west = !(solo && OWN_GROUND.includes(startDay));
  const [terrain, days, heightData, maskData, reliefTex, paper] = await Promise.all([
    getJson(XB + "assets/terrain.json"),
    getJson(XB + "assets/days.json"),
    west && buffer("assets/heights.bin"),
    west && buffer("assets/explore/utah-mask.bin"),
    west && !(solo && OWN_LIGHT.includes(startDay)) ? picture("assets/relief.webp") : dummy,
    !solo && buffer("assets/paper.bin"),
    document.fonts.load("600 20px Bahn"),
  ]);

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !solo;   // only the paper West has lights
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute('aria-label', solo ? `Interactive 3D scene: ${days[startDay - 1].title}` : 'Interactive 3D map of the 30 Day Map Challenge');
  $("experience").prepend(renderer.domElement);
  const size = new THREE.Vector2();
  const rtOpts = { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) };
  const rtMain = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const rtDof = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const rtPortal = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
  const rtBloomA = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const rtBloomB = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });

  // ---- terrain: one 2 km mesh, shared by every world (Day 20 gets a copy with Utah laid flat) ----
  // Each piece is made when a world first asks for it.
  const shared = new Set([reliefTex, dummy]);   // never dropped from the graphics card
  const share = (x) => { [x].flat().forEach((v) => shared.add(v)); return x; };
  const [x0, , , y1] = terrain.te.map((v) => v / 1000);
  const cols = terrain.cols, rows = terrain.rows, cell = terrain.res / 1000;
  const ST = 2, gc = Math.floor((cols - 1) / ST) + 1, gr = Math.floor((rows - 1) / ST) + 1, step = ST * cell;
  const gx0 = x0 + cell / 2, gz0 = -(y1 - cell / 2);
  // heights.bin holds the heights of these vertices, in meters: every second row and column of the 1 km grid.
  const HV = heightData ? new Float32Array(heightData).map((h) => h / 1000 * EX) : new Float32Array(gc * gr);
  const HVflat = once(() => {
    const mask = new Uint8Array(maskData), out = HV.slice();
    for (let r = 0; r < gr; r++) for (let c = 0; c < gc; c++) if (mask[r * ST * cols + c * ST]) out[r * gc + c] = 0;
    return out;
  });
  // whole, for modules that copy it (Days 8 and 21)
  const realGeo = once(() => {
    const geo = new THREE.PlaneGeometry((gc - 1) * step, (gr - 1) * step, gc - 1, gr - 1);
    geo.deleteAttribute('normal');
    geo.rotateX(-Math.PI / 2);
    geo.translate(gx0 + (gc - 1) * step / 2, 0, gz0 + (gr - 1) * step / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < HV.length; i++) pos.setY(i, HV[i]);
    geo.computeBoundingSphere();
    geo.userData.hv = HV;
    return share(geo);
  });
  // Height on the mesh itself (its two triangles per cell, diagonal b-d as PlaneGeometry builds them)
  function surf(hv, x, z) {
    const fx0 = (x - gx0) / step, fy0 = (z - gz0) / step;
    const ix = Math.max(0, Math.min(gc - 2, Math.floor(fx0))), iy = Math.max(0, Math.min(gr - 2, Math.floor(fy0)));
    const fx = clamp01(fx0 - ix), fy = clamp01(fy0 - iy);
    const ha = hv[iy * gc + ix], hb = hv[(iy + 1) * gc + ix], hc = hv[(iy + 1) * gc + ix + 1], hd = hv[iy * gc + ix + 1];
    return fx + fy <= 1 ? ha + (hd - ha) * fx + (hb - ha) * fy : hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fy);
  }
  // The worlds draw the terrain as 8 x 8 tiles over the same vertices and triangles, so a view of one corner of the
  // West culls the rest instead of transforming all ~2M triangles.
  const TILES = 8;
  function terrainTiles(hv) {
    const out = [], indexes = new Map(), tw = Math.ceil((gc - 1) / TILES), th = Math.ceil((gr - 1) / TILES);
    for (let ty = 0; ty < TILES; ty++) for (let tx = 0; tx < TILES; tx++) {
      const c0 = tx * tw, c1 = Math.min(gc - 1, c0 + tw), r0 = ty * th, r1 = Math.min(gr - 1, r0 + th);
      if (c1 <= c0 || r1 <= r0) continue;
      const nc = c1 - c0 + 1, nr = r1 - r0 + 1;
      const pos = new Float32Array(nc * nr * 3), uv = new Float32Array(nc * nr * 2);
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
        const i = r * nc + c, gcI = c0 + c, grI = r0 + r;
        pos[3 * i] = gx0 + gcI * step; pos[3 * i + 1] = hv[grI * gc + gcI]; pos[3 * i + 2] = gz0 + grI * step;
        uv[2 * i] = gcI / (gc - 1); uv[2 * i + 1] = 1 - grI / (gr - 1);
      }
      const size = nc + "x" + nr;   // tiles of one size share their triangles
      if (!indexes.has(size)) {
        const idx = new Uint16Array((nc - 1) * (nr - 1) * 6);
        let k = 0;
        for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
          const a = r * nc + c, b = a + nc, cc = b + 1, d = a + 1;   // PlaneGeometry's order and diagonal, so surf() matches
          idx[k++] = a; idx[k++] = b; idx[k++] = d; idx[k++] = b; idx[k++] = cc; idx[k++] = d;
        }
        indexes.set(size, new THREE.BufferAttribute(idx, 1));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(indexes.get(size));
      g.computeBoundingSphere(); g.computeBoundingBox();
      out.push(g);
    }
    return out;
  }
  const tilesReal = once(() => share(terrainTiles(HV))), tilesFlat = once(() => share(terrainTiles(HVflat())));
  // Slope from the same heights (3x), for sun shading in worlds that ask for it; the hub keeps the reel's baked relief.
  const normTex = once(() => {
    const data = new Uint8Array(gc * gr * 2);
    for (let r = 0; r < gr; r++) for (let c = 0; c < gc; c++) {
      const h = (rr, cc) => HV[Math.min(gr - 1, Math.max(0, rr)) * gc + Math.min(gc - 1, Math.max(0, cc))];
      const nx = -(h(r, c + 1) - h(r, c - 1)) / (2 * step), nz = -(h(r + 1, c) - h(r - 1, c)) / (2 * step), l = Math.hypot(nx, 1, nz);
      const i = ((gr - 1 - r) * gc + c) * 2;
      data[i] = Math.round((nx / l * 0.5 + 0.5) * 255); data[i + 1] = Math.round((nz / l * 0.5 + 0.5) * 255);
    }
    const t = new THREE.DataTexture(data, gc, gr, THREE.RGFormat, THREE.UnsignedByteType);
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return share(t);
  });
  const sunDir = (az, alt) => new THREE.Vector3(Math.sin(az * Math.PI / 180) * Math.cos(alt * Math.PI / 180), Math.sin(alt * Math.PI / 180), -Math.cos(az * Math.PI / 180) * Math.cos(alt * Math.PI / 180));
  const SUN = { dusk: [sunDir(245, 14), 0], day: [sunDir(300, 40), 0.5], night: [sunDir(135, 30), 0.4], earth: [sunDir(245, 20), 0.35], paper: [sunDir(315, 41), 1] };
  reliefTex.colorSpace = THREE.SRGBColorSpace;
  reliefTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const SKY_VS = 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }';
  const SKY_FS = `uniform vec3 horizon, low, belt, high, zen, sunDir, sunCol; uniform float beltOn, starsOn, sunGlow, clock; varying vec3 vD;
    float hash31(vec3 p) {
      p = fract(p * vec3(443.897, 441.423, 437.195));
      p += dot(p, p.yzx + 19.19);
      return fract((p.x + p.y) * p.z);
    }
    float starLayer(vec3 d, float scale, float thresh) {
      vec3 g = d * scale;
      vec3 id = floor(g);
      vec3 f = fract(g) - 0.5;
      float rnd = hash31(id);
      if (rnd < thresh) return 0.0;
      vec3 jitter = vec3(hash31(id + 7.1), hash31(id + 13.7), hash31(id + 29.3)) - 0.5;
      float dist = length(f - jitter * 0.55);
      float core = smoothstep(0.16, 0.0, dist);
      float tw = 0.72 + 0.28 * sin(clock * (1.3 + fract(rnd * 91.7) * 2.4) + rnd * 62.83);
      return core * core * pow((rnd - thresh) / (1.0 - thresh), 1.6) * tw;
    }
    void main(){
      vec3 d = normalize(vD);
      float e = degrees(asin(clamp(d.y,-1.0,1.0)));
      vec3 c = mix(horizon, low, smoothstep(-1.0, 1.5, e));
      c = mix(c, belt, beltOn * smoothstep(3.0, 7.0, e) * (1.0 - smoothstep(9.0, 17.0, e)));
      c = mix(c, high, smoothstep(10.0, 22.0, e));
      c = mix(c, zen, smoothstep(25.0, 75.0, e));
      // Directional solar / dusk afterglow along the world's sun vector
      if (sunGlow > 0.001) {
        float sd = max(dot(d, normalize(sunDir)), 0.0);
        float horMask = 1.0 - smoothstep(14.0, 52.0, e);
        c += sunCol * (pow(sd, 6.0) * 0.28 * horMask + pow(sd, 48.0) * 0.45) * sunGlow;
      }
      // Procedural multi-layer starfield for dusk and night skies
      if (starsOn > 0.001 && e > 4.0) {
        float elevMask = smoothstep(5.0, 24.0, e);
        float s1 = starLayer(d, 150.0, 0.992);
        float s2 = starLayer(d, 260.0, 0.995) * 0.65;
        float tint = hash31(floor(d * 150.0) + 3.7);
        vec3 starCol = mix(vec3(0.78, 0.86, 1.0), vec3(1.0, 0.88, 0.74), tint);
        c += starCol * (s1 + s2) * elevMask * starsOn * 1.15;
      }
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`;
  const SKIES = {
    dusk: { horizon: '#2f3858', low: '#384266', belt: '#b3858f', high: '#1c2240', zen: '#0b0e1f', beltOn: 1, starsOn: 0.75, sunGlow: 0.85, sunCol: '#ff9460', bloom: 0.34 },
    day: { horizon: '#d9e2ea', low: '#c4d4e4', belt: '#ffffff', high: '#8fb1d4', zen: '#4f7cb0', beltOn: 0, starsOn: 0, sunGlow: 0.45, sunCol: '#fff3dc', bloom: 0.10 },
    night: { horizon: '#141b24', low: '#10161e', belt: '#000000', high: '#0b1017', zen: '#05080c', beltOn: 0, starsOn: 1.0, sunGlow: 0.0, sunCol: '#88a8ff', bloom: 0.38 },
    earth: { horizon: '#2a241d', low: '#2b251e', belt: '#5a4636', high: '#1d1914', zen: '#100d0a', beltOn: 1, starsOn: 0.35, sunGlow: 0.55, sunCol: '#e8a26a', bloom: 0.28 },
    paper: { horizon: '#ece7da', low: '#ece7da', belt: '#ffffff', high: '#e6e3d9', zen: '#cfd6d6', beltOn: 0, starsOn: 0, sunGlow: 0, bloom: 0 },
  };

  function makeWorld(o) {
    const scene = new THREE.Scene();
    const sky = SKIES[o.sky];
    scene.fog = new THREE.FogExp2(new THREE.Color(sky.horizon), o.fog ?? 0.0007);
    const tmat = new THREE.MeshBasicMaterial({ map: reliefTex, color: new THREE.Color(...(o.tint ?? [1, 1, 1])),
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    const [sun, boost0] = SUN[o.sky] ?? SUN.dusk, boost = o.relief ?? boost0;
    if (o.sat !== undefined || o.plaster || boost > 0) {
      // pull the dusk-baked relief toward grey before tinting, so each world keeps its own light; then, if asked, shade
      // its slopes for that world's sun, normalised so flat ground keeps the relief's own brightness
      tmat.onBeforeCompile = (sh) => {
        sh.uniforms.normMap = { value: boost > 0 ? normTex() : dummy }; sh.uniforms.sunDir = { value: sun }; sh.uniforms.boost = { value: boost };
        if (o.shade) { sh.uniforms.shade = o.shade; sh.fragmentShader = 'uniform sampler2D shade;\n' + sh.fragmentShader; }
        sh.fragmentShader = 'uniform sampler2D normMap; uniform vec3 sunDir; uniform float boost;\n' + sh.fragmentShader.replace('#include <map_fragment>',
          `#include <map_fragment>
           ${o.openSea ? 'if (abs(vLandY) < 1e-5) discard;' : ''}
           ${o.sat !== undefined ? `diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, ${o.sat.toFixed(3)});` : ''}
           ${o.plaster ? `diffuseColor.rgb = min(pow(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.36) * vec3(${o.plaster}), vec3(0.94));` : ''}
           if (boost > 0.0) {
             vec2 ng = texture2D(normMap, vMapUv).rg * 2.0 - 1.0;
             vec3 nrm = normalize(vec3(ng.x, sqrt(max(1.0 - dot(ng, ng), 0.0)), ng.y));
             float lit = max(dot(nrm, sunDir), 0.0) / max(sunDir.y, 0.42);
             diffuseColor.rgb *= mix(1.0, clamp(0.52 + 0.48 * lit, 0.48, 1.24), boost);
           }
           ${o.shade ? 'diffuseColor.rgb *= pow(texture2D(shade, vec2(vMapUv.x, 1.0 - vMapUv.y)).rgb, vec3(2.2));' : ''}`);
        // openSea: the sea has no height, so the base plane shows there
        if (o.openSea) {
          sh.vertexShader = 'varying float vLandY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLandY = position.y;');
          sh.fragmentShader = 'varying float vLandY;\n' + sh.fragmentShader;
        }
      };
      tmat.customProgramCacheKey = () => `sat${o.sat}|relief${boost > 0}|sea${!!o.openSea}|shade${!!o.shade}|plaster${o.plaster ?? ''}`;
    }
    if (o.geo) scene.add(new THREE.Mesh(o.geo, tmat));
    else for (const g of o.flat ? tilesFlat() : tilesReal()) scene.add(new THREE.Mesh(g, tmat));
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshBasicMaterial({ color: sky.horizon }));
    skirt.rotation.x = -Math.PI / 2; skirt.position.y = -0.6;
    if (o.openSea) { skirt.material.depthWrite = false; skirt.renderOrder = -0.5; }   // land always draws over the plane, also from far away
    scene.add(skirt);
    const u = {}; for (const k of ['horizon', 'low', 'belt', 'high', 'zen']) u[k] = { value: new THREE.Color(sky[k]) };
    u.beltOn = { value: sky.beltOn };
    u.starsOn = { value: sky.starsOn ?? 0 };
    u.sunGlow = { value: sky.sunGlow ?? 0 };
    u.sunDir = { value: sun.clone() };
    u.sunCol = { value: new THREE.Color(sky.sunCol ?? '#ffc79a') };
    u.clock = { value: 0 };
    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u, vertexShader: SKY_VS, fragmentShader: SKY_FS }));
    skyMesh.renderOrder = -1;
    scene.add(skyMesh);
    return { lineMats: [], update() {}, enter() {}, labels: [], far: 12000, labelTone: o.sky === 'day' ? 'day' : '',
      bloomStrength: sky.bloom ?? 0.28, ...o,
      scene, sky: skyMesh, hv: o.geo ? o.geo.userData.hv : o.flat ? HVflat() : HV };
  }
  const look = (x, y) => new THREE.Vector3(x, surf(HV, x, -y), -y);
  // Where a pick ray meets a heightfield h(x, z): march in steps that shrink as the ray nears the ground, then bisect.
  // Microseconds, where a raycast over a big draped mesh takes tens of milliseconds.
  function marchHeight(raycaster, h, maxT = 30000, minStep = 0.05) {
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    let t = 0, prev = 0;
    for (let i = 0; i < 4000 && t < maxT; i++) {
      const gap = o.y + d.y * t - h(o.x + d.x * t, o.z + d.z * t);
      if (gap <= 0) {
        let a = prev, b = t;
        for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (o.y + d.y * m - h(o.x + d.x * m, o.z + d.z * m) > 0) a = m; else b = m; }
        return new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b);
      }
      prev = t; t += Math.max(minStep, gap * 0.3);
    }
    return null;
  }
  const viewOf = (L, dist, pitch) => {
    const dir = FWD.clone().multiplyScalar(-Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch));
    return { look: L.clone(), pos: L.clone().addScaledVector(dir, dist) };
  };

  // fat lines draped on a world's mesh, one object per colour and width
  function draped(world, lines, { color, px, lift = 0.05, maxStep = 1.0, opacity = 1 }) {
    const out = [];
    for (const l of lines) {
      let px0, pz0, py0;
      for (let i = 0; i < l.length; i += 2) {
        const x = l[i], z = -l[i + 1];
        if (i > 0) {
          const dx = x - px0, dz = z - pz0, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / maxStep));
          for (let k = 1; k <= n; k++) {
            const xx = px0 + dx * k / n, zz = pz0 + dz * k / n, yy = surf(world.hv, xx, zz) + lift;
            out.push(px0 + dx * (k - 1) / n, py0, pz0 + dz * (k - 1) / n, xx, yy, zz);
            py0 = yy;
          }
        } else py0 = surf(world.hv, x, z) + lift;
        px0 = x; pz0 = z;
      }
    }
    if (!out.length) return null;
    const g = new LineSegmentsGeometry(); g.setPositions(out);
    const m = new LineMaterial({ color, linewidth: px, worldUnits: false, transparent: opacity < 1, opacity, fog: true });
    m.alphaToCoverage = opacity >= 1;
    const obj = new LineSegments2(g, m);
    obj.frustumCulled = false;
    world.scene.add(obj); world.lineMats.push(m);
    return obj;
  }

  // ---------------- the West hub ----------------
  const cam = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.3, 30000);
  const cardFile = (d) => `day${String(d.day).padStart(2, "0")}`;
  const hub = solo ? null : buildHub({ cam, days, paper, heights: HV, relief: reliefTex, tiles: tilesReal(), surf: (x, z) => surf(HV, x, z),
    grid: { cols: gc, rows: gr, step, west: gx0, north: gz0 } });
  // Decoded off the main thread, so that a large print does not hold up the paper.
  async function print(path) {
    const response = await fetch(XB + path);
    if (!response.ok) throw new Error(path + " " + response.status);
    const map = new THREE.Texture(await createImageBitmap(await response.blob(), { imageOrientation: "flipY" }));
    return Object.assign(map, { flipY: false, needsUpdate: true, colorSpace: THREE.SRGBColorSpace, anisotropy: renderer.capabilities.getMaxAnisotropy() });
  }
  if (hub) for (const d of days) print(`assets/previews/${cardFile(d)}.webp`).then((map) => {
    d.preview = map;
    d.sheet.uniforms.uPrint.value ??= map;
  }).catch(() => console.warn(`Card preview unavailable for day ${d.day}`));
  // An open map shows its full-size print. The last few stay on the graphics card.
  const prints = [];
  function sharpPrint(d) {
    if (d.sharp) return;
    d.sharp = true;
    prints.push(d);
    print(`assets/cards/${cardFile(d)}.jpg`).then((map) => {
      renderer.initTexture(map);
      d.sheet.uniforms.uPrint.value = map;
      if (prints.length <= 3) return;
      const old = prints.splice(prints.findIndex((q) => q !== d && q !== flight?.d && q !== reading?.d), 1)[0], full = old.sheet.uniforms.uPrint.value;
      old.sheet.uniforms.uPrint.value = old.preview ?? null; old.sharp = false;
      if (full !== old.preview) full?.dispose();
    }).catch((e) => { d.sharp = false; prints.splice(prints.indexOf(d), 1); console.warn(e.message); });
  }
  const allPortals = [];   // the lenses
  let panelHoverDay = null, reading = null;   // reading: the map that stands open over the West
  if (hub) {
    hub.title = { kicker: 'The American West, mostly Utah', name: 'Thirty days, thirty maps', note: '' };
    hub.panel = () => reading ? '' : `<h4>Maps that open into 3D</h4>${LIVE.map((n) => { const d = days[n - 1]; return `<button type="button" class="row hub-live" data-day="${n}"><span class="sw"></span><span>${String(n).padStart(2, '0')} · ${d.title}</span></button>`; }).join('')}
      <div class="credit">Terrain: USGS 3DEP, 3x vertical · Water: Natural Earth · Made with Three.js</div>`;
    hub.bind = () => {
      for (const btn of $('panel').querySelectorAll('.hub-live')) {
        const n = Number(btn.dataset.day);
        const d = days[n - 1];
        btn.onpointerenter = btn.onfocus = () => {
          panelHoverDay = d;
          if (builders[n] && !worlds[n]) ensureWorld(n).catch(() => {});
        };
        btn.onpointerleave = btn.onblur = () => { if (panelHoverDay === d) panelHoverDay = null; };
        btn.onclick = () => { panelHoverDay = null; visit(n); };
      }
    };
    hub.leave = () => { panelHoverDay = null; };
  }

  // ---------------- Day 1: reservoirs as glass cylinders, volume = capacity, water = what was stored ----------------
  // The cylinders and their shadows are the ones in the full scene, /projects/western-reservoirs-3d/.
  async function reservoirs() {
    const [d01, { colorOf, radiusOf, seat, spread, vessels }] = await Promise.all([json(XB + 'assets/explore/day01.json'), import('/projects/western-reservoirs-3d/vessels.js')]);
    const w01 = makeWorld({ id: 1, sky: 'paper', hudTone: 'paper', labelTone: 'day', plaster: [1.72, 1.64, 1.48], fog: 0.00006, openSea: true, dof: false, shade: { value: null } });
    const res = d01.res.map((r) => ({ ...r, r: radiusOf(r.cap) })), n = res.length;
    const stand = spread(res);
    const glass = vessels(n, { sun: SUN.paper[0].toArray(), linear: true, area: [gx0, gz0, (gc - 1) * step, (gr - 1) * step] });
    const base = res.map((r, i) => seat((x, y) => surf(w01.hv, x, -y), stand[i].x, stand[i].y, r.r));
    w01.scene.add(glass.group);
    w01.beforeRender = (camera) => { glass.sort(camera); w01.shade.value = glass.shadows(renderer); };
    const months = d01.months.map((m) => new Date(m + '-15T00:00:00'));
    const monthNames = months.map((m) => m.toLocaleString('en-US', { month: 'long', year: 'numeric' }));
    let shown = -1;
    w01.setMonth = (f) => {
      if (Math.abs(f - shown) < 1e-4) return;
      shown = f;
      const i0 = Math.floor(f), i1 = Math.min(i0 + 1, months.length - 1), t = f - i0;
      for (let i = 0; i < n; i++) {
        // an observed month shows as itself; between months, interpolate only when both ends were observed
        const a = res[i].m[i0], b = res[i].m[i1];
        const val = t < 1e-6 ? a : t > 1 - 1e-6 ? b : (a == null || b == null ? null : a + (b - a) * t);
        glass.set(i, { x: stand[i].x, y: base[i], z: -stand[i].y, r: res[i].r, share: val == null ? null : val / res[i].cap, show: val == null ? 0.55 : 1 });
      }
      const k = Math.round(f);
      const mEl = $('d01-month'), cEl = $('d01-combined'), sl = $('d01-slider');
      if (mEl && mEl.textContent !== monthNames[k]) mEl.textContent = monthNames[k];
      const comb = d01.combined[k].toFixed(1) + '%';
      if (cEl && cEl.textContent !== comb) cEl.textContent = comb;
      if (sl && document.activeElement !== sl) sl.value = f;
    };
    let playing = 0;
    w01.enter = () => { playing = 0.001; w01.setMonth(0); };
    w01.update = (dt) => {
      if (playing > 0) { playing += dt; const f = Math.min(months.length - 1, Math.max(0, (playing - 0.8) / 0.9)); w01.setMonth(f); if (f >= months.length - 1) playing = 0; }
    };
    w01.stop = () => { playing = 0; };
    w01.setMonth(months.length - 1);
    w01.pick = (ray) => {
      const hit = glass.pick(ray.ray);
      if (!hit) return null;
      const r = res[hit.i], val = r.m[Math.round(shown)];
      return `<b>${r.n}</b><br>${val == null ? 'no record this month' : (100 * val / r.cap).toFixed(1) + '% full'} · capacity ${fmt(Math.round(r.cap))} acre-feet`;
    };
    w01.view = viewOf(look(-200, -30), 2560, 0.68);
    const ramp = [0, 0.25, 0.5, 0.75, 1].map((v) => `rgb(${colorOf(v).map((c) => Math.round(c * 255)).join(' ')}) ${v * 100}%`).join(', ');
    w01.panel = () => `<h4>${'Monthly mean storage'}</h4>
      <div class="row"><span class="big" id="d01-combined"></span><span>combined capacity stored<br>${d01.complete} complete records</span></div>
      <div class="row" style="justify-content:space-between"><span id="d01-month"></span><button id="d01-play">Play</button></div>
      <input id="d01-slider" type="range" min="0" max="${months.length - 1}" step="0.01" value="${months.length - 1}">
      <h4 style="margin-top:10px">Water: share of capacity stored</h4>
      <div style="height:10px;border-radius:5px;background:linear-gradient(90deg, ${ramp})"></div>
      <div class="row" style="justify-content:space-between"><span>Empty</span><span>Full</span></div>
      <div class="hint">The volume of each cylinder is a reservoir's capacity. Hover one for its numbers. Percentages are shares of listed capacity, not of a climate normal. <a href="/notes/western-reservoir-storage/#percentages">Why other sources differ</a>.</div>
      <div class="credit">Data: nine public reservoir providers, as pinned for the Western Water Dashboard figure (snapshot Oct 31, 2026). ${fmt(res.length)} reservoirs.</div>`;
    w01.bind = () => {
      $('d01-slider').oninput = (e) => { w01.stop(); w01.setMonth(+e.target.value); };
      $('d01-play').onclick = () => { playing = 0.001; };
      w01.setMonth(shown); shown = -1; w01.setMonth(+$('d01-slider').value);
    };
    return w01;
  }

  const worlds = {};
  const ctx = { THREE, EX, FWD, UP, RIGHT, SKIES, terrain, reliefTex, HV, renderer, days, picture, pictureLater, grid: { cols: gc, step },
    get normTex() { return normTex(); }, get realGeo() { return realGeo(); },
    makeWorld, surf, look, viewOf, draped, json, buffer, $, fmt, LineSegments2, LineSegmentsGeometry, LineMaterial, marchHeight,
    renderPanel: () => renderPanel() };
  // Each day's module code loads at the start (small); its world, often tens of megabytes, is built only when wanted:
  // hovering its map starts it, and the open sheet waits upright until it is ready.
  const builders = { 1: reservoirs, ...Object.fromEntries((await dayModules).filter(Boolean)) }, building = {};
  const dress = (n, w) => { const d = days[n - 1]; w.title = { num: String(d.day).padStart(2, '0'), kicker: d.theme, name: d.title }; w.day = d; };
  let running = false;   // the first frame is on screen
  function ensureWorld(n) {
    if (worlds[n]) return Promise.resolve(worlds[n]);
    if (!building[n]) {
      building[n] = builders[n](ctx).then((w) => {
        dress(n, w); worlds[n] = w;
        if (running) sharpen();
        return w;
      }).catch((e) => { console.warn(`day ${n} failed to build: ${e.message}`); building[n] = null; throw e; });
    }
    return building[n];
  }
  LIVE = Object.keys(builders).map(Number).sort((a, b) => a - b);
  if (hub) {
    for (const n of LIVE) { days[n - 1].live = true; days[n - 1].sheet.uniforms.uMark.value = 1; }
    hub.title.note = `The ${LIVE.length} maps with a red edge open into 3D; the others open to be read. Press a map, or pull it open with a drag.`;
  }

  // ---------------- camera, controls, rendering ----------------
  const controls = new OrbitControls(cam, renderer.domElement);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  // Opens another day at the place where a stream comes in. From a page of its own that is a new page, so the place waits
  // in the tab until the explorer reads it.
  const ARRIVAL = "explorer-arrival";
  ctx.followStream = (n, point) => {
    if (!solo) return openDay(n, (world) => world.arriveFromStream(point));
    try { sessionStorage.setItem(ARRIVAL, JSON.stringify({ day: n, point })); } catch { /* the day then opens without its marker */ }
    location.assign(`${XB}?day=${n}`);
  };
  function arrival(n) {
    try {
      const a = JSON.parse(sessionStorage.getItem(ARRIVAL));
      sessionStorage.removeItem(ARRIVAL);
      return a?.day === n ? (world) => world.arriveFromStream?.(a.point) : undefined;
    } catch { return undefined; }
  }
  ctx.flyTo = flyTo;
  ctx.showLens = () => { if (!lensOn) toggleLens(); };
  ctx.reducedMotion = reducedMotion;
  ctx.controls = controls;   // modules that drive the camera (Day 14's walk) hand it back through this
  controls.enableDamping = !reducedMotion.matches;
  reducedMotion.addEventListener("change", () => flushControls());
  controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 3; controls.maxDistance = 4000; controls.zoomSpeed = 1.2;
  let active = hub;
  const setPose = (v) => { cam.position.copy(v.pos); controls.target.copy(v.look); cam.lookAt(v.look); };
  if (hub) setPose(hub.view);

  const fullQuad = new THREE.PlaneGeometry(2, 2);
  const bloomPreMat = new THREE.ShaderMaterial({ vertexShader: FULL_VS, fragmentShader: BLOOM_PRE_FS,
    uniforms: { tex: { value: rtMain.texture }, threshold: { value: 0.88 } }, depthTest: false, depthWrite: false });
  const bloomPreScene = new THREE.Scene(); { const m = new THREE.Mesh(fullQuad, bloomPreMat); m.frustumCulled = false; bloomPreScene.add(m); }
  const bloomBlurMat = new THREE.ShaderMaterial({ vertexShader: FULL_VS, fragmentShader: BLOOM_BLUR_FS,
    uniforms: { tex: { value: rtBloomA.texture }, dir: { value: new THREE.Vector2(1, 0) } }, depthTest: false, depthWrite: false });
  const bloomBlurScene = new THREE.Scene(); { const m = new THREE.Mesh(fullQuad, bloomBlurMat); m.frustumCulled = false; bloomBlurScene.add(m); }
  const dofMat = new THREE.ShaderMaterial({ vertexShader: FULL_VS, fragmentShader: DOF_FS,
    uniforms: { tex: { value: rtMain.texture }, depthTex: { value: rtMain.depthTexture }, near: { value: 0.3 }, far: { value: 30000 },
      focus: { value: 100 }, aperture: { value: 1.5 }, maxCoc: { value: 8 }, blades: { value: 6 }, bladeTurn: { value: 0.26 },
      texel: { value: new THREE.Vector2(1, 1) } }, depthTest: false, depthWrite: false });
  const dofScene = new THREE.Scene(); { const m = new THREE.Mesh(fullQuad, dofMat); m.frustumCulled = false; dofScene.add(m); }
  const postMat = new THREE.ShaderMaterial({ vertexShader: FULL_VS,
    fragmentShader: POST_FS, uniforms: { tex: { value: rtMain.texture }, bloomTex: { value: rtBloomA.texture },
      dofTex: { value: rtDof.texture }, dofMix: { value: 0 }, sheetTex: { value: null }, sheetOn: { value: 0 },
      bloomStrength: { value: 0.34 } }, depthTest: false, depthWrite: false });
  const post = new THREE.Mesh(fullQuad, postMat); post.frustumCulled = false;
  const postScene = new THREE.Scene(); postScene.add(post);
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pcam = new THREE.PerspectiveCamera();
  let rtSheet = null;   // the paper's own frame, made when a map first opens

  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));   // again, in case the window moved to another screen
    renderer.setSize(innerWidth, innerHeight);
    renderer.getDrawingBufferSize(size);
    rtMain.setSize(size.x, size.y);
    rtPortal.setSize(Math.ceil(size.x * 0.7), Math.ceil(size.y * 0.7));
    const bw = Math.max(1, Math.ceil(size.x * 0.25)), bh = Math.max(1, Math.ceil(size.y * 0.25));
    rtBloomA.setSize(bw, bh); rtBloomB.setSize(bw, bh);
    const dw = Math.max(1, Math.ceil(size.x / 2)), dh = Math.max(1, Math.ceil(size.y / 2));
    rtDof.setSize(dw, dh);
    dofMat.uniforms.texel.value.set(1 / dw, 1 / dh);
    // the widest blur, in half-resolution pixels: about 1.2% of the view height
    dofMat.uniforms.maxCoc.value = THREE.MathUtils.clamp(dh * 0.012, 3, 12);
    rtSheet?.setSize(size.x, size.y);
    cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  }
  addEventListener('resize', () => { resize(); if (reading && !flight) { setPose(hub.pose(reading)); flushControls(); } }); resize();
  // the top bar wraps to several rows on a phone; the title sits under whatever height it takes
  new ResizeObserver(() => document.documentElement.style.setProperty('--toph', Math.ceil($('top').getBoundingClientRect().bottom) + 'px')).observe($('top'));

  // The lens: C is the lens's own frame (viewer in front looks down its -z); A is where that frame lands in
  // the target world, and k scales distances through it. A camera pose relative to C maps to the same pose relative to A.
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
  function mapPose(portal, pos, quat, outPos, outQuat) {
    _m.compose(portal.mesh.position, portal.mesh.quaternion, _s.set(1, 1, 1)).invert();
    _p.copy(pos).applyMatrix4(_m).multiplyScalar(portal.k);
    _q.copy(portal.mesh.quaternion).invert().multiply(quat);
    outPos.copy(_p).applyQuaternion(portal.A.q).add(portal.A.p);
    outQuat.copy(portal.A.q).multiply(_q);
  }
  // Only the last few worlds keep their buffers and textures on the graphics card. Three.js sends the others again
  // from memory when they are next drawn.
  const KEEP = 4, onCard = [];
  function release(w) {
    const drop = (x) => { if (x && !shared.has(x) && !x.isRenderTargetTexture) x.dispose(); };
    w.scene.traverse((o) => {
      drop(o.geometry);
      if (o.isInstancedMesh) o.dispose();
      for (const m of [o.material ?? []].flat()) {
        for (const v of [...Object.values(m), ...Object.values(m.uniforms ?? {}).map((u) => u?.value)].flat()) if (v?.isTexture) drop(v);
      }
    });
  }
  function drawn(w) {
    if (w === hub || onCard[0] === w) return;
    const i = onCard.indexOf(w);
    if (i >= 0) onCard.splice(i, 1);
    onCard.unshift(w);
    if (onCard.length > KEEP) release(onCard.splice(onCard.findLastIndex((v) => v !== active), 1)[0]);
  }

  // Fat-line widths are given in CSS pixels, so their resolution is the target's size in CSS pixels.
  // (Fat lines need no resolution from here: LineSegments2.onBeforeRender sets it to the canvas size on every draw.)
  function renderWorld(w, camera, target, wpx, hpx) {
    // The near plane follows the orbit distance (depth precision is spent near the eye), never past a lens
    // held in front of it.
    const minNear = w.near ?? 0.3, far = w.far ?? 30000;
    let near = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) * 0.004, minNear, minNear * 40);
    for (const p of allPortals) if (p.world === w && extent(p.hole) > 0.004 && p.lens) near = Math.min(near, camera.position.distanceTo(p.mesh.position) * 0.3);
    near = Math.max(near, minNear);
    if (Math.abs(camera.near - near) > near * 0.02 || camera.far !== far) { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); }
    drawn(w);
    if (w.beforeRender) w.beforeRender(camera, renderer, wpx, hpx);
    w.sky.position.copy(camera.position);
    renderer.setRenderTarget(target);
    renderer.render(w.scene, camera);
  }
  // The view through the lens: the camera carried through, its near plane bent onto the exit's face so nothing between
  // it and the exit gets in the way (an oblique clip).
  const _fw = new THREE.Vector3();
  function renderPortalView(p) {
    mapPose(p, cam.position, cam.quaternion, pcam.position, pcam.quaternion);
    const w = p.target;
    pcam.fov = cam.fov; pcam.aspect = cam.aspect; pcam.near = w.near ?? 0.3; pcam.far = w.far ?? 30000;
    pcam.updateProjectionMatrix();
    oblique(pcam, _fw.set(0, 0, -1).applyQuaternion(p.A.q), p.A.p);
    for (const q of allPortals) { q.mat.uniforms.view.value = dummy; q.mat.uniforms.linked.value = 0; }
    drawn(w);
    if (w.beforeRender) w.beforeRender(pcam, renderer, rtPortal.width, rtPortal.height);
    w.sky.position.copy(pcam.position);
    renderer.setRenderTarget(rtPortal);
    renderer.render(w.scene, pcam);
    p.mat.uniforms.view.value = rtPortal.texture;
    p.mat.uniforms.linked.value = 1;
  }

  // ---------------- maps that open and fold ----------------
  // A passage is one map opening or folding, with t from 0 (folded) to 1 (in its world). Its stage is the table it lies
  // on: the West, or a bare table laid over the day you leave. The camera moves over the stage. From MEET on, the world of
  // the map is drawn behind the paper from the same place, at the map's scale, and shows as the paper gives way.
  const SECONDS = 4.2;
  const passage = () => flight && !flight.simple && !flight.intro ? flight : null;
  const spin = (v, a) => v.applyAxisAngle(UP, a);
  const toWorld = (p, v) => spin(v.clone().sub(p.floor), p.link.yaw).multiplyScalar(p.link.k).add(p.link.at);
  const toStage = (p, v) => spin(v.clone().sub(p.link.at).divideScalar(p.link.k), -p.link.yaw).add(p.floor);

  function makePassage(d, stage, extra) {
    hub.putBack(d);
    d.sheet.detail(4);
    const p = { d, stage, spot: d.anchor.clone(), turn: d.turn, size: d.size, open: OPEN / Math.max(1, d.cardAspect), peek: d.peek, t: 0, goal: 1, pace: 1, eye: 500, ...extra };
    p.floor = p.spot.clone().setY(0);
    p.done = new Promise((resolve) => { p.finish = resolve; });
    stage.scene.add(d.sheet.mesh);
    sharpPrint(d);
    return p;
  }
  // Where each posted map lies on its world, fitted by hand from places marked on both: the height of the whole sheet in
  // the world's units, its turn in radians, and the x and z under its middle. Most agree to 1% of the sheet, and Day 25,
  // which is drawn in perspective, to 6%.
  const PRINTS = {
    1: [2953, -0.064, 168.2, -133.5], 5: [13.1, -0.349, 9.699, -12.08], 8: [199.4, -0.008, -44.46, -101.1], 10: [3652, 0.002, 322.2, 259.2],
    4: [991.7, 0.01, -191, 60.77], 13: [990.5, 0.012, 36.38, 64.73], 20: [1219, 0.044, 68.97, 342.5], 22: [945.3, 0.007, -73.64, 220.3], 24: [852.8, 0.011, 142.8, 69.56],
    25: [19.63, 0.033, 0.108, -5.484], 26: [23.55, 0.029, 0.035, -0.506], 28: [75.11, 0.003, -8.161, 2.572],
  };
  // Where a world lies under its map. Day 27 gives its own fit, with the land that rises from the paper. A map that does
  // not show its scene from above goes with its middle to the middle of the first view.
  function link(p, world, view) {
    p.exact = world.sheet;
    const fit = PRINTS[p.d.day];
    if (p.exact) p.link = { yaw: 0, k: p.exact.high / p.open, at: p.exact.at };
    else if (fit) p.link = { yaw: fit[1], k: fit[0] / p.open, at: new THREE.Vector3(fit[2], Math.max(0, world.view.look.y), fit[3]) };
    else {
      const out = view.pos.clone().sub(view.look), above = hub.above(p);
      p.link = { yaw: Math.atan2(out.x, out.z) + 0.1, k: out.length() * 1.5 / above.pos.distanceTo(above.look), at: view.look.clone() };
    }
    p.target = world;
  }
  const seen = (p, view) => ({ pos: toStage(p, view.pos), look: toStage(p, view.look) });

  function begin(p) {
    active.stop?.();
    flight = p;
    controls.enabled = false;
    hover = hoverGate = null;
    $("tip").style.display = "none";
    $("experience").classList.add("moving");
    return p.done;
  }
  // The world of the map is built while the paper opens. If it cannot be built, the map stays open to be read.
  function fetchWorld(p, prepare) {
    if (!worlds[p.d.day]) $("where").textContent = `Opening day ${p.d.day}…`;
    ensureWorld(p.d.day).then(async (world) => {
      const view = prepare?.(world) ?? world.view;
      await warm(world);
      link(p, world, view);
      p.view = view;
      p.end = seen(p, view);
    }).catch((e) => {
      console.warn(e);
      p.failed = true;
      if (p.stage !== hub) p.goal = 0;
    });
  }
  // Builds a world's shaders before it is needed, so that it does not hold up the paper.
  async function warm(world) {
    if (world.warm || world === active) return;
    renderer.setRenderTarget(rtMain);
    const ready = renderer.compileAsync(world.scene, cam);
    renderer.setRenderTarget(null);
    await ready;
    world.warm = true;
  }

  // Opens a day from wherever the camera is.
  async function visit(n) {
    const d = days[n - 1];
    if (!d || flight && !flight.intro || active.day === d || reading?.d === d) return;
    const early = !!flight;   // the West was still unfolding
    if (early) hub.skipIntro(), flight = null;
    if (active !== hub) {
      if (d.live) return openDay(n);
      await home(d.shot);
    } else if (reading) await foldUp();
    if (active === hub && !flight && !reading) return unfold(d, early);
  }
  function unfold(d, early) {
    const p = makePassage(d, hub, { early, peek: d.peek, home: hub, goal: d.live ? 1 : UPRIGHT, start: { pos: cam.position.clone(), look: controls.target.clone() } });
    if (d.live) fetchWorld(p);
    return begin(p);
  }
  // From one day to the next: its map opens on a table laid over the day you leave. A map that stands in the scene opens
  // from where it stands.
  function openDay(n, prepare, gate) {
    if (solo || flight || active === hub) return;
    const d = days[n - 1], size = gate ? d.size : 0, p = makePassage(d, hub.desk, { gate, size, turn: 0, peek: gate?.peek ?? 0, spot: new THREE.Vector3(), home: active });
    p.left = { pos: cam.position.clone(), look: controls.target.clone() };
    if (gate) {
      const k = size / gate.size, foot = gate.sheet.mesh.position, yaw = -gate.sheet.mesh.rotation.y;
      const near = (v) => spin(v.clone().sub(foot).multiplyScalar(k), yaw);
      p.start = { pos: near(cam.position), look: near(controls.target) };
      if (p.start.pos.distanceTo(p.start.look) < 30) p.start.look = p.start.pos.clone().add(p.start.look.sub(p.start.pos).setLength(30));
    } else p.start = from(new THREE.Vector3(0, p.open * 0.4, 0), 0, 0.3, 330);
    fetchWorld(p, prepare);
    return begin(p);
  }
  // Back to the West: the world folds up into its map.
  function home(view) {
    if (flight || active === hub) return Promise.resolve();
    const p = makePassage(active.day, hub, { home: hub, t: 1, goal: 0, peek: 0, start: view, crossed: true });
    p.view = { pos: cam.position.clone(), look: controls.target.clone() };
    link(p, active, active.view);
    p.end = seen(p, p.view);
    return begin(p);
  }
  function foldUp() {
    const p = reading;
    if (!p || flight) return Promise.resolve();
    reading = null;
    p.goal = 0;
    p.done = new Promise((resolve) => { p.finish = resolve; });
    // the camera leaves from where the reader moved it
    const now = { pos: cam.position.clone(), look: controls.target.clone() }, u = p.t;
    p.leave = (v) => blend(v, now, ease(p.t / u));
    return begin(p);
  }

  // Drop any momentum the orbit controls kept from before a flight, so taking control back doesn't lurch.
  function flushControls() { controls.enableDamping = false; controls.update(); controls.enableDamping = !reducedMotion.matches; }

  function passageStep(dt) {
    const p = flight, limit = p.end ? 1 : UPRIGHT;
    if (!p.pulling) {
      const by = reducedMotion.matches ? 1 : dt / SECONDS * p.pace * (p.goal ? 1 : 1.5);
      p.t = p.goal > p.t ? Math.max(p.t, Math.min(p.goal, limit, p.t + by)) : Math.max(p.goal, p.t - by);
    }
    const crossed = !!p.end && p.t >= MEET;
    if (crossed !== !!p.crossed) {
      p.crossed = crossed;
      active.stop?.();
      active.leave?.();
      active = crossed ? p.target : p.home;
      if (p.stage === hub || crossed) { showHud(active); active.enter?.(); }
    }
    const v = p.leave ? p.leave(hub.pose(p)) : hub.pose(p);
    p.eye = v.pos.distanceTo(v.look);
    pcam.position.copy(v.pos); pcam.lookAt(v.look);
    if (crossed) setPose({ pos: toWorld(p, v.pos), look: toWorld(p, v.look) });
    else if (p.stage === hub) setPose(v);
    else setPose(p.left);
    if (p.pulling) return;
    if (p.t === p.goal || p.failed && p.stage === hub && p.t === UPRIGHT) settle(p);
  }
  function settle(p) {
    flight = null;
    $("experience").classList.remove("moving");
    if (p.t === 1) setPose(p.view);
    if (p.t === UPRIGHT) { reading = p; p.leave = null; }
    else hub.putBack(p.d);
    showHud(active);
    if (p.failed && (reading === p || p.stage !== hub)) $("where").textContent = `Day ${p.d.day} could not be opened`;
    controls.enabled = true;
    flushControls();
    if (p.early && p.stage === hub) {   // the camera set out from the middle of the opening
      p.early = false;
      if (p.t === 0) flyTo(hub.view);
      else p.start = hub.view;
    }
    if (document.activeElement === document.body) $("scene-name").focus({ preventScroll: true });   // the button that opened it may be gone
    p.finish();
  }
  function introStep(dt) {
    const v = hub.introStep(dt);
    if (v) return setPose(v);
    flight = null;
    setPose(hub.view);
    controls.enabled = true;
    flushControls();
  }
  // The paper and its table, drawn apart from the world behind them.
  function renderSheet(p) {
    const on = !!p && flight === p && (p.crossed || p.stage !== hub);
    postMat.uniforms.sheetOn.value = on ? 1 : 0;
    if (!on) return;
    rtSheet ??= new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    postMat.uniforms.sheetTex.value = rtSheet.texture;
    pcam.fov = cam.fov; pcam.aspect = cam.aspect; pcam.near = Math.max(1, p.eye * 0.02); pcam.far = 9000;
    pcam.updateProjectionMatrix();
    if (p.stage !== hub) hub.shade(p.stage, p, null, p.eye);
    const { scene } = p.stage;
    scene.background = null;
    renderer.setClearColor(PAPER, p.around);
    renderer.setRenderTarget(rtSheet);
    renderer.render(scene, pcam);
    renderer.setClearColor(0x000000, 0);
    scene.background = PAPER;
  }

  // Pull a map open by hand: let go early and it folds back.
  if (hub) {
    const canvas = renderer.domElement;
    let press = null;
    canvas.addEventListener("pointerdown", (e) => {
      if (flight?.intro) { hub.skipIntro(); return; }
      if (passage()) { flight.pace = 2.5; return; }   // a press hurries the paper
      if (active !== hub || reading || flight || e.button || press) return;
      ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), cam);
      const d = ray.intersectObjects(hub.cards, false)[0]?.object.userData.day;
      if (!d) return;
      press = { d, id: e.pointerId, x: e.clientX, y: e.clientY, p: null };
      controls.enabled = false;
      if (e.isTrusted) canvas.setPointerCapture(e.pointerId);   // the release counts wherever it happens
    }, { capture: true });
    canvas.addEventListener("pointermove", (e) => {
      if (!press || e.pointerId !== press.id) return;
      if (flight && flight !== press.p) { press = null; return; }   // another map is opening
      const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (!press.p && far > 8) { unfold(press.d); press.p = flight; press.p.pulling = true; }
      if (press.p) press.p.t = Math.min(UPRIGHT, far / Math.min(innerWidth, innerHeight) * 0.75);
    });
    const release = (e) => {
      if (!press || e.pointerId !== press.id) return;
      const { p } = press;
      press = null;
      if (!p) { controls.enabled = !flight; return; }
      p.pulling = false;
      if (p.t < 0.12 || e.type !== "pointerup") p.goal = 0;
    };
    addEventListener("pointerup", release, { capture: true });
    addEventListener("pointercancel", release, { capture: true });
    addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]") || tours?.running()) return;
      if (flight?.intro) hub.skipIntro();
      else if (reading) foldUp();
      else if (passage()?.goal && !flight.crossed) flight.goal = 0;
    });
  }
  function flyTo(view, T = 1.6) {
    if (flight) return;
    active.stop?.();
    if (reducedMotion.matches) {
      flushControls();
      setPose(view);
      return;
    }
    const from = { pos: cam.position.clone(), look: controls.target.clone() };
    flight = { simple: true, t: 0, T, from, view };
    controls.enabled = false;
  }
  function simpleStep(dt) {
    const f = flight; f.t += dt;
    const u = easeIO(clamp01(f.t / f.T));
    cam.position.copy(f.from.pos).lerp(f.view.pos, u);
    controls.target.copy(f.from.look).lerp(f.view.look, u);
    cam.lookAt(controls.target);
    if (u >= 1) { flight = null; controls.enabled = true; flushControls(); }
  }
  // A grab or a scroll during an Overview or Reset glide takes the camera back at once.
  for (const ev of ['pointerdown', 'wheel']) renderer.domElement.addEventListener(ev, () => {
    if (flight?.simple) { flight = null; controls.enabled = true; }
  }, { capture: true });

  // ---------------- HUD ----------------
  const nav = $('nav');
  function renderPanel() {
    const panel = $("panel");
    const focusId = panel.contains(document.activeElement) ? document.activeElement.id : "";
    const full = active.day?.full;
    panel.innerHTML = (active.panel?.() ?? "") + (full && !solo ? `<a class="full-scene" href="${full}">Open the full scene</a>` : "");
    active.bind?.();
    if (focusId) $(focusId)?.focus({ preventScroll: true });
  }
  function showNote(day) {
    const note = document.querySelector(".scene-note");
    note.href = day ? day.note : "/projects/#challenge-maps";
    note.textContent = day ? "Read the note" : "Map notes";
    const url = new URL(location.href);
    if (day) url.searchParams.set("day", day.day);
    else url.searchParams.delete("day");
    if (url.href !== location.href) history.replaceState(history.state, "", url);
  }

  function showHud(w) {
    const focused = document.activeElement;
    const restoreFocus = nav.contains(focused) || $("panel").contains(focused);
    controls.minDistance = w.minDist ?? 3; controls.maxDistance = w.maxDist ?? 4000;
    const t = reading && w === hub ? { num: String(reading.d.day).padStart(2, '0'), kicker: reading.d.theme, name: reading.d.title } : solo ? { kicker: `30 Day Map Challenge 2026 · Day ${w.day.day}`, name: w.title.name } : w.title;
    $('title').innerHTML = (t.num ? `<div class="num">${t.num}</div>` : '') + `<div class="theme">${t.kicker}</div><div class="name" id="scene-name" role="heading" aria-level="1" tabindex="-1">${t.name}</div>` + (t.note ? `<div class="note">${t.note}</div>` : '');
    renderPanel();
    $('labels').innerHTML = '';
    $('labels').className = 'hud ' + (w.labelTone ?? '');
    $('experience').classList.toggle('paper-hud', w.hudTone === 'paper');
    $('experience').classList.toggle('west', w === hub);
    for (const l of w.labels) { l.el = document.createElement('div'); l.el.className = 'label'; l.el.textContent = l.text; $('labels').appendChild(l.el); l._show = l._x = undefined; }
    nav.innerHTML = '';
    const btn = (txt, fn, dis) => { const b = document.createElement('button'); b.textContent = txt; b.onclick = fn; b.disabled = !!dis; nav.appendChild(b); };
    if (solo) btn('Reset view', () => flyTo(w.view, 1.2));
    else if (w !== hub) {
      btn('← The West', () => home(w.day.shot));
      const i = LIVE.indexOf(w.day.day), nx = LIVE[(i + 1) % LIVE.length];
      btn(`Day ${nx} →`, () => openDay(nx));
      btn('Reset view', () => flyTo(w.view, 1.2));
    } else if (reading) {
      btn("Fold it up", () => foldUp());
    } else {
      btn("Overview", () => {
        if (flight) return;
        showNote(null);
        flyTo(hub.view, 1.6);
      });
    }
    dofBtn = null;
    if (w.dof !== false && !reading) {
      btn('Depth of field (F)', () => setDof(!dofOn));
      dofBtn = nav.lastChild;
      dofBtn.title = 'Blur what is nearer or farther than the point the camera looks at';
      showDof();
    }
    lensBtn = null;
    if (w.lens) {
      if (w.lensDefault && !w.lensSeen) { lensOn = true; w.lensSeen = true; }
      btn(lensOn ? 'Lens off (L)' : 'Lens on (L)', toggleLens);
      lensBtn = nav.lastChild;
    }
    if (solo) return;
    showNote(w.day ?? (w === hub ? reading?.d : null));
    const idx = document.createElement('button');
    idx.id = "index-trigger";
    idx.setAttribute("aria-haspopup", "dialog");
    idx.textContent = '30 days (D)'; idx.title = 'Every posted map, and a way to open each';
    idx.onclick = openIndex;
    nav.prepend(idx);
    if (tours?.list?.length) {
      const ts = document.createElement('select');
      ts.title = 'Guided tours (T pauses or resumes, Esc stops)';
      ts.innerHTML = `<option value="">${tours.running() ? 'Tour: running' : 'Tours'}</option>` + tours.list.map((t) => `<option value="${t.id}" title="${t.blurb ?? ''}">${t.name}</option>`).join('');
      ts.onchange = () => { const id = ts.value; ts.value = ''; if (id) { if (tours.running()) tours.stop(); tours.start(id); } };
      nav.prepend(ts);
    }
    $('where').textContent = w !== hub ? `Inside day ${w.day.day}` : reading ? `Reading day ${reading.d.day}` : 'The West, on paper';
    if (restoreFocus) $("scene-name").focus({ preventScroll: true });
  }

  // ---------------- guided tours (web/tour.js), driven through a small api; absent file, no tours ----------------
  const inputFns = [];
  for (const ev of ['pointerdown', 'wheel']) renderer.domElement.addEventListener(ev, (e) => { if (e.isTrusted) inputFns.forEach((f) => f(e)); });
  addEventListener("keydown", (e) => {
    if (e.isTrusted && !document.querySelector("dialog[open]")) inputFns.forEach((f) => f(e));
  });
  let tours = null;
  if (!solo) try {
    const mod = await tourModule;
    if (mod instanceof Error) throw mod;
    const create = mod.createTours ?? mod.default;
    tours = create({
      THREE, days, hub, ensureWorld, visit, returnWest: home, flyTo,
      active: () => active, flying: () => !!flight,
      caption: (html) => { const c = $('caption'); if (html) { c.innerHTML = html; c.classList.add('on'); } else { c.classList.remove('on'); c.innerHTML = ''; } },
      onUserInput: (fn) => { inputFns.push(fn); return () => { const i = inputFns.indexOf(fn); if (i >= 0) inputFns.splice(i, 1); }; },
    });
  } catch (e) { if (!/Failed to fetch|Importing a module script failed/.test(e.message)) console.warn('tours not loaded:', e.message); }

  // ---------------- the index: all 30 posted maps, each to read full size or to go to ----------------
  let openIndex;
  if (!solo) {
    const indexEl = $('index'), lightbox = $('lightbox');
    $('index-grid').innerHTML = days.map((d) => `<div class="item">
        <button class="img" data-read="${d.day}" aria-label="Read the Day ${d.day} map full size"><img loading="lazy" src="${XB}assets/previews/${cardFile(d)}.webp" alt=""></button>
        <button class="meta" data-go="${d.day}">${LIVE.includes(d.day) ? '<span class="live">LIVE</span>' : ''}<span class="d">Day ${d.day} · ${d.theme}</span><br>${d.title}
          <span class="go">${LIVE.includes(d.day) ? 'Open it in 3D' : 'Unfold it'}${d.offmap ? ` · ${d.offmap}` : ''}</span></button>
        <a class="day-note" href="${d.note}">Read the Day ${d.day} note</a>
        ${d.followUp ? `<a class="day-note" href="${d.followUp}">Read part two</a>` : ""}</div>`).join('');
    let indexInvoker;
    openIndex = () => {
      if (flight && !flight.intro || indexEl.open) return;
      indexInvoker = document.activeElement;
      indexEl.showModal();
    };
    $("index-close").onclick = () => indexEl.close();
    indexEl.addEventListener("close", () => {
      const invoker = indexInvoker instanceof HTMLElement && indexInvoker !== document.body && indexInvoker.isConnected
        ? indexInvoker : $("index-trigger");
      invoker?.focus({ preventScroll: true });
    });
    indexEl.addEventListener("click", (e) => {
      const read = e.target.closest("[data-read]"), goTo = e.target.closest("[data-go]");
      if (read) {
        const d = days[Number(read.dataset.read) - 1];
        const src = XB + `assets/cards/${cardFile(d)}.jpg`;
        const img = document.createElement("img");
        img.alt = `Day ${d.day}: ${d.title}`;
        img.src = src;
        $("posted-map").replaceChildren(img);
        $("map-note").href = d.note;
        $("full-map").href = src;
        lightbox.showModal();
        return;
      }
      if (!goTo) return;
      indexEl.close();
      visit(Number(goTo.dataset.go));
    });
    $("lightbox-close").onclick = () => lightbox.close();
    addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.("input,select,textarea")) return;
      if (e.key.toLowerCase() === "d" && !indexEl.open) {
        e.preventDefault();
        openIndex();
      }
    });
  }

  // ---------------- picking ----------------
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(9, 9);
  let hover = null, lastMove = { x: 0, y: 0 }, pointerInside = false;
  renderer.domElement.addEventListener("pointerleave", () => { pointerInside = false; });
  renderer.domElement.addEventListener('pointermove', (e) => {
    pointerInside = true;
    mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    lastMove = { x: e.clientX, y: e.clientY };
  });
  let pickedAt = '', lastTip = null, held = false;
  renderer.domElement.addEventListener('pointerdown', () => { held = true; });
  addEventListener('pointerup', () => { held = false; pickedAt = ''; });
  function pick() {
    const tip = $('tip');
    if (!pointerInside) {
      hover = null;
      hoverGate = null;
      if (lastTip !== null) tip.style.display = "none";
      lastTip = null;
      pickedAt = "";
      return;
    }
    if (flight || held) {   // nothing to point at while flying or dragging the view
      if (flight) hover = null;
      if (lastTip !== null) { tip.style.display = 'none'; lastTip = null; }
      pickedAt = ''; return;
    }
    // the hover answer changes when the pointer, the eye or the day's own data (pickRev) does
    const key = `${mouse.x},${mouse.y},${cam.position.x.toFixed(3)},${cam.position.y.toFixed(3)},${cam.position.z.toFixed(3)},${active.id},${active.pickRev ?? 0}`;
    if (key === pickedAt) return;   // nothing moved: keep the last answer (a raycast over a big mesh is not free)
    pickedAt = key;
    ray.setFromCamera(mouse, cam);
    let html = null;
    if (active === hub && reading) hover = null;
    else if (active === hub) {
      hoverGate = null;
      const hit = ray.intersectObjects(hub.cards, false)[0];
      hover = hit ? hit.object.userData.day : null;
      if (hover && builders[hover.day] && !worlds[hover.day]) ensureWorld(hover.day).catch(() => {});   // start building on intent
      if (hover) html = `<b>Day ${hover.day} · ${hover.theme}</b><br>${hover.title}${LIVE.includes(hover.day) ? `<br><span class="opens">${worlds[hover.day] ? 'Press to open it in 3D' : 'Loading… press to open it in 3D'}</span>` : '<br><span class="opens">Press to unfold and read it</span>'}`;
    } else {
      const g = gateAt(ray);
      hoverGate = g;
      if (g) {
        if (!worlds[g.to]) ensureWorld(g.to).catch(() => {});
        const d = days[g.to - 1];
        html = `<b>${g.gate.label ?? `Day ${d.day}`}</b><br>Unfold Day ${d.day} · ${d.title}`;
      } else if (active.pick) html = active.pick(ray);
    }
    renderer.domElement.style.cursor = hover || hoverGate ? 'pointer' : 'default';
    if (html) {
      if (html !== lastTip) tip.innerHTML = html;
      tip.style.display = 'block';
      const tx = Math.min(lastMove.x + 14, Math.max(12, innerWidth - tip.offsetWidth - 12));
      const ty = Math.min(lastMove.y + 14, Math.max(12, innerHeight - tip.offsetHeight - 12));
      tip.style.left = tx + 'px'; tip.style.top = ty + 'px';
    } else if (lastTip !== null) tip.style.display = 'none';
    lastTip = html;
  }
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  addEventListener('pointercancel', () => { downAt = null; held = false; pickedAt = ''; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    const tap = downAt && e.pointerId === downAt.id && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) <= 5;
    downAt = null;
    if (!tap || flight) return;
    // aim at where the tap landed, not at whatever the last hover found (a first tap on touch has no hover)
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), cam);
    if (active !== hub) { const g = gateAt(ray); if (g) goGate(g); return; }
    if (reading) return;
    const d = ray.intersectObjects(hub.cards, false)[0]?.object.userData.day;
    if (d) visit(d.day);
  });

  // ---------------- depth of field: focus follows the orbit target and eases to it; F or the button turns it off ----------------
  let dofOn = true, dofBtn = null, dofMix = 0, dofFocus = 0, dofSlow = 0, dofWorld = null;
  try { dofOn = localStorage.getItem('xb-dof') !== '0'; } catch { /* storage blocked: keep the default */ }
  function showDof() {
    if (!dofBtn) return;
    dofBtn.setAttribute('aria-pressed', String(dofOn));
    dofBtn.classList.toggle('on', dofOn);
  }
  function setDof(on, remember = true) {
    dofOn = on; dofSlow = 0;
    showDof();
    if (remember) try { localStorage.setItem('xb-dof', on ? '1' : '0'); } catch { /* storage blocked */ }
  }
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input,select,textarea,dialog')) return;
    if (e.key.toLowerCase() === 'f' && active.dof !== false) setDof(!dofOn);
  });
  function renderDof(dt) {
    // off while a map opens, folds or is read; camera moves keep it
    const goal = dofOn && active.dof !== false && !(flight && !flight.simple) && !reading ? 1 : 0;
    dofMix += (goal - dofMix) * (1 - Math.exp(-dt * 6));
    if (goal === 0 && dofMix < 0.002) dofMix = 0;
    postMat.uniforms.dofMix.value = dofMix;
    if (dofMix === 0) return;
    // a frame rate that stays low turns the blur off, for this visit only
    dofSlow = dt > 1 / 28 ? dofSlow + dt : Math.max(0, dofSlow - dt * 0.5);
    if (dofSlow > 4) {
      setDof(false, false);
      $('where').textContent = 'Depth of field is off, to keep the frame rate';
    }
    // over the West, a map under the pointer pulls focus to itself
    const card = active === hub && !flight ? (hover ?? panelHoverDay) : null;
    const look = flight?.simple ? flight.view.look : card?.hit ? card.hit.position : controls.target;
    const want = Math.max(cam.position.distanceTo(look), cam.near * 4);
    if (dofWorld !== active) { dofWorld = active; dofFocus = 0; }   // worlds differ in scale by thousands: start each in focus
    dofFocus = dofFocus > 0 ? dofFocus * Math.pow(want / dofFocus, 1 - Math.exp(-dt * 5)) : want;
    const u = dofMat.uniforms;
    u.focus.value = dofFocus; u.near.value = cam.near; u.far.value = cam.far;
    renderer.setRenderTarget(rtDof);
    renderer.render(dofScene, postCam);
  }

  // ---------------- the lens: an opening carried in front of you, onto a world laid over this one, so it shows the same
  // ground from the same eye in another way. It hangs a little below the view.
  let lensOn = false, lensBtn = null;
  const lenses = new Map();
  function toggleLens() { lensOn = !lensOn; if (lensBtn) lensBtn.textContent = lensOn ? 'Lens off (L)' : 'Lens on (L)'; }
  addEventListener('keydown', (e) => {
    if (!active.lens || e.target.closest?.('input,select')) return;
    if (e.key.toLowerCase() === 'l') toggleLens();
    // [ and ] size the lens, from a quarter of the view to more than all of it
    if (e.key === '[' || e.key === ']') active.lens.size = THREE.MathUtils.clamp((active.lens.size ?? 0.85) * (e.key === ']' ? 1.15 : 1 / 1.15), 0.25, 1.6);
  });
  function lensFor(w) {
    if (!lenses.has(w)) {
      const mat = portalMaterial({ seed: w.id });
      mat.uniforms.view.value = dummy;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.renderOrder = 10; mesh.frustumCulled = false;
      w.scene.add(mesh);
      const p = { mesh, mat, world: w, lens: true, hole: makePortal(w.id), U: 1, target: w.lens.target, k: 1,
        A: { p: mesh.position, q: mesh.quaternion, look: new THREE.Vector3() } };
      allPortals.push(p); lenses.set(w, p);
    }
    return lenses.get(w);
  }
  function carryLens() {
    if (!active.lens) return;
    const p = lensFor(active);
    p.hole.scaleGoal = lensOn && !flight ? 1 : 0;
    const D = Math.max(0.05, cam.position.distanceTo(controls.target) * 0.3);
    // lens.size is the oval's height as a share of the view (0.85 by default: most of the screen)
    p.U = (active.lens.size ?? 0.85) * 2 * Math.tan(cam.fov * Math.PI / 360) * D / (2 * HALF.y);
    p.mesh.position.set(0, -0.04 * D, -D).applyQuaternion(cam.quaternion).add(cam.position); p.mesh.quaternion.copy(cam.quaternion);
    const s = 2 * REACH * Math.max(extent(p.hole), 1e-3) * p.U;
    p.mesh.scale.set(HALF.x * s, HALF.y * s, 1);
    p.mesh.visible = extent(p.hole) > 0.002;
  }

  // ---------------- gates: folded maps standing on a world's ground where another day's world begins ----------------
  // A day module sets world.gates = [{ pos: Vector3 in its own units, to: day number, label, size: height in its units,
  // view?: { pos, look } in the target world }]. Each stands there as that day's folded map, turned to face you. It opens
  // a little under the pointer.
  let hoverGate = null;
  function gatesFor(w) {
    return w._gates ??= (solo ? [] : w.gates ?? []).filter((g) => builders[g.to]).map((g) => {
      const stand = gateSheet(g);
      share(stand.sheet.mesh.geometry);
      w.scene.add(stand.sheet.mesh);
      return stand;
    });
  }
  function gateAt(r) {
    const gs = gatesFor(active), hit = r.intersectObjects(gs.map((g) => g.hit), false)[0];
    return hit ? gs.find((g) => g.hit === hit.object) : null;
  }
  function goGate(g) { openDay(g.to, g.gate.view && (() => g.gate.view), g); }
  function tendGates(dt) {
    for (const g of gatesFor(active)) {
      const { mesh, uniforms } = g.sheet, want = hoverGate === g ? PEEK : 0;
      uniforms.uPrint.value = days[g.to - 1].preview ?? null;
      mesh.visible = !!uniforms.uPrint.value && flight?.gate !== g;
      mesh.rotation.y = g.hit.rotation.y = Math.atan2(cam.position.x - mesh.position.x, cam.position.z - mesh.position.z);
      g.hit.updateMatrixWorld();
      g.peek = reducedMotion.matches ? want : g.peek + (want - g.peek) * (1 - Math.exp(-dt * 6));
      g.sheet.pose(g.peek);
    }
  }

  // ---------------- loop ----------------
  if (worlds[startDay] || builders[startDay]) {
    try { active = await ensureWorld(startDay); setPose(arrival(startDay)?.(active) ?? active.view); active.enter(); } catch (error) { if (solo) throw error; active = hub; }
  } else if (solo) throw new Error(`day ${startDay} has no scene`);
  showHud(active);
  if (active === hub && days[startDay - 1]) { setPose(days[startDay - 1].shot); visit(startDay); }
  else if (active === hub && !reducedMotion.matches) {
    hub.startIntro();
    flight = { intro: true };
    controls.enabled = false;
  }
  let tPrev = performance.now(), time = 0;
  const tmp = new THREE.Vector3();
  if (new URLSearchParams(location.search).has('debug')) window.__explore = { cam, controls, worlds, hub, days, visit, home, foldUp, renderer, postMat, dofMat, rtDof, allPortals, builders, get reading() { return reading; }, get active() { return active; }, get flight() { return flight; } };
  function loop() {
    const now = performance.now(), dt = Math.min((now - tPrev) / 1000, 0.05);
    tPrev = now; time += dt;
    if (flight) (flight.simple ? simpleStep : flight.intro ? introStep : passageStep)(dt); else controls.update();
    pick();
    if (active.sky?.material?.uniforms?.clock && !reducedMotion.matches) active.sky.material.uniforms.clock.value = time;
    carryLens();
    tendGates(dt);
    for (const p of allPortals) {
      if (p.world !== active || (p.hole.scale === 0 && p.hole.scaleGoal === 0)) continue;
      stepPortal(p.hole, dt);
      dressPortal(p.mat, p.hole, time);
      p.mat.uniforms.res.value.copy(size);
    }
    active.update(dt);
    const lens = allPortals.find((p) => p.world === active && extent(p.hole) > 0.004);
    if (lens) {
      lens.target.update(dt);
      lens.mat.uniforms.view.value = dummy; lens.mat.uniforms.linked.value = 0;
      renderPortalView(lens);
    }
    const map = passage() ?? reading;
    if (hub && (active === hub || map?.stage === hub)) {
      hub.dress(map, map ? null : hover ?? panelHoverDay, dt, reducedMotion.matches);
      hub.shade(hub, map, null, map ? map.eye : cam.position.distanceTo(controls.target));
    }
    if (map) hub.dressSheet(map);
    renderWorld(active, cam, rtMain, size.x, size.y);
    renderDof(dt);
    renderSheet(map);
    const bloomStrength = active.bloomStrength ?? 0.28;
    postMat.uniforms.bloomStrength.value = bloomStrength;
    if (bloomStrength > 0.001) {
      bloomPreMat.uniforms.tex.value = rtMain.texture;
      renderer.setRenderTarget(rtBloomA);
      renderer.render(bloomPreScene, postCam);
      bloomBlurMat.uniforms.tex.value = rtBloomA.texture;
      bloomBlurMat.uniforms.dir.value.set(1.2 / rtBloomA.width, 0);
      renderer.setRenderTarget(rtBloomB);
      renderer.render(bloomBlurScene, postCam);
      bloomBlurMat.uniforms.tex.value = rtBloomB.texture;
      bloomBlurMat.uniforms.dir.value.set(0, 1.2 / rtBloomA.height);
      renderer.setRenderTarget(rtBloomA);
      renderer.render(bloomBlurScene, postCam);
    }
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCam);
    // labels, nearest first; one that would overlap a label already placed waits (approximate boxes, 7 px per character)
    if (active.labels.length) {
      const far = active.labelRange ?? 260, placed = [];
      const name = $("title").getBoundingClientRect();   // no label prints through the title
      for (const l of active.labels) { l._d = cam.position.distanceTo(l.p); }
      const order = active.labels.slice().sort((a, b) => (a.prio ?? 0) - (b.prio ?? 0) || a._d - b._d);
      for (const l of order) {
        tmp.copy(l.p).project(cam);
        const x = Math.round((tmp.x + 1) / 2 * innerWidth), y = Math.round((1 - tmp.y) / 2 * innerHeight);
        const w = (l.text.length * 7 + 8) / 2;
        let show = !flight && tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05 && l._d < (l.maxDist ?? far);
        if (show && x + w > name.left && x - w < name.right && y > name.top && y - 18 < name.bottom) show = false;
        if (show && placed.some((b) => Math.abs(b.x - x) < b.w + w && Math.abs(b.y - y) < 15)) show = false;
        if (show) placed.push({ x, y, w });
        if (show !== l._show) { l.el.style.display = show ? 'block' : 'none'; l._show = show; }
        if (show && (x !== l._x || y !== l._y)) { l.el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-100%)`; l._x = x; l._y = y; }
      }
    }
    requestAnimationFrame(loop);
  }
  loop();
  requestAnimationFrame(() => { running = true; sharpen(); });
}
