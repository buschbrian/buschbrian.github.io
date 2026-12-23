import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as glsl from "./shaders.js";
import { sculpture, shadowMap } from "./solid.js";
import { terrain } from "./terrain.js";

const { DATUM, RELIEF, ZERO } = glsl;
const WIDE = 1134; // camera distance in km when dist is 1
const RAISE = 170; // how far the block lifts in the Weight view, in km
const SAG = .8; // km drawn for each meter of sag, so the sag is stretched 800 times
const HEIGHT = 378; // height of 35,000 years in the time solid, in km

// Names for the land around the model. x runs east and z south, in km from the middle of the basin.
const LAND = [
  ["Uinta Mountains", 206.8, -66.1, "range"], ["Snake River Plain", -126.3, -317.6, "range"],
  ["Great Salt Lake Desert", -84.3, -61.5, "range near"], ["Sevier Desert", 0.1, 94.5, "range near"],
  ["Deep Creek Range", -98.3, 36.1, "range near"], ["House Range", -51.7, 105.4, "range near"],
  ["Newfoundland Mountains", -51.9, -107.9, "range near"], ["Bear Lake", 117.7, -200.8, "water near"],
  ["Utah", 125.3, 110.1, "state"], ["Nevada", -266.4, -49.1, "state"],
  ["Idaho", -68.5, -394.5, "state"], ["Wyoming", 292.8, -239.1, "state"]
];
const CLOSE = ["Millcreek", "Oquirrh Mountains", "Antelope Island", "Wasatch Range", "Utah Lake"];
const RANGES = ["Oquirrh Mountains", "Wasatch Range"];

