import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = selector => document.querySelector(selector);
const canvas = $("canvas");
const names = { BRCA: "Bryce Canyon", ARCH: "Arches", ZION: "Zion", CARE: "Capitol Reef", CANY: "Canyonlands" };
let park = "ZION", figures, overhead = false, meters = false, reliefOnly = false, exaggeration = 2;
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
function draw() {
  if (!renderer) return;
  if (data) {
    const scale = $("#scale");
    const km = camera.zoom >= 3 ? 1 : 5;
    scale.textContent = overhead ? km + " km" : "";
    scale.style.width = km / (data.size * 0.27) * canvas.clientWidth * camera.zoom / (camera.right - camera.left) + "px";
  }
  renderer.render(scene, camera);
}

function reset(top = false) {
  overhead = top;
  controls.enableRotate = !top;
  $("#top").textContent = top ? "3D view" : "Map view";
  camera.position.set(...(top ? [0, 4, 0.0001] : [2.8, 3.7, 1.85]));
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  controls.update();
  draw();
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  const span = Math.max(1.29 / w, 1.04 / h) / 2;
  camera.left = -w * span;
  camera.right = w * span;
  camera.top = h * span;
  camera.bottom = -h * span;
  camera.updateProjectionMatrix();
  draw();
}

function build(buffer, stats, dem, edge, shade) {
  const [w,h] = new Uint16Array(buffer, 0, 2);
  const n = w*h, size = Math.max(w,h);
  const values = new DataView(buffer, 4 + 2*n, 8*stats.cells);
  const mask = new Uint8Array(buffer, 4 + 2*n + values.byteLength);
  const indices = new Int32Array(n).fill(-1);
  const cols = w*3, rows = h*3;
  if (dem.length !== (cols+1)*(rows+1) || shade.image.width !== w*9 || shade.image.height !== h*9) {
    throw Error("Terrain grid mismatch");
  }
  let base = Infinity, peak = -Infinity;
  for (const height of dem) {
    base = Math.min(base,height);
    peak = Math.max(peak,height);
  }
  const mid = (base+peak)/2;
  const ground = new T.PlaneGeometry(w/size, h/size, cols, rows);
  ground.rotateX(-Math.PI/2);
  const vertices = ground.attributes.position;
  const uv = ground.attributes.uv;
  for (let i = 0; i < dem.length; i++) {
    vertices.setY(i, (dem[i]-mid)/(270*size));
    uv.setY(i, 1-uv.getY(i));
  }

  // Interpolate on the same diagonal as PlaneGeometry, in 90 m grid coordinates.
  function sample(x,z) {
    const ix = Math.floor(x), iz = Math.floor(z), dx = x-ix, dz = z-iz;
    const k = iz*(cols+1)+ix;
    const height = dx+dz <= 1 ?
      dem[k]*(1-dx-dz)+dem[k+1]*dx+dem[k+cols+1]*dz :
      dem[k+cols+2]*(dx+dz-1)+dem[k+1]*(1-dz)+dem[k+cols+1]*(1-dx);
    return [(x-cols/2)/(3*size), (height-mid)/(270*size), (z-rows/2)/(3*size)];
  }
  const maxima = new Map(), cells = [];
  const pos = new T.BufferAttribute(new Float32Array(n*3),3);
  for (let i = 0; i < n; i++) {
    if (!(mask[i >> 3] & (128 >> (i % 8)))) continue;
    pos.setXYZ(i,...sample((i%w)*3+1.5,Math.floor(i/w)*3+1.5));
    const k = cells.length;
    indices[i] = k;
    const a = values.getFloat32(k*4,true), b = values.getFloat32((k+stats.cells)*4,true);
    cells.push({ i, values:[b-a,b,a] });
    const block = Math.floor(i%w/7) + "," + Math.floor(i/w/7);
    const last = maxima.get(block);
    if (last === undefined || cells[k].values[0] > cells[last].values[0]) maxima.set(block,k);
  }
  if (cells.length !== stats.cells) throw Error("Grid size mismatch");
  const group = new T.Group();
  const map = new T.DataTexture(new Uint8Array(n*4),w,h);
  map.colorSpace = T.SRGBColorSpace;
  shade.flipY = false;
  shade.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const material = new T.ShaderMaterial({
    uniforms: { relief:{value:shade}, sound:{value:map}, overlay:{value:true}, dim:{value:false} },
    vertexShader: `
      varying vec2 coord;
      void main(){
        coord = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform sampler2D relief, sound;
      uniform bool overlay, dim;
      varying vec2 coord;
      void main(){
        float h = texture2D(relief,coord).r;
        vec4 cell = texture2D(sound,coord);
        vec3 rock = mix(vec3(.014,.027,.037),vec3(.88,.72,.52),pow(h,2.55));
        vec3 pigment = mix(rock,cell.rgb * (.16 + 1.32*h*h),.84);
        vec3 color = overlay && cell.a > .5 ? pigment : rock;
        // Mute the ground while meters show, so each meter stands apart from its own cell color.
        if (dim) color = mix(color, vec3(dot(color, vec3(.2126,.7152,.0722))), .5) * .3;
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`
  });
  const terrain = new T.Mesh(ground,material);
  group.add(terrain);
  const sides = [], outline = [];
  const floor = (base-mid)/(270*size) - 0.012;
  function edgeFace(i,j) {
    const x = vertices.getX(i), z = vertices.getZ(i), y = vertices.getY(i);
    const u = vertices.getX(j), v = vertices.getZ(j), b = vertices.getY(j);
    sides.push(x,y,z,u,b,v,u,floor,v,x,y,z,u,floor,v,x,floor,z);
  }
  const bottom = rows*(cols+1);
  for (let i = 0; i < cols; i++) {
    edgeFace(i,i+1);
    edgeFace(bottom+i,bottom+i+1);
  }
  for (let i = 0; i < bottom; i += cols+1) {
    edgeFace(i,i+cols+1);
    edgeFace(i+cols,i+2*cols+1);
  }
  for (let i = 0; i < edge.length; i += 2) {
    const [x,y,z] = sample(edge[i]/32,edge[i+1]/32);
    outline.push(x,y+0.0004,z);
  }
  const wall = new T.BufferGeometry();
  wall.setAttribute("position",new T.Float32BufferAttribute(sides,3));
  group.add(new T.Mesh(wall,new T.MeshBasicMaterial({color:0x493c32,side:T.DoubleSide})));
  const border = new T.BufferGeometry();
  border.setAttribute("position",new T.Float32BufferAttribute(outline,3));
  group.add(new T.LineSegments(border,new T.LineBasicMaterial({color:0xfffae1})));
  const peaks = [...maxima.values()].sort((a,b) => cells[b].values[0] - cells[a].values[0]);
  const segments = [], transform = new T.Matrix4();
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
  const bars = new T.InstancedMesh(box, meterMaterial, peaks.length * 16);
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
  const marker = new T.Mesh(new T.SphereGeometry(0.011), new T.MeshBasicMaterial({ color: 0xffffff, depthTest: true }));
  marker.renderOrder = 5;
  group.add(marker, bars);
  scene.add(group);
  const order = cells.map((c,i) => i).sort((a,b) => cells[b].values[0] - cells[a].values[0]);
  const samples = [...new Set([...peaks.slice(0,3), ...[0.1,0.25,0.5,0.75,1].map(q => order[Math.round(q * (order.length - 1))])])];
  return { group, shade, base, peak, pos, indices, terrain, bars, segments, map, marker, cells, stats, size, w, h, samples };
}

