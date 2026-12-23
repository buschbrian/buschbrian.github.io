import * as THREE from "three";
import { unpack, readStarts, readBurns, readStrikes, seasonOf, WIDE, DEEP } from "./model.js";
import { FULL, brightFragment, shrinkFragment, growFragment } from "../moab-exposure/shaders.js";
import * as GL from "./shaders.js";

// The large files are in the site's Cloudflare R2 bucket. On a local server, add ?local to use the copies in local/web/.
const VERSION = "v1";
const BUCKET = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("local")
  ? "/projects/wildfire-starts/local/web/" : `https://pub-e65a81073d974c6a9353c7b1c332b5e9.r2.dev/wildfire-starts/${VERSION}/`;
const HERE = "/projects/wildfire-starts/data/";
const FAILED = "A scene file did not load. Check the connection and try again.";
const { min, max, floor, hypot, exp } = Math;
export const UP = 4, TALL = 300, DECK = 17;
const X = (u) => (u / 65535 - 0.5) * WIDE, Z = (v) => (v / 65535 - 0.5) * DEEP;

async function get(url, type) {
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) throw new Error(FAILED);
  return r[type]();
}
const unzip = async (url) => new Uint8Array(await new Response((await get(url, "blob")).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer().catch(() => { throw new Error(FAILED); }));
const picture = (url) => new Promise((done, fail) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => fail(new Error(FAILED));
  img.crossOrigin = "anonymous"; // the graphics card may not read a picture from another address without this
  img.src = url;
});

export async function load(onStep) {
  let n = 0;
  const step = (p) => p.then((v) => { onStep(++n / 9); return v; });
  const [facts, starts, names, burned, burns, lines, heights, shade, color] = await Promise.all([
    step(get(HERE + "facts.json", "json")), step(unzip(HERE + "starts.gz")), step(get(HERE + "names.json", "json")), step(unzip(HERE + "burned.gz")), step(unzip(HERE + "burns.gz")), step(get(HERE + "lines.json", "json")),
    step(unzip(BUCKET + "heights.gz")), step(picture(BUCKET + "shade.webp")), step(picture(BUCKET + "color.webp")),
  ]);
  return { facts, names, lines, shade, color, burned, starts: readStarts(starts), burns: readBurns(burns, facts.burns.fires), heights: unpack(heights, facts.land.cols, facts.land.rows) };
}
let storm = null;
// The storm is 4 MB more, so it loads when someone first opens it.
export function loadStorm(facts) {
  storm ??= Promise.all([unzip(HERE + "strikes.gz"), unzip(BUCKET + "radar.gz")]).then(([strikes, air]) => {
    const { frames, cols, rows, levels_km } = facts.storm;
    if (air.length !== frames * cols * rows * levels_km.length) throw new Error("Incomplete scene file.");
    return { strikes: readStrikes(strikes), air };
  });
  storm.catch(() => { storm = null; }); // so a second press tries again
  return storm;
}

