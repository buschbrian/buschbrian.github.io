import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { Grid, Ground, ORIGIN, FEET } from "./model.js";
import { skyMatrix } from "../where-utah-gets-dark/astro.js";
import * as GL from "./shaders.js";
import { createPlants } from "./plants.js";

// The large files are in the site's Cloudflare R2 bucket. On a local server, add ?local to use the copies in local/web/.
const VERSION = "v1";
const HERE = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("local")
  ? "/projects/moab-exposure/local/web/" : `https://pub-e65a81073d974c6a9353c7b1c332b5e9.r2.dev/moab-exposure/${VERSION}/`;
const FAILED = "A scene file did not load. Check the connection and try again.";
const { min, max, hypot, floor, PI } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));

const picture = (name) => new Promise((done, fail) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => fail(new Error(FAILED));
  img.crossOrigin = "anonymous"; // the graphics card may not read a picture from another address without this
  img.src = HERE + name;
});
async function get(url, type) {
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) throw new Error(FAILED);
  return r[type]();
}
const unzip = async (name) => new Response((await get(HERE + name, "blob")).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer().catch(() => { throw new Error(FAILED); });
const grid = async (info, name, margin) => new Grid(info, new Uint8Array(await unzip(name + ".gz")), margin);

export async function loadRegion(onStep = () => {}) {
  let n = 0;
  const step = (p) => p.then((v) => { onStep(++n / 8); return v; });
  const info = await step(get("/projects/moab-exposure/data/scene.json", "json"));
  const [far, region, farGround, regionGround, drop, sky, stars] = await Promise.all([
    step(grid(info.far, "far", 1000)), step(grid(info.region, "region", 2500)), step(picture("far-ground.webp")), step(picture("region-ground.webp")),
    step(picture("region-drop.webp")), step(picture("region-sky.webp")), step(get("/projects/where-utah-gets-dark/data/stars.bin", "arrayBuffer")),
  ]);
  return { info, far, region, farGround, regionGround, drop, sky, stars: new Uint16Array(stars) };
}

const places = new Map();
export function loadPlace(info, id) {
  if (!places.has(id)) {
    const p = info.places[id];
    const all = Promise.all([grid(p.mid, id + "-mid", 500), grid(p.near, id + "-near", 70), unzip(id + "-plants.gz"),
      ...["mid", "near"].flatMap((k) => ["ground", "drop", "sky"].map((v) => picture(`${id}-${k}-${v}.webp`)))])
      .then(([mid, near, plants, ...i]) => ({ id, mid, near, plants: new Uint16Array(plants), images: { mid: i.slice(0, 3), near: i.slice(3) } }));
    all.catch(() => places.delete(id)); // so a second press tries again
    places.set(id, all);
  }
  return places.get(id);
}

// Colors of the sky for the height of the Sun in degrees: overhead, horizon, horizon under the Sun, sunlight, light from the sky.
const SKY = [
  [-18, 0x070b18, 0x151c30, 0x182036, 0x000000, 0x36446a],
  [-12, 0x0a1024, 0x1b233c, 0x332f42, 0x000000, 0x334068],
  [-8, 0x0d1634, 0x2e3454, 0x7c4a4c, 0x000000, 0x323d68],
  [-4, 0x16234c, 0x5a5273, 0xe08052, 0x000000, 0x3a4270],
  [-1, 0x243868, 0x8a7690, 0xf7a366, 0x5a1e08, 0x5a5f8c],
  [2, 0x34568f, 0xa79db0, 0xf9bd80, 0xff8a3c, 0x7480a8],
  [8, 0x3a69a8, 0xaabdd2, 0xf0dcb8, 0xffc48a, 0x8396bd],
  [20, 0x3568ad, 0xaec8e0, 0xd3dfe8, 0xffe6c6, 0x8ca3c9],
  [90, 0x2f66b0, 0xb0cbe4, 0xc4d8ea, 0xfff4e4, 0x90a9cf],
].map(([a, ...c]) => [a, ...c.map((x) => new THREE.Color(x))]);

function noiseTexture() {
  // Four different repeating noises in one picture.
  const n = 512, d = new Uint8Array(n * n * 4);
  let seed = 7;
  const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
  for (let ch = 0; ch < 4; ch++) {
    const sum = new Float32Array(n * n);
    for (let size = [4, 8, 16, 32][ch], amp = 1; size <= 256; size *= 2, amp *= 0.56) {
      const v = Float32Array.from({ length: size * size }, random);
      for (let y = 0; y < n; y++) {
        const q = y * size / n, j = floor(q), b = q - j, bb = b * b * (3 - 2 * b);
        for (let x = 0; x < n; x++) {
          const p = x * size / n, i = floor(p), a = p - i, aa = a * a * (3 - 2 * a), i1 = (i + 1) % size, j1 = (j + 1) % size;
          sum[y * n + x] += amp * ((v[j * size + i] * (1 - aa) + v[j * size + i1] * aa) * (1 - bb) + (v[j1 * size + i] * (1 - aa) + v[j1 * size + i1] * aa) * bb);
        }
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const s of sum) { lo = min(lo, s); hi = max(hi, s); }
    for (let i = 0; i < sum.length; i++) d[i * 4 + ch] = 255 * (sum[i] - lo) / (hi - lo);
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// A height texture with smaller averaged copies, so far ground does not flicker.
function heightTexture(g) {
  const levels = [{ data: g.z, width: g.cols, height: g.rows }];
  for (let k = 0; k < 8; k++) {
    const a = levels[k], w = max(1, a.width >> 1), h = max(1, a.height >> 1), d = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * 2 * a.width + x * 2, r = x * 2 + 1 < a.width ? 1 : 0, b = y * 2 + 1 < a.height ? a.width : 0;
        d[y * w + x] = (a.data[i] + a.data[i + r] + a.data[i + b] + a.data[i + r + b]) / 4;
      }
    }
    levels.push({ data: d, width: w, height: h });
  }
  let w = levels[8].width, h = levels[8].height;
  while (w > 1 || h > 1) { // WebGL wants the whole chain. These last copies are never read.
    w = max(1, w >> 1); h = max(1, h >> 1);
    levels.push({ data: new Float32Array(w * h), width: w, height: h });
  }
  const t = new THREE.DataTexture(g.z, g.cols, g.rows, THREE.RedFormat, THREE.FloatType);
  t.mipmaps = levels;
  t.minFilter = THREE.NearestMipmapNearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function photo(img, srgbNo) {
  const t = new THREE.Texture(img);
  t.minFilter = srgbNo ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = !srgbNo;
  t.anisotropy = srgbNo ? 1 : 8;
  t.needsUpdate = true;
  return t;
}

// One patch drawn many times: small squares near the camera, large ones far away.
function terrain(material, far) {
  const PATCH = 64, SMALL = 12, LEVELS = 16, MOST = 1800, side = PATCH + 1;
  const corners = new Float32Array(side * side * 3), index = new Uint16Array(PATCH * PATCH * 6);
  for (let i = 0; i < side * side; i++) corners.set([i % side, floor(i / side), 0], i * 3);
  for (let y = 0, k = 0; y < PATCH; y++) for (let x = 0; x < PATCH; x++, k += 6) { const a = y * side + x; index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], k); }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(corners, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const nodes = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  nodes.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aNode", nodes);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), box = new THREE.Box3();
  mesh.choose = (camera, base, reach) => {
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { x: cx, y: cy, z: cz } = camera.position, up = cy - base;
    let count = 0;
    const visit = (x, z, size, level) => {
      if (x > far.left + far.width || z > far.top + far.height || x + size < far.left || z + size < far.top) return;
      const dx = max(x - cx, 0, cx - x - size), dz = max(z - cz, 0, cz - z - size), flat = hypot(dx, dz) + size * 1.42;
      box.min.set(x, 700 - flat * flat / 14600000, z);
      box.max.set(x + size, 4100, z + size);
      if (!frustum.intersectsBox(box)) return;
      const range = size * reach;
      if (level && hypot(dx, up, dz) < range / 2) {
        const h = size / 2;
        for (const [i, j] of [[0, 0], [h, 0], [0, h], [h, h]]) visit(x + i, z + j, h, level - 1);
        return;
      }
      if (count < MOST) nodes.array.set([x, z, size, range], 4 * count++);
    };
    const large = SMALL * 2 ** (LEVELS - 1);
    for (const x of [-large, 0]) for (const z of [-large, 0]) visit(x, z, large, LEVELS - 1);
    nodes.clearUpdateRanges();
    nodes.addUpdateRange(0, count * 4);
    nodes.needsUpdate = true;
    geometry.instanceCount = count;
    return count;
  };
  return mesh;
}

export function createScene(canvas, data) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  renderer.autoClear = true;
  if (!renderer.extensions.has("EXT_color_buffer_float") && !renderer.extensions.has("EXT_color_buffer_half_float")) throw new Error("This browser cannot draw the scene.");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 1, 330000);
  camera.position.set(0, 50000, 20000);

  const empty = new THREE.DataTexture(new Float32Array(1), 1, 1, THREE.RedFormat, THREE.FloatType);
  empty.needsUpdate = true;
  const none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  none.needsUpdate = true;
  const V = (value) => ({ value });
  const U = {
    uH0: V(heightTexture(data.far)), uH1: V(heightTexture(data.region)), uH2: V(empty), uH3: V(empty),
    uL: V([0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 1, 1))), uN: V([0, 1, 2, 3].map(() => new THREE.Vector2(1, 1))), uOn: V(0),
    uS0: V(none), uS1: V(none), uS2: V(none), uS3: V(none), uD1: V(none), uD2: V(none), uD3: V(none),
    uG0: V(photo(data.farGround)), uG1: V(photo(data.regionGround)), uG2: V(none), uG3: V(none), uNoise: V(noiseTexture()),
    uZenith: V(new THREE.Color()), uHorizon: V(new THREE.Color()), uWarm: V(new THREE.Color()), uSun: V(new THREE.Vector3(0, 1, 0)), uSunColor: V(new THREE.Color()), uAmbient: V(new THREE.Color()),
    uGlow: V(1), uDay: V(0), uAir: V(1 / 62000), uMapView: V(1), uTime: V(0), uLight: V(1), uBase: V(1400), uPick: V(new THREE.Vector4(0, 0, 50, 0)),
    uToSky: V(new THREE.Matrix3()), uScale: V(1), uDark: V(0),
  };
  const place = (i, g) => { U.uL.value[i].set(g.left, g.top, g.step, g.margin); U.uN.value[i].set(g.cols, g.rows); };
  place(0, data.far);
  place(1, data.region);
  const ground = new Ground([data.far, data.region]);

  // Drawing into textures.
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
  quad.frustumCulled = false;
  stage.add(quad);
  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: GL.FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const draw = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(stage, flat); renderer.setRenderTarget(null); };
  const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });

  const surfacePass = pass(GL.surfaceFragment, { uH: V(null), uSky: V(none), uDrop: V(none), uCells: V(new THREE.Vector2()), uStep: V(1), uHasDrop: V(0) });
  function surface(heights, g, drop, sky) {
    const t = target(g.cols, g.rows, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8 }), u = surfacePass.uniforms;
    u.uH.value = heights;
    u.uCells.value.set(g.cols, g.rows);
    u.uStep.value = g.step;
    u.uHasDrop.value = drop ? 1 : 0;
    const [a, b] = drop ? [photo(drop, true), photo(sky, true)] : [none, none];
    u.uDrop.value = a;
    u.uSky.value = b;
    draw(surfacePass, t);
    if (drop) { a.dispose(); b.dispose(); }
    return t;
  }
  const shadowPass = pass(GL.shadowFragment, { ...U, uRect: V(new THREE.Vector4()), uCell: V(1) });
  function shadow(t, g) {
    shadowPass.uniforms.uRect.value.set(g.left, g.top, g.width, g.height);
    shadowPass.uniforms.uCell.value = g.width / t.width;
    draw(shadowPass, t);
  }
  const shade = (w, h) => target(w, h, { type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  U.uS0.value = surface(U.uH0.value, data.far).texture;
  U.uS1.value = surface(U.uH1.value, data.region, data.drop, data.sky).texture;
  const regionShade = shade(1400, 1234), midShade = shade(1024, 1024), nearShade = shade(1536, 1536);
  U.uD1.value = regionShade.texture;
  U.uD2.value = midShade.texture;
  U.uD3.value = nearShade.texture;

  const land = terrain(new THREE.ShaderMaterial({ vertexShader: GL.landVertex, fragmentShader: GL.landFragment, uniforms: U }), data.far);
  scene.add(land);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({ vertexShader: GL.skyVertex, fragmentShader: GL.skyFragment, uniforms: U, side: THREE.BackSide, depthWrite: false }));
  dome.frustumCulled = false;
  dome.renderOrder = 2;
  scene.add(dome);
  {
    const n = data.stars.length / 4, dir = new Float32Array(n * 3), look = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const ra = data.stars[i * 4] / 65535 * 2 * PI, dec = (data.stars[i * 4 + 1] / 65535 - 0.5) * PI;
      dir.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], i * 3);
      look.set([data.stars[i * 4 + 2] / 1000 - 2, data.stars[i * 4 + 3] / 1000 - 1], i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(dir, 3));
    g.setAttribute("look", new THREE.BufferAttribute(look, 2));
    const stars = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: GL.starVertex, fragmentShader: GL.starFragment, uniforms: U, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    stars.frustumCulled = false;
    stars.renderOrder = 3;
    scene.add(stars);
  }

  // The plumb line: level from the ground at the point, then straight down to the lowest ground within 50 m.
  const ink = new LineMaterial({ color: 0xbfe2ff, linewidth: 2.2, transparent: true, depthWrite: false });
  const ghost = new LineMaterial({ color: 0xbfe2ff, linewidth: 1.4, transparent: true, opacity: 0.28, depthTest: false, depthWrite: false });
  const line = new Line2(new LineGeometry(), ink), hidden = new Line2(line.geometry, ghost), ticks = new LineSegments2(new LineSegmentsGeometry(), ink);
  const plumb = new THREE.Group();
  plumb.add(hidden, line, ticks);
  plumb.visible = false;
  plumb.children.forEach((c) => { c.frustumCulled = false; c.renderOrder = 5; });
  scene.add(plumb);
  function measure(p) {
    if (!p) { plumb.visible = false; U.uPick.value.w = 0; return; }
    const top = p.y + 0.4, points = [p.x, top, p.z, p.low.x, top, p.low.z, p.low.x, p.low.y, p.low.z];
    line.geometry.setPositions(points);
    const marks = [], d = new THREE.Vector3(p.low.x - p.x, 0, p.low.z - p.z);
    if (d.lengthSq() < 0.01) d.set(1, 0, 0);
    d.normalize().cross(new THREE.Vector3(0, 1, 0));
    for (let f = 100; f < p.drop * FEET; f += 100) { const y = p.y - f / FEET, w = f % 500 ? 4 : 8; marks.push(p.low.x - d.x * w, y, p.low.z - d.z * w, p.low.x + d.x * w, y, p.low.z + d.z * w); }
    ticks.visible = marks.length > 0;
    if (marks.length) ticks.geometry.setPositions(marks);
    plumb.visible = true;
    U.uPick.value.set(p.x, p.z, 50, 1);
  }

  // A person 5 ft 9 in tall, for scale.
  const cloth = new THREE.MeshBasicMaterial({ color: 0x0a0a0c });
  const person = new THREE.Group();
  {
    const part = (r, len, x, y, z = 0, tilt = 0) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 12), cloth); m.position.set(x, y, z); m.rotation.z = tilt; person.add(m); };
    part(0.075, 0.68, -0.11, 0.43, 0, -0.05); part(0.075, 0.68, 0.11, 0.43, 0, 0.05);
    part(0.155, 0.32, 0, 1.12); part(0.055, 0.5, -0.25, 1.06, 0, -0.16); part(0.055, 0.5, 0.25, 1.06, 0, 0.16);
    part(0.13, 0.2, 0, 1.16, 0.17); part(0.1, 0.05, 0, 1.62);
  }
  person.visible = false;
  scene.add(person);

  const plants = createPlants(scene, U, ground);

  let detail = null;
  function use(p) {
    if (detail?.id === p?.id) return;
    if (detail) for (const t of detail.made) t.dispose();
    detail = null;
    U.uOn.value = 0;
    ground.grids.length = 2;
    plants.set(null);
    if (!p) return;
    const made = [], one = (i, g, [photoOf, drop, sky], shaded) => {
      const h = heightTexture(g);
      place(i, g);
      U["uH" + i].value = h;
      const s = surface(h, g, drop, sky), c = photo(photoOf);
      U["uS" + i].value = s.texture;
      U["uG" + i].value = c;
      made.push(h, s, c);
      return [shaded, g];
    };
    const a = one(2, p.mid, p.images.mid, midShade), b = one(3, p.near, p.images.near, nearShade);
    ground.grids.push(p.mid, p.near);
    detail = { id: p.id, made, shade: [a, b] };
    U.uOn.value = 1;
    plants.set(p.plants, p.near);
    for (const s of detail.shade) shadow(...s);
  }

  // The light for a Sun position and a moment. Quick leaves out the slow shadows while a slider moves.
  const mixed = new THREE.Color();
  function light(sun, ms) {
    let k = 0;
    while (k < SKY.length - 2 && sun.altitude > SKY[k + 1][0]) k++;
    const t = clamp((sun.altitude - SKY[k][0]) / (SKY[k + 1][0] - SKY[k][0]));
    ["uZenith", "uHorizon", "uWarm", "uSunColor", "uAmbient"].forEach((name, i) => U[name].value.copy(mixed.lerpColors(SKY[k][i + 1], SKY[k + 1][i + 1], t)));
    const day = clamp((sun.altitude + 6) / 10);
    U.uDay.value = day;
    U.uSunColor.value.multiplyScalar(3.4);
    U.uAmbient.value.multiplyScalar(1.15);
    U.uDark.value = clamp((-sun.altitude - 5) / 10);
    const [a, h] = [sun.azimuth * PI / 180, sun.altitude * PI / 180];
    U.uSun.value.set(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h));
    const m = skyMatrix(ms, 38.55, -109.65);
    U.uToSky.value.set(...m);
    cloth.color.setRGB(0.012 + day * 0.06, 0.012 + day * 0.05, 0.016 + day * 0.05);
    shadow(regionShade, data.region);
    if (detail) for (const s of detail.shade) shadow(...s);
  }

  // The picture, then the glow around its bright parts, then the screen.
  let main = null, chain = [];
  const bright = pass(GL.brightFragment, { uMap: V(null) }), shrink = pass(GL.shrinkFragment, { uMap: V(null), uPx: V(new THREE.Vector2()) });
  const grow = pass(GL.growFragment, { uMap: V(null), uAdd: V(null), uPx: V(new THREE.Vector2()) }), final = pass(GL.finalFragment, { uMap: V(null), uBloom: V(null), uFade: V(1) });
  let ratio = min(devicePixelRatio, 1.75), size = [1, 1];
  function resize(w, h, r = ratio) {
    ratio = r;
    size = [w, h];
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    const [pw, ph] = [max(1, floor(w * ratio)), max(1, floor(h * ratio))];
    main?.dispose();
    chain.flat().forEach((t) => t.dispose());
    main = target(pw, ph, { depthBuffer: true, samples: 4 });
    chain = Array.from({ length: 6 }, (_, i) => { const a = [max(2, pw >> i + 1), max(2, ph >> i + 1)]; return [target(...a), target(...a)]; });
    camera.aspect = w / h;
    U.uScale.value = ratio;
  }

  const gapTo = (p) => p.y - ground.at(p.x, p.z);
  let reach = 4;
  function render() {
    const gap = gapTo(camera.position);
    camera.near = clamp(gap * 0.22, 0.12, 200);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const f = camera.getWorldDirection(mixedDir), far = clamp(gap > 3 ? 1 : 0);
    U.uBase.value = far ? camera.position.y - max(1, gap * (f.y < -0.5 ? 1 : 0.35)) : camera.position.y - gap;
    const count = land.choose(camera, U.uBase.value, reach);
    plants.update(camera);
    renderer.setRenderTarget(main);
    renderer.render(scene, camera);
    bright.uniforms.uMap.value = main.texture;
    draw(bright, chain[0][0]);
    for (let i = 1; i < chain.length; i++) { shrink.uniforms.uMap.value = chain[i - 1][0].texture; shrink.uniforms.uPx.value.set(1 / chain[i - 1][0].width, 1 / chain[i - 1][0].height); draw(shrink, chain[i][0]); }
    let last = chain[chain.length - 1][0];
    for (let i = chain.length - 2; i >= 0; i--) { grow.uniforms.uMap.value = last.texture; grow.uniforms.uAdd.value = chain[i][0].texture; grow.uniforms.uPx.value.set(1 / last.width, 1 / last.height); draw(grow, chain[i][1]); last = chain[i][1]; }
    final.uniforms.uMap.value = main.texture;
    final.uniforms.uBloom.value = last.texture;
    draw(final, null);
    return count;
  }
  const mixedDir = new THREE.Vector3();

  const toScene = (e, n) => [e - ORIGIN[0], ORIGIN[1] - n];
  return {
    renderer, scene, camera, ground, uniforms: U, person, use, light, resize, render, measure, toScene, gapTo, plumb,
    plants, fade: (v) => { final.uniforms.uFade.value = v; },
    quality: (r, k) => { reach = k; resize(...size, r); },
    get ratio() { return ratio; },
    get detail() { return detail?.id ?? null; },
  };
}
