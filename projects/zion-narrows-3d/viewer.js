// The page: two views, the sun chart, the walk and the lidar view.
import * as THREE from "three";
import { createNavControls } from "/assets/js/nav-controls.mjs";
import { createScene } from "./scene.js";
import { sunAt, timeOf, dayName, clock } from "./sun.js";
import { makeLeaves, seasonOf } from "./leaves.js";
import { makeStones } from "./stones.js";
import { makeDots } from "./dots.js";
import { makeStrip, FIRST, LAST } from "./strip.js";
import { slice } from "./slice.js";

const $ = (id) => document.getElementById(id);
const { min, max, hypot, PI, sin, cos, atan2, exp, floor, round, abs } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const RAD = PI / 180, EYE = 1.65, FEET = 3.28084;
const feet = (m) => round(m * FEET);
const STARTS = { k: 1262, minutes: 975, day: 127 };   // May 7, the day in the GoPro video

export async function start(onBytes) {
  const root = $("experience"), canvas = $("view"), ask = new URLSearchParams(location.search), shot = ask.has("shot");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), still = () => reduce.matches || shot;
  const world = await createScene(canvas, onBytes), { camera, river, shared, scene, solid } = world;
  await world.loadLand(onBytes);
  root.hidden = false;
  if (shot) root.classList.add("shot");

  const num = (name, low, high, other) => { const v = ask.has(name) ? Number(ask.get(name)) : NaN; return Number.isFinite(v) ? clamp(v, low, high) : other; };
  let mode = "above", k = num("place", 0, river.last, STARTS.k), side = 0, minutes = num("time", FIRST, LAST, STARTS.minutes), day = num("day", 1, 365, STARTS.day);
  let dirty = 4, nav = null, flight = null, auto = false, playing = null, scan = 0, scanTo = 0, facts = 0, sun = null;
  const wake = (n = 3) => { dirty = max(dirty, n); };
  const look = { yaw: 0, pitch: 7 * RAD, fov: 66, turned: -9 }, held = new Set(), eye = { y: 0 };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms)), tell = (t) => { $("say").textContent = t; };
  world.onPart = () => wake(3);

  // ---- light and season ----
  function relight() {
    sun = sunAt(timeOf(day, minutes));
    world.light(sun);
    if (world.leaves) { const s = seasonOf(day); world.leaves.season.uGold.value = s.gold; world.leaves.season.uBare.value = s.bare; }
    strip.mark(k, minutes);
    $("time-word").textContent = clock(minutes);
    $("hour").setAttribute("aria-valuetext", clock(minutes));
    wake();
  }
  const strip = makeStrip($("strip"), river);
  $("ticks").innerHTML = river.places.map((p) => `<li style="left: ${(p.k / river.last * 100).toFixed(2)}%">${p.name}</li>`).join("");
  function setTime(m, fromSlider) { minutes = clamp(m, FIRST, LAST); if (!fromSlider) $("hour").value = round(minutes); relight(); facts = 1; soon(); }
  function setDay(d) {
    day = d;
    $("day-word").textContent = $("day-out").textContent = dayName(day);
    $("day").setAttribute("aria-valuetext", dayName(day));
    strip.day(day);
    relight();
    world.shadeStale = true;
    facts = 1;
  }

  // ---- standing in the river ----
  const along = (list, at) => river.at(list, at);
  const place = (at, off) => { const i = floor(clamp(at, 0, river.n - 2)); return [along(river.x, at) + off * river.tz[i], along(river.z, at) - off * river.tx[i]]; };
  const heading = (at, ahead = 9) => { const [a, b] = [at, at + ahead].map((v) => { const c = clamp(v, 0, river.n - 2); return place(c, along(river.way, c)); }); return atan2(b[0] - a[0], -(b[1] - a[1])); };
  const ground = (at, off) => { const f = river.floor(at, off); return f === null ? null : max(-0.75, f); };
  const eyeAt = (at, off) => along(river.level, at) + (ground(at, off) ?? -0.4) + EYE;
  function aim() {
    const y = look.yaw, p = look.pitch, c = camera.position;
    camera.up.set(0, 1, 0);
    camera.lookAt(c.x + sin(y) * cos(p), c.y + sin(p), c.z - cos(y) * cos(p));
  }
  function putDown(at) {
    k = clamp(at, 0, river.last);
    side = river.at(river.way, k);
    const [x, z] = place(k, side);
    eye.y = eyeAt(k, side);
    return new THREE.Vector3(x, eye.y, z);
  }
  function step(dx, dz) {
    const c = camera.position, here = ground(k, side) ?? 0;
    const fits = (x, z) => {
      const n = river.nearest(x, z, k), f = ground(n.k, n.side), far = river.nearest(x + dx / hypot(dx, dz) * 0.6, z + dz / hypot(dx, dz) * 0.6, k);
      return n.k <= river.last && f !== null && f < 3.2 && f - here < 0.5 + hypot(dx, dz) * 0.9 && ground(far.k, far.side) !== null ? n : null;
    };
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.4, -1.4]) {
      const x = c.x + dx * cos(turn) - dz * sin(turn), z = c.z + dx * sin(turn) + dz * cos(turn), n = fits(x, z);
      if (!n) continue;
      c.x = x; c.z = z; k = n.k; side = n.side;
      return true;
    }
    return false;
  }
  function walk(dt) {
    let ahead = 0, right = 0;
    if (held.has("KeyW") || held.has("ArrowUp")) ahead++;
    if (held.has("KeyS") || held.has("ArrowDown")) ahead--;
    if (held.has("KeyD") || held.has("ArrowRight")) right++;
    if (held.has("KeyA") || held.has("ArrowLeft")) right--;
    let moved = false;
    if (ahead || right) {
      if (auto) setAuto(false);
      const pace = held.has("ShiftLeft") || held.has("ShiftRight") ? 9 : 2.8, l = hypot(ahead, right), g = min(pace * dt, 0.5);
      moved = step((sin(look.yaw) * ahead + cos(look.yaw) * right) / l * g, (-cos(look.yaw) * ahead + sin(look.yaw) * right) / l * g);
    } else if (auto) {
      if (k > river.last - 6) { setAuto(false); return; }
      // Walk toward a point a little ahead on the river line, and look where the canyon goes.
      const [x, z] = place(k + 4, river.at(river.way, k + 4)), a = atan2(x - camera.position.x, -(z - camera.position.z)), g = 2.1 * dt;
      if (!step(sin(a) * g, -cos(a) * g)) { k = min(river.n - 3, k + 1); side = river.at(river.way, k); const [u, v] = place(k, side); camera.position.x = u; camera.position.z = v; }
      moved = true;
      if (performance.now() / 1000 - look.turned > 3) {
        const want = heading(k + 3, 14), d = atan2(sin(want - look.yaw), cos(want - look.yaw));
        look.yaw += d * (1 - exp(-dt * 0.55));
        look.pitch += (7 * RAD - look.pitch) * (1 - exp(-dt * 0.4));
      }
    }
    const want = eyeAt(k, side), stroll = auto && !still() ? sin(performance.now() / 1000 * 6.2) * 0.014 : 0;
    eye.y += (want - eye.y) * (1 - exp(-dt * 5));
    camera.position.y = eye.y + stroll;
    if (moved) { facts = max(facts, 1); arrive(); wake(4); }
    if (moved || abs(want - eye.y) > 0.004) wake(4);
  }
  function setAuto(on) {
    auto = on;
    $("walk").setAttribute("aria-pressed", String(on));
    $("walk").innerHTML = on ? "Stop" : 'Walk<span class="long"> upstream</span>';
    wake();
  }
  // Fetch what is near this place, and lay the loose stones.
  function arrive() {
    world.stream(k);
    world.leaves?.stream(k);
    if (scanTo > 0 || scan > 0) world.dots?.stream(k);
    if (world.stones?.lay(camera.position.x, camera.position.z, k)) world.shadeStale = true;
    strip.mark(k, minutes);
    $("place").value = round(k);
    soon();
  }

  // ---- moving between views ----
  const middle = new THREE.Vector3(860, 210, -1560);
  // The part of the window that the panels leave free: left, top, right, bottom.
  const room = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, p = $("panel").getBoundingClientRect(), d = $("dock").getBoundingClientRect();
    return shot || root.classList.contains("bare") || !d.height ? [0, 0, w, h] : w > 720 ? [p.right, 66, w, d.top] : [0, p.top + h * 0.25, w, d.top];
  };
  // Stand back far enough that the whole walk fits in that part, with space for the names, and find how far to move the picture.
  function aboveView() {
    const a = 197 * RAD, w = canvas.clientWidth, h = canvas.clientHeight, [l, t, right, b] = room(), c = new THREE.PerspectiveCamera(38, w / h, 10, 1e5), p = new THREE.Vector3(), names = min(170, w * 0.3);
    let d = 3000, shift;
    for (let i = 0; i < 8; i++) {
      c.position.set(middle.x + sin(a) * d * 0.86, middle.y + d * 0.52, middle.z - cos(a) * d * 0.86);
      c.lookAt(middle);
      c.updateMatrixWorld();
      const box = new THREE.Box2();
      for (let at = river.places[0].k; at <= river.last; at += 30) { p.set(along(river.x, at), along(river.level, at), along(river.z, at)).project(c); box.expandByPoint(new THREE.Vector2((p.x + 1) / 2 * w, (1 - p.y) / 2 * h)); }
      shift = [(box.min.x + box.max.x + names) / 2 - (l + right) / 2, (box.min.y + box.max.y) / 2 - (t + b) / 2];
      d = clamp(d * max((box.max.x - box.min.x + names) / (right - l - 30), (box.max.y - box.min.y) / (b - t - 60)), 2300, 6200);
    }
    return { position: c.position.clone(), target: middle.clone(), fov: 38, shift };
  }
  function lens(f, near) { camera.fov = f; camera.near = near; camera.updateProjectionMatrix(); }
  function frame() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (shot || root.classList.contains("bare")) camera.clearViewOffset();
    else if (mode === "above") camera.setViewOffset(w, h, ...aboveView().shift, w, h);
    else camera.setViewOffset(w, h, 0, h * (w > 900 ? 0.045 : 0.10), w, h);
  }
  function setNav(target) {
    nav?.dispose();
    nav = null;
    if (mode !== "above") return;
    const v = aboveView();
    nav = createNavControls(camera, canvas, {
      bounds: new THREE.Box3(new THREE.Vector3(-1900, -50, -5200), new THREE.Vector3(3600, 1100, 1900)), pick: (ray) => land.hit(ray.ray.origin, ray.ray.direction), fallbackDepth: () => 2600, minAhead: 60,
      floor: (x, z) => land.at(x, z), clearance: 45, minPolar: 0.75, maxPolar: PI - 0.02, home: () => v, label: "3D view of the Narrows from above. Drag to turn, scroll to zoom. The buttons take you down to the river.",
    });
    nav.controls.target.copy(target);
    camera.lookAt(target);
    nav.controls.addEventListener("change", () => wake());
  }
  function setMode(next) {
    mode = next;
    root.dataset.mode = mode;
    $("to-above").setAttribute("aria-pressed", String(mode === "above"));
    $("to-river").setAttribute("aria-pressed", String(mode === "river"));
    canvas.setAttribute("aria-label", mode === "above" ? "3D view of the Narrows from above" : "3D view from the river. Drag to look. Walk with the arrow keys or W, A, S and D.");
  }
  function fly(to, seconds, far) {
    const m = new THREE.Matrix4().lookAt(to.position, to.target, new THREE.Vector3(0, 1, 0));
    return new Promise((done) => {
      flight = { t: 0, seconds: still() ? 0 : seconds, done, from: { p: camera.position.clone(), q: camera.quaternion.clone(), fov: camera.fov, far: shared.uFar.value }, to: { p: to.position.clone(), q: new THREE.Quaternion().setFromRotationMatrix(m), fov: to.fov, far } };
      wake();
    });
  }
  function advance(dt) {
    const f = flight, { from: a, to: b } = f;
    f.t = f.seconds ? min(1, f.t + dt / f.seconds) : 1;
    const g = ease(f.t), down = b.p.y < a.p.y, low = down ? b.p : a.p, high = down ? a.p : b.p, u = down ? g : 1 - g;
    // First over the river, then straight down between the walls: the last part of the way follows the canyon's own gap.
    const top = low.y + 420, s = 1 - (1 - clamp(u / 0.62)) ** 2, y = u < 0.62 ? high.y + (top - high.y) * (1 - (1 - u / 0.62) ** 1.6) : top + (low.y - top) * ease(clamp((u - 0.55) / 0.45));
    camera.position.set(high.x + (low.x - high.x) * s, u < 0.62 ? y : min(top, max(low.y, y)), high.z + (low.z - high.z) * s);
    camera.quaternion.slerpQuaternions(a.q, b.q, ease(clamp(down ? f.t * 1.25 - 0.25 : f.t * 1.4)));
    shared.uFar.value = a.far + (b.far - a.far) * g;
    lens(a.fov + (b.fov - a.fov) * g, max(0.12, min(4, (camera.position.y - low.y) * 0.05)));
    shared.uHaze.value.w = 1 / (9000 + 34000 * shared.uFar.value);
    wake(4);
    if (f.t >= 1) { camera.position.copy(b.p); flight = null; f.done(); }
  }
  let busy = false, going = null;
  function go(next, at, seconds) {
    if (!busy) return going = travel(next, at, seconds);
    if (!waiting) return null;
    if (at !== undefined) jump(at);
    return going;
  }
  async function travel(next, at, seconds = 1) {
    busy = true;
    try {
      if (next === "river" && !world.full) {
        // The way down ends at the place chosen last while the walls load.
        if (at !== undefined) jump(at);
        at = undefined;
        waiting = true;
        await full;
        waiting = false;
        note("");
      }
      at ??= k;
      nav?.setEnabled(false);
      setAuto(false);
      held.clear();
      if (next === "river") {
        setMode("river");
        const p = putDown(at);
        world.stream(k);
        world.leaves?.stream(k);
        look.yaw = heading(k + 2, 16);
        look.pitch = 7 * RAD;
        world.stones?.lay(p.x, p.z, k);
        frame();
        await fly({ position: p, target: p.clone().add(new THREE.Vector3(sin(look.yaw) * cos(look.pitch), sin(look.pitch), -cos(look.yaw) * cos(look.pitch))), fov: look.fov }, 5.2 * seconds, 0);
        world.shadeStale = true;
        setNav();
        arrive();
        tell(`In the river, mile ${max(0, river.mile(k)).toFixed(1)}.`);
      } else {
        setMode("above");
        frame();
        const v = aboveView();
        await fly(v, 4 * seconds, 1);
        setNav(v.target);
        tell("The view from above.");
      }
      facts = 1;
      arriving = false;
      share();
    } finally { busy = false; wake(5); }
  }
  // A new place on the walk. Short moves glide, and long ones cut through black.
  let hop = null;
  async function jump(to) {
    to = clamp(to, 0, river.last);
    if (mode === "above" || busy) { k = to; strip.mark(k, minutes); $("place").value = round(k); facts = 1; world.stream(k); wake(); return; }
    setAuto(false);
    hop = to;
    if (jump.running) return;
    jump.running = true;
    while (hop !== null) {
      const goal = hop;
      hop = null;
      if (!still()) await fade(0, 130);
      camera.position.copy(putDown(goal));
      look.yaw = heading(k + 2, 16);
      look.pitch = 7 * RAD;
      aim();
      world.stones && (world.stones.last = null);
      arrive();
      world.shadeStale = true;
      world.jolt();
      for (let i = 0; i < 40 && hop === null && !world.ready(k, 0.8); i++) await wait(50);
      facts = 1;
      wake(6);
      if (hop === null && !still()) await fade(1, 260);
    }
    world.finish.uFade.value = 1;
    jump.running = false;
    wake(6);
    share();
  }
  let fading = null;
  const fade = (to, ms) => new Promise((done) => { fading = { from: world.finish.uFade.value, to, t: 0, s: ms / 1000, done }; wake(6); });

  // ---- lidar view ----
  async function setDots(on) {
    $("dots").setAttribute("aria-checked", String(on));
    $("dots-word").textContent = on ? "on" : "off";
    if (on && !world.dots) {
      $("dots").disabled = true;
      note("Loading the lidar points…");
      try { world.dots = await makeDots(world); scene.add(world.dots.group); await world.dots.loadAll(); note(""); } catch (error) { note(error.message, 5000); $("dots").setAttribute("aria-checked", "false"); $("dots-word").textContent = "off"; return; } finally { $("dots").disabled = false; }
    }
    if (on && mode === "river") { world.dots.stream(k); for (let i = 0; i < 60 && !world.dots.near(k); i++) await wait(50); }
    const c = mode === "above" ? middle : camera.position;
    if (scan < 0.5 || scan > 9000) { shared.uScan.value.x = c.x; shared.uScan.value.y = c.y; shared.uScan.value.z = c.z; }
    if (!on && scan > 9000) scan = mode === "above" ? 3200 : 420;
    scanTo = on ? 1 : 0;
    if (still()) scan = on ? 1e5 : 0;
    world.onlyDots = false;
    facts = 1;
    wake(6);
  }
  function sweep(dt) {
    const most = mode === "above" ? 3400 : 430, before = scan;
    if (scanTo && scan < 9000) { scan += dt * (14 + scan * 1.35); if (scan > most) { scan = 1e5; } }
    if (!scanTo && scan > 0) { scan -= dt * (14 + scan * 1.9); if (scan <= 0.6) scan = 0; }
    if (scan !== before) wake(4);
    shared.uScan.value.w = scan > 0 ? scan : -1;
    world.onlyDots = scan > 9000;
    if (world.dots) world.dots.group.visible = scan > 0;
    world.finish.uFixed.value = clamp(scan / (mode === "above" ? 1400 : 170));
  }

  // ---- what to say about this place ----
  function describe() {
    const mi = river.mile(k), names = river.places, i = floor(k);
    let near = names[0];
    for (const p of names) if (p.k <= k + 25) near = p;
    const gap = (Math.round(mi * 10) - Math.round(near.mi * 10)) / 10, name = near.name.replace(/^End of/, "the end of").replace(/^Temple/, "the Temple");
    $("place-name").textContent = `Mile ${max(0, mi).toFixed(1)}`;
    $("place-near").textContent = abs(k - near.k) < 26 ? near.name : k < near.k ? `Below ${name}` : gap < .1 ? `Just upstream of ${name}` : `${gap.toFixed(1)} miles upstream of ${name}`;
    const wide = river.wide[i] / 10, high = river.high[floor(i / 2)] / 10, open = river.open[floor(i / 2)] / 255;
    $("wide").textContent = wide > 300 ? "Wide open" : `${feet(wide).toLocaleString("en-US")} ft`;
    $("high").textContent = `${feet(high).toLocaleString("en-US")} ft`;
    $("open").textContent = `${max(1, round(open * 100))}%`;
    const s = strip.spells(k), all = s.reduce((t, [a, b]) => t + b - a, 0);
    $("sunlit").textContent = !s.length ? "None" : s.length > 2 || all < 10 ? `${all} min` : s.map(([a, b]) => `${clock(a)} to ${clock(b)}`.replace(/ ([ap]\.m\.) to (.*) \1/, " to $2 $1")).join(", ");
    $("place").setAttribute("aria-valuetext", `Mile ${max(0, mi).toFixed(1)}`);
    $("place-out").textContent = `Mile ${max(0, mi).toFixed(1)}`;
    drawSlice(wide);
  }
  function drawSlice(wide) {
    const half = clamp(wide * 1.25, 42, 160), lines = slice(world, k, half), w = 284, h = 190, s = w / (2 * half), y0 = h - 16;
    const X = (a) => (w / 2 + a * s).toFixed(1), Y = (b) => (y0 - b * s).toFixed(1);
    let d = "";
    for (const [a, b, c, e] of lines) d += `M${X(a)} ${Y(b)}L${X(c)} ${Y(e)}`;
    const bar = half > 90 ? 200 : 100, px = bar / FEET * s, i = floor(k), up = sun ? sun.dir : [0, 1, 0], across = up[0] * river.tz[i] - up[2] * river.tx[i], ray = sun && sun.alt > 0 ? `<path class="ray" d="M${X(0)} ${Y(0.4)}L${X(across * 400)} ${Y(up[1] * 400)}"/>` : "";
    $("slice").innerHTML = `<path class="river" d="M${X(-half)} ${Y(0)}H${X(half)}"/>${ray}<path class="rock" d="${d}"/><circle cx="${X(0)}" cy="${Y(1)}" r="3.4"/><path class="bar" d="M${(w - 8 - px).toFixed(1)} ${h - 5}h${px.toFixed(1)}"/><text x="${(w - 14 - px).toFixed(1)}" y="${h - 2}" text-anchor="end">${bar} ft</text>`;
  }

  // ---- labels in the view from above ----
  const labels = river.places.map((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "spot";
    b.textContent = p.name;
    b.setAttribute("aria-label", `Stand in the river at ${p.name}`);
    b.addEventListener("click", () => go("river", p.k));
    $("labels").append(b);
    return { b, k: p.k };
  });
  const you = document.createElement("button");
  you.type = "button";
  you.className = "spot you";
  you.textContent = "Stand here";
  you.addEventListener("click", () => go("river", k));
  $("labels").append(you);
  const v3 = new THREE.Vector3();
  function layLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight, show = mode === "above" && !flight, taken = show ? [$("panel"), $("dock"), $("top")].map((e) => e.getBoundingClientRect()) : [];
    for (const { b, k: at } of [{ b: you, k }, ...labels]) {
      v3.set(along(river.x, at), along(river.level, at) + 2, along(river.z, at)).project(camera);
      const x = (v3.x + 1) / 2 * w, y = (1 - v3.y) / 2 * h, box = { left: x - 8, right: x + 22 + b.textContent.length * 7.6, top: y - 9, bottom: y + 9 };
      // A name that would lie under a panel or on another name is left out.
      b.hidden = !show || v3.z > 1 || x < 0 || x > w - 40 || y > h || (b !== you && abs(at - k) < 40) || taken.some((o) => o.width !== 0 && box.left < o.right && box.right > o.left && box.top < o.bottom && box.bottom > o.top);
      if (b.hidden) continue;
      taken.push(box);
      b.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    line.visible = mode === "above" && !shot;
  }
  // The river's line, drawn over the land, because the canyon hides it.
  const path = new THREE.BufferGeometry(), spots = [];
  for (let i = 0; i <= river.last; i += 2) spots.push(river.x[i], river.level[i] + 1, river.z[i]);
  path.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  const line = new THREE.Line(path, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthTest: false, depthWrite: false, uniforms: { uSunCol: shared.uSunCol }, vertexShader: "void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }", fragmentShader: "precision highp float; out vec4 outColor; void main() { outColor = vec4(vec3(.35, .75, 1.) * 1.2, .55); }" }));
  line.renderOrder = 9;
  line.frustumCulled = false;
  scene.add(line);
  world.extras = [];

  function note(text, ms = 0) {
    $("caption").textContent = text;
    $("caption").classList.toggle("on", Boolean(text));
    if (ms) setTimeout(() => { if ($("caption").textContent === text) note(""); }, ms);
  }
  let arriving = ask.get("view") !== "above";   // the address keeps what it asked for until the first way down ends
  function share() {
    if (shot || arriving) return;
    const u = new URL(location.href);
    u.search = `?place=${round(k)}&time=${round(minutes)}&day=${day}${mode === "above" ? "&view=above" : ""}${ask.has("local") ? "&local" : ""}`;
    history.replaceState(null, "", u);
  }
  // While a visitor walks or the day plays, the address follows about once a second.
  let later = null;
  function soon() { later ??= setTimeout(() => { later = null; if (!flight && !jump.running) share(); }, 900); }

  // ---- controls ----
  $("hour").addEventListener("input", () => { stopDay(); setTime(Number($("hour").value), true); });
  $("day").addEventListener("input", () => setDay(Number($("day").value)));
  $("place").addEventListener("input", () => jump(Number($("place").value)));
  for (const id of ["hour", "day"]) $(id).addEventListener("change", share);
  let drag = false;
  const chart = $("strip");
  const take = (e) => { const r = strip.read(e); stopDay(); setTime(r.minutes); if (abs(r.k - k) > 6) jump(r.k); };
  chart.addEventListener("pointerdown", (e) => { drag = true; chart.setPointerCapture(e.pointerId); take(e); });
  chart.addEventListener("pointermove", (e) => { if (drag) take(e); });
  for (const n of ["pointerup", "pointercancel"]) chart.addEventListener(n, () => { drag = false; share(); });
  $("to-above").addEventListener("click", () => { if (mode !== "above") go("above"); });
  $("to-river").addEventListener("click", () => { if (mode !== "river") go("river"); });
  $("walk").addEventListener("click", async () => { if (mode !== "river") await go("river"); if (mode === "river") setAuto(!auto); });
  $("hide").addEventListener("click", () => {
    const bare = root.classList.toggle("bare");
    $("hide").setAttribute("aria-expanded", String(!bare));
    $("hide").firstChild.data = bare ? "Show" : "Hide";
    frame();
    wake(4);
  });
  $("dots").addEventListener("click", () => setDots($("dots").getAttribute("aria-checked") !== "true"));
  function stopDay() { playing = null; $("play").textContent = "Play the day"; $("play").setAttribute("aria-pressed", "false"); }
  $("play").addEventListener("click", () => {
    if (playing) { stopDay(); return; }
    playing = { from: minutes > 1150 ? 360 : minutes };
    if (minutes > 1150) setTime(360);
    $("play").textContent = "Stop";
    $("play").setAttribute("aria-pressed", "true");
    wake();
  });
  let last = null;
  canvas.addEventListener("pointerdown", (e) => { if (mode !== "river" || flight) return; canvas.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointermove", (e) => {
    if (!last || mode !== "river" || flight) return;
    const s = look.fov / canvas.clientHeight * RAD * 1.25;
    look.yaw -= (e.clientX - last[0]) * s;
    look.pitch = clamp(look.pitch + (e.clientY - last[1]) * s, -1.2, 1.5);
    look.turned = performance.now() / 1000;
    last = [e.clientX, e.clientY];
    aim();
    wake();
  });
  for (const n of ["pointerup", "pointercancel"]) canvas.addEventListener(n, () => { last = null; });
  canvas.addEventListener("wheel", (e) => {
    if (mode !== "river" || flight) return;
    e.preventDefault();
    look.fov = clamp(look.fov * exp(e.deltaY * 0.0012), 24, 84);
    lens(look.fov, 0.12);
    wake();
  }, { passive: false });
  const walks = /^(Key[WASD]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/;
  canvas.addEventListener("keydown", (e) => {
    if (mode !== "river" || e.ctrlKey || e.metaKey || e.altKey || !walks.test(e.code)) return;
    e.preventDefault();
    held.add(e.code);
    wake();
  });
  addEventListener("keyup", (e) => held.delete(e.code));
  addEventListener("blur", () => held.clear());
  canvas.addEventListener("focusout", () => held.clear());

  // ---- the size of the picture. It gets smaller on a slow computer ----
  let quality = 1, slow = [], tried = 0;
  const ratio = () => min(devicePixelRatio || 1, 1.6, Math.sqrt(2.4e6 / max(1, canvas.clientWidth * canvas.clientHeight)));
  function resize() {
    world.setScale(quality);
    frame();
    world.resize(canvas.clientWidth, canvas.clientHeight, ratio());
    frame();
    strip.size();
    wake(5);
  }
  new ResizeObserver(resize).observe(canvas);
  function pace(ms) {
    if (shot || flight || ms > 400) return;
    slow.push(ms);
    if (slow.length < 45) return;
    const mid = slow.sort((a, b) => a - b)[22];
    slow = [];
    if (mid > 27 && quality > 0.5) { quality *= 0.84; tried++; resize(); } else if (mid < 10 && quality < 1 && tried < 4) { quality = min(1, quality * 1.12); tried++; resize(); }
  }

  // ---- begin ----
  const land = world.heights();
  resize();
  strip.day(day);
  setDay(day);
  setTime(minutes);
  const first = aboveView();
  shared.uFar.value = 1;
  shared.uHaze.value.w = 1 / 43000;
  lens(first.fov, 4);
  camera.position.copy(first.position);
  camera.lookAt(first.target);
  setMode("above");
  frame();
  $("place").max = river.last;
  $("place").value = round(k);
  $("day").value = day;

  let before = performance.now(), said = 0, drawn = false;
  function tick(now) {
    requestAnimationFrame(tick);
    const gap = now - before, dt = min(0.05, gap / 1000);
    before = now;
    if (document.hidden) return;
    if (playing) { if (minutes >= 1210) stopDay(); else { setTime(minutes + dt * 34); wake(2); } }
    if (flight) advance(dt);
    else if (mode === "river") { walk(dt); aim(); }
    if (nav) { nav.update(); if (nav.busy) wake(2); }
    sweep(dt);
    if (fading) { const f = fading; f.t += dt / f.s; world.finish.uFade.value = f.from + (f.to - f.from) * clamp(f.t); wake(3); if (f.t >= 1) { fading = null; f.done(); } }
    if (facts && now - said > (auto || held.size ? 700 : playing ? 250 : 120) && !flight) { facts = 0; said = now; describe(); }
    // The river moves, so the view from the river is always drawn, unless the visitor asked for less motion.
    const live = mode === "river" && !still() && !world.onlyDots;
    if (!live && dirty <= 0 && !flight) { drawn = false; return; }
    if (dirty > 0) dirty--;
    world.render(dt, still() ? 5 : now / 1000, mode === "river" && shared.uFar.value < 0.5 ? k : null);
    layLabels();
    if (live && drawn) pace(gap);
    drawn = true;
  }
  requestAnimationFrame(tick);

  // The full rock comes after the first picture, and the plants, stones and sharp photographs after that.
  let waiting = false, got = 0;
  const full = world.loadFull((n) => { got += n; if (waiting) note(`Loading the canyon walls… ${(got / 1e6).toFixed(0)} MB`); }).then(() => { facts = 1; wake(6); });
  const plants = full.then(async () => {
    world.leaves = await makeLeaves(world);
    scene.add(world.leaves.group);
    solid.add(world.leaves.wood);
    world.stones = makeStones(world);
    scene.add(world.stones.group);
    world.extras.push(world.leaves.group, world.stones.group);
    relight();
    await world.leaves.loadFar(onBytes);
    world.shadeStale = true;
    if (mode === "river") arrive();
    wake(6);
    await world.sharpen();
    wake(6);
  }).catch((error) => { console.warn("plants", error); });
  setNav(first.target);
  facts = 1;
  if (shot) await plants;
  if (ask.get("view") !== "above") { if (!still()) await wait(900); await go("river", undefined, 1.15); }
  await full;
  if (ask.has("lidar")) await setDots(true);
  window.narrows = { world, go, jump, setTime, setDay, setDots, look, aim, wake, get k() { return k; } };
  if (shot) {
    if (ask.has("yaw")) look.yaw += Number(ask.get("yaw")) * RAD;
    if (ask.has("tilt")) look.pitch = Number(ask.get("tilt")) * RAD;
    if (ask.has("fov")) { look.fov = Number(ask.get("fov")); lens(look.fov, 0.12); }
    for (let i = 0; i < 100 && mode === "river" && !world.ready(k, 3); i++) await wait(100);
    await wait(1500);
    world.shadeStale = true;
    world.jolt();
    wake(8);
    await wait(600);
  }
  document.body.dataset.ready = "1";
}
