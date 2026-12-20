import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = selector => document.querySelector(selector);
const canvas = $("canvas");
const names = { BRCA: "Bryce Canyon", ARCH: "Arches", ZION: "Zion", CARE: "Capitol Reef", CANY: "Canyonlands" };
let park = "ZION", figures, overhead = false, meters = true;
const modes = [...document.querySelectorAll(".modes button")];
const status = $("#status");
const scene = new T.Scene();
const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minZoom = 0.6;
controls.maxZoom = 9;
const rises = ["#3879a0", "#5ad8bd", "#ffd15e", "#ff735a"];
const levels = ["#204965", "#307799", "#40abbd", "#76dacf", "#c7fff0"];
const ramp = d => rises[d >= 10 ? 3 : d >= 6 ? 2 : d >= 3 ? 1 : 0];
const pct = value => (Math.round(1000 * value) / 10).toFixed(1) + "%";
let request = 0;
let renderer, data, mode = 0, selected = -1;
const light = new T.DirectionalLight(0xfff5df, 2.8);
light.position.set(-1, 0.7, -0.45);
scene.add(light, new T.HemisphereLight(0xcfeaff, 0x506677, 1.1));

function draw() {
  if (!renderer) return;
  if (data) {
    if (overhead && camera.position.y < 3.99999) {
      overhead = false;
      update();
      return;
    }
    const scale = $("#scale");
    const km = camera.zoom >= 3 ? 1 : 5;
    scale.textContent = overhead ? km + " km" : "";
    scale.style.width = km / (data.size * 0.27) * canvas.clientWidth * camera.zoom / (camera.right - camera.left) + "px";
  }
  renderer.render(scene, camera);
}

