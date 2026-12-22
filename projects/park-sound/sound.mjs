import * as T from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { createNavControls } from "/assets/js/nav-controls.mjs";
import { createListener } from "./listen.mjs";

const $ = selector => document.querySelector(selector);
const clamp = T.MathUtils.clamp;
const smooth = t => t * t * (3 - 2 * t);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

const names = { ZION: "Zion", BRCA: "Bryce Canyon", ARCH: "Arches", CARE: "Capitol Reef", CANY: "Canyonlands" };
const layers = {
  rise: { min: 0, max: 12, colors: ["#21424f", "#354a70", "#6c4d8d", "#ac4e87", "#e06065", "#f58b4b", "#f8c05a", "#faf0b6"] },
  level: { min: 20, max: 42, colors: ["#162e3c", "#16556a", "#1c8292", "#43b2ac", "#7eddc0", "#d0fae6"] }
};
const gradient = layer => "linear-gradient(to right," + layers[layer].colors.join() + ")";
const left = rise => 10 ** (-rise / 10);
const percent = share => (100 * share).toFixed(1) + "%";
const db = rise => "+" + rise.toFixed(1) + " dB";

const canvas = $("canvas"), status = $("#status"), people = $("#people");
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(30, 1, 0.01, 20);
let renderer, nav, data, figures, spread, listener;
let park = "ZION", layer = "rise", exaggeration = 2, meters = false, bare = false, showNames = true;
let share = 1; // How much of the added sound shows, from 0 (no people) to 1.
let selected = null, hovered = -1, listening = false, dirty = true, home = true, request = 0;
const redraw = () => { dirty = true; };

// Color ramps, one row per layer. The legend uses the same stops as a CSS gradient.
function mix(layer, t) {
  const { colors } = layers[layer], x = clamp(t, 0, 1) * (colors.length - 1), i = Math.min(Math.floor(x), colors.length - 2);
  const [a, b] = [colors[i], colors[i + 1]].map(hex => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)));
  return a.map((v, k) => Math.round(v + (b[k] - v) * (x - i)));
}
const css = (layer, value) => "rgb(" + mix(layer, (value - layers[layer].min) / (layers[layer].max - layers[layer].min)).join() + ")";
const ramp = new T.DataTexture(new Uint8Array(["rise", "level"].flatMap(name =>
  Array.from({ length: 256 }, (_, i) => [...mix(name, i / 255), 255]).flat())), 256, 2);
ramp.colorSpace = T.SRGBColorSpace;
ramp.magFilter = T.LinearFilter;
ramp.needsUpdate = true;

