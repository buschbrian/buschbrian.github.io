import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ground } from "./ground.js";
import { lines } from "./lines.js";

const RAD = Math.PI / 180, SKY = [.867, .893, .925];
export const ease = t => t * t * (3 - 2 * t);
const vec = ([x, y, z]) => new THREE.Vector3(x, z, -y);

export function stage(root, { small, hovered, clicked, touched, plain }) {
  const low = { gap: 25 }, canvas = root.querySelector("canvas"), layer = root.querySelector(".labels");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.75 : 2));
  renderer.setClearColor(new THREE.Color().setRGB(...SKY, THREE.LinearSRGBColorSpace));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the shaders write screen colors
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, 5, 60000);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: .12, minDistance: 120, maxDistance: 42000, maxPolarAngle: 86 * RAD, zoomToCursor: true, zoomSpeed: .9, screenSpacePanning: false });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const sun = new THREE.Vector3(Math.sin(-50 * RAD) * Math.cos(42 * RAD), Math.sin(42 * RAD), -Math.cos(-50 * RAD) * Math.cos(42 * RAD));
  const sky = { value: new THREE.Vector3(...SKY) }, far = { value: 40000 };
  const land = { uLook: { value: 0 }, uContour: { value: 1 }, uFar: far, uSun: { value: sun }, uSky: sky, uFocus: { value: new THREE.Vector4(0, 0, 4000, 6000) } };
  const shared = { uSize: { value: new THREE.Vector2(1, 1) }, uFar: far, uSky: sky, uTime: { value: 0 }, uPick: { value: -1 }, uHover: { value: -1 } };
  const sets = {
    hachures: lines(shared, { width: .8, lift: 4, dash: true, order: 1 }),
    lifts: lines(shared, { width: 1, lift: 14, order: 2 }),
    runs: lines(shared, { width: small ? 1.3 : 2.1, ground: 2.2, lift: 7, order: 3, dim: .3, picks: true, under: { pad: 1.1, color: [1, 1, 1] } }),
    trace: lines(shared, { width: 1.7, ground: 1.2, lift: 8, order: 4, under: { pad: 1.2, color: [1, 1, 1] } }),
    trails: lines(shared, { width: 1.1, ground: .35, lift: 7, order: 5, under: { pad: .9, color: [1, 1, 1] } }),
    fall: lines(shared, { width: 2.6, ground: 1.6, lift: 9, order: 5, under: { pad: 1.6, color: [1, 1, 1] } }),
    snow: lines(shared, { width: 2.6, ground: 1.6, lift: 9, order: 6, under: { pad: 1.6, color: [1, 1, 1] } })
  };
  for (const s of Object.values(sets)) scene.add(s.group);

  let earth = null, place = null, reach = 5000, dirty = 3, tags = [], room = { left: 0, top: 0, right: 1, bottom: 1, blocks: [] }, quiet = true, bare = false;
  const motions = new Map(), dots = new Map();
  const draw = (frames = 2) => { dirty = Math.max(dirty, frames); };

  function open(where, wide) {
    earth?.dispose();
    if (earth) scene.remove(earth.group);
    place = where;
    reach = wide;
    land.uFocus.value.set(0, 0, wide * 1.05, wide * 1.9);
    earth = ground(place, { small, uniforms: land, changed: () => draw(3) });
    scene.add(earth.group);
    for (const s of Object.values(sets)) s.clear();
    for (const name of [...dots.keys()]) dot(name, null);
    clearTags();
    draw(4);
  }

  // Put the camera so that a box of points fills the part of the window that no panel covers.
  function fit(points, { turn, pitch = 32, pad = 1.12 } = {}) {
    const middle = points.reduce((s, p) => s.add(vec(p)), new THREE.Vector3()).divideScalar(points.length);
    const back = new THREE.Vector3(Math.sin(turn * RAD) * Math.cos(pitch * RAD), Math.sin(pitch * RAD), -Math.cos(turn * RAD) * Math.cos(pitch * RAD));
    const right = new THREE.Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
    const w = canvas.clientWidth, h = canvas.clientHeight, tall = Math.tan(camera.fov * RAD / 2), wide = tall * w / h;
    // Edges of the free part, from -1 to 1.
    const l = room.left / w * 2 - 1, r = room.right / w * 2 - 1, b = 1 - room.bottom / h * 2, t = 1 - room.top / h * 2;
    const spots = points.map(p => { const d = vec(p).sub(middle); return [d.dot(right), d.dot(up), d.dot(back)]; });
    let away = 3 * Math.max(100, ...spots.map(s => Math.hypot(...s))), sx = 0, sy = 0;
    // Slide and step back until every point is inside.
    for (let i = 0; i < 60; i++) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y, z] of spots) {
        const d = Math.max(20, away - z), px = (x - sx) / d / wide, py = (y - sy) / d / tall;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
      const need = Math.max((x1 - x0) / (r - l), (y1 - y0) / (t - b)) * pad;
      sx += ((x0 + x1) / 2 - (l + r) / 2) * away * wide;
      sy += ((y0 + y1) / 2 - (b + t) / 2) * away * tall;
      away = Math.min(40000, Math.max(200, away * (1 + (need - 1) * .7)));
    }
    const target = middle.clone().addScaledVector(right, sx).addScaledVector(up, sy);
    return { target, eye: target.clone().addScaledVector(back, away) };
  }
  function put({ target, eye }) {
    controls.target.copy(target);
    camera.position.copy(eye);
    controls.update();
    draw();
  }
  function go(to, seconds = 2) {
    if (reduced.matches || !seconds) { stop("view"); return put(to); }
    const a = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)), b = new THREE.Spherical().setFromVector3(to.eye.clone().sub(to.target));
    const from = controls.target.clone(), spin = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta)), move = new THREE.Spherical();
    animate("view", seconds, t => {
      const e = ease(t), target = from.clone().lerp(to.target, e);
      move.set(Math.exp(Math.log(a.radius) + (Math.log(b.radius) - Math.log(a.radius)) * e), a.phi + (b.phi - a.phi) * e, a.theta + spin * e);
      put({ target, eye: new THREE.Vector3().setFromSpherical(move).add(target) });
    });
  }
  function animate(name, seconds, step, done = () => {}) {
    stop(name);
    if (reduced.matches || !seconds) { step(1); done(); return draw(); }
    motions.set(name, { start: performance.now(), seconds, step, done });
    draw();
  }
  const stop = name => motions.delete(name);

  function label(text, x, y, z, kind) {
    const e = Object.assign(document.createElement("span"), { textContent: text, className: kind });
    layer.append(e);
    tags.push({ e, spot: vec([x, y, z]), kind });
  }
  function clearTags(kind) {
    tags = tags.filter(t => kind && t.kind !== kind || (t.e.remove(), false));
  }
  // A dot that rides on a line.
  function dot(name, spot, color = "#111") {
    let d = dots.get(name);
    if (!spot) { d?.e.remove(); dots.delete(name); return draw(); }
    if (!d) { d = { e: Object.assign(document.createElement("i"), { className: "dot" }) }; layer.append(d.e); dots.set(name, d); }
    d.e.style.background = color;
    d.spot = vec(spot);
    draw();
  }
  const seat = new THREE.Vector3();
  function onScreen(spot) {
    seat.copy(spot).project(camera);
    return seat.z < 1 && Math.abs(seat.x) < 1.05 && Math.abs(seat.y) < 1.05 ? [(seat.x + 1) / 2 * canvas.clientWidth, (1 - seat.y) / 2 * canvas.clientHeight] : null;
  }
  function hiddenBy(spot) {
    const { x, y, z } = camera.position, far = spot.distanceTo(camera.position), n = 28;
    for (let i = 2; i < n - 1; i++) {
      const t = i / n, h = earth.height(x + (spot.x - x) * t, -(z + (spot.z - z) * t));
      if (h !== null && h > y + (spot.y - y) * t + 12 + far * .002) return true;
    }
    return false;
  }
  const RANK = { peak: 0, lift: 2, note: -2 };
  let looked = 0;
  function labels(now) {
    // Whether a hill hides a label takes many steps to find out, so that is checked a few times a second.
    const look = now - looked > 140, taken = [...room.blocks]; // no label goes under a panel or a button
    if (look) looked = now;
    for (const t of [...tags].sort((a, b) => (RANK[a.kind] ?? 1) - (RANK[b.kind] ?? 1))) {
      const at = onScreen(t.spot);
      if (look || t.hidden === undefined) t.hidden = !at || hiddenBy(t.spot);
      let show = Boolean(at) && at[0] > 4 && at[1] > room.top && at[1] < room.bottom && !t.hidden;
      if (show) {
        t.w ??= t.e.offsetWidth || 80;
        const box = [at[0] - t.w / 2 - 6, at[1] - 30, at[0] + t.w / 2 + 6, at[1] + 6];
        show = box[0] > 0 && box[2] < canvas.clientWidth && !taken.some(o => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]);
        if (show) { taken.push(box); t.e.style.transform = `translate(${at[0]}px, ${at[1]}px) translate(-50%, -100%)`; }
      }
      t.e.classList.toggle("on", show);
    }
  }
  function moveDots() {
    for (const { e, spot } of dots.values()) {
      const at = onScreen(spot);
      e.hidden = !at;
      if (at) e.style.transform = `translate(${at[0]}px, ${at[1]}px) translate(-50%, -50%)`;
    }
  }

  // The place on the ground under the pointer.
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  function pick(px, py) {
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(mouse.set((px - box.left) / box.width * 2 - 1, 1 - (py - box.top) / box.height * 2), camera);
    const { origin: o, direction: d } = ray.ray;
    let last = 0;
    for (let s = 30; s < 45000; s *= 1.012) {
      const h = earth?.height(o.x + d.x * s, -(o.z + d.z * s));
      if (h != null && o.y + d.y * s < h) {
        let a = last, b = s;
        for (let i = 0; i < 14; i++) { const m = (a + b) / 2, g = earth.height(o.x + d.x * m, -(o.z + d.z * m)); if (o.y + d.y * m < g) b = m; else a = m; }
        // How many meters one pixel covers there.
        return { x: o.x + d.x * b, y: -(o.z + d.z * b), z: o.y + d.y * b, pixel: b * 2 * Math.tan(camera.fov * RAD / 2) / box.height };
      }
      last = s;
    }
    return null;
  }

  let down = null, moved = 0;
  canvas.addEventListener("pointerdown", e => { down = [e.clientX, e.clientY]; stop("view"); touched(); });
  canvas.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse" || e.buttons) return hovered(null);
    cancelAnimationFrame(moved);
    moved = requestAnimationFrame(() => hovered(pick(e.clientX, e.clientY), e.clientX, e.clientY));
  });
  canvas.addEventListener("pointerleave", () => { cancelAnimationFrame(moved); hovered(null); });
  canvas.addEventListener("pointerup", e => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) clicked(pick(e.clientX, e.clientY), e.clientX, e.clientY);
    down = null;
  });
  canvas.addEventListener("wheel", () => { stop("view"); touched(); }, { passive: true });
  canvas.addEventListener("keydown", e => {
    const turn = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
    if (turn) {
      e.preventDefault();
      stop("view");
      const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      s.theta += turn[0] * RAD;
      s.phi = Math.min(86 * RAD, Math.max(4 * RAD, s.phi + turn[1] * RAD));
      put({ target: controls.target, eye: new THREE.Vector3().setFromSpherical(s).add(controls.target) });
    } else if (e.key === "+" || e.key === "=") zoom(.8);
    else if (e.key === "-") zoom(1.25);
  });
  function zoom(by) {
    const away = camera.position.clone().sub(controls.target);
    away.setLength(Math.min(controls.maxDistance, Math.max(controls.minDistance, away.length() * by)));
    go({ target: controls.target.clone(), eye: controls.target.clone().add(away) }, .35);
  }
  controls.addEventListener("change", () => draw());

  function size() {
    const w = root.clientWidth, h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    shared.uSize.value.set(w / 2, h / 2);
    for (const t of tags) t.w = undefined;
    draw(3);
  }
  new ResizeObserver(size).observe(root);
  size();

  // On a slow device, draw fewer pixels while the picture moves too slowly.
  let slow = 0, ratio = Math.min(devicePixelRatio, small ? 1.75 : 2);
  function save(moving, gap) {
    if (!moving || gap > 200) return;
    slow = Math.max(0, slow + (gap > 26 ? 1 : -.5));
    if (slow < 24 || ratio <= 1) return;
    slow = 0;
    ratio = Math.max(1, ratio * .75);
    renderer.setPixelRatio(ratio);
    size();
  }

  let last = 0, awake = performance.now();
  for (const kind of ["pointerdown", "pointermove", "wheel", "keydown"]) addEventListener(kind, () => { awake = performance.now(); }, { passive: true });
  function tick(now) {
    requestAnimationFrame(tick);
    for (const [name, m] of motions) {
      const t = Math.min(1, Math.max(0, now - m.start) / 1000 / m.seconds); // a frame can be older than the start
      m.step(t);
      if (t === 1 && motions.get(name) === m) { motions.delete(name); m.done(); }
    }
    controls.update();
    // The page draws only when something changes. The slow pulse on the fall lines gets by with 30 frames a second,
    // and it rests when nobody has touched the page for a while.
    const pulse = !reduced.matches && sets.hachures.group.visible && !document.hidden && now - awake < 20000, busyNow = dirty > 0 || motions.size > 0;
    if (!earth || !(busyNow || !quiet || (pulse && now - last > 30))) return;
    dirty = Math.max(0, dirty - 1);
    if (pulse) shared.uTime.value += Math.min(.05, (now - last) / 1000);
    save(busyNow, now - last);
    last = now;
    const floor = earth.height(camera.position.x, -camera.position.z);
    if (floor !== null && camera.position.y < floor + low.gap) camera.position.y = floor + low.gap;
    const away = camera.position.distanceTo(controls.target);
    camera.near = Math.max(4, away * .02);
    far.value = Math.max(26000, away * 4);
    camera.far = far.value * 1.5;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const state = earth.choose(camera, reach, small ? 1.2 : 1.55);
    quiet = state.waiting === 0;
    if (bare !== state.plain > state.shown / 2) { bare = !bare; plain(bare); }
    renderer.render(scene, camera);
    labels(now);
    moveDots();
  }
  requestAnimationFrame(tick);

  return { scene, low, reduced, open, fit, put, go, animate, stop, zoom, label, clearTags, dot, pick, draw, sets, land, shared, camera, controls, renderer, room: r => { room = r; draw(); }, height: (x, y) => earth?.height(x, y) ?? null, state: () => ({ tiles: earth?.count(), quiet }) };
}
