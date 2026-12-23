import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { data2d, heights } from "/projects/lake-bonneville/grids.js";
import { terrain } from "/projects/lake-bonneville/terrain.js";
import { FT, valueAt } from "./model.js";
import * as glsl from "./shaders.js";
import { ASPECT, colorOf, radiusOf, seat, vessels } from "./vessels.js";

const RAD = Math.PI / 180;
const PAPER = [.925, .905, .855];
const SUN = [-.60, .74, -.60]; // from the northwest, as the baked light
const NOWHERE = [{ l: -1e9, r: 1e9, t: -1e9, b: 1e9 }]; // no room for a label
const STATES_AT = [["Washington", -640, 830], ["Oregon", -690, 440], ["California", -700, -330], ["Nevada", -420, 40], ["Idaho", -190, 440],
  ["Montana", -140, 780], ["Wyoming", 235, 215], ["Utah", 40, -110], ["Colorado", 385, -20], ["Arizona", 40, -640], ["New Mexico", 330, -480]];
export const ease = t => t * t * (3 - 2 * t);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export function stage(root, west, { touched, hovered, chosen }) {
  const canvas = root.querySelector("canvas"), layer = root.querySelector(".labels"), veil = root.querySelector(".veil");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setClearColor(new THREE.Color().setRGB(...PAPER, THREE.LinearSRGBColorSpace), 1);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the shaders write screen colors
  const camera = new THREE.PerspectiveCamera(27, 1, 1, 9000);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { maxPolarAngle: 82 * RAD, screenSpacePanning: false, zoomToCursor: true, zoomSpeed: .8, enableDamping: false });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const point = new THREE.Vector3(), ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let width = 1, height = 1, free = { left: 0, top: 0, right: 1, bottom: 1 }, queued = 0, motion = 0, joining = 0, pace = 16, sharp = 1, awake = 0, last = 0, labelsOn = true, panels = [];
  let world, month = west.months.length - 1, joined = 0, goal = 0, selected = -1, pointed = -1;

  function texture(bitmap, channels, mips = true) {
    const out = new THREE.Texture(bitmap);
    Object.assign(out, { format: channels === 1 ? THREE.RedFormat : THREE.RGBAFormat, flipY: false, generateMipmaps: mips, unpackAlignment: 1, needsUpdate: true,
      minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, colorSpace: THREE.NoColorSpace });
    out.onUpdate = () => { bitmap.close?.(); out.onUpdate = null; };
    renderer.initTexture(out);
    return out;
  }
  const material = (uniforms, vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, ...extra });

  // ---------- The West ----------
  const [left, top, cols, rows] = west.west.frame, frame = new THREE.Vector4(left, -top, cols, rows);
  const { reservoirs, regions } = west, all = reservoirs.length + regions.length, tankCount = all + 1;
  const glass = vessels(tankCount, { sun: SUN, area: frame.toArray() });
  const westUniforms = {
    uFrame: { value: frame }, uGround: { value: heights(west.ground, cols, rows, v => v * 5) },
    uLight: { value: texture(west.pictures.light, 1) }, uLines: { value: texture(west.pictures.lines, 4) }, uRegions: { value: texture(west.pictures.regions, 1) },
    uShadow: { value: null }, uDivide: { value: 0 }, uPaler: { value: 0 }, uPaper: { value: new THREE.Vector3(...PAPER) }, uSun: { value: new THREE.Vector3(...SUN).normalize() }
  };
  const groundAt = (x, y) => {
    const c = clamp(Math.floor(x - left), 0, cols - 1), r = clamp(Math.floor(top - y), 0, rows - 1);
    return west.ground[r * cols + c] * 5 * glsl.EXAGGERATE / 1000;
  };
  for (const r of reservoirs) r.seat = seat(groundAt, r.stand.x, r.stand.y, r.r);
  for (const g of regions) g.seat = seat(groundAt, ...g.at, radiusOf(g.cap)) + 1;
  const middle = [-330, 60];
  const middleSeat = seat(groundAt, ...middle, radiusOf(west.all.cap)) + 1;

  function buildWest() {
    const scene = new THREE.Scene();
    const land = terrain(material(westUniforms, glsl.westVertex, glsl.westFragment, { alphaToCoverage: true }), frame.toArray(), { small: 32, levels: 7, low: -1, high: 32 });
    const at = [], normal = [], topOf = [], index = [];
    for (const rim of west.west.rims) {
      for (let i = 0; i < rim.length; i++) {
        const [ax, ay] = rim[i], [bx, by] = rim[(i + 1) % rim.length], steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3));
        const nx = by - ay, nz = bx - ax, n = Math.hypot(nx, nz) || 1;
        for (let s = 0; s < steps; s++) {
          const base = at.length / 3;
          for (const t of [s / steps, (s + 1) / steps]) for (const up of [1, 0]) {
            at.push(ax + (bx - ax) * t, 0, -(ay + (by - ay) * t));
            normal.push(nx / n, 0, nz / n);
            topOf.push(up);
          }
          index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        }
      }
    }
    const side = new THREE.BufferGeometry();
    side.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    side.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
    side.setAttribute("aTop", new THREE.Float32BufferAttribute(topOf, 1));
    side.setIndex(index);
    const wall = new THREE.Mesh(side, material(westUniforms, glsl.sideVertex, glsl.sideFragment, { side: THREE.DoubleSide }));
    wall.frustumCulled = false;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000).rotateX(-Math.PI / 2).translate(-250, -glsl.THICK, 0), material(westUniforms, glsl.floorVertex, glsl.floorFragment));
    scene.add(floor, wall, land, glass.group);
    return { name: "west", scene, land, limits: [60, 8600], choose: () => land.choose(camera, 0, height / 300), ground: groundAt };
  }

  // Put every cylinder in its place for the month and for how far the water has been joined:
  // 0 is one cylinder for each reservoir, 1 is one for each river region and 2 is one for all.
  // Water that arrives in a larger tank leaves the smaller one, so the total never changes.
  function arrange() {
    const first = clamp(joined), second = clamp(joined - 1), tanks = new Map(regions.map(g => [g.code, { cap: 0, now: 0 }]));
    for (const r of reservoirs) {
      const value = valueAt(r.series, month), home = r.stand;
      if (first === 0) {
        glass.set(r.i, { x: home.x, y: r.seat, z: -home.y, r: r.r, share: value == null ? null : value / r.cap, show: r.i === selected ? 2 : value == null ? .55 : 1 });
        continue;
      }
      const group = regions.find(g => g.code === r.region), [x, y] = group.at;
      r.wait ??= Math.min(1, Math.hypot(x - home.x, y - home.y) / 620);
      const t = ease(clamp((first * 1.6 - r.wait * .6))), tank = tanks.get(r.region), left_ = 1 - t ** 3;
      if (r.whole) { tank.cap += r.cap * (1 - left_); tank.now += value * (1 - left_); }
      const size = r.r * Math.cbrt(left_);
      glass.set(r.i, { x: home.x + (x - home.x) * t, y: r.seat + (group.seat - r.seat) * t + Math.sin(Math.PI * t) * 55, z: -(home.y + (y - home.y) * t),
        r: size, share: value == null ? null : value / r.cap, show: left_ > .002 ? 1 : 0 });
    }
    const whole = { cap: 0, now: 0 };
    regions.forEach((g, k) => {
      const tank = tanks.get(g.code), t = ease(second), kept = 1 - t ** 3, share = tank.cap ? tank.now / tank.cap : 0;
      whole.cap += tank.cap * (1 - kept); whole.now += tank.now * (1 - kept);
      const [x, y] = g.at, i = reservoirs.length + k;
      glass.set(i, { x: x + (middle[0] - x) * t, y: g.seat + Math.sin(Math.PI * t) * 60, z: -(y + (middle[1] - y) * t),
        r: radiusOf(tank.cap * kept) || .001, share, show: tank.cap * kept > 1 ? (i === selected ? 2 : 1) : 0 });
    });
    glass.set(all, { x: middle[0], y: middleSeat, z: -middle[1], r: radiusOf(whole.cap) || .001, share: whole.cap ? whole.now / whole.cap : 0, show: whole.cap > 1 ? 1 : 0 });
    westUniforms.uDivide.value = first * (1 - second);
    westUniforms.uPaler.value = first;
  }
  const nameOf = i => i < reservoirs.length ? reservoirs[i] : i < all ? regions[i - reservoirs.length] : west.all;

  // ---------- A lake ----------
  // The smaller copies of the height grid keep the lowest cell, and those of this one keep any lake
  // cell. A canyon narrower than a pixel then still shows its water.
  function anywhere(cells, cols, rows) {
    const mipmaps = [{ data: cells, width: cols, height: rows }];
    for (let level = 0; level < 5; level++) {
      const { data, width: w, height: h } = mipmaps.at(-1), nw = w >> 1, nh = h >> 1, next = new Uint8Array(nw * nh);
      for (let r = 0, i = 0; r < nh; r++) for (let c = 0; c < nw; c++, i++) { const o = 2 * r * w + 2 * c; next[i] = data[o] | data[o + 1] | data[o + w] | data[o + w + 1]; }
      mipmaps.push({ data: next, width: nw, height: nh });
    }
    const out = data2d(cells, cols, rows, THREE.RedFormat, THREE.UnsignedByteType);
    out.mipmaps = mipmaps;
    out.minFilter = THREE.LinearMipmapLinearFilter;
    return out;
  }
  const lakes = {};
  function buildLake({ name, info, heights: ground, light, reach }, places) {
    if (lakes[name]) return lakes[name];
    const w = info.cols * info.cell / 1000, h = info.rows * info.cell / 1000, box = new THREE.Vector4(-w / 2, -h / 2, w, h);
    // A shoreline runs between a wet cell and a dry one, so let water reach one cell further.
    const wide = new Uint8Array(reach.length), across = info.cols;
    for (let i = across + 1; i < reach.length - across - 1; i++) {
      if (reach[i] || reach[i - 1] || reach[i + 1] || reach[i - across] || reach[i + across]) wide[i] = 255;
    }
    const full = info.full * FT + info.datum;
    const uniforms = {
      uFrame: { value: box }, uGround: { value: heights(ground, info.cols, info.rows, m => m, true) }, uReach: { value: anywhere(wide, info.cols, info.rows) },
      uLight: { value: texture(light, 1) }, uLevel: { value: full }, uFull: { value: full }, uZero: { value: info.dead * FT }, uCell: { value: info.cell / 1000 },
      uTime: { value: 0 }, uDead: { value: info.dead * FT + info.datum }, uRing: { value: 1 }, uSheet: { value: 1 }, uPaper: { value: new THREE.Vector3(...PAPER) }
    };
    uniforms.uGround.value.anisotropy = 4;
    const scene = new THREE.Scene();
    const land = terrain(material(uniforms, glsl.lakeVertex, glsl.lakeFragment), box.toArray(), { small: 3.84, levels: 6, low: -2, high: 14 });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), material(uniforms, glsl.sheetVertex, glsl.sheetFragment, { transparent: true, depthWrite: false }));
    sheet.frustumCulled = false;
    scene.add(land, sheet);
    const at = (c, r) => ground[clamp(r, 0, info.rows - 1) * info.cols + clamp(c, 0, info.cols - 1)];
    const cellOf = (x, z) => [Math.floor((x - box.x) * 1000 / info.cell), Math.floor((z - box.y) * 1000 / info.cell)];
    const probe = (x, z) => {
      const [c, r] = cellOf(x, z);
      if (c < 0 || r < 0 || c >= info.cols || r >= info.rows) return null;
      return { meters: at(c, r), lake: Boolean(reach[r * info.cols + c]) };
    };
    const toY = m => (m - uniforms.uZero.value) * glsl.STRETCH / 1000;
    const lake = lakes[name] = { name, scene, land, info, uniforms, places, probe, toY, limits: [3, 700],
      choose: () => land.choose(camera, 0, height / 300),
      topAt(x, z) { const p = probe(x, z); return p ? toY(p.lake ? Math.max(p.meters, uniforms.uLevel.value) : p.meters) : 0; } };
    lake.spots = places.map(([text, e, n, kind]) => ({ text, kind, x: (e - info.corner[0]) / 1000 + box.x, z: (info.corner[1] - n) / 1000 + box.y }));
    lake.shore = [];
    for (let r = 0; r < info.rows; r += 12) for (let c = 0; c < info.cols; c += 12) if (reach[r * info.cols + c]) lake.shore.push([box.x + c * info.cell / 1000, box.y + r * info.cell / 1000]);
    level(lake);
    return lake;
  }
  function level(lake) {
    lake.uniforms.uLevel.value = valueAt(lake.info.feet, month) * FT + lake.info.datum;
  }

  // ---------- Camera ----------
  function pose() {
    const o = camera.position.clone().sub(controls.target), dist = o.length();
    return { x: controls.target.x, y: controls.target.y, z: controls.target.z, dist, pitch: Math.asin(o.y / dist) / RAD, turn: Math.atan2(-o.x, o.z) / RAD };
  }
  function aim(v) {
    controls.target.set(v.x, v.y, v.z);
    const flat = Math.cos(v.pitch * RAD) * v.dist;
    camera.position.set(v.x - Math.sin(v.turn * RAD) * flat, v.y + Math.sin(v.pitch * RAD) * v.dist, v.z + Math.cos(v.turn * RAD) * flat);
    camera.near = v.dist * .05;
    camera.far = v.dist * 6 + 4000;
    camera.lookAt(controls.target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function place(v) { aim(v); draw(); }
  function between(a, b, t) {
    const v = {};
    for (const key of Object.keys(a)) {
      let delta = (b[key] ?? a[key]) - a[key];
      if (key === "turn") delta -= 360 * Math.round(delta / 360);
      v[key] = a[key] + delta * t;
    }
    v.dist = a.dist * ((b.dist ?? a.dist) / a.dist) ** t;
    return v;
  }
  // Move and zoom until the points fill the part of the window that no panel covers.
  function fit(points, turn, pitch, fill = 1) {
    const wide = (free.right - free.left) * fill, tall = (free.bottom - free.top) * fill, before = pose();
    let v = { x: 0, y: 0, z: 0, turn, pitch, dist: world.limits[1] * .6 };
    for (let round = 0; round < 9; round++) {
      aim(v);
      let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
      for (const [x, y, z] of points) {
        point.set(x, y, z).project(camera);
        const px = (point.x + 1) * width / 2, py = (1 - point.y) * height / 2;
        l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py);
      }
      const scale = 2 * v.dist * Math.tan(camera.fov / 2 * RAD) / height, a = turn * RAD;
      const across = ((l + r) / 2 - (free.left + free.right) / 2) * scale, ahead = -((t + b) / 2 - (free.top + free.bottom) / 2) * scale / Math.sin(pitch * RAD);
      v.x += Math.cos(a) * across + Math.sin(a) * ahead;
      v.z += Math.sin(a) * across - Math.cos(a) * ahead;
      v.dist = clamp(v.dist * Math.max((r - l) / wide, (b - t) / tall), ...world.limits);
    }
    aim(before);
    return v;
  }
  const rimPoints = west.west.rims.flat().filter((_, i) => i % 5 === 0).map(([x, y]) => [x, -glsl.THICK, -y]);
  function home(to = goal) {
    if (world.name === "west" && to > 1.5) return { x: middle[0] + 40, y: 60, z: -middle[1], turn: -24, pitch: 27, dist: 1750 * Math.max(1, 1.25 * height / width) };
    if (world.name === "west") return fit(rimPoints, -24, 38, 1);
    return fit(world.shore.map(([x, z]) => [x, 1, z]), ...world.info.look[width < height ? "tall" : "wide"], 1);
  }
  function near(i) {
    const [x, y, z] = glass.top(i), r = Math.max(glass.radius(i), 2.5), h = r * ASPECT, v = pose();
    return { x, y: y - h * .5, z, turn: v.turn, pitch: clamp(v.pitch, 22, 40), dist: Math.max(h * 5.5, 95) };
  }

  // done hears true at the end, or false when something else took over the camera.
  let ended = () => {};
  function animate(seconds, step, done = () => {}) {
    stop();
    if (reduced.matches) { step(1); done(true); return draw(); }
    ended = done;
    const start = performance.now();
    function tick(now) {
      const t = clamp((now - start) / 1000 / seconds);
      motion = t < 1 ? requestAnimationFrame(tick) : 0;
      step(t);
      draw();
      if (t === 1) { ended = () => {}; done(true); }
    }
    motion = requestAnimationFrame(tick);
  }
  function stop() {
    const tell = ended;
    cancelAnimationFrame(motion);
    motion = 0;
    ended = () => {};
    tell(false);
  }
  // The water joins on its own clock, so moving the camera never leaves it halfway.
  let arrive = () => {}, trip = Promise.resolve();
  function join(value) {
    cancelAnimationFrame(joining);
    joining = 0;
    joined = goal = value;
    arrange();
    draw();
    arrive();
  }
  function joinTo(value, seconds = Math.max(1.6, Math.abs(value - joined) * 2.6)) {
    if (value === goal) return trip;
    if (reduced.matches) { join(value); return trip = Promise.resolve(); }
    cancelAnimationFrame(joining);
    arrive();
    goal = value;
    const from = joined, start = performance.now();
    trip = new Promise(done => { arrive = done; });
    function tick(now) {
      const t = clamp((now - start) / 1000 / seconds);
      if (t === 1) return join(value);
      joined = from + (value - from) * ease(t);
      arrange();
      draw();
      joining = requestAnimationFrame(tick);
    }
    joining = requestAnimationFrame(tick);
    return trip;
  }
  const go = (to, seconds = 1.5, also = () => {}, done) => {
    const from = pose();
    animate(seconds, t => { place(between(from, to, ease(t))); also(ease(t)); }, done);
  };

  // ---------- Labels ----------
  let labels = [];
  function tag(text, kind) {
    const element = document.createElement("span");
    element.className = kind;
    element.append(text);
    layer.append(element);
    return element;
  }
  const westLabels = [];
  for (let i = 0; i < tankCount; i++) {
    const element = tag(i < reservoirs.length ? nameOf(i).name : nameOf(i).short || nameOf(i).name, i < reservoirs.length ? "vessel" : "vessel tank"), share = document.createElement("b");
    element.append(" ", share);
    westLabels.push({ i, element, share, rank: nameOf(i).cap });
  }
  westLabels.sort((a, b) => b.rank - a.rank);
  const stateLabels = STATES_AT.map(([text, x, y]) => ({ element: tag(text, "state"), x, y }));
  const measure = list => { for (const label of list) { label.w = label.element.offsetWidth; label.h = label.element.offsetHeight; } };
  function place_(label, x, y, taken, always, shifts = [0]) {
    let show = false;
    for (const shift of shifts) {
      const at = x + shift * label.w, box = { l: at - label.w / 2 - 3, r: at + label.w / 2 + 3, t: y - label.h - 1, b: y + 1 };
      show = always || box.l > free.left - 6 && box.r < free.right + 6 && box.t > free.top - 34 && box.b < free.bottom + 10 && !taken.some(o => o.l < box.r && o.r > box.l && o.t < box.b && o.b > box.t);
      if (show) { taken.push(box); x = at; break; }
    }
    if (show !== label.on) label.element.style.visibility = show ? "visible" : "hidden";
    label.on = show;
    if (show) label.element.style.transform = `translate(${(x - label.w / 2).toFixed(1)}px, ${(y - label.h).toFixed(1)}px)`;
    return show;
  }
  function tags() {
    const taken = [...panels];
    const inWest = world.name === "west";
    for (const label of [...westLabels, ...stateLabels]) if (!inWest && label.on !== false) { label.element.style.visibility = "hidden"; label.on = false; }
    for (const lake of Object.values(lakes)) if (lake !== world && lake.labels) for (const label of lake.labels) if (label.on !== false) { label.element.style.visibility = "hidden"; label.on = false; }
    if (inWest) {
      const scale = height / (2 * Math.tan(camera.fov / 2 * RAD)), settled = joined === 0 || joined === 1 || joined === 2;
      const front = [...westLabels].sort((a, b) => (b.i === selected || b.i === pointed) - (a.i === selected || a.i === pointed));
      // Where the glass is on the screen. It hides the names of the cylinders behind it.
      const bodies = [];
      for (let i = 0; i < tankCount; i++) {
        if (!glass.shown(i)) continue;
        const spot = glass.top(i), r = glass.radius(i), away = camera.position.distanceTo(point.set(...spot)), wide = r / away * scale;
        if (wide < 1.6 || point.project(camera).z > 1) continue;
        const x = (point.x + 1) * width / 2, y = (1 - point.y) * height / 2;
        bodies.push({ i, away, wide, l: x - wide, r: x + wide, t: y - 4, b: y + wide * ASPECT });
      }
      const behind = (i, x, y) => {
        const own = bodies.find(o => o.i === i);
        return own && bodies.some(o => o.wide > own.wide && o.away < own.away && x > o.l && x < o.r && y > o.t && y < o.b);
      };
      let left_ = width < 700 ? 9 : 24; // more names than this hide the water
      for (const label of front) {
        const { i } = label, spot = glass.top(i), size = glass.radius(i) * ASPECT / camera.position.distanceTo(point.set(...spot)) * scale;
        const wanted = labelsOn && left_ && glass.shown(i) && (i === selected || i === pointed || settled && size > (i < reservoirs.length ? 27 : 10));
        if (!wanted) { if (label.on !== false) { label.element.style.visibility = "hidden"; label.on = false; } continue; }
        const now = valueAt(nameOf(i).series, month), text = now == null ? "no data" : Math.round(now / nameOf(i).cap * 100) + "%";
        if (label.text !== text) { label.share.textContent = label.text = text; label.w = 0; }
        if (!label.w) measure([label]);
        point.set(...spot).project(camera);
        if (point.z > 1) continue;
        const x = (point.x + 1) * width / 2, y = (1 - point.y) * height / 2, front = i === selected || i === pointed;
        place_(label, x, y - 7, !front && behind(i, x, y) ? NOWHERE : taken, i === selected, width < 700 ? [0, .3, -.3] : undefined) && left_--;
      }
      if (!stateLabels[0].w) measure(stateLabels);
      // Keep state names off the glass.
      taken.push(...bodies.filter(o => o.wide > (width < 700 ? 0 : 5)));
      for (const label of stateLabels) {
        point.set(label.x, groundAt(label.x, label.y), -label.y).project(camera);
        place_(label, (point.x + 1) * width / 2, (1 - point.y) * height / 2, labelsOn && point.z < 1 && joined === 0 ? taken : NOWHERE);
      }
      return;
    }
    if (!world.labels) { world.labels = world.spots.map(spot => ({ ...spot, element: tag(spot.text, "spot " + spot.kind) })); measure(world.labels); }
    for (const label of world.labels) {
      point.set(label.x, world.topAt(label.x, label.z), label.z).project(camera);
      place_(label, (point.x + 1) * width / 2, (1 - point.y) * height / 2 - (label.kind === "water" ? 0 : 7), labelsOn ? taken : NOWHERE);
    }
  }

  // ---------- Drawing ----------
  function draw() { if (!queued) queued = requestAnimationFrame(render); }
  function render(now) {
    queued = 0;
    if (!world) return;
    // A slow computer gets fewer pixels, judged over about a second of steady motion.
    if ((motion || joining) && now - last < 250) {
      pace += (now - last - pace) * .06;
      if (pace > 38 && sharp > .45) { sharp *= .75; pace = 16; resize(); }
    }
    const flowing = world.name !== "west" && !reduced.matches && now < awake && !document.hidden;
    if (world.name !== "west") world.uniforms.uTime.value += clamp((now - last) / 1000, 0, .05);
    last = now;
    camera.near = controls.getDistance() * .05;
    camera.far = controls.getDistance() * 6 + 4000;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    world.choose();
    if (world.name === "west") {
      glass.sort(camera);
      westUniforms.uShadow.value = glass.shadows(renderer);
    }
    tags();
    renderer.render(world.scene, camera);
    if (flowing) draw();
  }
  function wake() { awake = performance.now() + 20000; draw(); }
  function resize() {
    width = root.clientWidth; height = root.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, width * height > 2.5e6 ? 1.25 : 2) * sharp);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.setViewOffset(width, height, (width - free.left - free.right) / 2, (height - free.top - free.bottom) / 2, width, height);
    camera.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(root);

  // ---------- Input ----------
  function pick(px, py) {
    mouse.set(px / width * 2 - 1, 1 - py / height * 2);
    ray.setFromCamera(mouse, camera);
    if (world.name === "west") { const hit = glass.pick(ray.ray); return hit && { vessel: hit.i }; }
    const { origin, direction } = ray.ray;
    if (direction.y > -.01) return null;
    let a = Math.max(0, (origin.y - 14) / -direction.y);
    const end = (origin.y + 2) / -direction.y, step = Math.max(.05, (end - a) / 320), under = d => origin.y + direction.y * d < world.topAt(origin.x + direction.x * d, origin.z + direction.z * d);
    for (let d = a; d <= end; d += step) {
      if (!under(d)) { a = d; continue; }
      let b = d;
      for (let i = 0; i < 9; i++) under((a + b) / 2) ? b = (a + b) / 2 : a = (a + b) / 2;
      return world.probe(origin.x + direction.x * b, origin.z + direction.z * b);
    }
    return null;
  }
  const point_ = i => { if (pointed !== i) { pointed = i; canvas.style.cursor = i >= 0 ? "pointer" : ""; draw(); } };
  controls.addEventListener("start", () => { stop(); touched(); });
  controls.addEventListener("change", wake);
  let hover = 0, pressed;
  canvas.addEventListener("pointermove", event => {
    if (event.pointerType === "touch" || event.buttons || hover) return;
    hover = requestAnimationFrame(() => {
      hover = 0;
      if (!world || motion || joining) return;
      const hit = pick(event.offsetX, event.offsetY);
      point_(hit?.vessel ?? -1);
      hovered(hit, event.offsetX, event.offsetY);
    });
  });
  canvas.addEventListener("pointerleave", () => { point_(-1); hovered(null); });
  canvas.addEventListener("pointerdown", event => { pressed = [event.offsetX, event.offsetY]; });
  canvas.addEventListener("click", event => {
    if (!world || !pressed || Math.hypot(event.offsetX - pressed[0], event.offsetY - pressed[1]) > 5) return;
    const hit = pick(event.offsetX, event.offsetY);
    if (world.name === "west") chosen(hit ? hit.vessel : -1);
    else hovered(hit, event.offsetX, event.offsetY);
  });
  canvas.addEventListener("keydown", event => {
    const turn = { ArrowLeft: -6, ArrowRight: 6 }[event.key], tip = { ArrowUp: 4, ArrowDown: -4 }[event.key], zoom = { "+": .8, "=": .8, "-": 1.25 }[event.key];
    if (!turn && !tip && !zoom && event.key !== "Home") return;
    event.preventDefault();
    stop();
    touched();
    if (event.key === "Home") return go(home());
    const v = pose();
    if (event.shiftKey && (turn || tip)) {
      const a = v.turn * RAD, across = (turn || 0) / 60 * v.dist, ahead = (tip || 0) / 40 * v.dist;
      v.x += Math.cos(a) * across + Math.sin(a) * ahead;
      v.z += Math.sin(a) * across - Math.cos(a) * ahead;
    } else {
      v.turn += turn || 0;
      v.pitch = clamp(v.pitch + (tip || 0), 9, 88);
      v.dist = clamp(v.dist * (zoom || 1), ...world.limits);
    }
    place(v);
    wake();
  });

  const westWorld = buildWest();
  function show(next) {
    world = next;
    [controls.minDistance, controls.maxDistance] = next.limits;
    pointed = -1;
    canvas.style.cursor = "";
    wake();
  }
  show(westWorld);
  arrange();
  resize();
  return {
    renderer, pose, place, between, go, animate, stop, near, home, draw, wake, fit, buildLake, nameOf, veil,
    count: { reservoirs: reservoirs.length, all },
    west: () => show(westWorld), lake: lake => show(lake), world: () => world,
    room(space, blocked) { free = space; panels = blocked; resize(); },
    month(value) { month = value; if (world.name === "west") arrange(); for (const lake of Object.values(lakes)) level(lake); wake(); },
    join, joinTo,
    joined: () => joined,
    select(i) { selected = i; arrange(); draw(); },
    labels(on) { labelsOn = on; draw(); },
    sheet(lake, on) { lake.uniforms.uSheet.value = on; draw(); },
    zoom(factor) { const v = pose(); go({ ...v, dist: clamp(v.dist * factor, ...world.limits) }, .35); },
    colorOf
  };
}
