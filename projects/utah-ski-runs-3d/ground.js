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

// Heights are kept as promises, so the drawing and the fall lines never fetch one tile twice.
function store(most = 260) {
  const kept = new Map(), waiting = new Map(), line = [];
  let next = 0;
  const workers = Array.from({ length: 3 }, () => {
    const worker = new Worker(new URL("./tile-worker.js", import.meta.url), { type: "module" });
    worker.busy = 0;
    worker.onmessage = ({ data }) => {
      const { resolve, reject } = waiting.get(data.id);
      waiting.delete(data.id);
      worker.busy--;
      if (data.error) reject(new Error(data.error)); else resolve(data.missing ? null : data);
      feed();
    };
    return worker;
  });
  function feed() {
    while (line.length) {
      const worker = workers.reduce((a, b) => a.busy <= b.busy ? a : b);
      if (worker.busy >= 3) return;
      line.sort((a, b) => a.rank() - b.rank());
      const job = line.shift();
      if (job.rank() === Infinity) { kept.delete(job.key); job.reject(new Error("skipped")); continue; }
      worker.busy++;
      waiting.set(job.id, job);
      worker.postMessage({ id: job.id, url: job.url, cell: job.cell });
    }
  }
  return function get(z, x, y, cell, rank = () => 0) {
    const key = `${z}/${x}/${y}`;
    let tile = kept.get(key);
    if (tile) { kept.delete(key); kept.set(key, tile); return tile; }
    tile = new Promise((resolve, reject) => line.push({ id: next++, key, url: TERRAIN(z, x, y), cell, rank, resolve, reject }));
    tile.catch(() => kept.delete(key));
    kept.set(key, tile);
    if (kept.size > most) kept.delete(kept.keys().next().value);
    feed();
    return tile;
  };
}
const heights = store();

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
  const group = new THREE.Group(), shape = patch(small ? 64 : 128), nodes = new Map();
  const loader = new THREE.ImageBitmapLoader().setCrossOrigin("anonymous");
  const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), box = new THREE.Box3();
  const blank = new THREE.DataTexture(new Uint8Array([150, 150, 145, 255]), 1, 1);
  blank.needsUpdate = true;
  let turn = 0, gone = false, failed = 0;

  // The corner of a mesh cell lies between four heights. Past the edge of a tile the slope is carried on.
  function corners({ z }) {
    const { cells, side } = shape, step = SIDE / cells, out = new Float32Array(side * side);
    const read = (c, r) => {
      const a = Math.min(Math.max(Math.floor(c), 0), SIDE - 2), b = Math.min(Math.max(Math.floor(r), 0), SIDE - 2), u = c - a, v = r - b, i = b * SIDE + a;
      return (z[i] * (1 - u) + z[i + 1] * u) * (1 - v) + (z[i + SIDE] * (1 - u) + z[i + SIDE + 1] * u) * v;
    };
    let low = Infinity, high = -Infinity;
    for (let r = 0, i = 0; r < side; r++) for (let c = 0; c < side; c++, i++) {
      out[i] = read(Math.min(Math.max(c - 1, 0), cells) * step - .5, Math.min(Math.max(r - 1, 0), cells) * step - .5);
      low = Math.min(low, out[i]); high = Math.max(high, out[i]);
    }
    return { out, low, high };
  }

  async function photo(node) {
    const { z, x, y } = node, deep = Math.min(LAST, z > 12 ? z + 1 : z), n = 2 ** (deep - z);
    const canvas = new OffscreenCanvas(256 * n, 256 * n), pen = canvas.getContext("2d");
    await Promise.all(Array.from({ length: n * n }, async (_, i) => {
      const image = await loader.loadAsync(PHOTO(deep, x * n + i % n, y * n + Math.floor(i / n))).catch(() => null);
      if (image) pen.drawImage(image, 256 * (i % n), 256 * Math.floor(i / n));
    }));
    if (gone || node.dropped) return;
    const picture = new THREE.CanvasTexture(canvas);
    Object.assign(picture, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, flipY: false });
    node.mesh.material.uniforms.uPhoto.value = picture;
    node.mesh.material.uniforms.uHasPhoto.value = 1;
    changed();
  }

  function build(node, tile) {
    const { out, low, high } = corners(tile), geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", shape.spots);
    geometry.setAttribute("aHeight", new THREE.BufferAttribute(out, 1));
    geometry.setIndex(shape.index);
    const lean = new THREE.DataTexture(tile.lean, SIDE, SIDE, THREE.RGFormat);
    Object.assign(lean, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, unpackAlignment: 1, needsUpdate: true });
    const material = new THREE.ShaderMaterial({ vertexShader: groundVertex, fragmentShader: groundFragment, uniforms: { ...uniforms, uTile: { value: new THREE.Vector4(node.west, node.north, node.size, node.size * .03) }, uLean: { value: lean }, uPhoto: { value: blank }, uHasPhoto: { value: 0 } } });
    node.mesh = new THREE.Mesh(geometry, material);
    node.mesh.frustumCulled = false;
    node.mesh.visible = false;
    Object.assign(node, { low, high, tile });
    group.add(node.mesh);
    photo(node);
  }

  function node(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let n = nodes.get(key);
    if (!n) {
      const [west, north, size] = place.tile(z, x, y);
      n = { key, z, x, y, west, north, size, seen: turn, far: 0 };
      nodes.set(key, n);
      heights(z, x, y, size / SIDE, () => gone || turn - n.seen > 30 ? Infinity : n.far / n.size).then(tile => {
        if (gone || n.dropped) return;
        if (tile) build(n, tile); else n.missing = true;
        changed();
      }, error => { nodes.delete(key); if (!String(error).includes("skipped")) failed++; });
    }
    n.seen = turn;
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

  // detail: how many of its own widths away a tile may be before it splits. Land outside the resort is faded, so it
  // splits later and costs less to load.
  function choose(camera, reach, detail) {
    turn++;
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view);
    const { x: cx, y: cy, z: cz } = camera.position, show = new Set();
    let waiting = 0;
    function visit(z, x, y) {
      const n = node(z, x, y), low = n.low ?? 1200, high = n.high ?? 3700;
      box.min.set(n.west, low, -n.north);
      box.max.set(n.west + n.size, high, -n.north + n.size);
      const dx = Math.max(box.min.x - cx, 0, cx - box.max.x), dy = Math.max(low - cy, 0, cy - high), dz = Math.max(box.min.z - cz, 0, cz - box.max.z);
      n.far = Math.hypot(dx, dy, dz);
      if (n.missing) return false;
      if (!frustum.intersectsBox(box)) return true;
      if (!n.mesh) { waiting++; return false; }
      if (z < LAST && n.far < n.size * (Math.hypot(Math.max(n.west, -n.west - n.size, 0), Math.max(-n.north, n.north - n.size, 0)) < reach ? detail : .55)) {
        // Show the four parts only when all of them have arrived.
        const before = new Set(show);
        const ready = [0, 1, 2, 3].map(i => visit(z + 1, 2 * x + i % 2, 2 * y + (i >> 1)));
        if (ready.every(Boolean)) return true;
        for (const extra of show) if (!before.has(extra)) show.delete(extra);
      }
      show.add(n);
      return true;
    }
    const [x0, y0] = place.at(FIRST, -3 * reach, 3 * reach), [x1, y1] = place.at(FIRST, 3 * reach, -3 * reach);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) visit(FIRST, x, y);
    for (const n of nodes.values()) {
      if (n.mesh) n.mesh.visible = show.has(n);
      if (turn - n.seen > 240) drop(n);
    }
    return { waiting, shown: show.size, failed };
  }

  // Height of the finest tile that has arrived.
  function height(x, y) {
    for (let z = LAST; z >= FIRST; z--) {
      const [tx, ty] = place.at(z, x, y), n = nodes.get(`${z}/${tx}/${ty}`);
      if (!n?.tile) continue;
      const c = Math.min(SIDE - 1.001, Math.max(0, (x - n.west) / n.size * SIDE - .5)), r = Math.min(SIDE - 1.001, Math.max(0, (n.north - y) / n.size * SIDE - .5));
      const a = Math.floor(c), b = Math.floor(r), u = c - a, v = r - b, i = b * SIDE + a, h = n.tile.z;
      return (h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + SIDE] * (1 - u) + h[i + SIDE + 1] * u) * v;
    }
    return null;
  }
  return { group, choose, height, count: () => nodes.size, dispose() { gone = true; for (const n of [...nodes.values()]) drop(n); } };
}
