// Day 10, Prompting: the block under Japan from /projects/beneath-japan/. A world of its own, in that scene's units:
// kilometers, x east, z south, relief 6x and depth true below the first 100 km. The data files, the depth colors and
// the earthquake and plate shaders are the standalone scene's.

const FROM = "/projects/beneath-japan/";
const RELIEF = 6, LIFT = 460, RESTING = 0.55, FLOOR = 660, TURN_SECONDS = 6;
const PLATE = { pacific: "#2f8fc4", philippine: "#3fae8e" };
const PLACES = [["Tokyo", 139.69, 35.68], ["Sapporo", 141.35, 43.06], ["Osaka", 135.5, 34.69], ["Fukuoka", 130.4, 33.59]];
const smooth = (a, b, v) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const landAt = (s) => 1 - 0.62 * smooth(0, 0.5, s) - 0.38 * smooth(0.6, 1, s);

export default async function build(ctx) {
  const { THREE, makeWorld, $, fmt, LineSegments2, LineSegmentsGeometry, LineMaterial, controls } = ctx;
  const get = async (name, type) => {
    const response = await fetch(FROM + name);
    if (!response.ok) throw new Error(name + " " + response.status);
    return response[type]();
  };
  const [D, S, qb, tb, pb, layers, relief] = await Promise.all([
    import(FROM + "data.mjs"), import(FROM + "shaders.mjs"),
    get("quakes.bin", "arrayBuffer"), get("terrain.bin", "arrayBuffer"), get("plates.bin", "arrayBuffer"), get("layers.json", "json"),
    new THREE.TextureLoader().loadAsync(FROM + "relief-small.webp"),
  ]);
  const { X, Z, WEST_LON, EAST_LON, SOUTH_LAT, NORTH_LAT } = D;
  const W = X(WEST_LON), E = X(EAST_LON), N = Z(NORTH_LAT), B = Z(SOUTH_LAT);
  const mix = (a, b, t) => a + (b - a) * t;

  const n = qb.byteLength / 21;
  const lon = new Float32Array(qb, 0, n), lat = new Float32Array(qb, 4 * n, n), depth = new Float32Array(qb, 8 * n, n);
  const mag = new Float32Array(qb, 12 * n, n), when = new Uint32Array(qb, 16 * n, n);
  const PERIODS = { all: [0, D.secs(2026)], year: [D.secs(2025), D.secs(2026)] };
  const counts = {};
  for (const [key, [t0, t1]] of Object.entries(PERIODS)) {
    const c = [0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) if (when[i] >= t0 && when[i] < t1) c[D.depthClass(depth[i])]++;
    counts[key] = c;
  }

  // ---- heights in km, for the shaders and for placing things here ----
  const { cols: tc, rows: tr } = layers.terrain;
  const heights = new Int16Array(tb);
  const half = new Uint16Array(heights.length);
  for (let i = 0; i < heights.length; i++) half[i] = THREE.DataUtils.toHalfFloat(heights[i] / 1000);
  const elevTex = new THREE.DataTexture(half, tc, tr, THREE.RedFormat, THREE.HalfFloatType);
  elevTex.minFilter = elevTex.magFilter = THREE.LinearFilter;
  elevTex.needsUpdate = true;
  const elevation = (lo, la) => {
    const fx = Math.min(Math.max((lo - WEST_LON) / (EAST_LON - WEST_LON), 0), 1) * (tc - 1);
    const fy = Math.min(Math.max((NORTH_LAT - la) / (NORTH_LAT - SOUTH_LAT), 0), 1) * (tr - 1);
    const i = Math.min(Math.floor(fx), tc - 2), j = Math.min(Math.floor(fy), tr - 2), a = fx - i, b = fy - j, k = j * tc + i;
    return ((heights[k] * (1 - a) + heights[k + 1] * a) * (1 - b) + (heights[k + tc] * (1 - a) + heights[k + tc + 1] * a) * b) / 1000;
  };
  // The same easing as warpY in the standalone shaders.
  const yAt = (lo, la, d) => {
    const e = elevation(lo, la), below = Math.max(d + e, 0.5), w = Math.min(Math.max(1 - below / 100, 0), 1);
    return -(below - e) + e * (RELIEF - 1) * w;
  };

  // ---- the world: the explorer's night sky, without the West ----
  const none = new THREE.BufferGeometry();
  none.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  none.userData.hv = ctx.HV;
  const world = makeWorld({ id: 10, sky: "night", geo: none, fog: 0, dof: false, bloomStrength: 0.12,
    near: 5, far: 20000, minDist: 250, maxDist: 14000, labelRange: 1e6 });
  for (const o of world.scene.children) if (o !== world.sky) o.visible = false;

  const u = {
    uElev: { value: elevTex }, uElevSize: { value: new THREE.Vector2(tc, tr) },
    uRelief: { value: RELIEF }, uScale: { value: 1 }, uLift: { value: 0 }, uLand: { value: 1 },
    uCut: { value: new THREE.Vector4(0, 1, 0, 0) }, uFront: { value: new THREE.Vector4(0, 1, 0, 0) },
  };
  const lib = S.common([W, N, E, B], FLOOR);
  const material = (vertex, fragment, uniforms = {}, options = {}) => new THREE.ShaderMaterial({
    vertexShader: lib + vertex, fragmentShader: lib + S.pixels + fragment, uniforms: { ...u, ...uniforms }, ...options,
  });
  const add = (object, order) => {
    object.renderOrder = order;
    object.frustumCulled = false;
    world.scene.add(object);
    return object;
  };
  const clear = { transparent: true, depthWrite: false };
  const geometry = (attributes, index) => {
    const g = new THREE.BufferGeometry();
    for (const [name, [array, size]] of Object.entries(attributes)) g.setAttribute(name, new THREE.BufferAttribute(array instanceof Float32Array ? array : new Float32Array(array), size));
    if (index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
    return g;
  };
  const gridIndex = (nc, nr, keep) => {
    const index = [];
    for (let j = 0; j < nr - 1; j++) for (let i = 0; i < nc - 1; i++) {
      const a = j * nc + i, b = a + 1, c = a + nc, d = c + 1;
      if (!keep || keep(a, b, c, d)) index.push(a, c, b, b, c, d);
    }
    return index;
  };

  // ---- land and seafloor, one sheet that lifts and clears ----
  relief.colorSpace = THREE.SRGBColorSpace;
  relief.anisotropy = 8;
  const cols = Math.floor((tc - 1) / 2) + 1, rows = Math.floor((tr - 1) / 2) + 1, ground = new Float32Array(cols * rows * 3);
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < cols; i++, k += 3) {
    const c = i === cols - 1 ? tc - 1 : i * 2, r = j === rows - 1 ? tr - 1 : j * 2;
    ground.set([mix(W, E, c / (tc - 1)), heights[r * tc + c] / 1000, mix(N, B, r / (tr - 1))], k);
  }
  const land = add(new THREE.Mesh(geometry({ position: [ground, 3] }, gridIndex(cols, rows)), material(`
    varying vec2 vUv;
    varying float vE;
    void main() {
      vE = position.y;
      vec2 m = mapUv(position.xz);
      vUv = vec2(m.x, 1.0 - m.y);
      gl_Position = projectionMatrix * viewMatrix * vec4(position.x, vE * uRelief + uLift, position.z, 1.0);
    }`, `
    uniform sampler2D uRelMap;
    varying vec2 vUv;
    varying float vE;
    void main() {
      float coast = 1.0 - smoothstep(0.4, 1.5, abs(vE) / max(fwidth(vE), 1e-6));
      vec3 color = mix(texture2D(uRelMap, vUv).rgb, vec3(0.86, 0.92, 0.90), coast * 0.4);
      vec2 rim = min(vUv, 1.0 - vUv) / max(fwidth(vUv), vec2(1e-6));
      float edge = 1.0 - smoothstep(0.6, 1.8, min(rim.x, rim.y));
      // The sea clears first, so that the islands stay readable as the sheet goes.
      float alpha = uLand * mix(mix(0.62, 1.0, smoothstep(0.75, 1.0, uLand)), 1.25, step(0.0, vE));
      gl_FragColor = vec4(mix(color, vec3(0.45, 0.62, 0.70), edge * 0.8), max(min(alpha, 1.0), edge * 0.55 * step(0.001, uLand)));
      #include <colorspace_fragment>
    }`, { uRelMap: { value: relief } }, { side: THREE.DoubleSide, transparent: true })), 6);

  // ---- the sides and floor of the block, with a line every 200 km down ----
  const box = new THREE.BoxGeometry(E - W, FLOOR + 40, B - N).translate((W + E) / 2, (40 - FLOOR) / 2, (N + B) / 2);
  add(new THREE.Mesh(box, material(`
    varying vec3 vW;
    void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, `
    varying vec3 vW;
    void main() {
      if (vW.y > elevation(vW.xz) * uRelief) discard;
      bool floorFace = vW.y < 0.5 - FLOOR;
      float down = floorFace ? 0.0 : lineAt(vW.y / 200.0, 0.6);
      float along = floorFace ? max(lineAt((vW.x - BOX.x) / 200.0, 0.5), lineAt((vW.z - BOX.y) / 200.0, 0.5)) : 0.0;
      float side = min(min(vW.x - BOX.x, BOX.z - vW.x), 1e6), end = min(vW.z - BOX.y, BOX.w - vW.z);
      float corner = floorFace ? min(side, end) : max(side, end);
      float edge = 1.0 - smoothstep(0.7, 1.9, corner / max(fwidth(corner), 1e-4));
      vec3 color = mix(vec3(0.015, 0.035, 0.065), vec3(0.20, 0.36, 0.50), max(max(down, along), edge));
      gl_FragColor = vec4(color, 0.24 + 0.42 * max(max(down, along), edge));
      #include <colorspace_fragment>
    }`, {}, { ...clear, side: THREE.BackSide })), 0);

  // ---- the tops of the two sinking plates, only where Slab2 models them ----
  const { cols: pc, rows: pr } = layers.plates;
  const plateTop = {};
  for (const name of ["pacific", "philippine"]) {
    const { offset } = layers.plates[name], cells = pc * pr;
    const top = new Int16Array(pb, offset, cells), cover = new Uint8Array(pb, offset + 4 * cells, cells), sure = new Uint8Array(pb, offset + 5 * cells, cells);
    const at = new Float32Array(cells * 3), drawn = new Float32Array(cells), known = new Float32Array(cells), slope = new Float32Array(cells * 2);
    const down = Float32Array.from(top, (v) => v / 10), dx = (E - W) / (pc - 1), dz = (N - B) / (pr - 1);
    for (let j = 0, k = 0; j < pr; j++) for (let i = 0; i < pc; i++, k++) {
      at.set([mix(W, E, i / (pc - 1)), 0, mix(B, N, j / (pr - 1))], k * 3);
      drawn[k] = Math.min(cover[k], sure[k]) / 255;
      known[k] = sure[k] / 255;
      const w = Math.max(i - 1, 0), e = Math.min(i + 1, pc - 1), s = Math.max(j - 1, 0), m = Math.min(j + 1, pr - 1);
      slope[k * 2] = (down[j * pc + e] - down[j * pc + w]) / ((e - w) * dx);
      slope[k * 2 + 1] = (down[m * pc + i] - down[s * pc + i]) / ((m - s) * dz);
    }
    const index = gridIndex(pc, pr, (a, b, c, d) => Math.max(drawn[a], drawn[b], drawn[c], drawn[d]) > 0.45);
    add(new THREE.Mesh(geometry({ position: [at, 3], aDepth: [down, 1], aCover: [drawn, 1], aSure: [known, 1], aSlope: [slope, 2] }, index),
      material(S.plateVertex, S.plateFragment, { uTint: { value: new THREE.Color(PLATE[name]) }, uPart: { value: 0 }, uOpacity: { value: 0.9 } }, { ...clear, side: THREE.DoubleSide })), 3);
    plateTop[name] = (lo, la) => down[Math.round((la - SOUTH_LAT) / (NORTH_LAT - SOUTH_LAT) * (pr - 1)) * pc + Math.round((lo - WEST_LON) / (EAST_LON - WEST_LON) * (pc - 1))];
  }

  // ---- earthquakes, the larger first ----
  const order = [...Array(n).keys()].sort((a, b) => mag[b] - mag[a]);
  const points = geometry({
    position: [order.flatMap((i) => [X(lon[i]), depth[i], Z(lat[i])]), 3],
    aMag: [order.map((i) => mag[i]), 1], aTime: [order.map((i) => when[i]), 1], aClass: [order.map((i) => D.depthClass(depth[i])), 1],
  });
  const q = {
    uT0: { value: 0 }, uT1: { value: PERIODS.all[1] }, uGlow: { value: 0 }, uPx: { value: 1000 }, uMinPx: { value: 1.4 }, uMinMag: { value: 0 },
    uSlice: { value: 150 }, uMute: { value: 0 }, uPick: { value: new THREE.Vector3(-1, 0, 1) }, uGlass: { value: new THREE.Vector2(-1, 0) }, uGrow: { value: 1.35 },
    uRamp: { value: D.depthRamp.map(([, c]) => new THREE.Color(c)) }, uDepth: { value: D.depthRamp.map(([d]) => d) }, uOn: { value: [1, 1, 1, 1, 1] },
    uOblique: { value: 0 },
  };
  // The ball shader works out its own depth, which does not hold for the bent near plane of a portal view.
  const depthLine = "gl_FragDepth = 0.5 + 0.5 * (projectionMatrix[2][2] * vz + projectionMatrix[3][2]) / -vz;";
  const ballShader = "uniform float uOblique;\n" + S.quakeFragment.replace(depthLine, "if (uOblique > 0.5) gl_FragDepth = gl_FragCoord.z; else " + depthLine);
  const balls = (pass, alpha, options) => material(S.quakeVertex, ballShader, { ...q, uPass: { value: pass }, uGhost: { value: alpha } }, options);
  // Faint copies show through the land, and through the plates, so that no ball is lost behind them.
  const ghost = balls(1, 0.2, { ...clear, depthFunc: THREE.GreaterDepth });
  add(new THREE.Points(points, ghost), 7);
  add(new THREE.Points(points, balls(1, 0, { alphaToCoverage: true })), 1);
  add(new THREE.Points(points, balls(1, 0.55, clear)), 4);

  // ---- the coast stays behind at sea level as the land leaves ----
  const coastAt = [];
  for (const line of layers.coast) for (let i = 2; i < line.length; i += 2) coastAt.push(X(line[i - 2]), 1, Z(line[i - 1]), X(line[i]), 1, Z(line[i + 1]));
  const coastGeo = new LineSegmentsGeometry();
  coastGeo.setPositions(coastAt);
  const coastMat = new LineMaterial({ color: 0x9fc6da, linewidth: 1.1, worldUnits: false, transparent: true, depthWrite: false });
  add(new LineSegments2(coastGeo, coastMat), 5);
  world.lineMats.push(coastMat);

  // ---- names ----
  const label = (text, x, y, z, prio) => ({ text, p: new THREE.Vector3(x, y, z), prio });
  const towns = PLACES.map(([name, lo, la]) => ({ ...label(name, X(lo), 0, Z(la), 2), ground: elevation(lo, la) * RELIEF + 12 }));
  const plateName = (text, key, lo, la) => label(text, X(lo), yAt(lo, la, plateTop[key](lo, la)) + 12, Z(la), 0);
  const under = [
    ...[200, 400, 600].map((d) => label(d + " km down", W, -d, B, 1)),
    plateName("Pacific plate", "pacific", 141.6, 30.6),
    plateName("Philippine Sea plate", "philippine", 131.8, 31.2),
  ];
  world.labels = [...under, ...towns];

  // ---- state ----
  const st = { s: ctx.reducedMotion.matches ? RESTING : 0, period: "all", move: null };
  const liftText = () => st.s < 0.01 ? "In place" : st.s > 0.99 ? "Clear" : "Lifted";
  function setLand(s) {
    st.s = s;
    u.uLift.value = LIFT * s;
    u.uLand.value = landAt(s);
    land.visible = u.uLand.value > 0.001;
    land.material.depthWrite = u.uLand.value > 0.9;
    ghost.uniforms.uGhost.value = mix(0.6, 0.16, smooth(0, 0.3, s));
    coastMat.opacity = 0.75 * smooth(0.02, 0.3, s);
    for (const l of under) l.maxDist = s < 0.12 ? 0 : 1e6;   // nothing to name below the land while it is in place
    for (const t of towns) t.p.y = u.uLand.value < 0.15 ? 12 : t.ground + u.uLift.value;   // down to the coast once the land has gone
    world.pickRev = (world.pickRev ?? 0) + 1;
    const input = $("d10-lift");
    if (input) {
      input.value = Math.round(s * 100);
      input.setAttribute("aria-valuetext", liftText());
      $("d10-liftout").textContent = liftText();
    }
  }
  setLand(st.s);

  // ---- the two camera poses: the map from above, then the block from the south ----
  const narrow = innerWidth < 760, aspect = innerWidth / innerHeight;
  const fit = Math.max(narrow ? 0.86 / aspect : 1.55 / aspect, 1);
  const pose = (azimuth, pitch, dist, look) => {
    const a = azimuth * Math.PI / 180, p = pitch * Math.PI / 180;
    return { azimuth, pitch, dist, look, pos: new THREE.Vector3(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)).multiplyScalar(dist).add(look) };
  };
  const top = pose(0, 82, 4300 * Math.max(fit * 0.82, 1), new THREE.Vector3(narrow ? 0 : 130, 0, narrow ? 330 : 40));
  const side = pose(-19, 15, 4250 * fit, new THREE.Vector3(narrow ? 0 : 320, narrow ? -520 : -330, 0));
  world.view = ctx.reducedMotion.matches ? side : top;

  const endMove = () => {
    if (!st.move) return;
    st.move = null;
    world.view = side;
  };
  controls.addEventListener("start", () => { if (st.move) endMove(); });
  // enter() runs partway through the flight in, so the choice of an opening waits for the camera to arrive.
  let arriving = false;
  world.enter = () => {
    arriving = true;
    // showHud makes new label elements, so drop the cached places or a label that has not moved is never placed.
    for (const l of world.labels) l._x = l._y = undefined;
  };
  const arrive = () => {
    arriving = false;
    world.view = side;
    if (ctx.reducedMotion.matches || controls.object.position.distanceTo(top.pos) > 60) { if (st.s === 0) setLand(RESTING); return; }
    setLand(0);
    st.move = { t: -0.8 };
  };
  world.stop = () => { endMove(); q.uPick.value.set(-1, 0, 1); };
  // Put the land back on the way out, so the card's portal looks in on the map again.
  world.leave = () => { arriving = false; world.stop(); if (!ctx.reducedMotion.matches) setLand(0); };
  const look = new THREE.Vector3();
  world.update = (dt) => {
    if (arriving && controls.enabled) arrive();
    const m = st.move;
    if (!m) return;
    m.t += dt;
    const t = Math.min(Math.max(m.t / TURN_SECONDS, 0), 1), k = t * t * t * (t * (t * 6 - 15) + 10);
    look.copy(top.look).lerp(side.look, k);
    const now = pose(mix(top.azimuth, side.azimuth, k), mix(top.pitch, side.pitch, k), mix(top.dist, side.dist, k), look);
    controls.object.position.copy(now.pos);
    controls.target.copy(look);
    controls.object.lookAt(look);
    setLand(RESTING * smooth(0.12, 0.85, t));
    if (t >= 1) endMove();
  };

  let pixels = 900;
  world.beforeRender = (camera, renderer, w, h) => {
    const m = camera.projectionMatrix.elements;
    q.uPx.value = h * m[5] / 2;
    q.uMinPx.value = 1.4 * renderer.getPixelRatio();
    q.uOblique.value = Math.abs(m[2]) + Math.abs(m[6]) > 1e-9 ? 1 : 0;
    pixels = h / renderer.getPixelRatio();
  };

  // ---- hover: the nearest ball under the pointer ----
  const at = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) at.set([X(lon[i]), yAt(lon[i], lat[i], depth[i]), Z(lat[i])], i * 3);
  const p = new THREE.Vector3();
  world.pick = (ray) => {
    const [t0, t1] = PERIODS[st.period], slack = 5 / (pixels / 2 / Math.tan(17 * Math.PI / 180));
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      if (when[i] < t0 || when[i] >= t1) continue;
      p.fromArray(at, i * 3);
      const along = p.sub(ray.ray.origin).dot(ray.ray.direction);
      if (along <= 0) continue;
      const off = Math.sqrt(Math.max(p.lengthSq() - along * along, 0));
      const reach = Math.max(3.2 * q.uGrow.value * Math.pow(10, 0.235 * (mag[i] - 4.5)), along * slack);
      // nearest to the pointer first; among balls it is inside, the one in front
      const score = off / reach + along * 2e-5;
      if (off <= reach && score < bestScore) { best = i; bestScore = score; }
    }
    if (best < 0) { q.uPick.value.set(-1, 0, 1); return null; }
    q.uPick.value.set(when[best], mag[best], 1.9);
    const day = D.toDate(when[best]).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
    return `<b>Magnitude ${mag[best].toFixed(1)}</b><br>${day} (UTC)<br>${fmt(Math.round(depth[best]))} km (${fmt(Math.round(D.miles(depth[best])))} mi) deep`;
  };

  // ---- panel ----
  const total = (key) => counts[key].reduce((a, b) => a + b, 0);
  const rowsHtml = () => counts[st.period].map((c, k) => `<span style="display:flex;gap:6px;align-items:center;white-space:nowrap">
      <i style="flex:none;width:9px;height:9px;border-radius:50%;background:${D.depthColors[k]}"></i>${["0–70", "70–150", "150–300", "300–450", "450+"][k]} km
      <span style="margin-left:auto;font-variant-numeric:tabular-nums">${fmt(c)}</span></span>`).join("");
  const swatch = (color, name) => `<i style="display:inline-block;width:14px;height:8px;margin:0 5px 0 0;background:${color}"></i>${name}`;
  const button = (key, text) => `<button id="d10-${key}" type="button" aria-pressed="${st.period === key}" class="${st.period === key ? "on" : ""}">${text}</button>`;
  world.panel = () => `
    <h4><label for="d10-lift">Lift the land off</label> · <span id="d10-liftout">${liftText()}</span></h4>
    <input id="d10-lift" type="range" min="0" max="100" value="${Math.round(st.s * 100)}" aria-valuetext="${liftText()}">
    <div role="group" aria-label="Years shown" style="display:flex;gap:6px;margin-top:8px">${button("all", "2000–2025")}${button("year", "2025 only")}</div>
    <div class="hint">Six AI models each mapped the 2025 set from one prompt, using the same ${fmt(total("year"))} records.</div>
    <h4>M 4.5+ by depth · <span id="d10-total">${fmt(total(st.period))} earthquakes</span></h4>
    <div id="d10-classes" style="display:grid;grid-template-columns:1fr 1fr;gap:1px 16px">${rowsHtml()}</div>
    <div class="hint">${swatch(PLATE.pacific, "Pacific")} &nbsp; ${swatch(PLATE.philippine, "Philippine Sea")} plate tops<br>Plate lines every 50 km. Relief 6×.</div>
    <div class="credit">USGS earthquake catalog, retrieved Dec 20, 2026, and Slab2 (Hayes et al., 2018). GMRT relief (Ryan et al., 2009).</div>`;
  const show = (period) => {
    st.period = period;
    q.uT0.value = PERIODS[period][0];
    q.uGrow.value = period === "year" ? 2 : 1.35;   // fewer balls, so they can be larger
    q.uPick.value.set(-1, 0, 1);
    world.pickRev++;
    for (const key of ["all", "year"]) {
      $("d10-" + key).classList.toggle("on", key === period);
      $("d10-" + key).setAttribute("aria-pressed", String(key === period));
    }
    $("d10-classes").innerHTML = rowsHtml();
    $("d10-total").textContent = fmt(total(period)) + " earthquakes";
  };
  world.bind = () => {
    $("d10-lift").oninput = (e) => { endMove(); setLand(e.target.value / 100); };
    $("d10-all").onclick = () => show("all");
    $("d10-year").onclick = () => show("year");
  };
  return world;
}
