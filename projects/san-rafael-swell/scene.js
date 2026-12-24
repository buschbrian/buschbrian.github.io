import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { data2d, halves, heights } from "/projects/lake-bonneville/grids.js";
import { terrain } from "/projects/lake-bonneville/terrain.js";
import { RAMP, ROCK } from "./places.js";
import { DATUM, faceFragment, faceVertex, landFragment, landVertex } from "./shaders.js";

const RAD = Math.PI / 180, FLOOR = [-2500, -1050]; // m, the base of the block before and after the bend
const FARTHEST = 560; // km
const ALONG = [Math.sin(118 * RAD), -Math.cos(118 * RAD)], ACROSS = [-ALONG[1], ALONG[0]]; // the cut runs across the Swell
export const ease = t => t * t * (3 - 2 * t);
const rgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));

// Every second cell is enough for a phone and needs a quarter of the memory.
function thin(values, cols, rows, Type) {
  const w = cols >> 1, h = rows >> 1, out = new Type(w * h);
  for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) out[i] = values[2 * r * cols + 2 * c];
  return [out, w, h];
}

export function stage(root, data, { touched, moved, whole, hovered, small }) {
  const canvas = root.querySelector("canvas"), layer = root.querySelector(".labels"), { info } = data;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 600), scene = new THREE.Scene();
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { minDistance: 3, maxDistance: FARTHEST, maxPolarAngle: 86 * RAD, screenSpacePanning: false, zoomToCursor: true, zoomSpeed: .8 });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const width = info.cols * info.cell / 1000, depth = info.rows * info.cell / 1000, frame = [-width / 2, -depth / 2, width, depth];
  let state, labels = [], wide = 1, tall = 1, queued = 0, free = { left: 0, top: 0, right: 1, bottom: 1 }, cut = null;
  const point = new THREE.Vector3(), ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const sceneX = x => x / 1000 + frame[0], sceneZ = y => y / 1000 + frame[1], mapX = x => (x - frame[0]) * 1000, mapY = z => (z - frame[1]) * 1000;

  let { height, rock } = data, cols = info.cols, rows = info.rows, cell = info.cell;
  if (small) {
    [rock] = thin(rock, cols, rows, Uint8Array);
    [height, cols, rows] = thin(height, cols, rows, Float32Array);
    cell *= 2;
  }
  // Slopes keep their sign and the root of their size, so gentle ground still has fine steps in one byte.
  const slope = new Uint8Array(cols * rows * 2), paint = new Uint8Array(cols * rows * 4), colors = ROCK.map(([, hex]) => rgb(hex));
  const code = v => Math.round(128 + 127 * Math.sign(v) * Math.sqrt(Math.min(1, Math.abs(v) / 2)));
  for (let r = 0, i = 0; r < rows; r++) {
    const n = r ? cols : 0, s = r < rows - 1 ? cols : 0;
    for (let c = 0; c < cols; c++, i++) {
      const w = c ? 1 : 0, e = c < cols - 1 ? 1 : 0;
      slope[2 * i] = code((height[i + e] - height[i - w]) / ((e + w) * cell));
      slope[2 * i + 1] = code((height[i + s] - height[i - n]) / ((s + n) / cols * cell));
      const [a, b, d] = colors[rock[i]];
      paint[4 * i] = a; paint[4 * i + 1] = b; paint[4 * i + 2] = d; paint[4 * i + 3] = 255;
    }
  }
  const smooth = texture => Object.assign(texture, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
  const stack = values => {
    const texture = new THREE.DataArrayTexture(halves(values), info.gridCols, info.gridRows, info.layers);
    return Object.assign(texture, { format: THREE.RedFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
  };
  const stops = RAMP.split(" ").map(rgb), key = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255 * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(t));
    key.set([...stops[k].map((v, j) => Math.round(v + (stops[k + 1][j] - v) * (t - k))), 255], i * 4);
  }
  const square = hex => new THREE.Vector3(...rgb(hex).map(v => (v / 255) ** 2));
  const uniforms = {
    uHeight: { value: heights(height, cols, rows, m => m - DATUM) }, uNormal: { value: smooth(data2d(slope, cols, rows, THREE.RGFormat, THREE.UnsignedByteType)) },
    uColor: { value: smooth(data2d(paint, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType)) }, uRamp: { value: data2d(key, 256, 1, THREE.RGBAFormat, THREE.UnsignedByteType) },
    uTops: { value: stack(data.tops) }, uFlat: { value: stack(data.flat) }, uRock: { value: ROCK.map(([, hex]) => square(hex)) },
    uFrame: { value: new THREE.Vector4(...frame) }, uCoarse: { value: new THREE.Vector3(info.gridCols, info.gridRows, info.grid / 1000) }, uCell: { value: cell / 1000 },
    uState: { value: new THREE.Vector4(12, 1, 1, 1) }, uLift: { value: 2 }, uCut: { value: new THREE.Vector3(...ACROSS, 1e6) }, uFloor: { value: FLOOR[1] },
    uTone: { value: 0 }, uHaze: { value: 100 }, uGhost: { value: 0 }, uPaper: { value: square("f3ecdf") }, uSun: { value: new THREE.Vector3(-.72, .66, .22).normalize() },
    uEnds: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }
  };
  const land = terrain(new THREE.ShaderMaterial({ uniforms, vertexShader: landVertex, fragmentShader: landFragment }), frame, { small: small ? 3.2 : 1.6, levels: small ? 5 : 6, low: -14, high: 14 });
  scene.add(land);

  // Four sides, the cut and the ghost above the cut, each with 700 columns.
  const N = 700, corners = [], face = [], index = [];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i <= N; i++) for (const v of [0, 1]) { corners.push(i / N, v, 0); face.push(f); }
    for (let i = 0; i < N; i++) { const a = (f * (N + 1) + i) * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const strip = (from, count, more) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
    geometry.setAttribute("aFace", new THREE.Float32BufferAttribute(face, 1));
    geometry.setIndex(index);
    geometry.setDrawRange(from * N * 6, count * N * 6);
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader: faceVertex, fragmentShader: faceFragment, side: THREE.DoubleSide, ...more }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const [l, t, r, b] = [frame[0], frame[1], frame[0] + width, frame[1] + depth];
  [[l, b, r, b], [r, b, r, t], [r, t, l, t], [l, t, l, b]].forEach((e, i) => uniforms.uEnds.value[i].set(...e));
  strip(0, 4);
  const wall = strip(4, 1), ghost = strip(5, 1, { transparent: true, depthWrite: false });
  wall.visible = ghost.visible = false;

  // Where the cut line enters and leaves the block. part runs from 0 at the southwest to 1 at the northeast.
  const reach = [[l, t], [r, t], [r, b], [l, b]].map(([x, z]) => x * ACROSS[0] + z * ACROSS[1]), near = Math.max(...reach), far = Math.min(...reach);
  function cutEnds(d) {
    const px = ACROSS[0] * d, pz = ACROSS[1] * d;
    let from = -1e9, to = 1e9;
    for (const [p, a, low, high] of [[px, ALONG[0], l, r], [pz, ALONG[1], t, b]]) {
      const u = (low - p) / a, v = (high - p) / a;
      from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v));
    }
    to = Math.max(from, to);
    return [px + ALONG[0] * from, pz + ALONG[1] * from, px + ALONG[0] * to, pz + ALONG[1] * to];
  }
  function setCut(part) {
    cut = part;
    wall.visible = ghost.visible = part !== null;
    const d = part === null ? 1e6 : near + (far - near) * part;
    uniforms.uCut.value.z = d;
    if (part !== null) for (const i of [4, 5]) uniforms.uEnds.value[i].set(...cutEnds(d));
    draw();
  }
  const cutAway = (x, z) => cut !== null && x * ACROSS[0] + z * ACROSS[1] > uniforms.uCut.value.z;

  function setState(next) {
    state = next;
    uniforms.uState.value.set(next.layer, next.bend, next.real, next.wear);
    uniforms.uFloor.value = FLOOR[0] + (FLOOR[1] - FLOOR[0]) * next.bend;
    uniforms.uGhost.value = next.bend < 1 ? 0 : 1;
    draw();
  }
  const lift = m => (m - DATUM) / 1000 * uniforms.uLift.value;
  const topAt = (x, y) => lift(data.heightAt(state, x, y) ?? DATUM);

  function tag(text, x, y, kind, more) {
    const element = document.createElement("span");
    element.className = kind;
    element.textContent = text;
    if (more) element.append(Object.assign(document.createElement("small"), { textContent: more }));
    layer.append(element);
    labels.push({ element, x, y, w: element.offsetWidth, kind });
  }

  // A view is a target, the direction the camera looks, a pitch and a distance.
  function pose() {
    const o = camera.position.clone().sub(controls.target), dist = o.length();
    return { x: controls.target.x, y: controls.target.y, z: controls.target.z, dist, pitch: Math.asin(o.y / dist) / RAD, turn: Math.atan2(-o.x, o.z) / RAD };
  }
  function aim(v) {
    controls.target.set(v.x, v.y, v.z);
    const flat = Math.cos(v.pitch * RAD) * v.dist;
    camera.position.set(v.x - Math.sin(v.turn * RAD) * flat, v.y + Math.sin(v.pitch * RAD) * v.dist, v.z + Math.cos(v.turn * RAD) * flat);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  }
  function place(v) {
    aim(v);
    controls.update();
    draw();
  }
  // The whole block, sized to the part of the window that no panel covers.
  // With part, only what a cut there leaves counts, and the missing rock above it needs room too.
  function home(turn = -28, pitch = 31, part = null) {
    const before = pose(), v = { x: 0, y: 0, z: 0, turn, pitch, dist: 220 };
    let spots = [[l, t], [r, t], [r, b], [l, b]], peak = lift(2600);
    if (part !== null) {
      const d = near + (far - near) * part, [x0, z0, x1, z1] = cutEnds(d);
      spots = [...spots.filter(([x, z]) => x * ACROSS[0] + z * ACROSS[1] < d), [x0, z0], [x1, z1]];
      peak = lift(3900);
    }
    for (let round = 0; round < 8; round++) {
      aim(v);
      let left = 1e9, right = -1e9, top = 1e9, bottom = -1e9;
      for (const [x, z] of spots) for (const y of [lift(FLOOR[1]), peak]) {
        point.set(x, y, z).project(camera);
        const px = (point.x + 1) * wide / 2, py = (1 - point.y) * tall / 2;
        left = Math.min(left, px); right = Math.max(right, px); top = Math.min(top, py); bottom = Math.max(bottom, py);
      }
      const scale = 2 * v.dist * Math.tan(camera.fov / 2 * RAD) / tall, a = turn * RAD;
      const across = ((left + right) / 2 - (free.left + free.right) / 2) * scale, ahead = -((top + bottom) / 2 - (free.top + free.bottom) / 2) * scale / Math.sin(pitch * RAD);
      v.x += Math.cos(a) * across + Math.sin(a) * ahead;
      v.z += Math.sin(a) * across - Math.cos(a) * ahead;
      v.dist = Math.min(FARTHEST, Math.max(60, v.dist * Math.max((right - left) / (free.right - free.left), (bottom - top) / (free.bottom - free.top))));
    }
    aim(before);
    return v;
  }
  const spot = ({ x, y, view }) => ({ x: sceneX(x), y: topAt(x, y), z: sceneZ(y), ...view, dist: view.dist * (wide < 700 ? 1.5 : 1) * 1.9 });
  function between(a, b, t) {
    const v = {};
    for (const key of Object.keys(b)) {
      let delta = b[key] - a[key];
      if (key === "turn") delta -= 360 * Math.round(delta / 360);
      v[key] = a[key] + delta * t;
    }
    v.dist = a.dist * (b.dist / a.dist) ** t;
    return v;
  }
  // Each kind of change has its own slot, so a new camera move does not freeze a color change halfway.
  const motions = new Map();
  function animate(slot, seconds, step, done = () => {}) {
    stop(slot);
    if (reduced.matches) {
      step(1);
      done();
      return draw();
    }
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, Math.max(0, (now - start) / 1000 / seconds));
      if (t < 1) motions.set(slot, requestAnimationFrame(tick)); else motions.delete(slot);
      step(t);
      draw();
      if (t === 1) done();
    }
    motions.set(slot, requestAnimationFrame(tick));
  }
  function stop(slot) {
    cancelAnimationFrame(motions.get(slot));
    motions.delete(slot);
  }
  let goal = null; // where the zoom buttons are heading, so quick presses add up
  function go(to, seconds = 2.2) {
    const from = pose();
    goal = null;
    animate("view", seconds, t => place(between(from, to, ease(t))), () => { goal = null; });
  }
  function zoom(factor) {
    const v = pose(), dist = Math.min(FARTHEST, Math.max(3, (motions.has("view") && goal || v.dist) * factor));
    go({ ...v, dist }, .35);
    if (motions.has("view")) goal = dist;
  }

  // March along the sight line until it goes below the surface or meets the cut.
  function pick(px, py) {
    mouse.set(px / wide * 2 - 1, 1 - py / tall * 2);
    ray.setFromCamera(mouse, camera);
    const { origin, direction } = ray.ray;
    const at = d => [origin.x + direction.x * d, origin.y + direction.y * d, origin.z + direction.z * d];
    const under = d => {
      const [x, y, z] = at(d), mx = mapX(x), my = mapY(z);
      if (cutAway(x, z)) return false;
      const h = data.heightAt(state, mx, my);
      return h !== null && y < lift(h) && y > lift(uniforms.uFloor.value);
    };
    const span = controls.getDistance() * 2.6, step = span / 700;
    for (let d = step; d < span; d += step) {
      if (!under(d)) continue;
      let a = d - step, c = d;
      for (let i = 0; i < 10; i++) under((a + c) / 2) ? c = (a + c) / 2 : a = (a + c) / 2;
      const [x, y, z] = at(c), mx = mapX(x), my = mapY(z), h = y / uniforms.uLift.value * 1000 + DATUM, top = data.heightAt(state, mx, my);
      return { x: mx, y: my, h, top, face: top - h > 25 };
    }
    return null;
  }

  function tags() {
    const taken = [], order = { peak: 0, area: 1, town: 2 };
    for (const label of [...labels].sort((a, b) => order[a.kind] - order[b.kind])) {
      const wx = sceneX(label.x), wz = sceneZ(label.y);
      point.set(wx, topAt(label.x, label.y), wz).project(camera);
      const x = (point.x + 1) * wide / 2, y = (1 - point.y) * tall / 2, half = label.w / 2 + 8;
      const show = state.wear > .97 && !cutAway(wx, wz) && point.z < 1 && x - half > free.left - 30 && x + half < free.right + 40 && y > free.top - 20 && y < free.bottom + 10 && !taken.some(o => Math.abs(o.x - x) < o.half + half && Math.abs(o.y - y) < 34);
      label.element.style.visibility = show ? "visible" : "hidden";
      if (!show) continue;
      taken.push({ x, y, half });
      label.element.style.transform = `translate(${(x - label.w / 2).toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
  function draw() {
    if (!queued) queued = requestAnimationFrame(render);
  }
  function render() {
    queued = 0;
    if (!state) return;
    const dist = controls.getDistance();
    // Keep the camera above the ground.
    const low = topAt(mapX(camera.position.x), mapY(camera.position.z)) + .25;
    if (camera.position.y < low && !cutAway(camera.position.x, camera.position.z)) camera.position.y = low;
    uniforms.uHaze.value = Math.max(26, dist * 1.25);
    camera.near = Math.max(.05, dist * .02);
    camera.far = dist * 3 + 160;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    land.choose(camera, 0, tall / 300);
    tags();
    renderer.render(scene, camera);
  }
  function resize() {
    wide = root.clientWidth;
    tall = root.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, wide * tall > 2.5e6 ? 1.25 : 1.75));
    renderer.setSize(wide, tall, false);
    camera.aspect = wide / tall;
    camera.setViewOffset(wide, tall, (wide - free.left - free.right) / 2, (tall - free.top - free.bottom) / 2, wide, tall);
    camera.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(root);
  let held;
  controls.addEventListener("start", () => { stop("view"); touched(); held = pose(); });
  // A tap for a tip can shift the view by a hair. Only a real move gives up the fitted view.
  controls.addEventListener("end", () => {
    const v = pose();
    if (Math.abs(v.turn - held.turn) > 1.5 || Math.abs(v.pitch - held.pitch) > 1.5 || Math.abs(v.dist / held.dist - 1) > .01 || Math.hypot(v.x - held.x, v.z - held.z) > v.dist * .01) moved();
  });
  canvas.addEventListener("wheel", moved, { passive: true });
  controls.addEventListener("change", draw);
  let hover = 0, pressed;
  canvas.addEventListener("pointermove", event => {
    if (event.pointerType === "touch" || event.buttons || hover) return;
    hover = requestAnimationFrame(() => {
      hover = 0;
      if (!motions.size) hovered(pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY);
    });
  });
  canvas.addEventListener("pointerleave", () => hovered(null));
  canvas.addEventListener("pointerdown", event => { pressed = [event.offsetX, event.offsetY]; });
  canvas.addEventListener("click", event => {
    if (pressed && Math.hypot(event.offsetX - pressed[0], event.offsetY - pressed[1]) < 5) hovered(pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY);
  });
  canvas.addEventListener("keydown", event => {
    const turn = { ArrowLeft: -6, ArrowRight: 6 }[event.key], tip = { ArrowUp: 4, ArrowDown: -4 }[event.key], close = { "+": .8, "=": .8, "-": 1.25 }[event.key];
    if (!turn && !tip && !close && event.key !== "Home") return;
    event.preventDefault();
    stop("view");
    touched();
    if (event.key === "Home") return whole();
    moved();
    const v = pose();
    if (event.shiftKey && (turn || tip)) {
      const a = v.turn * RAD, across = (turn || 0) / 60 * v.dist, ahead = (tip || 0) / 40 * v.dist;
      v.x += Math.cos(a) * across + Math.sin(a) * ahead;
      v.z += Math.sin(a) * across - Math.cos(a) * ahead;
    } else {
      v.turn += turn || 0;
      v.pitch = Math.min(88, Math.max(5, v.pitch + (tip || 0)));
      v.dist = Math.min(FARTHEST, Math.max(3, v.dist * (close || 1)));
    }
    place(v);
  });
  resize();
  return { home, spot, pose, place, go, zoom, animate, stop, draw, pick, tag, setState, setCut, uniforms, renderer,
    reduced: () => reduced.matches, moving: slot => motions.has(slot), room(space) { free = space; resize(); } };
}
