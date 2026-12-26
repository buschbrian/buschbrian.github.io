import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { boundary, LINE_REACH, lines, relief, RINGS, shapes } from "./land.js";
import { crowd } from "./crowd.js";
import { beams, drive, marks } from "./drives.js";
import { copyFragment, landFragment, screenVertex, showFragment } from "./shaders.js";
import { STEP } from "./model.js";

const RAD = Math.PI / 180, NEAREST = 25, FARTHEST = 2400;
const RISE = 5;     // km of height for each 15 minutes
const TALL = 11;    // vertical scale of the real terrain
const LOW = .6;     // km above sea level at the bottom of the real terrain
const FLOOR = 9;    // rings below the block with all five parks: its lowest step is 2 h 45 min
const RAMP = ["35507d", "2b7191", "22958a", "5cc07f", "f2d15c"];
const FRAMES = 20;  // pictures averaged after the view comes to rest
const rgb = hex => new THREE.Vector3(...[0, 2, 4].map(i => parseInt(hex.replace("#", "").slice(i, i + 2), 16) / 255));
const square = hex => rgb(hex).multiply(rgb(hex));
const ease = t => t * t * (3 - 2 * t), clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export async function createScene(canvas, land, { reduced = false, small = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  renderer.autoClear = false;
  const gl = renderer.getContext();
  gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 4000), controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { minDistance: NEAREST, maxDistance: FARTHEST, maxPolarAngle: 84 * RAD, screenSpacePanning: false, zoomToCursor: true, zoomSpeed: .8, enableDamping: !reduced, dampingFactor: .14 });
  const { w, h, x0, ytop, parks } = land, forms = shapes(land);
  const spotOf = name => { const { xy: [x, y] } = land.origins.find(o => o.park === name); return [x - x0, ytop - y]; };
  const origins = parks.map(spotOf), colors = parks.map(p => rgb(land.colors[p]));
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const u = value => ({ value });

  let now = forms.get(-1), next = null, waiting = null, park = -1;
  const shared = {
    uA: u(now.field), uB: u(now.field), uGround: u(blank), uSize: u(new THREE.Vector2(w, h)), uMix: u(0), uShape: u(1), uBase: u(FLOOR), uRise: u(RISE), uTall: u(0), uLow: u(LOW), uFront: u(0),
    uPixel: u(1), uLane: u(1), uCorner: u(new THREE.Vector3(x0, 0, -ytop)), uScreen: u(new THREE.Vector2(1, 1))
  };
  const uniforms = {
    ...shared, uPeakA: u(now.peak), uPeakB: u(now.peak), uPeakGround: u(blank), uCounts: u(forms.counts()), uGlow: u(blank), uCrowd: u(0),
    uLines: u(blank), uLineReach: u(LINE_REACH), uInverse: u(new THREE.Matrix4()), uForward: u(new THREE.Matrix4()), uSun: u(new THREE.Vector3()),
    uRamp: u(RAMP.map(square)), uPark: u(new THREE.Vector3(1, 1, 1)), uParks: u(parks.map(p => square(land.colors[p]))), uOrigins: u(origins.map(p => new THREE.Vector2(...p))),
    uTop: u(1), uSheet: u(0), uSheetOn: u(0), uAll: u(1), uLeast: u(small ? .85 : .55)
  };
  const outlines = Object.values(land.outlines).flat(), border = [boundary.flat()];
  uniforms.uLines.value = lines(land, [[], [], border, outlines], small ? 2 : 3);

  // The land fills the screen from one triangle pair; everything else stands on it and uses its depth.
  const quad = new THREE.PlaneGeometry(2, 2), flat = new THREE.Camera(), plain = (fragmentShader, uniforms, more) => {
    const s = new THREE.Scene(), m = new THREE.Mesh(quad, new THREE.ShaderMaterial({ uniforms, vertexShader: screenVertex, fragmentShader, depthTest: false, depthWrite: false, ...more }));
    m.frustumCulled = false;
    s.add(m);
    return s;
  };
  const world = new THREE.Scene();
  const ground = plain(landFragment, uniforms, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
  const target = depthBuffer => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer, generateMipmaps: false });
  const frame = target(true), sum = target(false), part = new THREE.Vector2(1, 1);
  const copy = { uFrame: u(frame.texture), uPart: u(part), uAlpha: u(1) }, show = { uFrame: u(frame.texture), uPart: u(part) };
  const copying = plain(copyFragment, copy, { transparent: true }), showing = plain(showFragment, show);

  const posts = beams(shared, origins, colors), dots = marks(shared, origins, colors);
  for (const p of posts) world.add(p.mesh, p.behind);
  world.add(dots);
  let people = null, drives = [], town = null, km = null;

  let wide = 1, tall = 1, ratio = 1, speed = 1, inset = { top: 0, right: 0, bottom: 0, left: 0 };
  let touched = false, queued = 0, still = 0, gone = false, minutes = 0, aim = 0, shape = 1, last = 0, held = false;
  const after = [], motions = new Map(), point = new THREE.Vector3();

  // ---- heights on the processor, the same as in the shader ----
  function bilinear(a, x, z) {
    const c = clamp(x - .5, 0, w - 1.001), r = clamp(z - .5, 0, h - 1.001), i = Math.floor(r) * w + Math.floor(c), s = c % 1, t = r % 1;
    return (a[i] * (1 - s) + a[i + 1] * s) * (1 - t) + (a[i + w] * (1 - s) + a[i + w + 1] * s) * t;
  }
  function heightAt(x, z) {
    let steps = 0;
    const m = shared.uMix.value, k = shared.uShape.value;
    const blend = key => { const a = bilinear(now[key], x, z); return m && next ? a + (bilinear(next[key], x, z) - a) * m : a; };
    if (k > 0 && blend("edge") > 0) steps = Math.max(.04, Math.floor(clamp(blend("level"), 1, RINGS) + .5) - shared.uBase.value) * RISE;
    if (k === 1) return steps;
    const real = km ? Math.max(0, bilinear(km, x, z) - LOW) * TALL : 0;
    return real + (steps - real) * k;
  }
  const inside = (x, z) => x >= 0 && z >= 0 && x <= w && z <= h;
  const topAt = (x, y) => inside(x - x0, ytop - y) ? heightAt(x - x0, ytop - y) : 0;

  // ---- camera ----
  function pose() {
    const o = camera.position.clone().sub(controls.target), dist = o.length();
    return { x: controls.target.x, y: controls.target.y, z: controls.target.z, dist, pitch: Math.asin(clamp(o.y / dist, -1, 1)) / RAD, turn: Math.atan2(-o.x, o.z) / RAD };
  }
  function set(v) {
    controls.target.set(v.x, v.y, v.z);
    const level = Math.cos(v.pitch * RAD) * v.dist;
    camera.position.set(v.x - Math.sin(v.turn * RAD) * level, v.y + Math.sin(v.pitch * RAD) * v.dist, v.z + Math.cos(v.turn * RAD) * level);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  }
  function lens(jx = 0, jy = 0) {
    camera.aspect = wide / tall;
    camera.setViewOffset(wide, tall, (inset.right - inset.left) / 2 + jx, (inset.bottom - inset.top) / 2 + jy, wide, tall);
  }
  function place(v) {
    const smooth = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    set(v);
    controls.update();
    controls.enableDamping = smooth;
    draw();
  }
  // Move and zoom until a set of spots fills the part of the window that no card covers.
  function fit(spots, { turn, pitch, pad = 1 }) {
    const before = pose(), all = spots.map(([x, y, lift]) => [x, lift ?? topAt(x, y), -y]);
    const middle = k => (Math.min(...all.map(s => s[k])) + Math.max(...all.map(s => s[k]))) / 2;
    const v = { x: middle(0), y: middle(1), z: middle(2), turn, pitch, dist: 1200 }, right = new THREE.Vector3(), up = new THREE.Vector3();
    const free = { left: inset.left, right: wide - inset.right, top: inset.top, bottom: tall - inset.bottom };
    lens();
    camera.updateProjectionMatrix();
    for (let round = 0; round < 12; round++) {
      set(v);
      let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
      for (const s of all) {
        point.set(...s).project(camera);
        const px = (point.x + 1) * wide / 2, py = (1 - point.y) * tall / 2;
        l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py);
      }
      const scale = 2 * v.dist * Math.tan(camera.fov / 2 * RAD) / tall, dx = ((l + r) / 2 - (free.left + free.right) / 2) * scale, dy = -((t + b) / 2 - (free.top + free.bottom) / 2) * scale;
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      v.x += right.x * dx + up.x * dy; v.y += right.y * dx + up.y * dy; v.z += right.z * dx + up.z * dy;
      v.dist = clamp(v.dist * pad * Math.max((r - l) / Math.max(80, free.right - free.left), (b - t) / Math.max(80, free.bottom - free.top)), NEAREST, FARTHEST);
    }
    set(before);
    return v;
  }
  // The way to look down into the pit so that no wall hides its floor.
  function open(x, y, turn, pitch, highest = 68, most = 50) {
    const height = topAt(x, y) + .5, clear = (turn, pitch) => {
      const flat = Math.cos(pitch * RAD), up = Math.sin(pitch * RAD);
      for (let d = 1; height + up * d < RINGS * RISE; d += 1) if (topAt(x - Math.sin(turn * RAD) * flat * d, y - Math.cos(turn * RAD) * flat * d) > height + up * d) return false;
      return true;
    };
    for (let p = pitch; p <= highest; p += 3) for (const off of [0, 12, -12, 24, -24, 36, -36, 50, -50]) if (Math.abs(off) <= most && clear(turn + off, p)) return [turn + off, p];
    return [turn, highest];
  }
  const narrow = () => (wide - inset.left - inset.right) / (tall - inset.top - inset.bottom) < .9;
  const around = (x, y, distance, turn, pitch) => ({ x, y: topAt(x, y), z: -y, dist: distance * (narrow() ? 1.35 : 1), turn, pitch });
  function view(name) {
    if (typeof name === "object") {
      const v = pose();
      return { x: name.x, y: topAt(name.x, name.y), z: -name.y, dist: name.distance ?? v.dist, turn: name.turn ?? v.turn, pitch: name.tilt ?? v.pitch };
    }
    if (name === "front") return around(16, 52, 285, 26, 30);
    if (name === "floor") return around(0, -124, 215, ...open(0, -128, 36, 42));
    if (name.startsWith("park:")) { const [x, z] = origins[+name.slice(5)]; return around(x + x0, ytop - z, 270, ...open(x + x0, ytop - z, -18, 40)); }
    // Utah and the steps around it.
    const spots = [...boundary];
    for (let x = -230; x <= 310; x += 18) for (let y = -350; y <= 240; y += 18) if (topAt(x, y) > 0) spots.push([x, y]);
    const first = narrow() ? 52 : 43;
    if (park < 0 || shared.uShape.value < .5) return fit(spots, { turn: -16, pitch: first, pad: 1.03 });
    const [x, z] = origins[park], [turn, pitch] = open(x + x0, ytop - z, -16, 48, 60, 24);
    return fit(spots, { turn, pitch, pad: 1.03 });
  }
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

  // ---- motion: each kind of change has its own slot ----
  function animate(slot, seconds, step, done = () => {}) {
    motions.delete(slot);
    if (reduced || !(seconds > 0)) { step(1); done(); return draw(); }
    motions.set(slot, { start: 0, seconds, step, done });
    draw();
  }
  function advance(time) {
    const dt = last ? Math.min(.1, (time - last) / 1000) : .016;
    let busy = false;
    for (const [slot, m] of [...motions]) {
      m.start ||= time;
      const t = Math.min(1, (time - m.start) / 1000 / m.seconds);
      m.step(t);
      if (t >= 1) { if (motions.get(slot) === m) motions.delete(slot); m.done(); }
      busy = true;
    }
    if (minutes !== aim) {
      minutes = reduced || Math.abs(aim - minutes) < .2 ? aim : minutes + (aim - minutes) * (1 - Math.exp(-dt * 9));
      busy = true;
    }
    // The land lights up when the sheet passes it, not before.
    const goal = land.step(minutes === aim ? aim : minutes + .3) / STEP, front = shared.uFront;
    if (front.value !== goal) {
      front.value = reduced || Math.abs(goal - front.value) < .01 ? goal : front.value + (goal - front.value) * (1 - Math.exp(-dt * 10));
      busy = true;
    }
    return busy;
  }

  // ---- drawing: a quick picture while something moves, then an average of several for smooth edges and soft shadow ----
  const ask = () => { if (!queued && !gone && !document.hidden) queued = requestAnimationFrame(render); };
  function draw() {
    still = 0;
    ask();
  }
  const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
  function sun(i) {
    const a = 6.283 * halton(i, 5), r = Math.sqrt(halton(i, 7)) * (i ? 3.2 : 0), az = (302 + r * Math.cos(a)) * RAD, high = (37 + r * Math.sin(a)) * RAD;
    uniforms.uSun.value.set(Math.sin(az) * Math.cos(high), Math.sin(high), -Math.cos(az) * Math.cos(high));
  }
  let slow = 0;
  function render(time) {
    queued = 0;
    if (gone) return;
    let busy = advance(time);
    if (controls.enableDamping && !motions.has("view")) busy = controls.update() || busy;
    busy ||= held;
    // Fewer pixels while moving if the graphics card can't keep up.
    if (busy && last && time - last < 200) {
      if (time - last > 24) slow++; else slow = Math.max(0, slow - .5);
      if (slow > 6 && speed > .45) { speed = Math.max(.45, speed * .8); slow = 0; }
    }
    last = busy ? time : 0;
    if (busy) still = 0;
    paint(busy);
    if (busy || ++still < FRAMES) ask();
    for (const fn of after) fn();
  }
  function paint(busy) {
    const s = shared, quick = busy ? speed : 1, W = Math.max(1, Math.round(frame.width * quick)), H = Math.max(1, Math.round(frame.height * quick));
    const dist = controls.getDistance(), over = topAt(camera.position.x, -camera.position.z) + 1.5;
    if (camera.position.y < over) camera.position.y = over;
    camera.near = Math.max(.4, dist * .02);
    camera.far = dist * 2.5 + 1200;
    const j = still && !busy ? [halton(still, 2) - .5, halton(still, 3) - .5].map(v => v * tall / H) : [0, 0];
    lens(...j);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    sun(busy ? 0 : still);
    uniforms.uForward.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uniforms.uInverse.value.copy(uniforms.uForward.value).invert();
    uniforms.uPixel.value = 2 * Math.tan(camera.fov / 2 * RAD) / H;
    s.uLane.value = 2 * Math.tan(camera.fov / 2 * RAD) / tall;
    uniforms.uTop.value = Math.max(1, km ? 3.8 * TALL * (1 - s.uShape.value) + (RINGS - s.uBase.value) * RISE * s.uShape.value : (RINGS - s.uBase.value) * RISE) + .05;
    const high = minutes / STEP + .13 - s.uBase.value;
    uniforms.uSheet.value = high * RISE;
    uniforms.uSheetOn.value = clamp(high * 1.5, 0, 1) * clamp((s.uShape.value - .5) * 2, 0, 1);
    s.uScreen.value.set(wide, tall);
    const density = H / tall, near = clamp(620 / dist, .75, 3.2);
    if (people) people.points.material.uniforms.uDot.value = 1.9 * near ** .75 * density * (small ? .75 : 1);
    dots.size.value = (small ? 12 : 15) * density;
    if (town) town.dot.size.value = (small ? 16 : 20) * density;
    posts.forEach((p, k) => { p.uniforms.uHigh.value = k === park && s.uShape.value > .5 ? clamp(dist * .12, 30, 75) : clamp(dist * .05, 5, 42); });
    if (town) town.post.uniforms.uHigh.value = clamp(dist * .07, 7, 56);

    frame.viewport.set(0, 0, W, H);
    part.set(W / frame.width, H / frame.height);
    renderer.setRenderTarget(frame);
    renderer.clear();
    renderer.render(ground, flat);
    renderer.render(world, camera);
    if (busy) show.uFrame.value = frame.texture;
    else {
      copy.uAlpha.value = 1 / (still + 1);
      renderer.setRenderTarget(sum);
      renderer.render(copying, flat);
      show.uFrame.value = sum.texture;
      part.set(1, 1);
    }
    renderer.setRenderTarget(null);
    renderer.render(showing, flat);
    lens();
    camera.updateProjectionMatrix();
  }

  // ---- the parts of the interface ----
  const tone = k => k < 0 ? new THREE.Vector3(1, 1, 1) : square(land.colors[parks[k]]);
  function strength() {
    const a = dots.geometry.attributes.aStrong;
    parks.forEach((_, k) => { const on = park < 0 || k === park; a.setX(k, on ? 1 : 0); posts[k].uniforms.uAlpha.value = on ? 1 : .22; posts[k].dim.value = on ? .3 : .06; posts[k].uniforms.uWide.value = k === park ? 3.4 : 2; });
    a.needsUpdate = true;
  }
  function setPark(k) {
    if (next) { waiting = k; return; }
    if (k === park) return;
    const before = park, from = uniforms.uPark.value.clone(), to = k < 0 ? from : tone(k), base = shared.uBase.value, floor = k < 0 ? FLOOR : 0;
    next = forms.get(k);
    park = k;
    if (before < 0) from.copy(to);
    shared.uB.value = next.field;
    uniforms.uPeakB.value = next.peak;
    strength();
    animate("land", 1.2, t => {
      const e = ease(t);
      shared.uMix.value = Math.max(e, 1e-4);
      shared.uBase.value = base + (floor - base) * e;
      uniforms.uAll.value = (before < 0 ? 1 - e : 0) + (k < 0 ? e : 0);
      uniforms.uPark.value.lerpVectors(from, to, e);
    }, () => {
      now = next;
      next = null;
      shared.uA.value = shared.uB.value = now.field;
      uniforms.uPeakA.value = uniforms.uPeakB.value = now.peak;
      shared.uMix.value = 0;
      if (waiting !== null) { const k = waiting; waiting = null; setPark(k); }
    });
  }
  function setShape(t) {
    shape = clamp(t, 0, 1);
    const from = shared.uShape.value;
    animate("shape", 1.2, e => { shared.uShape.value = from + (shape - from) * ease(e); });
  }
  function setGround(meters) {
    const r = relief(meters, w, h), start = performance.now();
    km = r.km;
    shared.uGround.value = r.ground;
    uniforms.uPeakGround.value = r.peak;
    shared.uTall.value = TALL;
    draw();
    return performance.now() - start;
  }
  function setPeople(p) {
    people = crowd(land, p, shared);
    uniforms.uGlow.value = people.glow;
    world.add(people.points);
    animate("people", .9, t => { people.points.material.uniforms.uDotOn.value = t; uniforms.uCrowd.value = t; });
  }
  function setRoads(r) {
    const old = uniforms.uLines.value;
    uniforms.uLines.value = lines(land, [r.interstate, r.highway, border, outlines], small ? 2 : 3);
    old.dispose();
    draw();
  }
  function setDrives(spot, sets) {
    motions.delete("drives");
    for (const d of drives) { world.remove(d.front, d.behind); d.front.material.dispose(); d.behind.material.dispose(); d.free(); }
    if (town) { world.remove(town.post.mesh, town.post.behind, town.dot); town.post.free(); town.dot.geometry.dispose(); }
    drives = [];
    town = null;
    if (!spot) return draw();
    const at = [spot[0] - x0, ytop - spot[1]], white = new THREE.Vector3(1, .97, .9), hours = land.times(...spot);
    town = { post: beams(shared, [at], [white])[0], dot: marks(shared, [at], [white]) };
    world.add(town.post.mesh, town.post.behind, town.dot);
    // Drives share roads near the town, so each keeps its own lane on the screen.
    (sets ?? []).forEach((line, k) => {
      if (!line || line.length < 2) return;
      const d = drive(shared, line.map(([x, y]) => [x - x0, ytop - y]), colors[k], (k - 2) * 3.4);
      const time = hours?.[k];
      d.time = time && time < Infinity ? time / 60 : 5.5;
      drives.push(d);
      world.add(d.behind, d.front);
    });
    // One second for each hour, so the lights reach the parks in the order of the drive times. Then two more laps.
    const lap = Math.max(...drives.map(d => d.time), 1) + .6, laps = 3;
    if (drives.length) animate("drives", lap * laps, t => {
      const s = t * lap * laps, n = Math.floor(s / lap);
      for (const d of drives) {
        const go = (s - n * lap) / d.time;
        d.uniforms.uHead.value = n || t === 1 ? 2 : go;
        d.uniforms.uLight.value = t === 1 ? -1 : go > 1.25 ? -1 : go;
      }
    });
    else draw();
  }
  function fly(name, seconds = 1.8) {
    // Aim at the land as it will be when a change of shape ends.
    const from = pose(), was = [now, shared.uMix.value, shared.uBase.value, shared.uShape.value];
    if (next) [now, shared.uMix.value, shared.uBase.value] = [next, 0, park < 0 ? FLOOR : 0];
    shared.uShape.value = shape;
    const to = view(name);
    [now, shared.uMix.value, shared.uBase.value, shared.uShape.value] = was;
    animate("view", seconds, t => place(between(from, to, ease(t))));
  }
  let goal = null;
  function ease2(to, seconds) {
    const from = pose();
    goal = to;
    animate("view", seconds, t => place(between(from, to, 1 - (1 - t) ** 3)), () => { goal = null; });
  }
  const heading = () => motions.has("view") && goal ? goal : pose();
  const zoom = factor => { const v = heading(); ease2({ ...v, dist: clamp(v.dist * factor, NEAREST, FARTHEST) }, .35); };
  const turn = (dx, dy) => { const v = heading(); ease2({ ...v, turn: v.turn + dx, pitch: clamp(v.pitch + dy, 6, 89) }, .25); };
  function pan(dx, dy) {
    const v = heading(), a = v.turn * RAD, k = 2 * v.dist * Math.tan(camera.fov / 2 * RAD) / tall;
    ease2({ ...v, x: v.x + (Math.cos(a) * dx + Math.sin(a) * dy) * k, z: v.z + (Math.sin(a) * dx - Math.cos(a) * dy) * k }, .25);
  }
  function project(x, y, lift = 0) {
    const height = topAt(x, y) + lift + .3, eye = camera.position;
    let behind = false;
    // Hidden by a wall between the spot and the camera.
    const dx = eye.x - x, dy = eye.y - height, dz = eye.z + y, far = Math.hypot(dx, dy, dz), reach = Math.min(far * .95, dy > 0 ? (RINGS * RISE - height) / dy * far : far, 420);
    for (let d = 1.5; d < reach && !behind; d += Math.max(1.5, d * .05)) {
      const t = d / far, px = x + dx * t - x0, pz = ytop - y + dz * t;
      if (inside(px, pz) && heightAt(px, pz) > height + dy * t + .8) behind = true;
    }
    point.set(x, height, -y).applyMatrix4(camera.matrixWorldInverse);
    if (point.z > -camera.near) behind = true;
    point.applyMatrix4(camera.projectionMatrix);
    return { x: (point.x + 1) * wide / 2, y: (1 - point.y) * tall / 2, behind };
  }
  const ray = new THREE.Raycaster();
  function pick(clientX, clientY) {
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((clientX - box.left) / box.width * 2 - 1, 1 - (clientY - box.top) / box.height * 2), camera);
    const { origin: o, direction: d } = ray.ray, top = uniforms.uTop.value;
    const at = t => [o.x + d.x * t - x0, o.y + d.y * t, o.z + d.z * t + ytop], under = t => { const [x, y, z] = at(t); return inside(x, z) && y <= heightAt(x, z) + 1e-3; };
    if (d.y >= 0 && o.y > top) return null;
    const start = o.y > top ? (top - o.y) / d.y : 0, end = d.y < 0 ? -o.y / d.y : 1500, step = Math.max(.4, controls.getDistance() / 900);
    for (let t = start; t < end + step; t += step) {
      const e = Math.min(t, end);
      if (!under(e)) continue;
      let a = Math.max(start, e - step), b = e;
      for (let i = 0; i < 10; i++) under((a + b) / 2) ? b = (a + b) / 2 : a = (a + b) / 2;
      const [x, , z] = at(b);
      return [x + x0, ytop - z];
    }
    return null;
  }
  function resize() {
    const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
    wide = W;
    tall = H;
    ratio = Math.min(devicePixelRatio || 1, small ? 2 : 2, Math.sqrt((small ? 1.5e6 : 4.2e6) / (W * H)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(W, H, false);
    const pw = Math.round(W * ratio), ph = Math.round(H * ratio);
    if (frame.width !== pw || frame.height !== ph) { frame.setSize(pw, ph); sum.setSize(pw, ph); }
    lens();
    camera.updateProjectionMatrix();
    if (!touched && !motions.has("view")) place(view("all"));
    draw();
  }

  function setInsets(i) {
    inset = { top: 0, right: 0, bottom: 0, left: 0, ...i };
    if (!touched && !motions.has("view")) place(view("all"));
    draw();
  }

  controls.addEventListener("start", () => { motions.delete("view"); goal = null; held = touched = true; draw(); });
  controls.addEventListener("end", () => { held = false; draw(); });
  controls.addEventListener("change", draw);
  const wake = () => { last = 0; draw(); };
  document.addEventListener("visibilitychange", wake);

  strength();
  resize();
  place(view("all"));
  await new Promise(done => { after.push(function first() { after.splice(after.indexOf(first), 1); done(); }); draw(); });
  // Prepare the other shapes in quiet moments, so that the first change does not wait.
  const later = window.requestIdleCallback ?? (fn => setTimeout(fn, 200));
  let k = 0;
  later(function prepare() { if (gone || k >= parks.length) return; const f = forms.get(k++); renderer.initTexture(f.field); renderer.initTexture(f.peak); later(prepare); });

  return {
    setMinutes(m) { aim = clamp(m, 0, 300); draw(); },
    setPark, setShape, setPeople, setGround, setRoads, setDrives,
    fly(name, seconds) { touched = name !== "all"; goal = null; fly(name, seconds); },
    zoom(f) { touched = true; zoom(f); },
    reset() { touched = false; goal = null; fly("all", 1.2); },
    turn(dx, dy) { touched = true; turn(dx, dy); },
    pan(dx, dy) { touched = true; pan(dx, dy); },
    project, pick, setInsets, resize,
    onFrame(fn) { after.push(fn); return () => after.splice(after.indexOf(fn), 1); },
    dispose() {
      gone = true;
      cancelAnimationFrame(queued);
      document.removeEventListener("visibilitychange", wake);
      controls.dispose();
      renderer.dispose();
    },
    debug: { paint, dots, posts, ground: ground.children[0].material, renderer, uniforms, pose, place, stats: () => ({ speed, ratio, still, points: people?.count }) }
  };
}
