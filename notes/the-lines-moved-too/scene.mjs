// The 3D population map. It loads Three.js from the copy in the map explorer.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const RISE = 1.6; // vertical scale of the terrain
const KM_PER_PERSON = 1 / 420;

const VIEWS = {
  intro: { cam: [-30, 30, 47], at: [1, 1, 3], year: [1, 0, 0], rise: 1, land: 0, lines: [0, 0, 0], names: 0 },
  y2000: { cam: [-17, 20, 37], at: [0, 1, 1], year: [1, 0, 0], rise: 1, land: 0, lines: [0, 0, 0], names: 1 },
  y2010: { cam: [-25, 19, 29], at: [0, 1, 1], year: [0, 1, 0], rise: 1, land: 0, lines: [0, 0, 0], names: 1 },
  y2020: { cam: [-27, 18, 17], at: [-1, 1, 3], year: [0, 0, 1], rise: 1, land: 0, lines: [0, 0, 0], names: 1 },
  land: { cam: [-4, 50, 18], at: [-3, 0, 2], year: [0, 0, 1], rise: 0, land: 1, lines: [0, 0, 0], names: 1 },
  lines: { cam: [-2, 45, 14], at: [-3, 0, 1], year: [0, 0, 1], rise: 0, land: 0.12, lines: [0, 1, 1], names: 0 }
};

const loadImage = async (url) => {
  const blob = await (await fetch(url)).blob();
  const image = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
};

const tracePath = (context, rings, unit, scale, close = true) => {
  for (const ring of rings) {
    let x = 0;
    let y = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i];
      y += ring[i + 1];
      context[i ? "lineTo" : "moveTo"](x * unit * scale, y * unit * scale);
    }
    if (close) context.closePath();
  }
};

const dataTexture = (data, width, height, mips = true) => {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  texture.generateMipmaps = mips;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
};

