import * as THREE from "three";
import { groundFragment, groundVertex } from "./shaders.js";

// Terrain and aerial photos, streamed as map tiles. A tile splits into four as the camera comes closer.
const WORLD = 2 * Math.PI * 6378137, SIDE = 512, FIRST = 11, LAST = 16;
const TERRAIN = (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`;
const PHOTO = (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`;
const RAD = Math.PI / 180;

const mercator = (lon, lat) => [lon * RAD * 6378137, Math.asinh(Math.tan(lat * RAD)) * 6378137];
// Local meters, x east and y north of the origin. The pipeline uses the same frame.
export function frame(lon0, lat0) {
  const [mx, my] = mercator(lon0, lat0), k = Math.cos(lat0 * RAD);
  return {
    lon0, lat0, k,
    to: (lon, lat) => { const [x, y] = mercator(lon, lat); return [(x - mx) * k, (y - my) * k]; },
    from: (x, y) => [(x / k + mx) / 6378137 / RAD, Math.atan(Math.sinh((y / k + my) / 6378137)) / RAD],
    // West and north edges of a tile, and its width.
    tile: (z, x, y) => { const s = WORLD / 2 ** z; return [(x * s - WORLD / 2 - mx) * k, (WORLD / 2 - y * s - my) * k, s * k]; },
    at: (z, x, y) => { const s = WORLD / 2 ** z; return [Math.floor((x / k + mx + WORLD / 2) / s), Math.floor((WORLD / 2 - y / k - my) / s)]; }
  };
}

// A few workers share one waiting line. The job that matters most goes first.
const waiting = new Map(), line = [];
let next = 0, workers = null, photos = 0;
function feed() {
  workers ||= Array.from({ length: Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1)) }, () => {
    const worker = new Worker(new URL("./tile-worker.js", import.meta.url), { type: "module" });
    worker.busy = 0;
    worker.onmessage = ({ data }) => {
      const { resolve, reject, work } = waiting.get(data.id);
      waiting.delete(data.id);
      worker.busy--;
      if (work.urls) photos--;
      if (data.error) reject(new Error(data.error)); else resolve(data.missing ? null : data);
      feed();
    };
    return worker;
  });
  while (line.length) {
    const worker = workers.reduce((a, b) => a.busy <= b.busy ? a : b);
    if (worker.busy >= 4) return;
    // Photos never take every place, so a photo server that hangs does not hold up the terrain.
    let best = -1;
    for (let i = 0; i < line.length; i++) if ((!line[i].work.urls || photos < workers.length * 3) && (best < 0 || line[i].rank() < line[best].rank())) best = i;
    if (best < 0) return;
    const [job] = line.splice(best, 1);
    if (job.rank() === Infinity) { job.reject(new Error("skipped")); continue; }
    worker.busy++;
    if (job.work.urls) photos++;
    waiting.set(job.id, job);
    worker.postMessage({ id: job.id, ...job.work });
  }
}
const ask = (work, rank = () => 0) => new Promise((resolve, reject) => { line.push({ id: next++, work, rank, resolve, reject }); feed(); });

// The last few tiles are kept, so that the drawing and the fall lines share them. The browser keeps the rest on disk.
const kept = new Map(), MOST = 40;
let detail = 128;
// Before another try: drop the requests that may hang, so that the new ones start at once.
export function restart() {
  for (const worker of workers || []) worker.terminate();
  workers = null;
  photos = 0;
  const left = [...waiting.values(), ...line.splice(0)];
  waiting.clear();
  kept.clear();
  for (const job of left) job.reject(new Error("skipped"));
}
function heights(z, x, y, cell, rank) {
  const key = `${z}/${x}/${y}`;
  let tile = kept.get(key);
  if (tile) kept.delete(key);
  else {
    const wanted = { by: rank };
    tile = ask({ url: TERRAIN(z, x, y), cell, cells: detail }, () => wanted.by ? wanted.by() : 0);
    tile.wanted = wanted;
    tile.catch(() => { if (kept.get(key) === tile) kept.delete(key); });
  }
  // A fall line needs its tiles even when the camera has turned away.
  if (!rank) tile.wanted.by = null;
  kept.set(key, tile);
  if (kept.size > MOST) kept.delete(kept.keys().next().value);
  return tile;
}

