import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const plants = [
  ["Tamarisk", "Fragrant flowers.", "tamarisk", "#B76C98"],
  ["Blackbrush", "Aromatic leaves.", "blackbrush", "#C6844F"],
  ["Shadscale and sand sage", "Crushed shadscale leaves can smell fishy. Sand sage has a pungent scent.", "shadscale-sandsage", "#F2E3BE"],
  ["Rabbitbrush", "Some people smell pineapple. Others smell rubber.", "rabbitbrush", "#E8D353"],
  ["Fremont cottonwood", "The buds have a fragrant resin.", "cottonwood", "#95C46D"],
  ["Bare rock", "Rain on dry ground brings the smell of wet soil.", "desert-rain", "#D9AD9E"],
  ["Pinyon and juniper", "Pinyon has an aromatic scent. The study found no reliable description for Utah juniper.", "pinyon-juniper", "#656F47"],
  ["Sagebrush", "Big sagebrush smells spicy and bitter.", "sagebrush", "#74B3B2"],
  ["Bigtooth maple and Gambel oak", "The study found no published scent description for either plant.", "maple-oak", "#E78674"],
  ["Ponderosa pine", "The bark smells of vanilla.", "ponderosa", "#4E8662"],
  ["Douglas-fir and white fir", "The needles smell of citrus when you break them.", "fir", "#609BB2"],
  ["Bristlecone and limber pine", "Freshly cut limber pine smells of turpentine. This describes the cut wood only.", "bristlecone", "#B9A0D7"],
  ["Other cover", "This group includes land outside the twelve classes on the poster.", null, "#424853"]
];
const $ = s => document.querySelector(s);
const canvas = $("#terrain"), chart = $("#profile"), depth = $("#depth");
const w = 797, h = 250, stride = 2390;
const x = i => (i - 398) * 0.12;
const z = j => (124.5 - j) * 0.12;
const y = ft => (ft - 6500) * 0.0003048 * 4;
const scene = new T.Scene();
const camera = new T.OrthographicCamera(-60, 60, 30, -30, 1, 500);
const orbit = new OrbitControls(camera, canvas);
orbit.enablePan = false;
orbit.maxPolarAngle = 1.51;
orbit.minZoom = 0.6;
orbit.maxZoom = 7;
const groups = plants.map(() => []);
const colors = plants.map(p => new T.Color(p[3]));
let heights, cover, ground, walls, renderer, texture, selected = 9, focus = false;
const kind = (i, j) => cover[j * 3 * stride + i * 3];
const elevation = (i, j) => heights[j * w + i];

function draw() {
  // Fit the whole block at the base zoom, including end-on views.
  camera.updateMatrixWorld();
  const m = camera.matrixWorldInverse.elements;
  const height = 96 * Math.abs(m[1]) + 9 * Math.abs(m[5]) + 30 * Math.abs(m[9]);
  const scale = Math.max(106 / canvas.clientWidth, (height + 3) / canvas.clientHeight);
  camera.left = -canvas.clientWidth * scale / 2;
  camera.right = -camera.left;
  camera.top = canvas.clientHeight * scale / 2;
  camera.bottom = -camera.top;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}

