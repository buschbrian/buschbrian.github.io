import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { data2d, heights } from "/projects/lake-bonneville/grids.js";
import { terrain } from "/projects/lake-bonneville/terrain.js";
import { FT, TABLE, areas, dates, fill, shores, widen } from "./model.js";
import { landFragment, landVertex } from "./shaders.js";

const RAD = Math.PI / 180;
const PAPER = [.925, .905, .855];
const STACK = .8; // from this height for its width, a window shows more with one lake above the other
export const FAR = 1600;
const NEAR = 130; // a close-up on a phone is seen from about twice as far as on a wide window
export const ease = t => t * t * (3 - 2 * t);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export function stage(root, { touched, hovered }) {
  const canvas = root.querySelector("canvas"), layer = root.querySelector(".labels");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setClearColor(new THREE.Color().setRGB(...PAPER, THREE.LinearSRGBColorSpace), 1);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the shaders write screen colors
  const camera = new THREE.PerspectiveCamera(27, 1, 1, 9000), scene = new THREE.Scene();
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { maxPolarAngle: 82 * RAD, minDistance: 3, maxDistance: FAR, screenSpacePanning: false, zoomToCursor: true, zoomSpeed: .8, enableDamping: false });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const point = new THREE.Vector3(), ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const lakes = {};
  let width = 1, height = 1, free = { left: 0, top: 0, right: 1, bottom: 1 }, panels = [], queued = 0, motion = 0, pace = 16, sharp = 1, drawn = 1, rest = 0, awake = 0, last = 0, labelsOn = true, today = 0, stacked = null, playing = false;

  function texture(bitmap) {
    const out = new THREE.Texture(bitmap);
    Object.assign(out, { format: THREE.RedFormat, flipY: false, generateMipmaps: true, unpackAlignment: 1, needsUpdate: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, colorSpace: THREE.NoColorSpace });
    out.onUpdate = () => { bitmap.close?.(); out.onUpdate = null; };
    renderer.initTexture(out);
    return out;
  }
  // The smaller copies of both grids keep the lowest value, so a canyon narrower than a pixel
  // still shows its water. In the reach grid, 0 is ground that the lake can cover and 1 is dry land.
  function grids(ground, reach, cols, rows, peak) {
    const out = { ground: heights(ground, cols, rows, m => m - peak, true), reach: heights(widen(reach, cols), cols, rows, v => v ? 0 : 1, true) };
    out.ground.anisotropy = 4;
    return out;
  }
  const blank = value => { const out = data2d(new Float32Array([value]), 1, 1, THREE.RedFormat, THREE.FloatType); out.minFilter = out.magFilter = THREE.NearestFilter; return out; };

  // ---------- Lakes ----------
  // info comes from the western reservoirs scene; its full level is the peak of the record here.
  function add(name, { info, heights: ground, light, reach }, record, places) {
    const w = info.cols * info.cell / 1000, h = info.rows * info.cell / 1000, peak = record.peak * FT + info.datum;
    const table = data2d(new Float32Array(TABLE * 2), TABLE, 1, THREE.RGFormat, THREE.FloatType);
    table.minFilter = table.magFilter = THREE.NearestFilter;
    const { ground: uGround, reach: uReach } = grids(ground, reach, info.cols, info.rows, peak);
    const uniforms = {
      uFrame: { value: new THREE.Vector4(0, 0, w, h) }, uGround: { value: uGround }, uReach: { value: uReach }, uLight: { value: texture(light) },
      uFineFrame: { value: new THREE.Vector4(0, 0, 1, 1) }, uFine: { value: blank(0) }, uFineReach: { value: blank(1) }, uFineLight: { value: blank(.6) },
      uFineOn: { value: 0 }, uFineCell: { value: .012 }, uCell: { value: info.cell / 1000 }, uLevel: { value: 0 }, uStretch: { value: 5 },
      uDates: { value: table }, uLow: { value: record.low - 1 }, uSpan: { value: record.peak + 1 - (record.low - 1) }, uTop: { value: record.peak }, uTime: { value: 0 }, uPaper: { value: new THREE.Vector3(...PAPER) }
    };
    const box = uniforms.uFrame.value, material = new THREE.ShaderMaterial({ uniforms, vertexShader: landVertex, fragmentShader: landFragment });
    const lake = lakes[name] = { name, info, record, uniforms, box, material, table, places, level: 0, close: null,
      area: areas(ground, reach, info.datum, info.cell, record.peak),
      cell(x, z) { const c = Math.floor((x - box.x) * 1000 / info.cell), r = Math.floor((z - box.y) * 1000 / info.cell); return c < 0 || r < 0 || c >= info.cols || r >= info.rows ? -1 : r * info.cols + c; },
      // Height in feet above the lake's own zero, and if the lake can reach this spot.
      probe(x, z) {
        const f = lake.close, side = f?.side;
        if (f && uniforms.uFineOn.value > .5) {
          const c = Math.floor((x - f.frame.x) / uniforms.uFineCell.value), r = Math.floor((z - f.frame.y) / uniforms.uFineCell.value);
          if (c > 40 && r > 40 && c < side - 40 && r < side - 40) return { feet: f.feet[r * side + c], lake: Boolean(f.reach[r * side + c]) };
        }
        const i = lake.cell(x, z);
        return i < 0 ? null : { feet: (ground[i] - info.datum) / FT, lake: Boolean(reach[i]) };
      },
      topAt(x, z) { const p = lake.probe(x, z); return p ? (((p.lake ? Math.max(p.feet, lake.level) : p.feet) - record.peak) * FT) * uniforms.uStretch.value / 1000 : -1; },
      // A map position in meters, as a spot in the scene.
      spot: (e, n) => ({ x: (e - info.corner[0]) / 1000 + box.x, z: (info.corner[1] - n) / 1000 + box.y }) };
    lake.shore = [];
    for (let r = 0; r < info.rows; r += 12) for (let c = 0; c < info.cols; c += 12) if (reach[r * info.cols + c]) lake.shore.push([c * info.cell / 1000, r * info.cell / 1000]);
    lake.closeup = data => {
      const { side, cell, corner } = data, km = side * cell / 1000;
      const local = (c, r) => { const e = (corner[0] - info.corner[0] + (c + .5) * cell) / info.cell, n = (info.corner[1] - corner[1] + (r + .5) * cell) / info.cell; return reach[Math.floor(n) * info.cols + Math.floor(e)]; };
      const lakeCells = fill(data.heights, side, peak, local), at = grids(data.heights, lakeCells, side, side, peak), feet = data.heights;
      for (let i = 0; i < feet.length; i++) feet[i] = (feet[i] - info.datum) / FT;
      return { name: data.name, side, km, cell, corner, reach: lakeCells, feet, slope: data.slope, ground: at.ground, reachMap: at.reach, light: texture(data.light), frame: new THREE.Vector4(0, 0, km, km) };
    };
    lake.look = close => {
      const spot = lake.spot(...close.corner);
      close.frame.set(spot.x, spot.z, close.km, close.km);
      uniforms.uFineFrame.value = close.frame;
      uniforms.uFine.value = close.ground; uniforms.uFineReach.value = close.reachMap; uniforms.uFineLight.value = close.light;
      uniforms.uFineCell.value = close.cell / 1000;
      lake.close = close;
    };
    return lake;
  }

  // Side by side in a wide space, with Lake Powell upstream on the right. In a tall one, Powell goes on top.
  function arrange(tall) {
    if (stacked === tall) return;
    stacked = tall;
    const at = tall ? { powell: [0, -62], mead: [0, 58] } : { mead: [-70, 26], powell: [70, -16] };
    for (const lake of Object.values(lakes)) {
      const [x, z] = at[lake.name], { box } = lake;
      box.x = x - box.z / 2; box.y = z - box.w / 2;
      if (lake.land) { scene.remove(lake.land); lake.land.geometry.dispose(); }
      lake.land = terrain(lake.material, box.toArray(), { small: .96, levels: 9, low: -2, high: 14 });
      lake.land.renderOrder = lake.name === "mead" ? 0 : 1;
      scene.add(lake.land);
      if (lake.close) lake.look(lake.close);
      for (const label of lake.tags ?? []) Object.assign(label, lake.spot(label.e, label.n));
      lake.points = lake.shore.map(([a, b]) => [a + box.x, 0, b + box.y]);
    }
  }

  function setDay(day) {
    today = day;
    for (const lake of Object.values(lakes)) {
      const { record, uniforms } = lake;
      // Before the dam closed, the river ran below everything the page draws as lake.
      lake.level = day < record.first ? record.low - 400 : record.at(day);
      uniforms.uLevel.value = (lake.level - record.peak) * FT;
      if (day < record.first) { lake.table.image.data.fill(-1); } else dates(record, day, lake.table.image.data);
      lake.table.needsUpdate = true;
      lake.lines = day < record.first ? [] : shores(record, day);
    }
    draw();
  }

  // ---------- Camera ----------
  function pose() {
    const o = camera.position.clone().sub(controls.target), dist = o.length();
    return { x: controls.target.x, y: controls.target.y, z: controls.target.z, dist, pitch: Math.asin(o.y / dist) / RAD, turn: Math.atan2(-o.x, o.z) / RAD };
  }
  function aim(v) {
    controls.target.set(v.x, v.y, v.z);
    const flat = Math.cos(v.pitch * RAD) * v.dist;
    camera.position.set(v.x - Math.sin(v.turn * RAD) * flat, v.y + Math.sin(v.pitch * RAD) * v.dist, v.z + Math.cos(v.turn * RAD) * flat);
    range(v.dist);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  }
  function range(dist) { camera.near = dist * .05; camera.far = dist * 6 + 900; camera.updateProjectionMatrix(); }
  function place(v) { aim(v); draw(); }
  function between(a, b, t) {
    const v = {};
    for (const key of Object.keys(a)) {
      let delta = (b[key] ?? a[key]) - a[key];
      if (key === "turn") delta -= 360 * Math.round(delta / 360);
      v[key] = a[key] + delta * t;
    }
    v.dist = a.dist * ((b.dist ?? a.dist) / a.dist) ** t;
    return v;
  }
  // Move and zoom until the points fill the part of the window that no panel covers.
  function fit(points, turn, pitch) {
    const wide = free.right - free.left, tall = free.bottom - free.top, before = pose();
    let v = { x: 0, y: 0, z: 0, turn, pitch, dist: 420 };
    for (let round = 0; round < 9; round++) {
      aim(v);
      let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
      for (const p of points) {
        point.set(...p).project(camera);
        const px = (point.x + 1) * width / 2, py = (1 - point.y) * height / 2;
        l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py);
      }
      const scale = 2 * v.dist * Math.tan(camera.fov / 2 * RAD) / height, a = turn * RAD;
      const across = ((l + r) / 2 - (free.left + free.right) / 2) * scale, ahead = -((t + b) / 2 - (free.top + free.bottom) / 2) * scale / Math.sin(pitch * RAD);
      v.x += Math.cos(a) * across + Math.sin(a) * ahead;
      v.z += Math.sin(a) * across - Math.cos(a) * ahead;
      v.dist = clamp(v.dist * Math.max((r - l) / wide, (b - t) / tall), 12, FAR);
    }
    aim(before);
    return v;
  }
  function home(view, looks) {
    const list = view === "both" ? Object.values(lakes) : [lakes[view]], tall = open(view === "both" ? STACK : 1);
    return fit(list.flatMap(lake => lake.points), ...looks[view][tall ? "tall" : "wide"]);
  }
  // Is the part of the window that no panel covers at least this tall for its width?
  const open = share => free.bottom - free.top > (free.right - free.left) * share;
  let ended = () => {};
  function stop() {
    const tell = ended;
    cancelAnimationFrame(motion);
    motion = 0;
    ended = () => {};
    tell(false);
  }
  // done hears true at the end, or false when something else took over the camera.
  function animate(seconds, step, done = () => {}) {
    stop();
    if (reduced.matches) { step(1); done(true); return draw(); }
    ended = done;
    const start = performance.now();
    function tick(now) {
      const t = clamp((now - start) / 1000 / seconds);
      motion = t < 1 ? requestAnimationFrame(tick) : 0;
      step(t);
      draw();
      if (t === 1) { ended = () => {}; done(true); }
    }
    motion = requestAnimationFrame(tick);
  }
  const go = (to, seconds = 1.6, also = () => {}) => new Promise(done => {
    const from = pose(), far = Math.hypot(to.x - from.x, to.z - from.z), top = Math.max(from.dist, to.dist);
    // On a long trip between two close views, rise first so that the ground does not rush by.
    const lift = clamp(far / top - .6, 0, 3) * top * .55;
    animate(seconds * (lift ? 1.35 : 1), t => { const v = between(from, to, ease(t)); v.dist += Math.sin(Math.PI * t) * lift; place(v); also(ease(t)); }, done);
  });
  // Fade a close-up in or out.
  let fading = 0;
  function fade(lake, to, seconds = .7) {
    cancelAnimationFrame(fading);
    const value = lake.uniforms.uFineOn, from = value.value, start = performance.now();
    if (reduced.matches || !seconds) { value.value = to; return draw(); }
    (function tick(now) {
      const t = clamp((now - start) / 1000 / seconds);
      value.value = from + (to - from) * ease(t);
      draw();
      if (t < 1) fading = requestAnimationFrame(tick);
    })(start);
  }

  // ---------- Labels ----------
  function tag(text, kind) {
    const element = document.createElement("span");
    element.className = kind;
    element.textContent = text;
    layer.append(element);
    return element;
  }
  function names() {
    for (const lake of Object.values(lakes)) {
      lake.tags = lake.places.map(([text, e, n, kind]) => ({ text, e, n, kind, element: tag(text, "spot " + kind), ...lake.spot(e, n) }));
      lake.years = Array.from({ length: 24 }, () => ({ element: tag("", "year"), text: "" }));
    }
  }
  function put(label, x, y, taken, drop = 0) {
    if (!label.w) { label.w = label.element.offsetWidth; label.h = label.element.offsetHeight; }
    const box = { l: x - label.w / 2 - 3, r: x + label.w / 2 + 3, t: y - label.h - 1 + drop, b: y + 1 + drop };
    const show = box.l > free.left - 6 && box.r < free.right + 6 && box.t > free.top - 34 && box.b < free.bottom + 10 && !taken.some(o => o.l < box.r && o.r > box.l && o.t < box.b && o.b > box.t);
    if (show) { taken.push(box); label.element.style.transform = `translate(${box.l + 3}px, ${box.t + 1}px)`; }
    return show;
  }
  const seen = (label, on) => { if (label.on !== on) { label.on = on; label.element.style.visibility = on ? "visible" : "hidden"; } };
  const onScreen = (x, y, z) => { point.set(x, y, z).project(camera); return point.z < 1 ? [(point.x + 1) * width / 2, (1 - point.y) * height / 2] : null; };
  // Is a hill between the camera and this spot?
  function hidden(lake, x, y, z) {
    const { x: cx, y: cy, z: cz } = camera.position;
    for (let k = 1; k < 26; k++) { const t = k / 26 * .22 + .004, py = y + (cy - y) * t; if (lake.topAt(x + (cx - x) * t, z + (cz - z) * t) > py + .02) return true; }
    return false;
  }
  function tags() {
    const taken = [...panels], dist = controls.getDistance();
    const name = (lake, label) => {
      const far = label.kind === "lake", wanted = labelsOn && (far ? dist > 200 : dist < (label.kind === "dam" ? 460 : 330));
      const y = wanted && lake.topAt(label.x, label.z), spot = wanted && onScreen(label.x, y, label.z);
      seen(label, Boolean(spot) && !(dist < 80 && hidden(lake, label.x, y + .05, label.z)) && put(label, spot[0], spot[1] - (label.kind === "water" || far ? 0 : 7), taken));
    };
    // In a close-up the towns come first, then the years, then the other names.
    const early = label => dist < NEAR && label.kind === "town";
    for (const lake of Object.values(lakes)) for (const label of lake.tags) if (early(label)) name(lake, label);
    for (const lake of Object.values(lakes)) {
      // The year of each line, along a slope that the place picks out.
      const close = lake.close, on = labelsOn && close?.slope && lake.uniforms.uFineOn.value > .6 && !playing && dist < NEAR;
      let k = 0;
      if (on) {
        for (const { x, z, year } of yearsOn(lake)) {
          if (k === lake.years.length) break;
          const spot = onScreen(x, lake.topAt(x, z), z), label = lake.years[k++];
          if (label.text !== year) { label.element.textContent = label.text = year; label.w = 0; }
          seen(label, Boolean(spot) && put(label, spot[0], spot[1], taken, 8));
        }
      }
      for (; k < lake.years.length; k++) seen(lake.years[k], false);
    }
    for (const lake of Object.values(lakes)) for (const label of lake.tags) if (!early(label)) name(lake, label);
  }
  // Walk up the slope and note where the ground first passes each line.
  function yearsOn(lake) {
    const { close, lines } = lake, path = close.slope.map(([c, r]) => ({ x: close.frame.x + c * close.km, z: close.frame.y + r * close.km })), out = [];
    let k = 0, high = -1e9;
    for (let i = 0; i < (path.length - 1) * 300 && k < lines.length; i++) {
      const from = path[Math.floor(i / 300)], to = path[Math.floor(i / 300) + 1], t = i % 300 / 300;
      const x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t, p = lake.probe(x, z);
      if (!p || p.feet <= high) continue;
      // On a cliff the path can pass several lines in one step. The highest one is next to the label.
      let year = 0;
      for (; k < lines.length && p.feet >= lines[k].feet; k++) year = lines[k].year;
      if (year && i) out.push({ x, z, year: String(year) });
      high = p.feet;
    }
    return out.reverse(); // the outer lines matter most
  }

  // ---------- Drawing ----------
  function draw() { if (!queued) queued = requestAnimationFrame(render); }
  function render(now) {
    queued = 0;
    if (stacked === null) return;
    // A slow computer gets fewer pixels while things move, judged over about a second. One long
    // frame counts no more than a slow one. A still picture is always drawn in full.
    const steady = now - last < 250;
    if ((motion || playing) && steady) {
      pace += (Math.min(60, now - last) - pace) * .06;
      if (pace > 38 && sharp > .45) { sharp *= .75; pace = 16; }
    }
    if (drawn !== (steady ? sharp : 1)) { drawn = steady ? sharp : 1; fitCanvas(); }
    clearTimeout(rest);
    if (drawn < 1) rest = setTimeout(draw, 300);
    const flowing = !reduced.matches && sharp === 1 && now < awake && !document.hidden, dist = controls.getDistance();
    // Heights are drawn larger from far away than from close up.
    const stretch = 3 + 2 * ease(clamp((dist - 30) / 90));
    for (const lake of Object.values(lakes)) {
      lake.uniforms.uTime.value += clamp((now - last) / 1000, 0, .05);
      lake.uniforms.uStretch.value = stretch;
    }
    last = now;
    range(dist);
    camera.updateMatrixWorld();
    for (const lake of Object.values(lakes)) lake.land.choose(camera, 0, height / 300);
    tags();
    renderer.render(scene, camera);
    // Ask for the next frame here. The movement itself asks too late, and every other frame is lost.
    if (flowing || motion || playing) draw();
  }
  function wake() { awake = performance.now() + 20000; draw(); }
  function fitCanvas() {
    width = root.clientWidth; height = root.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, width * height > 2.5e6 ? 1.25 : 2) * drawn);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.setViewOffset(width, height, (width - free.left - free.right) / 2, (height - free.top - free.bottom) / 2, width, height);
    camera.updateProjectionMatrix();
  }
  function resize() { fitCanvas(); draw(); }

  // ---------- Input ----------
  function pick(px, py) {
    mouse.set(px / width * 2 - 1, 1 - py / height * 2);
    ray.setFromCamera(mouse, camera);
    const { origin, direction } = ray.ray;
    if (direction.y > -.01) return null;
    const lakeAt = (x, z) => Object.values(lakes).find(l => l.cell(x, z) >= 0);
    const under = d => { const x = origin.x + direction.x * d, z = origin.z + direction.z * d, lake = lakeAt(x, z); return lake && origin.y + direction.y * d < lake.topAt(x, z); };
    let a = Math.max(0, (origin.y - 13) / -direction.y);
    const end = (origin.y + 2) / -direction.y, step = Math.max(.02, (end - a) / 420);
    for (let d = a; d <= end; d += step) {
      if (!under(d)) { a = d; continue; }
      let b = d;
      for (let i = 0; i < 9; i++) under((a + b) / 2) ? b = (a + b) / 2 : a = (a + b) / 2;
      const x = origin.x + direction.x * b, z = origin.z + direction.z * b, lake = lakeAt(x, z), edge = Math.min(x - lake.box.x, z - lake.box.y, lake.box.x + lake.box.z - x, lake.box.y + lake.box.w - z);
      return edge < 5 ? null : { ...lake.probe(x, z), of: lake };
    }
    return null;
  }
  controls.addEventListener("start", () => { stop(); touched(); });
  controls.addEventListener("change", wake);
  let hover = 0, pressed;
  canvas.addEventListener("pointermove", event => {
    if (event.pointerType === "touch" || event.buttons || hover) return;
    hover = requestAnimationFrame(() => {
      hover = 0;
      if (stacked === null || motion || playing) return;
      hovered(pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY);
    });
  });
  canvas.addEventListener("pointerleave", () => hovered(null));
  canvas.addEventListener("pointerdown", event => { pressed = [event.offsetX, event.offsetY]; });
  canvas.addEventListener("click", event => {
    if (stacked === null || !pressed || Math.hypot(event.offsetX - pressed[0], event.offsetY - pressed[1]) > 5) return;
    hovered(pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY);
  });
  canvas.addEventListener("keydown", event => {
    const turn = { ArrowLeft: -6, ArrowRight: 6 }[event.key], tip = { ArrowUp: 4, ArrowDown: -4 }[event.key], zoom = { "+": .8, "=": .8, "-": 1.25 }[event.key];
    if (!turn && !tip && !zoom) return;
    event.preventDefault();
    stop();
    touched();
    const v = pose();
    if (event.shiftKey && (turn || tip)) {
      const step = v.dist * .06, a = v.turn * RAD, side = Math.sign(turn ?? 0) * step, ahead = Math.sign(tip ?? 0) * step;
      v.x += Math.cos(a) * side + Math.sin(a) * ahead;
      v.z += Math.sin(a) * side - Math.cos(a) * ahead;
    } else { v.turn += turn ?? 0; v.pitch = clamp(v.pitch + (tip ?? 0), 9, 89); v.dist = clamp(v.dist * (zoom ?? 1), 3, FAR); }
    place(v);
    wake();
  });

  return {
    lakes, add, names, arrange, setDay, pose, place, between, fit, home, go, animate, stop, fade, draw, wake, pick, resize,
    start() { new ResizeObserver(resize).observe(root); resize(); },
    playing(on) { playing = on; draw(); },
    labels(on) { labelsOn = on; draw(); },
    room(next, boxes) { free = next; panels = boxes; resize(); },
    tall: () => open(STACK), size: () => [width, height]
  };
}
