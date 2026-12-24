import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { Grid, Ground } from "../moab-exposure/model.js";
import * as SHARED from "../moab-exposure/shaders.js";
import * as GL from "./shaders.js";
import { createPlants } from "./plants.js";

// Scene meters: x east, y up, z south, from ORIGIN in UTM zone 12N.
export const ORIGIN = [327300, 4120300];
export const toScene = (e, n) => [e - ORIGIN[0], ORIGIN[1] - n];

// The large files are in the site's Cloudflare R2 bucket. On a local server, add ?local to use the copies in local/web/.
const VERSION = "v1";
const HERE = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("local")
  ? "/projects/canyon-overlook-3d/local/web/" : `https://pub-e65a81073d974c6a9353c7b1c332b5e9.r2.dev/canyon-overlook-3d/${VERSION}/`;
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

export async function load(onStep = () => {}) {
  let n = 0;
  const step = (p) => p.then((v) => { onStep(++n / 14); return v; });
  const info = await step(get("/projects/canyon-overlook-3d/data/scene.json", "json"));
  const names = ["far", "region", "mid", "near"], margins = [1000, 1500, 300, 60];
  const [grids, skies, photos, trees, path, first] = await Promise.all([
    Promise.all(names.map((k, i) => step(unzip(k + ".gz")).then((b) => new Grid(info[k], new Uint8Array(b), margins[i], ORIGIN)))),
    Promise.all(names.slice(1).map((k) => step(picture(k + "-sky.webp")))),
    Promise.all(names.slice(1).map((k) => step(picture(k + "-ground.webp")))),
    step(unzip("trees.gz")), step(picture("path.png")), step(picture("first.png")),
  ]);
  return { info, grids, skies, photos, trees: new Uint16Array(trees), path, first };
}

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

function photo(img, plain, exact) {
  const t = new THREE.Texture(img);
  t.minFilter = exact ? THREE.NearestFilter : plain ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  t.magFilter = exact ? THREE.NearestFilter : THREE.LinearFilter;
  t.generateMipmaps = !plain && !exact;
  t.anisotropy = plain || exact ? 1 : 8;
  t.flipY = !(plain === "down" || exact);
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
      box.min.set(x, 300 - flat * flat / 14600000, z);
      box.max.set(x + size, 3700, z + size);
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
  };
  return mesh;
}