export async function createScene({ canvas, labels, base, reducedMotion }) {
  const [scene, tracts, terrain, land] = await Promise.all([
    fetch(base + "data/scene.json").then((r) => r.json()),
    fetch(base + "data/tracts.json").then((r) => r.json()),
    loadImage(base + "data/terrain.png"),
    loadImage(base + "data/land.png")
  ]);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const world = new THREE.Scene();
  world.background = new THREE.Color().setRGB(0.027, 0.045, 0.105, THREE.SRGBColorSpace);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 300);

  const width = scene.width / 1000;
  const depth = scene.height / 1000;
  const heightAt = (col, row) => {
    const i = (Math.min(terrain.height - 1, Math.max(0, row)) * terrain.width + Math.min(terrain.width - 1, Math.max(0, col))) * 4;
    const coded = terrain.data[i] * 256 + terrain.data[i + 1];
    return ((coded / 65535) * (scene.high - scene.low) / 1000) * RISE;
  };
  const groundAt = (x, y) => heightAt(Math.round(x / scene.width * terrain.width), Math.round(y / scene.height * terrain.height));

  // Normals at the full terrain resolution, so that the ridges stay sharp on a lighter mesh.
  const normals = new Uint8Array(terrain.width * terrain.height * 4);
  const cell = width / terrain.width;
  for (let row = 0; row < terrain.height; row++) {
    for (let col = 0; col < terrain.width; col++) {
      const dx = (heightAt(col - 1, row) - heightAt(col + 1, row)) / (2 * cell);
      const dz = (heightAt(col, row - 1) - heightAt(col, row + 1)) / (2 * cell);
      const length = Math.hypot(dx, 1, dz);
      const i = (row * terrain.width + col) * 4;
      normals[i] = (dx / length * 0.5 + 0.5) * 255;
      normals[i + 1] = (1 / length * 0.5 + 0.5) * 255;
      normals[i + 2] = (dz / length * 0.5 + 0.5) * 255;
      normals[i + 3] = 255;
    }
  }

  // Developed land in 2000, 2010 and 2020, and water.
  const cover = new Uint8Array(land.width * land.height * 4);
  for (let i = 0; i < land.width * land.height; i++) {
    const bits = land.data[i * 4];
    cover[i * 4] = bits & 4 ? 255 : 0;
    cover[i * 4 + 1] = bits & 8 ? 255 : 0;
    cover[i * 4 + 2] = bits & 16 ? 255 : 0;
    cover[i * 4 + 3] = bits & 64 ? 255 : 0;
  }

  // Tract lines, one color channel for each census, and the county in alpha.
  const size = Math.min(4096, renderer.capabilities.maxTextureSize);
  const scale = size / scene.width;
  const lineCanvas = new OffscreenCanvas(size, Math.round(scene.height * scale));
  const pen = lineCanvas.getContext("2d");
  pen.globalCompositeOperation = "lighter";
  pen.lineJoin = "round";
  [["2000", "#f00"], ["2010", "#0f0"], ["2020", "#00f"]].forEach(([year, color]) => {
    pen.strokeStyle = color;
    pen.lineWidth = year === "2010" ? 6 : 4.5;
    pen.beginPath();
    for (const tract of tracts.tracts[year]) tracePath(pen, tract.r, tracts.unit, scale);
    pen.stroke();
  });
  const lineTexture = new THREE.CanvasTexture(lineCanvas);
  const maskCanvas = new OffscreenCanvas(1024, Math.round(1024 * scene.height / scene.width));
  const brush = maskCanvas.getContext("2d");
  brush.fillStyle = "#f00";
  brush.beginPath();
  tracePath(brush, scene.outline, scene.unit, 1024 / scene.width);
  brush.fill("evenodd");
  brush.globalCompositeOperation = "lighter";
  brush.strokeStyle = "#0f0";
  brush.lineWidth = 1.6;
  brush.beginPath();
  tracePath(brush, scene.roads, scene.unit, 1024 / scene.width, false);
  brush.stroke();
  const maskTexture = new THREE.CanvasTexture(maskCanvas);
  for (const texture of [lineTexture, maskTexture]) {
    texture.flipY = false;
    texture.anisotropy = 4;
  }

  const uniforms = {
    uNormal: { value: dataTexture(normals, terrain.width, terrain.height) },
    uCover: { value: dataTexture(cover, land.width, land.height) },
    uTracts: { value: lineTexture },
    uMask: { value: maskTexture },
    uLand: { value: 0 },
    uLines: { value: new THREE.Vector3() },
    uYear: { value: new THREE.Vector3(1, 0, 0) },
    uRise: { value: reducedMotion ? 1 : 0 },
    uScale: { value: KM_PER_PERSON }
  };

  const step = 2;
  const cols = Math.floor((terrain.width - 1) / step) + 1;
  const rows = Math.floor((terrain.height - 1) / step) + 1;
  const position = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      uv[i * 2] = (c * step + 0.5) / terrain.width;
      uv[i * 2 + 1] = (r * step + 0.5) / terrain.height;
      position[i * 3] = uv[i * 2] * width - width / 2;
      position[i * 3 + 1] = heightAt(c * step, r * step);
      position[i * 3 + 2] = uv[i * 2 + 1] * depth - depth / 2;
    }
  }
  for (let r = 0, k = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      index.set([a, a + cols, a + 1, a + 1, a + cols, a + cols + 1], k);
      k += 6;
    }
  }
  const ground = new THREE.BufferGeometry();
  ground.setAttribute("position", new THREE.BufferAttribute(position, 3));
  ground.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  ground.setIndex(new THREE.BufferAttribute(index, 1));
  world.add(new THREE.Mesh(ground, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: "varying vec2 vUv; varying float vHigh; void main() { vUv = uv; vHigh = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: [
      "uniform sampler2D uNormal, uCover, uTracts, uMask; uniform float uLand; uniform vec3 uLines; varying vec2 vUv; varying float vHigh;",
      "void main() {",
      "  vec3 n = normalize(texture2D(uNormal, vUv).xyz * 2.0 - 1.0);",
      "  float light = clamp(dot(n, normalize(vec3(-0.62, 0.62, -0.48))), 0.0, 1.0);",
      "  vec4 cover = texture2D(uCover, vUv); vec3 lines = texture2D(uTracts, vUv).rgb; vec2 mask = texture2D(uMask, vUv).rg;",
      "  vec3 rock = mix(vec3(0.055, 0.085, 0.185), vec3(0.36, 0.43, 0.60), pow(light, 1.35)) * (0.78 + 0.1 * vHigh);",
      "  vec3 color = mix(rock * 0.42, rock, mask.r);",
      "  color = mix(color, vec3(0.05, 0.16, 0.30), cover.a * 0.85);",
      "  color = mix(color, vec3(0.32, 0.40, 0.58), mask.g * 0.55 * mask.r);",
      "  float lit = 0.62 + 0.5 * light;",
      "  float first = cover.r; float second = clamp(cover.g - cover.r, 0.0, 1.0); float third = clamp(cover.b - max(cover.r, cover.g), 0.0, 1.0);",
      "  color = mix(color, vec3(0.50, 0.235, 0.13) * lit, first * uLand * mask.r);",
      "  color = mix(color, vec3(0.93, 0.49, 0.17) * lit, second * uLand * mask.r);",
      "  color = mix(color, vec3(1.0, 0.86, 0.50) * lit, third * uLand * mask.r);",
      "  color = mix(color, vec3(1.0, 0.56, 0.30), lines.b * uLines.z);",
      "  color = mix(color, vec3(0.80, 0.87, 0.98), lines.g * uLines.y);",
      "  color = mix(color, vec3(0.46, 0.80, 0.84), lines.r * uLines.x);",
      "  gl_FragColor = vec4(color, 1.0);",
      "}"
    ].join("\n")
  })));

  // Population columns: one six-sided column for each 400 m cell.
  const radius = scene.hex / Math.sqrt(3);
  const count = scene.cells.length / 5;
  const offset = new Float32Array(count * 3);
  const people = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [q, r, a, b, c] = scene.cells.slice(i * 5, i * 5 + 5);
    const x = radius * Math.sqrt(3) * (q + r / 2);
    const y = radius * 1.5 * r;
    offset.set([x / 1000 - width / 2, groundAt(x, y), y / 1000 - depth / 2], i * 3);
    people.set([a, b, c], i * 3);
  }
  const prism = new THREE.CylinderGeometry(radius / 1000 * 0.9, radius / 1000 * 0.9, 1, 6, 1).toNonIndexed();
  prism.computeVertexNormals();
  prism.translate(0, 0.5, 0);
  const columns = new THREE.InstancedBufferGeometry();
  columns.setAttribute("position", prism.getAttribute("position"));
  columns.setAttribute("normal", prism.getAttribute("normal"));
  columns.setAttribute("offset", new THREE.InstancedBufferAttribute(offset, 3));
  columns.setAttribute("people", new THREE.InstancedBufferAttribute(people, 3));
  columns.instanceCount = count;
  const columnMesh = new THREE.Mesh(columns, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: [
      "attribute vec3 offset, people; uniform vec3 uYear; uniform float uRise, uScale; varying vec3 vColor;",
      "void main() {",
      "  float n = dot(people, uYear); float h = n * uScale * uRise;",
      "  float t = clamp(sqrt(n / 1600.0), 0.0, 1.0);",
      "  vec3 tint = t < 0.5 ? mix(vec3(0.10, 0.33, 0.47), vec3(0.36, 0.74, 0.80), t * 2.0) : mix(vec3(0.36, 0.74, 0.80), vec3(0.98, 0.98, 0.90), t * 2.0 - 1.0);",
      "  float light = 0.50 + 0.50 * clamp(dot(normal, normalize(vec3(-0.62, 0.70, 0.30))), 0.0, 1.0);",
      "  vColor = tint * light * (0.72 + 0.28 * position.y) + normal.y * 0.06;",
      "  vec3 p = offset + vec3(position.x, position.y * h - 0.02, position.z) * vec3(step(0.004, h), 1.0, step(0.004, h));",
      "  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);",
      "}"
    ].join("\n"),
    fragmentShader: "varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.0); }"
  }));
  columnMesh.frustumCulled = false;
  world.add(columnMesh);

  const named = ["Salt Lake City", "West Valley City", "Sandy", "West Jordan", "South Jordan", "Herriman", "Draper", "Magna City", "Millcreek", "Bluffdale"];
  const tags = scene.cities.filter((city) => named.includes(city[0])).map(([name, x, y]) => {
    const element = document.createElement("span");
    element.textContent = name === "Magna City" ? "Magna" : name;
    labels.append(element);
    return { element, point: new THREE.Vector3(x / 1000 - width / 2, groundAt(x, y) + 1.4, y / 1000 - depth / 2) };
  });

  const state = { cam: new THREE.Vector3(...VIEWS.intro.cam), at: new THREE.Vector3(...VIEWS.intro.at), names: 0 };
  let target = VIEWS.intro;
  let exploring = false;
  let visible = true;
  let frame = 0;
  let last = 0;

  const controls = new OrbitControls(camera, canvas);
  controls.enabled = false;
  controls.maxPolarAngle = 1.45;
  controls.minDistance = 6;
  controls.maxDistance = 95;
  controls.addEventListener("change", () => request());

  const fit = () => Math.max(1, 1.28 / camera.aspect);
  const near = (a, b) => Math.abs(a - b) < 0.0008;

  function tick(now) {
    frame = 0;
    const seconds = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const ease = reducedMotion ? 1 : 1 - Math.exp(-seconds * 2.6);
    let moving = false;
    const move = (from, to) => {
      const next = near(from, to) ? to : from + (to - from) * ease;
      if (next !== to) moving = true;
      return next;
    };
    if (!exploring) {
      const spread = fit();
      ["x", "y", "z"].forEach((axis, i) => {
        state.at[axis] = move(state.at[axis], target.at[i]);
        state.cam[axis] = move(state.cam[axis], target.at[i] + (target.cam[i] - target.at[i]) * spread);
      });
      camera.position.copy(state.cam);
      camera.lookAt(state.at);
      controls.target.copy(state.at);
    }
    uniforms.uYear.value.set(...target.year.map((v, i) => move(uniforms.uYear.value.getComponent(i), v)));
    uniforms.uLines.value.set(...target.lines.map((v, i) => move(uniforms.uLines.value.getComponent(i), v)));
    uniforms.uLand.value = move(uniforms.uLand.value, target.land);
    uniforms.uRise.value = move(uniforms.uRise.value, target.rise);
    state.names = move(state.names, target.names);
    columnMesh.visible = uniforms.uRise.value > 0.002;
    renderer.render(world, camera);
    labels.style.opacity = state.names.toFixed(2);
    if (state.names > 0.01) {
      const rect = { w: canvas.clientWidth, h: canvas.clientHeight };
      for (const tag of tags) {
        const p = tag.point.clone().project(camera);
        const off = p.z > 1 || (!exploring && rect.w > 820 && p.x < -0.22) || Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
        tag.element.style.visibility = off ? "hidden" : "visible";
        tag.element.style.transform = "translate(-50%, -100%) translate(" + ((p.x + 1) / 2 * rect.w).toFixed(1) + "px, " + ((1 - p.y) / 2 * rect.h).toFixed(1) + "px)";
      }
    }
    if (moving) request();
  }
  function request() {
    if (!frame && visible) frame = requestAnimationFrame(tick);
  }
  // The story text is on the left of a wide screen, so the map moves to the right.
  function place() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 820 && !exploring) camera.setViewOffset(w, h, -0.13 * w, 0, w, h);
    else if (!exploring) camera.setViewOffset(w, h, 0, 0.17 * h, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    place();
    request();
  }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    request();
  }).observe(canvas);
  resize();

  return {
    show(name) {
      if (exploring) return;
      target = VIEWS[name] ?? VIEWS.intro;
      request();
    },
    explore(on) {
      exploring = on;
      controls.enabled = on;
      place();
      if (on) target = { ...target, names: 1 };
      else {
        state.cam.copy(camera.position);
        state.at.copy(controls.target);
      }
      request();
    },
    set(values) {
      target = { ...target, ...values };
      request();
    },
    render() {
      tick(performance.now());
    }
  };
}
