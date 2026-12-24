import * as THREE from "three";
import { createNavControls } from "/assets/js/nav-controls.mjs";
import { load, createScene, toScene } from "./scene.js";
import { sunAt } from "../moab-exposure/model.js";
import { fromMountain } from "../where-utah-gets-dark/astro.js";
import { Walk, sees, areaFrom, outlook, EYE, FEET, MILE } from "./walk.js";
import { LOOKS, STOPS, TEXTS, pace } from "./story.js";

const $ = (id) => document.getElementById(id);
const { min, max, hypot, PI, sin, cos, exp, floor } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const RAD = PI / 180, FULL_TURN = 2 * PI;
const turnTo = (a, b) => { const d = (b - a) % FULL_TURN; return d > PI ? d - FULL_TURN : d < -PI ? d + FULL_TURN : d; };
export const miles = (m2) => { const v = m2 / MILE / MILE; return v < 0.0995 ? v.toFixed(3) : v.toFixed(2); };

export async function start(onStep) {
  const data = await load(onStep), { info } = data;
  $("experience").hidden = false;
  const canvas = $("view"), root = $("experience"), frame = $("other");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), ask = new URLSearchParams(location.search);
  const sun = sunAt(fromMountain(ask.get("date") || "2026-11-05", 0, Number(ask.get("time")) || 595), 37.21, -112.95);
  const world = createScene(canvas, data, sun), { camera, second, ground, uniforms: U } = world;
  const walk = new Walk(info, toScene, ground);
  const shot = ask.has("shot");
  if (shot) root.classList.add("shot");

  let mode = "trail", s = 0, playing = false, spot = null, nav = null, dirty = 3, fresh = true, flight = null, colors = false, names = true;
  const look = { yaw: 0, pitch: 0, fov: 66, own: false }, held = new Set();
  const wake = (n = 2) => { dirty = max(dirty, n); };

  const ahead = outlook(walk, ground);
  // Where the head points on the walk: toward the open side of the trail ahead, or at the view where there is one.
  function heading(at) {
    let yaw = ahead(at), pitch = -5 * RAD;
    for (const { from, to, bearing, tilt, fade = 14 } of LOOKS) {
      const w = ease(clamp((at - from + fade) / fade) * clamp((to + fade - at) / fade));
      if (w > 0) { yaw += turnTo(yaw, bearing * RAD) * w; pitch += (tilt * RAD - pitch) * w; }
    }
    return { yaw, pitch };
  }

  // The count of ground in sight has no trees in it, so trees that would fill the view are left out: large ones a few steps
  // ahead, and at the two views any that rise past the horizon.
  const stands = Array.from({ length: floor(walk.length / 4) + 1 }, (_, i) => ({ ...walk.eye(i * 4), yaw: heading(i * 4).yaw, view: LOOKS.some((k) => i * 4 >= k.from - 8 && i * 4 <= k.to) }));
  const cut = world.plants.thin((t) => !stands.some((p) => {
    const dx = t.x - p.x, dz = t.z - p.z;
    if (Math.abs(dx) > 160 || Math.abs(dz) > 160) return false;
    const d = hypot(dx, dz), top = t.y + t.tall - p.y;
    if (d > 160 || Math.abs(turnTo(Math.atan2(dx, -dz), p.yaw)) > 0.62 + t.wide / 2 / max(d, 2)) return false;
    return p.view ? top > -0.03 * d : top > 0.36 * d;
  }));

  // The view from above. The panel covers the left side and the chart the bottom.
  const wide = () => canvas.clientWidth > 900;
  function above(aspect) {
    const far = clamp(1.5 / aspect, 0.95, 2.1), target = new THREE.Vector3(-2300, 1250, 260);
    return { target, position: new THREE.Vector3(6500, 4500, 950).multiplyScalar(far * 1.06).add(target), fov: 40 };
  }
  function shift() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (shot || (mode === "trail" && wide())) camera.clearViewOffset();
    else if (mode === "trail") camera.setViewOffset(w, h, 0, -h * (w < 720 ? 0.09 : 0), w, h);
    else if (wide()) camera.setViewOffset(w, h, 130, 14, w, h);
    else camera.setViewOffset(w, h, 0, -h * 0.02, w, h);
  }

  // The eye, the number and the words.
  function place(at, quiet) {
    spot = null;
    s = clamp(at, 0, walk.length);
    const i = walk.index(s), p = walk.at(s), near = walk.spots[i];
    world.setEye(new THREE.Vector3(p.x, p.y + EYE, p.z));
    U.uNow.value = i;
    U.uRim.value = info.rim;
    U.uKeep.value = 1;
    describe(near.area, `${Math.round(s * FEET).toLocaleString("en-US")} ft from the trailhead`, TEXTS.findLast(([from]) => s >= from)[1]);
    $("along").value = s;
    if (!quiet) $("along").setAttribute("aria-valuetext", `${Math.round(s * FEET)} feet from the trailhead, ${miles(near.area)} square miles in sight`);
    root.dataset.off = "";
    word();
    chart();
    changed();
  }
  function placeOff(x, z) {
    const y = ground.at(x, z);
    spot = { x, y: y + EYE, z };
    world.setEye(new THREE.Vector3(x, y + EYE, z));
    U.uRim.value = 999;
    U.uKeep.value = 0;
    describe(areaFrom(ground, spot), "Off the trail", "Gold marks the ground in sight from this place. The number here is an estimate.");
    root.dataset.off = "true";
    word();
    chart();
    changed();
  }
  function changed() { fresh = true; peaks(); wake(); }
  function describe(area, where, text) {
    $("area").textContent = miles(area);
    $("metric").textContent = `(${(area / 1e6).toFixed(area < 1e6 ? 2 : 1)} km²)`;
    $("where-word").textContent = where;
    if ($("story").textContent !== text) $("story").textContent = text;
  }

  // The chart is also the control for the place on the trail.
  const plot = $("chart"), most = max(...walk.spots.map((p) => p.area));
  function chart() {
    const w = plot.clientWidth, h = plot.clientHeight, k = min(2, devicePixelRatio);
    if (!w) return;
    if (plot.width !== Math.round(w * k)) { plot.width = Math.round(w * k); plot.height = Math.round(h * k); }
    const g = plot.getContext("2d"), n = walk.spots.length, x = (v) => v / walk.length * w;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    walk.spots.forEach((p, i) => {
      const a = x(i ? (walk.spots[i - 1].s + p.s) / 2 : 0), b = x(i < n - 1 ? (walk.spots[i + 1].s + p.s) / 2 : walk.length), done = p.s <= s + 0.01 && !spot;
      const tall = (v) => v / most * (h - 6), gold = max(1.5, tall(p.area - p.late)), red = tall(p.late);
      g.globalAlpha = done ? 1 : 0.38;
      g.fillStyle = "#f2ac2e";
      g.fillRect(a, h - gold, b - a + 0.4, gold);
      g.fillStyle = "#e0485a";
      if (red > 0) g.fillRect(a, h - gold - red, b - a + 0.4, red);
    });
    g.globalAlpha = 1;
    if (!spot) { g.fillStyle = "#fff6e8"; g.fillRect(clamp(x(s) - 1, 0, w - 2), 0, 2, h); }
  }

  // Names of the summits: on the trail only those in sight, and from above all of them.
  const tags = info.peaks.map(([name, e, n]) => {
    const el = document.createElement("span"), [x, z] = toScene(e, n);
    let top = { x, z, y: ground.at(x, z) };
    for (let i = -60; i <= 60; i += 6) for (let j = -60; j <= 60; j += 6) { const y = ground.at(x + i, z + j); if (y > top.y) top = { x: x + i, y, z: z + j }; }
    el.className = "peak";
    el.textContent = name;
    $("labels").append(el);
    return { el, top, seen: false };
  });
  function peaks() {
    const eye = spot ?? (() => { const p = walk.at(s); return { x: p.x, y: p.y + EYE, z: p.z }; })();
    for (const t of tags) t.seen = sees(ground, eye, t.top);
  }
  const v = new THREE.Vector3();
  function label() {
    const w = canvas.clientWidth, h = canvas.clientHeight, card = $("panel").getBoundingClientRect(), used = [];
    for (const t of tags) {
      v.set(t.top.x, t.top.y + (mode === "air" ? 40 : 12), t.top.z);
      v.y -= ((v.x - camera.position.x) ** 2 + (v.z - camera.position.z) ** 2) / 14882400;
      v.project(camera);
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h, half = (t.half ??= t.el.offsetWidth / 2 || 0), b = [x - half - 6, y - 26, x + half + 6, y];
      const clash = () => used.find((u) => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]);
      let up = 0;
      for (let k = clash(); k && up < 60; k = clash()) { const by = b[3] - k[1] + 1; up += by; b[1] -= by; b[3] -= by; } // above the name in its way
      const show = names && !flight && v.z < 1 && x > half && x < w - half && y - up > (mode === "air" && x > 330 && x < w - 330 ? 26 : 74) && y < h - 120 && (x - half > card.right + 4 || y - up - 26 > card.bottom + 4) && (mode === "air" || t.seen);
      t.el.style.visibility = show ? "visible" : "hidden";
      if (!show) continue;
      used.push(b);
      t.el.classList.toggle("out", !t.seen);
      t.el.style.transform = `translate(${(x - half).toFixed(1)}px, ${(y - 24 - up).toFixed(1)}px)`;
      t.el.style.setProperty("--line", `${7 + up}px`);
    }
  }

  // Cameras.
  function stand(cam, at = null) {
    const p = spot ?? walk.eye(at ?? s);
    cam.position.set(p.x, p.y, p.z);
    cam.fov = cam === camera ? look.fov : 62;
    cam.quaternion.setFromEuler(new THREE.Euler(look.pitch, -look.yaw, 0, "YXZ"));
    cam.updateProjectionMatrix();
  }
  function hover(cam, view) {
    cam.position.copy(view.position);
    cam.fov = view.fov;
    cam.lookAt(view.target);
    cam.updateProjectionMatrix();
  }
  function setNav() {
    nav?.dispose();
    nav = null;
    if (mode !== "air") return;
    const v = above(camera.aspect), spare = v.position.distanceTo(v.target);
    const target = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(spare).add(camera.position);
    nav = createNavControls(camera, canvas, {
      bounds: new THREE.Box3().setFromCenterAndSize(v.target, new THREE.Vector3(17000, 6000, 17000)),
      pick: (ray) => { const h = ground.hit(ray.ray.origin, ray.ray.direction); return h ? new THREE.Vector3(h.x, h.y, h.z) : null; },
      flyFilter: () => false, fallbackDepth: () => spare, minAhead: 40, floor: (x, z) => ground.at(x, z), clearance: 12, minPolar: 0.6, maxPolar: PI - 0.02, home: () => v,
      keyFilter: (e) => e.code !== "Space", label: "3D map of the canyon from above. Arrow keys move, Home resets the view. Click the ground to look from there.",
    });
    nav.controls.target.copy(target);
    camera.lookAt(target);
    nav.controls.addEventListener("change", () => wake());
  }
  function setMode(next) {
    mode = next;
    root.dataset.mode = mode;
    $("to-trail").setAttribute("aria-pressed", String(mode === "trail"));
    $("to-air").setAttribute("aria-pressed", String(mode === "air"));
    $("other-word").textContent = mode === "trail" ? "From above" : "From the eye";
    frame.setAttribute("aria-label", mode === "trail" ? "Switch to the view from above" : "Switch to the view from the eye");
    if (mode === "trail") canvas.setAttribute("aria-label", "3D view from the trail. The up and down arrow keys walk, and left and right turn.");
    shift();
  }
  async function go(next, seconds = 2.6) {
    if (flight || next === mode) return;
    nav?.dispose();
    nav = null;
    const from = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov, paint: paint() };
    const goal = new THREE.PerspectiveCamera(60, camera.aspect, 1, 10);
    if (next === "air") hover(goal, above(camera.aspect));
    else { if (!spot) Object.assign(look, heading(s), { own: false }); stand(goal); goal.fov = look.fov; }
    setMode(next);
    if (reduce.matches) seconds = 0;
    await new Promise((done) => { flight = { from, to: { position: goal.position.clone(), quaternion: goal.quaternion.clone(), fov: goal.fov, paint: paint() }, t: 0, seconds, done }; wake(); });
    setNav();
    changed();
    share();
  }
  // Height changes by an even share each moment, and the path over the ground follows the height.
  function advance(dt) {
    const f = flight, a = f.from, b = f.to;
    f.t = f.seconds ? min(1, f.t + dt / f.seconds) : 1;
    const k = ease(f.t), ga = max(1.5, world.gapTo(a.position)), gb = max(1.5, world.gapTo(b.position)), ratio = ga / gb;
    let along = k;
    if (ratio > 1.6 || ratio < 0.625) along = (exp(Math.log(ga) + Math.log(gb / ga) * k) - ga) / (gb - ga);
    camera.position.lerpVectors(a.position, b.position, along);
    camera.position.y = max(camera.position.y, ground.at(camera.position.x, camera.position.z) + min(ga, gb, 25));
    camera.quaternion.slerpQuaternions(a.quaternion, b.quaternion, ease(clamp(ratio < 0.625 ? f.t * 1.5 : f.t)));
    camera.fov = a.fov + (b.fov - a.fov) * k;
    f.paint = a.paint + (b.paint - a.paint) * k;
    camera.updateProjectionMatrix();
    wake();
    if (f.t >= 1) { flight = null; f.done(); }
  }
  const paint = () => mode === "air" ? 1 : colors ? 0.72 : 0;
  function share() {
    const u = new URL(location.href), keep = new URLSearchParams([...ask].filter(([k]) => k === "local" || k === "time" || k === "date"));
    if (!spot) keep.set("at", Math.round(s));
    if (mode === "air") keep.set("view", "above");
    u.search = keep;
    history.replaceState(null, "", u);
  }

  // Walking.
  function play(on = !playing) {
    playing = on;
    if (on && (s >= walk.length - 0.5 || spot)) { look.own = false; place(s >= walk.length - 0.5 ? 0 : s); }
    if (on) look.own = false;
    $("play").setAttribute("aria-pressed", String(playing));
    word();
    $("play").dataset.on = playing;
    wake();
    if (!on) share();
  }
  const word = () => { $("play-word").textContent = playing ? "Pause" : s >= walk.length - 0.5 && !spot ? "Walk again" : "Walk"; };
  function moved(at) { place(at); if (mode === "trail" && !look.own) Object.assign(look, heading(s)); }
  $("play").addEventListener("click", () => play());
  $("along").max = walk.length;
  $("along").addEventListener("input", (e) => { if (playing) play(false); glide = null; look.own = false; moved(Number(e.target.value)); });
  $("along").addEventListener("change", share);
  let glide = null;
  STOPS.forEach(([name, to, short = name]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = short === name ? name : `<span class="full">${name}</span><span class="short">${short}</span>`;
    b.style.left = `${to / walk.length * 100}%`;
    b.addEventListener("click", () => { play(false); look.own = false; if (spot) place(s); if (reduce.matches) { moved(to); share(); } else glide = { from: s, to, t: 0 }; wake(); });
    $("stops").append(b);
  });
  const goTo = (next) => { play(false); go(next); };
  $("to-trail").addEventListener("click", () => goTo("trail"));
  $("to-air").addEventListener("click", () => goTo("air"));
  frame.addEventListener("click", () => { const again = playing; go(mode === "trail" ? "air" : "trail"); if (again) wake(); });
  $("return").addEventListener("click", () => { place(s); if (mode === "trail") Object.assign(look, heading(s)); share(); });
  $("colors").addEventListener("change", (e) => { colors = e.target.checked; wake(); });
  $("names").addEventListener("change", (e) => { names = e.target.checked; wake(); });

  // Pointer and keys.
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY, far: 0, t: performance.now(), id: e.pointerId };
    if (mode === "trail") canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    drag.far += Math.abs(dx) + Math.abs(dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (mode !== "trail" || flight) return;
    const k = look.fov * RAD / canvas.clientHeight;
    look.own = true;
    look.yaw -= dx * k;
    look.pitch = clamp(look.pitch + dy * k, -80 * RAD, 60 * RAD);
    wake();
  });
  canvas.addEventListener("pointercancel", () => { drag = null; });
  const ray = new THREE.Raycaster();
  canvas.addEventListener("pointerup", (e) => {
    const tap = drag && drag.far < 7 && performance.now() - drag.t < 450;
    drag = null;
    if (!tap || mode !== "air" || flight) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
    const h = ground.hit(ray.ray.origin, ray.ray.direction);
    if (!h) return;
    play(false);
    glide = null;
    const near = walk.nearest(h.x, h.z), size = h.t * camera.fov * RAD / canvas.clientHeight; // meters in one pixel there
    if (near.gap < max(12, size * 14)) moved(near.s);
    else if (hypot(h.x, h.z) < 12000) { placeOff(h.x, h.z); lookOut(); }
    share();
  });
  // From a place off the trail, face the way with the most ground in sight.
  function lookOut() {
    let best = -1;
    for (let a = 0; a < 360; a += 10) {
      let sum = 0;
      for (const b of [-25, -10, 0, 10, 25]) {
        let top = -Infinity;
        for (let d = 10; d < 8000; d *= 1.06) { const t = (ground.at(spot.x + sin((a + b) * RAD) * d, spot.z - cos((a + b) * RAD) * d) - spot.y) / d; if (t > top) { top = t; sum += d; } }
      }
      if (sum > best) { best = sum; look.yaw = a * RAD; }
    }
    look.pitch = -4 * RAD;
  }
  canvas.addEventListener("wheel", (e) => {
    if (mode !== "trail") return;
    e.preventDefault();
    look.fov = clamp(look.fov * exp(e.deltaY * 0.0012), 16, 80);
    wake();
  }, { passive: false });
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, summary, button, a")) return;
    if (e.code === "Space") { e.preventDefault(); play(); return; }
    if (mode === "trail" && /^(Key[WASD]|Arrow)/.test(e.code)) { held.add(e.code); if (playing) play(false); e.preventDefault(); wake(); }
  });
  addEventListener("keyup", (e) => { if (held.delete(e.code) && !held.size) share(); });
  addEventListener("blur", () => held.clear());
  function keys(dt) {
    const on = (...k) => k.some((c) => held.has(c)), walkBy = (on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown")) * dt * 7, turn = (on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft")) * dt * 0.9;
    if (turn) { look.yaw += turn; look.own = true; }
    if (walkBy && !spot) moved(s + walkBy);
    wake();
  }

  // Frames. The scene draws only when something changed. A slow graphics card gets fewer pixels.
  let last = performance.now(), drawn = 0, slow = 0, quick = 0;
  function tick(now) {
    const dt = min(0.05, (now - last) / 1000), raw = now - last;
    last = now;
    if (playing && !flight) {
      moved(s + pace(s) * dt);
      if (s >= walk.length) play(false);
    }
    if (glide) {
      glide.t = min(1, glide.t + dt / clamp(Math.abs(glide.to - glide.from) / 90, 0.8, 5));
      moved(glide.from + (glide.to - glide.from) * ease(glide.t));
      if (glide.t >= 1) { glide = null; share(); }
    }
    if (held.size && mode === "trail" && !flight) keys(dt);
    if (flight) advance(dt);
    else if (mode === "trail") stand(camera);
    else nav?.update();
    if (dirty > 0) {
      dirty--;
      if (nav?.busy) wake();
      let extra = null;
      const again = fresh && (++drawn % 3 === 0 || !(playing || glide || held.size)); // on the move, the small view is drawn every third time
      if (!frame.hidden && !flight && !shot) {
        if (mode === "trail") hover(second, above(second.aspect * 1.05));
        else { stand(second); }
        extra = { paint: mode === "trail" ? 1 : 0, above: mode === "trail" };
      }
      world.render({ paint: flight ? flight.paint : paint(), above: mode === "air" }, extra, again);
      if (again) fresh = false; else wake(1);
      label();
      if (flight || playing || glide || nav?.busy || held.size) {
        if (raw > 40) slow++; else if (raw < 24) quick++;
        if (slow > 24 && slow > quick && world.ratio > 0.8) { world.quality(max(0.75, world.ratio * 0.8), 3); measure(); slow = quick = 0; }
        if (quick > 200) slow = quick = 0;
      }
    }
    requestAnimationFrame(tick);
  }
  function measure() {
    const r = frame.getBoundingClientRect(), o = root.getBoundingClientRect(), b = 1;
    world.inset(r.width ? { x: r.left - o.left + b, y: r.top - o.top + b, width: r.width - 2 * b, height: r.height - 2 * b } : null);
    fresh = true;
  }
  function fit() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    world.resize(w, h);
    measure();
    shift();
    if (mode === "air" && !flight) { hover(camera, above(camera.aspect)); setNav(); }
    chart();
    wake();
  }
  new ResizeObserver(fit).observe(root);
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); $("story").textContent = "The graphics card stopped drawing the scene. Reload the page to go on."; });

  const asked = ask.has("at") ? Number(ask.get("at")) : null;
  mode = "trail";
  place(Number.isFinite(asked) && asked !== null ? asked : 0);
  Object.assign(look, heading(s));
  if (ask.has("yaw")) Object.assign(look, { yaw: Number(ask.get("yaw")) * RAD, pitch: Number(ask.get("pitch") ?? -6) * RAD, own: true });
  if (ask.has("fov")) look.fov = Number(ask.get("fov"));
  setMode(ask.get("view") === "above" ? "air" : "trail");
  fit();
  if (mode === "trail") stand(camera);
  $("intro").hidden = true;
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.focus({ preventScroll: true });
  requestAnimationFrame(tick);
  world.plants.grow().then(() => { fresh = true; wake(3); }).catch((error) => console.warn("plants", error));
  if (asked === null && !reduce.matches && !shot && mode === "trail") setTimeout(() => { if (s === 0 && mode === "trail" && !drag) play(true); }, 1600);
  window.overlook = { cut, world, walk, look, go, place: moved, placeOff, play, wake, heading, above, get state() { return { mode, s, playing, spot, flight: Boolean(flight), glide }; } };
}