function data2d(array, cols, rows, format, type) {
  const texture = new THREE.DataTexture(array, cols, rows, format, type);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

// Half floats take two bytes each and every graphics card can blend between them. A full float has
// 8 bits for its scale and 23 for its digits. A half float has 5 and 10. So shift the bits down,
// correct the scale, and round. Reading the bits as whole numbers is quick for millions of cells.
function halves(floats) {
  const bits = new Uint32Array(floats.buffer), out = new Uint16Array(floats.length);
  for (let i = 0; i < out.length; i++) {
    const size = bits[i] & 0x7fffffff;
    out[i] = bits[i] >>> 16 & 0x8000 | (size < 0x38800000 ? 0 : size > 0x477fe000 ? 0x7bff : size + 0x1000 - 0x38000000 >>> 13);
  }
  return out;
}

// Five smaller copies go with each grid, each one half as wide as the last. When the camera is
// far away, one pixel covers many cells. Reading a smaller copy gives their average, where the
// full grid would give one cell picked at random and a ragged, flickering shore.
function heights(values, cols, rows, meters, lowest = false) {
  let from = new Float32Array(values.length), w = cols, h = rows;
  for (let i = 0; i < values.length; i++) from[i] = meters(values[i]);
  const mipmaps = [];
  for (let level = 0; level < 6; level++) {
    mipmaps.push({ data: halves(from), width: w, height: h });
    const nw = w >> 1, nh = h >> 1, next = new Float32Array(nw * nh);
    for (let r = 0, i = 0; r < nh; r++) {
      for (let c = 0; c < nw; c++, i++) {
        const o = 2 * r * w + 2 * c, a = from[o], b = from[o + 1], d = from[o + w], e = from[o + w + 1];
        next[i] = lowest ? Math.min(a, b, d, e) : (a + b + d + e) / 4;
      }
    }
    [from, w, h] = [next, nw, nh];
  }
  const texture = data2d(mipmaps[0].data, cols, rows, THREE.RedFormat, THREE.HalfFloatType);
  texture.mipmaps = mipmaps;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

// For each cell, find the flat lake plane whose shoreline would pass through it. The land has
// risen by a different amount at each place and lake level, so this undoes the uplift.
// One texture then holds every shoreline of the last 35,000 years.
function lakePlanes({ info, dem, uplift, connection }) {
  const { cols, rows, nx, ny, levels } = info;
  const size = nx * ny, last = levels.length - 1;
  const plane = new Float32Array(dem.length), join = new Float32Array(dem.length);
  const slot = []; // the pair of model levels around each whole meter
  for (let h = levels[0], k = 0; h <= levels[last] + 1; h++) {
    while (k < last - 1 && levels[k + 1] < h) k++;
    slot.push(k);
  }
  for (let r = 0, i = 0; r < rows; r++) {
    const y = r * (ny - 1) / (rows - 1), v = Math.min(ny - 2, Math.floor(y)), fy = y - v;
    let guess = 0;
    for (let c = 0; c < cols; c++, i++) {
      const h = dem[i] / 10;
      const x = c * (nx - 1) / (cols - 1), u = Math.min(nx - 2, Math.floor(x)), fx = x - u;
      const at = v * nx + u;
      const rise = k => {
        const o = k * size + at;
        const a = uplift[o] + fx * (uplift[o + 1] - uplift[o]);
        const b = uplift[o + nx] + fx * (uplift[o + nx + 1] - uplift[o + nx]);
        return a + fy * (b - a);
      };
      if (h > 1700) plane[i] = h - 60;
      else {
        // Guess the uplift, look it up again at that level, and repeat. The guess starts from
        // the neighbor, so three rounds settle to a few centimeters.
        for (let round = 0; round < 3; round++) {
          const H = Math.min(levels[last], Math.max(levels[0], h - guess));
          const k = slot[Math.floor(H - levels[0])];
          const t = Math.min(1, Math.max(0, (H - levels[k]) / (levels[k + 1] - levels[k])));
          guess = rise(k) * (1 - t) + rise(k + 1) * t;
        }
        plane[i] = h - guess;
      }
      join[i] = connection[i] || 3000;
    }
  }
  // A shoreline runs between a wet cell and a dry one, so let water reach one cell further.
  const across = join.slice();
  for (let i = 1; i < join.length - 1; i++) across[i] = Math.min(join[i - 1], join[i], join[i + 1]);
  for (let i = cols; i < join.length - cols; i++) join[i] = Math.min(across[i - cols], across[i], across[i + cols]);
  return { plane, join };
}

export function map(root, data, inspect, interrupt) {
  const { info, dem, west, uplift, connection } = data;
  const { cols, rows, cell, nx, ny, levels } = info;
  const canvas = root.querySelector("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(.55), 1, 1, 6000);
  const scene = new THREE.Scene();
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 9;
  controls.maxDistance = 2200;
  controls.maxPolarAngle = Math.PI * .47;
  controls.maxTargetRadius = 420;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.zoomSpeed = .8;

  // Where each grid sits in the scene: x and z of its northwest corner, then its width and height.
  const originX = info.west + cols * cell / 2, originY = info.north - rows * cell / 2;
  const place = ([w, h, x, y, step]) => [x - originX, originY - y, w * step, h * step];
  const { route } = data;
  info.frames = {
    west: place(info.region), ring: place(info.ring),
    route: [route.left * .09 - cols * cell / 2, route.top * .09 - rows * cell / 2, route.cols * .09, route.rows * .09]
  };

  const { plane, join } = lakePlanes(data);
  const rise3d = new THREE.Data3DTexture(halves(uplift), nx, ny, levels.length);
  Object.assign(rise3d, { format: THREE.RedFormat, type: THREE.HalfFloatType, needsUpdate: true,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1 });
  const gray = value => data2d(new Uint8Array([value]), 1, 1, THREE.RedFormat);
  const stages = [24500, 18200, 15000, 11600].map(age => [age, data.at(age)[1]]);
  const uniforms = {
    uGround: { value: heights(dem, cols, rows, h => h / 10 - ZERO) },
    uWest: { value: heights(west, info.region[0], info.region[1], h => h * 2) },
    uPlane: { value: heights(plane, cols, rows, h => h - ZERO) },
    uJoin: { value: heights(join, cols, rows, h => h - ZERO, true) },
    uUplift: { value: rise3d },
    uDetail: { value: gray(128) }, uLightBasin: { value: gray(153) }, uLightRing: { value: gray(153) }, uLightWest: { value: gray(153) },
    uRoute: { value: Object.assign(data2d(data.routeGrid, route.cols, route.rows, THREE.RGFormat), { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }) },
    uLevel: { value: 1553.42 }, uStage: { value: 1 }, uPeak: { value: 1553.42 },
    uRise: { value: 0 }, uRaise: { value: 0 }, uCrop: { value: 0 }, uSag: { value: SAG }, uBow: { value: 0 },
    uSpill: { value: -1 }, uTime: { value: 0 }, uLines: { value: 1 }, uToday: { value: .5 },
    uOld: { value: stages.map(([, H]) => H) }, uSeen: { value: [0, 0, 0, 0] },
    uHaze: { value: 405 }, uView: { value: new THREE.Vector2() }, uShadow: { value: gray(0) }, uShadowOn: { value: 0 },
    history: { value: null }, threshold: { value: null }, sizeKm: { value: [cols * cell, rows * cell] },
    timeHeight: { value: HEIGHT }, cut: { value: 1 }, stride: { value: .66 }, section: { value: false }, slice: { value: 0 }
  };
  const shader = (vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, ...extra });

  const land = terrain(shader(glsl.landVertex(info), glsl.landFragment(info)), info.frames.west);
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shader(glsl.skyVertex, glsl.skyFragment, {
    uniforms: Object.assign(Object.create(null), uniforms, { uUnproject: { value: camera.projectionMatrixInverse } }), depthTest: false, depthWrite: false }));
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  const crust = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 160, 270), shader(glsl.crustVertex(info), glsl.crustFragment(info), { side: THREE.DoubleSide }));
  crust.frustumCulled = false;
  const rim = new THREE.Mesh(edges(420), shader(glsl.rimVertex(info), glsl.rimFragment, { side: THREE.DoubleSide }));
  rim.frustumCulled = false;
  // The depth pole is drawn twice: solid above the water, and faint through the water.
  const pole = new THREE.Group();
  const shape = new THREE.CylinderGeometry(1, 1, 1, 18, 1).translate(0, .5, 0);
  const poleUniforms = Object.assign(Object.create(null), uniforms, { uTop: { value: 1 }, uNow: { value: 0 } });
  const solidPole = new THREE.ShaderMaterial({ uniforms: poleUniforms, vertexShader: glsl.poleVertex, fragmentShader: glsl.poleFragment });
  const faintPole = new THREE.ShaderMaterial({ uniforms: poleUniforms, vertexShader: glsl.poleVertex, depthTest: false, depthWrite: false,
    transparent: true, fragmentShader: glsl.poleFragment.replace("develop(color), 1.", "develop(color), .42") });
  pole.add(new THREE.Mesh(shape, faintPole), new THREE.Mesh(shape, solidPole));
  pole.visible = false;
  for (const mesh of pole.children) mesh.renderOrder = 2;
  scene.add(sky, land, crust, rim, pole);
  let solid, updateShadow;

  function edges(steps) {
    const at = [], index = [];
    for (let i = 0; i <= steps * 4; i++) {
      const side = Math.floor(i / steps) % 4, t = i % steps / steps;
      const [x, y] = [[t, 0], [1, t], [1 - t, 1], [0, 1 - t]][side];
      at.push(x, y, 1, x, y, 0);
      if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("aSide", new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    geometry.setIndex(index);
    return geometry;
  }

  // Pictures of light. The small ones come first, so the map appears before the sharp ones arrive.
  async function picture(name, into, mips = true) {
    const response = await fetch(new URL("./data/" + name + ".webp", import.meta.url));
    if (!response.ok) throw Error(name);
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const texture = new THREE.Texture(bitmap);
    Object.assign(texture, { format: THREE.RedFormat, flipY: false, generateMipmaps: mips, unpackAlignment: 1, needsUpdate: true,
      minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, anisotropy: mips ? 8 : 1 });
    texture.onUpdate = () => bitmap.close();
    renderer.initTexture(texture);
    uniforms[into].value.dispose();
    uniforms[into].value = texture;
    draw();
  }
  const ready = Promise.all([picture("light-basin-small", "uLightBasin"), picture("light-ring", "uLightRing"), picture("light-west", "uLightWest")]);
  let sharp = false;
  function sharpen() {
    if (sharp || renderer.capabilities.maxTextureSize < 8192) return;
    sharp = true;
    // One after the other, so each upload is a short pause and not a long one.
    picture("light-basin", "uLightBasin").then(() => picture("detail", "uDetail", false)).then(prepare).catch(() => { sharp = false; });
  }
  // Deep Time needs a long shader, which takes about a second to compile. Do that in the
  // background once the map is up, so the view opens without a pause.
  function sculpt() {
    solid = sculpture(data, uniforms);
    updateShadow = shadowMap(renderer, uniforms);
    solid.visible = false;
    scene.add(solid);
  }
  async function prepare() {
    data.sample(1400);
    if (solid) return;
    sculpt();
    renderer.initTexture(uniforms.threshold.value);
    await Promise.all([renderer.compileAsync(solid, camera, scene), updateShadow.ready()]);
  }

  const labels = root.querySelector(".labels");
  const pin = root.querySelector("#pin");
  const rails = root.querySelector("#rail");
  function label(name, x, z, kind) {
    const element = document.createElement("span");
    element.textContent = name;
    element.className = "place " + kind;
    labels.append(element);
    return { element, name, x, z, kind };
  }
  const cellX = x => (x - (cols - 1) / 2) * cell, cellZ = y => ((rows - 1) / 2 - y) * cell;
  const points = Object.entries(info.sites).map(([name, [x, y]]) => label(name, cellX(x), cellZ(y),
    name === "Red Rock Pass" ? "pass" : name === "Great Salt Lake" || name === "Utah Lake" ? "water" : RANGES.includes(name) ? "range" : "town"));
  for (const [name, x, z, kind] of LAND) points.push(label(name, x, z, kind));
  const sagLabel = label("", 0, 0, "note"), highLabel = label("", 0, 0, "note"), lowLabel = label("", 0, 0, "note");

  let width, height, flat = false, selected, age, moving = false, years0;
  let updating = false, settle = 0, manual = false, queued = 0, awake = 0, last = 0, pace = 1, slow = 0, inset = 0;
  const target = new THREE.Vector3(), projection = new THREE.Vector3(), size = new THREE.Vector2();
  const ray = new THREE.Raycaster();

  function indexAt(x, z) {
    const c = Math.round(x / cell + (cols - 1) / 2), r = Math.round(z / cell + (rows - 1) / 2);
    return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
  }
  function groundAt(x, z) {
    const i = indexAt(x, z);
    if (i >= 0) return dem[i] / 10;
    const [left, top, w, h] = info.frames.west;
    const c = Math.floor((x - left) / w * info.region[0]), r = Math.floor((z - top) / h * info.region[1]);
    return c < 0 || r < 0 || c >= info.region[0] || r >= info.region[1] ? DATUM : west[r * info.region[0] + c] * 2;
  }
  function liftAt(x, z) {
    const c = Math.round((x / (cols * cell) + .5) * (nx - 1)), r = Math.round((z / (rows * cell) + .5) * (ny - 1));
    if (c < 0 || r < 0 || c >= nx || r >= ny) return 0;
    const at = uniforms.uStage.value * levels.length - .5, k = Math.min(levels.length - 2, Math.max(0, Math.floor(at)));
    const o = r * nx + c, t = Math.min(1, Math.max(0, at - k));
    return uplift[k * nx * ny + o] * (1 - t) + uplift[(k + 1) * nx * ny + o] * t;
  }
  function topAt(x, z) {
    const i = indexAt(x, z), h = groundAt(x, z);
    const wet = i >= 0 && connection[i] && connection[i] <= uniforms.uLevel.value;
    return wet ? Math.max(h, uniforms.uLevel.value + liftAt(x, z)) : h;
  }
  function screen(x, y, z) {
    projection.set(x, y, z).project(camera);
    return [(projection.x + 1) * width / 2, (1 - projection.y) * height / 2, projection.z];
  }
  const onLand = (x, z) => screen(x, (topAt(x, z) - DATUM) * RELIEF + uniforms.uRaise.value, z);

  const markers = [18200, 15000, 11600].map((years, i) => {
    const outline = [];
    const H = data.at(years)[1];
    for (let y = 0; y < rows; y += 8) {
      let first = -1, end = -1;
      for (let x = 0; x < cols; x += 8) {
        const value = connection[(rows - 1 - y) * cols + x];
        if (value && value <= H) {
          if (first === -1) first = x;
          end = x;
        }
      }
      if (first !== -1) outline.push([first, y], [end, y]);
    }
    return { years, outline, node: root.querySelectorAll(".terrace")[i] };
  });

  // The two ends of the bowed Bonneville shoreline: where it stands lowest and highest today.
  function bow() {
    if (years0) return years0;
    const H = stages[1][1], k = (levels.length - 1) * nx * ny;
    let low, high;
    for (let i = 0; i < plane.length; i += 1) {
      if (join[i] > H || Math.abs(plane[i] - H) > .8) continue;
      const c = i % cols, r = Math.floor(i / cols);
      const up = uplift[k + Math.round(r * (ny - 1) / (rows - 1)) * nx + Math.round(c * (nx - 1) / (cols - 1))];
      const at = { x: (c - (cols - 1) / 2) * cell, z: (r - (rows - 1) / 2) * cell, up };
      if (!low || up < low.up) low = at;
      if (!high || up > high.up) high = at;
    }
    return years0 = { low, high, H };
  }
  function note(point, text, x, y) {
    point.element.style.visibility = text ? "visible" : "hidden";
    if (!text) return;
    point.element.textContent = text;
    point.element.style.left = x + "px";
    point.element.style.top = y + "px";
  }

  function annotate() {
    const deep = uniforms.uRise.value > .01, lifted = uniforms.uCrop.value > .5;
    const flowing = uniforms.uSpill.value >= 0;
    const boxes = [];
    labels.hidden = deep;
    rails.hidden = !deep;
    rails.style.setProperty("--cut", (100 - uniforms.cut.value * 100) + "%");
    for (const { years, outline, node } of markers) {
      node.hidden = !deep || years < age || uniforms.uRise.value < .88 || uniforms.section.value || width < 480;
      if (node.hidden) continue;
      const dy = uniforms.timeHeight.value * (35000 - years) / 35076;
      let left = 0, top = 0;
      for (const [x, y] of outline) {
        const wx = cellX(x), wz = cellZ(y);
        const p = screen(wx, (groundAt(wx, wz) - DATUM) * RELIEF + dy, wz);
        if (p[0] > left) [left, top] = p;
      }
      top += years === 18200 ? 13 : years === 11600 ? -14 : 0;
      node.hidden = left > width - 185 || top < 60 || top > height - 40;
      node.style.left = left + "px";
      node.style.top = top + "px";
    }
    pin.hidden = !selected || deep;
    if (!pin.hidden) {
      const x = cellX(selected.x), z = cellZ(selected.y), ground = groundAt(x, z);
      const tall = selected.maximum > 1 && !lifted;
      const [left, top] = screen(x, (ground + (tall ? selected.maximum : 0) - DATUM) * RELIEF + uniforms.uRaise.value, z);
      pin.classList.toggle("tall", tall);
      pin.style.left = left + "px";
      pin.style.top = top + "px";
    }
    const off = root.classList.contains("unlabeled");
    // In the Weight view, say how deep the sag is and how far apart the old shoreline now stands.
    const pressed = lifted && !off && uniforms.uCrop.value > .95;
    if (pressed) {
      let best = 0, at = 0;
      const stage = uniforms.uStage.value * levels.length - .5, k = Math.min(levels.length - 2, Math.max(0, Math.floor(stage))), t = Math.max(0, stage - k);
      for (let i = 0; i < nx * ny; i++) {
        const v = uplift[k * nx * ny + i] * (1 - t) + uplift[(k + 1) * nx * ny + i] * t;
        if (v > best) [best, at] = [v, i];
      }
      const x = (at % nx / (nx - 1) - .5) * cols * cell, z = (Math.floor(at / nx) / (ny - 1) - .5) * rows * cell;
      const p = screen(x, -9 - best * SAG, z);
      note(sagLabel, best >= 1 ? "Ground pressed down " + Math.round(best) + " m" : "", p[0], p[1]);
      const { low, high, H } = bow(), seen = uniforms.uSeen.value[1] > 0;
      for (const [point, where] of [[lowLabel, low], [highLabel, high]]) {
        const q = onLand(where.x, where.z);
        note(point, seen ? "Modeled shoreline, " + Math.round(H + where.up).toLocaleString("en-US") + " m today" : "", q[0], q[1]);
      }
    } else for (const point of [sagLabel, highLabel, lowLabel]) note(point, "");
    if (!deep && !off) {
      const away = camera.position.distanceTo(controls.target), close = away < 520;
      for (const point of points) {
        const { x, z, name, element, kind } = point;
        const outside = indexAt(x, z) < 0;
        let skip = (outside && lifted) || (kind === "state" && (away < 420 || flat && away < 900)) || (kind.includes("near") && !close) ||
          (name in route.sites && !flowing && away > 330) || (!close && CLOSE.includes(name)) || (lifted && kind !== "town" && kind !== "pass");
        if (!skip) {
          const [left, top, depth] = onLand(x, z);
          const w = element.offsetWidth, middle = !["town", "pass"].includes(kind);
          const flip = !middle && (left + w > width - 8 || (x < -60 && left - w > inset));
          const a = middle ? left - w / 2 : flip ? left - w : left;
          skip = depth > 1 || a < inset + 4 || a + w > width - 4 || top < 66 || top > height - 20 ||
            (top < 126 && a + w > width - 250) || boxes.some(b => Math.abs(top - b.top) < 19 && a - 6 < b.end && a + w + 6 > b.a);
          if (!skip) {
            element.classList.toggle("flip", flip);
            element.style.left = left + "px";
            element.style.top = top + "px";
            boxes.push({ top, a, end: a + w });
          }
        }
        element.style.visibility = skip ? "hidden" : "visible";
      }
    } else for (const { element } of points) element.style.visibility = "hidden";
    root.querySelector(".north svg").style.transform = "rotate(" + controls.getAzimuthalAngle() + "rad)";
  }

  function draw() {
    if (!width || age === undefined) return;
    const deep = uniforms.uRise.value > .01;
    if (deep && !solid) sculpt();
    if (solid) {
      solid.visible = deep && uniforms.cut.value > 0;
      const h = uniforms.timeHeight.value * uniforms.cut.value;
      solid.scale.y = h + 4;
      solid.position.y = h / 2 + 1;
    }
    uniforms.uShadowOn.value = solid?.visible ? THREE.MathUtils.smoothstep(uniforms.uRise.value, .01, .3) : 0;
    const away = camera.position.distanceTo(controls.target);
    crust.visible = rim.visible = uniforms.uCrop.value > 0;
    uniforms.uHaze.value = away + 190;
    camera.near = Math.max(.3, away * .02);
    camera.far = 5200;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (pole.visible) {
      pole.scale.set(away * .003, 1, away * .003);
      pole.scale.y = Math.max(.001, selected.maximum * RELIEF);
    }
    const fast = moving || manual;
    const ratio = Math.min(devicePixelRatio, fast ? (deep ? .8 : 1.25 * pace) : 2);
    renderer.getDrawingBufferSize(size);
    if (size.x !== Math.floor(width * ratio) || size.y !== Math.floor(height * ratio)) {
      renderer.setSize(Math.floor(width * ratio), Math.floor(height * ratio), false);
    }
    renderer.getDrawingBufferSize(uniforms.uView.value);
    uniforms.stride.value = fast ? 1.65 : .63;
    if (solid?.visible) updateShadow(fast);
    land.choose(camera, uniforms.uRaise.value, fast ? 7 : 11);
    renderer.render(scene, camera);
    annotate();
    if (away < 330 || (width > 900 && !navigator.connection?.saveData)) sharpen();
  }

  // Draw when something changed, and keep the water moving for a while after that. A map that
  // nobody is touching goes quiet, so it does not drain a battery.
  function loop(now) {
    queued = 0;
    const gap = now - last;
    const idle = !moving && !manual;
    if (idle && gap < 30 && awake > now) { queued = requestAnimationFrame(loop); return; }
    last = now;
    if (gap < 200) {
      // On a slow graphics card, draw fewer pixels while the camera moves.
      if (!idle) pace = Math.min(1, Math.max(.55, pace * (gap > 30 ? .96 : gap < 19 ? 1.02 : 1)));
      else slow = gap > 70 ? slow + 1 : 0;
      uniforms.uTime.value += Math.min(gap, 60) / 1000;
    }
    draw();
    if (slow > 4) awake = 0;
    if (awake > now && !reduced.matches && uniforms.uRise.value < .01 && !document.hidden) queued = requestAnimationFrame(loop);
  }
  function render() {
    if (updating) return;
    awake = performance.now() + 20000;
    if (!queued) queued = requestAnimationFrame(loop);
  }
  function fit() {
    return Math.max(1, (.86 + uniforms.uRise.value * .18 + uniforms.uCrop.value * .16) / (camera.aspect * (1 - inset / Math.max(width, 1))));
  }
  function resize() {
    const previous = age === undefined ? 1 : fit();
    width = root.clientWidth;
    height = root.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    // The story card covers the left side, so aim the camera at the middle of what is left.
    const card = root.parentElement.querySelector(".intro");
    inset = getComputedStyle(card).position === "absolute" ? card.offsetLeft + card.offsetWidth : 0;
    if (inset) camera.setViewOffset(width, height, -inset / 2, 0, width, height);
    else camera.clearViewOffset();
    if (age !== undefined) camera.position.sub(controls.target).multiplyScalar(fit() / previous).add(controls.target);
    camera.updateProjectionMatrix();
    render();
  }
  function pose({ yaw, pitch, dist, dx, dy, lift, raise }) {
    uniforms.uRise.value = lift;
    uniforms.uCrop.value = raise;
    uniforms.uBow.value = raise;
    uniforms.uRaise.value = raise * RAISE;
    uniforms.timeHeight.value = Math.max(.01, lift * HEIGHT);
    const az = (180 - yaw) * Math.PI / 180;
    const angle = pitch * Math.PI / 180;
    controls.target.set(dx * cell, 1.2 + lift * HEIGHT * .42 + raise * RAISE * .36, -dy * cell);
    camera.position.set(Math.sin(az) * Math.cos(angle), Math.sin(angle), Math.cos(az) * Math.cos(angle));
    camera.position.multiplyScalar(WIDE * dist * fit()).add(controls.target);
    updating = true;
    controls.update();
    updating = false;
  }
  function mode(plan) {
    flat = plan;
    controls.enableRotate = !flat;
    controls.mouseButtons.LEFT = flat ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.touches.ONE = flat ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  }
  function currentPose() {
    return { yaw: 180 - controls.getAzimuthalAngle() * 180 / Math.PI, pitch: 90 - controls.getPolarAngle() * 180 / Math.PI,
      dist: camera.position.distanceTo(controls.target) / WIDE / fit(),
      dx: controls.target.x / cell, dy: -controls.target.z / cell, lift: uniforms.uRise.value, raise: uniforms.uCrop.value };
  }
  function zoom(by) {
    interrupt();
    camera.position.sub(controls.target).multiplyScalar(1 / by).add(controls.target);
    controls.update();
    render();
  }
  // Walk along the line of sight until it goes below the land or the water.
  function pick(clientX, clientY) {
    if (uniforms.uRise.value > .01 || uniforms.uCrop.value > .01) return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera({ x: 2 * (clientX - rect.left) / width - 1, y: 1 - 2 * (clientY - rect.top) / height }, camera);
    const { origin, direction } = ray.ray;
    if (direction.y >= 0) return;
    const limit = (-5 - origin.y) / direction.y;
    for (let t = Math.max(0, (13 - origin.y) / direction.y); t <= limit; t += cell / 3) {
      ray.ray.at(t, target);
      const i = indexAt(target.x, target.z);
      if (i < 0) continue;
      if (target.y <= (topAt(target.x, target.z) - DATUM) * RELIEF) {
        inspect(i % cols, rows - 1 - Math.floor(i / cols));
        return;
      }
    }
  }
  let down;
  canvas.addEventListener("pointerdown", e => {
    down = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null;
  });
  canvas.addEventListener("pointerup", e => {
    if (down && Math.hypot(down[0] - e.clientX, down[1] - e.clientY) < 4) pick(e.clientX, e.clientY);
    down = null;
  });
  canvas.addEventListener("keydown", event => {
    const key = event.key;
    if (!["+", "=", "-", "Home", "Enter"].includes(key) && !key.startsWith("Arrow")) return;
    event.preventDefault();
    interrupt();
    if (key === "+" || key === "=") zoom(1.25);
    else if (key === "-") zoom(.8);
    else if (key === "Home") root.querySelector("#reset").click();
    else if (key === "Enter") {
      const [x, y] = screen(...controls.target.toArray());
      const rect = canvas.getBoundingClientRect();
      pick(rect.left + x, rect.top + y);
    } else if (flat || event.shiftKey) {
      const offset = new THREE.Vector3(key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0,
        0, key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0);
      offset.multiplyScalar(camera.position.distanceTo(controls.target) / 38).applyAxisAngle(camera.up, controls.getAzimuthalAngle());
      controls.target.add(offset);
      camera.position.add(offset);
      controls.update();
    } else {
      const v = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      v.theta += key === "ArrowLeft" ? -.12 : key === "ArrowRight" ? .12 : 0;
      v.phi = Math.max(.01, v.phi + (key === "ArrowUp" ? -.1 : key === "ArrowDown" ? .1 : 0));
      camera.position.setFromSpherical(v).add(controls.target);
      controls.update();
    }
    render();
  });
  controls.addEventListener("start", () => { interrupt(); manual = true; clearTimeout(settle); });
  controls.addEventListener("end", () => {
    clearTimeout(settle);
    settle = setTimeout(() => { manual = false; render(); }, 160);
  });
  controls.addEventListener("change", render);
  new ResizeObserver(resize).observe(root);
  resize();

  // The highest lake so far at each step of time, for the pale ground it leaves behind.
  const peaks = [];
  for (let i = 0; i <= 700; i++) peaks.push(Math.max(peaks.at(-1) ?? 0, data.at(35000 - 35076 * i / 700)[1]));

  return {
    mode, zoom, currentPose, ready, draw, uniforms,
    finish() { moving = false; render(); },
    select(point) {
      selected = point;
      pole.visible = Boolean(point && point.maximum > 1);
      if (pole.visible) {
        const x = cellX(point.x), z = cellZ(point.y);
        pole.position.set(x, (groundAt(x, z) - DATUM) * RELIEF, z);
        poleUniforms.uTop.value = point.maximum;
      }
      render();
    },
    lines(on) {
      uniforms.uLines.value = on ? 1 : 0;
      uniforms.uToday.value = on ? .5 : 0;
      render();
    },
    cut(on, row) {
      uniforms.section.value = on;
      uniforms.slice.value = cellZ(row);
      render();
    },
    update(s, years, shot, fast = false, spill = -1) {
      moving = fast;
      age = years;
      uniforms.cut.value = (35000 - years) / 35076;
      uniforms.uLevel.value = s.H;
      uniforms.uStage.value = (s.lo + s.t + .5) / levels.length;
      uniforms.uPeak.value = Math.max(s.H, peaks[Math.floor(Math.max(0, uniforms.cut.value) * 700)]);
      uniforms.uSeen.value = stages.map(([left]) => years < left ? 1 : 0);
      if (shot) pose(shot);
      uniforms.uSpill.value = uniforms.uRise.value <= .01 && uniforms.uCrop.value <= .01 ? spill : -1;
      if (selected) poleUniforms.uNow.value = selected.depth(s.H);
      render();
    },
    info: () => ({ squares: land.geometry.instanceCount, ratio: renderer.getPixelRatio(), size: size.toArray(), sharp, pace })
  };
}
