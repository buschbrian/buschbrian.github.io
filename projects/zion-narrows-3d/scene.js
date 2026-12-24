// Puts the Narrows together: rock, river, leaves, sky, shadows and the final picture.
import * as THREE from "three";
import { bytes, json, address, Reader, part, swap } from "./data.js";
import { daylight, makeBounce } from "./sun.js";
import { River } from "./river.js";
import { rockMaterial, rockMesh } from "./rock.js";
import { waterMesh } from "./water.js";
import { makeLand, WIDEST, DEEPEST } from "./land.js";
const { min, max, floor, hypot, exp, log2, ceil } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));

function noiseTexture() {
  const n = 256, r = new Uint8Array(n * n), d = new Uint8Array(n * n * 4);
  let s = 14;
  for (let i = 0; i < r.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; r[i] = s >>> 24; }
  const at = (x, y) => r[(y % n) * n + x % n];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)], (y * n + x) * 4);
  const t = new THREE.DataTexture(d, n, n);
  t.needsUpdate = true;
  return t;
}
const SCANS = ["marble_cliff_05", "cliff_side", "rock_surface", "river_stones"];
async function scans(end, aniso) {
  const list = SCANS, pics = await Promise.all(list.map((name) => new THREE.TextureLoader().loadAsync(address("rock/" + name + end)))), n = pics[0].image.width;
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true }), d = new Uint8Array(n * n * 4 * list.length);
  c.width = c.height = n;
  pics.forEach((t, i) => { x.drawImage(t.image, 0, 0, n, n); d.set(x.getImageData(0, 0, n, n).data, i * n * n * 4); t.dispose(); });
  const t = new THREE.DataArrayTexture(d, n, n, list.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = min(8, aniso);
  t.needsUpdate = true;
  return t;
}

const FULL = "out vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }";
function pass(fragment, uniforms) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL, fragmentShader: "precision highp float; in vec2 vUv; out vec4 outColor;" + fragment, uniforms, depthTest: false, depthWrite: false }));
  m.frustumCulled = false;
  const s = new THREE.Scene();
  s.add(m);
  s.u = uniforms;
  return s;
}

