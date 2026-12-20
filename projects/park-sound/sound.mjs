import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = selector => document.querySelector(selector);
const canvas = $("canvas");
const park = $("#park");
const modes = [...document.querySelectorAll(".modes button")];
const status = $("#status");
const scene = new T.Scene();
const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minZoom = 0.6;
controls.maxZoom = 9;
const palette = [0x418bd2, 0x51e4cf, 0xdfef93, 0xffab52, 0xff5364].map(c => new T.Color(c));
let request = 0;
let renderer, data, mode = 0, selected = -1, frame;
const light = new T.DirectionalLight(0xfff5df, 2.8);
light.position.set(-1, 0.7, -0.45);
scene.add(light, new T.HemisphereLight(0xcfeaff, 0x506677, 1.1));

function draw() {
  if (renderer) renderer.render(scene, camera);
}

function reset(top = false) {
  camera.position.set(...(top ? [0, 4, 0.0001] : [2.8, 2.65, 2.2]));
  camera.zoom = top ? 0.88 : 1;
  camera.updateProjectionMatrix();
  controls.update();
  draw();
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const span = Math.max(1.42 / w, 1.38 / h) / 2;
  camera.left = -w * span;
  camera.right = w * span;
  camera.top = h * span;
  camera.bottom = -h * span;
  camera.updateProjectionMatrix();
  draw();
}

function build(buffer, stats) {
  const [w, h] = new Uint16Array(buffer, 0, 2);
  const n = w * h, size = Math.max(w, h);
  const words = new Uint16Array(buffer, 0, 2 + n + 2 * stats.cells);
  const dem = words.subarray(2, n + 2);
  const mask = new Uint8Array(buffer, words.byteLength);
  const indices = new Int32Array(n).fill(-1);
  const ground = new T.PlaneGeometry((w - 1) / size, (h - 1) / size, w - 1, h - 1);
  ground.rotateX(-Math.PI / 2);
  const pos = ground.attributes.position;
  const base = Math.min(...dem), range = Math.max(...dem) - base;
  const cells = [], faces = [], colors = [];
  for (let i = 0; i < n; i++) {
    const fraction = (dem[i] - base) / range;
    pos.setY(i, -0.26 + fraction * 0.19);
    colors.push(...new T.Color(0x213740).lerp(new T.Color(0xb5bec0), fraction).toArray());
    if (!(mask[i >> 3] & (128 >> (i % 8)))) continue;
    const k = cells.length;
    indices[i] = k;
    const a = words[n + 2 + k], b = words[n + 2 + k + stats.cells];
    cells.push({ i, values: [(b - a) / 100, b / 100, a / 100] });
    const left = indices[i - 1], up = indices[i - w], corner = indices[i - w - 1];
    if (left >= 0 && up >= 0) {
      faces.push(left, k, up);
      if (corner >= 0) faces.push(corner, left, up);
    }
  }
  if (cells.length !== stats.cells) throw Error("Grid size mismatch");
  ground.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  const group = new T.Group();
  group.add(new T.Mesh(ground, new T.MeshStandardMaterial({ vertexColors: true, flatShading: true })));
  const sides = [];
  const outline = [];
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    for (const step of [1, w]) {
      const j = i + step;
      if (j >= n || (step === 1 && j % w === 0)) continue;
      const u = pos.getX(j), v = pos.getZ(j), b = pos.getY(j);
      if ((step === 1 && (i < w || i >= n - w)) || (step === w && (i % w === 0 || i % w === w - 1))) {
        sides.push(x,y,z, u,b,v, u,-0.29,v, x,y,z, u,-0.29,v, x,-0.29,z);
      }
      if ((indices[i] < 0) !== (indices[j] < 0)) {
        const dx = (v - z) / 2, dz = (u - x) / 2;
        const a = (x + u) / 2, c = (z + v) / 2, level = (y + b) / 2 + 0.003;
        outline.push(a-dx,level,c-dz, a+dx,level,c+dz);
      }
    }
  }
  const wall = new T.BufferGeometry();
  wall.setAttribute("position", new T.Float32BufferAttribute(sides, 3));
  group.add(new T.Mesh(wall, new T.MeshBasicMaterial({ color: 0x263940, side: T.DoubleSide })));
  const border = new T.BufferGeometry();
  border.setAttribute("position", new T.Float32BufferAttribute(outline, 3));
  group.add(new T.LineSegments(border, new T.LineBasicMaterial({ color: 0xc3ffe6 })));
  const surface = new T.BufferGeometry();
  for (const name of ["position", "color"]) {
    surface.setAttribute(name, new T.BufferAttribute(new Float32Array(cells.length * 3), 3));
  }
  const dots = new T.Points(surface, new T.PointsMaterial({
    size: 1.4 * renderer.getPixelRatio(), vertexColors: true, sizeAttenuation: false
  }));
  const sheet = new T.BufferGeometry();
  sheet.setIndex(faces);
  sheet.setAttribute("position", surface.attributes.position);
  sheet.setAttribute("color", surface.attributes.color);
  const veil = new T.Mesh(sheet, new T.MeshBasicMaterial({
    vertexColors: true, side: T.DoubleSide, transparent: true, opacity: 0.68, depthWrite: false
  }));
  const lines = new T.BufferGeometry();
  const stems = cells.filter(({ i }) => i % w % 7 === 0 && Math.floor(i / w) % 7 === 0);
  lines.setAttribute("position", new T.BufferAttribute(new Float32Array(stems.length * 6), 3));
  group.add(dots, veil, new T.LineSegments(lines, new T.LineBasicMaterial({
    color: 0x91f2ed, transparent: true, opacity: 0.22
  })));
  const marker = new T.Mesh(new T.SphereGeometry(0.01), new T.MeshBasicMaterial({ color: 0xffffff }));
  marker.visible = false;
  group.add(marker);
  scene.add(group);
  return { group, pos, indices, surface, sheet, dots, marker, lines, stems, cells, stats, size };
}