function select(index) {
  selected = index;
  const [name, description, file] = plants[index];
  $("#number").textContent = file ? "Plate " + String(index + 1).padStart(2, "0") + " / 12" : "Map key";
  $("#plate").hidden = !file;
  if (file) {
    $("#plate").src = "plates/" + file + ".webp";
    $("#plate").alt = "Illustration of " + name;
  }
  $("aside h2").textContent = name;
  $("#scent").textContent = description;
  const samples = groups[index];
  const limit = p => (Math.round(samples[Math.floor(samples.length * p)] / 100) * 100).toLocaleString("en-US");
  $("#range").textContent = limit(0.1) + "–" + limit(0.9) + " ft · Middle 80% on this block";
  $("#community").value = index;
  [...$("#swatches").children].forEach((b, i) => b.setAttribute("aria-pressed", i === index));
  $("#focus").setAttribute("aria-pressed", focus);
  $("#focus").textContent = focus ? "Show all communities" : "Highlight on terrain";
  const palette = colors.map((c, i) => focus && i !== index ? new T.Color(0xd7d1bf) : c);
  const bytes = texture.image.data;
  for (let i = 0; i < cover.length; i++) {
    const c = palette[cover[i]];
    bytes[i * 4] = c.r * 255;
    bytes[i * 4 + 1] = c.g * 255;
    bytes[i * 4 + 2] = c.b * 255;
    bytes[i * 4 + 3] = 255;
  }
  texture.needsUpdate = true;
  profile();
  draw();
}

function profile() {
  const j = +depth.value;
  const width = chart.clientWidth, height = chart.clientHeight;
  chart.width = width * 2;
  chart.height = height * 2;
  const ctx = chart.getContext("2d");
  ctx.scale(2, 2);
  const level = ft => (10000 - ft) / 6000 * (height - 12) + 4;
  const step = (width - 48) / w;
  for (let i = 0; i < w; i++) {
    const k = kind(i, j);
    ctx.fillStyle = focus && k !== selected ? "#dedacb" : plants[k][3];
    const top = level(elevation(i, j));
    ctx.fillRect(48 + i * step, top, step + 0.4, height - top - 3);
  }
  ctx.font = "10px Inter, sans-serif";
  for (const ft of [5000, 7000, 9000]) {
    ctx.fillStyle = "#455d50";
    ctx.fillText(ft / 1000 + ",000 ft", 0, level(ft) + 3);
    ctx.fillStyle = "#24453833";
    ctx.fillRect(48, level(ft), width, 1);
  }
}

function cut() {
  const j = +depth.value;
  $("#distance").textContent = (j * 0.12).toFixed(1) + " km from southeast";
  ground.geometry.setDrawRange(j * (w - 1) * 6, (h - 1 - j) * (w - 1) * 6);
  const vertices = [], shades = [];
  const bottom = y(3000);
  function edge(i, r, u, v, front) {
    const a = elevation(i, r), b = elevation(u, v);
    const add = (col, row, level) => {
      vertices.push(x(col), level, z(row));
      const c = front ? 0x986849 : 0x73513e;
      shades.push(...new T.Color(c).lerp(new T.Color(0xecd2a7), (level - bottom) / 10).toArray());
    };
    add(i, r, bottom); add(i, r, y(a)); add(u, v, y(b));
    add(i, r, bottom); add(u, v, y(b)); add(u, v, bottom);
  }
  for (let i = 0; i < w - 1; i++) {
    edge(i, j, i + 1, j, true);
    if (j < h - 1) edge(i, h - 1, i + 1, h - 1, false);
  }
  for (let r = j; r < h - 1; r++) {
    edge(0, r, 0, r + 1, false);
    edge(w - 1, r, w - 1, r + 1, false);
  }
  walls.geometry.dispose();
  walls.geometry = new T.BufferGeometry();
  walls.geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  walls.geometry.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  profile();
  draw();
}