export function createScene(canvas, data, sun) {
  const { info, grids } = data;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  if (!renderer.extensions.has("EXT_color_buffer_float")) throw new Error("This browser cannot draw the scene.");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 1, 200000), second = new THREE.PerspectiveCamera(40, 1.5, 1, 200000);
  const none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  none.needsUpdate = true;
  const V = (value) => ({ value });
  const box = (b) => { const [x, z] = toScene(b[0], b[3]); return new THREE.Vector4(x, z, b[2] - b[0], b[3] - b[1]); };
  const [fx, fz] = toScene(info.first.west, info.first.north);
  const U = {
    uL: V(grids.map((g) => new THREE.Vector4(g.left, g.top, g.step, g.margin))), uN: V(grids.map((g) => new THREE.Vector2(g.cols, g.rows))), uOn: V(1),
    uNoise: V(noiseTexture()), uPath: V(photo(data.path, "down")), uPathBox: V(box(info.path)),
    uZenith: V(new THREE.Color(0x3a70b4)), uHorizon: V(new THREE.Color(0xb4cde2)), uWarm: V(new THREE.Color(0xdcdcd2)),
    uSun: V(new THREE.Vector3(0, 1, 0)), uSunColor: V(new THREE.Color(0xffd9b0).multiplyScalar(2.75)), uAmbient: V(new THREE.Color(0x93abd0).multiplyScalar(1.45)),
    uAir: V(1 / 27000), uLight: V(1), uBase: V(1400), uPaint: V(0), uMapView: V(0),
    uHigh: V(none), uEye: V(new THREE.Vector4(0, 0, 0, 0)), uFirst: V(photo(data.first, false, true)), uFirstBox: V(new THREE.Vector4(fx, fz, info.first.step, 0)),
    uFirstCells: V(new THREE.Vector2(info.first.cols, info.first.rows)), uNow: V(-1), uRim: V(info.rim), uKeep: V(1),
  };
  grids.forEach((g, i) => { U["uH" + i] = V(heightTexture(g)); });
  data.photos.forEach((p, i) => { U["uG" + (i + 1)] = V(photo(p)); });
  const ground = new Ground(grids);

  // Drawing into textures.
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
  quad.frustumCulled = false;
  stage.add(quad);
  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: SHARED.FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const draw = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(stage, flat); renderer.setRenderTarget(null); };
  const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });

  // The light stays at one moment, so the shadows are worked out once and kept with the slopes.
  const [az, high] = [sun.azimuth * PI / 180, sun.altitude * PI / 180];
  U.uSun.value.set(Math.sin(az) * Math.cos(high), Math.sin(high), -Math.cos(az) * Math.cos(high));
  const shadowPass = pass(SHARED.shadowFragment, { ...U, uRect: V(new THREE.Vector4()), uCell: V(1) });
  const surfacePass = pass(GL.surfaceFragment, { uH: V(null), uSky: V(none), uSunlit: V(none), uCells: V(new THREE.Vector2()), uStep: V(1), uHasSky: V(0) });
  grids.forEach((g, i) => {
    const t = target(g.cols, g.rows, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8 }), u = surfacePass.uniforms;
    const sky = i ? photo(data.skies[i - 1], true) : null, across = [0, 1000, 1312, 2400][i], lit = i ? target(across, Math.round(across * g.rows / g.cols), { type: THREE.UnsignedByteType }) : null;
    if (lit) {
      shadowPass.uniforms.uRect.value.set(g.left, g.top, g.width, g.height);
      shadowPass.uniforms.uCell.value = g.width / across;
      draw(shadowPass, lit);
    }
    u.uH.value = U["uH" + i].value;
    u.uCells.value.set(g.cols, g.rows);
    u.uStep.value = g.step;
    u.uHasSky.value = i ? 1 : 0;
    u.uSky.value = sky ?? none;
    u.uSunlit.value = lit?.texture ?? none;
    draw(surfacePass, t);
    sky?.dispose();
    lit?.dispose();
    U["uS" + i] = V(t.texture);
  });

  const land = terrain(new THREE.ShaderMaterial({ vertexShader: GL.landVertex, fragmentShader: GL.landFragment, uniforms: U }), grids[0]);
  scene.add(land);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({ vertexShader: SHARED.skyVertex, fragmentShader: SHARED.skyFragment, uniforms: U, side: THREE.BackSide, depthWrite: false }));
  dome.frustumCulled = false;
  dome.renderOrder = 2;
  scene.add(dome);
  const plants = createPlants(scene, U, ground);
  plants.set(data.trees, grids[3]);

  // The trail seen from above, and a pin where the eye is.
  const trail = new THREE.Group(), points = info.trail.map(([e, n]) => { const [x, z] = toScene(e, n); return [x, ground.at(x, z) + 2.5, z]; });
  const pairs = points.slice(1).flatMap((p, i) => [...points[i], ...p]);
  const lines = [[0x1a120c, 6, 0.55], [0xfff3df, 2.6, 1]].map(([color, linewidth, opacity], i) => {
    const m = new LineMaterial({ color, linewidth, transparent: true, opacity, depthTest: false, depthWrite: false }), l = new LineSegments2(new LineSegmentsGeometry().setPositions(pairs), m);
    l.frustumCulled = false;
    l.renderOrder = 5 + i;
    trail.add(l);
    return m;
  });
  scene.add(trail);
  const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot(), depthTest: false, depthWrite: false, sizeAttenuation: false, transparent: true }));
  pin.renderOrder = 9;
  scene.add(pin);
  function dot() {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = c.height = 64;
    for (const [r, fill] of [[30, "rgba(15,10,6,.55)"], [25, "#fff6e8"], [17, "#ff7a1a"]]) { g.fillStyle = fill; g.beginPath(); g.arc(32, 32, r, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // What the eye sees: slopes along every ray, then the steepest one so far.
  const float = { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  const rays = [target(GL.RAYS, GL.STEPS, float), target(GL.RAYS, GL.STEPS, float)];
  const sweep = pass(GL.sweepFragment, { ...U, uFrom: V(new THREE.Vector3()) }), highest = pass(GL.highestFragment, { uMap: V(null), uBack: V(1) });
  function setEye(p) {
    U.uEye.value.set(p.x, p.y, p.z, 1);
    pin.position.set(p.x, p.y + 2, p.z);
    sweep.uniforms.uFrom.value.copy(p);
    draw(sweep, rays[0]);
    let a = 0;
    for (let back = 1; back < GL.STEPS; back *= 4) {
      highest.uniforms.uMap.value = rays[a].texture;
      highest.uniforms.uBack.value = back;
      draw(highest, rays[1 - a]);
      a = 1 - a;
    }
    U.uHigh.value = rays[a].texture;
  }

  // The picture, then the glow around its bright parts, then the screen. The small view skips the glow.
  let main = null, chain = [], small = null, corner = null;
  const bright = pass(SHARED.brightFragment, { uMap: V(null) }), shrink = pass(SHARED.shrinkFragment, { uMap: V(null), uPx: V(new THREE.Vector2()) });
  const grow = pass(SHARED.growFragment, { uMap: V(null), uAdd: V(null), uPx: V(new THREE.Vector2()) }), final = pass(GL.finalFragment, { uMap: V(null), uBloom: V(null), uFade: V(1), uAdapt: V(0) });
  let ratio = min(devicePixelRatio, 1.75), size = [1, 1], reach = 4;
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
    camera.updateProjectionMatrix();
  }
  // Where the small view sits, in CSS pixels from the top left, or null.
  function inset(r) {
    corner = r;
    if (!r) return;
    const [w, h] = [r.width, r.height].map((v) => max(2, floor(v * min(ratio * 1.25, 2))));
    if (small?.width !== w || small?.height !== h) { small?.dispose(); small = target(w, h, { depthBuffer: true, samples: 4 }); }
    second.aspect = r.width / r.height;
    second.updateProjectionMatrix();
  }

  const gapTo = (p) => p.y - ground.at(p.x, p.z);
  const ahead = new THREE.Vector3();
  function picture3d(cam, to, { paint, above, wide }) {
    const gap = gapTo(cam.position);
    cam.near = clamp(gap * 0.2, 0.15, 60);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    cam.getWorldDirection(ahead);
    U.uBase.value = gap > 6 ? cam.position.y - max(1, gap * (ahead.y < -0.5 ? 1 : 0.35)) : cam.position.y - gap;
    U.uPaint.value = paint;
    plants.group.visible = gap < 1500;
    trail.visible = above;
    pin.visible = above;
    pin.scale.setScalar((wide < 180 ? 15 : 26) / wide * 2 * Math.tan(cam.fov * PI / 360));
    lines.forEach((m, i) => { m.resolution.set(to.width, to.height); m.linewidth = [6, 2.6][i] * (size[0] < 720 ? 0.65 : 1) * to.height / wide; });
    land.choose(cam, U.uBase.value, reach);
    renderer.setRenderTarget(to);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
  }
  function render(view, extra, fresh) {
    plants.update(camera);
    if (extra && corner && fresh) picture3d(second, small, { ...extra, wide: corner.height });
    picture3d(camera, main, { ...view, wide: size[1] });
    bright.uniforms.uMap.value = main.texture;
    draw(bright, chain[0][0]);
    for (let i = 1; i < chain.length; i++) { shrink.uniforms.uMap.value = chain[i - 1][0].texture; shrink.uniforms.uPx.value.set(1 / chain[i - 1][0].width, 1 / chain[i - 1][0].height); draw(shrink, chain[i][0]); }
    let last = chain[chain.length - 1][0];
    for (let i = chain.length - 2; i >= 0; i--) { grow.uniforms.uMap.value = last.texture; grow.uniforms.uAdd.value = chain[i][0].texture; grow.uniforms.uPx.value.set(1 / last.width, 1 / last.height); draw(grow, chain[i][1]); last = chain[i][1]; }
    final.uniforms.uMap.value = main.texture;
    final.uniforms.uBloom.value = last.texture;
    final.uniforms.uAdapt.value = view.above ? 0 : 0.35;
    draw(final, null);
    if (extra && corner) {
      const y = size[1] - corner.y - corner.height;
      renderer.setViewport(corner.x, y, corner.width, corner.height);
      renderer.setScissor(corner.x, y, corner.width, corner.height);
      renderer.setScissorTest(true);
      final.uniforms.uMap.value = small.texture;
      final.uniforms.uBloom.value = none;
      final.uniforms.uAdapt.value = 0;
      draw(final, null);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, ...size);
    }
  }
  return {
    renderer, scene, camera, second, ground, uniforms: U, resize, inset, render, setEye, gapTo, plants, info,
    quality: (r, k) => { reach = k; resize(...size, r); },
    get ratio() { return ratio; },
  };
}