// One grid of heights cut from the tiles that cover a box, in the form that slope.js and snow.js read.
export async function gridAround(place, [west, south, east, north], zoom = 15) {
  const [x0, y0] = place.at(zoom, west, north), [x1, y1] = place.at(zoom, east, south);
  const across = x1 - x0 + 1, down = y1 - y0 + 1, [left, top, size] = place.tile(zoom, x0, y0), cell = size / SIDE;
  const z = new Float32Array(across * down * SIDE * SIDE), cols = across * SIDE;
  await Promise.all(Array.from({ length: across * down }, async (_, i) => {
    const c = i % across, r = Math.floor(i / across), tile = await heights(zoom, x0 + c, y0 + r, cell);
    if (!tile) throw new Error("Part of the terrain is missing");
    for (let k = 0; k < SIDE; k++) z.set(tile.z.subarray(k * SIDE, (k + 1) * SIDE), (r * SIDE + k) * cols + c * SIDE);
  }));
  const c0 = Math.max(0, Math.floor((west - left) / cell)), c1 = Math.min(cols, Math.ceil((east - left) / cell));
  const r0 = Math.max(0, Math.floor((top - north) / cell)), r1 = Math.min(down * SIDE, Math.ceil((top - south) / cell));
  const cut = new Float32Array((c1 - c0) * (r1 - r0));
  for (let r = r0; r < r1; r++) cut.set(z.subarray(r * cols + c0, r * cols + c1), (r - r0) * (c1 - c0));
  return { z: cut, cols: c1 - c0, rows: r1 - r0, cell, x0: left + (c0 + .5) * cell, y0: top - (r0 + .5) * cell };
}

function patch(cells) {
  const side = cells + 3, spots = new Float32Array(side * side * 3), index = [];
  // The outer ring hangs down as a skirt and hides the cracks between tiles of different detail.
  for (let r = 0, i = 0; r < side; r++) for (let c = 0; c < side; c++, i += 3) {
    const u = Math.min(Math.max(c - 1, 0), cells) / cells, v = Math.min(Math.max(r - 1, 0), cells) / cells;
    spots.set([u, v, c === 0 || r === 0 || c === side - 1 || r === side - 1 ? 1 : 0], i);
  }
  for (let r = 0; r < side - 1; r++) for (let c = 0; c < side - 1; c++) {
    const a = r * side + c;
    index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1);
  }
  return { cells, side, spots: new THREE.BufferAttribute(spots, 3), index: new THREE.BufferAttribute(new Uint16Array(index), 1) };
}