function inspect(index) {
  selected = index;
  const { cells, pos, marker, samples } = data;
  const { i, values: [d, b, a] } = cells[index];
  marker.position.fromBufferAttribute(pos, i);
  marker.position.y *= exaggeration;
  marker.position.y += 0.003;
  const fraction = 10 ** (-d / 10);
  $("#circle i").style.transform = "scale(" + Math.sqrt(fraction) + ")";
  $("#reading").innerHTML = "<strong>" + Math.round(100 * fraction) + "%</strong> of listening area remains <b>+" +
    d.toFixed(1) + " dB" + (index === samples[0] ? " · Highest rise" : " · Selected cell") +
    "</b> <small>Natural " + a.toFixed(1) + " · Existing " + b.toFixed(1) + " dBA</small>";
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
    const color = mode ? levels[T.MathUtils.clamp(Math.floor((values[mode] - 20) / 5),0,4)] : ramp(values[0]);
    const rgb = parseInt(color.slice(1), 16);
    map.image.data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], 4 * i);
  }
  map.needsUpdate = true;
  const { group, terrain, marker, base, peak } = data;
  terrain.material.uniforms.overlay.value = !reliefOnly;
  for (const obj of group.children) {
    if (obj !== marker && obj !== bars) obj.scale.y = exaggeration;
  }
  const matrix = new T.Matrix4();
  data.segments.forEach((k,j) => {
    bars.getMatrixAt(j,matrix);
    matrix.elements[13] += (exaggeration - (data.factor ?? 1)) * data.pos.getY(cells[k].i);
    bars.setMatrixAt(j,matrix);
  });
  data.factor = exaggeration;
  bars.instanceMatrix.needsUpdate = true;
  bars.boundingSphere = null;
  marker.visible = !reliefOnly;
  bars.visible = meters && !mode && !overhead && !reliefOnly;
  terrain.material.uniforms.dim.value = bars.visible;
  $("#relief").textContent = "Relief ×" + exaggeration;
  $("#bare").setAttribute("aria-pressed",String(reliefOnly));
  $("#legend").hidden = reliefOnly;
  $("#location").textContent = names[park] + (overhead ? " · N ↑" : "");
  $("#meters").hidden = !!mode || overhead || reliefOnly;
  $("#meters").setAttribute("aria-pressed", String(meters));
  $("#detail").textContent = mode ? "Modeled summer daytime sound · 270 m cells" :
    bars.visible ? "Meters show the highest rise per 7 × 7 cells · 1 dB per segment" : "Rise above natural sound · 270 m cells";
  if (reliefOnly) $("#detail").textContent = "Terrain only · " + base + "–" + peak + " m on the 90 m mesh";
  $("#caption").textContent = stats.share_at_or_above["6"] === 0 ? "The largest rise is " + stats.increment_max_db.toFixed(2) + " dB. No cell reaches 6 dB, but human sound is still present." :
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
    data.shade.dispose();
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
    const unpack = async name => {
      const file = await fetch(code + "-" + name + ".bin");
      return new Uint16Array(await new Response(file.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    };
    const [buffer, dem, edge, shade] = await Promise.all([
      fetch(code + "-f32.bin").then(r => r.arrayBuffer()), unpack("mesh"), unpack("edge"),
      new T.TextureLoader().loadAsync(code + "-shade.webp")
    ]);
    if (current !== request) {
      shade.dispose();
      return;
    }
    data = build(buffer, figures[code], dem, edge, shade);
    selected = -1;
    status.textContent = "";
    reset(overhead);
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
  if (reliefOnly || !data || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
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
  if (overhead && e.key.startsWith("Arrow")) return;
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
$("#reset").onclick = () => { reliefOnly = false; exaggeration = 2; meters = false; reset(); if (data) { selected = -1; update(); } };
$("#top").onclick = () => { reset(!overhead); update(); };
$("#relief").onclick = () => { exaggeration = exaggeration === 1 ? 2 : 1; update(); };
$("#bare").onclick = () => { reliefOnly = !reliefOnly; update(); };
$("#meters").onclick = () => { meters = !meters; update(); };
$("#prev").onclick = () => step(-1);
$("#next").onclick = () => step(1);
$("#peak").onclick = () => { if (data) inspect(data.samples[0]); };
modes.forEach((button, i) => {
  button.onclick = () => {
    reliefOnly = false;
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
} catch (error) {
  console.error(error);
  renderer = null;
  status.textContent = "This view needs WebGL 2. See the original study below.";
}
if (renderer) {
  try {
    const response = await fetch("/assets/data/day-11-figures.json");
    if (!response.ok) throw Error("Park figures returned " + response.status);
    figures = (await response.json()).parks;
    compare();
    load();
  } catch (error) {
    console.error(error);
    status.textContent = "Could not load park data. Reload to try again.";
  }
}
