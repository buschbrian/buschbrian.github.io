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

const keys = ["river", "blackbrush", "saltsand", "rabbitbrush", "cottonwood", "slickrock", "pj", "sage", "mapleoak", "ponderosa", "fir", "bristlecone", "other"];
const uniforms = {
  palette: { value: colors }, chosen: { value: -1 }, band: { value: -1 }
};
const fmt = v => v.toLocaleString("en-US");
const level = $("#level");
const labels = [];
let geo, boundary, climbing = false, animation;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const bins = new Map();
function mapPoint(col, row) {
  const i = Math.min(w - 2, Math.floor(col / 3)), j = Math.min(h - 2, Math.floor(row / 3));
  const a = col / 3 - i, b = row / 3 - j;
  const ft = T.MathUtils.lerp(
    T.MathUtils.lerp(elevation(i,j), elevation(i+1,j), a),
    T.MathUtils.lerp(elevation(i,j+1), elevation(i+1,j+1), a), b);
  return new T.Vector3(x(col / 3), y(ft) + 0.17, z(row / 3));
}

function locate() {
  const vertices = [];
  for (const ring of geo.rings) {
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
      for (let q = 0; q < count; q++) {
        for (const t of [q / count, (q + 1) / count]) {
          vertices.push(...mapPoint(T.MathUtils.lerp(a[0], b[0], t), T.MathUtils.lerp(a[1], b[1], t)).toArray());
        }
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  boundary = new T.Plane(new T.Vector3(0, 0, -1), z(+depth.value));
  scene.add(new T.LineSegments(geometry, new T.LineBasicMaterial({ color: 0xffffff, clippingPlanes: [boundary] })));
  for (const [name, [i,j]] of Object.entries(geo.places)) {
    const el = document.createElement("span");
    const text = document.createElement("b");
    text.textContent = name;
    el.append(text);
    $("#labels").append(el);
    labels.push({ el, point: mapPoint(i,j), row: j });
  }
}

function positionLabels() {
  const used = [];
  for (const { el, point, row } of labels) {
    const p = point.clone().project(camera);
    const left = (1 + p.x) * canvas.clientWidth / 2;
    const top = (1 - p.y) * canvas.clientHeight / 2;
    el.hidden = row < +depth.value * 3 || top < 40 || top > canvas.clientHeight ||
      left < 40 || left > canvas.clientWidth - 50 ||
      used.some(([x,y]) => Math.abs(left-x) < 103 && Math.abs(top-y) < 38);
    if (!el.hidden) used.push([left, top]);
    el.style.left = left + "px";
    el.style.top = top + "px";
  }
  const n = new T.Vector3(geo.north[0], 0, -geo.north[1]).transformDirection(camera.matrixWorldInverse);
  $("#north").style.transform = "rotate(" + Math.atan2(n.x, n.y) + "rad)";
}

function showBand(value) {
  level.value = value;
  uniforms.band.value = value;
  focus = false;
  const low = value - 100, high = value + 100;
  $("#band").textContent = fmt(low) + "–" + fmt(high) + " ft";
  level.setAttribute("aria-valuetext", $("#band").textContent);
  const mix = $("#mix");
  mix.replaceChildren();
  const counts = bins.get(value);
  const total = counts.reduce((a,b) => a + b, 0);
  const ranked = counts.map((n,i) => ({ n, i })).filter(r => r.n).sort((a,b) => b.n - a.n);
  for (const { n, i } of ranked.slice(0, 3)) {
    const b = document.createElement("button");
    const dot = document.createElement("i");
    dot.style.background = plants[i][3];
    b.append(dot, plants[i][0] + " " + (100 * n / total < 1 ? "<1" : Math.round(100 * n / total)) + "%");
    b.onclick = () => select(i);
    mix.append(b);
  }
  if (ranked.length > 3) {
    const extra = document.createElement("small");
    extra.textContent = "+" + (ranked.length - 3) + " more";
    extra.title = ranked.slice(3).map(r => plants[r.i][0]).join(", ");
    mix.append(extra);
  }
  select(ranked[0].i);
}

function clearBand() {
  uniforms.band.value = -1;
  $("#band").textContent = "All elevations";
  level.removeAttribute("aria-valuetext");
  $("#mix").textContent = "Move the slider to compare plants in a 200-foot band.";
}

function stop() {
  cancelAnimationFrame(animation);
  climbing = false;
  $("#play").textContent = "▶ Climb";
}

function climb() {
  if (climbing) return stop();
  climbing = true;
  $("#play").textContent = "Ⅱ Pause";
  depth.value = 32;
  cut();
  const start = performance.now();
  const steps = [5000,6000,7000,8000,9000];
  function tick(now) {
    const t = Math.min(1, (now - start) / 11000);
    const value = reduced.matches ? steps[Math.min(4, Math.floor(t * 5))] : 5000 + 100 * Math.round(40 * t);
    if (!reduced.matches) {
      const a = -1.28 + 1.02 * t;
      camera.position.set(135 * Math.sin(a), 65 + 12 * t, 135 * Math.cos(a));
      orbit.update();
    }
    if (value !== uniforms.band.value) showBand(value);
    if (t < 1) animation = requestAnimationFrame(tick);
    else stop();
  }
  tick(start);
}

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
  positionLabels();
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
  const region = geo.ranges[keys[index]].map(fmt).join("–");
  const local = samples.length < 30 ? "Too few samples" : limit(0.1) + "–" + limit(0.9) + " ft";
  $("#range").textContent = "Middle 80% · Five parks " + region + " ft\nSmoothed block · " + local + " (" + fmt(samples.length) + " samples)";
  $("#community").value = index;
  [...$("#swatches").children].forEach((b, i) => b.setAttribute("aria-pressed", i === index));
  $("#focus").setAttribute("aria-pressed", focus);
  uniforms.chosen.value = focus ? index : -1;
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
    ctx.fillStyle = (focus && k !== selected) || (uniforms.band.value > 0 && (elevation(i,j) < uniforms.band.value - 100 || elevation(i,j) >= uniforms.band.value + 100)) ? "#dedacb" : plants[k][3];
    const top = level(elevation(i, j));
    ctx.fillRect(48 + i * step, top, step + 0.4, height - top - 3);
  }
  if (uniforms.band.value > 0) {
    ctx.fillStyle = "#b44925";
    ctx.fillRect(48, level(uniforms.band.value), width, 2);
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
  boundary.constant = z(j);
  ground.geometry.setDrawRange(j * (w - 1) * 6, (h - 1 - j) * (w - 1) * 6);
  const vertices = [], shades = [], rim = [], tones = [];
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
    for (const [col, offset] of [[i,0],[i,0.42],[i+1,0],[i+1,0],[i,0.42],[i+1,0.42]]) {
      rim.push(x(col), y(elevation(col,j)) - offset, z(j) + 0.015);
      tones.push(...colors[kind(i,j)].toArray());
    }
    if (j < h - 1) edge(i, h - 1, i + 1, h - 1, false);
  }
  for (let r = j; r < h - 1; r++) {
    edge(0, r, 0, r + 1, false);
    edge(w - 1, r, w - 1, r + 1, false);
  }
  const lip = walls.children[0];
  lip.geometry.dispose();
  lip.geometry = new T.BufferGeometry();
  lip.geometry.setAttribute("position", new T.Float32BufferAttribute(rim, 3));
  lip.geometry.setAttribute("color", new T.Float32BufferAttribute(tones, 3));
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
  for (let v = 4700; v <= 9500; v += 100) {
    bins.set(v, groups.map(samples => samples.filter(ft => ft >= v - 100 && ft < v + 100).length));
  }
  texture = new T.DataTexture(cover, stride, 750, T.RedFormat);
  texture.needsUpdate = true;
  const material = new T.MeshLambertMaterial({ map: texture, flatShading: true });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = "varying float feet;\n" + shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n feet = position.y / 0.0012192 + 6500.;");
    shader.fragmentShader = "uniform vec3 palette[13]; uniform float chosen, band; varying float feet;\n" +
      shader.fragmentShader.replace("#include <map_fragment>", `
        float key = floor(texture2D(map, vMapUv).r * 255. + .5);
        bool muted = (chosen >= 0. && key != chosen) || (band > 0. && (feet < band - 100. || feet >= band + 100.));
        diffuseColor.rgb = muted ? vec3(.68,.645,.55) : palette[int(key)];
      `);
  };
  ground = new T.Mesh(geometry, material);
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
  walls.add(new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })));
  locate();
  const sun = new T.DirectionalLight(0xfff5dd, 3.2);
  sun.position.set(-2, 3, 6);
  scene.add(ground, walls, sun, new T.HemisphereLight(0xfffefa, 0xede0c4, 1.48));
}

function reset() {
  camera.position.set(-33, 69, 124);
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
  $("#focus").onclick = () => { clearBand(); focus = !focus; select(selected); };
  $("#reset").onclick = () => { depth.value = 32; focus = false; reset(); cut(); showBand(8000); };
  $("#play").onclick = climb;
  $("#all").onclick = () => { clearBand(); focus = false; select(selected); };
  level.oninput = () => showBand(+level.value);
  depth.oninput = cut;
  for (const event of ["pointerdown", "keydown", "wheel"]) {
    document.addEventListener(event, e => { if (e.target !== $("#play")) stop(); }, { capture: true, passive: true });
  }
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
  geo = await (await fetch("geography.json")).json();
  const response = await fetch("block.bin");
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  heights = new Uint16Array(bytes, 0, w * h);
  cover = new Uint8Array(bytes, 2 * w * h, stride * 750);
  renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.localClippingEnabled = true;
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
