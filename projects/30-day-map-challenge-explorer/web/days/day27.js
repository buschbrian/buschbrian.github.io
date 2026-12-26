// Day 27 (shading the land): the San Rafael Swell as a block on its own ground, cut open, with the worn-away layers above it.
// Shaders, model and layer colors come from /projects/san-rafael-swell/; the grids are the coarser assets/explore/day27.bin.
// Units: kilometers, x = east, z = south, y up from 1,700 m at 4x, centered on the map.

const SWELL = "/projects/san-rafael-swell/";
const LIFT = 4, FLOOR = -1050, PEAK = 3900, CUT = 360, SIDE = 700, TOP = 12;
const BLOCK = 100, ROCK_CELL = 500; // m, from day27_grid.py
const PAPER = "#ece7da";

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day27.bin"];

export default async function build(ctx) {
  const { THREE, $, fmt, json } = ctx;
  const [{ DATUM, faceFragment, faceVertex, landFragment, landVertex }, { model, restored, stateAt, FT, TODAY }, { ROCK, LABELS }, { unpack }, { data2d, halves, heights }, full, buffer] =
    await Promise.all([
      import(SWELL + "shaders.js"), import(SWELL + "model.js"), import(SWELL + "places.js"),
      import("/projects/lake-bonneville/model.js"), import("/projects/lake-bonneville/grids.js"),
      json(SWELL + "data/swell.json"), ctx.buffer("assets/explore/day27.bin"),
    ]);

  const ratio = BLOCK / full.cell, cols = Math.floor(full.cols / ratio), rows = Math.floor(full.rows / ratio);
  const every = ROCK_CELL / full.grid, gridCols = Math.floor((full.gridCols - 1) / every) + 1, gridRows = Math.floor((full.gridRows - 1) / every) + 1;
  const info = { ...full, cols, rows, cell: BLOCK, grid: ROCK_CELL, gridCols, gridRows };
  const bytes = new Uint8Array(buffer), n = cols * rows, m = gridCols * gridRows * info.layers;
  if (bytes.length !== n * 3 + m * 2) throw new Error("Incomplete Day 27 grid");
  const height = Float32Array.from(unpack(bytes.subarray(0, n * 2), cols, rows), (v) => info.base + v);
  const rock = bytes.slice(n * 2, n * 3);
  const tops = Float32Array.from(unpack(bytes.subarray(n * 3), gridCols, gridRows * info.layers), (v) => v + info.low);
  const data = model({ info, height, rock, tops, flat: tops });

  const width = cols * BLOCK / 1000, depth = rows * BLOCK / 1000, west = -width / 2, north = -depth / 2;
  const mapX = (x) => (x - west) * 1000, mapY = (z) => (z - north) * 1000;
  const lift = (h) => (h - DATUM) / 1000 * LIFT;

  // ---- textures, as the full scene makes them ----
  const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const slope = new Uint8Array(n * 2), paint = new Uint8Array(n * 4), colors = ROCK.map(([, hex]) => rgb(hex));
  const code = (v) => Math.round(128 + 127 * Math.sign(v) * Math.sqrt(Math.min(1, Math.abs(v) / 2)));
  for (let r = 0, i = 0; r < rows; r++) {
    const up = r ? cols : 0, down = r < rows - 1 ? cols : 0;
    for (let c = 0; c < cols; c++, i++) {
      const w = c ? 1 : 0, e = c < cols - 1 ? 1 : 0;
      slope[2 * i] = code((height[i + e] - height[i - w]) / ((e + w) * BLOCK));
      slope[2 * i + 1] = code((height[i + down] - height[i - up]) / ((down + up) / cols * BLOCK));
      paint.set([...colors[rock[i]], 255], 4 * i);
    }
  }
  const smooth = (t) => Object.assign(t, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
  const stack = new THREE.DataArrayTexture(halves(tops), gridCols, gridRows, info.layers);
  Object.assign(stack, { format: THREE.RedFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true });
  const square = (hex) => new THREE.Vector3(...rgb(hex).map((v) => (v / 255) ** 2));
  const uniforms = {
    uHeight: { value: heights(height, cols, rows, (h) => h - DATUM) },
    uNormal: { value: smooth(data2d(slope, cols, rows, THREE.RGFormat, THREE.UnsignedByteType)) },
    uColor: { value: smooth(data2d(paint, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType)) },
    uRamp: { value: data2d(new Uint8Array([200, 190, 170, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType) },
    uTops: { value: stack }, uFlat: { value: stack }, uRock: { value: ROCK.map(([, hex]) => square(hex)) },
    uFrame: { value: new THREE.Vector4(west, north, width, depth) }, uCoarse: { value: new THREE.Vector3(gridCols, gridRows, ROCK_CELL / 1000) },
    uCell: { value: BLOCK / 1000 }, uState: { value: new THREE.Vector4(TOP, 1, 1, 1) }, uLift: { value: LIFT }, uCut: { value: new THREE.Vector3(0, 0, 1e6) },
    uFloor: { value: FLOOR }, uTone: { value: 0 }, uHaze: { value: 200 }, uGhost: { value: 1 }, uPaper: { value: square(PAPER.slice(1)) },
    uSun: { value: new THREE.Vector3(-0.72, 0.66, 0.22).normalize() }, uEnds: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
  };

  // The full scene's shaders write display color for their own canvas. The explorer's target is linear.
  const linear = (source) => source.replace("void main()", "void draw()")
    + "\nvoid main() {\n  draw();\n  gl_FragColor.rgb *= gl_FragColor.rgb;\n  #include <colorspace_fragment>\n}";
  const material = (vertexShader, fragment, more) => new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader: linear(fragment), ...more });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAPER);

  // ---- the ground: 8 x 8 squares of 64 cells, drawn by the full scene's vertex shader ----
  {
    const grid = 64, size = Math.max(width, depth) / 8, position = [], index = [], node = [];
    for (let j = 0; j <= grid; j++) for (let i = 0; i <= grid; i++) position.push(i, j, 0);
    for (let j = 0; j < grid; j++) for (let i = 0; i < grid; i++) {
      const a = j * (grid + 1) + i, b = a + grid + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) node.push(west + i * size, north + j * size, size, 1e9);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("aNode", new THREE.InstancedBufferAttribute(new Float32Array(node), 4));
    g.setIndex(index);
    g.instanceCount = 64;
    const land = new THREE.Mesh(g, material(landVertex, landFragment, { side: THREE.DoubleSide }));
    land.frustumCulled = false;
    scene.add(land);
  }

  // ---- four sides, the face of the cut and the missing rock above it ----
  const corners = [], face = [], index = [];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i <= SIDE; i++) for (const v of [0, 1]) { corners.push(i / SIDE, v, 0); face.push(f); }
    for (let i = 0; i < SIDE; i++) { const a = (f * (SIDE + 1) + i) * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const strip = (from, count, more) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
    g.setAttribute("aFace", new THREE.Float32BufferAttribute(face, 1));
    g.setIndex(index);
    g.setDrawRange(from * SIDE * 6, count * SIDE * 6);
    const mesh = new THREE.Mesh(g, material(faceVertex, faceFragment, { side: THREE.DoubleSide, ...more }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const east = west + width, south = north + depth;
  [[west, south, east, south], [east, south, east, north], [east, north, west, north], [west, north, west, south]].forEach((e, i) => uniforms.uEnds.value[i].set(...e));
  strip(0, 4);
  const wall = strip(4, 1), ghost = strip(5, 1, { transparent: true, depthWrite: false });

  {
    const floor = lift(FLOOR);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.4, depth * 1.4), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { extent: { value: new THREE.Vector2(width / 2, depth / 2) }, uCut: uniforms.uCut },
      vertexShader: "varying vec2 vAt; void main() { vAt = (modelMatrix * vec4(position, 1.0)).xz; gl_Position = projectionMatrix * viewMatrix * vec4(vAt.x, modelMatrix[3].y, vAt.y, 1.0); }",
      fragmentShader: `uniform vec2 extent; uniform vec3 uCut; varying vec2 vAt;
        void main() {
          vec2 from = vAt - 1.5;
          float away = length(max(abs(from) - extent + 3.0, 0.0)) - 3.0;
          float kept = 1.0 - smoothstep(-1.0, 7.0, dot(from, uCut.xy) - uCut.z);
          gl_FragColor = vec4(0.05, 0.035, 0.02, 0.2 * kept * (1.0 - smoothstep(-2.0, 8.0, away)));
          #include <colorspace_fragment>
        }`,
    }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(1.5, floor - 0.6, 1.5);
    scene.add(shadow);
  }

  // ---- the cut: a plane across the Swell that moves north ----
  const RAD = Math.PI / 180;
  const along = [Math.sin(118 * RAD), -Math.cos(118 * RAD)], across = [-along[1], along[0]];
  const reach = [[west, north], [east, north], [east, south], [west, south]].map(([x, z]) => x * across[0] + z * across[1]);
  const near = Math.max(...reach), far = Math.min(...reach);
  function cutEnds(d) {
    const px = across[0] * d, pz = across[1] * d;
    let from = -1e9, to = 1e9;
    for (const [p, a, low, high] of [[px, along[0], west, east], [pz, along[1], north, south]]) {
      const u = (low - p) / a, v = (high - p) / a;
      from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v));
    }
    to = Math.max(from, to);
    return [px + along[0] * from, pz + along[1] * from, px + along[0] * to, pz + along[1] * to];
  }
  const cutAway = (x, z) => x * across[0] + z * across[1] > uniforms.uCut.value.z;

  let cut = CUT, target = 0, shown = 0, state = stateAt(TODAY, info.thickness);
  function apply() {
    state = shown > 0 ? restored(shown) : stateAt(TODAY, info.thickness);
    uniforms.uState.value.set(state.layer, state.bend, state.real, state.wear);
    const d = cut ? near + (far - near) * cut / 1000 : 1e6;
    uniforms.uCut.value.set(across[0], across[1], d);
    wall.visible = ghost.visible = cut > 0;
    if (cut) for (const i of [4, 5]) uniforms.uEnds.value[i].set(...cutEnds(d));
    for (const l of world.labels) {
      l.p.y = lift(data.heightAt(state, l.x, l.y)) + 0.5;
      // Names belong to today's ground.
      l.maxDist = shown > 0 || cutAway(l.p.x, l.p.z) ? -1 : undefined;
    }
    world.pickRev++;
  }

  // ---- hover: march along the sight line until it goes under the surface ----
  const box = new THREE.Box3(new THREE.Vector3(west, lift(FLOOR), north), new THREE.Vector3(east, lift(4600), south));
  const enter = new THREE.Vector3();
  function hit(ray) {
    if (!ray.intersectBox(box, enter)) return null;
    const { origin, direction } = ray, start = box.containsPoint(origin) ? 0 : enter.distanceTo(origin);
    const at = (d) => [origin.x + direction.x * d, origin.y + direction.y * d, origin.z + direction.z * d];
    const under = (d) => {
      const [x, y, z] = at(d);
      if (cutAway(x, z) || y < lift(FLOOR)) return false;
      const h = data.heightAt(state, mapX(x), mapY(z));
      return h !== null && y < lift(h);
    };
    const step = 0.2;
    for (let d = start + 0.001; d < start + 160; d += step) {
      if (!under(d)) continue;
      let a = d - step, b = d;
      for (let i = 0; i < 10; i++) under((a + b) / 2) ? b = (a + b) / 2 : a = (a + b) / 2;
      const [x, y, z] = at(b), mx = mapX(x), my = mapY(z), h = y / LIFT * 1000 + DATUM, top = data.heightAt(state, mx, my);
      return { x: mx, y: my, h, top, d: b, face: top - h > 40 };
    }
    return null;
  }
  // The faint wall above the cut: where the sight line crosses the cut plane, between the ground and the Mancos Shale.
  function faint(ray) {
    if (!cut) return null;
    const rate = ray.direction.x * across[0] + ray.direction.z * across[1];
    const d = (uniforms.uCut.value.z - ray.origin.x * across[0] - ray.origin.z * across[1]) / rate;
    if (!(d > 0)) return null;
    const { x, y, z } = ray.at(d, new THREE.Vector3()), mx = mapX(x), my = mapY(z), h = y / LIFT * 1000 + DATUM;
    const under = data.heightAt(state, mx, my);
    if (under === null || h <= under || h > data.topOf(TOP, mx, my)) return null;
    return { x: mx, y: my, h, d };
  }
  const round = (v, step) => fmt(Math.round(v / step) * step);
  function tip(spot) {
    const ground = data.ground(spot.x, spot.y), bare = spot.top - ground.h < 5;
    const k = !spot.face && (shown === 0 || bare) ? ground.rock : data.layerAt(spot.h - (spot.face ? 0 : 2), spot.x, spot.y);
    const lines = [`<b>${ROCK[k][0]}</b>`, ROCK[k][2]];
    if (spot.face) {
      lines.push(spot.h > 0 ? `${round(spot.h / FT, 100)} ft above sea level` : `${round(-spot.h / FT, 100)} ft below sea level`);
      lines.push(spot.h > ground.h ? "Put back by the fitted fold, an estimate" : "Below ground, from the fitted fold");
    } else {
      if (!bare) lines.push(`With that rock back, about ${round(spot.top / FT, 100)} ft (estimate)`);
      lines.push(`Ground about ${round(ground.h / FT, 10)} ft today (100 m average)`);
      const missing = data.topOf(TOP, spot.x, spot.y) - ground.h;
      if (shown === 0 && missing > 60) lines.push(`About ${round(missing / FT, 100)} ft of rock is gone above it`);
    }
    return lines.filter(Boolean).join("<br>");
  }

  // ---- view: the whole block, fitted to the part of the window that no panel covers ----
  function fit() {
    const W = innerWidth, H = innerHeight, phone = W <= 720;
    const free = phone ? { left: 6, right: W - 6, top: 240, bottom: H * 0.64 - 40 } : W < H ? { left: 24, right: W - 24, top: 110, bottom: H - 420 } : { left: 30, right: W - 366, top: 90, bottom: H - 110 };
    const cam = new THREE.PerspectiveCamera(34, W / H, 1, 2000), turn = 24 * RAD, pitch = (phone ? 34 : 20) * RAD;
    const out = new THREE.Vector3(-Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch));
    const d = near + (far - near) * CUT / 1000, [x0, z0, x1, z1] = cutEnds(d);
    const spots = [...[[west, north], [east, north], [east, south], [west, south]].filter(([x, z]) => x * across[0] + z * across[1] < d), [x0, z0], [x1, z1]];
    const lookAt = new THREE.Vector3(), p = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
    let dist = 220;
    for (let pass = 0; pass < 10; pass++) {
      cam.position.copy(lookAt).addScaledVector(out, dist);
      cam.lookAt(lookAt);
      cam.updateMatrixWorld();
      let left = 1e9, rightmost = -1e9, top = 1e9, bottom = -1e9;
      for (const [x, z] of spots) for (const y of [lift(FLOOR), lift(PEAK)]) {
        p.set(x, y, z).project(cam);
        const px = (p.x + 1) * W / 2, py = (1 - p.y) * H / 2;
        left = Math.min(left, px); rightmost = Math.max(rightmost, px); top = Math.min(top, py); bottom = Math.max(bottom, py);
      }
      const scale = 2 * dist * Math.tan(17 * RAD) / H;
      right.setFromMatrixColumn(cam.matrixWorld, 0); up.setFromMatrixColumn(cam.matrixWorld, 1);
      lookAt.addScaledVector(right, ((left + rightmost) - (free.left + free.right)) / 2 * scale)
        .addScaledVector(up, -((top + bottom) - (free.top + free.bottom)) / 2 * scale);
      dist *= Math.max((rightmost - left) / (free.right - free.left), (bottom - top) / (free.bottom - free.top));
    }
    return { look: lookAt, pos: lookAt.clone().addScaledVector(out, dist) };
  }

  const about = () => {
    if (!target) return "Today’s ground. Slide to stack the layers back on it.";
    const { cubicMiles, most } = info.gone[target];
    return `Up to the top of the ${ROCK[target][0]}: about ${round(cubicMiles, cubicMiles < 100 ? 5 : 10)} cubic miles of rock, up to ${round(most / FT, 100)} ft thick.`;
  };
  const SHORT = { 0: "Permian", 8: "Curtis", 10: "Cedar Mtn.", 11: "Lower Mancos", 14: "North Horn", 15: "Sand, gravel" };
  const key = (k) => `<span title="${ROCK[k][0]}" style="display:flex;gap:4px;align-items:center;white-space:nowrap"><i class="sw" style="width:9px;height:9px;background:#${ROCK[k][1]}"></i>${SHORT[k] ?? ROCK[k][0]}</span>`;

  const world = {
    id: 27, scene, sky: new THREE.Object3D(), lineMats: [], pickRev: 0, near: 0.2, far: 1500, minDist: 8, maxDist: 700,
    labelTone: "day", hudTone: "paper", labelRange: 1000, bloomStrength: 0, dof: false,
    // A phone has room for only a few names.
    labels: LABELS.filter(([name]) => innerWidth > 720 || ["Head of Sinbad", "San Rafael Reef", "The Wedge"].includes(name)).map(([name, x, y, kind, elevation]) => ({
      text: elevation && innerWidth > 720 ? `${name} · ${elevation}` : name, x, y, prio: kind === "peak" ? 0 : kind === "area" ? 1 : 2,
      p: new THREE.Vector3(west + x / 1000, 0, north + y / 1000),
    })),
    get view() { return fit(); },
    // The posted map at its own scale: 108.75 km from top to bottom, its map over this ground, its margin south of it.
    sheet: { at: new THREE.Vector3(0, -441 * LIFT / 1000, north + 108.75 / 2), high: 108.75, share: depth / 108.75, heights: uniforms.uHeight.value, base: 441, rise: LIFT / 1000 },
    // explore.js makes new label elements on each visit but remembers where the old ones stood.
    enter() { for (const l of world.labels) l._x = l._y = undefined; },
    leave() { shown = target; apply(); },
    update(dt) {
      if (shown === target) return;
      const step = ctx.reducedMotion.matches ? TOP : dt * 6;
      shown = shown < target ? Math.min(target, shown + step) : Math.max(target, shown - step);
      apply();
    },
    beforeRender(camera) { uniforms.uHaze.value = Math.max(26, camera.position.length() * 1.25); },
    pick(raycaster) {
      const spot = hit(raycaster.ray), gone = faint(raycaster.ray);
      // The nearer of the two answers: the faint wall or the solid block.
      if (gone && (!spot || gone.d < spot.d)) {
        const k = data.layerAt(gone.h, gone.x, gone.y);
        return `<b>${ROCK[k][0]}</b><br>${ROCK[k][2]}<br>Worn away: was about ${round(gone.h / FT, 100)} ft above sea level (estimate)`;
      }
      return spot && tip(spot);
    },
    panel: () => `<h4><label for="d27-cut">Cut it open</label></h4>
      <input type="range" id="d27-cut" min="0" max="900" step="10" value="${cut}" aria-label="Cut the block and slide the cut north">
      <h4 style="margin-top:6px"><label for="d27-back">Put the missing rock back</label></h4>
      <input type="range" id="d27-back" min="0" max="${TOP}" step="1" value="${target}" aria-label="Layers put back on the dome">
      <div id="d27-about" style="font-size:12px;min-height:2.7em;line-height:1.35" aria-live="polite">${about()}</div>
      <div role="group" aria-label="Rock layers, youngest first" style="display:grid;grid-template-columns:repeat(3,auto);grid-template-rows:repeat(6,auto);grid-auto-flow:column;justify-content:space-between;font-size:10.5px;line-height:1.35;margin-top:7px">${[15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map(key).join("")}</div>
      <p class="hint" style="font-size:11px;margin:7px 0 0">The ground and its rock are mapped. The layers inside and above are a fold fitted to mapped contacts, so the missing rock is an estimate. Heights 4×.</p>
      <p class="credit" style="margin:7px 0 0;padding-top:6px">Utah Geological Survey Map 267DM, Open-File Reports 642 (interim) and 440DM, Map 212DM; USGS 3D Elevation Program; USGS Bulletin 1239.</p>`,
    bind() {
      $("d27-cut").oninput = (e) => { cut = +e.target.value; apply(); };
      const back = $("d27-back"), say = () => {
        back.setAttribute("aria-valuetext", target ? `Up to the ${ROCK[target][0]}` : "Today");
        $("d27-about").textContent = about();
      };
      back.oninput = () => { target = +back.value; say(); };
      say();
    },
  };
  apply();
  return world;
}
