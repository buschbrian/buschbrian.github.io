import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const canvas = $("canvas"), space = $("#space"), cutInput = $("#cut"), monthInput = $("#month");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const KM = 111.195, EAST = KM * Math.cos(37.5 * Math.PI / 180);
const X = lon => (lon - 137.5) * EAST;
const Z = lat => (37.5 - lat) * KM;
const RELIEF = 6;
const EPOCH = Date.UTC(2000, 0, 1);
const secs = (y, m = 0) => (Date.UTC(y, m, 1) - EPOCH) / 1000;
const breaks = [70, 150, 300, 450, Infinity];
const classNames = ["0–70 km", "70–150 km", "150–300 km", "300–450 km", "450 km and deeper"];
const palette = ["#f6d55c", "#f39c4a", "#e0605a", "#b8559a", "#8d63d2"].map(c => new T.Color(c));
const slabColor = { kur: "#e3c9a0", izu: "#e3c9a0", ryu: "#b8d39c" };
const named = {
  "official20110311054624120_30": "2011 Tohoku earthquake",
  "official20030925195006360_27": "2003 Tokachi-oki earthquake",
  "usp000hvpa": "Off Ibaraki, 30 minutes after Tohoku",
  "usp000hvpg": "Off Iwate, 40 minutes after Tohoku",
  "us6000rtdt": "Off Aomori",
  "us6000m0xl": "Noto Peninsula",
  "usp000b73z": "Deep earthquake under Dongning, China",
  "us6000h519": "Off Fukushima",
  "us6000dher": "Off Fukushima",
  "us6000nith": "Hyuganada Sea",
  "usp000h04j": "Deep earthquake south of Honshu"
};
const fmt = n => n.toLocaleString("en-US");
const date = (t, time) => new Date(EPOCH + t * 1000).toLocaleString("en-GB", Object.assign({ timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }, time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {})) + (time ? " UTC" : "");

let n, lon, lat, depth, mag, time, kind, ids, kinds, H, tr, ex, slabs, slabGrid;
let depthScale = 1, cutLat = 38.2, tMin = 0, tMax = Infinity, slabOn = true, surfaceOn = true, selected = -1, view = "oblique";
let dirty = true, tween = null, playing = 0, story = null, largeList = [];
const cutZ = () => cutLat <= 29.05 ? Z(29) + 20 : Z(cutLat);

const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.localClippingEnabled = true;
renderer.setClearColor(0x111417);
const scene = new T.Scene();
const camera = new T.OrthographicCamera(-1, 1, 1, -1, -20000, 20000);
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.12;
orbit.minZoom = 0.6;
orbit.maxZoom = 9;
orbit.maxPolarAngle = Math.PI * 0.8;
orbit.screenSpacePanning = true;
orbit.addEventListener("change", () => { dirty = true; });
const clip = new T.Plane(new T.Vector3(0, 0, -1), 0);

function elevation(lo, la) {
  const fx = Math.min(Math.max((lo - tr.lon0) / (tr.lon1 - tr.lon0), 0), 1) * (tr.cols - 1);
  const fy = Math.min(Math.max((tr.lat0 - la) / (tr.lat0 - tr.lat1), 0), 1) * (tr.rows - 1);
  const i = Math.min(Math.floor(fx), tr.cols - 2), j = Math.min(Math.floor(fy), tr.rows - 2);
  const a = fx - i, b = fy - j, k = j * tr.cols + i;
  return ((H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + tr.cols] * (1 - a) + H[k + tr.cols + 1] * a) * b) / 1000;
}

function yAt(lo, la, d) {
  const e = elevation(lo, la);
  const below = Math.max(d + e, 0.5);
  const dd = below - e;
  const w = Math.min(Math.max(1 - below / 100, 0), 1);
  return -dd * depthScale + e * (RELIEF - depthScale) * w;
}

function slabDepth(key, lo, la) {
  const s = slabs[key], g = slabGrid[key];
  const fx = (lo - s.lon0) * 10, fy = (la - s.lat0) * 10;
  const i = Math.floor(fx), j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= s.cols - 1 || j >= s.rows - 1) return null;
  const v = [g[j * s.cols + i], g[j * s.cols + i + 1], g[(j + 1) * s.cols + i], g[(j + 1) * s.cols + i + 1]];
  if (v.some(x => x === -32768)) return null;
  const a = fx - i, b = fy - j;
  return ((v[0] * (1 - a) + v[1] * a) * (1 - b) + (v[2] * (1 - a) + v[3] * a) * b) / 10;
}