export function ground(place, { small, uniforms, changed }) {
  detail = small ? 64 : 128;
  const group = new THREE.Group(), shape = patch(detail), nodes = new Map(), whole = new Set();
  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), box = new THREE.Box3();
  const blank = new THREE.DataTexture(new Uint8Array([150, 150, 145, 255]), 1, 1);
  blank.needsUpdate = true;
  const tries = new Map();
  let turn = 0, gone = false;

  // A photo waits until the ground under it has arrived.
  async function photo(node) {
    const { z, x, y } = node, deep = Math.min(LAST, z > 12 ? z + 1 : z), n = 2 ** (deep - z);
    const urls = Array.from({ length: n * n }, (_, i) => PHOTO(deep, x * n + i % n, y * n + Math.floor(i / n)));
    let answer;
    const again = () => { node.plain = (node.plain || 0) + 1; setTimeout(() => { if (!gone && !node.dropped) photo(node); }, Math.min(60, 1.5 * 2 ** node.plain) * 1000); };
    try { answer = await ask({ urls }, () => gone || node.dropped ? Infinity : 10 + (node.plain || 0) * 50 + node.far / node.size); } catch {
      if (gone || node.dropped) return;
      again();
      return changed();
    }
    if (gone || node.dropped) return answer?.picture.close();
    // A photo with a part missing is shown, and asked for again after the photos that were not tried yet.
    if (answer?.failed) again(); else node.plain = 0;
    changed();
    if (!answer) return;
    const picture = new THREE.Texture(answer.picture);
    Object.assign(picture, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, flipY: false, needsUpdate: true });
    picture.onUpdate = () => { answer.picture.close(); picture.onUpdate = null; };
    const { uPhoto } = node.mesh.material.uniforms;
    if (uPhoto.value !== blank) uPhoto.value.dispose();
    uPhoto.value = picture;
    node.mesh.material.uniforms.uHasPhoto.value = 1;
    changed();
  }

  function build(node, { mesh, lean: slopes, low, high }) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", shape.spots);
    geometry.setAttribute("aHeight", new THREE.BufferAttribute(mesh, 1));
    geometry.setIndex(shape.index);
    const lean = new THREE.DataTexture(slopes, SIDE, SIDE, THREE.RGFormat);
    Object.assign(lean, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, unpackAlignment: 1, needsUpdate: true });
    // The graphics card has its own copy after the first use.
    lean.onUpdate = () => { lean.image = { width: SIDE, height: SIDE, data: null }; lean.onUpdate = null; };
    const material = new THREE.ShaderMaterial({ vertexShader: groundVertex, fragmentShader: groundFragment, uniforms: { ...uniforms, uTile: { value: new THREE.Vector4(node.west, node.north, node.size, node.size * .03) }, uLean: { value: lean }, uPhoto: { value: blank }, uHasPhoto: { value: 0 } } });
    node.mesh = new THREE.Mesh(geometry, material);
    node.mesh.frustumCulled = false;
    node.mesh.visible = false;
    Object.assign(node, { low, high, heights: mesh });
    group.add(node.mesh);
    photo(node);
  }

  function node(z, x, y, far) {
    const key = `${z}/${x}/${y}`;
    let n = nodes.get(key);
    if (!n) {
      const [west, north, size] = place.tile(z, x, y);
      n = { key, z, x, y, west, north, size, seen: turn, far };
      nodes.set(key, n);
      // The widest tiles come first, because they stand in for everything else.
      heights(z, x, y, size / SIDE, () => gone || turn - n.seen > 30 ? Infinity : z === FIRST ? -1 : n.far / n.size).then(tile => {
        if (gone || n.dropped) return;
        if (tile) build(n, tile); else { n.missing = true; whole.add(`${z - 1}/${x >> 1}/${y >> 1}`); }
        changed();
        tries.delete(key);
      }, error => {
        if (gone || String(error).includes("skipped")) return nodes.delete(key);
        // Try again after 3, 6, 12 seconds and so on, at most once a minute.
        const count = (tries.get(key) || 0) + 1;
        tries.set(key, count);
        n.bad = true;
        setTimeout(() => { if (gone) return; nodes.delete(key); changed(); }, Math.min(60, 1.5 * 2 ** count) * 1000);
      });
    }
    n.seen = turn;
    n.far = far;
    return n;
  }
  function drop(n) {
    n.dropped = true;
    nodes.delete(n.key);
    if (!n.mesh) return;
    group.remove(n.mesh);
    // The shared corners and index stay on the graphics card for the other tiles.
    n.mesh.geometry.deleteAttribute("position");
    n.mesh.geometry.setIndex(null);
    n.mesh.geometry.dispose();
    const { uLean, uPhoto } = n.mesh.material.uniforms;
    uLean.value.dispose();
    if (uPhoto.value !== blank) uPhoto.value.dispose();
    n.mesh.material.dispose();
  }

  // Only the widest tiles and the tiles in view are loaded, not the sizes between them.
  // near: how many of its own widths away a tile may be before it splits. Land outside the resort is faded, so it
  // splits later and costs less to load.
  function choose(camera, reach, near) {
    turn++;
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view);
    const { x: cx, y: cy, z: cz } = camera.position, show = [];
    let waits = 0;
    function visit(z, x, y, low, high) {
      const key = `${z}/${x}/${y}`, [west, north, size] = place.tile(z, x, y), known = nodes.get(key);
      if (known?.mesh) ({ low, high } = known);
      box.min.set(west, low, -north);
      box.max.set(west + size, high, size - north);
      const dx = Math.max(west - cx, 0, cx - west - size), dy = Math.max(low - cy, 0, cy - high), dz = Math.max(-north - cz, 0, cz + north - size), far = Math.hypot(dx, dy, dz);
      if (z === FIRST) node(z, x, y, far);
      if (!frustum.intersectsBox(box)) return true;
      const inside = Math.hypot(Math.max(west, -west - size, 0), Math.max(-north, north - size, 0)) < reach;
      const split = z < LAST && far < size * (inside ? near : .55) && !whole.has(key);
      if (split) {
        const before = show.length;
        let ready = true;
        for (let i = 0; i < 4; i++) ready = visit(z + 1, 2 * x + i % 2, 2 * y + (i >> 1), low, high) && ready;
        if (ready) return true;
        // Until all four parts are here, the best tile above them stands in.
        show.length = before;
      }
      const own = split ? nodes.get(key) : node(z, x, y, far);
      if (own?.mesh) { own.seen = turn; show.push(own); return true; }
      if (!split && !own.missing && !own.bad) waits++;
      return false;
    }
    const [x0, y0] = place.at(FIRST, -3 * reach, 3 * reach), [x1, y1] = place.at(FIRST, 3 * reach, -3 * reach);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) visit(FIRST, x, y, 1200, 3700);
    for (const n of nodes.values()) {
      if (n.mesh) n.mesh.visible = false;
      if (turn - n.seen > 240 && n.z > FIRST) drop(n);
    }
    for (const n of show) n.mesh.visible = true;
    return { waiting: waits, shown: show.length, plain: show.filter(n => n.plain).length };
  }

  // Height of the finest tile that has arrived, from the corners of its mesh.
  function height(x, y) {
    const { cells, side } = shape;
    for (let z = LAST; z >= FIRST; z--) {
      const [tx, ty] = place.at(z, x, y), n = nodes.get(`${z}/${tx}/${ty}`);
      if (!n?.heights) continue;
      const c = Math.min(cells - .001, Math.max(0, (x - n.west) / n.size * cells)) + 1, r = Math.min(cells - .001, Math.max(0, (n.north - y) / n.size * cells)) + 1;
      const a = Math.floor(c), b = Math.floor(r), u = c - a, v = r - b, i = b * side + a, h = n.heights;
      return (h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + side] * (1 - u) + h[i + side + 1] * u) * v;
    }
    return null;
  }
  return { group, choose, height, count: () => nodes.size, dispose() { gone = true; for (const n of [...nodes.values()]) drop(n); blank.dispose(); } };
}