function inspect(index) {
  selected = index;
  const read = $("#reading");
  read.hidden = index < 0;
  data.marker.visible = index >= 0;
  if (index >= 0) {
    const [d, b, a] = data.cells[index].values;
    data.marker.position.fromBufferAttribute(data.surface.attributes.position, index);
    read.textContent = "Natural " + a.toFixed(1) + " · Existing " + b.toFixed(1) + " dBA · +" + d.toFixed(1) + " dB";
  }
  draw();
}

function update(animate = false) {
  if (!data) return;
  cancelAnimationFrame(frame);
  const { surface, sheet, pos, cells, stats, indices, lines, stems } = data;
  const { position, color } = surface.attributes;
  const median = [stats.increment_median_db, stats.existing_median_dba, stats.natural_median_dba][mode];
  $("#summary").innerHTML = "<strong>" + median.toFixed(2) + (mode ? " dBA" : " dB") + "</strong> Park median";
  $("#ticks").replaceChildren(...(mode ? [20, 26, 32, 38, 44] : [0, 4, 8, 12, 16]).map(v => {
    const span = document.createElement("span");
    span.textContent = v;
    return span;
  }));
  $("#caption").textContent = [
    "Existing minus natural sound. " + (stats.share_at_or_above["6"] * 100).toFixed(1) + "% of park cells show a rise of 6 dB or more.",
    "Modeled summer daytime sound with human activity.",
    "Modeled summer daytime sound with human activity minimized."
  ][mode];
  const tint = new T.Color();
  const start = performance.now();
  const old = position.array.slice();
  const baseline = -0.065 + Number($("#lift").value) * 0.002;
  function paint(now) {
    const t = animate ? Math.min(1, (now - start) / 450) : 1;
    cells.forEach(({ i, values }, k) => {
      const value = mode ? (values[mode] - 20) / 24 : values[0] / 16;
      const y = baseline + value * 0.32;
      position.setXYZ(k, pos.getX(i), T.MathUtils.lerp(old[k * 3 + 1], y, t), pos.getZ(i));
      const step = Math.min(3.999, Math.max(0, value * 4));
      const j = Math.floor(step);
      tint.copy(palette[j]).lerp(palette[j + 1], step - j).toArray(color.array, k * 3);
    });
    stems.forEach(({ i }, k) => {
      lines.attributes.position.copyAt(k * 2, pos, i);
      lines.attributes.position.copyAt(k * 2 + 1, position, indices[i]);
    });
    position.needsUpdate = color.needsUpdate = lines.attributes.position.needsUpdate = true;
    for (const geometry of [surface, sheet, lines]) geometry.computeBoundingSphere();
    inspect(selected);
    if (t < 1) frame = requestAnimationFrame(paint);
  }
  paint(start);
}