function build({ sound, around, dem, edge, shade, context }) {
  const [w, h] = new Uint16Array(sound, 0, 2);
  const n = w * h, size = Math.max(w, h), count = figures[park].cells;
  const values = new DataView(sound, 4 + 2 * n, 8 * count);
  const mask = new Uint8Array(sound, 4 + 2 * n + 8 * count);
  const cols = w * 3, rows = h * 3;
  if (dem.length !== (cols + 1) * (rows + 1) || shade.image.width !== w * 9 || shade.image.height !== h * 9) {
    throw Error("Terrain grid mismatch");
  }
  if (around.length !== 2 * (n - count)) throw Error("Surrounding grid mismatch");

  // One texel per 270 m cell: natural level, rise, inside the park.
  const cells = new Float32Array(4 * n);
  let inside = 0, outside = 0;
  for (let i = 0; i < n; i++) {
    let natural, existing;
    const within = mask[i >> 3] & (128 >> (i % 8));
    if (within) {
      natural = values.getFloat32(4 * inside, true);
      existing = values.getFloat32(4 * (inside++ + count), true);
    } else {
      natural = around[outside];
      existing = around[outside++ + n - count];
    }
    cells.set([natural, existing - natural, within ? 1 : 0, 1], 4 * i);
  }
  if (inside !== count) throw Error("Grid size mismatch");

  let base = Infinity, peak = -Infinity;
  for (const height of dem) {
    base = Math.min(base, height);
    peak = Math.max(peak, height);
  }
  const mid = (base + peak) / 2, unit = 270 * size;
  // Ground height at relief ×1, read on the same diagonal as PlaneGeometry in 90 m grid steps.
  function height(x, z) {
    x = clamp(x, 0, cols - 1e-4);
    z = clamp(z, 0, rows - 1e-4);
    const ix = Math.floor(x), iz = Math.floor(z), dx = x - ix, dz = z - iz, k = iz * (cols + 1) + ix;
    const metres = dx + dz <= 1 ?
      dem[k] * (1 - dx - dz) + dem[k + 1] * dx + dem[k + cols + 1] * dz :
      dem[k + cols + 2] * (dx + dz - 1) + dem[k + 1] * (1 - dz) + dem[k + cols + 1] * (1 - dx);
    return (metres - mid) / unit;
  }
  const toWorld = (x, z) => new T.Vector3((x - cols / 2) / (3 * size), height(x, z), (z - rows / 2) / (3 * size));

  const ground = new T.PlaneGeometry(w / size, h / size, cols, rows);
  ground.rotateX(-Math.PI / 2);
  const vertices = ground.attributes.position, uv = ground.attributes.uv;
  for (let i = 0; i < dem.length; i++) {
    vertices.setY(i, (dem[i] - mid) / unit);
    uv.setY(i, 1 - uv.getY(i));
  }
  const map = new T.DataTexture(cells, w, h, T.RGBAFormat, T.FloatType);
  map.needsUpdate = true;
  shade.flipY = false;
  shade.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const material = new T.ShaderMaterial({
    uniforms: {
      relief: { value: shade }, cells: { value: map }, ramp: { value: ramp }, grid: { value: new T.Vector2(w, h) },
      pick: { value: new T.Vector2(-1, -1) }, share: { value: 1 }, level: { value: false }, overlay: { value: true }, dim: { value: false },
      riseMax: { value: layers.rise.max }, levelRange: { value: new T.Vector2(layers.level.min, layers.level.max) }
    },
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D relief, cells, ramp;
      uniform vec2 grid, pick, levelRange;
      uniform float share, riseMax;
      uniform bool level, overlay, dim;
      varying vec2 coord;
      float gray(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
      void main() {
        float h = texture2D(relief, coord).r;
        vec3 color = mix(vec3(.014, .027, .037), vec3(.88, .72, .52), pow(h, 2.55));
        vec4 cell = texture2D(cells, coord);
        if (overlay) {
          float rise = cell.g * share;
          float t = level ? (cell.r + rise - levelRange.x) / (levelRange.y - levelRange.x) : rise / riseMax;
          vec3 tint = texture2D(ramp, vec2(clamp(t, 0., 1.) * .996 + .002, level ? .75 : .25)).rgb;
          color = mix(color, tint * (.2 + 2.1 * h * h), .88);
          if (cell.b < .5) color = mix(vec3(gray(color)), color, .7) * .5;
        }
        // Mute the ground while meters show, so each meter stands apart from its own cell color.
        if (dim) color = mix(color, vec3(gray(color)), .5) * .3;
        // Cell edges appear once a cell is wide enough on screen to read as a square.
        vec2 at = coord * grid, pixel = max(fwidth(at), vec2(1e-5)), gap = min(fract(at), 1. - fract(at)) / pixel;
        float wide = 1. / max(pixel.x, pixel.y), edge = min(gap.x, gap.y);
        if (overlay) color *= 1. - .28 * smoothstep(14., 40., wide) * (1. - smoothstep(.4, 1.4, edge));
        if (floor(at) == pick) color = mix(color, vec3(1.), 1. - smoothstep(1.4, 2.4, edge));
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`
  });
  const terrain = new T.Mesh(ground, material);

  const sides = [], floor = (base - mid) / unit - 0.012;
  function edgeFace(i, j) {
    const x = vertices.getX(i), z = vertices.getZ(i), y = vertices.getY(i);
    const u = vertices.getX(j), v = vertices.getZ(j), b = vertices.getY(j);
    sides.push(x, y, z, u, b, v, u, floor, v, x, y, z, u, floor, v, x, floor, z);
  }
  const bottom = rows * (cols + 1);
  for (let i = 0; i < cols; i++) {
    edgeFace(i, i + 1);
    edgeFace(bottom + i, bottom + i + 1);
  }
  for (let i = 0; i < bottom; i += cols + 1) {
    edgeFace(i, i + cols + 1);
    edgeFace(i + cols, i + 2 * cols + 1);
  }
  const wall = new T.BufferGeometry();
  wall.setAttribute("position", new T.Float32BufferAttribute(sides, 3));

  // Everything in this group stretches with the relief setting.
  const block = new T.Group();
  block.add(terrain, new T.Mesh(wall, new T.MeshBasicMaterial({ color: 0x26241f, side: T.DoubleSide })));
  function addLines(points, color, linewidth, opacity, order) {
    const lines = new LineSegments2(new LineSegmentsGeometry().setPositions(points),
      new LineMaterial({ color, linewidth, opacity, transparent: true, depthWrite: false }));
    lines.renderOrder = order;
    block.add(lines);
    return lines;
  }
  const lift = p => [p.x, p.y + 0.0006, p.z];
  const outline = [];
  for (let i = 0; i < edge.length; i += 2) outline.push(...lift(toWorld(edge[i] / 32, edge[i + 1] / 32)));
  const tiers = { major: [], main: [] };
  for (const { kind, path } of context.roads) {
    const out = tiers[kind === "interstate" || kind === "highway" ? "major" : "main"];
    for (let i = 0; i + 3 < path.length; i += 2) {
      const [x, z, u, v] = path.slice(i, i + 4).map(k => k / 32), parts = Math.ceil(Math.hypot(u - x, v - z)) || 1;
      for (let k = 0; k < parts; k++) {
        for (const t of [k / parts, (k + 1) / parts]) out.push(...lift(toWorld(x + (u - x) * t, z + (v - z) * t)));
      }
    }
  }
  const roads = [addLines(tiers.main, 0x0b1113, 3.4, 0.75, 1), addLines(tiers.major, 0x0b1113, 5, 0.75, 1),
    addLines(tiers.main, 0xf3e6cd, 1.3, 0.95, 2), addLines(tiers.major, 0xfff6e3, 2.4, 1, 2)];
  addLines(outline, 0xfffae1, 1.4, 0.8, 3);

  // Meters: the highest rise in each block of 7 × 7 park cells.
  const maxima = new Map();
  for (let i = 0; i < n; i++) {
    if (!cells[4 * i + 2]) continue;
    const key = Math.floor(i % w / 7) + "," + Math.floor(i / w / 7), last = maxima.get(key);
    if (last === undefined || cells[4 * i + 1] > cells[4 * last + 1]) maxima.set(key, i);
  }
  const segments = [];
  for (const i of maxima.values()) {
    for (let step = 0, rise = cells[4 * i + 1]; step < rise; step++) segments.push({ i, step, height: Math.min(1, rise - step) });
  }
  const box = new T.BoxGeometry();
  // Fixed shades for the +x, -x, +y, -y, +z and -z faces, so two sides of a meter never match from any angle.
  const faceShades = [0.6, 0.72, 1, 0.4, 0.85, 0.5];
  box.setAttribute("color", new T.Float32BufferAttribute(faceShades.flatMap(s => Array(12).fill(s)), 3));
  const meterMaterial = new T.MeshBasicMaterial({ vertexColors: true });
  // Draw a dark line around each face. The line fades in as a face grows from 4 to 10 pixels across.
  meterMaterial.onBeforeCompile = shader => {
    shader.vertexShader = "varying vec2 face;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  face = uv;");
    shader.fragmentShader = "varying vec2 face;\n" + shader.fragmentShader.replace("#include <opaque_fragment>", `
      vec2 pixel = max(fwidth(face), vec2(1e-4));
      vec2 fade = clamp((1. / pixel - 4.) / 6., 0., 1.);
      vec2 cover = clamp(1.2 * fade - max(min(face, 1. - face), 0.) / pixel + .5, 0., 1.) * fade;
      outgoingLight = mix(outgoingLight, vec3(.004, .007, .009), .9 * max(cover.x, cover.y));
      #include <opaque_fragment>`);
  };
  const bars = new T.InstancedMesh(box, meterMaterial, segments.length);
  segments.forEach(({ i }, k) => bars.setColorAt(k, new T.Color(css("rise", cells[4 * i + 1]))));

  const group = new T.Group();
  group.add(block, bars);
  scene.add(group);
  const center = i => toWorld(i % w * 3 + 1.5, Math.floor(i / w) * 3 + 1.5);
  const cellAt = (x, z) => Math.floor(clamp(z / 3, 0, h - 1)) * w + Math.floor(clamp(x / 3, 0, w - 1));
  const stops = context.stops.map(({ name, at: [x, z] }) => ({ name, i: cellAt(x / 32, z / 32), point: toWorld(x / 32, z / 32) }));
  stops.sort((a, b) => cells[4 * b.i + 1] - cells[4 * a.i + 1]);
  const labels = context.labels.map(({ name, kind, at: [x, z] }) => ({ name, kind, point: toWorld(x / 32, z / 32) }));
  return { code: park, w, h, size, cols, rows, cells, base, peak, floor, height, center, stops, labels, near: context.nearRoad,
    group, block, terrain, roads, bars, segments, map, shade };
}

const read = i => ({ natural: data.cells[4 * i], rise: data.cells[4 * i + 1], inside: data.cells[4 * i + 2] > 0 });
const groundY = (x, z) => data.height(x * 3 * data.size + data.cols / 2, z * 3 * data.size + data.rows / 2) * exaggeration;
const place = point => new T.Vector3(point.x, point.y * exaggeration, point.z);

// Walk a ray down to the ground. Faster than testing every triangle, and it runs on each pointer move.
function hitGround({ origin, direction }) {
  const bounds = new T.Box3(new T.Vector3(-data.w / data.size / 2, data.floor * exaggeration, -data.h / data.size / 2),
    new T.Vector3(data.w / data.size / 2, groundLimit(), data.h / data.size / 2));
  const start = new T.Ray(origin, direction).intersectBox(bounds, new T.Vector3());
  if (!start) return null;
  const from = bounds.containsPoint(origin) ? 0 : start.distanceTo(origin), step = 1 / (6 * data.size), p = new T.Vector3();
  const under = t => p.copy(origin).addScaledVector(direction, t).y <= groundY(p.x, p.z);
  if (under(from)) return null;
  for (let t = from; t < from + 2.5; t += step) {
    if (!under(t)) {
      if (Math.abs(p.x) > bounds.max.x || Math.abs(p.z) > bounds.max.z) return null;
      continue;
    }
    let low = t - step, high = t;
    for (let k = 0; k < 8; k++) under((low + high) / 2) ? high = (low + high) / 2 : low = (low + high) / 2;
    return p.copy(origin).addScaledVector(direction, high).clone();
  }
  return null;
}
const groundLimit = () => (data.peak - data.base) / 2 / (270 * data.size) * exaggeration + 0.001;

function hidden(point) {
  const to = new T.Vector3().subVectors(camera.position, point), distance = to.length(), p = new T.Vector3();
  to.normalize();
  for (let t = 0.012; t < distance; t += 0.004) {
    p.copy(point).addScaledVector(to, t);
    if (p.y > groundLimit()) return false;
    if (Math.abs(p.x) < data.w / data.size / 2 && Math.abs(p.z) < data.h / data.size / 2 && p.y < groundY(p.x, p.z)) return true;
  }
  return false;
}

// Camera -----------------------------------------------------------------

function fit(direction, margin = 0.95) {
  const probe = camera.clone(), target = new T.Vector3(), top = groundLimit() * 0.6;
  const x = data.w / data.size / 2, z = data.h / data.size / 2, corners = [];
  for (const a of [-x, x]) for (const b of [-z, z]) for (const y of [data.floor * exaggeration, top]) corners.push(new T.Vector3(a, y, b));
  let near = 0.3, far = 6;
  for (let k = 0; k < 24; k++) {
    const distance = (near + far) / 2;
    probe.position.copy(direction).setLength(distance);
    probe.lookAt(target);
    probe.updateMatrixWorld();
    const spans = corners.map(p => p.clone().project(probe));
    const mid = (Math.max(...spans.map(p => p.y)) + Math.min(...spans.map(p => p.y))) / 2;
    spans.every(p => Math.abs(p.x) < margin && Math.abs(p.y - mid) < margin) ? far = distance : near = distance;
  }
  // Perspective makes the near edge look taller, so slide the target until the block sits in the middle.
  probe.position.copy(direction).setLength(far);
  probe.lookAt(target);
  probe.updateMatrixWorld();
  const ys = corners.map(p => p.clone().project(probe).y), mid = (Math.max(...ys) + Math.min(...ys)) / 2;
  const up = new T.Vector3(0, 1, 0).applyQuaternion(probe.quaternion);
  target.addScaledVector(up, mid * far * Math.tan(T.MathUtils.degToRad(camera.fov / 2)));
  return { target, position: probe.position.clone().add(target) };
}
// Turn the long side of the park along the long side of the screen.
const homeView = () => fit(camera.aspect > 1.15 === data.h > data.w ? new T.Vector3(2.8, 3.5, 1.85) : new T.Vector3(0.45, 3.4, 1.9));
const mapView = () => fit(new T.Vector3(0, 1, 0.0002), 0.97);
const overhead = () => camera.getWorldDirection(new T.Vector3()).y < -0.9995;

function fly({ target, position }, duration) {
  nav.flyTo(target, position, duration);
  redraw();
}

function goHome(duration) {
  home = true;
  fly(homeView(), duration);
}

function goTo(point) {
  home = false;
  const target = place(point), offset = camera.position.clone().sub(nav.controls.target);
  if (overhead()) offset.set(1.6, 3, 2);
  fly({ target, position: target.clone().add(offset.setLength(Math.min(offset.length(), 0.85))) });
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (data && home) goHome(0);
  redraw();
}

// Labels -----------------------------------------------------------------

let tags = [], pin;
function makeTag(name, kind, point, rank) {
  const el = document.createElement("div");
  el.className = "tag " + kind;
  el.append(document.createElement("i"), Object.assign(document.createElement("span"), { textContent: name }));
  $("#labels").append(el);
  return { el, name, kind, point, rank, text: el.lastChild };
}

function makeTags() {
  $("#labels").replaceChildren();
  const ranks = { town: 2, road: 3, peak: 4, valley: 5 };
  tags = [
    ...data.stops.map(s => makeTag(s.name, "stop", s.point, 1)),
    ...data.labels.map(l => makeTag(l.name, l.kind, l.point, ranks[l.kind]))
  ].sort((a, b) => a.rank - b.rank);
  pin = makeTag("", "pin", data.stops[0].point, 0);
  tags.unshift(pin);
  for (const tag of tags) tag.width = tag.text.offsetWidth;
}

function placeTags() {
  const w = canvas.clientWidth, h = canvas.clientHeight, taken = [], p = new T.Vector3();
  const limit = w < 600 ? 7 : 40;
  // Keep names off the compass and the scale bar.
  for (const el of [$("#north"), $("#scale")]) if (!el.hidden) taken.push([el.offsetLeft - 4, el.offsetTop - 4, el.offsetLeft + el.offsetWidth + 4, el.offsetTop + el.offsetHeight + 4]);
  let shown = 0;
  for (const tag of tags) {
    const point = place(tag.point);
    p.copy(point).project(camera);
    const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
    const off = (tag !== pin && !showNames) || (bare && tag.kind === "road") || tag.name === "" || (tag !== pin && tag.name === pin.place) ||
      Math.abs(p.z) > 1 || x < 4 || x > w - 4 || y < 4 || y > h - 4 || shown >= limit || (tag !== pin && hidden(point));
    tag.at = off ? null : [x, y];
    tag.el.hidden = off;
    if (off) continue;
    const tw = tag.width, th = tag === pin ? 38 : 16;
    const spots = tag.kind === "road" ? [[-tw / 2, -th / 2]] :
      [[10, -th / 2], [-tw - 10, -th / 2], [-tw / 2, -th - 9], [-tw / 2, 10]];
    const spot = spots.find(([a, b]) => x + a > 4 && x + a + tw < w - 4 && y + b > 2 && y + b + th < h - 2 &&
      !taken.some(([l, t, r, u]) => x + a < r && x + a + tw > l && y + b < u && y + b + th > t)) ?? (tag === pin ? spots[2] : null);
    if (tag === pin) taken.push([x - 11, y - 11, x + 11, y + 11]);
    tag.text.hidden = !spot;
    if (tag.kind === "road" && !spot) tag.el.hidden = true;
    tag.el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)";
    if (!spot) continue;
    shown++;
    tag.text.style.transform = "translate(" + spot[0].toFixed(1) + "px," + spot[1].toFixed(1) + "px)";
    taken.push([x + spot[0] - 5, y + spot[1] - 3, x + spot[0] + tw + 5, y + spot[1] + th + 3]);
  }
}

function placeCompass() {
  const north = new T.Vector3(0, 0, -1).transformDirection(camera.matrixWorldInverse);
  $("#north i").style.transform = "rotate(" + Math.atan2(north.x, north.y) + "rad)";
  const top = overhead(), scale = $("#scale");
  $("#top").setAttribute("aria-pressed", String(top));
  scale.hidden = !top;
  if (!top) return;
  const perKm = canvas.clientHeight / (2 * camera.position.y * Math.tan(T.MathUtils.degToRad(camera.fov / 2))) / (0.27 * data.size);
  const km = [0.5, 1, 2, 5, 10].findLast(v => v * perKm < 130) ?? 0.5;
  scale.textContent = km + " km";
  scale.style.width = km * perKm + "px";
}

// Panel, legend and sound ------------------------------------------------

function update() {
  if (!data) return;
  const { terrain, bars, segments, block, roads } = data, { uniforms } = terrain.material;
  bars.visible = meters && layer === "rise" && !bare;
  uniforms.level.value = layer === "level";
  uniforms.overlay.value = !bare;
  uniforms.dim.value = bars.visible;
  for (const line of roads) line.visible = !bare;
  if (block.scale.y !== exaggeration || !data.placed) {
    block.scale.y = exaggeration;
    const matrix = new T.Matrix4();
    segments.forEach(({ i, step, height }, k) => {
      const at = place(data.center(i));
      matrix.makeScale(0.005, height * 0.015, 0.005).setPosition(at.x, at.y + (step + height / 2) * 0.018, at.z);
      bars.setMatrixAt(k, matrix);
    });
    bars.instanceMatrix.needsUpdate = true;
    bars.boundingSphere = null;
    data.placed = true;
  }
  $("#relief").textContent = "Relief ×" + exaggeration;
  $("#bare").setAttribute("aria-pressed", String(bare));
  $("#names").setAttribute("aria-pressed", String(showNames));
  $("#meters").setAttribute("aria-pressed", String(meters));
  $("#meters").disabled = layer !== "rise" || bare;
  for (const b of document.querySelectorAll(".modes button")) b.setAttribute("aria-pressed", String(b.dataset.layer === layer));
  $("#ramp").style.background = gradient(layer);
  const { min, max } = layers[layer], ticks = layer === "rise" ? [0, 3, 6, 9, 12] : [20, 25, 30, 35, 40];
  $("#ticks").replaceChildren(...ticks.map(v => {
    const tick = document.createElement("span");
    tick.style.left = 100 * (v - min) / (max - min) + "%";
    tick.append(v + (layer === "rise" ? (v === 12 ? "+ dB" : "") : v === 40 ? " dBA" : ""));
    if (layer === "rise") tick.append(Object.assign(document.createElement("small"), { textContent: v ? Math.round(100 * left(v)) + "%" : "All" }));
    return tick;
  }));
  $(".key").classList.toggle("off", bare);
  $("#detail").textContent = bare ? "Terrain from " + data.base.toLocaleString() + " to " + data.peak.toLocaleString() + " m, without the sound model" :
    layer === "level" ? "Modeled sound level on a summer day" :
      bars.visible ? "Each meter is the highest rise in a block of 7 × 7 cells, 1 dB per segment" : "Sound people add, and the listening area it leaves";
  setShare(share);
}

function setShare(value) {
  share = value;
  people.value = Math.round(100 * share);
  people.style.setProperty("--at", 100 * share + "%");
  people.setAttribute("aria-valuetext", share === 0 ? "Without people" : share === 1 ? "With people" : Math.round(100 * share) + "% of the added sound");
  if (!data) return;
  data.terrain.material.uniforms.share.value = share;
  describe();
  redraw();
}

function describe() {
  const { natural, rise } = read(selected.i), added = rise * share, fraction = left(added);
  $("#circle i").style.transform = "scale(" + Math.sqrt(fraction) + ")";
  $("#left").textContent = Math.round(100 * fraction) + "%";
  $("#where").textContent = selected.name || "Selected cell";
  $("#added").textContent = share === 0 ? "Natural sound only" : db(added) + (share < 1 ? " so far" : " above natural");
  $("#levels").textContent = "Natural " + natural.toFixed(1) + " · With people " + (natural + rise).toFixed(1) + " dBA";
  const { min, max } = layers[layer], value = layer === "rise" ? added : natural + added;
  $("#mark").style.left = 100 * clamp((value - min) / (max - min), 0, 1) + "%";
  if (pin) pin.text.lastChild.textContent = share === 0 ? "Natural" : db(added);
  play();
}

// Play what the pointer is over, or the selected place.
function play() {
  if (!listening || !listener || !data) return;
  const cell = hovered >= 0 ? read(hovered) : read(selected.i);
  listener.setRise(cell.rise * share);
}

function select(i, stop, travel) {
  const cell = read(i);
  selected = { i, name: stop?.name ?? "" };
  data.terrain.material.uniforms.pick.value.set(i % data.w, Math.floor(i / data.w));
  pin.point = stop?.point ?? data.center(i);
  pin.place = stop?.name;
  pin.name = "pin";
  pin.text.replaceChildren(...[selected.name || (cell.inside ? "In the park" : "Outside the park"), ""].map(textContent =>
    Object.assign(document.createElement("b"), { textContent })));
  describe();
  pin.width = pin.text.offsetWidth;
  for (const b of $("#stops").children) b.firstChild.setAttribute("aria-pressed", String(b.firstChild.dataset.i === String(i) && b.firstChild.dataset.name === stop?.name));
  $("#said").textContent = (selected.name || "Selected cell") + ": " + db(cell.rise) + ", " + Math.round(100 * left(cell.rise)) + "% of the listening area is left";
  if (travel) goTo(pin.point);
  redraw();
}

function step(direction) {
  if (!data) return;
  const { stops } = data, i = stops.findIndex(s => s.name === selected.name);
  const stop = stops[(i < 0 ? 0 : i + direction + stops.length) % stops.length];
  select(stop.i, stop, true);
}

function listStops() {
  const { stops, near } = data, top = Math.max(...stops.map(s => read(s.i).rise));
  $("#stops-title").textContent = "Places in and around " + names[park];
  $("#stops").replaceChildren(...stops.map(stop => {
    const { rise, inside } = read(stop.i), item = document.createElement("li"), button = document.createElement("button");
    button.type = "button";
    button.dataset.i = stop.i;
    button.dataset.name = stop.name;
    button.style.setProperty("--w", rise / top);
    button.style.setProperty("--c", css("rise", rise));
    const label = document.createElement("span"), value = document.createElement("span");
    label.textContent = stop.name;
    if (!inside) label.append(Object.assign(document.createElement("small"), { textContent: "outside the park" }));
    value.textContent = db(rise);
    button.append(label, value);
    button.onclick = () => select(stop.i, stop, true);
    item.append(button);
    return item;
  }));
  const close = Math.round(100 * near.all) + "% of the park is ";
  const peak = Math.max(...data.segments.map(({ i }) => read(i).rise));
  $("#evidence").textContent = near.loud === null ?
    "No cell in " + names[park] + " reaches 6 dB. Its highest rise, " + db(peak) + ", is " + Math.round(near.peakKm) +
      " km from the nearest highway or main road. " + close + "within 1 km of one." :
    Math.round(100 * near.loud) + "% of the cells in " + names[park] + " at 6 dB or more are within 1 km of a highway or main road. " +
      close + "that close to one.";
}

// Five-park comparison ---------------------------------------------------

function compare() {
  const { step: width, parks } = spread, end = 15;
  const stops = layers.rise.colors.map((color, i, all) =>
    "<stop offset='" + i / (all.length - 1) * layers.rise.max / end + "' stop-color='" + color + "'/>").join("");
  // Share of a park's cells at or above a level.
  const above = (code, level) => parks[code].slice(Math.round(level / width)).reduce((a, b) => a + b, 0);
  for (const [code, name] of Object.entries(names)) {
    const tab = Object.assign(document.createElement("button"), { type: "button", textContent: name });
    tab.dataset.code = code;
    tab.onclick = () => open(code);
    $("#parks").append(tab);

    const item = document.createElement("li"), median = figures[code].increment_median_db;
    let path = "M0 " + end;
    for (let level = end; level >= 0; level -= width) path += "L" + (100 * above(code, level)).toFixed(2) + " " + (end - level);
    item.innerHTML = "<h3>" + name + "</h3><div class='curve'><svg viewBox='0 0 100 " + end + "' preserveAspectRatio='none' aria-hidden='true'>" +
      "<defs><linearGradient id='g-" + code + "' gradientUnits='userSpaceOnUse' x1='0' x2='0' y1='" + end + "' y2='0'>" + stops + "</linearGradient></defs>" +
      "<path d='" + path + "L100 " + end + "Z' fill='url(#g-" + code + ")'/></svg><i style='bottom:" + 100 * median / end + "%'></i></div>" +
      "<p><strong></strong> of the park</p><p>Middle cell <b>" + db(median) + "</b></p>";
    $("#spread").append(item);
  }
  const threshold = $("#threshold");
  threshold.oninput = () => {
    const level = Number(threshold.value);
    $("#level").textContent = level + " dB";
    threshold.setAttribute("aria-valuetext", level + " dB");
    $("#compare").style.setProperty("--at", 100 * level / end + "%");
    Object.keys(names).forEach((code, i) => {
      $("#spread").children[i].querySelector("strong").textContent = percent(above(code, level));
    });
  };
  threshold.oninput();
}

// Load and run -----------------------------------------------------------

async function open(code) {
  const current = ++request;
  park = code;
  status.textContent = "Loading park data…";
  for (const b of $("#parks").children) {
    b.setAttribute("aria-pressed", String(b.dataset.code === code));
    // On a phone the strip scrolls sideways, so bring the chosen park fully into it.
    if (b.dataset.code === code) $("#parks").scrollLeft = b.offsetLeft - $("#parks").offsetLeft - ($("#parks").clientWidth - b.offsetWidth) / 2;
  }
  if (data) {
    scene.remove(data.group);
    data.group.traverse(obj => {
      obj.geometry?.dispose();
      obj.material?.dispose();
    });
    data.bars.dispose();
    data.map.dispose();
    data.shade.dispose();
    data = null;
    hovered = -1;
    $("#tip").hidden = true;
    $("#labels").replaceChildren();
    renderer.render(scene, camera);
  }
  try {
    const get = async name => {
      const response = await fetch(name);
      if (!response.ok) throw Error(name + " returned " + response.status);
      return response;
    };
    const unpack = async name => new Response((await get(code + "-" + name + ".bin")).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const [sound, dem, edge, shade, around, context] = await Promise.all([
      get(code + "-f32.bin").then(r => r.arrayBuffer()), unpack("mesh"), unpack("edge"),
      new T.TextureLoader().loadAsync(code + "-shade.webp"),
      unpack("around"), get(code + "-context.json").then(r => r.json())
    ]);
    if (current !== request) return shade.dispose();
    data = build({ sound, dem: new Uint16Array(dem), edge: new Uint16Array(edge), shade, around: new Float32Array(around), context });
    status.textContent = "";
    listStops();
    makeTags();
    const first = data.stops.find(s => read(s.i).inside);
    select(first.i, first);
    update();
    if (current === 1 && !reduced.matches) {
      const start = mapView();
      camera.position.copy(start.position);
      nav.controls.target.copy(start.target);
      goHome(2400);
      fade([[0, 1200], [1, 2600]]);
    } else goHome(0);
  } catch (error) {
    if (current !== request) return;
    console.error(error);
    status.textContent = "Could not load this park. Reload to try again.";
  }
}

// Move the people slider through a list of [value, milliseconds] steps.
let fading;
function fade(steps) {
  fading = { steps, from: steps[0][0], start: performance.now() };
  setShare(steps[0][0]);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!data) return;
  if (fading) {
    const [to, time] = fading.steps[0], t = clamp((now - fading.start) / time, 0, 1);
    if (fading.from !== to) setShare(fading.from + (to - fading.from) * smooth(t));
    if (t === 1) {
      fading.steps.shift();
      fading = fading.steps.length ? { steps: fading.steps, from: to, start: now } : null;
    }
  }
  nav.update();
  if (!dirty) return;
  dirty = false;
  renderer.render(scene, camera);
  placeCompass();
  placeTags();
}

const ray = new T.Raycaster();
function cellUnder(e) {
  const box = canvas.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
  ray.setFromCamera(new T.Vector2(x / box.width * 2 - 1, 1 - y / box.height * 2), camera);
  const point = hitGround(ray.ray), { bars } = data;
  if (bars.visible) {
    const bar = ray.intersectObject(bars)[0];
    if (bar && (!point || bar.distance < point.distanceTo(camera.position))) return { i: data.segments[bar.instanceId].i, x, y };
  }
  if (!point) return { i: -1, x, y };
  const column = Math.floor((point.x * data.size + data.w / 2)), row = Math.floor(point.z * data.size + data.h / 2);
  const i = clamp(row, 0, data.h - 1) * data.w + clamp(column, 0, data.w - 1);
  return { i, x, y };
}

function hover(e) {
  const tip = $("#tip"), was = hovered;
  const { i, x, y } = e && data && !bare ? cellUnder(e) : { i: -1 };
  hovered = i;
  tip.hidden = i < 0;
  if (i >= 0) {
    const { rise, natural } = read(i);
    tip.textContent = layer === "rise" ? db(rise * share) : (natural + rise * share).toFixed(1) + " dBA";
    tip.style.transform = "translate(" + (x + 14) + "px," + (y - 30) + "px)";
  }
  if (was !== i) play();
}

// Leave a plain scroll to the page. Ctrl or ⌘ zooms the map, and a trackpad pinch arrives with Ctrl set.
const view = $(".view"), hint = $("#hint");
let hinting;
hint.textContent = "Hold " + (/Mac/.test(navigator.platform) ? "⌘" : "Ctrl") + " and scroll to zoom the map";
view.addEventListener("wheel", e => {
  const zoom = e.ctrlKey || e.metaKey;
  hint.classList.toggle("on", !zoom);
  clearTimeout(hinting);
  if (zoom) return;
  e.stopPropagation();
  hinting = setTimeout(() => hint.classList.remove("on"), 1200);
}, { capture: true, passive: true });

// One finger scrolls the page up and down or turns the map sideways. Two fingers always move the map.
for (const type of ["touchstart", "touchmove"]) {
  canvas.addEventListener(type, e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
}
// When the browser takes a touch to scroll the page, put the view back as it was before the touch.
let before;
view.addEventListener("pointerdown", e => {
  before = e.isPrimary && nav ? { home, target: nav.controls.target.clone(), position: camera.position.clone() } : null;
}, { capture: true });
canvas.addEventListener("pointercancel", () => {
  if (!before || !data) return;
  nav.setEnabled(false);
  nav.setEnabled(true);
  before.home ? goHome() : fly(before, 0);
  home = before.home;
});

let down;
canvas.addEventListener("pointerdown", e => {
  down = [e.clientX, e.clientY];
  hover();
});
canvas.addEventListener("pointermove", e => { if (e.pointerType === "mouse") hover(e.buttons ? null : e); });
canvas.addEventListener("pointerleave", () => hover());
canvas.addEventListener("click", e => {
  if (bare || !data || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  const { i, x, y } = cellUnder(e);
  const near = tags.find(t => t.kind === "stop" && t.at && Math.hypot(t.at[0] - x, t.at[1] - y) < 12);
  const stop = near ? data.stops.find(s => s.name === near.name) : undefined;
  if (stop || i >= 0) select(stop?.i ?? i, stop);
});

// The shared controls move the camera. These keys turn it, zoom it and step through the places.
canvas.addEventListener("keydown", e => {
  if (!data || e.ctrlKey || e.metaKey || e.altKey) return;
  const { target } = nav.controls, offset = camera.position.clone().sub(target), turn = new T.Spherical().setFromVector3(offset);
  if (e.key === "[" || e.key === "]") step(e.key === "]" ? 1 : -1);
  else {
    if (e.key === "+" || e.key === "=") turn.radius /= 1.25;
    else if (e.key === "-") turn.radius *= 1.25;
    else if (e.shiftKey && e.key === "ArrowLeft") turn.theta -= 0.2;
    else if (e.shiftKey && e.key === "ArrowRight") turn.theta += 0.2;
    else if (e.shiftKey && e.key === "ArrowUp") turn.phi = Math.max(0.001, turn.phi - 0.15);
    else if (e.shiftKey && e.key === "ArrowDown") turn.phi = Math.min(1.5, turn.phi + 0.15);
    else return;
    turn.radius = clamp(turn.radius, 0.03, 4);
    home = false;
    fly({ target, position: target.clone().add(offset.setFromSpherical(turn)) }, 180);
  }
  e.preventDefault();
});

$("#about").onclick = () => $("dialog").showModal();
$("#top").onclick = () => {
  if (!data) return;
  if (overhead()) return goHome();
  home = false;
  fly(mapView());
};
$("#reset").onclick = () => {
  if (!data) return;
  layer = "rise";
  exaggeration = 2;
  meters = bare = false;
  showNames = true;
  fading = null;
  share = 1;
  const first = data.stops.find(s => read(s.i).inside);
  select(first.i, first);
  update();
  goHome();
};
$("#relief").onclick = () => { exaggeration = exaggeration === 1 ? 2 : 1; update(); };
$("#bare").onclick = () => { bare = !bare; update(); };
$("#meters").onclick = () => { meters = !meters; update(); };
$("#names").onclick = () => { showNames = !showNames; update(); };
for (const button of document.querySelectorAll(".modes button")) {
  button.onclick = () => {
    layer = button.dataset.layer;
    bare = false;
    update();
  };
}
document.addEventListener("pointerdown", e => { if (!$("#layers").contains(e.target)) $("#layers").open = false; });
$("#layers").addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  $("#layers").open = false;
  $("#layers summary").focus();
});
people.oninput = () => {
  fading = null;
  setShare(people.value / 100);
};

const listen = $("#listen"), credit = $("#heard").textContent;
listen.onclick = async () => {
  listening = !listening;
  listen.setAttribute("aria-pressed", String(listening));
  listen.lastChild.textContent = listening ? "Pause" : "Listen";
  $("#heard").textContent = credit;
  $("#heard").hidden = !listening;
  if (!listening) return listener?.pause();
  try {
    const first = !listener;
    listener ??= await createListener("dawn-bryce-nps.mp3");
    if (!listening) return;
    await listener.play();
    // The first time, play the birds alone and then bring people in.
    if (first && !reduced.matches) fade([[0, 3000], [1, 4500]]);
    else play();
  } catch (error) {
    console.error(error);
    listening = false;
    listen.setAttribute("aria-pressed", "false");
    listen.lastChild.textContent = "Listen";
    $("#heard").hidden = false;
    $("#heard").textContent = "The sound clip did not load. Select Listen to try again.";
  }
};
document.addEventListener("visibilitychange", () => { if (document.hidden && listening) listen.click(); });

try {
  renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  camera.position.set(0, 2.4, 0.001);
  nav = createNavControls(camera, canvas, {
    bounds: new T.Box3(new T.Vector3(-0.5, -0.1, -0.5), new T.Vector3(0.5, 0.15, 0.5)),
    pick: caster => data ? hitGround(caster.ray) : null,
    floor: (x, z) => data && Math.abs(x) < data.w / data.size / 2 && Math.abs(z) < data.h / data.size / 2 ? groundY(x, z) : -1,
    clearance: 0.006,
    minPolar: Math.PI / 2 + 0.05,
    home: () => homeView(),
    keyFilter: e => !e.shiftKey
  });
  canvas.style.touchAction = ""; // OrbitControls turns off page scrolling. The stylesheet sets it instead.
  nav.controls.addEventListener("change", redraw);
  nav.controls.addEventListener("start", () => { home = false; });
  canvas.addEventListener("wheel", () => { home = false; }, { passive: true });
  new ResizeObserver(resize).observe(canvas);
  resize();
} catch (error) {
  console.error(error);
  renderer = null;
  status.textContent = "This view needs WebGL 2. See the original study below.";
}
if (renderer) {
  try {
    [figures, spread] = await Promise.all(["/assets/data/day-11-figures.json", "spread.json"].map(async url => {
      const response = await fetch(url);
      if (!response.ok) throw Error(url + " returned " + response.status);
      return response.json();
    }));
    figures = figures.parks;
    compare();
    open(park);
    requestAnimationFrame(frame);
  } catch (error) {
    console.error(error);
    status.textContent = "Could not load park data. Reload to try again.";
  }
}
