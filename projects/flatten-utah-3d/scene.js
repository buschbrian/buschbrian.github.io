import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { data2d, heights } from "/projects/lake-bonneville/grids.js";
import { terrain } from "/projects/lake-bonneville/terrain.js";
import { ORDER } from "./model.js";
import { CLASSES } from "./places.js";
import { DATUM, edgeFragment, edgeVertex, gapFragment, gapVertex, landFragment, landVertex, mapFragment, mapVertex, paperFragment, paperVertex } from "./shaders.js";

const RAD = Math.PI / 180, FARTHEST = 2600, NEAREST = 14; // km
const HATCH = { utm: 25, spc83: 20, state: 25, regional: 10, local: 4 }; // km between the lines on the paper
export const ease = t => t * t * (3 - 2 * t);
const rgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
const square = hex => new THREE.Vector3(...rgb(hex).map(v => (v / 255) ** 2));

// Every second cell is enough for a phone and needs a quarter of the memory.
function thin(values, cols, rows, Type) {
  const w = cols >> 1, h = rows >> 1, out = new Type(w * h);
  for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) out[i] = values[2 * r * cols + 2 * c];
  return [out, w, h];
}

export function stage(root, data, { touched, moved, whole, hovered, clicked, small }) {
  const canvas = root.querySelector("canvas"), layer = root.querySelector(".labels"), { info } = data;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.getContext().getExtension("EXT_color_buffer_float") || renderer.getContext().getExtension("EXT_color_buffer_half_float");
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 3000), scene = new THREE.Scene();
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { minDistance: NEAREST, maxDistance: FARTHEST, maxPolarAngle: 96 * RAD, screenSpacePanning: false, zoomToCursor: true, zoomSpeed: .8 });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const width = info.cols * info.cell / 1000, depth = info.rows * info.cell / 1000, frame = [info.west / 1000, -info.north / 1000, width, depth];
  let system = "utm", wide = 1, tall = 1, queued = 0, stale = true, free = { left: 0, top: 0, right: 1, bottom: 1 };
  const labels = [], point = new THREE.Vector3(), ray = new THREE.Raycaster(), mouse = new THREE.Vector2();

  let { height, water } = data, cols = info.cols, rows = info.rows, cell = info.cell;
  if (small) {
    [water] = thin(water, cols, rows, Uint8Array);
    [height, cols, rows] = thin(height, cols, rows, Float32Array);
    cell *= 2;
  }
  // Slopes keep their sign and the root of their size, so gentle ground still has fine steps in one byte.
  const slope = new Uint8Array(cols * rows * 2), code = v => Math.round(128 + 127 * Math.sign(v) * Math.sqrt(Math.min(1, Math.abs(v))));
  for (let r = 0, i = 0; r < rows; r++) {
    const n = r ? cols : 0, s = r < rows - 1 ? cols : 0;
    for (let c = 0; c < cols; c++, i++) {
      const w = c ? 1 : 0, e = c < cols - 1 ? 1 : 0;
      slope[2 * i] = code((height[i + e] - height[i - w]) / ((e + w) * cell));
      slope[2 * i + 1] = code((height[i + s] - height[i - n]) / ((s + n) / cols * cell));
    }
  }
  const smooth = texture => Object.assign(texture, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
  const size = small ? 1024 : 2048, target = (format, type) => new THREE.WebGLRenderTarget(size, Math.round(size * depth / width), { format, type, samples: 4, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  const paperMap = target(THREE.RGBAFormat, THREE.HalfFloatType), mask = target(THREE.RedFormat, THREE.UnsignedByteType);
  const uniforms = {
    uHeight: { value: heights(height, cols, rows, m => m - DATUM) }, uNormal: { value: smooth(data2d(slope, cols, rows, THREE.RGFormat, THREE.UnsignedByteType)) },
    uWater: { value: smooth(data2d(water, cols, rows, THREE.RedFormat, THREE.UnsignedByteType)) }, uPaperMap: { value: paperMap.texture }, uMask: { value: mask.texture },
    uFrame: { value: new THREE.Vector4(...frame) }, uCell: { value: cell / 1000 }, uLift: { value: 12 }, uCurve: { value: 1 }, uCut: { value: 1e6 }, uCutEnds: { value: new THREE.Vector2(frame[0], frame[0] + width) },
    uClass: { value: CLASSES.map(square) }, uBare: { value: square("b9ab95") }, uLake: { value: square("a9c3cf") }, uSheet: { value: square("ffffff") }, uInk: { value: square("4a3528") },
    uSun: { value: new THREE.Vector3(-.62, .62, -.48).normalize() }, uTime: { value: 1 }, uFade: { value: 1 }, uPick: { value: -1 }, uOpacity: { value: .58 },
    uWidth: { value: small ? 1 : 1.5 }, uScreen: { value: new THREE.Vector2(1, 1) }
  };
  const land = terrain(new THREE.ShaderMaterial({ uniforms, vertexShader: landVertex, fragmentShader: landFragment, side: THREE.DoubleSide }), frame, { small: small ? 25.6 : 12.8, levels: small ? 5 : 6, low: -190, high: 40 });
  scene.add(land);

  // One set of sheets for each system. Only the current one is drawn.
  const above = new THREE.Scene(), flat = new THREE.Camera(), sets = {};
  const quad = new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]);
  for (const id of ORDER) {
    const sheet = data.sheets[id], n = sheet.corners, position = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) position.set([sheet.xy[2 * i], sheet.xy[2 * i + 1], 0], 3 * i);
    const geometry = new THREE.BufferGeometry(), attribute = (name, values, k = 1) => geometry.setAttribute(name, new THREE.BufferAttribute(values, k));
    attribute("position", position, 3);
    attribute("aTo", sheet.heights[id]);
    attribute("aFrom", sheet.heights[id].slice());
    attribute("aAcross", sheet.across);
    attribute("aZone", Float32Array.from(sheet.zone));
    geometry.setIndex(new THREE.BufferAttribute(sheet.index, 1));
    const own = { ...uniforms, uHatch: { value: HATCH[id] } };
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: own, vertexShader: paperVertex, fragmentShader: paperFragment, transparent: true, side: THREE.DoubleSide }));
    const map = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: own, vertexShader: mapVertex, fragmentShader: mapFragment, side: THREE.DoubleSide, depthTest: false }));
    const lines = new THREE.InstancedBufferGeometry(), count = sheet.edges, ends = new Float32Array(count * 4), zones = new Float32Array(count), h = new Float32Array(count * 4);
    for (let e = 0; e < count; e++) {
      const a = sheet.edge[2 * e], b = sheet.edge[2 * e + 1];
      ends.set([sheet.xy[2 * a], sheet.xy[2 * a + 1], sheet.xy[2 * b], sheet.xy[2 * b + 1]], 4 * e);
      zones[e] = sheet.zone[a];
    }
    lines.setAttribute("position", new THREE.BufferAttribute(quad, 3));
    lines.setIndex([0, 1, 2, 0, 2, 3]);
    lines.setAttribute("aEnds", new THREE.InstancedBufferAttribute(ends, 4));
    lines.setAttribute("aZone", new THREE.InstancedBufferAttribute(zones, 1));
    lines.setAttribute("aHeights", new THREE.InstancedBufferAttribute(h, 4));
    lines.instanceCount = count;
    const edge = new THREE.Mesh(lines, new THREE.ShaderMaterial({ uniforms: own, vertexShader: edgeVertex, fragmentShader: edgeFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    for (const m of [mesh, map, edge]) { m.frustumCulled = false; m.visible = false; }
    mesh.renderOrder = 2;
    edge.renderOrder = 3;
    scene.add(mesh, edge);
    above.add(map);
    sets[id] = { sheet, mesh, map, edge, from(other) {
      const start = sheet.heights[other], end = sheet.heights[id];
      geometry.attributes.aFrom.array.set(start);
      geometry.attributes.aFrom.needsUpdate = true;
      for (let e = 0; e < count; e++) {
        const a = sheet.edge[2 * e], b = sheet.edge[2 * e + 1];
        h.set([start[a], start[b], end[a], end[b]], 4 * e);
      }
      lines.attributes.aHeights.needsUpdate = true;
    } };
  }
  // The outline of Utah, drawn once.
  sets.utm.map.visible = true;
  renderer.setRenderTarget(mask);
  const whiten = new THREE.ShaderMaterial({ uniforms, vertexShader: mapVertex, fragmentShader: "void main() { gl_FragColor = vec4(1.); }", side: THREE.DoubleSide, depthTest: false });
  above.overrideMaterial = whiten;
  renderer.setClearColor(0, 0);
  renderer.clear();
  renderer.render(above, flat);
  above.overrideMaterial = null;
  renderer.setRenderTarget(null);

  // The space between ground and paper: a strip around the state, and one that follows the cut.
  const strips = [], sides = [], strip = [];
  function curtain(points, side) {
    points.forEach(([x, z, along], i) => {
      const a = sides.length;
      strips.push(x, z, along, x, z, along);
      sides.push(side, side + 1);
      if (i) strip.push(a - 2, a, a - 1, a - 1, a, a + 1);
    });
  }
  const outline = data.sheets.utm, next = new Map();
  for (let e = 0; e < outline.edges; e++) next.set(outline.edge[2 * e], outline.edge[2 * e + 1]);
  const ring = [];
  for (let first = outline.edge[0], i = first; ring.length <= outline.edges;) { ring.push([outline.xy[2 * i] / 1000, -outline.xy[2 * i + 1] / 1000]); i = next.get(i); if (i === undefined || i === first) break; }
  const turning = ring.reduce((sum, [x, z], i) => { const [a, b] = ring[(i + 1) % ring.length]; return sum + x * b - a * z; }, 0) > 0 ? 1 : -1, points = [];
  let along = 0;
  ring.forEach(([x, z], i) => {
    const [a, b] = ring[(i + 1) % ring.length], long = Math.hypot(a - x, b - z), pieces = Math.max(1, Math.ceil(long / .5)), dx = (a - x) / long, dz = (b - z) / long;
    for (let p = 0; p < pieces; p++) points.push([x + dx * long * p / pieces - dz * turning * .5, z + dz * long * p / pieces + dx * turning * .5, along + long * p / pieces]);
    along += long;
  });
  points.push([points[0][0], points[0][1], along]);
  curtain(points, 0);
  const edgeEnd = strip.length, cutPoints = [];
  for (let i = 0; i <= 1500; i++) cutPoints.push([i / 1500, 0, 0]);
  curtain(cutPoints, 2);
  const gapGeometry = new THREE.BufferGeometry();
  gapGeometry.setAttribute("position", new THREE.Float32BufferAttribute(strips, 3));
  gapGeometry.setAttribute("aSide", new THREE.Float32BufferAttribute(sides, 1));
  gapGeometry.setIndex(strip);
  gapGeometry.setDrawRange(0, edgeEnd);
  const gap = new THREE.Mesh(gapGeometry, new THREE.ShaderMaterial({ uniforms, vertexShader: gapVertex, fragmentShader: gapFragment, transparent: true, side: THREE.DoubleSide }));
  gap.frustumCulled = false;
  gap.renderOrder = 1;
  scene.add(gap);

  // A plumb line at the pointer, from the ground to the paper.
  const plumb = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8), new THREE.MeshBasicMaterial({ color: "#2c1e1b", depthTest: false, transparent: true, opacity: .85 }));
  plumb.visible = false;
  plumb.renderOrder = 5;
  scene.add(plumb);

  const lift = (m, x = 0, z = 0) => ((m - DATUM) / 1000 - (x * x + z * z) / 12742 * uniforms.uCurve.value) * uniforms.uLift.value;
  const groundAt = (x, z) => data.ground(x * 1000, -z * 1000) ?? DATUM, topAt = (x, z) => lift(groundAt(x, z), x, z);

  function show(id, from = id) {
    system = id;
    for (const key of ORDER) for (const m of [sets[key].mesh, sets[key].map, sets[key].edge]) m.visible = key === id;
    sets[id].from(from);
    stale = true;
    draw();
  }
  function setCut(part) {
    uniforms.uCut.value = part === null ? 1e6 : frame[1] + depth * (1 - part);
    gapGeometry.setDrawRange(0, part === null ? edgeEnd : strip.length);
    draw();
  }
  function point3(spot) {
    plumb.visible = Boolean(spot && spot.paper !== null);
    if (plumb.visible) {
      const a = lift(spot.ground, spot.x, spot.z), b = lift(spot.paper, spot.x, spot.z), thick = controls.getDistance() * .0011;
      plumb.position.set(spot.x, (a + b) / 2, spot.z);
      plumb.scale.set(thick, Math.max(.01, Math.abs(a - b)), thick);
    }
    draw();
  }

  function tag(text, x, y, kind) {
    const element = document.createElement("span");
    element.className = kind;
    element.textContent = text;
    layer.append(element);
    labels.push({ element, x: x / 1000, z: -y / 1000, w: element.offsetWidth });
  }

  // A view is a target, the direction the camera looks, a pitch and a distance.
  function pose() {
    const o = camera.position.clone().sub(controls.target), dist = o.length();
    return { x: controls.target.x, y: controls.target.y, z: controls.target.z, dist, pitch: Math.asin(o.y / dist) / RAD, turn: Math.atan2(-o.x, o.z) / RAD };
  }
  function aim(v) {
    controls.target.set(v.x, v.y, v.z);
    const level = Math.cos(v.pitch * RAD) * v.dist;
    camera.position.set(v.x - Math.sin(v.turn * RAD) * level, v.y + Math.sin(v.pitch * RAD) * v.dist, v.z + Math.cos(v.turn * RAD) * level);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
  }
  function place(v) {
    aim(v);
    controls.update();
    draw();
  }
  // Fit a box of ground and paper to the part of the window that no panel covers.
  function fit({ box = [info.west, info.south, info.west + info.cols * info.cell, info.north], turn = -24, pitch = 30, ids = [system], pad = 1, curve = uniforms.uCurve.value, tallness = uniforms.uLift.value, cut = null, only = null } = {}) {
    const before = pose(), now = [uniforms.uCurve.value, uniforms.uLift.value], spots = [];
    uniforms.uCurve.value = curve;
    uniforms.uLift.value = tallness;
    const [x0, low, x1, y1] = box, y0 = cut === null ? low : info.north - depth * 1000 * (1 - cut), n = 44;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * j / n;
      const g = data.inUtah(x, y) ? data.ground(x, y) : null;
      if (g === null || only !== null && data.paper(system, x, y)?.zone !== only) continue;
      spots.push([x / 1000, lift(g, x / 1000, y / 1000), -y / 1000]);
      for (const id of ids) { const p = data.paper(id, x, y); if (p) spots.push([x / 1000, lift(p.h, x / 1000, y / 1000), -y / 1000]); }
    }
    [uniforms.uCurve.value, uniforms.uLift.value] = now;
    const middle = k => (Math.min(...spots.map(s => s[k])) + Math.max(...spots.map(s => s[k]))) / 2;
    const v = { x: middle(0), y: middle(1), z: middle(2), turn, pitch, dist: Math.max(x1 - x0, y1 - y0) / 1000 * 2.4 };
    const right = new THREE.Vector3(), up = new THREE.Vector3();
    for (let round = 0; round < 10; round++) {
      aim(v);
      let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
      for (const s of spots) {
        point.set(...s).project(camera);
        const px = (point.x + 1) * wide / 2, py = (1 - point.y) * tall / 2;
        l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py);
      }
      const scale = 2 * v.dist * Math.tan(camera.fov / 2 * RAD) / tall;
      const dx = ((l + r) / 2 - (free.left + free.right) / 2) * scale, dy = -((t + b) / 2 - (free.top + free.bottom) / 2) * scale;
      right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
      v.x += right.x * dx + up.x * dy; v.y += right.y * dx + up.y * dy; v.z += right.z * dx + up.z * dy;
      v.dist = Math.min(FARTHEST, Math.max(NEAREST, v.dist * pad * Math.max((r - l) / (free.right - free.left), (b - t) / (free.bottom - free.top))));
    }
    aim(before);
    return v;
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
  // Each kind of change has its own slot, so a new camera move does not freeze another change halfway.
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
    const v = pose(), dist = Math.min(FARTHEST, Math.max(NEAREST, (motions.has("view") && goal || v.dist) * factor));
    go({ ...v, dist }, .35);
    if (motions.has("view")) goal = dist;
  }

  // March along the sight line until it goes below the ground, or below paper that lies over the ground.
  function pick(px, py) {
    mouse.set(px / wide * 2 - 1, 1 - py / tall * 2);
    ray.setFromCamera(mouse, camera);
    const { origin, direction } = ray.ray, at = d => [origin.x + direction.x * d, origin.y + direction.y * d, origin.z + direction.z * d];
    const under = d => {
      const [x, y, z] = at(d);
      if (z > uniforms.uCut.value) return false;
      const g = data.ground(x * 1000, -z * 1000);
      if (g === null || y > lift(4300, x, z) || y < lift(groundAt(x, z), x, z) - 60 * uniforms.uLift.value / 12) return false;
      if (y < lift(g, x, z)) return data.inUtah(x * 1000, -z * 1000);
      const p = data.paper(system, x * 1000, -z * 1000);
      return p !== null && y < lift(p.h, x, z);
    };
    const span = controls.getDistance() * 2.2, step = span / 500;
    for (let d = controls.getDistance() * .2; d < span; d += step) {
      if (!under(d)) continue;
      let a = d - step, c = d;
      for (let i = 0; i < 9; i++) under((a + c) / 2) ? c = (a + c) / 2 : a = (a + c) / 2;
      const [x, , z] = at(c);
      return look(x * 1000, -z * 1000);
    }
    return null;
  }
  function look(x, y) {
    const p = data.paper(system, x, y);
    return { x: x / 1000, z: -y / 1000, ground: data.ground(x, y), paper: p && p.h, zone: p ? p.zone : null };
  }

  function tags() {
    const taken = [];
    for (const label of labels) {
      // Far ground is drawn smoother, so a far label stands on the average of a few spots.
      const away = controls.getDistance() * .003;
      const y = [[0, 0], [away, 0], [-away, 0], [0, away], [0, -away]].reduce((sum, [a, b]) => sum + topAt(label.x + a, label.z + b), 0) / 5;
      point.set(label.x, y, label.z);
      let facing = true;
      // A town behind a mountain or over the curve of the Earth has no label.
      for (let s = 1; s < 26 && facing; s++) {
        const f = (s / 26) ** 1.6, sx = label.x + (camera.position.x - label.x) * f, sz = label.z + (camera.position.z - label.z) * f, sy = y + (camera.position.y - y) * f, g = data.ground(sx * 1000, -sz * 1000);
        if (g !== null && sy < lift(g, sx, sz) - .15 * uniforms.uLift.value && sz < uniforms.uCut.value) facing = false;
      }
      point.project(camera);
      const x = (point.x + 1) * wide / 2, py = (1 - point.y) * tall / 2, half = label.w / 2 + 8;
      const shown = facing && label.z < uniforms.uCut.value && point.z < 1 && x - half > free.left - 30 && x + half < free.right + 40 && py > free.top - 10 && py < free.bottom + 10 && !taken.some(o => Math.abs(o.x - x) < o.half + half && Math.abs(o.y - py) < 26);
      label.element.style.visibility = shown ? "visible" : "hidden";
      if (!shown) continue;
      taken.push({ x, y: py, half });
      label.element.style.transform = `translate(${(x - label.w / 2).toFixed(1)}px, ${py.toFixed(1)}px)`;
    }
  }
  function draw() {
    if (!queued) queued = requestAnimationFrame(render);
  }
  function render() {
    queued = 0;
    if (stale) {
      renderer.setRenderTarget(paperMap);
      renderer.clear();
      renderer.render(above, flat);
      renderer.setRenderTarget(null);
      stale = false;
    }
    const dist = controls.getDistance(), { x, z } = camera.position;
    if (data.inUtah(x * 1000, -z * 1000) && camera.position.y < topAt(x, z) + 1 && z < uniforms.uCut.value && camera.position.y > topAt(x, z) - 40) camera.position.y = topAt(x, z) + 1;
    camera.near = Math.max(.5, dist * .03);
    camera.far = dist * 2.4 + 700;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    land.choose(camera, 0, tall / (small ? 260 : 150));
    tags();
    renderer.render(scene, camera);
  }
  function resize() {
    wide = root.clientWidth;
    tall = root.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, wide * tall > 2.5e6 ? 1.25 : 1.75));
    renderer.setSize(wide, tall, false);
    uniforms.uScreen.value.set(wide, tall);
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
    if (pressed && Math.hypot(event.offsetX - pressed[0], event.offsetY - pressed[1]) < 5) clicked(pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY);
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
      v.pitch = Math.min(88, Math.max(-4, v.pitch + (tip || 0)));
      v.dist = Math.min(FARTHEST, Math.max(NEAREST, v.dist * (close || 1)));
    }
    place(v);
  });
  resize();
  return { fit, pose, place, go, zoom, animate, stop, draw, pick, look, tag, show, setCut, plumb: point3, uniforms, renderer,
    refresh() { stale = true; draw(); }, reduced: () => reduced.matches, room(space) { free = space; resize(); } };
}