export async function createScene(canvas, onBytes) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", alpha: false });
  renderer.autoClear = false;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // the last pass writes screen colors itself
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const [mesh, rough, sunTable, riverInfo, roughData, riverData, waterData, level, riverLit, photo, rocks] = await Promise.all([
    json("mesh.json"), json("rough.json"), json("sun.json"), json("river.json"), bytes("rough.bin.gz", onBytes), bytes("river.bin.gz", onBytes), bytes("water.bin.gz", onBytes), bytes("level.bin.gz", onBytes), bytes("riverlight.bin.gz", onBytes),
    new THREE.TextureLoader().loadAsync(address("photo-small.webp")).catch(() => null), scans("-small.webp", aniso),
  ]);
  const river = new River(riverInfo, riverData), bounce = makeBounce(sunTable);
  if (photo) { photo.colorSpace = THREE.SRGBColorSpace; photo.anisotropy = min(8, aniso); }
  const flat = new THREE.DataTexture(new Uint8Array([120, 90, 70, 0]), 1, 1);
  flat.needsUpdate = true;
  const levels = new THREE.DataTexture(level, 200, 350, THREE.RGFormat);
  levels.minFilter = levels.magFilter = THREE.LinearFilter;
  levels.unpackAlignment = 1;
  levels.needsUpdate = true;
  const riverLight = new THREE.DataTexture(riverLit, 5, river.count);
  riverLight.minFilter = riverLight.magFilter = THREE.LinearFilter;
  riverLight.needsUpdate = true;

  const coef = Array.from({ length: 16 }, () => new THREE.Vector3());
  const shared = {
    uNoise: { value: noiseTexture() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Vector3(1, 1, 1) }, uSkyCol: { value: new THREE.Vector3(0.1, 0.15, 0.25) },
    uRockGlow: { value: new THREE.Vector3(mesh.skyb, mesh.skyb * 0.62, mesh.skyb * 0.42) }, uShade0: { value: null }, uShade1: { value: null }, uShadeM0: { value: new THREE.Matrix4() }, uShadeM1: { value: new THREE.Matrix4() }, uShade2: { value: null }, uShadeM2: { value: new THREE.Matrix4() },
    uShadeK: { value: new THREE.Vector4() }, uTime: { value: 0 }, uC: { value: coef }, uScale: { value: mesh.scale }, uHaze: { value: new THREE.Vector4(0.5, 0.6, 0.8, 1 / 30000) },
    uScan: { value: new THREE.Vector4(0, 0, 0, -1) }, uEye: { value: new THREE.Vector3() }, uPhoto: { value: photo ?? flat }, uLevel: { value: levels }, uScans: { value: rocks },
    uPhotoBox: { value: new THREE.Vector4(-60, -60, 1720, 3120) }, uRiverLight: { value: riverLight }, uFar: { value: 0 }, uMirror: { value: -1000 },
    uSkyHigh: { value: new THREE.Vector3() }, uSkyEdge: { value: new THREE.Vector3() }, uMirrorMap: { value: null }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 },
  };
  const rock = rockMaterial(shared), rockFlat = rockMaterial(shared, { FLAT: "" }), rockSweep = rockMaterial(shared, { SWEEP: "" }), scene = new THREE.Scene(), solid = new THREE.Group(), camera = new THREE.PerspectiveCamera(60, 1, 0.12, 14000);
  scene.add(solid);
  // The view from above opens on a rough copy of the block. loadFull() puts the full rock in its place.
  const far = new Map(), coarse = rockMesh(new Reader(roughData), rough, rock);
  solid.add(coarse);
  const dress = (kind) => {
    for (const o of solid.children) if (o.isRock) o.material = kind === "flat" ? rockFlat : kind === "sweep" ? rockSweep : rock; else if (o === world.land) o.material = kind === "sweep" ? o.sweep : o.plain;
  };
  const water = waterMesh(new Reader(waterData), riverInfo.water, river, shared);
  scene.add(water);

  // ---- fine rock beside the river, in 150 m parts, loaded as you come near ----
  const near = new Map(), parts = Object.keys(mesh.near).map(Number);
  let loading = 0, wanted = null;
  const world = { renderer, scene, camera, river, shared, mesh, solid, near, stats: {}, onPart: null };
  function stream(k) {
    if (!world.full) return;   // the parts would lie on top of the rough copy
    wanted = k;
    const here = k * river.info.step / mesh.chunk;
    for (const p of parts.filter((p) => Math.abs(p + 0.5 - here) < 4.6).sort((a, b) => Math.abs(a + 0.5 - here) - Math.abs(b + 0.5 - here))) {
      if (near.has(p) || loading >= 3) continue;
      const slot = { mesh: null };
      near.set(p, slot);
      loading++;
      part(`near${String(p).padStart(2, "0")}.bin.gz`).then((data) => {
        slot.mesh = rockMesh(new Reader(data), mesh.near[p], rock);
        solid.add(slot.mesh);
        if (far.has(p)) far.get(p).visible = false;
        world.shadeStale = true;
        world.onPart?.(p);
      }).catch(() => near.delete(p)).finally(() => { loading--; if (wanted !== null) stream(wanted); });
    }
    for (const [p, slot] of near) if (slot.mesh && Math.abs(p + 0.5 - here) > 9) {
      solid.remove(slot.mesh);
      slot.mesh.geometry.dispose();
      near.delete(p);
      if (far.has(p)) far.get(p).visible = true;
      world.shadeStale = true;
    }
  }
  world.stream = stream;
  // The full rock, which the river view needs, and then the sharp photographs of the ground.
  world.loadFull = async (onFull) => {
    const [block, sharp] = await Promise.all([bytes("block.bin.gz", onFull), scans(".jpg", aniso)]);
    for (const m of mesh.far) {
      const o = rockMesh(new Reader(block, m.at), m, rock);
      o.part = m.part;
      o.visible = !near.get(m.part)?.mesh;
      far.set(m.part, o);
      if (m.part % 8 === 7) await new Promise((next) => setTimeout(next));   // lets a frame be drawn in between
    }
    solid.add(...far.values());
    solid.remove(coarse);
    coarse.geometry.dispose();
    swap(rocks, sharp);
    world.shadeStale = true;
    world.full = true;
  };
  world.sharpen = () => Promise.all([[photo, "photo.webp"], [world.land.photo, "far.webp"]].map(async ([old, name]) => { if (old) swap(old, await new THREE.TextureLoader().loadAsync(address(name))); }));
  world.ready = (k, reach = 1.2) => parts.filter((p) => Math.abs(p + 0.5 - k * river.info.step / mesh.chunk) < reach).every((p) => near.get(p)?.mesh);

  // ---- sky ----
  const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 24), new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.BackSide, depthWrite: false, uniforms: shared,
    vertexShader: "out vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }",
    fragmentShader: `precision highp float; in vec3 vD; out vec4 outColor; uniform vec3 uSun, uSunCol, uSkyHigh, uSkyEdge; uniform vec4 uScan;
      void main() { vec3 d = normalize(vD); float s = max(0., dot(d, uSun)); vec3 c = mix(uSkyEdge, uSkyHigh, pow(clamp(d.y, 0., 1.), .55));
        c += uSunCol * (pow(s, 900.) * 3. + pow(s, 40.) * .10 + pow(s, 6.) * .045); c += uSunCol * smoothstep(.99994, .99997, s) * 60.; c = mix(c, vec3(.0035, .0050, .0090), smoothstep(40., 260., uScan.w)); outColor = vec4(c, 1.); }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);

  // ---- shadows: a sharp map around the viewer and a wide one for the whole block ----
  const depthOnly = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: "void main() { vec4 p = vec4(position, 1.);\n#ifdef USE_INSTANCING\np = instanceMatrix * p;\n#endif\ngl_Position = projectionMatrix * viewMatrix * modelMatrix * p; }", fragmentShader: "void main() { gl_FragColor = vec4(1.); }" });
  const shadeMap = (n) => { const t = new THREE.WebGLRenderTarget(n, n, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(n, n, THREE.UnsignedIntType) }); t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter; return t; };
  const maps = [3072, 4096, 3072].map(shadeMap), lamps = maps.map(() => new THREE.OrthographicCamera());
  shared.uShade0.value = maps[0].depthTexture;
  shared.uShade1.value = maps[1].depthTexture;
  shared.uShade2.value = maps[2].depthTexture;
  const NEAR = 105, WIDE = 1780, middle = new THREE.Vector3(800, 340, -1500), last = { c: new THREE.Vector3(1e9, 0, 0), sun: new THREE.Vector3() };
  function lamp(i, c, r, deep) {
    const cam = lamps[i], s = shared.uSun.value, n = maps[i].width;
    cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 0; cam.far = deep * 2;
    cam.position.copy(c).addScaledVector(s, deep);
    cam.up.set(0, 0, -1);
    cam.lookAt(c);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    // Hold the grid still, so that edges do not crawl when the map follows you.
    const o = new THREE.Vector3(0, 0, 0).applyMatrix4(cam.matrixWorldInverse), t = 2 * r / n;
    cam.left -= (o.x % t); cam.right -= (o.x % t); cam.top -= (o.y % t); cam.bottom -= (o.y % t);
    cam.updateProjectionMatrix();
    renderer.setRenderTarget(maps[i]);
    renderer.clear();
    scene.overrideMaterial = depthOnly;
    const hid = [water, sky, ...(world.leaves ? [world.leaves.group] : [])].map((x) => [x, x.visible]);
    for (const [x] of hid) x.visible = false;
    renderer.render(scene, cam);
    scene.overrideMaterial = null;
    if (world.leaves) {
      const rest = scene.children.filter((x) => x !== world.leaves.group && x.visible);
      for (const x of rest) x.visible = false;
      world.leaves.shadeSize(cam.projectionMatrix.elements[5] * n / 2);
      world.leaves.swap(true);
      world.leaves.group.visible = true;
      renderer.render(scene, cam);
      world.leaves.swap(false);
      for (const x of rest) x.visible = true;
    }
    for (const [x, v] of hid) x.visible = v;
    shared["uShadeM" + i].value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  }
  let landStale = true;
  world.loadLand = async (onLand) => { world.land = await makeLand(shared, onLand, aniso); solid.add(world.land); world.shadeStale = true; };
  function shade() {
    const s = shared.uSun.value, moved = last.sun.distanceTo(s) > 0.0002, walk = shared.uFar.value < 0.5;
    if (shared.uSunCol.value.x < 0.001) return;
    if (world.land && (moved || landStale)) { lamp(2, middle, WIDEST, DEEPEST); landStale = false; }
    if (moved || world.shadeStale) lamp(1, middle, WIDE, 2400);
    if (moved || world.shadeStale || (walk && last.c.distanceTo(camera.position) > 22)) {
      last.c.copy(camera.position);
      const f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      lamp(0, walk ? camera.position.clone().addScaledVector(f, 45) : new THREE.Vector3(1e6, 0, 0), NEAR, 700);
    }
    last.sun.copy(s);
    world.shadeStale = false;
    shared.uShadeK.value.set(NEAR * 2, 1400, WIDE * 2, 4800);
  }

  // ---- light for a moment ----
  world.light = (sun) => {
    const d = daylight(sun.alt), c = bounce(sun);
    shared.uSun.value.fromArray(sun.dir);
    shared.uSunCol.value.fromArray(d.sun);
    shared.uSkyCol.value.fromArray(d.sky);
    for (let i = 0; i < 16; i++) coef[i].fromArray(c, i * 3);
    const k = d.sky;
    shared.uSkyHigh.value.set(k[0] * 0.95, k[1] * 1.12, k[2] * 1.42);
    shared.uSkyEdge.value.set(k[0] * 2.5 + d.low * 0.10, k[1] * 2.05 + d.low * 0.02, k[2] * 1.65);
    const e = shared.uSkyEdge.value;
    shared.uHaze.value.set(e.x * 0.8, e.y * 0.8, e.z * 0.85, shared.uHaze.value.w);
  };

  // ---- the picture ----
  let W = 0, H = 0, scale = 1, hdr, mirror, glow = [], seen = [];
  const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  // One bad pixel must not reach the exposure, which carries over from picture to picture.
  const OK = "vec3 ok(vec3 c, float top) { return vec3(c.r > 0. ? min(c.r, top) : 0., c.g > 0. ? min(c.g, top) : 0., c.b > 0. ? min(c.b, top) : 0.); } ";
  const meter = pass(OK + "uniform sampler2D uMap; void main() { float s = 0., w = 0.; for (int y = 0; y < 24; y++) for (int x = 0; x < 24; x++) { vec2 p = (vec2(x, y) + .5) / 24.; vec3 c = ok(textureLod(uMap, p, 3.).rgb, 40.); float k = exp(-dot(p - .5, p - .5) * 3.); s += log(dot(c, vec3(.25, .6, .15)) + .0004) * k; w += k; } outColor = vec4(s / w); }", { uMap: { value: null } });
  const settle = pass("uniform sampler2D uNew, uOld; uniform float uRate; void main() { float a = texture(uOld, vec2(.5)).r, b = texture(uNew, vec2(.5)).r; outColor = vec4(a > -40. && a < 40. ? mix(a, b, uRate) : b); }", { uNew: { value: null }, uOld: { value: null }, uRate: { value: 1 } });
  const down = pass(OK + "uniform sampler2D uMap; uniform vec2 uStep; uniform float uFirst; void main() { vec3 c = vec3(0.); float n = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 s = ok(texture(uMap, vUv + vec2(x, y) * uStep).rgb, 60.); float w = (2. - abs(float(x))) * (2. - abs(float(y))); w *= uFirst > .5 ? 1. / (1. + dot(s, vec3(.33))) : 1.; c += s * w; n += w; } outColor = vec4(c / n, 1.); }", { uMap: { value: null }, uStep: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  const up = pass("uniform sampler2D uMap, uBase; uniform vec2 uStep; void main() { vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(uMap, vUv + vec2(x, y) * uStep).rgb * (2. - abs(float(x))) * (2. - abs(float(y))) / 16.; outColor = vec4(mix(texture(uBase, vUv).rgb, c, .62), 1.); }", { uMap: { value: null }, uBase: { value: null }, uStep: { value: new THREE.Vector2() } });
  const finish = pass(OK + `uniform sampler2D uMap, uGlow, uMeter; uniform float uKey, uSeed, uFade, uFixed; uniform vec2 uSize;
    vec3 film(vec3 x) { // a soft shoulder that keeps orange rock orange
      const mat3 a = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
      const mat3 b = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
      x = a * x; x = clamp((log2(max(x, 1e-10)) + 12.47393) / 16.5, 0., 1.); vec3 x2 = x * x, x4 = x2 * x2;
      x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232;
      float l = dot(x, vec3(.2126, .7152, .0722)); x = pow(max(x, 0.), vec3(1.34)) * 1.09; l = dot(x, vec3(.2126, .7152, .0722)); x = l + (x - l) * 1.25; return b * x; }
    void main() { float ev = mix(uKey / exp(texture(uMeter, vec2(.5)).r * .68 - .55), 1., uFixed); vec3 c = mix(ok(texture(uMap, vUv).rgb, 500.), texture(uGlow, vUv).rgb, .055) * ev;
      vec2 v = vUv - .5; c *= 1. - dot(v, v) * .42; c = film(c); c = clamp(c, 0., 1.) * uFade; c += (fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; outColor = vec4(c, 1.); }`,
    { uMap: { value: null }, uGlow: { value: null }, uMeter: { value: null }, uKey: { value: 0.30 }, uSeed: { value: 0 }, uFade: { value: 1 }, uFixed: { value: 0 }, uSize: { value: new THREE.Vector2() } });
  world.finish = finish.u;
  for (let i = 0; i < 2; i++) seen.push(new THREE.WebGLRenderTarget(1, 1, { ...half, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  const read = new THREE.WebGLRenderTarget(1, 1, { ...half, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), flatCam = new THREE.Camera();
  const draw = (s, target) => { renderer.setRenderTarget(target); renderer.render(s, flatCam); };

  world.resize = (w, h, ratio) => {
    W = max(1, Math.round(w * ratio * scale)); H = max(1, Math.round(h * ratio * scale));
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    hdr?.dispose(); mirror?.dispose(); glow.forEach((g) => g.dispose());
    hdr = new THREE.WebGLRenderTarget(W, H, { ...half, depthBuffer: true, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    mirror = new THREE.WebGLRenderTarget(ceil(W / 2), ceil(H / 2), { ...half, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    glow = [];
    for (let i = 0, a = W, b = H; i < 6; i++) { a = max(2, ceil(a / 2)); b = max(2, ceil(b / 2)); glow.push(new THREE.WebGLRenderTarget(a, b, half)); }
    world.size = [W, H];
  };
  world.setScale = (s) => { scale = s; };
  // Heights over the whole land, 10 m apart, read back once from a view straight down. For picking, and to keep the camera above ground.
  world.heights = () => {
    const w = 1000, h = 1200, [x0, x1, z0, z1] = [-4200, 5800, -7600, 4400], cam = new THREE.OrthographicCamera((x0 - x1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, (z0 - z1) / 2, 1, 4000), t = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    cam.position.set((x0 + x1) / 2, 2500, (z0 + z1) / 2);
    cam.up.set(0, 0, -1);
    cam.lookAt((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const shown = scene.children.filter((x) => x !== solid && x.visible), wood = world.leaves?.wood;
    for (const x of shown) x.visible = false;
    if (wood) wood.visible = false;
    scene.overrideMaterial = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: "varying float y; void main() { vec4 p = modelMatrix * vec4(position, 1.); y = p.y; gl_Position = projectionMatrix * viewMatrix * p; }", fragmentShader: "varying float y; void main() { gl_FragColor = vec4(y, 0., 0., 1.); }" });
    renderer.setRenderTarget(t);
    renderer.setClearColor(clearA, 0);
    renderer.clear();
    renderer.render(scene, cam);
    const got = new Float32Array(w * h * 4), out = new Float32Array(w * h);
    renderer.readRenderTargetPixels(t, 0, 0, w, h, got);
    for (let i = 0; i < out.length; i++) out[i] = got[4 * i];
    scene.overrideMaterial.dispose();
    scene.overrideMaterial = null;
    for (const x of shown) x.visible = true;
    if (wood) wood.visible = true;
    t.dispose();
    const at = (x, z) => { const i = clamp(floor((x - x0) / 10), 0, w - 1), j = clamp(floor((z1 - z) / 10), 0, h - 1); return out[j * w + i]; };
    // Follow a line of sight down to the ground.
    const hit = (o, d) => {
      let last = 0;
      for (let t = 5; t < 16000; t += max(6, (o.y + d.y * t - at(o.x + d.x * t, o.z + d.z * t)) * 0.35)) {
        if (o.y + d.y * t <= at(o.x + d.x * t, o.z + d.z * t)) {
          let a = last, b = t;
          for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (o.y + d.y * m <= at(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
          return new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b);
        }
        last = t;
      }
      return null;
    };
    return { at, hit };
  };
  const eye2 = new THREE.PerspectiveCamera(), clearA = new THREE.Color(0, 0, 0);
  function reflect(k) {
    // The river as a mirror: draw the walls once more from below the water, at the level a little way ahead.
    const y = river.at(river.level, k) + 0.02, c = camera;
    eye2.copy(c, false);
    eye2.fov = min(110, c.fov * 1.3);
    eye2.updateProjectionMatrix();
    const flip = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * y, 0, 0, 1, 0, 0, 0, 0, 1);
    eye2.matrixAutoUpdate = false;
    // Mirror the view twice, across the water and across the picture, so that triangles keep facing the right way.
    eye2.matrixWorld.multiplyMatrices(flip, c.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1));
    eye2.matrixWorldInverse.copy(eye2.matrixWorld).invert();
    eye2.matrixWorldAutoUpdate = false;
    shared.uMirror.value = y - 0.05;
    dress("flat");
    if (world.land) world.land.visible = false;
    water.visible = false;
    renderer.setRenderTarget(mirror);
    renderer.setClearColor(clearA, 0);
    renderer.clear();
    sky.visible = false;
    if (world.leaves) world.leaves.season.uHigh.value = H / 2;
    for (const x of world.stones?.small ?? []) x.visible = false;
    renderer.render(scene, eye2);
    for (const x of world.stones?.small ?? []) x.visible = true;
    sky.visible = true;
    water.visible = true;
    dress(shared.uScan.value.w > 0 ? "sweep" : "plain");
    if (world.land) world.land.visible = true;
    shared.uMirror.value = -1000;
    shared.uMirrorM.value.multiplyMatrices(eye2.projectionMatrix, eye2.matrixWorldInverse);
    shared.uMirrorMap.value = mirror.texture;
  }
  let first = 3, odd = 0;
  world.jolt = () => { first = 3; };
  world.render = (dt, now, k = null) => {
    camera.updateMatrixWorld();
    shared.uTime.value = now;
    shared.uEye.value.copy(camera.position);
    if (world.leaves?.mid) world.leaves.mid.visible = shared.uFar.value > 0.5;
    if (!world.onlyDots) shade();
    if (world.onlyDots) k = null;
    shared.uMirrorOn.value = k === null ? 0 : 1;
    shared.uMirrorMap.value = null;
    if (k !== null) reflect(k); else dress(shared.uScan.value.w > 0 ? "sweep" : "plain");
    if (world.leaves) world.leaves.season.uHigh.value = H;
    if (world.dots) world.dots.high.value = H;
    const off = world.onlyDots ? [solid, water, ...(world.extras ?? [])].filter((x) => x.visible) : [];
    for (const x of off) x.visible = false;
    renderer.setRenderTarget(hdr);
    renderer.setClearColor(clearA, 1);
    renderer.clear();
    renderer.render(scene, camera);
    for (const x of off) x.visible = true;
    world.stats = { faces: renderer.info.render.triangles, calls: renderer.info.render.calls };
    meter.u.uMap.value = hdr.texture;
    draw(meter, read);
    settle.u.uNew.value = read.texture; settle.u.uOld.value = seen[odd].texture; settle.u.uRate.value = first > 0 ? 1 : 1 - exp(-dt * 1.6);
    odd ^= 1;
    draw(settle, seen[odd]);
    if (first > 0) first--;
    let from = hdr, fw = W, fh = H;
    for (let i = 0; i < glow.length; i++) { down.u.uMap.value = from.texture; down.u.uStep.value.set(1 / fw, 1 / fh); down.u.uFirst.value = i === 0 ? 1 : 0; draw(down, glow[i]); from = glow[i]; fw = from.width; fh = from.height; }
    let wide = glow[glow.length - 1];
    for (let i = glow.length - 2; i >= 0; i--) {
      if (!glow[i].up) { glow[i].up = new THREE.WebGLRenderTarget(glow[i].width, glow[i].height, half); const d = glow[i].dispose.bind(glow[i]), o = glow[i].up; glow[i].dispose = () => { d(); o.dispose(); }; }
      up.u.uMap.value = wide.texture; up.u.uBase.value = glow[i].texture; up.u.uStep.value.set(1 / wide.width, 1 / wide.height);
      draw(up, glow[i].up);
      wide = glow[i].up;
    }
    finish.u.uMap.value = hdr.texture; finish.u.uGlow.value = wide.texture; finish.u.uMeter.value = seen[odd].texture; finish.u.uSeed.value = (now * 60) % 97;
    draw(finish, null);
  };
  return world;
}
