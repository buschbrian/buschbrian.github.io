import * as THREE from "three";
import { createNavControls } from "/assets/js/nav-controls.mjs";
import { loadRegion, loadPlace, createScene } from "./scene.js";
import { sunAt, feet } from "./model.js";
import { fromMountain } from "../where-utah-gets-dark/astro.js";

const $ = (id) => document.getElementById(id);
const { min, max, hypot, PI, sin, cos, exp, log } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const RAD = PI / 180, EYE = 1.68;

// air: bearing from the edge to the camera in degrees, distance out and height above the rim in meters.
export const EDGES = [
  { id: "colorado", name: "Colorado River Overlook", land: "BLM land northeast of Moab", text: "A blunt sandstone rim above the Colorado River, upstream of Moab. It has the largest drop of the five." },
  { id: "deadhorse", name: "Dead Horse Point State Park", land: "Utah State Parks", text: "This rim is about 1.8 miles north of the well-known viewpoint at the tip of the point, and the drop here is larger." },
  { id: "parriott", name: "Parriott Mesa", land: "BLM land near Castle Valley", text: "A flat-topped butte with a rim on every side. The La Sal Mountains rise to the southeast." },
  { id: "green", name: "Green River Overlook", land: "Canyonlands National Park", text: "The edge of the Island in the Sky. Below the wall, a long slope runs down to the White Rim bench." },
  { id: "mineral", name: "Mineral Bottom", land: "BLM land above the Green River", text: "The canyon rim west of the Island in the Sky, above the road that drops to the Green River." },
];