export function createScene(canvas, data) {
  const { facts, starts, burns, lines } = data, { cols, rows, low, unit } = facts.land;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
  if (!renderer.extensions.has("EXT_color_buffer_float") && !renderer.extensions.has("EXT_color_buffer_half_float")) throw new Error("This browser cannot draw the scene.");
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 1, 4000);
  const V = (value) => ({ value });

  const km = Float32Array.from(data.heights, (v) => (v * unit + low) / 1000);
  // Height of the drawn ground, with the stretch, at a place in the scene.
  function ground(x, z) {
    const c = min(cols - 1.001, max(0, (x / WIDE + 0.5) * cols - 0.5)), r = min(rows - 1.001, max(0, (z / DEEP + 0.5) * rows - 0.5)), i = floor(c), j = floor(r), a = c - i, b = r - j, k = j * cols + i;
    return UP * ((km[k] * (1 - a) + km[k + 1] * a) * (1 - b) + (km[k + cols] * (1 - a) + km[k + cols + 1] * a) * b);
  }
  const tex = (t, o = {}) => { Object.assign(t, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, flipY: false, ...o }); t.needsUpdate = true; return t; };
  const heights = tex(new THREE.DataTexture(Uint16Array.from(km, THREE.DataUtils.toHalfFloat), cols, rows, THREE.RedFormat, THREE.HalfFloatType), { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  const photo = (img, srgb) => tex(new THREE.Texture(img), { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
  const n4 = cols * rows, layers = new Uint16Array(n4 * 4);
  for (let k = 0; k < 4; k++) for (let i = 0, a = k * n4, b = 4 * n4 + k * n4; i < n4; i++) layers[i * 4 + k] = data.burned[a + i] << 8 | data.burned[b + i];
  const burned = new THREE.DataTexture(layers, cols, rows, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
  burned.internalFormat = "RGBA16UI";
  burned.needsUpdate = true;
  const path = (s) => { const p = []; for (let i = 0; i < s.length; i += 2) p.push([X(s[i]), Z(s[i + 1])]); return p; };

  // Utah and its lakes as soft masks.
  const paper = document.createElement("canvas");
  paper.width = WIDE * 2; paper.height = DEEP * 2;
  {
    const ink = paper.getContext("2d");
    ink.fillStyle = "#000";
    ink.fillRect(0, 0, paper.width, paper.height);
    ink.globalCompositeOperation = "lighter";
    ink.filter = "blur(1.2px)";
    for (const [set, color] of [[lines.state, "#f00"], [lines.shores, "#0f0"]]) {
      ink.fillStyle = color;
      ink.beginPath();
      for (const s of set) { path(s).forEach(([x, z], i) => ink[i ? "lineTo" : "moveTo"]((x + WIDE / 2) * 2, (z + DEEP / 2) * 2)); ink.closePath(); }
      ink.fill("evenodd");
    }
  }

  const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
  const dense = target(WIDE / 2, DEEP / 2), fresh = target(WIDE, DEEP);
  const U = {
    uH: V(heights), uUp: V(UP), uShade: V(photo(data.shade)), uColor: V(photo(data.color, true)), uMask: V(tex(new THREE.CanvasTexture(paper), { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true })),
    uDense: V(dense.texture), uFresh: V(fresh.texture), uBurned: V(burned), uBack: V(new THREE.Color(0.0035, 0.0048, 0.0105)),
    uNow: V(12054), uSpan: V(12054), uRise: V(0), uFold: V(0), uTall: V(TALL), uFlare: V(60), uCause: V(new THREE.Vector3(1, 1, 0)), uKeep: V(new THREE.Vector3()), uYears: V(33),
    uHeat: V(1), uScar: V(0), uCount: V(0), uSoot: V(1), uDaylight: V(0), uScale: V(1), uGlow: V(1), uFew: V(1), uStorm: V(0), uMinute: V(-1),
  };
  const mat = (vertexShader, fragmentShader, uniforms = {}, o = {}) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...U, ...uniforms }, ...o });
  const ADD = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthWrite: false };
  const put = (mesh, order) => { mesh.frustumCulled = false; mesh.renderOrder = order; scene.add(mesh); return mesh; };

  // The ground, in squares that divide near the camera. A skirt hides the seams between sizes.
  const SIDE = 32, ROOT = 48, MOST = 1400;
  const land = (() => {
    const p = [], index = [], id = (x, y) => y * (SIDE + 1) + x;
    for (let y = 0; y <= SIDE; y++) for (let x = 0; x <= SIDE; x++) p.push(x, y, 0);
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) index.push(id(x, y), id(x, y + 1), id(x + 1, y), id(x + 1, y), id(x, y + 1), id(x + 1, y + 1));
    for (const line of [(i) => [i, 0], (i) => [SIDE - i, SIDE], (i) => [0, SIDE - i], (i) => [SIDE, i]]) {
      const first = p.length / 3;
      for (let i = 0; i <= SIDE; i++) p.push(...line(i), 1);
      for (let i = 0; i < SIDE; i++) { const a = id(...line(i)), b = id(...line(i + 1)); index.push(a, b, first + i, first + i, b, first + i + 1); }
    }
    const g = new THREE.InstancedBufferGeometry(), nodes = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(index);
    nodes.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aNode", nodes);
    const mesh = put(new THREE.Mesh(g, mat(GL.landVertex, GL.landFragment, {}, { side: THREE.DoubleSide })), 0), m = new THREE.Matrix4(), frustum = new THREE.Frustum(), box = new THREE.Box3();
    mesh.choose = () => {
      frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const { x: cx, y: cy, z: cz } = camera.position;
      let count = 0;
      const visit = (x, z, size) => {
        box.min.set(x, 0, z);
        box.max.set(x + size, 17, z + size);
        if (!frustum.intersectsBox(box)) return;
        const dx = max(x - cx, 0, cx - x - size), dz = max(z - cz, 0, cz - z - size);
        if (size > 12 && hypot(dx, max(0, cy - 8), dz) < size * 4.2) { const h = size / 2; visit(x, z, h); visit(x + h, z, h); visit(x, z + h, h); visit(x + h, z + h, h); return; }
        if (count < MOST) nodes.array.set([x, z, size], 3 * count++);
      };
      for (let x = -WIDE / 2; x < WIDE / 2; x += ROOT) for (let z = -DEEP / 2; z < DEEP / 2; z += ROOT) visit(x, z, ROOT);
      nodes.needsUpdate = true;
      g.instanceCount = count;
    };
    return mesh;
  })();

  // The starts. One set of numbers feeds three drawings.
  const at = new Float32Array(starts.n * 3), about = new Float32Array(starts.n * 4);
  for (let i = 0; i < starts.n; i++) {
    const x = X(starts.u[i]), z = Z(starts.v[i]), m = starts.minute[i];
    at.set([x, ground(x, z), z], i * 3);
    about.set([starts.day[i] + (m === 65535 ? 0.5 : m / 1440), seasonOf(starts.day[i]), starts.logAcres(i), starts.cause[i]], i * 4);
  }
  const startShape = new THREE.BufferGeometry();
  startShape.setAttribute("position", new THREE.BufferAttribute(at, 3));
  startShape.setAttribute("aStart", new THREE.BufferAttribute(about, 4));
  put(new THREE.Points(startShape, mat(GL.startVertex, GL.startFragment, {}, ADD)), 6);
  const flatScene = new THREE.Scene(), flatPoints = new THREE.Points(startShape, mat(GL.flatVertex, GL.flatFragment, { uFreshPass: V(0) }, { ...ADD, depthTest: false })), flatCamera = new THREE.Camera();
  flatPoints.frustumCulled = false;
  flatScene.add(flatPoints);

  // The burned areas, as sheets and edges.
  const edgeInk = V(0.5), faceInk = V(0.1);
  {
    const p = new Float32Array(burns.corners * 3), b = new Float32Array(burns.corners * 2);
    for (let i = 0, f = 0, left = burns.corners && 0; i < burns.corners; i++) {
      while (left === 0) left = burns.size[f++];
      p.set([X(burns.u[i]), 0, Z(burns.v[i])], i * 3);
      b.set([burns.day[f - 1] + 0.5, burns.cause[f - 1]], i * 2);
      left--;
    }
    const make = (index) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("aBurn", new THREE.BufferAttribute(b, 2)); g.setIndex(new THREE.BufferAttribute(index, 1)); return g; };
    put(new THREE.Mesh(make(burns.faces), mat(GL.burnVertex, GL.burnFragment, { uAlpha: faceInk, uOnLand: V(0) }, { ...ADD, side: THREE.DoubleSide })), 4);
    put(new THREE.LineSegments(make(burns.edges), mat(GL.burnVertex, GL.burnFragment, { uAlpha: edgeInk, uOnLand: V(0.8) }, ADD)), 5);
  }

  // The state line on the ground and at each date of the time axis, then highways and shores.
  const outline = path(lines.state[0]);
  const segments = (sets) => { const p = []; for (const s of sets) for (let i = 1; i < s.length; i++) p.push(s[i - 1][0], 0, s[i - 1][1], s[i][0], 0, s[i][1]); return new THREE.Float32BufferAttribute(p, 3); };
  const RINGS = 48, ring = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 2), 2), rings = new THREE.InstancedBufferGeometry();
  // Split long sides, so the line follows the ground.
  const dotted = outline.flatMap((a, i) => { const b = outline[i + 1]; if (!b) return [a]; const k = Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / 2); return Array.from({ length: k }, (_, j) => [a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); });
  rings.setAttribute("position", segments([dotted]));
  rings.setAttribute("aRing", ring);
  put(new THREE.LineSegments(rings, mat(GL.ringVertex, GL.ringFragment, { uInk: V(new THREE.Color(0.55, 0.62, 0.8)) }, ADD)), 3);
  function setRings(list) { // height and strength
    ring.array.fill(0);
    ring.array.set([-1, 0.75]);
    list.slice(0, RINGS - 1).forEach((r, i) => ring.array.set(r, 2 + i * 2));
    ring.needsUpdate = true;
    rings.instanceCount = min(RINGS, list.length + 1);
  }
  setRings([]);
  const roadInk = new THREE.Color(0.10, 0.10, 0.12);
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", segments(lines.roads.map(path)));
    put(new THREE.LineSegments(g, mat(GL.roadVertex, `uniform vec3 uInk; void main() { gl_FragColor = vec4(uInk, 1.); }`, { uInk: V(roadInk) }, ADD)), 2);
  }

  // A line from one start down to the ground.
  const threadShape = new THREE.BufferGeometry();
  threadShape.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
  const thread = put(new THREE.Line(threadShape, new THREE.LineBasicMaterial({ color: 0xf4efe6, transparent: true, opacity: 0.75, depthWrite: false })), 8);
  thread.visible = false;

  // Where a start is drawn now. This repeats height() and place() in shaders.js.
  const smooth = (a, b, v) => { const t = min(1, max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function heightAt(land, a) { const k = smooth(0, 0.045, a) * U.uRise.value; return land + (DECK - land) * k + a * TALL * U.uRise.value; }
  function where(i, out) {
    const age = U.uNow.value - about[i * 4], a = (age / U.uSpan.value) * (1 - U.uFold.value) + (1 - about[i * 4 + 1]) * U.uFold.value;
    if (age < 0 || age > U.uSpan.value || !U.uCause.value.getComponent(starts.cause[i])) return null;
    return out.set(at[i * 3], heightAt(at[i * 3 + 1], a) + 0.35, at[i * 3 + 2]);
  }

  // Drawing into pictures.
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
  quad.frustumCulled = false;
  stage.add(quad);
  const pass = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const draw = (material, to) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(stage, flat); renderer.setRenderTarget(null); };

  // The storm.
  let sky = null, cloudPass = null, cloud = null;
  const layInk = { uCloud: V(null), uPx: V(new THREE.Vector2()) };
  function useStorm({ strikes, air }) {
    if (sky) return;
    const { frames, cols: w, rows: h, levels_km } = facts.storm, size = w * h * levels_km.length;
    const cube = () => { const t = new THREE.Data3DTexture(new Uint8Array(size), w, h, levels_km.length); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
    const pair = [cube(), cube()], holds = [-1, -1];
    const bolts = Array.from({ length: 14 }, () => new THREE.Vector4());
    cloudPass = pass(GL.cloudFragment, { ...U, uAir0: V(pair[0]), uAir1: V(pair[1]), uMix: V(0), uTick: V(0), uBackward: V(new THREE.Matrix4()), uEye: V(new THREE.Vector3()), uBolt: V(bolts) });
    const lay = put(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: GL.layVertex, fragmentShader: GL.layFragment, uniforms: layInk, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })), 10);

    const total = strikes.count.reduce((a, b) => a + b, 0), p = new Float32Array(total * 3), when = new Float32Array(total), inUtah = new Uint32Array(total + 1);
    let seed = 11;
    const random = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
    // The record gives the minute and a cell about 1 km wide. The second and the spot in the cell are spread at random.
    const order = Array.from({ length: strikes.n }, (_, i) => Array.from({ length: strikes.count[i] }, () => ({ i, t: strikes.minute[i] + random() }))).flat().sort((a, b) => a.t - b.t);
    order.forEach(({ i, t }, k) => { const x = X(strikes.u[i]) + random() - 0.5, z = Z(strikes.v[i]) + random() - 0.5; p.set([x, ground(x, z) + 0.2, z], k * 3); when[k] = t; inUtah[k + 1] = inUtah[k] + strikes.utah[i]; });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("aMinute", new THREE.BufferAttribute(when, 1));
    const marks = put(new THREE.Points(g, mat(GL.markVertex, GL.markFragment, {}, ADD)), 11);

    const LIVE = 260, s = new THREE.InstancedBufferGeometry(), line = [], index = [];
    for (let i = 0; i <= 18; i++) line.push(i / 18, -1, 0, i / 18, 1, 0);
    for (let i = 0; i < 18; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    s.setAttribute("position", new THREE.Float32BufferAttribute(line, 3));
    s.setIndex(index);
    const spot = new THREE.InstancedBufferAttribute(new Float32Array(LIVE * 4), 4), life = new THREE.InstancedBufferAttribute(new Float32Array(LIVE), 1);
    s.setAttribute("aBolt", spot);
    s.setAttribute("aAge", life);
    const boltSize = V(new THREE.Vector2(1, 1)), strokes = put(new THREE.Mesh(s, mat(GL.boltVertex, GL.boltFragment, { uSize: boltSize }, { ...ADD, side: THREE.DoubleSide })), 12);

    // The starts that were found that day.
    const day = facts.starts.storm_day.index, pins = [], tops = [], minutes = [], zero = facts.storm.midnight;
    for (let i = 0; i < starts.n; i++) {
      if (starts.day[i] !== day || starts.cause[i] !== 0) continue;
      const x = at[i * 3], y = at[i * 3 + 1], z = at[i * 3 + 2], m = starts.minute[i] - zero;
      pins.push(x, y, z, x, y + 34, z);
      tops.push(0, 1, 0, 0);
      minutes.push(m, m);
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute("position", new THREE.Float32BufferAttribute(pins, 3));
    q.setAttribute("uv", new THREE.Float32BufferAttribute(tops, 2));
    q.setAttribute("aMinute", new THREE.Float32BufferAttribute(minutes, 1));
    const pinned = put(new THREE.LineSegments(q, mat(GL.pinVertex, GL.pinFragment, {}, ADD)), 13);

    const upTo = (t) => { let a = 0, b = when.length; while (a < b) { const m = (a + b) >> 1; if (when[m] < t) a = m + 1; else b = m; } return a; };
    sky = {
      parts: [lay, marks, strokes, pinned], boltSize, pins: minutes.filter((_, i) => i % 2 === 0),
      strikesBy: (m) => inUtah[upTo(m)],
      set(minute, life0, flash) {
        const f = min(frames - 1.001, max(0, minute / facts.storm.step)), i = floor(f);
        [i, i + 1].forEach((want, k) => {
          if (holds[k] === want) return;
          pair[k].image.data.set(air.subarray(want * size, (want + 1) * size));
          pair[k].needsUpdate = true;
          holds[k] = want;
        });
        cloudPass.uniforms.uMix.value = f - i;
        U.uMinute.value = minute;
        const first = upTo(minute - life0), last = upTo(minute), n = flash ? min(LIVE, last - first) : 0;
        for (let k = 0; k < n; k++) {
          const j = last - 1 - k, a = 1 - (minute - when[j]) / life0;
          spot.array.set([p[j * 3], p[j * 3 + 2], p[j * 3 + 1], (j * 0.6180339) % 1], k * 4);
          life.array[k] = a;
        }
        spot.needsUpdate = life.needsUpdate = true;
        s.instanceCount = n;
        // The newest flashes light the echo. The light rises and falls over several frames, so the picture does not flicker.
        bolts.forEach((b, k) => { const j = last - 1 - floor(k * max(1, n / 14)); if (k < n && j >= first) { const a = 1 - (minute - when[j]) / life0; b.set(p[j * 3], p[j * 3 + 2], a * Math.sin(min(1, (1 - a) * 5) * Math.PI / 2) * 0.62, 0); } else b.z = 0; });
      },
    };
  }

  // The picture, then the glow around its bright parts, then the screen.
  let main = null, chain = [], ratio = min(devicePixelRatio, 1.75), size = [1, 1];
  const bright = pass(brightFragment, { uMap: V(null) }), shrink = pass(shrinkFragment, { uMap: V(null), uPx: V(new THREE.Vector2()) });
  const grow = pass(growFragment, { uMap: V(null), uAdd: V(null), uPx: V(new THREE.Vector2()) }), final = pass(GL.finalFragment, { uMap: V(null), uBloom: V(null), uFade: V(1) });
  function resize(w, h, r = ratio) {
    ratio = r;
    size = [w, h];
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    const pw = max(1, floor(w * ratio)), ph = max(1, floor(h * ratio));
    for (const t of [main, cloud, ...chain.flat()]) t?.dispose();
    main = target(pw, ph, { depthBuffer: true, samples: 4 });
    const half = min(0.5, 900 / pw);
    cloud = target(max(2, floor(pw * half)), max(2, floor(ph * half)));
    layInk.uCloud.value = cloud.texture;
    layInk.uPx.value.set(1 / cloud.width, 1 / cloud.height);
    chain = Array.from({ length: 6 }, (_, i) => { const a = [max(2, pw >> i + 1), max(2, ph >> i + 1)]; return [target(...a), target(...a)]; });
    camera.aspect = w / h;
  }
  let tick = 0;
  function render() {
    camera.near = max(0.5, camera.position.length() * 0.004);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    U.uScale.value = size[1] * ratio / 2 / Math.tan(camera.fov * Math.PI / 360);
    land.choose();
    flatPoints.material.uniforms.uFreshPass.value = 0;
    renderer.setRenderTarget(dense);
    renderer.render(flatScene, flatCamera);
    flatPoints.material.uniforms.uFreshPass.value = 1;
    renderer.setRenderTarget(fresh);
    renderer.render(flatScene, flatCamera);
    const stormy = Boolean(sky) && U.uStorm.value > 0.003;
    if (sky) {
      for (const part of sky.parts) part.visible = stormy;
      sky.boltSize.value.set(size[0] * ratio, size[1] * ratio);
      if (stormy) {
        const u = cloudPass.uniforms;
        u.uBackward.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
        u.uEye.value.copy(camera.position);
        u.uTick.value = tick++ % 8;
        draw(cloudPass, cloud);
      }
    }
    renderer.setRenderTarget(main);
    renderer.render(scene, camera);
    bright.uniforms.uMap.value = main.texture;
    draw(bright, chain[0][0]);
    for (let i = 1; i < chain.length; i++) { shrink.uniforms.uMap.value = chain[i - 1][0].texture; shrink.uniforms.uPx.value.set(1 / chain[i - 1][0].width, 1 / chain[i - 1][0].height); draw(shrink, chain[i][0]); }
    let last = chain[chain.length - 1][0];
    for (let i = chain.length - 2; i >= 0; i--) { grow.uniforms.uMap.value = last.texture; grow.uniforms.uAdd.value = chain[i][0].texture; grow.uniforms.uPx.value.set(1 / last.width, 1 / last.height); draw(grow, chain[i][1]); last = chain[i][1]; }
    final.uniforms.uMap.value = main.texture;
    final.uniforms.uBloom.value = last.texture;
    draw(final, null);
  }

  return {
    renderer, scene, camera, uniforms: U, ground, where, heightAt, setRings, outline, resize, render, useStorm, edgeInk, faceInk, roadInk,
    place: (u, v) => [X(u), Z(v)],
    thread: (p, land) => { thread.visible = Boolean(p); if (p) { threadShape.attributes.position.array.set([p.x, p.y, p.z, p.x, land, p.z]); threadShape.attributes.position.needsUpdate = true; } },
    startAt: (i) => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]],
    fade: (v) => { final.uniforms.uFade.value = v; },
    get sky() { return sky; }, get ratio() { return ratio; },
    quality: (r) => resize(...size, r),
  };
}