function reset(top = false) {
  overhead = top;
  if (data) data.bars.visible = meters && !mode && !top;
  camera.position.set(...(top ? [0, 4, 0.0001] : [2.8, 2.65, 2.2]));
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  controls.update();
  draw();
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  const span = Math.max(1.32 / w, 1.11 / h) / 2;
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
  const dem = new Uint16Array(buffer, 4, n);
  // A grid with an odd cell count puts the floats on a two-byte boundary.
  const values = new DataView(buffer, 4 + 2 * n, 8 * stats.cells);
  const mask = new Uint8Array(buffer, 4 + 2 * n + values.byteLength);
  const indices = new Int32Array(n).fill(-1);
  const ground = new T.PlaneGeometry((w - 1) / size, (h - 1) / size, w - 1, h - 1);
  ground.rotateX(-Math.PI / 2);
  const pos = ground.attributes.position;
  let base = Infinity, peak = -Infinity;
  for (const height of dem) {
    base = Math.min(base, height);
    peak = Math.max(peak, height);
  }
  const range = peak - base;
  const maxima = new Map();
  const cells = [], colors = [];
  for (let i = 0; i < n; i++) {
    const fraction = (dem[i] - base) / range;
    pos.setY(i, -0.115 + fraction * 0.18);
    if (!(mask[i >> 3] & (128 >> (i % 8)))) {
      colors.push(...new T.Color(0x213740).lerp(new T.Color(0xb5bec0), fraction).toArray());
      continue;
    }
    colors.push(1, 1, 1);
    const k = cells.length;
    indices[i] = k;
    const a = values.getFloat32(k * 4, true), b = values.getFloat32((k + stats.cells) * 4, true);
    cells.push({ i, values: [b - a, b, a] });
    const block = Math.floor(i % w / 7) + "," + Math.floor(i / w / 7);
    const last = maxima.get(block);
    if (last === undefined || cells[k].values[0] > cells[last].values[0]) maxima.set(block, k);
  }
  if (cells.length !== stats.cells) throw Error("Grid size mismatch");
  ground.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  const group = new T.Group();
  const map = new T.DataTexture(new Uint8Array(w * h * 4).fill(255), w, h);
  map.colorSpace = T.SRGBColorSpace;
  for (let i = 0; i < n; i++) {
    ground.attributes.uv.setXY(i, (i % w + 0.5) / w, (Math.floor(i / w) + 0.5) / h);
  }
  const terrain = new T.Mesh(ground, new T.MeshLambertMaterial({ map, vertexColors: true, flatShading: true }));
  group.add(terrain);
  const sides = [];
  const outline = [];
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    for (const step of [1, w]) {
      const j = i + step;
      if (j >= n || (step === 1 && j % w === 0)) continue;
      const u = pos.getX(j), v = pos.getZ(j), b = pos.getY(j);
      if ((step === 1 && (i < w || i >= n - w)) || (step === w && (i % w === 0 || i % w === w - 1))) {
        sides.push(x,y,z, u,b,v, u,-0.15,v, x,y,z, u,-0.15,v, x,-0.15,z);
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
  const peaks = [...maxima.values()].sort((a,b) => cells[b].values[0] - cells[a].values[0]);
  const segments = [], transform = new T.Matrix4();
  const bars = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), peaks.length * 16);
  for (const k of peaks) {
    const { i, values: [d] } = cells[k];
    for (let level = 0; level < d; level++) {
      const height = Math.min(1, d - level);
      transform.makeScale(0.005, height * 0.015, 0.005);
      transform.setPosition(pos.getX(i), pos.getY(i) + (level + height / 2) * 0.018, pos.getZ(i));
      bars.setMatrixAt(segments.length, transform);
      bars.setColorAt(segments.length, new T.Color(ramp(d)));
      segments.push(k);
    }
  }
  bars.count = segments.length;
  const marker = new T.Mesh(new T.SphereGeometry(0.011), new T.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
  marker.renderOrder = 5;
  group.add(marker, bars);
  scene.add(group);
  const order = cells.map((c,i) => i).sort((a,b) => cells[b].values[0] - cells[a].values[0]);
  const samples = [...new Set([...peaks.slice(0,3), ...[0.1,0.25,0.5,0.75,1].map(q => order[Math.round(q * (order.length - 1))])])];
  return { group, pos, indices, terrain, bars, segments, map, marker, cells, stats, size, w, h, samples };
}

function inspect(index) {
  selected = index;
  const { cells, pos, marker, samples } = data;
  const { i, values: [d, b, a] } = cells[index];
  marker.position.fromBufferAttribute(pos, i);
  marker.position.y += 0.01;
  const fraction = 10 ** (-d / 10);
  $("#circle i").style.transform = "scale(" + Math.sqrt(fraction) + ")";
  $("#reading").innerHTML = "<strong>" + Math.round(100 * fraction) + "%</strong>of listening area remains<b>+" +
    d.toFixed(1) + " dB" + (index === samples[0] ? " · Highest rise" : " · Selected cell") +
    "</b><small>Natural " + a.toFixed(1) + " · Existing " + b.toFixed(1) + " dBA</small>";
  draw();
}

function step(direction) {
  if (!data) return;
  const list = data.samples;
  const i = list.indexOf(selected);
  inspect(list[(i < 0 ? 0 : i + direction + list.length) % list.length]);
}

function update() {
  if (!data) return;
  const { cells, stats, map, bars } = data;
  const palette = mode ? levels : rises;
  const labels = mode ? ["20–<25","25–<30","30–<35","35–<40","40+ dBA"] : ["<3 dB","3–<6","6–<10","10+ dB"];
  $("#legend").replaceChildren(...labels.map((name,i) => {
    const span = document.createElement("span");
    span.textContent = name;
    span.style.borderColor = palette[i];
    return span;
  }));
  for (const { i, values } of cells) {
    const color = mode ? levels[Math.min(4, Math.floor((values[mode] - 20) / 5))] : ramp(values[0]);
    const rgb = parseInt(color.slice(1), 16);
    map.image.data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255], 4 * i);
  }
  map.needsUpdate = true;
  bars.visible = meters && !mode && !overhead;
  $("#meters").hidden = !!mode || overhead;
  $("#meters").setAttribute("aria-pressed", String(meters));
  $("#detail").textContent = mode ? "Modeled summer daytime sound · 270 m cells" :
    bars.visible ? "Meters show the highest rise per 7 × 7 cells · 1 dB per segment" : "Rise above natural sound · 270 m cells";
  $("#location").textContent = names[park];
  $("#caption").textContent = park === "CANY" ? "The largest rise is 5.33 dB. No cell reaches 6 dB, but human sound is still present." :
    names[park] + " · Median rise " + stats.increment_median_db.toFixed(1) + " dB. Small differences between parks are uncertain.";
  inspect(selected < 0 ? data.samples[0] : selected);
}