async function load() {
  const code = park.value;
  const current = ++request;
  status.textContent = "Loading park data…";
  cancelAnimationFrame(frame);
  if (data) {
    scene.remove(data.group);
    data.group.children.forEach(obj => {
      obj.geometry.dispose();
      obj.material.dispose();
    });
    data = null;
    $("#reading").hidden = true;
    draw();
  }
  $("#summary").textContent = $("#caption").textContent = "";
  try {
    const [grid, figures] = await Promise.all([fetch(code + ".bin"), fetch("/assets/data/day-11-figures.json")]);
    const buffer = await grid.arrayBuffer();
    const stats = (await figures.json()).parks[code];
    if (current !== request) return;
    const next = build(buffer, stats);
    data = next;
    selected = -1;
    status.textContent = "";
    reset();
    update();
  } catch (error) {
    if (current !== request) return;
    console.error(error);
    status.textContent = "Could not load this park. Reload to try again.";
  }
}

const ray = new T.Raycaster();
let down;
canvas.onpointerdown = e => { down = [e.clientX, e.clientY]; };
canvas.onclick = e => {
  if (!data || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  ray.params.Points.threshold = 1 / data.size;
  ray.setFromCamera(new T.Vector2(e.offsetX / canvas.clientWidth * 2 - 1, 1 - e.offsetY / canvas.clientHeight * 2), camera);
  inspect(ray.intersectObject(data.dots)[0]?.index ?? -1);
};
canvas.onkeydown = e => {
  if (!data) return;
  const polar = new T.Spherical().setFromVector3(camera.position);
  switch (e.key) {
    case "ArrowLeft": polar.theta -= 0.12; break;
    case "ArrowRight": polar.theta += 0.12; break;
    case "ArrowUp": polar.phi = Math.max(0.001, polar.phi - 0.1); break;
    case "ArrowDown": polar.phi += 0.1; break;
    case "+": case "=": camera.zoom *= 1.2; break;
    case "-": camera.zoom /= 1.2; break;
    case "[": case "]": inspect((Math.max(0, selected + (e.key === "]" ? 1 : -1))) % data.cells.length); break;
    default: return;
  }
  e.preventDefault();
  camera.position.setFromSpherical(polar);
  camera.zoom = T.MathUtils.clamp(camera.zoom, 0.6, 9);
  camera.updateProjectionMatrix();
  controls.update();
  draw();
};
$("#about").onclick = () => $("dialog").showModal();
$("#reset").onclick = () => { reset(); if (data) inspect(-1); };
$("#top").onclick = () => reset(true);
park.onchange = load;
$("#lift").oninput = () => update();
modes.forEach((button, i) => {
  button.onclick = () => {
    mode = i;
    modes.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
    update(!matchMedia("(prefers-reduced-motion: reduce)").matches);
  };
});
try {
  renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  controls.addEventListener("change", draw);
  new ResizeObserver(resize).observe(canvas);
  resize();
  load();
} catch {
  status.textContent = "This view needs WebGL 2. See the original study below.";
}
