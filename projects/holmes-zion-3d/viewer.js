import * as THREE from "three";
import { data2d, halves } from "/projects/lake-bonneville/grids.js";
import { terrain, textures } from "./ground.js";
import { plants } from "./plants.js";
import { drop, sunAt } from "./model.js";
import { flat, landFragment, landVertex, lay, press, shadow, show, waterFragment, waterVertex } from "./shaders.js";

const RAD = Math.PI / 180, STILL = 24; // pictures averaged into a finished print
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);
const wrap = a => a - 360 * Math.round(a / 360);

// Where the camera may go, and how a page may differ: more uniforms, and a switch for the shaders.
const ZION = { defines: {}, uniforms: () => ({}), reach: [-1300, 1500], tilt: [-38, 30], area: [-24000, 24000, -27000, 7000], hour: 9.5, coarse: ["core"], crest(wide, tall, { frame }) {
  // On a tall screen, a closer view with the West Temple in the middle.
  if (wide / tall < 1.1) return { turn: 13, pitch: -4, half: 19 };
  const half = Math.min(27.8, 49.4 / (wide / tall));
  return { turn: (frame.left + frame.right) / 2, pitch: frame.bottom + .3 + half, half };
} };

export function stage(root, model, { small, moved = () => {}, site = ZION }) {
  site = { ...ZION, ...site };
  const canvas = root.querySelector("canvas"), layer = root.querySelector(".labels"), { info } = model;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  if (!renderer.extensions.has("EXT_color_buffer_float")) throw Error("This graphics card cannot draw the scene");
  renderer.autoClear = false;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const grids = textures(model), camera = new THREE.Camera(), scene = new THREE.Scene();
  const { frame = { left: 0, right: 1, top: 1, bottom: 0 }, sky = [[0, 0], [1, 0]] } = info, edges = new THREE.Vector4(frame.left, frame.right, frame.top, frame.bottom).multiplyScalar(RAD);
  const uniforms = {
    uEye: { value: new THREE.Vector3() }, uTurn: { value: new THREE.Vector2() }, uHalf: { value: new THREE.Vector2(1, 1) }, uJitter: { value: new THREE.Vector2() },
    uBend: { value: 1 }, uLift: { value: 1 }, uSun: { value: new THREE.Vector3() }, uPixel: { value: 1 }, uSplit: { value: 0 }, uAngle: { value: .001 }, uPhoto: { value: 0 }, uAerial: { value: null },
    uBox: { value: grids.map(g => g.box) }, uCell: { value: grids.map(g => g.cell) }, ...site.uniforms(model)
  };
  grids.forEach((g, i) => { uniforms["uH" + i] = { value: g.height }; uniforms["uN" + i] = { value: g.normal }; });
  const shades = model.grids.map((g, i) => { const k = site.coarse.includes(g.name) || small ? 2 : 1; return uniforms["uS" + i] = { value: new THREE.WebGLRenderTarget(g.cols / k, g.rows / k, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false }) }; });
  const targets = shades.map(s => s.value);
  shades.forEach((s, i) => { s.value = targets[i].texture; });
  const surface = (vertexShader, fragmentShader, more) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, defines: site.defines, uniforms, vertexShader, fragmentShader, ...more });
  const land = terrain(surface(landVertex, landFragment), grids.at(-1).box, site.reach);
  const brush = plants(model, uniforms, small, site.defines);
  scene.add(land, brush);

  // The river: a ribbon along the traced line.
  const spots = [], next = [], sides = [], index = [];
  // Cut the corners of the traced line twice.
  const soften = l => [l[0], ...l.slice(1).flatMap((b, i) => { const a = l[i]; return [[a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]]; }), l.at(-1)];
  for (const traced of info.river) soften(soften(traced)).forEach(([x, y], i, line) => {
    const b = line[i + 1] ?? [2 * x - line[i - 1][0], 2 * y - line[i - 1][1]], k = spots.length / 3;
    for (const s of [-1, 1]) { spots.push(x, y, 0); next.push(b[0], b[1], 0); sides.push(s); }
    if (line[i + 1]) index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  });
  const ribbon = new THREE.BufferGeometry();
  ribbon.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  ribbon.setAttribute("aNext", new THREE.Float32BufferAttribute(next, 3));
  ribbon.setAttribute("aSide", new THREE.Float32BufferAttribute(sides, 1));
  ribbon.setIndex(index);
  const river = new THREE.Mesh(ribbon, surface(waterVertex, waterFragment, { side: THREE.DoubleSide }));
  river.frustumCulled = false;
  scene.add(river);

  // Holmes's skyline, as an angle for each bearing across the plate.
  const line = new Float32Array(1024);
  for (let i = 0, k = 0; i < 1024; i++) {
    const b = frame.left + (frame.right - frame.left) * (i + .5) / 1024;
    while (k < sky.length - 2 && sky[k + 1][0] < b) k++;
    const t = clamp((b - sky[k][0]) / (sky[k + 1][0] - sky[k][0]), 0, 1);
    line[i] = (sky[k][1] + (sky[k + 1][1] - sky[k][1]) * t) * RAD;
  }
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), paper = new THREE.Scene().add(quad), ortho = new THREE.Camera();
  quad.frustumCulled = false;
  const screen = (fragmentShader, own, more) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, defines: site.defines, vertexShader: flat, fragmentShader, uniforms: own, depthTest: false, depthWrite: false, ...more });
  const pressed = screen(press, {
    ...uniforms, uMark: { value: null }, uShape: { value: null }, uPlate: { value: null }, uSky: { value: data2d(halves(line), 1024, 1, THREE.RedFormat, THREE.HalfFloatType) }, uSize: { value: new THREE.Vector2() },
    uFrame: { value: edges }, uStones: { value: new THREE.Vector3(1, 1, 1) }, uUsePlate: { value: 0 }, uLine: { value: 0 }, uDrawn: { value: -3 }, uTint: { value: 1 }
  });
  const laid = screen(lay, { uPage: { value: null }, uShare: { value: 1 } }, { transparent: true }), shown = screen(show, { uPage: { value: null } });
  const cast = screen(shadow, { ...Object.fromEntries(Object.entries(uniforms).filter(([k]) => !k.startsWith("uS") || k === "uSun")), uLevel: { value: 0 } });
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(paper, ortho); };
  // Two sets of pictures: a small one while the view moves and a full one when it comes to rest.
  let sets, set, wide = 1, tall = 1, ratio = 1, quality = 1, lit = false;

  function resize() {
    const box = root.getBoundingClientRect();
    if (!box.width || !box.height) return;
    wide = box.width; tall = box.height;
    ratio = Math.min(devicePixelRatio, small ? 3 : 2, Math.sqrt((small ? 1.4e6 : 4.2e6) / (wide * tall)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(wide, tall, false);
    for (const s of sets ?? []) for (const t of [s.buffers, s.once, s.print]) t.dispose();
    sets = [Math.min(ratio, 1.25, Math.sqrt((small ? .6e6 : 1.6e6) / (wide * tall))) * quality, ratio].map(r => {
      const w = Math.round(wide * r), h = Math.round(tall * r), plain = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
      const buffers = new THREE.WebGLRenderTarget(w, h, { ...plain, count: 2, type: THREE.FloatType, depthBuffer: true });
      buffers.textures[0].type = THREE.HalfFloatType;
      return { r, w, h, buffers, once: new THREE.WebGLRenderTarget(w, h, { ...plain, type: THREE.HalfFloatType }), print: new THREE.WebGLRenderTarget(w, h, { ...plain, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }) };
    });
    draw();
  }
  function use(next) {
    set = next;
    pressed.uniforms.uMark.value = set.buffers.textures[0];
    pressed.uniforms.uShape.value = set.buffers.textures[1];
    pressed.uniforms.uSize.value.set(set.w, set.h);
    uniforms.uPixel.value = set.r;
    uniforms.uSplit.value = share * set.w;
    laid.uniforms.uPage.value = set.once.texture;
    shown.uniforms.uPage.value = set.print.texture;
  }

  // The camera. At the crest it stands still and turns; elsewhere it goes around a point on the ground.
  // half is half the height of the view, in degrees. bend 1 is the plate's rolled-out view.
  const crest = name => ({ x: 0, y: 0, z: 0, bend: 1, dist: 0, ...site.crest(wide, tall, info, name) });
  let pose = crest(), rest = crest, lift = 1, hour = site.hour, share = .5, dirty = true, count = 0, frameId = 0, moving = 0, slow = 0, busy = 0, resting = false;
  const direction = v => [Math.sin(v.turn * RAD) * Math.cos(v.pitch * RAD), Math.sin(v.pitch * RAD), -Math.cos(v.turn * RAD) * Math.cos(v.pitch * RAD)];
  const groundAt = (x, z) => (model.heightAt(x, z) - model.eye) * lift;
  // A view of a place: look along a bearing from a distance.
  function around({ x, y, turn, pitch, dist, up = 0 }) {
    const v = { turn, pitch, half: 21, bend: 0, dist: dist * (wide < 700 ? 1.35 : 1) }, d = direction(v);
    return settle({ ...v, x: x - d[0] * v.dist, y: groundAt(x, y) + up * lift - d[1] * v.dist, z: y - d[2] * v.dist });
  }
  function settle(v) {
    if (v.bend < .5) v.y = Math.max(v.y, groundAt(v.x, v.z) + 6);
    return v;
  }

  const queue = [];
  function draw() { dirty = true; frameId ||= requestAnimationFrame(tick); }
  function tick(now) {
    frameId = 0;
    for (const step of [...queue]) step(now);
    if (dirty) { count = 0; dirty = false; busy = now; }
    // At rest, one moment after the last change, start again at full size.
    const calm = !queue.length && !moving && now - busy > 140;
    if (calm && !resting) count = 0;
    resting = calm;
    if (!calm) { adapt(now); if (count < 1) { paint(sets[drawing() ? 1 : 0], 0); count = 1; } }
    else if (count < STILL) paint(sets[1], count++);
    if (dirty || queue.length || !calm && !moving || calm && count < STILL) frameId ||= requestAnimationFrame(tick);
  }
  // While the pen works the view stands still, so a quick computer can show it at full size.
  const drawing = () => quality === 1 && !moving && !fly && (queue.includes(drawRun) || queue.includes(tintRun));
  // Lower the resolution of the moving picture on a slow computer.
  let last = 0;
  function adapt(now) {
    const gap = now - last;
    last = now;
    if (gap > 250) return;
    slow = gap > 40 ? slow + 1 : Math.max(0, slow - .5);
    if (slow > 10 && quality > .45) { quality *= .8; slow = 0; resize(); }
  }

  const plane = new THREE.Matrix4(), cull = new THREE.PerspectiveCamera(), frustum = new THREE.Frustum(), look = new THREE.Vector3();
  const halton = (i, b) => { let f = 1, r = 0; for (; i; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
  function aim() {
    const aspect = wide / tall, h = pose.half * RAD, b = pose.bend, tan = Math.tan(h);
    uniforms.uEye.value.set(pose.x, pose.y, pose.z);
    uniforms.uTurn.value.set(pose.turn * RAD, pose.pitch * RAD);
    uniforms.uHalf.value.set((tan + (h - tan) * b) * aspect, tan + (h - tan) * b);
    uniforms.uBend.value = b;
    uniforms.uAngle.value = 2 * uniforms.uHalf.value.y / set.h;
    uniforms.uLift.value = lift;
    // A plain camera that sees at least as much, to skip squares of ground out of view.
    const across = Math.min(1.3, h * aspect * 1.04), level = b > 0;
    cull.position.set(pose.x, pose.y, pose.z);
    const v = direction(level ? { ...pose, pitch: 0 } : pose);
    cull.lookAt(look.set(pose.x + v[0], pose.y + v[1], pose.z + v[2]));
    const right = level ? Math.max(Math.tan(across), tan * aspect) : tan * aspect * 1.03;
    const top = level ? Math.max(Math.tan(Math.min(1.35, Math.abs(pose.pitch * RAD) + h)) / Math.cos(across), tan) * 1.05 : tan * 1.03;
    cull.projectionMatrix.makePerspective(-right, right, top, -top, 1, 1.4e5);
    cull.updateMatrixWorld();
    frustum.setFromProjectionMatrix(plane.multiplyMatrices(cull.projectionMatrix, cull.matrixWorldInverse));
    land.choose(frustum, uniforms.uEye.value, Math.max(0, pose.y - groundAt(pose.x, pose.z)), lift, small ? 6 : 10);
    brush.choose(frustum, uniforms.uEye.value, lift);
  }
  function paint(next, n) {
    if (!sets) return;
    use(next);
    if (!lit) { targets.forEach((target, i) => { cast.uniforms.uLevel.value = i; pass(cast, target); }); lit = true; }
    if (!n) { aim(); place(); moved(pose); }
    uniforms.uJitter.value.set(n ? (halton(n + 1, 2) - .5) * 2 / set.w : 0, n ? (halton(n + 1, 3) - .5) * 2 / set.h : 0);
    renderer.setRenderTarget(set.buffers);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(scene, camera);
    pass(pressed, set.once);
    laid.uniforms.uShare.value = 1 / (n + 1);
    pass(laid, set.print);
    pass(shown, null);
  }

  // Where a point on the map falls in the picture, with the same sums as project() in shaders.js.
  function toScreen(x, y, z) {
    const u = uniforms, dx = x - pose.x, dz = z - pose.z, r = Math.hypot(dx, dz), dy = y - pose.y - drop(r) * lift;
    const [t, p] = [pose.turn * RAD, pose.pitch * RAD], ahead = dx * Math.sin(t) - dz * Math.cos(t), side = dx * Math.cos(t) + dz * Math.sin(t), b = pose.bend;
    const mix = (a, c) => a + (c - a) * b;
    const depth = mix(ahead * Math.cos(p) + dy * Math.sin(p), r);
    if (depth <= 0 || b && ahead < 0) return null;
    const px = mix(side, Math.atan2(side, ahead) * r) / depth / u.uHalf.value.x, py = mix(dy * Math.cos(p) - ahead * Math.sin(p), (Math.atan2(dy, r) - p) * r) / depth / u.uHalf.value.y;
    return { x: (px + 1) * wide / 2, y: (1 - py) * tall / 2, d: Math.hypot(r, dy) };
  }
  // Is anything in front of a point? Walk back along the sight line.
  function hidden(x, y, z) {
    for (let i = 1; i < 60; i++) {
      const t = i / 60, px = pose.x + (x - pose.x) * t, pz = pose.z + (z - pose.z) * t, full = Math.hypot(x - pose.x, z - pose.z);
      // Both the line and the ground bend away, so compare them at the same distance from the eye.
      if (groundAt(px, pz) - drop(full * t) * lift > pose.y + (y - drop(full) * lift - pose.y) * t + 4) return true;
    }
    return false;
  }
  let labels = [], named = true;
  function setLabels(list) {
    layer.replaceChildren();
    labels = list.map(l => {
      const element = document.createElement("span");
      element.textContent = l.name;
      if (l.old) element.append(Object.assign(document.createElement("small"), { textContent: l.old }));
      layer.append(element);
      return { ...l, element, w: element.offsetWidth, h: element.offsetHeight };
    });
    draw();
  }
  function place() {
    const taken = [];
    for (const l of labels) {
      const y = groundAt(l.x, l.y) + (l.up ?? 30) * lift, s = named && !queue.includes(fly) ? toScreen(l.x, y, l.y) : null, e = l.element;
      // A name may slide sideways at the edge of the picture, with its stem still on the place.
      const x = s && clamp(s.x, l.w / 2 + 8, wide - l.w / 2 - 8);
      let ok = s && Math.abs(x - s.x) < l.w / 2 - 6 && s.y > l.h + 40 && s.y < tall - 20 && s.d < (l.reach ?? 40000) && s.d > 250 && !hidden(l.x, y, l.y);
      if (ok) {
        const first = s.y - l.h - 16, over = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
        let top = first;
        const box = () => [x - l.w / 2 - 6, top - 3, x + l.w / 2 + 6, top + l.h + 3], hit = () => taken.find(b => over(box(), b));
        for (let i = 0, b; i < 5 && (b = hit()); i++) top = b[1] - l.h - 4;
        const stem = [s.x - 3, top + l.h, s.x + 3, s.y];
        ok = top > 8 && first - top < 90 && !hit() && !taken.some(b => over(stem, b));
        if (ok) {
          taken.push(box(), stem);
          e.style.transform = `translate(${Math.round(x - l.w / 2)}px, ${Math.round(top)}px)`;
          e.style.setProperty("--stem", Math.max(6, Math.round(s.y - top - l.h - 2)) + "px");
          e.style.setProperty("--at", Math.round(s.x - x + l.w / 2) + "px");
        }
      }
      e.style.visibility = ok ? "visible" : "hidden";
    }
  }

  function animate(step, seconds, done = () => {}) {
    const start = performance.now(), skip = reduced.matches;
    const run = now => {
      const t = skip ? 1 : clamp((now - start) / 1000 / seconds, 0, 1);
      if (t === 1) queue.splice(queue.indexOf(run), 1);
      step(t);
      dirty = true;
      if (t === 1) done();
    };
    queue.push(run);
    draw();
    return run;
  }
  function stop(run) { const i = queue.indexOf(run); if (i >= 0) queue.splice(i, 1); }
  let fly = null, flown = 0, toCrest = true, sunRun = null, liftRun = null, drawRun = null, tintRun = null;
  // Rise, cross and come down, turning on the way. aimed gives the view to reach. It is asked again on the way,
  // because the heights or the size of the picture may change during a flight.
  function go(aimed, seconds = 3.6) {
    stop(fly);
    let to = aimed();
    toCrest = to.bend === 1;
    if (toCrest) rest = aimed;
    flown = 0;
    const from = { ...pose }, span = Math.hypot(to.x - from.x, to.z - from.z), hop = Math.min(1500, span * .16);
    fly = animate(t => {
      const k = ease(t), s = ease(k), v = {};
      to = aimed();
      flown = s;
      for (const key of ["x", "y", "z", "pitch", "half", "bend", "dist"]) v[key] = from[key] + (to[key] - from[key]) * s;
      v.turn = from.turn + wrap(to.turn - from.turn) * s;
      v.y += hop * 4 * s * (1 - s);
      // The rolled-out view only holds together at the crest, so leave it early and take it up late.
      if (span > 1) v.bend = to.bend > from.bend ? ease(clamp((s - .8) / .2, 0, 1)) : from.bend * (1 - ease(clamp(s / .2, 0, 1)));
      if (t < 1 && span > 1) v.y = Math.max(v.y, groundAt(v.x, v.z) + Math.min(6, 6 * Math.min(s, 1 - s) * 40));
      pose = t === 1 ? { ...to } : v;
    }, span > 1 ? seconds : Math.min(Math.max(1, Math.abs(wrap(to.turn - from.turn)) / 45), seconds), () => { fly = null; draw(); });
  }
  // A touch stops a flight where it is, but not on the way to the crest or while the view is still rolled out.
  const free = () => { if (fly && (toCrest || flown < .2)) return false; stop(fly); fly = null; return true; };
  const home = () => pose.bend > .5 && Math.hypot(pose.x, pose.z) < 1;
  function turn(dx, dy) {
    if (!free()) return;
    if (home()) {
      pose = { ...pose, bend: 1, x: 0, y: 0, z: 0, turn: pose.turn - dx * 2 * pose.half / tall, pitch: clamp(pose.pitch + dy * 2 * pose.half / tall, ...site.tilt) };
      return draw();
    }
    const v = { ...pose, bend: 0, turn: pose.turn + dx * .22, pitch: clamp(pose.pitch - dy * .22, -88, 12) }, a = direction(pose), b = direction(v);
    pose = settle({ ...v, x: pose.x + (a[0] - b[0]) * pose.dist, y: pose.y + (a[1] - b[1]) * pose.dist, z: pose.z + (a[2] - b[2]) * pose.dist });
    draw();
  }
  function pan(dx, dy) {
    if (home()) return turn(dx, dy);
    if (!free()) return;
    const k = 2 * Math.tan(pose.half * RAD) * pose.dist / tall, t = pose.turn * RAD, x = pose.x + (-dx * Math.cos(t) + dy * Math.sin(t)) * k, z = pose.z + (-dx * Math.sin(t) - dy * Math.cos(t)) * k;
    if (x < site.area[0] || x > site.area[1] || z < site.area[2] || z > site.area[3]) return;
    pose = settle({ ...pose, bend: 0, x, z });
    draw();
  }
  function zoom(factor) {
    if (!free()) return;
    if (home()) { pose = { ...pose, bend: 1, half: clamp(pose.half * factor, 3, rest().half * 1.15) }; return draw(); }
    const dist = clamp(pose.dist * factor, Math.min(120, pose.dist), 30000), d = direction(pose), k = pose.dist - dist;
    pose = settle({ ...pose, bend: 0, dist, x: pose.x + d[0] * k, y: pose.y + d[1] * k, z: pose.z + d[2] * k });
    draw();
  }

  const fingers = new Map();
  let gap = 0;
  canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; moving = 1; });
  canvas.addEventListener("pointermove", e => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1];
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], now = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (gap) zoom(gap / Math.max(now, 1));
      gap = now;
      pan(dx / 2, dy / 2);
    } else if (fingers.size === 1) (e.shiftKey || e.buttons & 2 ? pan : turn)(dx, dy);
  });
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, e => { fingers.delete(e.pointerId); gap = 0; moving = fingers.size ? 1 : 0; draw(); });
  canvas.addEventListener("contextmenu", e => e.preventDefault());
  canvas.addEventListener("wheel", e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0016)); }, { passive: false });
  canvas.addEventListener("keydown", e => {
    const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
    if (step) (e.shiftKey ? pan : turn)(...step);
    else if (e.key === "+" || e.key === "=") zoom(.85);
    else if (e.key === "-") zoom(1 / .85);
    else return;
    e.preventDefault();
  });

  function setSun(h) {
    hour = h;
    const s = sunAt(h, info.station.lat);
    uniforms.uSun.value.set(s.x, s.y, s.z).normalize();
    lit = false;
    draw();
  }
  function setLift(v) {
    const from = lift;
    stop(liftRun);
    liftRun = animate(t => {
      const before = lift;
      lift = from + (v - from) * ease(t);
      // The place in the middle of the view moves up or down, and the view keeps its distance from it.
      if (!fly && !home()) { const away = direction(pose)[1] * pose.dist; pose = settle({ ...pose, y: (pose.y + away) * lift / before - away }); }
    }, .9);
  }
  const p = pressed.uniforms;
  setSun(hour);
  // A view that has been turned or zoomed by hand stays as it is.
  new ResizeObserver(() => { const c = rest(), still = !fly && ["x", "z", "turn", "pitch", "half", "bend"].every(k => Math.abs(pose[k] - c[k]) < .001); resize(); if (still) { pose = rest(); draw(); } }).observe(root);
  resize();
  pose = crest();
  canvas.addEventListener("webglcontextlost", () => root.dispatchEvent(new Event("lost")));

  return {
    draw, go, around, crest, zoom, turn, setSun, setLift, setLabels,
    get pose() { return { ...pose }; }, get size() { return [wide, tall, ratio]; }, get flying() { return !!fly; }, get still() { return resting && count >= STILL; },
    names(on) { named = on; draw(); },
    stones(ink, dark, pale) { p.uStones.value.set(ink, dark, pale); draw(); },
    skyline(on) { p.uLine.value = on ? 1 : 0; draw(); },
    // side: "plate", "today" or null. The picture is split at share of its width.
    compare(side, part = share) { share = part; p.uUsePlate.value = side === "plate" ? 1 : 0; uniforms.uPhoto.value = side === "today" ? 1 : 0; draw(); },
    async plate(url) { p.uPlate.value ??= await picture(url); },
    async aerial(url) { uniforms.uAerial.value ??= await picture(url, false); },
    // The pen works from the skyline forward, then the tints go on.
    begin(done) {
      stop(drawRun); stop(tintRun);
      p.uTint.value = 0;
      drawRun = animate(t => { p.uDrawn.value = 11.2 - 11.2 * t ** .8 - 1.2 * t; }, 5.5);
      tintRun = animate(t => { p.uTint.value = ease(clamp((t - .62) / .38, 0, 1)); }, 7, done);
    }
  };

  // The rows of the photo run south from the north edge, like y on the ground, so it is not turned over.
  async function picture(url, flipY = true) {
    const texture = await new THREE.TextureLoader().loadAsync(url);
    Object.assign(texture, { flipY, colorSpace: THREE.NoColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
    renderer.initTexture(texture);
    return texture;
  }
}