function compare() {
  for (const [code, name] of Object.entries(names)) {
    const button = document.createElement("button");
    button.type = "button";
    const share = figures[code].share_at_or_above["6"];
    button.dataset.code = code;
    button.innerHTML = name + "<i></i><span>" + pct(share) + "</span>";
    button.style.setProperty("--share", pct(share / 0.12));
    button.onclick = () => { park = code; load(); };
    $("#parks").append(button);
  }
}

let intro;
function introduce() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const start = performance.now();
  const end = new T.Spherical().setFromVector3(camera.position);
  const pose = end.clone();
  function move(now) {
    const t = Math.min(1, (now - start) / 2000);
    pose.phi = Math.max(0.001, end.phi * t * t * (3 - 2 * t));
    pose.theta = end.theta * t;
    camera.position.setFromSpherical(pose);
    controls.update();
    if (t < 1) intro = requestAnimationFrame(move);
  }
  move(start);
}
for (const event of ["pointerdown", "wheel", "keydown", "click"]) {
  document.addEventListener(event, () => cancelAnimationFrame(intro), { capture: true, passive: true });
}

async function load() {
  const code = park;
  const current = ++request;
  status.textContent = "Loading park data…";
  for (const b of $("#parks").children) b.setAttribute("aria-pressed", b.dataset.code === code);
  if (data) {
    scene.remove(data.group);
    data.map.dispose();
    data.bars.dispose();
    data.group.children.forEach(obj => {
      obj.geometry.dispose();
      obj.material.dispose();
    });
    data = null;
    $("#circle i").style.transform = "scale(1)";
    draw();
  }
  $("#reading").textContent = $("#caption").textContent = $("#location").textContent = "";
  try {
    const grid = await fetch(code + "-f32.bin");
    const buffer = await grid.arrayBuffer();
    const stats = figures[code];
    if (current !== request) return;
    data = build(buffer, stats);
    selected = -1;
    status.textContent = "";
    reset();
    update();
    if (current === 1) introduce();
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
  ray.setFromCamera(new T.Vector2(e.offsetX / canvas.clientWidth * 2 - 1, 1 - e.offsetY / canvas.clientHeight * 2), camera);
  const { bars, terrain, segments, indices, w, h } = data;
  const hit = ray.intersectObjects(bars.visible ? [terrain, bars] : [terrain])[0];
  if (!hit) return;
  if (hit.object === bars) return inspect(segments[hit.instanceId]);
  const index = indices[Math.floor(hit.uv.y * h) * w + Math.floor(hit.uv.x * w)];
  if (index >= 0) inspect(index);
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
    case "[": case "]": step(e.key === "]" ? 1 : -1); break;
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
$("#reset").onclick = () => { reset(); if (data) { selected = -1; update(); } };
$("#top").onclick = () => { reset(true); update(); };
$("#meters").onclick = () => { meters = !meters; update(); };
$("#prev").onclick = () => step(-1);
$("#next").onclick = () => step(1);
$("#peak").onclick = () => { if (data) inspect(data.samples[0]); };
modes.forEach((button, i) => {
  button.onclick = () => {
    mode = i;
    modes.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
    update();
  };
});
try {
  renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  controls.addEventListener("change", draw);
  new ResizeObserver(resize).observe(canvas);
  resize();
  figures = (await (await fetch("/assets/data/day-11-figures.json")).json()).parks;
  compare();
  load();
} catch (error) {
  console.error(error);
  status.textContent = "This view needs WebGL 2. See the original study below.";
}
