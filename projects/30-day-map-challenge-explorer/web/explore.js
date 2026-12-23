// Interactive companion to the recap reel. The West hub holds all 30 posted cards; the lit ones are portals.
// Step through one and you arrive in that day's world: the same terrain carrying the day's own data.
// From any day, a portal opens ahead of the camera to the next lit day or back to the West.
// Units: kilometres. x = east, z = south, y = up (3x vertical, as in the reel).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { isPacked, unpack } from './packed.js';
import { CARRY_SCALE, EDGES, HALF, MAX_PORTALS, REACH, extent, makePortal, makeRimTexture, oblique, portalDepthMaterial, portalMaterial, resetShape, setEdge, splat,
  stepPortal, writeBlobs, writeRim } from './portal.js';

const EX = 3;
const VIEW_AZ = 30 * Math.PI / 180;
const FWD = new THREE.Vector3(Math.sin(VIEW_AZ), 0, -Math.cos(VIEW_AZ));
const RIGHT = new THREE.Vector3(Math.cos(VIEW_AZ), 0, Math.sin(VIEW_AZ));
const UP = new THREE.Vector3(0, 1, 0);
const SCALE = {
  site: { w: 24, lift: 9 }, region: { w: 40, lift: 20 }, state: { w: 64, lift: 95 }, west: { w: 92, lift: 185 },
};
let LIVE = [1, 20, 21, 24];
// Days built as their own modules (web/days/dayNN.js, default export `build(ctx)` returning a world). A missing or failing
// module is skipped, and its card stays a card.
const MODULE_DAYS = [5, 6, 8, 13, 14, 20, 21, 22, 24, 25];
const WARM = new THREE.Color('#ffc79a');

const $ = (id) => document.getElementById(id);
const json = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
const easeIO = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const fmt = (v) => v.toLocaleString('en-US');

// Selective HDR bloom passes (bright-pass extraction + separable 9-tap Gaussian blur) for glowing portal rims,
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