function build() {
  const geometry = new T.PlaneGeometry(95.52, 29.88, w - 1, h - 1);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      pos.setXYZ(k, x(i), y(heights[k]), z(j));
      geometry.attributes.uv.setXY(k, (3 * i + 0.5) / stride, (3 * j + 0.5) / 750);
      groups[kind(i, j)].push(heights[k]);
    }
  }
  for (const samples of groups) samples.sort((a, b) => a - b);
  const index = geometry.index.array;
  for (let i = 0; i < index.length; i += 3) {
    [index[i], index[i + 1]] = [index[i + 1], index[i]];
  }
  geometry.computeVertexNormals();
  texture = new T.DataTexture(new Uint8Array(cover.length * 4), stride, 750);
  ground = new T.Mesh(geometry, new T.MeshLambertMaterial({ map: texture, flatShading: true }));
  walls = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({
    vertexColors: true, side: T.DoubleSide,
    vertexShader: `
      varying vec3 shade;
      varying float level;
      void main() {
        shade = color;
        level = position.y / 1.2192 + 6.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 shade;
      varying float level;
      void main() {
        float line = abs(fract(level + .5) - .5) / fwidth(level);
        gl_FragColor = vec4(shade * mix(.55, 1., smoothstep(.0, 1., line)), 1.);
        #include <colorspace_fragment>
      }`
  }));
  const sun = new T.DirectionalLight(0xfff5dd, 3.2);
  sun.position.set(-5, 4, -3);
  scene.add(ground, walls, sun, new T.HemisphereLight(0xfffefa, 0xede0c4, 1.48));
}

function reset() {
  camera.position.set(-52, 77, 124);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  orbit.update();
  draw();
}

function resize() {
  const a = canvas.clientWidth, b = canvas.clientHeight;
  renderer.setSize(a, b, false);
  profile();
  draw();
}

function bind() {
  plants.forEach(([name, , , color], i) => {
    $("#community").add(new Option(name, i));
    const b = document.createElement("button");
    b.type = "button";
    b.title = name;
    b.setAttribute("aria-label", name);
    b.style.backgroundColor = color;
    b.onclick = () => select(i);
    $("#swatches").append(b);
  });
  $("#community").onchange = e => select(+e.target.value);
  $("#prev").onclick = () => select((selected + 11) % 12);
  $("#next").onclick = () => select(selected >= 11 ? 0 : selected + 1);
  $("#focus").onclick = () => { focus = !focus; select(selected); };
  $("#reset").onclick = () => { depth.value = 32; focus = false; reset(); cut(); select(9); };
  depth.oninput = cut;
  chart.onclick = e => {
    if (e.offsetX >= 48) select(kind(Math.min(w - 1, Math.floor((e.offsetX - 48) / (chart.clientWidth - 48) * w)), +depth.value));
  };
  let down;
  canvas.onpointerdown = e => { down = [e.clientX, e.clientY]; };
  canvas.onclick = e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(2 * e.offsetX / canvas.clientWidth - 1, 1 - 2 * e.offsetY / canvas.clientHeight), camera);
    const hit = ray.intersectObjects([ground, walls])[0];
    if (hit?.object === ground) select(cover[Math.floor(hit.uv.y * 750) * stride + Math.floor(hit.uv.x * stride)]);
  };
  canvas.onkeydown = e => {
    const s = new T.Spherical().setFromVector3(camera.position);
    switch (e.key) {
      case "ArrowLeft": s.theta -= 0.1; break;
      case "ArrowRight": s.theta += 0.1; break;
      case "ArrowUp": s.phi = Math.max(0.01, s.phi - 0.1); break;
      case "ArrowDown": s.phi += 0.1; break;
      case "+": case "=": camera.zoom = Math.min(7, camera.zoom * 1.2); break;
      case "-": camera.zoom = Math.max(0.6, camera.zoom / 1.2); break;
      default: return;
    }
    e.preventDefault();
    camera.position.setFromSpherical(s);
    camera.updateProjectionMatrix();
    orbit.update();
    draw();
  };
  orbit.addEventListener("change", draw);
  new ResizeObserver(resize).observe(canvas);
}

$("#info").onclick = () => $("dialog").showModal();
try {
  const response = await fetch("block.bin");
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  heights = new Uint16Array(bytes, 0, w * h);
  cover = new Uint8Array(bytes, 2 * w * h, stride * 750);
  renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  build();
  bind();
  resize();
  $("#reset").click();
  $("#message").textContent = "";
} catch (error) {
  console.error(error);
  $("#message").textContent = "Could not load the 3D map. Open the original poster below.";
}