const pointVertex = `
attribute float size;
attribute float t;
attribute vec3 tint;
uniform float cutZ, cutOn, tMin, tMax, scale, xray;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vColor = tint;
  if (t < tMin || t > tMax || world.z > cutZ) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float behind = cutZ - world.z;
  vAlpha = (cutOn > 0.5 ? mix(1.0, 0.3, smoothstep(40.0, 600.0, behind)) : 1.0) * (xray > 0.5 ? 0.28 : 0.92);
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_PointSize = size * scale;
}`;
const pointFragment = `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  vec3 c = mix(vColor, vec3(0.07, 0.08, 0.09), smoothstep(0.68, 0.8, r));
  gl_FragColor = vec4(c, vAlpha);
}`;
const slabVertex = `
attribute float depth;
varying float vDepth;
varying float vZ;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vDepth = depth;
  vZ = world.z;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;
const slabFragment = `
uniform vec3 color;
uniform float cutZ;
varying float vDepth;
varying float vZ;
void main() {
  if (vZ > cutZ) discard;
  float d = vDepth / 50.0;
  float line = 1.0 - min(abs(fract(d - 0.5) - 0.5) / fwidth(d), 1.0);
  gl_FragColor = vec4(color, 0.12 + 0.55 * line);
}`;

const pointUniforms = { cutZ: { value: 0 }, cutOn: { value: 1 }, tMin: { value: 0 }, tMax: { value: 1e10 }, scale: { value: 1 }, xray: { value: 0 } };
let surface, outline, points, ghost, slabMeshes = [], slabLines, profile, panel, stem;
const groupPanel = new T.Group();
scene.add(groupPanel);

function buildSurface(texture) {
  const { cols, rows } = tr;
  const pos = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const lo = tr.lon0 + i / (cols - 1) * (tr.lon1 - tr.lon0), la = tr.lat0 + j / (rows - 1) * (tr.lat1 - tr.lat0);
    const k = j * cols + i;
    pos.set([X(lo), H[k] / 1000 * RELIEF, Z(la)], k * 3);
    uv.set([(lo - ex.lon0) / (ex.lon1 - ex.lon0), 1 - (ex.lat0 - la) / (ex.lat0 - ex.lat1)], k * 2);
  }
  const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let q = 0;
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    index.set([a, c, b, b, c, d], q);
    q += 6;
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  g.setIndex(new T.BufferAttribute(index, 1));
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  surface = new T.Mesh(g, new T.MeshBasicMaterial({ map: texture, clippingPlanes: [clip] }));
  surface.renderOrder = 0;
  scene.add(surface);
  const edge = [];
  const push = (i, j) => { const k = j * cols + i; edge.push(pos[k * 3], pos[k * 3 + 1] + 0.5, pos[k * 3 + 2]); };
  for (let i = 0; i < cols; i++) push(i, 0);
  for (let j = 0; j < rows; j++) push(cols - 1, j);
  for (let i = cols - 1; i >= 0; i--) push(i, rows - 1);
  for (let j = rows - 1; j >= 0; j--) push(0, j);
  const og = new T.BufferGeometry();
  og.setAttribute("position", new T.Float32BufferAttribute(edge, 3));
  outline = new T.Line(og, new T.LineBasicMaterial({ color: 0x8a969b, clippingPlanes: [clip] }));
  scene.add(outline);
}

function buildPoints() {
  const pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), size = new Float32Array(n), t = new Float32Array(n);
  const order = [...Array(n).keys()].sort((a, b) => mag[a] - mag[b]);
  for (const [k, i] of order.entries()) {
    pos.set([X(lon[i]), yAt(lon[i], lat[i], depth[i]), Z(lat[i])], k * 3);
    const c = palette[breaks.findIndex(b => depth[i] < b)];
    tint.set([c.r, c.g, c.b], k * 3);
    size[k] = 2.4 + (mag[i] - 4.5) * 2.7;
    t[k] = time[i];
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  g.setAttribute("tint", new T.BufferAttribute(tint, 3));
  g.setAttribute("size", new T.BufferAttribute(size, 1));
  g.setAttribute("t", new T.BufferAttribute(t, 1));
  const material = xray => new T.ShaderMaterial({
    uniforms: Object.assign({}, pointUniforms, { xray: { value: xray } }),
    vertexShader: pointVertex, fragmentShader: pointFragment, transparent: true,
    depthWrite: !xray, depthFunc: xray ? T.GreaterDepth : T.LessEqualDepth
  });
  if (points) { points.geometry.dispose(); scene.remove(points, ghost); }
  points = new T.Points(g, material(0));
  ghost = new T.Points(g, material(1));
  ghost.renderOrder = 1;
  points.renderOrder = 2;
  ghost.frustumCulled = points.frustumCulled = false;
  scene.add(ghost, points);
}

function buildSlabs() {
  for (const m of slabMeshes) { m.geometry.dispose(); scene.remove(m); }
  slabMeshes = [];
  for (const [key, s] of Object.entries(slabs)) {
    const g = slabGrid[key], pos = [], dep = [], index = [], id = new Int32Array(s.cols * s.rows).fill(-1);
    for (let j = 0; j < s.rows; j++) for (let i = 0; i < s.cols; i++) {
      const v = g[j * s.cols + i];
      if (v === -32768) continue;
      const lo = s.lon0 + i / 10, la = s.lat0 + j / 10, d = v / 10;
      id[j * s.cols + i] = dep.length;
      pos.push(X(lo), yAt(lo, la, d), Z(la));
      dep.push(d);
    }
    for (let j = 0; j < s.rows - 1; j++) for (let i = 0; i < s.cols - 1; i++) {
      const a = id[j * s.cols + i], b = id[j * s.cols + i + 1], c = id[(j + 1) * s.cols + i], d = id[(j + 1) * s.cols + i + 1];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      index.push(a, b, c, b, d, c);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute("depth", new T.Float32BufferAttribute(dep, 1));
    geo.setIndex(index);
    const mesh = new T.Mesh(geo, new T.ShaderMaterial({
      uniforms: { color: { value: new T.Color(slabColor[key]) }, cutZ: pointUniforms.cutZ },
      vertexShader: slabVertex, fragmentShader: slabFragment, transparent: true, depthWrite: false, side: T.DoubleSide
    }));
    mesh.renderOrder = 3;
    mesh.visible = slabOn;
    slabMeshes.push(mesh);
    scene.add(mesh);
  }
}

function lines(segments, color, opacity) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(segments, 3));
  return new T.LineSegments(g, new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}

function buildPanel() {
  for (const c of [...groupPanel.children]) { c.geometry.dispose(); groupPanel.remove(c); }
  const seg = [], x0 = X(128), x1 = X(147), bottom = -600 * depthScale;
  for (const d of [100, 200, 300, 400, 500, 600]) seg.push(x0, -d * depthScale, 0, x1, -d * depthScale, 0);
  for (const lo of [128, 130, 135, 140, 145, 147]) seg.push(X(lo), 0, 0, X(lo), bottom, 0);
  groupPanel.add(lines(seg, 0xffffff, 0.13));
}

function buildCut() {
  for (const o of [profile, slabLines]) if (o) { o.geometry.dispose(); scene.remove(o); }
  const z = cutZ(), on = cutLat > 29.05;
  pointUniforms.cutZ.value = z;
  pointUniforms.cutOn.value = on ? 1 : 0;
  clip.constant = z;
  groupPanel.position.z = on ? z : Z(29);
  const la = on ? cutLat : 29.05, seg = [];
  let prev = null;
  for (let lo = 128; lo <= 147.001; lo += 0.02) {
    const p = [X(lo), elevation(lo, la) * RELIEF + 0.6, Z(la) + (on ? 0 : 1)];
    if (prev) seg.push(...prev, ...p);
    prev = p;
  }
  profile = lines(seg, 0xf2efe6, 1);
  profile.visible = surfaceOn;
  scene.add(profile);
  const s2 = [], colors = [];
  if (on) for (const key of Object.keys(slabs)) {
    let last = null;
    for (let lo = 128; lo <= 147.001; lo += 0.05) {
      const d = slabDepth(key, lo, la);
      const p = d == null ? null : [X(lo), yAt(lo, la, d), Z(la)];
      if (p && last) { s2.push(...last, ...p); const c = new T.Color(slabColor[key]); colors.push(c.r, c.g, c.b, c.r, c.g, c.b); }
      last = p;
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(s2, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  slabLines = new T.LineSegments(g, new T.LineBasicMaterial({ vertexColors: true }));
  slabLines.visible = slabOn;
  scene.add(slabLines);
  $("#cutlabel").textContent = on ? "Cut at " + cutLat.toFixed(1) + "° N" : "No cut";
  cutInput.setAttribute("aria-valuetext", $("#cutlabel").textContent);
  dirty = true;
}

function buildStem() {
  if (stem) { stem.geometry.dispose(); scene.remove(stem); stem = null; }
  if (selected < 0) return;
  const i = selected, top = elevation(lon[i], lat[i]) * RELIEF;
  stem = lines([X(lon[i]), top, Z(lat[i]), X(lon[i]), yAt(lon[i], lat[i], depth[i]), Z(lat[i])], 0xffffff, 0.7);
  scene.add(stem);
}

function frustum() {
  const w = space.clientWidth, h = space.clientHeight, aspect = w / h;
  let hh = 1150, hw = hh * aspect;
  if (hw < 980) { hw = 980; hh = hw / aspect; }
  Object.assign(camera, { left: -hw, right: hw, top: hh, bottom: -hh });
  camera.updateProjectionMatrix();
  return { hw, hh };
}

function goal(name) {
  const { hw, hh } = frustum();
  const z = cutLat > 29.05 ? cutZ() : 0;
  if (name === "section") return { theta: 0, phi: Math.PI / 2 - 0.015, zoom: Math.min(hw / 930, hh / (300 * depthScale + 120)), target: new T.Vector3(0, -300 * depthScale + 30, cutLat > 29.05 ? z : Z(29)) };
  if (name === "map") return { theta: 0, phi: 0.0001, zoom: Math.min(hw / 900, hh / 1000), target: new T.Vector3(0, 0, 0) };
  return { theta: 0.5, phi: 1.08, zoom: Math.min(1.32, hw / 1060), target: new T.Vector3(110, -170 * depthScale, 60) };
}

function spherical() {
  const v = camera.position.clone().sub(orbit.target);
  return { theta: Math.atan2(v.x, v.z), phi: Math.acos(Math.min(Math.max(v.y / v.length(), -1), 1)), zoom: camera.zoom, target: orbit.target.clone() };
}

function place(s) {
  const r = 6000;
  camera.position.set(s.target.x + r * Math.sin(s.phi) * Math.sin(s.theta), s.target.y + r * Math.cos(s.phi), s.target.z + r * Math.sin(s.phi) * Math.cos(s.theta));
  camera.zoom = s.zoom;
  camera.updateProjectionMatrix();
  orbit.target.copy(s.target);
  orbit.update();
  dirty = true;
}

function fly(name) {
  view = name;
  for (const b of all("#views button")) b.setAttribute("aria-pressed", String(b.dataset.view === name));
  const to = goal(name);
  if (reduced.matches) { place(to); return; }
  const from = spherical();
  let dt = to.theta - from.theta;
  if (dt > Math.PI) dt -= 2 * Math.PI;
  if (dt < -Math.PI) dt += 2 * Math.PI;
  tween = { from, to, dt, start: performance.now() };
  orbit.enabled = false;
}

function step(now) {
  if (tween) {
    const k = Math.min((now - tween.start) / 900, 1), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    const f = tween.from, t = tween.to;
    place({ theta: f.theta + tween.dt * e, phi: f.phi + (t.phi - f.phi) * e, zoom: f.zoom + (t.zoom - f.zoom) * e, target: f.target.clone().lerp(t.target, e) });
    if (k === 1) { tween = null; orbit.enabled = true; }
  }
  if (playing) {
    const m = Math.min(312, +monthInput.value + 1);
    monthInput.value = m;
    setTime();
    if (m === 312) stopPlay();
  }
  orbit.update();
  if (dirty) { render(); dirty = false; }
  requestAnimationFrame(step);
}

const labelDefs = [
  ["Sea of Japan", "sea", 134.6, 40.3], ["Pacific Ocean", "sea", 145.2, 34.2], ["Philippine Sea", "sea", 135.2, 30.2],
  ["Japan Trench", "feature", 144.3, 38.9], ["Kuril Trench", "feature", 146.3, 42.5], ["Izu–Bonin Trench", "feature", 142.6, 31.2], ["Nankai Trough", "feature", 135.4, 32.85],
  ["Tokyo", "city", 139.69, 35.69], ["Sendai", "city", 140.87, 38.27], ["Sapporo", "city", 141.35, 43.06], ["Osaka", "city", 135.5, 34.69],
  ["Fukuoka", "city", 130.4, 33.59], ["Vladivostok", "city", 131.89, 43.12], ["Busan", "city", 129.08, 35.18],
  ["Pacific plate", "plate", 135.6, 41.2, "kur"], ["Pacific plate", "plate", 137.2, 31.2, "izu"], ["Philippine Sea plate", "plate", 132.4, 33.9, "ryu"]
];
const labelBox = $("#labels");
const tmp = new T.Vector3();
function screen(x, y, z) {
  tmp.set(x, y, z).project(camera);
  return [(tmp.x + 1) / 2 * space.clientWidth, (1 - tmp.y) / 2 * space.clientHeight, tmp.z];
}

function drawLabels() {
  const w = space.clientWidth, narrow = w < 520, boxes = [], out = [];
  const fits = (x, y, text, left) => {
    const bw = text.length * (narrow ? 6 : 6.8) + 8, b = left ? [x, y - 9, x + bw, y + 9] : [x - bw / 2, y - 9, x + bw / 2, y + 9];
    if (b[0] < 0 || b[2] > w || b[1] < 0 || b[3] > space.clientHeight) return false;
    if (boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return false;
    boxes.push(b);
    return true;
  };
  const z = cutZ(), on = cutLat > 29.05;
  if (selected >= 0) { const p = screen(X(lon[selected]), yAt(lon[selected], lat[selected], depth[selected]), Z(lat[selected])); boxes.push([p[0] - 20, p[1] - 30, p[0] + 140, p[1] + 14]); }
  if (on && view !== "map") {
    for (const d of [100, 200, 300, 400, 500, 600]) {
      const p = screen(X(147), -d * depthScale, z), q = screen(X(128), -d * depthScale, z);
      if (view === "section") { if (fits(q[0] + 4, q[1] - 9, d + " km", true)) out.push(["axis", d + " km", q[0] - 2, q[1] - 9]); }
      else if (fits(p[0] + 6, p[1], d + " km", true)) out.push(["axis", d + " km", p[0], p[1]]);
    }
    if (slabOn) for (const [key, text] of [["kur", "Pacific plate"], ["izu", "Pacific plate"], ["ryu", "Philippine Sea plate"]]) {
      let best = null;
      for (let lo = 128; lo <= 147; lo += 0.1) {
        const d = slabDepth(key, lo, cutLat);
        if (d != null && (!best || Math.abs(d - 260) < Math.abs(best[1] - 260))) best = [lo, d];
      }
      if (!best) continue;
      const p = screen(X(best[0]), yAt(best[0], cutLat, best[1]), z);
      if (fits(p[0] + 8, p[1] + 16, text, true)) out.push(["plate left", text, p[0] + 8, p[1] + 16]);
    }
    if (view === "section") for (const lo of [130, 135, 140, 145]) {
      const p = screen(X(lo), -600 * depthScale, z);
      out.push(["axis", lo + "° E", p[0] - 18, p[1] + 14]);
    }
  }
  for (const [text, cls, lo, la, key] of labelDefs) {
    if (Z(la) > z) continue;
    let p;
    if (cls === "plate") continue;
    {
      if (!surfaceOn || (narrow && cls === "feature" && view === "oblique")) continue;
      p = screen(X(lo), elevation(lo, la) * RELIEF, Z(la));
    }
    const cx = cls === "city" ? p[0] + text.length * 3.4 + 6 : p[0];
    if (fits(cx, p[1], text)) out.push([cls, text, p[0], p[1]]);
  }
  labelBox.replaceChildren(...out.map(([cls, text, x, y]) => {
    const s = document.createElement("span");
    s.className = cls;
    s.textContent = text;
    s.style.left = x.toFixed(1) + "px";
    s.style.top = y.toFixed(1) + "px";
    return s;
  }));
  const pin = $("#pin");
  const vis = selected >= 0 && time[selected] >= tMin && time[selected] <= tMax && Z(lat[selected]) <= z + 0.1;
  pin.hidden = !vis;
  if (vis) {
    const p = screen(X(lon[selected]), yAt(lon[selected], lat[selected], depth[selected]), Z(lat[selected]));
    pin.style.left = p[0] + "px";
    pin.style.top = p[1] + "px";
    pin.classList.toggle("flip", p[0] > space.clientWidth - 130);
    pin.firstChild.textContent = "M " + mag[selected].toFixed(1) + " · " + Math.round(depth[selected]) + " km";
  }
}

function render() {
  pointUniforms.scale.value = Math.min(Math.max(space.clientWidth / 1000, 0.75), 1.1) * Math.sqrt(camera.zoom) * renderer.getPixelRatio();
  renderer.render(scene, camera);
  drawLabels();
}

function setTime() {
  const m = +monthInput.value;
  tMax = secs(2000, m) - 1;
  pointUniforms.tMin.value = tMin;
  pointUniforms.tMax.value = tMax;
  const counts = [0, 0, 0, 0, 0];
  let shown = 0;
  for (let i = 0; i < n; i++) if (time[i] >= tMin && time[i] <= tMax) { counts[breaks.findIndex(b => depth[i] < b)]++; shown++; }
  for (const [k, row] of all("#classes div").entries()) row.lastChild.textContent = fmt(counts[k]);
  const through = new Date(EPOCH + (tMax - 86400 * 2) * 1000).toLocaleDateString("en-GB", { timeZone: "UTC", month: "short", year: "numeric" });
  $("#count").textContent = (tMin > 0 ? "2025 · " : "January 2000 through " + through + " · ") + fmt(shown) + " earthquakes";
  monthInput.setAttribute("aria-valuetext", through);
  for (const [k, bar] of all("#bars i").entries()) {
    bar.classList.toggle("on", secs(2000 + k) <= tMax && secs(2001 + k) > tMin);
  }
  dirty = true;
}

function stopPlay() {
  playing = 0;
  $("#play").textContent = "Play 2000–2025";
}

function select(i, quiet) {
  selected = i;
  buildStem();
  if (i < 0) {
    $("#name").textContent = "Select an earthquake";
    $("#when").textContent = "";
    $("#facts").textContent = "Select a point, or use the arrows to step through the earthquakes of magnitude 7 or more.";
    $("#source").hidden = true;
  } else {
    const type = kinds[kind[i]];
    const label = type === "mb" ? "mb" : type === "ms" ? "Ms" : type === "m" ? "M" : "M" + type.slice(1);
    $("#when").textContent = date(time[i], true);
    $("#name").textContent = named[ids[i]] || "Magnitude " + mag[i].toFixed(1) + " earthquake";
    $("#facts").textContent = label + " " + mag[i].toFixed(1) + " · " + Math.round(depth[i]) + " km deep · " + lat[i].toFixed(2) + "° N, " + lon[i].toFixed(2) + "° E";
    const src = $("#source");
    src.hidden = false;
    src.href = "https://earthquake.usgs.gov/earthquakes/eventpage/" + ids[i];
    if (!quiet && Z(lat[i]) > cutZ()) { cutLat = Math.max(29.1, Math.floor((lat[i] - 0.2) * 10) / 10); cutInput.value = cutLat; buildCut(); }
  }
  dirty = true;
}

function pick(x, y) {
  let best = -1, score = 14;
  const z = cutZ();
  for (let i = 0; i < n; i++) {
    if (time[i] < tMin || time[i] > tMax || Z(lat[i]) > z) continue;
    const p = screen(X(lon[i]), yAt(lon[i], lat[i], depth[i]), Z(lat[i]));
    const s = Math.hypot(p[0] - x, p[1] - y) - (mag[i] - 4.5) * 1.5;
    if (s < score) { score = s; best = i; }
  }
  if (best >= 0) select(best, true);
}

function browse(dir) {
  const list = largeList.filter(i => time[i] >= tMin && time[i] <= tMax);
  if (!list.length) return;
  const at = list.indexOf(selected);
  select(list[at < 0 ? (dir > 0 ? 0 : list.length - 1) : (at + dir + list.length) % list.length]);
}

const captions = {};
const stories = {
  tohoku: () => { setSpan("all"); select(ids.indexOf("official20110311054624120_30")); setCut(38.1); fly("oblique"); },
  two: () => { setSpan("all"); select(-1); setCut(34.6); setSlab(true); fly("section"); },
  deep: () => { setSpan("all"); select(deepest); setCut(Math.max(29.1, Math.floor((lat[deepest] - 0.3) * 10) / 10)); fly("section"); },
  aomori: () => { setSpan("2025"); select(ids.indexOf("us6000rtdt")); setCut(40.5); fly("oblique"); }
};
function writeCaptions() {
  const year = y => { let c = 0; for (let i = 0; i < n; i++) if (time[i] >= secs(y) && time[i] < secs(y + 1)) c++; return c; };
  const counts = Array.from({ length: 26 }, (_, k) => year(2000 + k)).sort((a, b) => a - b);
  const median = (counts[12] + counts[13]) / 2, t = ids.indexOf("official20110311054624120_30"), a = ids.indexOf("us6000rtdt");
  captions.tohoku = "The magnitude " + mag[t].toFixed(1) + " earthquake began " + Math.round(depth[t]) + " km down, where the Pacific plate slides under northern Honshu. The catalog lists " + fmt(year(2011)) + " earthquakes in this window for 2011, against a median of " + fmt(Math.round(median)) + " a year.";
  let pac = 0, phs = 0;
  for (let lo = 128; lo <= 147; lo += 0.1) { pac = Math.max(pac, slabDepth("izu", lo, 34.6) ?? 0, slabDepth("kur", lo, 34.6) ?? 0); phs = Math.max(phs, slabDepth("ryu", lo, 34.6) ?? 0); }
  captions.two = "At 34.6° N the cut crosses two sinking plates. In Slab2, the Philippine Sea plate reaches about " + Math.round(phs / 10) * 10 + " km under western Japan. The Pacific plate lies below it and reaches about " + Math.round(pac / 10) * 10 + " km.";
  const deepCount = [...depth].filter(d => d >= 500).length;
  captions.deep = "The deepest earthquake north of 41.5° N began " + Math.round(depth[deepest]) + " km down under northeast China on " + date(time[deepest]) + ". The catalog has " + deepCount + " earthquakes deeper than 500 km in this window. All of them lie along the sinking Pacific plate, far west of the trenches.";
  let y25 = 0;
  for (let i = 0; i < n; i++) if (time[i] >= secs(2025)) y25++;
  captions.aomori = "The largest earthquake of 2025 in this window began " + Math.round(depth[a]) + " km down off Aomori on " + date(time[a]) + ". The view shows only 2025: " + fmt(y25) + " earthquakes.";
}
let deepest = -1;

function setCut(v) { cutLat = v; cutInput.value = v; buildCut(); }
function setSlab(on) {
  slabOn = on;
  $("#slab").setAttribute("aria-pressed", String(on));
  $("#slabkey").hidden = !on;
  for (const m of slabMeshes) m.visible = on;
  if (slabLines) slabLines.visible = on;
  dirty = true;
}
function setSpan(s) {
  for (const b of all("#span button")) b.setAttribute("aria-pressed", String(b.dataset.span === s));
  tMin = s === "2025" ? secs(2025) : 0;
  monthInput.value = 312;
  stopPlay();
  setTime();
}

async function load() {
  const [meta, qb, tb, sb, texture] = await Promise.all([
    fetch("scene.json").then(r => r.json()),
    fetch("quakes.bin").then(r => r.arrayBuffer()),
    fetch("terrain.bin").then(r => r.arrayBuffer()),
    fetch("slab.bin").then(r => r.arrayBuffer()),
    new T.TextureLoader().loadAsync("relief.webp")
  ]);
  n = meta.count;
  lon = new Float32Array(qb, 0, n); lat = new Float32Array(qb, 4 * n, n); depth = new Float32Array(qb, 8 * n, n);
  mag = new Float32Array(qb, 12 * n, n); time = new Uint32Array(qb, 16 * n, n); kind = new Uint8Array(qb, 20 * n, n);
  ids = meta.ids.split(","); kinds = meta.kinds;
  tr = meta.terrain; ex = meta.texture; H = new Int16Array(tb);
  slabs = meta.slabs; slabGrid = {};
  for (const [k, s] of Object.entries(slabs)) slabGrid[k] = new Int16Array(sb, s.offset, s.cols * s.rows);
  for (let i = 0; i < n; i++) if (mag[i] >= 7) largeList.push(i);
  const north = [...Array(n).keys()].filter(i => lat[i] > 41.5 && depth[i] >= 300).sort((a, b) => depth[b] - depth[a]);
  deepest = north[0] ?? -1;
  const deep = [...Array(n).keys()].filter(i => depth[i] >= 300);
  const shallow = [...Array(n).keys()].filter(i => depth[i] < 70).length;
  $("#lead").textContent = "From 2000 through 2025, the USGS catalog lists " + fmt(n) + " earthquakes of magnitude 4.5 or more in this window. " +
    Math.round(100 * shallow / n) + "% began within 70 km of sea level, most of them near the trenches east of Japan. The " + fmt(deep.length) +
    " that began 300 km down or deeper lie farther west, where the Pacific plate has sunk farthest: under the Sea of Japan and northeast China, and under the Izu Islands.";
  $("#total").textContent = fmt(n);
  $("#retrieved").textContent = new Date(meta.retrieved).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
  const classes = $("#classes");
  for (const [k, name] of classNames.entries()) {
    const row = document.createElement("div");
    const dot = document.createElement("i");
    dot.style.background = "#" + palette[k].getHexString();
    const label = document.createElement("span");
    label.textContent = name;
    row.append(dot, label, document.createElement("span"));
    classes.append(row);
  }
  for (const [k, el] of all("#sizes i").entries()) { const s = 2.4 + ([4.5, 6, 7, 9.1][k] - 4.5) * 2.7; el.style.width = el.style.height = s + "px"; }
  const years = Array.from({ length: 26 }, (_, k) => 0);
  for (let i = 0; i < n; i++) years[Math.min(25, new Date(EPOCH + time[i] * 1000).getUTCFullYear() - 2000)]++;
  const top = Math.max(...years);
  $("#bars").replaceChildren(...years.map((c, k) => { const b = document.createElement("i"); b.style.height = Math.max(2, 100 * c / top) + "%"; b.title = (2000 + k) + ": " + fmt(c); return b; }));
  buildSurface(texture);
  buildPoints();
  buildSlabs();
  buildPanel();
  buildCut();
  setTime();
  writeCaptions();
  select(ids.indexOf("official20110311054624120_30"), true);
  place(goal("oblique"));
  $("#status").textContent = "";
}

new ResizeObserver(() => {
  renderer.setSize(space.clientWidth, space.clientHeight, false);
  frustum();
  dirty = true;
}).observe(space);

let down = null;
canvas.addEventListener("pointerdown", e => { down = [e.offsetX, e.offsetY]; });
canvas.addEventListener("pointerup", e => {
  if (down && Math.hypot(e.offsetX - down[0], e.offsetY - down[1]) < 5 && n) pick(e.offsetX, e.offsetY);
  down = null;
});
canvas.addEventListener("keydown", e => {
  const s = spherical();
  const keys = { ArrowLeft: () => { s.theta -= 0.12; }, ArrowRight: () => { s.theta += 0.12; }, ArrowUp: () => { s.phi = Math.max(0.0001, s.phi - 0.1); }, ArrowDown: () => { s.phi = Math.min(orbit.maxPolarAngle, s.phi + 0.1); },
    "+": () => { s.zoom = Math.min(orbit.maxZoom, s.zoom * 1.2); }, "=": () => { s.zoom = Math.min(orbit.maxZoom, s.zoom * 1.2); }, "-": () => { s.zoom = Math.max(orbit.minZoom, s.zoom / 1.2); } };
  if (keys[e.key]) { e.preventDefault(); keys[e.key](); place(s); }
  if (e.key === "]") browse(1);
  if (e.key === "[") browse(-1);
});
cutInput.addEventListener("input", () => { cutLat = +cutInput.value; buildCut(); if (view === "section") fly("section"); });
monthInput.addEventListener("input", () => { stopPlay(); if (tMin > 0) setSpan("all"); setTime(); });
for (const b of all("#views button")) b.onclick = () => fly(b.dataset.view);
for (const b of all("#span button")) b.onclick = () => setSpan(b.dataset.span);
for (const b of all("#stories button")) b.onclick = () => {
  for (const o of all("#stories button")) o.setAttribute("aria-pressed", String(o === b));
  stories[b.dataset.story]();
  $("#storytext").textContent = captions[b.dataset.story];
};
$("#slab").onclick = () => setSlab(!slabOn);
$("#depthscale").onclick = () => {
  depthScale = depthScale === 1 ? 2 : 1;
  $("#depthscale").setAttribute("aria-pressed", String(depthScale === 2));
  buildPoints(); buildSlabs(); buildPanel(); buildCut(); buildStem();
  fly(view);
};
$("#reset").onclick = () => { $("#storytext").textContent = ""; for (const o of all("#stories button")) o.setAttribute("aria-pressed", "false"); setCut(38.2); setSlab(true); setSpan("all"); select(ids.indexOf("official20110311054624120_30"), true); fly("oblique"); };
$("#play").onclick = () => {
  if (playing) { stopPlay(); return; }
  setSpan("all");
  monthInput.value = 1;
  setTime();
  if (reduced.matches) { monthInput.value = 312; setTime(); return; }
  playing = 1;
  $("#play").textContent = "Pause";
};
$("#prev").onclick = () => browse(-1);
$("#next").onclick = () => browse(1);
$("#notes").onclick = () => $("dialog").showModal();

load().then(() => requestAnimationFrame(step)).catch(err => {
  console.error(err);
  $("#status").textContent = "The map could not load. Try reloading the page.";
});