// The pass that puts the frame on screen; during a portal crossing it pulls the image toward the centre. On the way back
// to the West, the day's last frame is held over the hub and goes to water, rippling out from its middle, then stills
// and fades (after Adam Chernick's hub return in codevember-2026, shared/hub/portal.ts, MIT).
const POST_FS = `
  uniform sampler2D tex, held, bloomTex, dofTex; uniform float warp, stir, fade, holding, time, bloomStrength, dofMix; uniform vec2 cen, size;
  varying vec2 vUv;
  vec3 water() {
    vec2 aspect = vec2(size.x / size.y, 1.0);
    vec2 q = (vUv - 0.5) * aspect;
    float r = length(q);
    vec2 away = r > 0.0 ? q / r : vec2(0.0);
    float ring = sin(r * 42.0 - time * 9.0) * 0.026;
    vec2 sway = vec2(sin(q.y * 15.0 + time * 3.1), sin(q.x * 13.0 - time * 2.7)) * 0.016;
    vec2 p = q + (away * ring + sway) * stir;
    return texture2D(held, p / aspect + 0.5).rgb;
  }
  void main() {
    vec2 d = vUv - cen;
    float r = length(d);
    vec3 c;
    if (warp > 0.001) {            // the 36-tap zoom blur only while a portal is being crossed
      vec2 uv = cen + d * (1.0 - warp * 0.35 * r);
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 12; i++) {
        float s = 1.0 - warp * 0.10 * float(i) / 11.0;
        vec2 u = cen + (uv - cen) * s;
        acc += vec3(texture2D(tex, u + d * warp * 0.012).r, texture2D(tex, u).g, texture2D(tex, u - d * warp * 0.012).b);
      }
      c = acc / 12.0 + vec3(1.0, 0.62, 0.35) * warp * warp * 0.35 * smoothstep(0.2, 0.9, r);
    } else {
      c = texture2D(tex, vUv).rgb;
      if (dofMix > 0.001) { vec4 b = texture2D(dofTex, vUv); c = mix(c, b.rgb, b.a * dofMix); }
    }
    if (bloomStrength > 0.001) c += texture2D(bloomTex, vUv).rgb * bloomStrength;
    // Soft highlight rolloff above 0.92 so HDR bloom preserves warm/cool hues without hard clipping
    float hi = max(c.r, max(c.g, c.b));
    if (hi > 0.92) c *= (0.92 + (hi - 0.92) / (1.0 + (hi - 0.92) * 1.4)) / hi;
    c *= 1.0 - 0.35 * smoothstep(0.45, 1.1, length(vUv - 0.5));
    if (holding > 0.5) c = mix(c, water(), 1.0 - fade);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

// solo: one day's scene on a page of its own, without the hub, the portals to other days, the tours or the index.
export async function startExplorer(startDay, { solo = false } = {}) {
  const VERSION = "?v=2";   // change it when a data file changes, so that no browser mixes old and new files
  const parts = json(XB + "assets/parts.json" + VERSION);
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
  async function buffer(path) {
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
  const [terrain, days, d01, heightData, maskData, reliefTex] = await Promise.all([
    json(XB + "assets/terrain.json"),
    json(XB + "assets/days.json"),
    json(XB + "assets/explore/day01.json"),
    buffer("assets/heights.bin"),
    buffer("assets/explore/utah-mask.bin"),
    new THREE.TextureLoader().loadAsync(XB + "assets/relief.webp"),
    document.fonts.load("600 20px Bahn"),
  ]);
  const heights = new Float32Array(heightData);
  const mask = new Uint8Array(maskData);

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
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
  const dummy = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true;

  // ---- terrain: one 2 km mesh, shared by every world (Day 20 gets a copy with Utah laid flat) ----
  const [x0, , , y1] = terrain.te.map((v) => v / 1000);
  const cols = terrain.cols, rows = terrain.rows, cell = terrain.res / 1000;
  const ST = 2, gc = Math.floor((cols - 1) / ST) + 1, gr = Math.floor((rows - 1) / ST) + 1, step = ST * cell;
  const gx0 = x0 + cell / 2, gz0 = -(y1 - cell / 2);
  function terrainGeo(flatUtah) {
    const geo = new THREE.PlaneGeometry((gc - 1) * step, (gr - 1) * step, gc - 1, gr - 1);
    geo.deleteAttribute('normal');
    geo.rotateX(-Math.PI / 2);
    geo.translate(gx0 + (gc - 1) * step / 2, 0, gz0 + (gr - 1) * step / 2);
    const pos = geo.attributes.position, hv = new Float32Array(gc * gr);
    for (let r = 0; r < gr; r++) for (let c = 0; c < gc; c++) {
      const k = r * ST * cols + c * ST;
      const h = flatUtah && mask[k] ? 0 : heights[k] / 1000 * EX;
      hv[r * gc + c] = h; pos.setY(r * gc + c, h);
    }
    geo.computeBoundingSphere();
    geo.userData.hv = hv;
    return geo;
  }
  // Height on the mesh itself (its two triangles per cell, diagonal b-d as PlaneGeometry builds them)
  function surf(hv, x, z) {
    const fx0 = (x - gx0) / step, fy0 = (z - gz0) / step;
    const ix = Math.max(0, Math.min(gc - 2, Math.floor(fx0))), iy = Math.max(0, Math.min(gr - 2, Math.floor(fy0)));
    const fx = clamp01(fx0 - ix), fy = clamp01(fy0 - iy);
    const ha = hv[iy * gc + ix], hb = hv[(iy + 1) * gc + ix], hc = hv[(iy + 1) * gc + ix + 1], hd = hv[iy * gc + ix + 1];
    return fx + fy <= 1 ? ha + (hd - ha) * fx + (hb - ha) * fy : hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fy);
  }
  const realGeo = terrainGeo(false);   // whole, for modules that copy or measure it (Days 8 and 13)
  const HV = realGeo.userData.hv;
  const HVflat = HV.slice();
  for (let r = 0; r < gr; r++) for (let c = 0; c < gc; c++) if (mask[r * ST * cols + c * ST]) HVflat[r * gc + c] = 0;
  const flatGeo = { userData: { hv: HVflat } };
  // The worlds draw the terrain as 8 x 8 tiles over the same vertices and triangles, so a view of one corner of the
  // West culls the rest instead of transforming all ~2M triangles.
  const TILES = 8;
  function terrainTiles(hv) {
    const out = [], tw = Math.ceil((gc - 1) / TILES), th = Math.ceil((gr - 1) / TILES);
    for (let ty = 0; ty < TILES; ty++) for (let tx = 0; tx < TILES; tx++) {
      const c0 = tx * tw, c1 = Math.min(gc - 1, c0 + tw), r0 = ty * th, r1 = Math.min(gr - 1, r0 + th);
      if (c1 <= c0 || r1 <= r0) continue;
      const nc = c1 - c0 + 1, nr = r1 - r0 + 1;
      const pos = new Float32Array(nc * nr * 3), uv = new Float32Array(nc * nr * 2), idx = new Uint32Array((nc - 1) * (nr - 1) * 6);
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
        const i = r * nc + c, gcI = c0 + c, grI = r0 + r;
        pos[3 * i] = gx0 + gcI * step; pos[3 * i + 1] = hv[grI * gc + gcI]; pos[3 * i + 2] = gz0 + grI * step;
        uv[2 * i] = gcI / (gc - 1); uv[2 * i + 1] = 1 - grI / (gr - 1);
      }
      let k = 0;
      for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c, b = a + nc, cc = b + 1, d = a + 1;   // PlaneGeometry's order and diagonal, so surf() matches
        idx[k++] = a; idx[k++] = b; idx[k++] = d; idx[k++] = b; idx[k++] = cc; idx[k++] = d;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      out.push(g);
    }
    return out;
  }
  const tilesReal = terrainTiles(HV), tilesFlat = terrainTiles(HVflat);
  // Slope from the same heights (3x), for sun shading in worlds that ask for it; the hub keeps the reel's baked relief.
  const normTex = (() => {
    const data = new Uint8Array(gc * gr * 2);
    for (let r = 0; r < gr; r++) for (let c = 0; c < gc; c++) {
      const h = (rr, cc) => HV[Math.min(gr - 1, Math.max(0, rr)) * gc + Math.min(gc - 1, Math.max(0, cc))];
      const nx = -(h(r, c + 1) - h(r, c - 1)) / (2 * step), nz = -(h(r + 1, c) - h(r - 1, c)) / (2 * step), l = Math.hypot(nx, 1, nz);
      const i = ((gr - 1 - r) * gc + c) * 2;
      data[i] = Math.round((nx / l * 0.5 + 0.5) * 255); data[i + 1] = Math.round((nz / l * 0.5 + 0.5) * 255);
    }
    const t = new THREE.DataTexture(data, gc, gr, THREE.RGFormat, THREE.UnsignedByteType);
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  })();
  const sunDir = (az, alt) => new THREE.Vector3(Math.sin(az * Math.PI / 180) * Math.cos(alt * Math.PI / 180), Math.sin(alt * Math.PI / 180), -Math.cos(az * Math.PI / 180) * Math.cos(alt * Math.PI / 180));
  const SUN = { dusk: [sunDir(245, 14), 0], day: [sunDir(300, 40), 0.5], night: [sunDir(135, 30), 0.4], earth: [sunDir(245, 20), 0.35] };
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
  };

  function makeWorld(o) {
    const scene = new THREE.Scene();
    const sky = SKIES[o.sky];
    scene.fog = new THREE.FogExp2(new THREE.Color(sky.horizon), o.fog ?? 0.0007);
    const tmat = new THREE.MeshBasicMaterial({ map: reliefTex, color: new THREE.Color(...(o.tint ?? [1, 1, 1])),
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    const [sun, boost0] = SUN[o.sky] ?? SUN.dusk, boost = o.relief ?? boost0;
    if (o.sat !== undefined || boost > 0) {
      // pull the dusk-baked relief toward grey before tinting, so each world keeps its own light; then, if asked, shade
      // its slopes for that world's sun, normalised so flat ground keeps the relief's own brightness
      tmat.onBeforeCompile = (sh) => {
        sh.uniforms.normMap = { value: normTex }; sh.uniforms.sunDir = { value: sun }; sh.uniforms.boost = { value: boost };
        sh.fragmentShader = 'uniform sampler2D normMap; uniform vec3 sunDir; uniform float boost;\n' + sh.fragmentShader.replace('#include <map_fragment>',
          `#include <map_fragment>
           ${o.openSea ? 'if (abs(vLandY) < 1e-5) discard;' : ''}
           ${o.sat !== undefined ? `diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, ${o.sat.toFixed(3)});` : ''}
           if (boost > 0.0) {
             vec2 ng = texture2D(normMap, vMapUv).rg * 2.0 - 1.0;
             vec3 nrm = normalize(vec3(ng.x, sqrt(max(1.0 - dot(ng, ng), 0.0)), ng.y));
             float lit = max(dot(nrm, sunDir), 0.0) / max(sunDir.y, 0.42);
             diffuseColor.rgb *= mix(1.0, clamp(0.52 + 0.48 * lit, 0.48, 1.24), boost);
           }`);
        // openSea: the sea has no height, so the base plane shows there
        if (o.openSea) {
          sh.vertexShader = 'varying float vLandY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLandY = position.y;');
          sh.fragmentShader = 'varying float vLandY;\n' + sh.fragmentShader;
        }
      };
      tmat.customProgramCacheKey = () => `sat${o.sat}|relief${boost > 0}|sea${!!o.openSea}`;
    }
    if (o.geo) scene.add(new THREE.Mesh(o.geo, tmat));
    else for (const g of o.flat ? tilesFlat : tilesReal) scene.add(new THREE.Mesh(g, tmat));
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
    return { lineMats: [], portals: [], update() {}, enter() {}, labels: [], far: 12000, labelTone: o.sky === 'day' ? 'day' : '',
      bloomStrength: sky.bloom ?? 0.28, ...o,
      scene, sky: skyMesh, hv: o.geo ? o.geo.userData.hv : o.flat ? HVflat : HV };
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
  const hub = makeWorld({ id: 'hub', sky: 'dusk' });
  const loader = new THREE.TextureLoader();
  const placeholder = new THREE.DataTexture(new Uint8Array([62, 68, 85, 255]), 1, 1);
  placeholder.colorSpace = THREE.SRGBColorSpace;
  placeholder.needsUpdate = true;
  const cardFile = (d) => `day${String(d.day).padStart(2, "0")}`;
  for (const d of days) {
    d.anchor = new THREE.Vector3(d.x, 0, -d.y); d.anchor.y = surf(HV, d.anchor.x, d.anchor.z);
    const aspect = d.cardAspect, s = SCALE[d.scale];
    d.w = s.w; d.h = s.w / aspect;
    if (d.h > s.w * 1.3) { d.h = s.w * 1.3; d.w = d.h * aspect; }
  }
  layout(days);
  const cardQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.10, -VIEW_AZ, 0, 'YXZ'));
  const cam = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.3, 30000);
  const fitDist = (w, h) => {
    const vf = cam.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * cam.aspect);
    return Math.max(h / (2 * Math.tan(vf / 2)), w / (2 * Math.tan(hf / 2))) * 1.04;
  };
  // Portal units: a card's jelly oval at size 1 is 80% of the card's height.
  const rimTex = makeRimTexture();
  const IRIS_ROW = MAX_PORTALS - 1, LENS_ROW = MAX_PORTALS - 2;   // live cards take rows from 0 up
  let edgeIndex = 0;
  const allPortals = [];
  for (const d of days) {
    const m = d.w * 0.025, SW = d.w + 2 * m, SH = d.h + 2 * m;
    const mat = portalMaterial({ rimTex, row: IRIS_ROW, card: { map: placeholder, SW, SH, M: m, U: SH * 0.8 / (2 * HALF.y) } });
    mat.uniforms.view.value = dummy;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), mat);
    mesh.position.copy(d.center); mesh.quaternion.copy(cardQuat);
    mesh.userData.day = d;
    hub.scene.add(mesh);
    const lg = new THREE.BufferGeometry().setFromPoints([d.anchor, d.center.clone().addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(cardQuat), -SH / 2)]);
    if (d.scale === 'site' || d.scale === 'region') hub.scene.add(new THREE.Line(lg, new THREE.LineBasicMaterial({ color: '#ffe3c8', transparent: true, opacity: 0.6 })));
    d.mesh = mesh; d.mat = mat; d.SW = SW; d.SH = SH; d.hoverLift = 0;
    if (!solo) loader.load(XB + `assets/previews/${cardFile(d)}.webp`, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      mat.uniforms.cardMap.value = texture;
    }, undefined, () => console.warn(`Card preview unavailable for day ${d.day}`));
    // the camera spot that frames this card, as in the reel
    const vf = cam.fov * Math.PI / 180;
    const dist = Math.max((d.h / 0.62) / (2 * Math.tan(vf / 2)), d.w / 0.7 / (2 * Math.tan(vf / 2) * cam.aspect));
    d.shot = viewOf(d.center, dist, 0.20);
  }
  // Glowing ground anchor beacons at each card's geographic anchor on the terrain
  const beaconMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { clock: { value: 0 } },
    vertexShader: `attribute float aLive, aPhase; varying vec2 vUv; varying float vLive, vPhase;
      void main() {
        vUv = uv; vLive = aLive; vPhase = aPhase;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `uniform float clock; varying vec2 vUv; varying float vLive, vPhase;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        if (r > 1.0) discard;
        float core = exp(-r * r * 14.0);
        float pulse = fract(clock * 0.42 + vPhase);
        float ring = exp(-pow((r - pulse) / 0.09, 2.0)) * (1.0 - pulse) * vLive;
        float rim = exp(-pow((r - 0.55) / 0.08, 2.0)) * 0.45;
        vec3 col = mix(vec3(0.96, 0.93, 0.88), vec3(1.0, 0.68, 0.36), vLive);
        float a = (core * (0.55 + 0.55 * vLive) + ring * 0.9 + rim) * smoothstep(1.0, 0.75, r);
        gl_FragColor = vec4(col * (1.1 + vLive * 0.5), a * (0.55 + 0.45 * vLive));
      }`,
  });
  const beaconGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const beaconLive = new Float32Array(days.length), beaconPhase = new Float32Array(days.length);
  const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, days.length);
  {
    const bm4 = new THREE.Matrix4(), bq = new THREE.Quaternion(), bv = new THREE.Vector3(), bs = new THREE.Vector3();
    days.forEach((d, i) => {
      if (d.scale !== 'site' && d.scale !== 'region') {
        beacons.setMatrixAt(i, bm4.compose(bv.set(0, -999, 0), bq, bs.set(0, 0, 0)));
        return;
      }
      const sz = d.scale === 'site' ? 14 : 22;
      beacons.setMatrixAt(i, bm4.compose(bv.set(d.anchor.x, d.anchor.y + 0.4, d.anchor.z), bq, bs.set(sz, 1, sz)));
      beaconPhase[i] = (i * 0.37) % 1;
    });
    beacons.instanceMatrix.needsUpdate = true;
  }
  beaconGeo.setAttribute('aLive', new THREE.InstancedBufferAttribute(beaconLive, 1));
  beaconGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(beaconPhase, 1));
  beacons.renderOrder = 2;
  hub.scene.add(beacons);

  // Subtle twilight dust / ember motes drifting above the West at dusk
  const moteMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { clock: { value: 0 }, pr: { value: Math.min(devicePixelRatio, 1.5) } },
    vertexShader: `attribute float aSeed, aSize; uniform float clock, pr; varying float vAlpha, vWarm;
      void main() {
        vec3 p = position;
        p.x += sin(clock * 0.14 + aSeed * 13.7) * 18.0;
        p.y += sin(clock * 0.22 + aSeed * 7.3) * 8.0 + mod(clock * 2.2 + aSeed * 90.0, 140.0) - 70.0;
        p.z += cos(clock * 0.16 + aSeed * 11.1) * 18.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * pr * (680.0 / max(-mv.z, 20.0)), 1.5, 11.0);
        float fade = smoothstep(-2600.0, -400.0, mv.z) * smoothstep(-40.0, -140.0, mv.z);
        vAlpha = (0.35 + 0.65 * (0.5 + 0.5 * sin(clock * 1.1 + aSeed * 31.4))) * fade;
        vWarm = fract(aSeed * 7.13);
      }`,
    fragmentShader: `varying float vAlpha, vWarm;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float g = exp(-d * d * 4.5);
        vec3 col = mix(vec3(0.75, 0.84, 1.0), vec3(1.0, 0.72, 0.45), step(0.45, vWarm));
        gl_FragColor = vec4(col * 1.15, g * vAlpha * 0.48);
      }`,
  });
  {
    const MOTE_N = 320;
    const mpos = new Float32Array(MOTE_N * 3), mseed = new Float32Array(MOTE_N), msize = new Float32Array(MOTE_N);
    let s = 1337;
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    for (let i = 0; i < MOTE_N; i++) {
      const mx = (rnd() - 0.5) * 1600, mz = (rnd() - 0.5) * 1500;
      mpos[3 * i] = mx; mpos[3 * i + 1] = surf(HV, mx, mz) + 25 + rnd() * 240; mpos[3 * i + 2] = mz;
      mseed[i] = rnd(); msize[i] = 2.0 + rnd() * 3.8;
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mpos, 3));
    mg.setAttribute('aSeed', new THREE.BufferAttribute(mseed, 1));
    mg.setAttribute('aSize', new THREE.BufferAttribute(msize, 1));
    const motes = new THREE.Points(mg, moteMat);
    motes.frustumCulled = false;
    hub.scene.add(motes);
  }
  let panelHoverDay = null;
  hub.cards = days.map((d) => d.mesh);
  hub.view = viewOf(new THREE.Vector3(0, 20, -15), 1050, 0.32);
  hub.title = { kicker: 'The American West, mostly Utah', name: 'Thirty days, thirty maps', note: '' };
  hub.panel = () => `<h4>Live days</h4>${LIVE.map((n) => { const d = days[n - 1]; return `<button type="button" class="row hub-live" data-day="${n}"><span class="sw" style="background:#ffc79a"></span><span>${String(n).padStart(2, '0')} · ${d.title}</span></button>`; }).join('')}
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
      btn.onclick = () => {
        panelHoverDay = null;
        const p = hub.portals.find((q) => q.day === d);
        if (p) go(p);
      };
    }
  };
  hub.leave = () => { panelHoverDay = null; };

  // ---------------- Day 1: reservoirs as glass tubes, water level = share stored ----------------
  // the dusk relief paints flat lowlands in sky colours, which read as water next to the tubes: warm, near-grey earth here
  const w01 = makeWorld({ id: 1, sky: 'dusk', tint: [1.0, 0.9, 0.78], sat: 0.15, fog: 0.00018, relief: 0.24, bloomStrength: 0.16, openSea: true });
  {
    const scene = w01.scene;
    const d01Sun = sunDir(245, 22);
    const res = d01.res, n = res.length, maxcap = Math.max(...res.map((r) => r.cap));
    const TUBE = 34;
    const rad = res.map((r) => 2.2 + 17 * Math.sqrt(r.cap / maxcap));
    const base = res.map((r) => surf(w01.hv, r.x, -r.y));
    const cylOpen = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
    // Two-pass glass: BackSide interior before opaque fill, FrontSide Fresnel/specular sorted back-to-front after fill.
    // Tubes seat slightly below `base` so sloped valleys never show a floating gap or dark protruding collar.
    const SEAT = 1.6;
    const makeGlassMat = (front) => new THREE.ShaderMaterial({
      transparent: true, side: front ? THREE.FrontSide : THREE.BackSide, depthWrite: false,
      uniforms: { sunDir: { value: d01Sun }, isFront: { value: front ? 1 : 0 } },
      vertexShader: `varying vec3 vNormalW, vViewDir; varying float vH;
        void main() {
          vH = position.y;
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `uniform vec3 sunDir; uniform float isFront; varying vec3 vNormalW, vViewDir; varying float vH;
        void main() {
          vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 v = normalize(vViewDir);
          float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
          float fres = pow(1.0 - ndv, 2.5);
          if (isFront < 0.5) {
            float backAlpha = clamp(0.03 + fres * 0.14, 0.0, 0.22);
            gl_FragColor = vec4(vec3(0.62, 0.72, 0.84), backAlpha);
            #include <colorspace_fragment>
            return;
          }
          vec3 h = normalize(normalize(sunDir) + v);
          float spec = pow(max(dot(n, h), 0.0), 54.0);
          float topBand = smoothstep(0.93, 1.0, vH) * 0.28;
          vec3 glassCol = mix(vec3(0.76, 0.86, 0.96), vec3(1.0, 0.93, 0.85), topBand * 0.7);
          float alpha = clamp(0.04 + fres * 0.34 + spec * 0.52 + topBand * 0.26, 0.0, 0.78);
          vec3 col = glassCol + vec3(1.0, 0.94, 0.84) * spec * 1.15;
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }`,
    });
    const glassBack = new THREE.InstancedMesh(cylOpen, makeGlassMat(false), n);
    const glassFront = new THREE.InstancedMesh(cylOpen, makeGlassMat(true), n);
    const rim = new THREE.InstancedMesh(new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f4efe6', transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false }), n);
    // Opaque water column with vertical depth shading and built-in top meniscus highlight (no separate disc to z-fight)
    const fillMat = new THREE.ShaderMaterial({
      uniforms: { sunDir: { value: d01Sun }, warm: { value: WARM } },
      vertexShader: `varying vec3 vNormalW, vViewDir, vCol; varying float vH, vCap;
        void main() {
          vH = position.y;
          vCap = step(0.5, normal.y);
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          vCol = instanceColor;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `uniform vec3 sunDir, warm; varying vec3 vNormalW, vViewDir, vCol; varying float vH, vCap;
        void main() {
          vec3 n = normalize(vNormalW), v = normalize(vViewDir);
          float ndl = max(dot(n, normalize(sunDir)), 0.0);
          float depthShade = mix(0.68, 1.04, smoothstep(0.0, 1.0, vH));
          vec3 sideCol = vCol * depthShade * (0.58 + 0.56 * ndl);
          vec3 h = normalize(normalize(sunDir) + v);
          float capSpec = pow(max(dot(n, h), 0.0), 32.0) * 0.35;
          float capFres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.0) * 0.18;
          vec3 capCol = mix(vCol * 1.12, warm, 0.18 + capFres) + vec3(1.0, 0.95, 0.88) * capSpec;
          gl_FragColor = vec4(mix(sideCol, capCol, vCap), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const fill = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.96, 0.96, 1, 40).translate(0, 0.5, 0), fillMat, n);
    const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    const glassMats = new Array(n), rimMats = new Array(n);
    const glassOrder = new Int32Array(n), glassDist = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      glassOrder[i] = i;
      const gm = new THREE.Matrix4().compose(v.set(res[i].x, base[i] - SEAT, -res[i].y), q0, s.set(rad[i], TUBE + SEAT, rad[i]));
      const rm = new THREE.Matrix4().compose(v.set(res[i].x, base[i] + TUBE, -res[i].y), q0, s.set(rad[i], 1, rad[i]));
      glassMats[i] = gm; rimMats[i] = rm;
      glassBack.setMatrixAt(i, gm);
      glassFront.setMatrixAt(i, gm);
      rim.setMatrixAt(i, rm);
    }
    glassBack.renderOrder = 1; fill.renderOrder = 2; glassFront.renderOrder = 3; rim.renderOrder = 4;
    scene.add(glassBack, fill, glassFront, rim);
    const sortCam = new THREE.Vector3(1e9, 1e9, 1e9);
    const sortIdx = Array.from({ length: n }, (_, i) => i);
    w01.beforeRender = (camera) => {
      if (camera.position.distanceToSquared(sortCam) < 4) return;
      sortCam.copy(camera.position);
      const cx = sortCam.x, cy = sortCam.y, cz = sortCam.z;
      for (let i = 0; i < n; i++) {
        const dx = res[i].x - cx, dy = base[i] + TUBE * 0.5 - cy, dz = -res[i].y - cz;
        glassDist[i] = dx * dx + dy * dy + dz * dz;
      }
      sortIdx.sort((a, b) => glassDist[b] - glassDist[a]);
      for (let k = 0; k < n; k++) {
        const idx = sortIdx[k];
        glassOrder[k] = idx;
        glassFront.setMatrixAt(k, glassMats[idx]);
        rim.setMatrixAt(k, rimMats[idx]);
      }
      glassFront.instanceMatrix.needsUpdate = true;
      rim.instanceMatrix.needsUpdate = true;
    };
    const classes = d01.classes.map(([lo, c, label]) => ({ lo, c: new THREE.Color(c), hex: c, label }));
    const colorOf = (pct) => { for (let i = classes.length - 1; i > 0; i--) if (pct >= classes[i].lo) return classes[i]; return classes[0]; };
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
        if (val == null) {
          fill.setMatrixAt(i, m4.compose(v.set(0, -99, 0), q0, s.set(0, 0, 0)));
          continue;
        }
        const pct = 100 * val / res[i].cap;
        const hFill = Math.max(0.05, TUBE * Math.min(pct, 100) / 100);
        fill.setMatrixAt(i, m4.compose(v.set(res[i].x, base[i] - SEAT, -res[i].y), q0, s.set(rad[i], hFill + SEAT, rad[i])));
        fill.setColorAt(i, colorOf(pct).c);
      }
      fill.instanceMatrix.needsUpdate = true; if (fill.instanceColor) fill.instanceColor.needsUpdate = true;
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
      const hit = ray.intersectObject(glassFront, false)[0];
      if (!hit) return null;
      const r = res[glassOrder[hit.instanceId]], k = Math.round(shown);
      const val = r.m[k];
      return `<b>${r.n}</b><br>${val == null ? 'no record this month' : (100 * val / r.cap).toFixed(1) + '% full'} · capacity ${fmt(Math.round(r.cap))} acre-feet`;
    };
    w01.view = viewOf(look(-320, 120), 2050, 0.72);
    w01.panel = () => `<h4>${'Monthly mean storage'}</h4>
      <div class="row"><span class="big" id="d01-combined"></span><span>combined capacity stored<br>${d01.complete} complete records</span></div>
      <div class="row" style="justify-content:space-between"><span id="d01-month"></span><button id="d01-play">Play</button></div>
      <input id="d01-slider" type="range" min="0" max="${months.length - 1}" step="0.01" value="${months.length - 1}">
      <h4 style="margin-top:10px">Water level: share of capacity stored</h4>
      ${classes.slice().reverse().map((k) => `<div class="row"><span class="sw" style="background:${k.hex}"></span>${k.label}</div>`).join('')}
      <div class="hint">Tube width: capacity. Hover a tube for its numbers.</div>
      <div class="credit">Data: nine public reservoir providers, as pinned for the Western Water Dashboard figure (snapshot Oct 31, 2026). ${fmt(res.length)} reservoirs.</div>`;
    w01.bind = () => {
      $('d01-slider').oninput = (e) => { w01.stop(); w01.setMonth(+e.target.value); };
      $('d01-play').onclick = () => { playing = 0.001; };
      w01.setMonth(shown); shown = -1; w01.setMonth(+$('d01-slider').value);
    };
  }

  const worlds = { 1: w01 };
  const ctx = { THREE, EX, FWD, UP, RIGHT, SKIES, terrain, heights, mask, reliefTex, normTex, realGeo, flatGeo, HV, renderer, days,
    makeWorld, surf, look, viewOf, draped, json, buffer, $, fmt, LineSegments2, LineSegmentsGeometry, LineMaterial, marchHeight,
    renderPanel: () => renderPanel() };
  // Each day's module code loads now (small); its world, often tens of megabytes, is built only when wanted: hovering its
  // card starts it, and its portal shows the swirl until it is ready.
  const builders = {}, building = {};
  await Promise.all(MODULE_DAYS.filter((n) => !solo || n === startDay).map(async (n) => {
    try { builders[n] = (await import(XB + `web/days/day${String(n).padStart(2, '0')}.js`)).default; }
    catch (e) { console.warn(`day ${n} not loaded: ${e.message}`); }
  }));
  const dress = (n, w) => { const d = days[n - 1]; w.title = { num: String(d.day).padStart(2, '0'), kicker: d.theme, name: d.title }; w.day = d; };
  function ensureWorld(n) {
    if (worlds[n]) return Promise.resolve(worlds[n]);
    if (!building[n]) {
      building[n] = builders[n](ctx).then((w) => {
        dress(n, w); worlds[n] = w;
        const p = hub.portals.find((q) => q.day.day === n);
        if (p) link(p, w, w.view, p.fit);
        return w;
      }).catch((e) => { console.warn(`day ${n} failed to build: ${e.message}`); building[n] = null; throw e; });
    }
    return building[n];
  }
  LIVE = [1, ...Object.keys(builders).map(Number)].sort((a, b) => a - b);
  LIVE.forEach((n, k) => {
    const d = days[n - 1];
    d.mat.uniforms.live.value = 1;
    beaconLive[n - 1] = 1;
    if (k >= LENS_ROW) throw new Error(`too many live days for the portal atlas (${MAX_PORTALS} rows)`);
    const p = { mesh: d.mesh, mat: d.mat, world: hub, w: d.SW, h: d.SH, card: true, day: d, jelly: makePortal(k), turn: k * 0.03 };
    setEdge(d.mat, edgeIndex, 0, p.turn);
    hub.portals.push(p); allPortals.push(p);
  });
  beaconGeo.attributes.aLive.needsUpdate = true;
  hub.title.note = `Lit cards are portals: Days ${LIVE.slice(0, -1).join(', ')} and ${LIVE.at(-1)}. Hover to look through one, click to step in. Other cards fly you to them. Drag to orbit, scroll to zoom.`;
  dress(1, w01);

  // ---------------- camera, controls, rendering ----------------
  const controls = new OrbitControls(cam, renderer.domElement);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  ctx.openDay = solo ? (n) => location.assign(`${XB}?day=${n}`) : openDay;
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
  setPose(hub.view);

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
    fragmentShader: POST_FS, uniforms: { tex: { value: rtMain.texture }, held: { value: dummy }, bloomTex: { value: rtBloomA.texture },
      dofTex: { value: rtDof.texture }, dofMix: { value: 0 },
      bloomStrength: { value: 0.34 }, warp: { value: 0 }, stir: { value: 0 }, fade: { value: 0 },
      holding: { value: 0 }, time: { value: 0 }, cen: { value: new THREE.Vector2(0.5, 0.5) }, size: { value: new THREE.Vector2(1, 1) } }, depthTest: false, depthWrite: false });
  const post = new THREE.Mesh(fullQuad, postMat); post.frustumCulled = false;
  const postScene = new THREE.Scene(); postScene.add(post);
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pcam = new THREE.PerspectiveCamera();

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
    moteMat.uniforms.pr.value = renderer.getPixelRatio();
    cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();
  // the top bar wraps to several rows on a phone; the title sits under whatever height it takes
  new ResizeObserver(() => document.documentElement.style.setProperty('--toph', Math.ceil($('top').getBoundingClientRect().bottom) + 'px')).observe($('top'));

  // A portal's link: C is the portal's own frame (viewer in front looks down its -z); A is where that frame lands in
  // the target world, and k scales distances through it. A camera pose relative to C maps to the same pose relative to A.
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
  function mapPose(portal, pos, quat, outPos, outQuat) {
    _m.compose(portal.mesh.position, portal.mesh.quaternion, _s.set(1, 1, 1)).invert();
    _p.copy(pos).applyMatrix4(_m).multiplyScalar(portal.k);
    _q.copy(portal.mesh.quaternion).invert().multiply(quat);
    outPos.copy(_p).applyQuaternion(portal.A.q).add(portal.A.p);
    outQuat.copy(portal.A.q).multiply(_q);
  }
  function link(portal, target, view, fit) {
    // land so that after the run-through overshoot the camera rests at the target view's distance
    const L = view.look, dist = view.pos.distanceTo(L), R = dist / 0.82;
    const dir = view.pos.clone().sub(L).normalize();
    const p = L.clone().addScaledVector(dir, R);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, L, UP));
    Object.assign(portal, { target, view, A: { p, q, look: L.clone() }, fit, k: 0.6 * R / fit });
  }
  for (const p of hub.portals) {
    p.fit = fitDist(p.w, p.h);
    if (worlds[p.day.day]) link(p, worlds[p.day.day], worlds[p.day.day].view, p.fit);   // the rest link once built
  }

  // Fat-line widths are given in CSS pixels, so their resolution is the target's size in CSS pixels.
  // (Fat lines need no resolution from here: LineSegments2.onBeforeRender sets it to the canvas size on every draw.)
  function renderWorld(w, camera, target, wpx, hpx) {
    // The near plane follows the orbit distance (depth precision is spent near the eye), never past a portal or lens
    // held in front of it.
    const minNear = w.near ?? 0.3, far = w.far ?? 30000;
    let near = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) * 0.004, minNear, minNear * 40);
    for (const p of allPortals) if (p.world === w && extent(p.jelly) > 0.004 && (p.iris || p.lens)) near = Math.min(near, camera.position.distanceTo(p.mesh.position) * 0.3);
    if (flight) near = minNear;   // flying up to and through a card: never clip it before the crossing
    near = Math.max(near, minNear);
    if (Math.abs(camera.near - near) > near * 0.02 || camera.far !== far) { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); }
    if (w.beforeRender) w.beforeRender(camera, renderer, wpx, hpx);
    w.sky.position.copy(camera.position);
    renderer.setRenderTarget(target);
    renderer.render(w.scene, camera);
  }
  // The view through a portal: the camera carried through, its near plane bent onto the exit's face so nothing between
  // it and the exit gets in the way (the oblique clip, as in Adam Chernick's Day 29).
  const _fw = new THREE.Vector3();
  function renderPortalView(p) {
    mapPose(p, cam.position, cam.quaternion, pcam.position, pcam.quaternion);
    const w = p.target;
    pcam.fov = cam.fov; pcam.aspect = cam.aspect; pcam.near = w.near ?? 0.3; pcam.far = w.far ?? 30000;
    pcam.updateProjectionMatrix();
    oblique(pcam, _fw.set(0, 0, -1).applyQuaternion(p.A.q), p.A.p);
    for (const q of allPortals) { q.mat.uniforms.view.value = dummy; q.mat.uniforms.linked.value = 0; }
    if (w.beforeRender) w.beforeRender(pcam, renderer, rtPortal.width, rtPortal.height);
    w.sky.position.copy(pcam.position);
    renderer.setRenderTarget(rtPortal);
    renderer.render(w.scene, pcam);
    p.mat.uniforms.view.value = rtPortal.texture;
    p.mat.uniforms.linked.value = 1;
  }

  // ---------------- flights through portals ----------------
  let flight = null;
  const ndc = new THREE.Vector3();
  // A jelly portal called up ahead of the camera: it pops open with an overshoot and sloshes, then you fly through.
  function jumpTo(world, view) {
    active.stop?.();
    active.leave?.();
    active = world;
    flushControls();
    setPose(view);
    $("tip").style.display = "none";
    showHud(active);
    active.enter();
  }

  function openIris(target, view) {
    if (flight) return;
    if (reducedMotion.matches) {
      jumpTo(target, view);
      return;
    }
    const D = Math.max((active.near ?? 0.3) * 5, cam.position.distanceTo(controls.target) * 0.28);
    const vf = cam.fov * Math.PI / 180;
    const U = 0.62 * 2 * Math.tan(vf / 2) * D / (2 * HALF.y);
    const mat = portalMaterial({ rimTex, row: IRIS_ROW });
    mat.uniforms.view.value = dummy;
    setEdge(mat, edgeIndex, 1);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.quaternion.copy(cam.quaternion);
    mesh.position.copy(cam.position).addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), D);
    mesh.renderOrder = 10; mesh.frustumCulled = false;
    active.scene.add(mesh);
    const jelly = makePortal(IRIS_ROW);
    jelly.scaleGoal = 1; jelly.off.set(0, -0.5); jelly.energyGoal = 1.4;
    const p = { mesh, mat, world: active, iris: true, U, jelly };
    link(p, target, view, D);
    allPortals.push(p);
    go(p);
  }
  let waitingFor = null;
  function go(p) {
    if (flight) return;
    if (p.card && !p.target) {                  // its world isn't built yet: open the hole, build, then fly
      waitingFor = p; p.jelly.scaleGoal = CARRY_SCALE;
      $('where').textContent = `Opening day ${p.day.day}…`;
      ensureWorld(p.day.day).then(() => { if (waitingFor === p) { waitingFor = null; go(p); } })
        .catch(() => {
          if (waitingFor !== p) return;
          waitingFor = null;
          $("where").textContent = `Day ${p.day.day} could not be opened`;
        });
      return;
    }
    waitingFor = null;
    if (reducedMotion.matches) {
      jumpTo(p.target, p.view);
      return;
    }
    controls.enabled = false;
    $('tip').style.display = 'none';
    if (active.stop) active.stop();
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(p.mesh.quaternion);
    if (p.card) { p.jelly.scaleGoal = 1; p.jelly.sizeGoal = 2.6; p.jelly.energyGoal = 1.25; splat(p.jelly, 1.2); }
    flight = { p, t: 0, from: { pos: cam.position.clone(), q: cam.quaternion.clone() },
      front: { pos: p.mesh.position.clone().addScaledVector(n, p.fit), q: p.mesh.quaternion.clone() }, n, crossed: false,
      T1: p.iris ? 0.85 : 1.2, T2: 1.25 };
  }
  // Drop any momentum the orbit controls kept from before a flight, so taking control back doesn't lurch.
  function flushControls() { controls.enableDamping = false; controls.update(); controls.enableDamping = !reducedMotion.matches; }
  const _fpos = new THREE.Vector3(), _fq = new THREE.Quaternion();
  function flightStep(dt) {
    const f = flight; f.t += dt;
    const p = f.p, pos = _fpos, q = _fq;
    let warp = 0;
    if (f.t < f.T1) {
      const u = easeIO(f.t / f.T1);
      pos.copy(f.from.pos).lerp(f.front.pos, u); q.copy(f.from.q).slerp(f.front.q, u);
    } else {
      // accelerate into the portal, cross it fast (at s = 1/1.3), and come to rest beyond it with no jolt
      const u = clamp01((f.t - f.T1) / f.T2), s = easeIO(Math.pow(u, 1.35));
      const z = p.fit * (1 - 1.3 * s);                       // portal-local depth of the camera
      pos.copy(p.mesh.position).addScaledVector(f.n, z); q.copy(f.front.q);
      p.jelly.sizeGoal = p.iris ? 4 : 7; p.jelly.energyGoal = 1.5;
      warp = Math.exp(-Math.pow(z / (p.fit * 0.22), 2)) * (1 - clamp01((u - 0.72) / 0.28));
      if (!f.crossed) { ndc.copy(p.mesh.position).project(cam); postMat.uniforms.cen.value.set((ndc.x + 1) / 2, (ndc.y + 1) / 2); }
      if (z <= 0 && !f.crossed) {
        f.crossed = true;
        active.leave?.();
        active = p.target;
        showHud(active);
        if (active.enter) active.enter();
      }
      if (u >= 1) {
        mapPose(p, pos, q, cam.position, cam.quaternion);
        controls.target.copy(p.A.look); controls.enabled = true; flushControls();
        postMat.uniforms.cen.value.set(0.5, 0.5);
        if (p.iris) { p.mesh.removeFromParent(); p.mesh.geometry.dispose(); p.mat.dispose(); allPortals.splice(allPortals.indexOf(p), 1); }
        else {
          // close the card's hole in the simulation and the material together, or it keeps the crossing's open hole
          p.jelly.scaleGoal = 0; p.jelly.sizeGoal = 1; p.jelly.energyGoal = 1; p.jelly.scale = 0; p.jelly.scaleVel = 0; p.jelly.size = 1; resetShape(p.jelly);
          p.mat.uniforms.ext.value = 0; p.mat.uniforms.linked.value = 0; p.mat.uniforms.view.value = dummy;
        }
        flight = null;
        postMat.uniforms.warp.value = 0;
        return;
      }
    }
    if (f.crossed) mapPose(p, pos, q, cam.position, cam.quaternion);
    else { cam.position.copy(pos); cam.quaternion.copy(q); }
    postMat.uniforms.warp.value = warp;
  }
  // Back to the West: the day's last frame held over the hub goes to water, stills, then fades (Adam's hub return).
  const rtHeld = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const copyMat = new THREE.ShaderMaterial({ uniforms: { tex: { value: null } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tex; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tex, vUv); }' });
  const copyScene = new THREE.Scene(); { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copyMat); m.frustumCulled = false; copyScene.add(m); }
  function waterReturn(view) {
    if (flight) return;
    if (reducedMotion.matches) {
      jumpTo(hub, view);
      return;
    }
    if (active.stop) active.stop();
    rtHeld.setSize(rtMain.width, rtMain.height);
    copyMat.uniforms.tex.value = rtMain.texture;
    renderer.setRenderTarget(rtHeld); renderer.render(copyScene, postCam);
    active.leave?.();
    active = hub; setPose(view); showHud(hub);
    flight = { water: true, t: 0, T: 2.4 };
    controls.enabled = false;
    postMat.uniforms.held.value = rtHeld.texture; postMat.uniforms.holding.value = 1;
  }
  function waterStep(dt) {
    const f = flight; f.t += dt;
    const u = postMat.uniforms;
    u.stir.value = clamp01(f.t / 0.35) * (1 - clamp01((f.t - 0.9) / 0.8));
    u.fade.value = easeIO(clamp01((f.t - 1.5) / 0.9));
    if (f.t >= f.T) { u.holding.value = 0; flight = null; controls.enabled = true; flushControls(); rtHeld.setSize(1, 1); }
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
  let dayRequest = 0;
  async function openDay(n, prepare = (world) => world.view) {
    if (flight) return;
    const source = active;
    const request = ++dayRequest;
    waitingFor = null;
    if (!worlds[n]) $("where").textContent = `Opening day ${n}…`;
    try {
      const target = await ensureWorld(n);
      if (request !== dayRequest || source !== active || flight) return;
      openIris(target, prepare(target));
    } catch {
      if (request === dayRequest && source === active) $("where").textContent = `Day ${n} could not be opened`;
    }
  }
  function renderPanel() {
    const panel = $("panel");
    const focusId = panel.contains(document.activeElement) ? document.activeElement.id : "";
    panel.innerHTML = active.panel?.() ?? "";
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
    const t = solo ? { kicker: `30 Day Map Challenge 2026 · Day ${w.day.day}`, name: w.title.name } : w.title;
    $('title').innerHTML = (t.num ? `<div class="num">${t.num}</div>` : '') + `<div class="theme">${t.kicker}</div><div class="name" id="scene-name" role="heading" aria-level="1" tabindex="-1">${t.name}</div>` + (t.note ? `<div class="note">${t.note}</div>` : '');
    renderPanel();
    $('labels').innerHTML = '';
    $('labels').className = 'hud ' + (w.labelTone ?? '');
    $('experience').classList.toggle('paper-hud', w.hudTone === 'paper');
    for (const l of w.labels) { l.el = document.createElement('div'); l.el.className = 'label'; l.el.textContent = l.text; $('labels').appendChild(l.el); l._show = undefined; }
    nav.innerHTML = '';
    const btn = (txt, fn, dis) => { const b = document.createElement('button'); b.textContent = txt; b.onclick = fn; b.disabled = !!dis; nav.appendChild(b); };
    if (solo) btn('Reset view', () => flyTo(w.view, 1.2));
    else if (w !== hub) {
      btn('← The West', () => waterReturn(w.day.shot));
      const i = LIVE.indexOf(w.day.day), nx = LIVE[(i + 1) % LIVE.length];
      btn(`Day ${nx} →`, () => openDay(nx));
      btn('Reset view', () => flyTo(w.view, 1.2));
    } else {
      btn("Overview", () => {
        if (flight) return;
        showNote(null);
        flyTo(hub.view, 1.6);
      });
    }
    const sel = document.createElement('select');
    sel.title = 'Portal edge (after Adam Chernick, Codevember 2026)';
    sel.innerHTML = EDGES.map((e) => `<option value="${e.index}"${e.index === edgeIndex ? ' selected' : ''}>Edge: ${e.label}</option>`).join('');
    sel.onchange = () => { edgeIndex = +sel.value; for (const p of allPortals) if (!p.lens) setEdge(p.mat, edgeIndex, p.iris ? 1 : 0, p.turn ?? 0); };
    dofBtn = null;
    if (w.dof !== false) {
      btn('Depth of field (F)', () => setDof(!dofOn));
      dofBtn = nav.lastChild;
      dofBtn.title = 'Blur what is nearer or farther than the point the camera looks at';
      showDof();
    }
    lensBtn = null;
    if (w.lens) {
      if (w.lensDefault && !w.lensSeen) { lensOn = true; w.lensSeen = true; }
      // the lens keeps its own edge, picked here
      const ls = document.createElement('select');
      ls.title = 'Lens edge';
      const le = w.lens.edge ?? edgeIndex;
      ls.innerHTML = EDGES.map((e) => `<option value="${e.index}"${e.index === le ? ' selected' : ''}>Lens: ${e.label}</option>`).join('');
      ls.onchange = () => { w.lens.edge = +ls.value; setEdge(lensFor(w).mat, w.lens.edge, 1, 0); };
      nav.appendChild(ls);
      btn(lensOn ? 'Lens off (L)' : 'Lens on (L)', toggleLens);
      lensBtn = nav.lastChild;
      lensPrev.pos.copy(cam.position); lensPrev.vel.set(0, 0, 0);
    }
    if (solo) return;
    showNote(w.day);
    nav.prepend(sel);
    const idx = document.createElement('button');
    idx.id = "index-trigger";
    idx.setAttribute("aria-haspopup", "dialog");
    idx.textContent = '30 days (D)'; idx.title = 'Every posted map, and a way into each';
    idx.onclick = openIndex;
    nav.prepend(idx);
    if (tours?.list?.length) {
      const ts = document.createElement('select');
      ts.title = 'Guided tours (T pauses or resumes, Esc stops)';
      ts.innerHTML = `<option value="">${tours.running() ? 'Tour: running' : 'Tours'}</option>` + tours.list.map((t) => `<option value="${t.id}" title="${t.blurb ?? ''}">${t.name}</option>`).join('');
      ts.onchange = () => { const id = ts.value; ts.value = ''; if (id) { if (tours.running()) tours.stop(); tours.start(id); } };
      nav.prepend(ts);
    }
    $('where').textContent = solo ? '' : w === hub ? 'The West, at dusk' : `Inside day ${w.day.day}`;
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
    const mod = await import('./tour.js');
    const create = mod.createTours ?? mod.default;
    tours = create({
      THREE, days, hub, ensureWorld, openIris, go, waterReturn, flyTo,
      cardPortal: (n) => hub.portals.find((p) => p.day.day === n),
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
          <span class="go">${LIVE.includes(d.day) ? 'Step into it' : 'Fly to the card'}${d.offmap ? ` · ${d.offmap}` : ''}</span></button>
        <a class="day-note" href="${d.note}">Read the Day ${d.day} note</a>
        ${d.followUp ? `<a class="day-note" href="${d.followUp}">Read part two</a>` : ""}</div>`).join('');
    let indexInvoker;
    openIndex = () => {
      if (flight || indexEl.open) return;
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
      const n = Number(goTo.dataset.go), d = days[n - 1];
      if (active.day === d) return;
      if (LIVE.includes(n)) {
        if (active === hub) go(hub.portals.find((q) => q.day === d));
        else openDay(n);
      } else {
        if (active === hub) flyTo(d.shot, 1.4);
        else waterReturn(d.shot);
        showNote(d);
      }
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
    if (active === hub) {
      hoverGate = null;
      const hit = ray.intersectObjects(hub.cards, false)[0];
      hover = hit ? hit.object.userData.day : null;
      if (hover && builders[hover.day] && !worlds[hover.day]) ensureWorld(hover.day).catch(() => {});   // start building on intent
      if (hover) html = `<b>Day ${hover.day} · ${hover.theme}</b><br>${hover.title}${LIVE.includes(hover.day) ? `<br><span style="color:#ffc79a">${worlds[hover.day] ? 'Click to step through' : 'Opening… click to step through'}</span>` : ''}`;
    } else {
      const g = gateAt(ray);
      hoverGate = g;
      if (g) {
        if (!worlds[g.to]) ensureWorld(g.to).catch(() => {});
        const d = days[g.to - 1];
        html = `<b>${g.gate.label ?? `Day ${d.day}`}</b><br>Step through to Day ${d.day} · ${d.title}`;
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
    const d = ray.intersectObjects(hub.cards, false)[0]?.object.userData.day;
    if (!d) return;
    const p = hub.portals.find((q) => q.day === d);
    if (p) go(p);
    else {
      flyTo(d.shot, 1.4);
      showNote(d);
    }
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
    // off while crossing a portal or returning over water, which have their own blur; camera moves keep it
    const goal = dofOn && active.dof !== false && !(flight && !flight.simple) ? 1 : 0;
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
    // over the West, a card under the pointer pulls focus to itself
    const card = active === hub && !flight ? (hover ?? panelHoverDay) : null;
    const look = flight?.simple ? flight.view.look : card?.mesh ? card.mesh.position : controls.target;
    const want = Math.max(cam.position.distanceTo(look), cam.near * 4);
    if (dofWorld !== active) { dofWorld = active; dofFocus = 0; }   // worlds differ in scale by thousands: start each in focus
    dofFocus = dofFocus > 0 ? dofFocus * Math.pow(want / dofFocus, 1 - Math.exp(-dt * 5)) : want;
    const u = dofMat.uniforms;
    u.focus.value = dofFocus; u.near.value = cam.near; u.far.value = cam.far;
    renderer.setRenderTarget(rtDof);
    renderer.render(dofScene, postCam);
  }

  // ---------------- the lens: a portal carried in front of you (Adam's "carried" state), onto a world laid over this one,
  // so it shows the same ground from the same eye in another way. It hangs a little below the view and sloshes as you move.
  let lensOn = false, lensBtn = null;
  const lenses = new Map();
  const lensPrev = { pos: new THREE.Vector3(), vel: new THREE.Vector3() };
  function toggleLens() { lensOn = !lensOn; if (lensBtn) lensBtn.textContent = lensOn ? 'Lens off (L)' : 'Lens on (L)'; }
  addEventListener('keydown', (e) => {
    if (!active.lens || e.target.closest?.('input,select')) return;
    if (e.key.toLowerCase() === 'l') toggleLens();
    // [ and ] size the lens, from a quarter of the view to more than all of it
    if (e.key === '[' || e.key === ']') active.lens.size = THREE.MathUtils.clamp((active.lens.size ?? 0.85) * (e.key === ']' ? 1.15 : 1 / 1.15), 0.25, 1.6);
  });
  function lensFor(w) {
    if (!lenses.has(w)) {
      const mat = portalMaterial({ rimTex, row: LENS_ROW });
      mat.uniforms.view.value = dummy; mat.uniforms.soft.value = 0.3;
      setEdge(mat, w.lens.edge ?? edgeIndex, 1, 0);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.renderOrder = 10; mesh.frustumCulled = false;
      w.scene.add(mesh);
      const p = { mesh, mat, world: w, lens: true, jelly: makePortal(LENS_ROW), U: 1, target: w.lens.target, k: 1, turn: 0,
        A: { p: mesh.position, q: mesh.quaternion, look: new THREE.Vector3() } };
      allPortals.push(p); lenses.set(w, p);
    }
    return lenses.get(w);
  }
  const _ax = new THREE.Vector3(), _goal = new THREE.Vector3(), _acc = new THREE.Vector3(), _qInv = new THREE.Quaternion();
  function carryLens(dt) {
    if (!active.lens) return;
    const p = lensFor(active);
    p.jelly.scaleGoal = lensOn && !flight ? 1 : 0;
    const D = Math.max(0.05, cam.position.distanceTo(controls.target) * 0.3);
    // lens.size is the oval's height as a share of the view (0.85 by default: most of the screen)
    p.U = (active.lens.size ?? 0.85) * 2 * Math.tan(cam.fov * Math.PI / 360) * D / (2 * HALF.y);
    _goal.set(0, -0.04 * D, -D).applyQuaternion(cam.quaternion).add(cam.position);
    p.mesh.position.copy(_goal); p.mesh.quaternion.copy(cam.quaternion);
    // how the eye accelerates, in the lens's own plane and units, throws the jelly about
    const v = _ax.copy(cam.position).sub(lensPrev.pos).divideScalar(Math.max(dt, 1e-3));
    const acc = _acc.copy(v).sub(lensPrev.vel).divideScalar(Math.max(dt, 1e-3)).applyQuaternion(_qInv.copy(cam.quaternion).invert()).divideScalar(p.U);
    lensPrev.pos.copy(cam.position); lensPrev.vel.copy(v);
    p.jelly.offVel.x -= THREE.MathUtils.clamp(acc.x, -60, 60) * dt * 0.05;
    p.jelly.offVel.y -= THREE.MathUtils.clamp(acc.y, -60, 60) * dt * 0.05;
    const s = 2 * REACH * Math.max(extent(p.jelly), 1e-3) * p.U;
    p.mesh.scale.set(HALF.x * s, HALF.y * s, 1);
    p.mesh.visible = extent(p.jelly) > 0.002;
  }

  // ---------------- gates: portals standing on a world's ground where another day's world begins ----------------
  // A day module sets world.gates = [{ pos: Vector3 in its own units, to: day number, label, size: oval height in its
  // units, view?: { pos, look } in the target world }]. Each stands there as a small jelly portal turned to face you,
  // showing its swirl until the other world is built; under the pointer it opens and shows the way through.
  let hoverGate = null, nextGateRow = LIVE.length;
  const _gq = new THREE.Quaternion();
  function gatesFor(w) {
    if (w._gates) return w._gates;
    w._gates = (w.gates ?? []).filter((g) => (builders[g.to] || worlds[g.to]) && nextGateRow < LENS_ROW).map((g) => {
      const row = nextGateRow++;
      const mat = portalMaterial({ rimTex, row });
      mat.uniforms.view.value = dummy; mat.uniforms.soft.value = 0.5;
      setEdge(mat, edgeIndex, 1, 0.08);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.position.copy(g.pos); mesh.renderOrder = 10; mesh.frustumCulled = false;
      const hole = new THREE.Mesh(mesh.geometry, portalDepthMaterial(mat));
      hole.frustumCulled = false; hole.raycast = () => {};
      mesh.add(hole);
      w.scene.add(mesh);
      const p = { mesh, mat, world: w, gate: g, to: g.to, U: g.size / (2 * HALF.y), jelly: makePortal(row), turn: 0.08 };
      p.fit = fitDist(g.size * 0.75, g.size) * 1.1;
      allPortals.push(p);
      return p;
    });
    return w._gates;
  }
  function gateAt(r) {
    const gs = gatesFor(active);
    if (!gs.length) return null;
    const hit = r.intersectObjects(gs.map((g) => g.mesh), false)[0];
    return hit ? gs.find((g) => g.mesh === hit.object) : null;
  }
  function goGate(g) {
    if (flight) return;
    $('where').textContent = worlds[g.to] ? '' : `Opening day ${g.to}…`;
    ensureWorld(g.to).then((t) => { link(g, t, g.gate.view ?? t.view, g.fit); g.jelly.scaleGoal = 1; go(g); })
      .catch(() => { $('where').textContent = `Day ${g.to} could not be opened`; });
  }
  function tendGates() {
    for (const g of gatesFor(active)) {
      // turn to face the eye about the vertical, and breathe open under the pointer
      _gq.setFromAxisAngle(UP, Math.atan2(cam.position.x - g.mesh.position.x, cam.position.z - g.mesh.position.z));
      if (!(flight && flight.p === g)) { g.mesh.quaternion.copy(_gq); g.jelly.scaleGoal = hoverGate === g ? 1 : 0.42; }
      const s = 2 * REACH * Math.max(extent(g.jelly), 1e-3) * g.U;
      g.mesh.scale.set(HALF.x * s, HALF.y * s, 1);
    }
  }

  // ---------------- loop ----------------
  if (worlds[startDay] || builders[startDay]) {
    try { active = await ensureWorld(startDay); setPose(active.view); active.enter(); } catch (error) { if (solo) throw error; active = hub; }
  } else if (solo) throw new Error(`day ${startDay} has no scene`);
  showHud(active);
  if (active === hub && days[startDay - 1]) {
    const day = days[startDay - 1];
    setPose(day.shot);
    showNote(day);
  }
  let tPrev = performance.now(), time = 0;
  const tmp = new THREE.Vector3();
  if (new URLSearchParams(location.search).has('debug')) window.__explore = { cam, controls, worlds, hub, go, openIris, renderer, postMat, dofMat, rtDof, allPortals, get active() { return active; }, get flight() { return flight; } };
  function loop() {
    const now = performance.now(), dt = Math.min((now - tPrev) / 1000, 0.05);
    tPrev = now; time += dt;
    if (flight) (flight.water ? waterStep : flight.simple ? simpleStep : flightStep)(dt); else controls.update();
    pick();
    if (active === hub) {
      // hub cards: a lit card under the pointer (or hovered in the panel) opens part way and lifts slightly
      const k = 1 - Math.exp(-dt * 8);
      const focusDay = hover ?? panelHoverDay;
      for (const p of hub.portals) {
        if (!(flight && flight.p === p)) p.jelly.scaleGoal = focusDay === p.day ? CARRY_SCALE : 0;
        p.mat.uniforms.hover.value += ((focusDay === p.day ? 1 : 0) - p.mat.uniforms.hover.value) * k;
      }
      for (const d of days) {
        d.mat.uniforms.dim.value = focusDay && focusDay !== d ? 0.82 : 1;
        const liftGoal = !reducedMotion.matches && focusDay === d ? Math.max(2.5, d.h * 0.045) : 0;
        d.hoverLift += (liftGoal - d.hoverLift) * k;
        d.mesh.position.y = d.center.y + d.hoverLift;
      }
      if (!reducedMotion.matches) {
        beaconMat.uniforms.clock.value = time;
        moteMat.uniforms.clock.value = time;
      }
    }
    if (active.sky?.material?.uniforms?.clock && !reducedMotion.matches) active.sky.material.uniforms.clock.value = time;
    carryLens(dt);
    tendGates();
    // the jelly of the portals in this world that are open or opening, then the views, the world, the post pass
    let wrote = false;
    for (const p of allPortals) {
      if (p.world !== active || (p.jelly.scale === 0 && p.jelly.scaleGoal === 0)) continue;
      stepPortal(p.jelly, dt, time);
      writeRim(rimTex, p.jelly.index, p.jelly.rim); wrote = true;
      writeBlobs(p.mat, p.jelly);
      const u = p.mat.uniforms;
      u.ext.value = extent(p.jelly); u.energy.value = p.jelly.energy;
      u.clock.value = time; u.res.value.set(size.x, size.y);
      if (p.iris) { const s = 2 * REACH * Math.max(extent(p.jelly), 1e-3) * p.U; p.mesh.scale.set(HALF.x * s, HALF.y * s, 1); }
    }
    if (wrote) rimTex.needsUpdate = true;
    for (const p of hub.portals) p.mat.uniforms.clock.value = time;   // the lit margins pulse even when shut
    const open = allPortals.filter((p) => p.world === active && extent(p.jelly) > 0.004);
    // one view a frame: the portal being flown through, then the one under the pointer, then the widest open
    const rank = (p) => (flight && flight.p === p ? 100 : 0) + (p === hoverGate ? 50 : 0) + extent(p.jelly);
    open.sort((a, b) => rank(b) - rank(a));
    // only the world on screen, and the one seen through a portal, move on
    active.update(dt);
    if (open[0]?.target && open[0].target !== active) open[0].target.update(dt);
    for (const p of allPortals) { p.mat.uniforms.view.value = dummy; p.mat.uniforms.linked.value = 0; }
    if (open[0]?.target) renderPortalView(open[0]);   // a portal whose world is still building shows its swirl
    postMat.uniforms.time.value = time; postMat.uniforms.size.value.set(size.x, size.y);
    renderWorld(active, cam, rtMain, size.x, size.y);
    renderDof(dt);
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
      for (const l of active.labels) { l._d = cam.position.distanceTo(l.p); }
      const order = active.labels.slice().sort((a, b) => (a.prio ?? 0) - (b.prio ?? 0) || a._d - b._d);
      for (const l of order) {
        tmp.copy(l.p).project(cam);
        const x = Math.round((tmp.x + 1) / 2 * innerWidth), y = Math.round((1 - tmp.y) / 2 * innerHeight);
        const w = (l.text.length * 7 + 8) / 2;
        let show = !flight && tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05 && l._d < (l.maxDist ?? far);
        if (show && placed.some((b) => Math.abs(b.x - x) < b.w + w && Math.abs(b.y - y) < 15)) show = false;
        if (show) placed.push({ x, y, w });
        if (show !== l._show) { l.el.style.display = show ? 'block' : 'none'; l._show = show; }
        if (show && (x !== l._x || y !== l._y)) { l.el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-100%)`; l._x = x; l._y = y; }
      }
    }
    requestAnimationFrame(loop);
  }
  loop();
}