export async function start(onStep) {
  const data = await loadRegion(onStep), { info } = data;
  $("experience").hidden = false;
  const canvas = $("view"), root = $("experience"), labels = $("labels");
  const world = createScene(canvas, data), { camera, ground, uniforms: U } = world;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), ask = new URLSearchParams(location.search);
  if (ask.has("shot")) root.classList.add("shot");
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const say = (t) => { $("say").textContent = t; };
  const both = (m) => `${feet(m).toLocaleString("en-US")} ft (${Math.round(m)} m)`;

  let mode = "map", active = null, nav = null, dirty = 3, flight = null, busy = false, tour = 0, spot = null, glow = 1;
  const wake = (n = 2) => { dirty = max(dirty, n); };
  const look = { yaw: 0, pitch: 0, fov: 68 }, held = new Set();
  let walkTo = null;

  for (const e of EDGES) {
    const p = info.places[e.id];
    [e.x, e.z] = world.toScene(...p.edge);
    e.drop = p.drop;
  }

  // The light.
  function setLight(minutes) {
    const ms = fromMountain("2026-11-28", Math.floor(minutes / 60), minutes % 60), sun = sunAt(ms);
    world.light(sun, ms);
    const h = Math.floor(minutes / 60), clock = `${(h + 11) % 12 + 1}:${String(Math.floor(minutes % 60)).padStart(2, "0")} ${h < 12 ? "a.m." : "p.m."}`;
    const a = sun.altitude, word = a > 6 ? "day" : a > -0.8 ? (minutes < 720 ? "sunrise" : "low sun") : a > -6 ? (minutes < 720 ? "dawn" : "dusk") : a > -14 ? "twilight" : "night";
    $("hour-word").innerHTML = `${clock}<span class="long">, ${word}</span>`;
    $("hour").setAttribute("aria-valuetext", `${clock}, ${word}`);
    const dark = clamp((4 - a) / 9);
    U.uGlow.value = glow * (0.30 + 0.62 * dark);
    U.uLight.value = mode === "map" ? 0.85 : 1;
    wake();
  }
  let hour = Number(ask.get("time")) || Number($("hour").value), pending = false;
  $("hour").value = hour;
  $("hour").addEventListener("input", () => {
    hour = Number($("hour").value);
    if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; setLight(hour); }); }
  });
  $("glow").addEventListener("click", () => {
    glow = glow ? 0 : 1;
    $("glow").setAttribute("aria-checked", String(Boolean(glow)));
    $("glow-word").textContent = glow ? "on" : "off";
    setLight(hour);
  });

  // Where the camera stands in each view. The panel covers one side, so the subject moves to the open part.
  const wide = () => canvas.clientWidth > 900;
  function shift() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (root.classList.contains("touring") || root.classList.contains("shot")) camera.clearViewOffset();
    else if (wide()) camera.setViewOffset(w, h, 170, 0, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.17, w, h);
  }
  function mapView() {
    const [x, z] = world.toScene(614200, 4264500), fit = 62000 / (2 * Math.tan(20 * RAD));
    const d = max(fit * 0.86, fit / (wide() ? (canvas.clientWidth - 434) / canvas.clientHeight : camera.aspect));
    return { target: new THREE.Vector3(x, 1500, z), position: new THREE.Vector3(x, 1500 + d * cos(22 * RAD), z + d * sin(22 * RAD)), fov: 40 };
  }
  // The open air beyond an edge: the direction in which the ground stays low for the longest way.
  function outward(e) {
    if (e.out !== undefined) return e.out;
    let best = 0, score = -Infinity;
    const top = ground.at(e.x, e.z);
    for (let a = 0; a < 360; a += 5) {
      let s = 0;
      for (let d = 40; d <= 620; d += 20) for (const b of [-14, 0, 14]) s += clamp(top - ground.at(e.x + sin((a + b) * RAD) * d, e.z - cos((a + b) * RAD) * d), -60, 260);
      if (s > score) { score = s; best = a; }
    }
    return (e.out = best * RAD);
  }
  function airView(e) {
    const a = outward(e) + (e.turn ?? -43) * RAD, y = ground.at(e.x, e.z), narrow = clamp(1.45 / camera.aspect, 1, 1.8), d = (e.away ?? 410) * narrow;
    const p = new THREE.Vector3(e.x + sin(a) * d, y + (e.high ?? 58) * narrow, e.z - cos(a) * d);
    p.y = max(p.y, ground.at(p.x, p.z) + 40);
    return { target: new THREE.Vector3(e.x, y - e.drop * 0.36, e.z), position: p, fov: 40 };
  }
  // A few steps back from the lip, so the rim is in the view and not only the air beyond it.
  function back(at, yaw, steps = 3.2) {
    let { x, z } = at;
    for (let d = 0.4; d <= steps; d += 0.4) {
      const nx = at.x - sin(yaw) * d, nz = at.z + cos(yaw) * d;
      if (ground.slope(nx, nz, 0.8) > 38 || Math.abs(ground.at(nx, nz) - ground.at(x, z)) > 0.4) break;
      x = nx;
      z = nz;
    }
    return { x, z };
  }
  function standView(x, z, yaw, pitch = -24) {
    const p = new THREE.Vector3(x, ground.at(x, z) + EYE, z);
    return { position: p, target: p.clone().add(new THREE.Vector3(sin(yaw) * cos(pitch * RAD), sin(pitch * RAD), -cos(yaw) * cos(pitch * RAD))), fov: look.fov, yaw, pitch: pitch * RAD };
  }

  function aim(v) {
    camera.position.copy(v.position);
    camera.fov = v.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(v.target);
    camera.updateMatrixWorld();
    U.uMapView.value = clamp((world.gapTo(camera.position) - 9000) / 22000);
  }
  const legs = [];
  function leg(to, seconds) {
    const from = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    const rig = new THREE.Object3D();
    const m = new THREE.Matrix4().lookAt(to.position, to.target, new THREE.Vector3(0, 1, 0));
    rig.quaternion.setFromRotationMatrix(m);
    return new Promise((done) => {
      const run = { from, to: { position: to.position.clone(), quaternion: rig.quaternion.clone(), fov: to.fov }, t: 0, seconds, done };
      if (reduce.matches || seconds <= 0) { flight = { ...run, seconds: 0 }; } else flight = run;
      wake();
    });
  }
  // Height changes by an even share each moment, and the path over the ground follows the height, so the goal stays in view.
  function advance(dt) {
    const f = flight;
    f.t = f.seconds ? min(1, f.t + dt / f.seconds) : 1;
    const k = ease(f.t), a = f.from.position, b = f.to.position;
    const ga = max(1.5, world.gapTo(a)), gb = max(1.5, world.gapTo(b)), ratio = ga / gb;
    let along = k;
    if (ratio > 1.6 || ratio < 0.625) { const g = exp(log(ga) + (log(gb) - log(ga)) * k); along = (g - ga) / (gb - ga); }
    camera.position.lerpVectors(a, b, along);
    camera.position.y = max(camera.position.y, ground.at(camera.position.x, camera.position.z) + min(ga, gb, 25));
    camera.quaternion.slerpQuaternions(f.from.quaternion, f.to.quaternion, ease(clamp(ratio < 0.625 ? f.t * 1.5 : f.t)));
    camera.fov = f.from.fov + (f.to.fov - f.from.fov) * k;
    camera.updateProjectionMatrix();
    U.uMapView.value = clamp((world.gapTo(camera.position) - 9000) / 22000);
    wake();
    if (f.t >= 1) { flight = null; f.done(); }
  }

  function setNav() {
    nav?.dispose();
    nav = null;
    if (mode === "stand") return;
    const v = mode === "map" ? mapView() : airView(active), reachOut = mode === "map" ? 52000 : 3600;
    const spare = v.position.distanceTo(v.target);
    // The controls turn the camera toward 0, 0, 0 when they start, so the target is worked out first.
    const target = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(spare).add(camera.position);
    nav = createNavControls(camera, canvas, {
      bounds: new THREE.Box3().setFromCenterAndSize(v.target, new THREE.Vector3(1, 0.4, 1).multiplyScalar(reachOut)),
      pick: (ray) => { const h = ground.hit(ray.ray.origin, ray.ray.direction); return h ? new THREE.Vector3(h.x, h.y, h.z) : null; },
      fallbackDepth: () => spare, minAhead: mode === "map" ? 2500 : 12, floor: (x, z) => ground.at(x, z), clearance: mode === "map" ? 2500 : 3,
      minPolar: mode === "map" ? 100 * RAD : 0.5, maxPolar: PI - 0.02, home: () => v,
      label: mode === "map" ? "3D map of the canyon country around Moab. Use the list to open an edge." : `3D view of ${active.name}. Arrow keys move, Home resets the view.`,
    });
    nav.controls.target.copy(target);
    camera.lookAt(target);
    nav.controls.addEventListener("change", () => wake());
    nav.controls.addEventListener("start", endTour);
  }

  function setMode(next) {
    mode = next;
    root.dataset.mode = mode;
    $("to-edge").setAttribute("aria-pressed", String(mode === "air"));
    $("to-stand").setAttribute("aria-pressed", String(mode === "stand"));
    canvas.classList.remove("measuring");
    shift();
    setLight(hour);
  }

  function describe(e) {
    $("place-name").textContent = e.name;
    $("place-land").textContent = e.land;
    $("drop-feet").textContent = `${feet(e.drop)} ft`;
    $("drop-words").textContent = `(${Math.round(e.drop)} m) down, within 164 ft of the marked spot`;
    $("place-text").textContent = e.text;
    $("step-word").textContent = `${EDGES.indexOf(e) + 1} of ${EDGES.length}`;
    $("live").hidden = true;
  }

  function markEdge(e) {
    const y = ground.at(e.x, e.z), low = ground.lowest(e.x, e.z, info.reach);
    spot = { x: e.x, y, z: e.z, drop: low.drop, low, fixed: true };
    world.measure(spot);
    // The person stands a step back from the measured spot, so the line stays clear.
    const a = outward(e), x = e.x - sin(a) * 1.5 + cos(a) * 2.2, z = e.z + cos(a) * 1.5 + sin(a) * 2.2;
    world.person.position.set(x, ground.at(x, z) - 0.03, z);
    world.person.rotation.y = PI - a;
    world.person.visible = true;
  }

  async function go(kind, e = active, options = {}) {
    if (busy) return false;
    busy = true;
    nav?.setEnabled(false);
    walkTo = null;
    held.clear();
    const seconds = options.seconds ?? 1;
    try {
      if (kind === "map") {
        world.measure(null);
        world.person.visible = false;
        setMode("map");
        await leg(mapView(), 3.6 * seconds);
        active = null;
        say("Whole map");
      } else {
        if (world.detail !== e.id) {
          const loading = loadPlace(info, e.id);
          let slow = setTimeout(() => { $("caption").textContent = `Loading ${e.name}…`; $("caption").classList.add("on"); }, 350);
          const clear = () => { clearTimeout(slow); if (!tour) $("caption").classList.remove("on"); };
          try {
            const [mx, mz] = [(e.x + camera.position.x) / 2, (e.z + camera.position.z) / 2];
            if (active && active !== e && mode !== "map" && !reduce.matches) {
              // Rise over the country between two edges. The fine grids change while they are too small to see.
              world.measure(null);
              const away = hypot(e.x - camera.position.x, e.z - camera.position.z), high = clamp(away * 0.62, 9000, 26000);
              const f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
              const top = new THREE.Vector3(mx, 1600 + high, mz);
              await Promise.all([leg({ position: top, target: new THREE.Vector3(mx + f.x * high * 0.4, 1600, mz + f.z * high * 0.4), fov: 40 }, 2.8 * seconds), loading]);
            }
            const loaded = await loading;
            world.person.visible = false;
            world.measure(null);
            world.use(loaded);
            if (!world.plants.ready) world.plants.grow().then(() => wake()).catch((error) => console.warn("plants", error));
          } finally { clear(); }
        }
        active = e;
        describe(e);
        markEdge(e);
        setMode(kind);
        if (kind === "air") await leg(airView(e), (options.near ? 2 : 4.2) * seconds);
        else {
          const yaw = options.yaw ?? outward(e), at = back(options.at ?? e, yaw);
          const v = standView(at.x, at.z, yaw, options.pitch);
          await leg(v, 2.6 * seconds);
          look.yaw = v.yaw;
          look.pitch = v.pitch;
          readFeet();
        }
        if (!tour) { $("place-name").focus({ preventScroll: true }); say(`${e.name}. ${both(e.drop)} down.`); }
      }
      setNav();
      share();
      return true;
    } catch (error) {
      console.error(error);
      $("caption").textContent = error.message;
      $("caption").classList.add("on");
      setTimeout(() => $("caption").classList.remove("on"), 5000);
      if (mode !== "map") { busy = false; await go("map"); } else setNav();
      return false;
    } finally { busy = false; wake(4); }
  }
  function share() {
    const u = new URL(location.href);
    u.search = active ? `?edge=${active.id}${mode === "stand" ? "&view=stand" : ""}` : "";
    history.replaceState(null, "", u);
  }

  // At the edge.
  const steepest = (x, z) => ground.slope(x, z, 0.8);
  function step(dx, dz) {
    const p = camera.position;
    for (const turn of [0, 0.6, -0.6, 1.1, -1.1]) {
      const x = p.x + dx * cos(turn) - dz * sin(turn), z = p.z + dx * sin(turn) + dz * cos(turn);
      const rise = ground.at(x, z) - ground.at(p.x, p.z);
      // Stop at the last ground a person could stand on, and never step off a ledge.
      const ahead = ground.at(x + dx / hypot(dx, dz) * 0.7, z + dz / hypot(dx, dz) * 0.7) - ground.at(x, z);
      if (steepest(x, z) < 38 && Math.abs(rise) < 0.9 * hypot(dx, dz) + 0.02 && ahead > -0.9 && active && hypot(x - active.x, z - active.z) < 640) {
        p.set(x, ground.at(x, z) + EYE, z);
        return true;
      }
    }
    return false;
  }
  let readAt = 0;
  function readFeet(force = true) {
    const now = performance.now();
    if (!force && now - readAt < 90) return;
    readAt = now;
    const { x, z } = camera.position, low = ground.lowest(x, z, info.reach);
    $("live").hidden = false;
    $("live").innerHTML = `<b>${feet(low.drop)} ft</b> down within 164 ft of your feet`;
    spot = { x, y: ground.at(x, z), z, drop: low.drop, low };
    world.measure(spot);
    world.plumb.visible = false; // from the eye, the circle on the ground is enough
    if (active) world.person.visible = hypot(x - world.person.position.x, z - world.person.position.z) > 3.2;
  }
  function walk(dt) {
    let fwd = 0, side = 0;
    if (held.has("KeyW") || held.has("ArrowUp")) fwd++;
    if (held.has("KeyS") || held.has("ArrowDown")) fwd--;
    if (held.has("KeyD") || held.has("ArrowRight")) side++;
    if (held.has("KeyA") || held.has("ArrowLeft")) side--;
    let dx = sin(look.yaw) * fwd + cos(look.yaw) * side, dz = -cos(look.yaw) * fwd + sin(look.yaw) * side, pace = held.has("ShiftLeft") || held.has("ShiftRight") ? 7 : 2.6;
    if (dx || dz) walkTo = null;
    else if (walkTo) {
      dx = walkTo.x - camera.position.x; dz = walkTo.z - camera.position.z;
      const d = hypot(dx, dz);
      if (d < 0.35) { walkTo = null; return; }
      pace = clamp(d * 0.7, 2, 14);
    } else return;
    const n = hypot(dx, dz), go = min(pace * dt, 0.5);
    if (!step(dx / n * go, dz / n * go)) walkTo = null;
    readFeet(false);
    wake(12);
  }

  // Pointer and keys.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const under = (e) => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
    return ground.hit(ray.ray.origin, ray.ray.direction);
  };
  let drag = null, hover = null;
  canvas.addEventListener("pointerdown", (e) => {
    endTour();
    drag = { x: e.clientX, y: e.clientY, far: 0, t: performance.now(), id: e.pointerId };
    if (mode === "stand" && !busy) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (drag && e.pointerId === drag.id) {
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      drag.far += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (mode === "stand" && !busy) {
        const k = camera.fov * RAD / canvas.clientHeight;
        look.yaw -= dx * k;
        look.pitch = clamp(look.pitch + dy * k, -88 * RAD, 60 * RAD);
        wake();
      }
    } else if (e.pointerType === "mouse" && mode === "air" && !busy) hover = e;
  });
  // A lifted finger also leaves, and its reading should stay.
  canvas.addEventListener("pointerleave", (e) => { if (e.pointerType !== "mouse") return; hover = null; if (mode === "air" && active && !busy && spot && !spot.fixed) { markEdge(active); $("live").hidden = true; wake(); } });
  canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("pointerup", (e) => {
    const tap = drag && drag.far < 7 && performance.now() - drag.t < 450;
    drag = null;
    if (!tap || busy) return;
    const h = under(e);
    if (!h || mode === "map") return;
    if (mode === "stand") { if (h.t < 260) { walkTo = h; wake(12); } return; }
    // A finger has no hover, so the first tap measures and a second tap near it goes there.
    const again = e.pointerType === "mouse" || (spot && !spot.fixed && hypot(h.x - spot.x, h.z - spot.z) < max(4, h.t * 0.05));
    if (!again || !spot) read(h);
    if (again && spot && !spot.fixed && spot.drop >= 15 && hypot(h.x - active.x, h.z - active.z) < 640) standAt(spot);
  });
  function standAt(s) {
    let yaw = Math.atan2(s.low.x - s.x, -(s.low.z - s.z));
    if (!Number.isFinite(yaw)) yaw = outward(active);
    go("stand", active, { at: { x: s.x, z: s.z }, yaw });
  }
  function read(h) {
    const flat = ground.slope(h.x, h.z) < info.stand, y = ground.at(h.x, h.z);
    $("live").hidden = false;
    canvas.classList.toggle("measuring", flat);
    if (!flat) { $("live").innerHTML = "Too steep to stand on"; spot = null; world.measure(null); wake(); return; }
    const low = ground.lowest(h.x, h.z, info.reach);
    spot = { x: h.x, y, z: h.z, drop: low.drop, low };
    $("live").innerHTML = `<b>${feet(low.drop)} ft</b> (${Math.round(low.drop)} m) down within 164 ft of the pointer`;
    world.measure(spot);
    wake();
  }
  canvas.addEventListener("wheel", (e) => {
    endTour();
    if (mode !== "stand" || busy) return;
    e.preventDefault();
    look.fov = clamp(look.fov * exp(e.deltaY * 0.0012), 18, 78);
    wake();
  }, { passive: false });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !busy) { endTour(); if (mode === "stand") go("air", active, { near: true }); else if (mode === "air") go("map"); return; }
    if (mode !== "stand" || busy || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, summary, button, a")) return;
    if (/^(Key[WASD]|Arrow|Shift)/.test(e.code)) { held.add(e.code); if (e.code.startsWith("Arrow")) e.preventDefault(); wake(12); }
  });
  addEventListener("keyup", (e) => held.delete(e.code));
  addEventListener("blur", () => held.clear());

  // The list, the labels and the buttons.
  const deepest = max(...EDGES.map((e) => e.drop));
  for (const e of EDGES) {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `<span>${e.name}</span><b>${feet(e.drop)} ft</b><small>${e.land}</small><i style="width:${(e.drop / deepest * 92).toFixed(1)}%"></i>`;
    b.addEventListener("click", () => { endTour(); go("air", e); });
    b.addEventListener("pointerenter", () => loadPlace(info, e.id).catch(() => {}));
    li.append(b);
    $("edges").append(li);
  }
  const tags = [];
  const tag = (kind, text, x, y, z, press) => {
    const el = document.createElement(press ? "button" : "span");
    el.className = kind;
    el.textContent = text;
    if (press) { el.type = "button"; el.tabIndex = -1; el.addEventListener("click", press); }
    labels.append(el);
    const t = { el, p: new THREE.Vector3(x, y, z), kind, press, wide: el.offsetWidth };
    el.hidden = true;
    tags.push(t);
    return t;
  };
  for (const e of EDGES) tag("spot", e.name, e.x, ground.at(e.x, e.z) + 60, e.z, () => { endTour(); go("air", e); }).west = e.id === "colorado"; // leaves room for Parriott Mesa
  for (const [n, east, north] of info.names) {
    const [x, z] = world.toScene(east, north);
    tag("name", n, x, ground.at(x, z) + 100, z);
  }
  const depth = tag("depth", "", 0, 0, 0);
  const at = new THREE.Vector3();
  function placeLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight, used = [];
    const measured = mode === "air" && spot && world.plumb.visible;
    if (measured) { depth.p.set(spot.low.x, spot.y - spot.drop * 0.5, spot.low.z); depth.el.textContent = `${feet(spot.drop)} ft`; }
    for (const t of tags) {
      const right = t.kind === "depth" ? measured : mode === "map";
      at.copy(t.p).project(camera);
      const x = (at.x + 1) / 2 * w, y = (1 - at.y) / 2 * h, wide = t.wide || t.el.offsetWidth, left = t.kind === "spot" && (t.west || x + wide > w - 4) && x - wide > 0;
      const box = left ? [x - wide - 10, y - 14, x + 10, y + 14] : [x - 10, y - 14, x + wide + 10, y + 14];
      const hit = used.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      const tight = hit || (t.kind === "spot" && !left && x + wide - 10 > w);
      const show = right && !flight && at.z < 1 && x > 0 && x < w && y > 70 && y < h - 60 && (t.kind !== "name" || !hit);
      t.el.hidden = !show;
      if (!show) continue;
      used.push(box);
      t.el.classList.toggle("left", left && !hit);
      t.el.classList.toggle("dot", t.kind === "spot" && tight); // no room for the name
      t.el.style.transform = `translate(${(x + (t.kind === "depth" ? 14 : t.kind === "spot" ? (left && !hit ? 10 - wide : -10) : -t.el.offsetWidth / 2)).toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%)`;
    }
  }

  $("to-map").addEventListener("click", () => { endTour(); go("map"); });
  $("to-edge").addEventListener("click", () => { endTour(); go("air", active, { near: true }); });
  $("to-stand").addEventListener("click", () => { endTour(); go("stand"); });
  const beside = (n) => { endTour(); go("air", EDGES[(EDGES.indexOf(active) + n + EDGES.length) % EDGES.length]); };
  $("prev").addEventListener("click", () => beside(-1));
  $("next").addEventListener("click", () => beside(1));

  // The tour stops at each edge, drifts along it, then goes on.
  let drift = null;
  function endTour() {
    if (!tour) return;
    tour = 0;
    drift = null;
    if (!busy) nav?.setEnabled(true);
    root.classList.remove("touring");
    $("tour").setAttribute("aria-pressed", "false");
    $("tour").textContent = "Fly all five";
    $("caption").classList.remove("on");
    shift();
    wake();
  }
  $("tour").addEventListener("click", async () => {
    if (tour) { endTour(); return; }
    if (busy) return;
    const id = tour = performance.now();
    root.classList.add("touring");
    $("tour").setAttribute("aria-pressed", "true");
    $("tour").textContent = "Stop";
    for (const e of EDGES) {
      const later = loadPlace(info, EDGES[(EDGES.indexOf(e) + 1) % EDGES.length].id);
      later.catch(() => {});
      if (!await go("air", e) || tour !== id) break;
      $("caption").textContent = `${e.name}: ${feet(e.drop)} feet down within 164 feet`;
      $("caption").classList.add("on");
      nav?.setEnabled(false);
      drift = reduce.matches ? null : { e, t: 0, from: camera.position.clone() };
      await wait(6500);
      drift = null;
      if (tour !== id) break;
      $("caption").classList.remove("on");
    }
    if (tour === id) { endTour(); await go("map"); }
  });
  const axis = new THREE.Vector3(0, 1, 0);
  function drifting(dt) {
    drift.t += dt;
    const { e } = drift, k = drift.t / 6.5, turn = (k - sin(k * PI * 2) / (PI * 2)) * -0.42;
    const v = airView(e);
    camera.position.copy(drift.from).sub(v.target).applyAxisAngle(axis, turn).multiplyScalar(1 - 0.12 * k).add(v.target);
    camera.lookAt(v.target);
    wake();
  }

  // Frames. The scene draws only when something changed. A slow graphics card gets fewer pixels.
  let last = performance.now(), slow = 0, quick = 0;
  function frame(now) {
    const dt = min(0.05, (now - last) / 1000), raw = now - last;
    last = now;
    if (flight) advance(dt);
    else if (drift) drifting(dt);
    else if (mode === "stand") {
      walk(dt);
      camera.fov = look.fov;
      camera.quaternion.setFromEuler(new THREE.Euler(look.pitch, -look.yaw, 0, "YXZ"));
    } else {
      nav?.update();
      if (hover && !nav?.busy) { const h = under(hover); if (h && mode === "air") read(h); hover = null; }
      const v = clamp((world.gapTo(camera.position) - 9000) / 22000);
      if (v !== U.uMapView.value) { U.uMapView.value = v; wake(); }
    }
    if (dirty > 0) {
      dirty--;
      if (nav?.busy) wake();
      world.render();
      placeLabels();
      if (flight || drift || nav?.busy || held.size || walkTo) {
        if (raw > 40) slow++; else if (raw < 24) quick++;
        if (slow > 24 && slow > quick && world.ratio > 0.8) { world.quality(max(0.75, world.ratio * 0.8), 3); slow = quick = 0; }
        if (quick > 200) slow = quick = 0;
      }
    }
    requestAnimationFrame(frame);
  }
  function fit() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    world.resize(w, h);
    shift();
    if (!flight && mode === "map") { aim(mapView()); setNav(); }
    camera.updateProjectionMatrix();
    wake();
  }
  new ResizeObserver(fit).observe(root);
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); $("caption").textContent = "The graphics card stopped drawing the scene. Reload the page to go on."; $("caption").classList.add("on"); });

  world.resize(root.clientWidth, root.clientHeight);
  setMode("map");
  aim(mapView());
  setNav();
  world.render();
  $("intro").hidden = true;
  canvas.focus({ preventScroll: true });
  requestAnimationFrame(frame);
  window.moab = { world, go, EDGES, look, setHour: (m) => { hour = m; $("hour").value = m; setLight(m); }, get state() { return { mode, active: active?.id, busy, spot, hour }; }, aim, airView, standView, outward, wake };
  const first = EDGES.find((e) => e.id === ask.get("edge"));
  if (first) go(ask.get("view") === "stand" ? "stand" : "air", first, { seconds: 0.0 });
}
