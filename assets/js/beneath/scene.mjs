// Builds and draws the 3D block. map.mjs tells it what to show; this file knows how.
import * as T from "three";
import { createNavControls } from "/assets/js/nav-controls.mjs";
import { region, projected, northAt, X, Z, lonAt, latAt, WEST_LON, EAST_LON, SOUTH_LAT, NORTH_LAT, FLOOR, depthRamp, depthClass, shakeSteps } from "./data.mjs";
import * as S from "./shaders.mjs";
import { solidMesh } from "./solid.mjs";

export const kindTint = ["#3987e5", "#c98500", "#d6438a", "#8b969b"];
export const slipTint = ["#5b1f4a", "#ec5fa8", "#fff0f7"];
const RELIEF = region.relief;
const OUT = region.view.out; // a cut this far from the middle misses the block
const W = X(WEST_LON), E = X(EAST_LON), N = Z(NORTH_LAT), B = Z(SOUTH_LAT);
const rad = Math.PI / 180;
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const mix = (a, b, t) => a + (b - a) * t;

export function createScene({ canvas, stage, data, small, reduced, onDraw, onMove, onTurn }) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const maxRatio = Math.min(2, devicePixelRatio || 1);
  let ratio = maxRatio;
  renderer.setPixelRatio(ratio);
  renderer.setClearColor(0, 0);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(30, 1, 10, 20000);
  let dirty = true;

  // ---- shared shader values
  const { terrain } = data;
  const heights = new Uint16Array(terrain.heights.length);
  for (let i = 0; i < heights.length; i++) heights[i] = T.DataUtils.toHalfFloat(terrain.heights[i] / 1000);
  const linear = (array, cols, rows, format) => {
    const t = new T.DataTexture(array, cols, rows, format, T.HalfFloatType);
    t.minFilter = t.magFilter = T.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const u = {
    uElev: { value: linear(heights, terrain.cols, terrain.rows, T.RedFormat) },
    uElevSize: { value: new T.Vector2(terrain.cols, terrain.rows) },
    uRelief: { value: RELIEF }, uScale: { value: 1 }, uLift: { value: 0 }, uLand: { value: 1 },
    uCut: { value: new T.Vector4(0, 1, 0, 0) }, uFront: { value: new T.Vector4(0, 1, 0, 0) }
  };
  const lib = S.common([W, N, E, B], FLOOR);
  const color = c => ({ value: new T.Color(c) });
  const material = (vertex, fragment, uniforms = {}, options = {}) => new T.ShaderMaterial({
    vertexShader: lib + vertex, fragmentShader: lib + S.pixels + fragment, uniforms: { ...u, ...uniforms }, ...options
  });
  const clear = { transparent: true, depthWrite: false };
  const add = (object, order) => {
    object.renderOrder = order;
    object.frustumCulled = false;
    scene.add(object);
    return object;
  };
  const geometry = (attributes, index) => {
    const g = new T.BufferGeometry();
    for (const [name, [array, size]] of Object.entries(attributes)) g.setAttribute(name, new T.BufferAttribute(array instanceof Float32Array ? array : new Float32Array(array), size));
    if (index) g.setIndex(index instanceof Uint32Array ? new T.BufferAttribute(index, 1) : index);
    return g;
  };

  // ---- land and seafloor
  const step = small ? 2 : 1, cols = Math.floor((terrain.cols - 1) / step) + 1, rows = Math.floor((terrain.rows - 1) / step) + 1;
  const ground = new Float32Array(cols * rows * 3);
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < cols; i++, k += 3) {
    const c = i === cols - 1 ? terrain.cols - 1 : i * step, r = j === rows - 1 ? terrain.rows - 1 : j * step;
    ground[k] = mix(W, E, c / (terrain.cols - 1));
    ground[k + 1] = terrain.heights[r * terrain.cols + c] / 1000;
    ground[k + 2] = mix(N, B, r / (terrain.rows - 1));
  }
  const gridIndex = (nc, nr, keep) => {
    const index = new Uint32Array((nc - 1) * (nr - 1) * 6);
    let q = 0;
    for (let j = 0; j < nr - 1; j++) for (let i = 0; i < nc - 1; i++) {
      const a = j * nc + i, b = a + 1, c = a + nc, d = c + 1;
      if (keep && !keep(a, b, c, d)) continue;
      index[q++] = a; index[q++] = c; index[q++] = b; index[q++] = b; index[q++] = c; index[q++] = d;
    }
    return index.slice(0, q);
  };
  const dim = { value: 1 };
  const relief = { value: null };
  const shake = {
    uShake: { value: null }, uShakeBox: { value: new T.Vector4(0, 0, 1, 1) }, uShakeSize: { value: new T.Vector2(1, 1) }, uShakeOn: { value: 0 },
    uShakeRamp: { value: shakeSteps.map(([, , , c]) => new T.Color(c)) }
  };
  const surface = add(new T.Mesh(geometry({ position: [ground, 3] }, gridIndex(cols, rows)), material(S.surfaceVertex, S.surfaceFragment, { uRelMap: relief, uDim: dim, ...shake }, { side: T.DoubleSide })), 0);

  // ---- rim of the lifted sheet, walls of the block and the cut face
  const strip = (n, high) => {
    const at = [], index = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= high; j++) at.push(i / n, j / high, 0);
    for (let i = 0; i < n; i++) for (let j = 0; j < high; j++) {
      const a = i * (high + 1) + j, b = a + 1, c = a + high + 1, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
    return geometry({ position: [at, 3] }, index);
  };
  const edgeStrip = strip(small ? 360 : 700, 1);
  // Every plate is one layer of a texture: top, bottom, cover and whether Slab2 models it there.
  const plateList = region.plates.map(plate => ({ ...plate, ...data.plates[plate.key] })), { cols: plateCols, rows: plateRows } = plateList[0];
  const plateMap = () => {
    const cells = plateCols * plateRows, texels = new Uint16Array(cells * 4 * plateList.length), h = T.DataUtils.toHalfFloat;
    for (const [k, p] of plateList.entries()) for (let i = 0; i < cells; i++) {
      texels.set([h(p.top[i] / 10), h(p.bottom[i] / 10), h(p.cover[i] / 255), h(p.sure[i] / 255)], (k * cells + i) * 4);
    }
    const t = new T.DataArrayTexture(texels, plateCols, plateRows, plateList.length);
    t.format = T.RGBAFormat;
    t.type = T.HalfFloatType;
    t.minFilter = t.magFilter = T.LinearFilter;
    t.needsUpdate = true;
    return { value: t };
  };
  const solidMap = ({ cols, rows, deep, step, top, body, part, sure }) => {
    const texels = new Uint8Array(top.length * 4);
    for (let i = 0; i < top.length; i++) { texels[i * 4] = top[i]; texels[i * 4 + 1] = body[i]; texels[i * 4 + 2] = part[i]; texels[i * 4 + 3] = sure[i]; }
    const t = new T.Data3DTexture(texels, cols, rows, deep);
    t.format = T.RGBAFormat;
    t.minFilter = t.magFilter = T.LinearFilter;
    t.needsUpdate = true;
    return { uSolid: { value: t }, uSolidSize: { value: new T.Vector3(cols, rows, deep) }, uSolidStep: { value: step } };
  };
  const plates = { value: 1 }, water = { value: 1 };
  const faceShared = {
    ...data.solid ? solidMap(data.solid) : { uPlateMap: plateMap(), uPlateSize: { value: new T.Vector2(plateCols, plateRows) } },
    uPlateColor: { value: plateList.map(p => new T.Color(p.color)) }, uPlates: plates, uWater: water
  };
  const faceFragment = S.faceFragment(plateList.length, Boolean(data.solid));
  const corners = [[W, N], [E, N], [E, B], [W, B]].map(p => new T.Vector2(...p));
  const sides = corners.map((a, i) => {
    const b = corners[(i + 1) % 4], ends = { uA: { value: a }, uB: { value: b }, uSide: { value: 1 } };
    const rim = add(new T.Mesh(edgeStrip, material(S.rimVertex, S.rimFragment, ends, { side: T.DoubleSide })), 0);
    const wall = add(new T.Mesh(edgeStrip, material(S.faceVertex, faceFragment, { ...faceShared, ...ends, uFill: { value: 0.30 } }, { ...clear, side: T.DoubleSide })), 1);
    const middle = a.clone().add(b).multiplyScalar(0.5);
    return { rim, wall, middle };
  });
  const cutEnds = { uA: { value: new T.Vector2() }, uB: { value: new T.Vector2() }, uSide: { value: 0 } };
  const cutRim = add(new T.Mesh(edgeStrip, material(S.rimVertex, S.rimFragment, cutEnds, { side: T.DoubleSide })), 0);
  const frontEnds = { uA: { value: new T.Vector2() }, uB: { value: new T.Vector2() }, uSide: { value: 0 } };
  const frontRim = add(new T.Mesh(edgeStrip, material(S.rimVertex, S.rimFragment, frontEnds, { side: T.DoubleSide })), 0);
  frontRim.visible = false;
  const cutFace = add(new T.Mesh(edgeStrip, material(S.faceVertex, faceFragment, { ...faceShared, ...cutEnds, uFill: { value: 0.52 } }, { ...clear, side: T.DoubleSide })), 7);
  const cutLine = add(new T.Line(geometry({ position: [new Float32Array(402 * 3), 3], aDepth: [new Float32Array(402).fill(-1), 1] }),
    material(S.drapeVertex, S.drapeFragment, { uTint: color("#f6f1e4"), uOpacity: { value: 1 }, uRaise: { value: 8 } }, { ...clear, depthTest: false })), 9);
  cutLine.visible = false;

  // ---- plates
  const plateOpacity = { value: 1 };
  const plateMeshes = [];
  if (data.solid) {
    const { cols, rows, step } = data.solid, { points, index } = solidMesh(data.solid), dx = (E - W) / (cols - 1), dz = (N - B) / (rows - 1);
    const shared = geometry({
      position: [points.flatMap(p => [W + p[0] * dx, 0, B + p[1] * dz]), 3], aDepth: [points.map(p => p[2] * step), 1], aSure: [points.map(p => p[8]), 1],
      aNormal: [points.flatMap(p => [p[3] / dx, -p[5] / step, p[4] / dz]), 3]
    });
    for (const [part, order] of [[1, 3], [2, 4], [0, 5]]) {
      const g = new T.BufferGeometry();
      for (const [name, values] of Object.entries(shared.attributes)) g.setAttribute(name, values);
      g.setIndex(index[part]);
      plateMeshes.push(add(new T.Mesh(g, material(S.solidVertex, S.plateFragment, { uTint: color(plateList[0].color), uPart: { value: Math.min(part, 1) }, uOpacity: plateOpacity }, { ...clear, side: T.DoubleSide })), order));
    }
  } else for (const p of plateList) {
    const count = p.cols * p.rows, at = new Float32Array(count * 3), cover = new Float32Array(count), sure = new Float32Array(count);
    const px = i => mix(W, E, i / (p.cols - 1)), pz = j => mix(B, N, j / (p.rows - 1));
    for (let j = 0, k = 0; j < p.rows; j++) for (let i = 0; i < p.cols; i++, k++) {
      at.set([px(i), 0, pz(j)], k * 3);
      cover[k] = p.cover[k] / 255;
      sure[k] = p.sure[k] / 255;
    }
    const index = gridIndex(p.cols, p.rows, (a, b, c, d) => Math.max(cover[a], cover[b], cover[c], cover[d]) > 0.45);
    const dx = px(1) - px(0), dz = pz(1) - pz(0);
    const layer = source => {
      const depth = Float32Array.from(source, v => v / 10), slope = new Float32Array(count * 2);
      for (let j = 0, k = 0; j < p.rows; j++) for (let i = 0; i < p.cols; i++, k++) {
        const w = Math.max(i - 1, 0), e = Math.min(i + 1, p.cols - 1), s = Math.max(j - 1, 0), n = Math.min(j + 1, p.rows - 1);
        slope[k * 2] = (depth[j * p.cols + e] - depth[j * p.cols + w]) / ((e - w) * dx);
        slope[k * 2 + 1] = (depth[n * p.cols + i] - depth[s * p.cols + i]) / ((n - s) * dz);
      }
      return geometry({ position: [at, 3], aDepth: [depth, 1], aCover: [cover, 1], aSure: [sure, 1], aSlope: [slope, 2] }, index);
    };
    const skin = part => material(S.plateVertex, S.plateFragment, { uTint: color(p.color), uPart: { value: part }, uOpacity: plateOpacity }, { ...clear, side: T.DoubleSide });
    const top = add(new T.Mesh(layer(p.top), skin(0)), 5), bottom = add(new T.Mesh(layer(p.bottom), skin(1)), 3);
    // The edge follows the outline of the plate, from its top down to its bottom.
    const grid = (array, lon, lat) => {
      const fx = Math.min(Math.max((lon - WEST_LON) / (EAST_LON - WEST_LON), 0), 0.99999) * (p.cols - 1), fy = Math.min(Math.max((lat - SOUTH_LAT) / (NORTH_LAT - SOUTH_LAT), 0), 0.99999) * (p.rows - 1);
      const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, k = j * p.cols + i;
      return (array[k] * (1 - a) + array[k + 1] * a) * (1 - b) + (array[k + p.cols] * (1 - a) + array[k + p.cols + 1] * a) * b;
    };
    const wall = [], wallDepth = [], wallSure = [], wallIndex = [];
    for (const line of p.edges) for (let i = 0; i < line.length; i += 2) {
      const lon = line[i], lat = line[i + 1], k = wallDepth.length;
      wall.push(X(lon), 0, Z(lat), X(lon), 0, Z(lat));
      wallDepth.push(grid(p.top, lon, lat) / 10, grid(p.bottom, lon, lat) / 10);
      const known = grid(p.sure, lon, lat) / 255;
      wallSure.push(known, known);
      if (i + 2 < line.length) wallIndex.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
    const ones = new Float32Array(wallDepth.length).fill(1);
    const edge = add(new T.Mesh(geometry({ position: [wall, 3], aDepth: [wallDepth, 1], aCover: [ones, 1], aSure: [wallSure, 1], aSlope: [new Float32Array(ones.length * 2), 2] }, wallIndex), skin(2)), 4);
    plateMeshes.push(top, bottom, edge);
  }

  // ---- earthquakes
  const order = [...Array(data.total).keys()].sort((a, b) => data.mag[b] - data.mag[a]);
  const quakes = geometry({
    position: [order.flatMap(i => [X(data.lon[i]), data.depth[i], Z(data.lat[i])]), 3],
    aMag: [order.map(i => data.mag[i]), 1], aTime: [order.map(i => data.time[i]), 1], aClass: [order.map(i => depthClass(data.depth[i])), 1]
  });
  const q = {
    uT0: { value: 0 }, uT1: { value: 1e10 }, uOld: { value: 1 }, uGlow: { value: 0 }, uPx: { value: 1 }, uMinPx: { value: 1.25 }, uMinMag: { value: 0 },
    uSlice: { value: 150 }, uMute: { value: 0 }, uPick: { value: new T.Vector3(-1, 0, 1) }, uGrow: { value: 1 }, uRamp: { value: depthRamp.map(([, c]) => new T.Color(c)) }, uDepth: { value: depthRamp.map(([d]) => d) }, uOn: { value: [1, 1, 1, 1, 1] }
  };
  const solid = { alphaToCoverage: true };
  const far = add(new T.Points(quakes, material(S.quakeVertex, S.quakeFragment, { ...q, uPass: { value: 0 }, uGhost: { value: 0 } }, solid)), 2);
  const near = add(new T.Points(quakes, material(S.quakeVertex, S.quakeFragment, { ...q, uPass: { value: 1 }, uGhost: { value: 0 } }, solid)), 2);
  const ghost = add(new T.Points(quakes, material(S.quakeVertex, S.quakeFragment, { ...q, uPass: { value: 2 }, uGhost: { value: 0.18 } }, { ...clear, depthFunc: T.GreaterDepth })), 1);
  // Plates tint whatever is behind them, and the depth colors would no longer match the legend.
  // This pass puts part of each ball's own color back on top.
  const veil = add(new T.Points(quakes, material(S.quakeVertex, S.quakeFragment, { ...q, uPass: { value: 1 }, uGhost: { value: 0.62 } }, clear)), 5.5);
  const halo = add(new T.Points(quakes, material(S.quakeVertex, S.haloFragment, { ...q, uPass: { value: 3 } }, { ...clear, depthTest: false, blending: T.AdditiveBlending })), 10);

  // The tensors have true north. In a projection that is not quite the top of the map, so each ball turns with it.
  const m = !projected ? data.mechanisms : data.mechanisms.map(([i, kind, xx, yy, zz, xy, yz, xz]) => {
    const a = northAt(data.lon[i], data.lat[i]), c = Math.cos(a), s = Math.sin(a);
    return [i, kind, c * c * xx - 2 * c * s * xz + s * s * zz, yy, s * s * xx + 2 * c * s * xz + c * c * zz, c * xy - s * yz, s * xy + c * yz, c * s * (xx - zz) + (c * c - s * s) * xz];
  });
  const mechanisms = add(new T.Points(geometry({
    position: [m.flatMap(([i]) => [X(data.lon[i]), data.depth[i], Z(data.lat[i])]), 3],
    aMag: [m.map(([i]) => data.mag[i]), 1], aTime: [m.map(([i]) => data.time[i]), 1], aKind: [m.map(r => r[1]), 1],
    aDiag: [m.flatMap(r => r.slice(2, 5)), 3], aOff: [m.flatMap(r => r.slice(5, 8)), 3]
  }), material(S.mechVertex, S.mechFragment, { uT0: q.uT0, uT1: q.uT1, uPx: q.uPx, uMinMag: q.uMinMag, uGrow: q.uGrow, uKinds: { value: kindTint.map(c => new T.Color(c)) } }, solid)), 8);
  mechanisms.visible = false;

  // ---- fault patches of one earthquake
  const clock = { value: 1e4 }, slipFade = { value: 1 }, slipMax = { value: 1 }, slipOver = { value: 0 }, slipSolid = { value: 1 };
  const slip = add(new T.Mesh(new T.BufferGeometry(),
    material(S.ruptureVertex, S.ruptureFragment, { uClock: clock, uFade: slipFade, uSlipMax: slipMax, uOver: slipOver, uSolid: slipSolid, uSlipLow: color(slipTint[0]), uSlipMid: color(slipTint[1]), uSlipHigh: color(slipTint[2]) }, { ...clear, side: T.DoubleSide })), 6);
  slip.visible = false;
  let faultShown = null;
  function setFault(patches) {
    if (faultShown === patches) return;
    faultShown = patches;
    const at = [], size = [], start = [], rise = [], index = [];
    for (const r of patches) {
      const k = size.length;
      for (let c = 0; c < 4; c++) {
        at.push(X(r[c * 3]), r[c * 3 + 2], Z(r[c * 3 + 1]));
        size.push(r[12]);
        start.push(r[13]);
        rise.push(r[14]);
      }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    slip.geometry.dispose();
    slip.geometry = geometry({ position: [at, 3], aSlip: [size, 1], aStart: [start, 1], aRise: [rise, 1] }, index);
    // A rupture area comes without slip and has the value 1 everywhere. It gets the pink of half the scale, and
    // stays clear enough to see what lies behind it.
    const area = patches.every(r => r[12] === 1);
    slipMax.value = Math.max(...patches.map(r => r[12])) * (area ? 2 : 1);
    slipSolid.value = area ? 0.55 : 1;
    dirty = true;
  }
  setFault(data.fault(data.index(region.featured)).patches);

  // ---- coastline left at sea level
  const trace = { value: 0 }, gone = { value: 0.4 };
  const traceMesh = add(new T.Mesh(geometry({ position: [[W, 0, N, W, 0, B, E, 0, N, E, 0, B], 3] }, [0, 1, 2, 2, 1, 3]), material(S.traceVertex, S.traceFragment, { uTrace: trace, uGone: gone, uLine: { value: 0 } }, { ...clear, side: T.DoubleSide })), 6);
  const shore = [];
  for (const line of data.coast) for (let i = 2; i < line.length; i += 2) shore.push(X(line[i - 2]), 0, Z(line[i - 1]), X(line[i]), 0, Z(line[i + 1]));
  const shoreLines = add(new T.LineSegments(geometry({ position: [shore, 3] }), material(S.traceVertex, S.traceFragment, { uTrace: trace, uGone: gone, uLine: { value: 1 } }, clear)), 6);

  // ---- plate boundaries: a ribbon, with teeth on the side above a sinking plate
  const over = (lon, lat) => Object.values(data.plates).some(p => {
    const i = Math.round((lon - WEST_LON) * 10), j = Math.round((lat - SOUTH_LAT) * 10), k = j * p.cols + i;
    return i >= 0 && j >= 0 && i < p.cols && j < p.rows && p.cover[k] > 127 && p.sure[k] > 200 && p.top[k] > 150;
  });
  const ribbon = [], ribbonIndex = [];
  for (const { sub, line } of data.boundaries) {
    const pts = [];
    for (let i = 0; i < line.length; i += 2) pts.push([X(line[i]), Z(line[i + 1])]);
    let run = 0;
    for (const [i, p] of pts.entries()) {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / d, nz = (b[0] - a[0]) / d, k = ribbon.length / 3, half = sub ? 2.6 : 1.7;
      ribbon.push(p[0] + nx * half, 0, p[1] + nz * half, p[0] - nx * half, 0, p[1] - nz * half);
      if (i) ribbonIndex.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
    if (!sub) continue;
    const teeth = [];
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      run += d;
      if (run < 62 || d < 0.5) continue;
      run = 0;
      const tx = (b[0] - a[0]) / d, tz = (b[1] - a[1]) / d;
      const side = [1, -1].find(s => over(lonAt(b[0] - tz * s * 70), latAt(b[1] + tx * s * 70)));
      if (side) teeth.push([b[0] - tx * 11, b[1] - tz * 11, b[0] + tx * 11, b[1] + tz * 11, b[0] - tz * side * 19, b[1] + tx * side * 19]);
    }
    for (const t of teeth) {
      const k = ribbon.length / 3;
      ribbon.push(t[0], 0, t[1], t[2], 0, t[3], t[4], 0, t[5]);
      ribbonIndex.push(k, k + 1, k + 2);
    }
  }
  const boundaries = add(new T.Mesh(geometry({ position: [ribbon, 3], aDepth: [new Float32Array(ribbon.length / 3).fill(-1), 1] }, ribbonIndex),
    material(S.drapeVertex, S.drapeFragment, { uTint: color("#f3ead2"), uOpacity: { value: 0.9 }, uRaise: { value: 5 } }, { ...clear, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), 1);

  // ---- active faults, as thinner ribbons without teeth
  let faults = null;
  if (data.faults) {
    const strip = [], stripIndex = [];
    for (const line of data.faults) for (let i = 0; i < line.length; i += 2) {
      const a = Math.max(i - 2, 0), b = Math.min(i + 2, line.length - 2), [x, z] = [X(line[i]), Z(line[i + 1])];
      const dx = X(line[b]) - X(line[a]), dz = Z(line[b + 1]) - Z(line[a + 1]), d = Math.hypot(dx, dz) || 1, nx = -dz / d * 1.1, nz = dx / d * 1.1, k = strip.length / 3;
      strip.push(x + nx, 0, z + nz, x - nx, 0, z - nz);
      if (i) stripIndex.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
    faults = add(new T.Mesh(geometry({ position: [strip, 3], aDepth: [new Float32Array(strip.length / 3).fill(-1), 1] }, stripIndex),
      material(S.drapeVertex, S.drapeFragment, { uTint: color("#d3b0ff"), uOpacity: { value: 0.85 }, uRaise: { value: 4 } }, { ...clear, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })), 1);
  }

  // ---- volcanoes: a mountain with gullies and a crater, its smoke, and a line down to the plate
  const cones = new T.Group(), erupting = new T.InstancedBufferAttribute(new Float32Array(data.volcanoes.length * 3), 3), drift = { value: 0 };
  {
    const around = 44, up = 15, rows = up + 5, shape = [], hot = [], index = [];
    const gully = a => 0.5 * Math.sin(a * 7 + 0.6) + 0.3 * Math.sin(a * 11 + 2.1) + 0.2 * Math.sin(a * 17 + 4.0);
    for (let j = 0; j < rows; j++) for (let i = 0; i < around; i++) {
      const a = i / around * 2 * Math.PI, t = Math.min(j / up, 1), rim = 19 + 0.7 * Math.sin(a + 1) + 0.2 * Math.sin(a * 5);
      // The flanks are steep near the top and flatten toward the foot, as on a stratovolcano.
      let r = 3.3 + 6 * (1 - t) + 6 * (1 - t) ** 2.4, y = rim * t, h = t > 0.95 ? 0.18 : 0;
      r *= 1 + 0.15 * gully(a) * Math.sin(Math.PI * Math.min(t * 0.95 + 0.05, 1)) ** 0.8;
      if (j === 0) y = 0.9;
      if (j > up) {
        // Over the rim and down into the crater.
        const d = (j - up) / 4;
        r = 3.3 * (1 - d) + 0.02;
        y = rim - 4 * Math.sin(d * Math.PI / 2);
        h = 0.55 + 0.45 * d;
      }
      shape.push(Math.cos(a) * r, y, Math.sin(a) * r);
      hot.push(h);
      const k = j * around, n = (i + 1) % around;
      if (j < rows - 1) index.push(k + i, k + around + i, k + n, k + n, k + around + i, k + around + n);
    }
    const mountain = geometry({ position: [shape, 3], aHot: [hot, 1] }, index);
    mountain.computeVertexNormals();
    const foot = [], footIndex = [];
    // The second number is not a height here: it runs from 0 at the foot to 1 where the shade ends.
    for (let j = 0; j < 7; j++) for (let i = 0; i < 40; i++) {
      const a = i / 40 * 2 * Math.PI, r = 13.5 + 11 * j / 6, k = j * 40, n = (i + 1) % 40;
      foot.push(Math.cos(a) * r, j / 6, Math.sin(a) * r);
      if (j < 6) footIndex.push(k + i, k + 40 + i, k + n, k + n, k + 40 + i, k + 40 + n);
    }
    const spots = new T.InstancedBufferAttribute(new Float32Array(data.volcanoes.flatMap((v, i) => [X(v.lon), Z(v.lat), i * 2.4])), 3);
    const many = g => {
      const copy = new T.InstancedBufferGeometry();
      copy.index = g.index;
      for (const name of Object.keys(g.attributes)) copy.setAttribute(name, g.attributes[name]);
      copy.setAttribute("iAt", spots);
      copy.setAttribute("iNow", erupting);
      copy.instanceCount = data.volcanoes.length;
      return copy;
    };
    const shared = { uFlat: { value: 0 }, uReach: { value: 1e5 } };
    for (const [g, vertex, fragment, order, options] of [
      [mountain, S.volcanoVertex, S.volcanoFragment, 1, { polygonOffset: true, polygonOffsetUnits: -40 }],
      [geometry({ position: [[-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3] }, [0, 1, 2, 2, 1, 3]), S.smokeVertex, S.smokeFragment, 7, { ...clear, side: T.DoubleSide }],
      [geometry({ position: [foot, 3] }, footIndex), S.footVertex, S.footFragment, 0.5, { ...clear, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }]
    ]) {
      const mesh = new T.Mesh(many(g), material(vertex, fragment, { ...shared, uDrift: drift }, options));
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      cones.add(mesh);
    }
    cones.shared = shared;
    scene.add(cones);
  }
  const drops = [], dropDepth = [];
  for (const v of data.volcanoes) if (v.slab) {
    drops.push(X(v.lon), 0, Z(v.lat), X(v.lon), 0, Z(v.lat));
    dropDepth.push(-1, v.slab);
  }
  const dropLines = add(new T.LineSegments(geometry({ position: [drops, 3], aDepth: [dropDepth, 1] }), material(S.drapeVertex, S.drapeFragment, { uTint: color("#ff9a78"), uOpacity: { value: 0.65 }, uRaise: { value: 0 } }, clear)), 6);

  // ---- line from the selected earthquake up to the surface, or from a volcano down to the plate
  const stem = add(new T.LineSegments(geometry({ position: [new Float32Array(6), 3], aDepth: [new Float32Array(2), 1] }), material(S.drapeVertex, S.drapeFragment, { uTint: color("#ffffff"), uOpacity: { value: 0.8 }, uRaise: { value: 0 } }, clear)), 9);
  stem.visible = false;

  // ---- cut
  const state = { lift: 0, land: 1, scale: 1, cut: { on: false, az: 90, offset: 0 }, view: "3d", cutLine: false };
  const center = [0, 0];
  // az is the compass direction of the section line. The side it faces is taken away.
  const cutNormal = az => [Math.cos(az * rad), Math.sin(az * rad)];
  function chord(az, offset) {
    const [nx, nz] = cutNormal(az), c = nx * center[0] + nz * center[1] + offset, hits = [];
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4], da = nx * a.x + nz * a.y - c, db = nx * b.x + nz * b.y - c;
      if (da * db < 0) hits.push([mix(a.x, b.x, da / (da - db)), mix(a.y, b.y, da / (da - db))]);
    }
    if (hits.length < 2) return null;
    // Left to right as seen from the side that was taken away.
    return hits.sort((p, r) => (p[0] - r[0]) * nz - (p[1] - r[1]) * nx);
  }
  function applyCut() {
    const { on, az, offset } = state.cut, [nx, nz] = cutNormal(az), ends = chord(az, offset);
    const active = on && ends && state.view !== "map";
    u.uCut.value.set(nx, nz, nx * center[0] + nz * center[1] + offset, active ? 1 : 0);
    cutFace.visible = cutRim.visible = Boolean(active);
    cutLine.visible = Boolean(on && ends && state.view === "map");
    if (ends) {
      cutEnds.uA.value.set(...ends[0]);
      cutEnds.uB.value.set(...ends[1]);
      const at = cutLine.geometry.attributes.position;
      for (let i = 0; i < at.count; i++) at.setXYZ(i, mix(ends[0][0], ends[1][0], i / (at.count - 1)), 0, mix(ends[0][1], ends[1][1], i / (at.count - 1)));
      at.needsUpdate = true;
    }
    state.ends = ends;
    dirty = true;
  }

  // ---- camera: a target, a direction, the height in km that fits on the screen, and a lens
  const target = new T.Vector3();
  const inset = { left: 0, right: 0, top: 0, bottom: 0 };
  const free = () => ({ w: Math.max(stage.clientWidth - inset.left - inset.right, 200), h: Math.max(stage.clientHeight - inset.top - inset.bottom, 160) });
  function pose(shot) {
    // shot.size is the height in km to show, but a narrow window needs more height to fit shot.wide.
    const { w, h } = free(), size = Math.max(shot.size, (shot.wide || 0) * h / w) * stage.clientHeight / h;
    return { x: shot.at[0], y: shot.at[1], z: shot.at[2], turn: shot.turn * rad, tilt: shot.tilt * rad, size, fov: shot.fov || 30 };
  }
  function place(p) {
    const distance = p.size / (2 * Math.tan(p.fov * rad / 2));
    target.set(p.x, p.y, p.z);
    camera.fov = p.fov;
    camera.position.set(p.x + distance * Math.sin(p.tilt) * Math.sin(p.turn), p.y + distance * Math.cos(p.tilt), p.z + distance * Math.sin(p.tilt) * Math.cos(p.turn));
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    nav.controls.target.copy(target);
    lens();
    dirty = true;
  }
  function lens() {
    const distance = camera.position.distanceTo(target.set(0, -200, 0));
    camera.near = Math.max(distance - 2300, distance * 0.002, 2);
    camera.far = distance + 2300;
    const w = stage.clientWidth, h = stage.clientHeight;
    camera.aspect = w / h;
    // Shift the picture so its middle is the middle of the area that no panel covers.
    camera.setViewOffset(w, h, (inset.right - inset.left) / 2, (inset.bottom - inset.top) / 2, w, h);
    q.uPx.value = h * ratio / (2 * Math.tan(camera.fov * rad / 2));
    q.uMinPx.value = (state.view === "section" ? 1.7 : 1.25) * ratio;
  }
  function current() {
    const to = nav.controls.target, v = camera.position.clone().sub(to), d = v.length();
    return { x: to.x, y: to.y, z: to.z, turn: Math.atan2(v.x, v.z), tilt: Math.acos(Math.min(Math.max(v.y / d, -1), 1)), size: 2 * d * Math.tan(camera.fov * rad / 2), fov: camera.fov };
  }

  const ray = { hit: new T.Vector3(), best: new T.Vector3() };
  function pickSurface(raycaster) {
    const { origin: o, direction: d } = raycaster.ray;
    let near = Infinity;
    const consider = (t, test) => {
      if (!(t > 0) || t >= near) return;
      ray.hit.copy(o).addScaledVector(d, t);
      if (ray.hit.x < W || ray.hit.x > E || ray.hit.z < N || ray.hit.z > B || !test(ray.hit)) return;
      near = t;
      ray.best.copy(ray.hit);
    };
    const cut = u.uCut.value, kept = p => cut.w < 0.5 || cut.x * p.x + cut.y * p.z <= cut.z + 0.5;
    consider((u.uLift.value * u.uLand.value - o.y) / d.y, kept);
    if (cut.w > 0.5) consider((cut.z - cut.x * o.x - cut.y * o.z) / (cut.x * d.x + cut.y * d.z), p => p.y < 30 && p.y > -FLOOR * u.uScale.value);
    consider((-FLOOR * u.uScale.value - o.y) / d.y, () => true);
    return near < Infinity ? ray.best.clone() : null;
  }
  const nav = createNavControls(camera, canvas, {
    bounds: new T.Box3(new T.Vector3(W, -FLOOR, N), new T.Vector3(E, 400, B)),
    pick: pickSurface,
    minPolar: 40 * rad,
    flyFilter: () => state.view !== "map",
    keyTarget: canvas,
    label: canvas.getAttribute("aria-label"),
    home: () => {
      const p = goal || current(), distance = p.size / (2 * Math.tan(p.fov * rad / 2));
      return { target: new T.Vector3(p.x, p.y, p.z), position: new T.Vector3(p.x + distance * Math.sin(p.tilt) * Math.sin(p.turn), p.y + distance * Math.cos(p.tilt), p.z + distance * Math.sin(p.tilt) * Math.cos(p.turn)) };
    }
  });
  nav.controls.maxDistance = Infinity;
  // Section and Map use a very long lens with almost no perspective, so distances can be measured.
  // That only holds straight on. Once a drag turns the block, change to the normal lens.
  const facing = p => new T.Vector3(Math.sin(p.tilt) * Math.sin(p.turn), Math.cos(p.tilt), Math.sin(p.tilt) * Math.cos(p.turn));
  nav.controls.addEventListener("change", () => {
    dirty = true;
    if (tween || !goal || camera.fov > 3) return;
    const p = current();
    if (facing(p).angleTo(facing(goal)) < 1.5 * rad) return;
    state.view = "3d";
    place({ ...p, fov: 30 });
    applyCut();
    onTurn();
  });
  nav.controls.addEventListener("start", () => onMove());

  // ---- one tween moves the camera, the lift, the depth scale and the cut together
  let tween = null, goal = null;
  function go(shot, change = {}, duration = 1700) {
    const from = { pose: current(), lift: state.lift, land: state.land, scale: state.scale, cut: { ...state.cut } };
    if (shot) goal = pose(shot);
    const to = { pose: shot ? goal : from.pose, lift: change.lift ?? state.lift, land: change.land ?? state.land, scale: change.scale ?? state.scale, cut: { ...state.cut, ...change.cut } };
    // A cut that was off slides in from the edge instead of appearing.
    if (to.cut.on && !from.cut.on) from.cut = { on: true, az: to.cut.az, offset: OUT };
    const closing = !to.cut.on && from.cut.on;
    if (closing) to.cut = { on: true, az: from.cut.az, offset: OUT };
    let turn = to.pose.turn - from.pose.turn;
    turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    tween = { from, to, turn, closing, moves: Boolean(shot), start: performance.now(), duration: reduced.matches ? 0 : duration };
    if (shot) nav.setEnabled(false);
    dirty = true;
  }
  function advance(now) {
    const { from, to, turn, closing, moves } = tween, t = tween.duration ? Math.min((now - tween.start) / tween.duration, 1) : 1, k = ease(t);
    state.lift = u.uLift.value = mix(from.lift, to.lift, k);
    state.land = u.uLand.value = mix(from.land, to.land, k);
    state.scale = u.uScale.value = mix(from.scale, to.scale, k);
    state.cut = { on: to.cut.on, az: mix(from.cut.az, to.cut.az, k), offset: mix(from.cut.offset, to.cut.offset, k) };
    if (t === 1 && closing) state.cut.on = false;
    applyCut();
    if (moves) {
      const a = from.pose, b = to.pose;
      place({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k), turn: a.turn + turn * k, tilt: mix(a.tilt, b.tilt, k), size: Math.exp(mix(Math.log(a.size), Math.log(b.size), k)), fov: Math.exp(mix(Math.log(a.fov), Math.log(b.fov), k)) });
    }
    if (t === 1) {
      tween = null;
      nav.setEnabled(true);
    }
  }

  const eye = new T.Vector3();
  const view3d = () => state.view !== "section";
  function draw() {
    lens();
    camera.updateMatrixWorld();
    const lifted = Math.min(state.lift / 60, 1), flat = state.view === "map";
    const { land } = state, solidLand = land > 0.99;
    water.value = (1 - lifted) * land;
    trace.value = Math.max(lifted, 1 - land);
    traceMesh.visible = shoreLines.visible = !flat && (trace.value > 0 || u.uCut.value.w > 0.5);
    ghost.visible = lifted < 1 && land > 0.5 && !flat;
    surface.visible = land > 0.02;
    for (const o of [surface, cutRim, frontRim, ...sides.map(s => s.rim)]) o.material.transparent = !solidLand;
    // On a section the plates behind the face would hide it.
    plateOpacity.value = view3d() ? 1 : 0.4;
    far.visible = u.uCut.value.w > 0.5;
    // three.js draws see-through objects after solid ones, whatever their order says. On a cut the
    // earthquakes must come after the see-through face, so they join the see-through group.
    near.renderOrder = far.visible ? 8 : 2;
    near.material.transparent = mechanisms.material.transparent = far.visible;
    near.material.depthTest = !flat;
    mechanisms.material.depthTest = !flat;
    for (const { rim, wall, middle } of sides) {
      const outward = eye.set(camera.position.x - middle.x, 0, camera.position.z - middle.y).dot(new T.Vector3(middle.x, 0, middle.y)) < 0;
      wall.visible = outward && !flat;
      rim.visible = !flat;
    }
    cones.shared.uFlat.value = flat ? 1 : 0;
    cones.shared.uReach.value = view3d() ? 1e5 : q.uSlice.value;
    // On a cut the near earthquakes already lie on top, so the veil is for the far ones.
    veil.renderOrder = far.visible ? 7.5 : 5.5;
    veil.material.uniforms.uPass.value = far.visible ? 0 : 1;
    veil.visible = !flat && plates.value > 0 && !mechanisms.visible;
    renderer.render(scene, camera);
    onDraw();
  }

  // Draw only when something changed. If frames are slow while things move, use fewer pixels.
  let slow = 0, last = 0;
  function frame(now) {
    const moving = Boolean(tween) || nav.busy;
    if (tween) advance(now);
    else nav.update();
    api.tick?.(now);
    // Shaking fades in and out over a third of a second.
    const goalOn = shake.to || 0, on = shake.uShakeOn.value;
    if (on !== goalOn) {
      const by = reduced.matches ? 1 : Math.min(now - last, 60) / 350;
      shake.uShakeOn.value = goalOn > on ? Math.min(on + by, 1) : Math.max(on - by, 0);
      dirty = true;
    }
    if (dirty) {
      dirty = false;
      if (moving && now - last < 200) {
        slow = slow * 0.9 + (now - last) * 0.1;
        if (slow > 34 && ratio > 0.8) {
          ratio = Math.max(0.75, ratio * 0.82);
          slow = 20;
          renderer.setPixelRatio(ratio);
        }
      }
      draw();
    }
    last = now;
    requestAnimationFrame(frame);
  }

  const point = new T.Vector3();
  const api = {
    state, camera, nav, uniforms: q, go, applyCut, chord, cutNormal, setFault, inset,
    clock, slipFade, dim, plateOpacity, gone,
    redraw() { dirty = true; },
    // Finish a move at once, so that a slider does not fight the animation.
    settle() { if (tween) { tween.duration = 0; advance(performance.now()); } },
    // Fade the land without stopping a camera move that is under way.
    fadeLand(land) { if (tween) tween.to.land = land; else go(null, { land }, 700); },
    setRelief(texture) {
      texture.colorSpace = T.SRGBColorSpace;
      texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      relief.value = texture;
      dirty = true;
    },
    show(name, on) {
      ({
        plates: () => { for (const mesh of plateMeshes) mesh.visible = on; plates.value = on ? 1 : 0; },
        volcanoes: () => { cones.visible = on; },
        drops: () => { dropLines.visible = on; },
        mechanisms: () => { mechanisms.visible = on; q.uMute.value = on ? 0.93 : 0; q.uPick.value.x = -1; },
        boundaries: () => { boundaries.visible = on; },
        faults: () => { if (faults) faults.visible = on; },
        slip: () => { slip.visible = on; },
        halo: () => { halo.visible = on; }
      })[name]();
      dirty = true;
    },
    // A line from the surface down to a depth, or no line for null.
    setStem(lon, lat, depth) {
      stem.visible = lon !== null;
      if (stem.visible) {
        const at = stem.geometry.attributes;
        at.position.setXYZ(0, X(lon), 0, Z(lat));
        at.position.setXYZ(1, X(lon), 0, Z(lat));
        at.aDepth.setX(0, -1);
        at.aDepth.setX(1, depth);
        at.position.needsUpdate = at.aDepth.needsUpdate = true;
      }
      dirty = true;
    },
    // Darken every earthquake but one, or none of them for -1. With a fault on the map the balls
    // shrink, and a small fault is drawn over them, or it would be lost among them.
    focus(i, fault, over) {
      q.uMute.value = i >= 0 ? 0.86 : mechanisms.visible ? 0.93 : 0;
      q.uPick.value.set(i >= 0 ? data.time[i] : -1, i >= 0 ? data.mag[i] : 0, fault ? 0.36 : 1);
      slipOver.value = over ? 1 : 0;
      slip.material.depthTest = !over;
      dirty = true;
    },
    // How each volcano looks: three numbers for each, as in iNow in the shader. drift moves the smoke.
    setEruptions(values, at) {
      erupting.array.set(values);
      erupting.needsUpdate = true;
      drift.value = at;
      dirty = true;
    },
    // Scene position of the foot and the top of a volcano. On the map the cones lie down.
    cone(v) {
      const x = X(v.lon), z = Z(v.lat), y = api.height(v.lon, v.lat, null);
      return state.view === "map" ? [[x, y, z + 11], [x, y, z - 8]] : [[x, y, z], [x, y + 14.25, z]];
    },
    // Take away the lifted surface on the near side of a line, to see what is below it.
    // turn is the direction the line faces, in degrees, and it passes through x and z.
    setFront(line) {
      u.uFront.value.w = line ? 1 : 0;
      frontRim.visible = Boolean(line);
      if (line) {
        const nx = Math.sin(line.turn * rad), nz = Math.cos(line.turn * rad), c = nx * line.x + nz * line.z;
        const ends = chord(Math.atan2(nz, nx) / rad, c - nx * center[0] - nz * center[1]);
        u.uFront.value.set(nx, nz, c, ends ? 1 : 0);
        frontRim.visible = Boolean(ends);
        if (ends) { frontEnds.uA.value.set(...ends[0]); frontEnds.uB.value.set(...ends[1]); }
      }
      dirty = true;
    },
    // Paint a ShakeMap grid on the land, or fade it out for null.
    setShaking(grid) {
      shake.to = grid ? 1 : 0;
      if (!grid) { dirty = true; return; }
      shake.uShake.value?.dispose();
      const t = new T.DataTexture(grid.codes, grid.cols, grid.rows, T.RedFormat, T.UnsignedByteType);
      t.minFilter = t.magFilter = T.LinearFilter;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      const { lon0, lat0, step, cols: nc, rows: nr } = grid;
      shake.uShake.value = t;
      shake.uShakeSize.value.set(nc, nr);
      shake.uShakeBox.value.set(X(lon0), Z(lat0), X(lon0 + step * (nc - 1)), Z(lat0 + step * (nr - 1)));
      shake.uShakeOn.value = reduced.matches ? 1 : Math.min(shake.uShakeOn.value, 0.15);
      dirty = true;
    },
    liftTo(km) {
      state.lift = u.uLift.value = km;
      dirty = true;
      return km;
    },
    // Scene height of a depth at a place, or of the lifted surface when depth is null.
    height: (lon, lat, depth) => depth === null ? (data.elevation(lon, lat) * RELIEF + state.lift) * state.land : data.yAt(lon, lat, depth, RELIEF, state.scale),
    screen(x, y, z) {
      point.set(x, y, z).project(camera);
      return [(point.x + 1) / 2 * stage.clientWidth, (1 - point.y) / 2 * stage.clientHeight, point.z];
    },
    // True when the land lies between the camera and a point.
    covered(x, y, z) {
      const c = camera.position, sheet = state.lift, cut = u.uCut.value;
      if (state.land < 0.5 || (c.y - sheet) * (y - sheet) >= 0 || Math.abs(y - sheet) < 4) return false;
      const t = (c.y - sheet) / (c.y - y), px = c.x + (x - c.x) * t, pz = c.z + (z - c.z) * t;
      return px > W && px < E && pz > N && pz < B && !(cut.w > 0.5 && cut.x * px + cut.y * pz > cut.z);
    },
    sheetHidden: (x, z) => u.uFront.value.w > 0.5 && u.uFront.value.x * x + u.uFront.value.y * z > u.uFront.value.z,
    hidden: (x, z) => u.uCut.value.w > 0.5 && u.uCut.value.x * x + u.uCut.value.y * z > u.uCut.value.z + 0.01,
    jump(shot, change) {
      go(shot, change, 0);
      tween.duration = 0;
      advance(performance.now());
    },
    start() { requestAnimationFrame(frame); },
    get goal() { return goal; },
    get moving() { return Boolean(tween); },
    renderer
  };

  new ResizeObserver(() => {
    renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    dirty = true;
  }).observe(stage);
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  api.show("halo", false);
  api.show("drops", false);
  place({ x: 0, y: 0, z: 0, turn: 0.1, tilt: 0.8, size: 1800, fov: 30 });
  return api;
}