// Spread cards that share ground so none overlap (the reel's layout, unchanged).
function layout(days) {
  const used = new Set();
  for (const scale of ['site', 'region', 'state', 'west']) {
    const list = days.filter((d) => d.scale === scale);
    for (const d of list) {
      if (used.has(d)) continue;
      const w = SCALE[scale].w;
      const cl = list.filter((e) => !used.has(e) && e.anchor.distanceTo(d.anchor) < w * 1.6);
      cl.forEach((e) => used.add(e));
      const tiers = cl.length > 4;
      const mid = cl.reduce((v, e) => v.add(e.anchor), new THREE.Vector3()).divideScalar(cl.length);
      cl.sort((a, b) => a.day - b.day);
      const hMax = Math.max(...cl.map((q) => q.h));
      cl.forEach((e, k) => {
        const off = (k - (cl.length - 1) / 2) * w * (tiers ? 0.74 : 1.14);
        const upper = tiers && k % 2 === 1;
        const base = cl.length > 1 ? mid : e.anchor;
        const c = base.clone().addScaledVector(RIGHT, off);
        const depth = (upper ? w * 0.35 : 0) - (off * off) / (2 * (w * 9));
        c.addScaledVector(FWD, depth + (scale === 'west' ? 260 : 0));
        c.y = Math.max(base.y, e.anchor.y) + SCALE[scale].lift + (upper ? hMax * 1.08 : 0) + e.h / 2;
        e.center = c;
      });
    }
  }
}
