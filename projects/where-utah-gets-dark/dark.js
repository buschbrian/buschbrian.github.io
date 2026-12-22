import * as THREE from "three";
import { darkHours, fromMountain, skyMatrix } from "/projects/where-utah-gets-dark/astro.js";
import { createGround, createState, loadPlace, loadScene } from "/projects/where-utah-gets-dark/scene.js";

const $ = (id) => document.getElementById(id);
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const STATES = { AZ: "Arizona", NV: "Nevada", CO: "Colorado", NM: "New Mexico", WY: "Wyoming", ID: "Idaho", CA: "California" };
const JOINED = { "Ogden-Layton": "Ogden", "Provo-Orem": "Provo", "Las Vegas-Henderson-Paradise": "Las Vegas", "Park City-Snyderville": "Park City" };
const POINTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const miles = (km) => { const m = km * 0.6214; return (m < 10 ? Math.max(1, Math.round(m)) : Math.round(m)) + (Math.round(m) <= 1 ? " mile" : " miles"); };
const percent = (v) => (v < 0.01 ? "under 1%" : Math.round(v * 100) + "%");
const ease = (t) => t * t * (3 - 2 * t);
const time = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" });

function townName(raw) {
  if (raw === "Outside towns") return "Lights outside towns";
  const [name, state] = raw.split(", ");
  const code = state.split("-")[0];
  return (JOINED[name] || name) + (code === "UT" ? "" : ", " + STATES[code]);
}

const launch = $("launch"), status = $("status");
if (document.createElement("canvas").getContext("webgl2")) launch.hidden = false;
else status.textContent = "This scene needs WebGL 2, which this browser does not provide.";
launch.addEventListener("click", start);

async function start() {
  launch.disabled = true;
  status.textContent = "Loading the scene";
  try {
    const data = await loadScene((f) => { status.textContent = "Loading the scene, " + Math.round(f * 100) + "%"; });
    $("intro").hidden = true;
    $("experience").hidden = false;
    run(data);
  } catch (err) {
    $("experience").hidden = true;
    $("intro").hidden = false;
    status.textContent = /did not load/.test(err.message) ? err.message : "The scene could not start on this computer.";
    launch.disabled = false;
    console.error(err);
  }
}

function run(data) {
  const box = $("experience"), canvas = $("view"), labels = $("labels"), shade = $("shade");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const small = window.matchMedia("(max-width: 720px)").matches;
  const state = createState(renderer, data, { light: small });
  const ground = createGround(renderer, data);
  let mode = "state", place = null, towns = 1, townsTo = 1, dirty = true, fade = 0, fadeTo = 0, busy = false, last = performance.now();
  let glows = [], turn = null, size = [1, 1], open = [0, 0, 1, 1];

  function resize() {
    size = [box.clientWidth, box.clientHeight];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mode === "state" ? 1.5 : 2));
    renderer.setSize(size[0], size[1], false);
    // Center both views in the open space beside the panel, or above it on a phone.
    const [b, p, top] = [box, $("panel"), $("top")].map((e) => e.getBoundingClientRect());
    const beside = p.width < b.width * 0.6;
    open = beside ? [0, 0, p.left - b.left, size[1]] : [0, top.bottom - b.top, size[0], Math.max(120, p.top - top.bottom)];
    for (const c of [state.camera, ground.camera]) {
      c.aspect = open[2] / open[3];
      c.setViewOffset(open[2], open[3], -open[0], -open[1], size[0], size[1]);
    }
    ground.uniforms.uScale.value = renderer.getPixelRatio();
    dirty = true;
  }
  resize();
  const nav = state.controls(canvas);
  const observer = new ResizeObserver(resize);
  observer.observe(box);

  // names on the state map
  const order = [...state.places].sort((a, b) => /National|Community/.test(b.name + b.category) - /National|Community/.test(a.name + a.category));
  const tags = order.map((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "place";
    b.tabIndex = -1;
    b.textContent = p.name.replace(/ (National Park|National Monument|State Park)$/, "");
    b.addEventListener("click", () => go(p.id));
    labels.append(b);
    return { p, el: b, at: p.at, w: 0 };
  });
  for (const [name, x, y] of data.info.towns) {
    const s = document.createElement("span");
    s.className = "town";
    s.textContent = name;
    labels.append(s);
    tags.push({ el: s, at: new THREE.Vector3((x - 0.5) * data.info.width_km, 9, (y - 0.5) * data.info.height_km), w: 0 });
  }
  const spot = new THREE.Vector3();
  function placeTags() {
    const view = canvas.getBoundingClientRect();
    const taken = [$("panel"), $("top")].map((e) => { const r = e.getBoundingClientRect(); return [r.left - view.left, r.top - view.top, r.right - view.left, r.bottom - view.top]; });
    const free = (r) => r[0] > 0 && r[2] < size[0] && r[1] > 0 && r[3] < size[1] && !taken.some((q) => r[0] < q[2] + 2 && r[2] > q[0] - 2 && r[1] < q[3] && r[3] > q[1]);
    const scale = open[3] / (2 * Math.tan(state.camera.fov * Math.PI / 360));
    for (const p of state.places) {
      spot.copy(p.at).project(state.camera);
      const x = (spot.x + 1) / 2 * size[0], y = (1 - spot.y) / 2 * size[1], r = 6 * scale / state.camera.position.distanceTo(p.at);
      taken.push([x - r, y - r * 0.6, x + r, y + r * 0.6]);
    }
    for (const t of tags) {
      if (!t.w) { t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; }
      spot.copy(t.at).project(state.camera);
      const x = (spot.x + 1) / 2 * size[0], y = (1 - spot.y) / 2 * size[1];
      const gap = t.p ? Math.max(8, 8.4 * scale / state.camera.position.distanceTo(t.at) + 3) : 5;
      const r = [[gap, -t.h / 2], [-gap - t.w, -t.h / 2], [-t.w / 2, gap * 0.7], [-t.w / 2, -gap * 0.7 - t.h]].map(([a, b]) => [x + a, y + b, x + a + t.w, y + b + t.h]).find(free);
      const ok = spot.z < 1 && r;
      t.el.style.visibility = ok ? "visible" : "hidden";
      if (ok) { t.el.style.transform = "translate(" + r[0].toFixed(1) + "px," + r[1].toFixed(1) + "px)"; taken.push(r); }
    }
  }

  // the list of places
  for (const p of [...state.places].sort((a, b) => a.name.localeCompare(b.name))) {
    const li = document.createElement("li"), b = document.createElement("button"), n = document.createElement("span"), k = document.createElement("span");
    b.type = "button";
    n.textContent = p.name;
    k.textContent = p.category.replace("Dark Sky ", "").replace("Urban Night Sky Place", "Urban place");
    b.append(n, k);
    b.addEventListener("click", () => go(p.id));
    li.append(b);
    $("place-list").append(li);
  }

  // names in the sky
  function nameGlows() {
    labels.querySelectorAll(".glow, .compass").forEach((e) => e.remove());
    const used = [], apart = Math.max(17, 120 * ground.camera.fov / open[3]);
    glows = place.towns.filter((t) => t.length > 2 && t[1] >= 0.025).slice(0, 7).map(([raw, share, km, bearing]) => {
      const el = document.createElement("div"), small = document.createElement("small");
      el.className = "glow";
      small.textContent = percent(share) + ", " + miles(km);
      el.append(townName(raw), small);
      labels.append(el);
      let row = 0;
      while (used.some((q) => q.row === row && Math.abs(((q.bearing - bearing + 540) % 360) - 180) < apart)) row++;
      used.push({ row, bearing });
      return { el, bearing, row, altitude: Math.max(ground.skylineAt(bearing), 0) + 1.2 };
    });
    for (let i = 0; i < 8; i++) {
      const el = document.createElement("div");
      el.className = "compass";
      el.textContent = POINTS[i];
      labels.append(el);
      glows.push({ el, bearing: i * 45, altitude: Math.min(ground.skylineAt(i * 45), 30) - 3.2, top: true });
    }
  }
  function placeGlows() {
    // Names that stand close together go in rows. On a small screen a row is never less than the height of a name.
    const lift = Math.max(46, 5.6 * open[3] / ground.camera.fov);
    for (const g of glows) {
      ground.direction(g.bearing, g.altitude, spot).multiplyScalar(5).project(ground.camera);
      const front = ground.direction(g.bearing, g.altitude, new THREE.Vector3()).dot(ground.camera.getWorldDirection(new THREE.Vector3())) > 0.2;
      const x = (spot.x + 1) / 2 * size[0], y = (1 - spot.y) / 2 * size[1] - (g.row || 0) * lift;
      g.el.style.visibility = front && x > -80 && x < size[0] + 80 ? "visible" : "hidden";
      g.el.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px) translate(-50%," + (g.top ? "0" : "-100%") + ")";
    }
  }

  // the clock runs from full dark to first light
  let hours = null;
  function setClock() {
    if (!place || !$("date").value) return;
    hours = darkHours($("date").value, place.lat, place.lon);
    const at = hours.start + (hours.end - hours.start) * $("hour").value / 1000;
    const word = time.format(at);
    $("hour-word").textContent = word;
    $("hour").setAttribute("aria-valuetext", word);
    ground.setSky(skyMatrix(at, place.lat, place.lon));
    dirty = true;
  }
  $("date").addEventListener("change", setClock);
  $("hour").addEventListener("input", setClock);

  function describe(p) {
    $("place-name").textContent = p.name;
    $("place-kind").textContent = p.category + ". You stand at " + p.viewpoint + ".";
    $("place-light").textContent = p.alr < 0.1 ? "Town light adds less than a tenth to the natural light of this sky."
      : p.alr < 0.95 ? "Town light adds about " + Math.round(p.alr * 20) * 5 + "% to the natural light of this sky."
        : "Town light here is about " + (p.alr < 1.95 ? Math.round(p.alr * 10) / 10 : Math.round(p.alr)) + " times the natural light of the sky.";
    $("place-far").textContent = [p.far > 0.25 ? "About " + percent(p.far) + " of the glow comes from more than 62 miles away." : "",
      p.hidden > 0.2 ? "The land hides about " + percent(p.hidden) + " of the glow from this spot." : "",
      p.hidden > 0.85 ? "Cliffs stand close by, so a short walk changes this view." : ""].filter(Boolean).join(" ");
    $("sources").replaceChildren(...p.towns.filter((t) => t[1] >= 0.01).slice(0, 7).map(([raw, share, km, bearing]) => {
      const li = document.createElement("li"), row = document.createElement(km ? "button" : "div"), n = document.createElement("span"), v = document.createElement("span"), bar = document.createElement("i");
      n.textContent = townName(raw);
      v.textContent = percent(share);
      bar.style.width = "calc((100% - 16px) * " + share / p.towns[0][1] + ")";
      row.append(n, v);
      if (km) {
        const s = document.createElement("small");
        s.textContent = miles(km) + " " + POINTS[Math.round(bearing / 45) % 8];
        row.type = "button";
        row.append(s);
        row.addEventListener("click", () => face(bearing));
      } else row.className = "plain";
      row.append(bar);
      li.append(row);
      return li;
    }));
  }
  function face(bearing) {
    const from = ground.view.heading, by = ((bearing - from + 540) % 360) - 180;
    if (calm()) { ground.view.heading = bearing; dirty = true; } else turn = { from, by, pitch: ground.view.pitch, t0: performance.now() };
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, calm() ? 0 : ms));
  async function go(id) {
    const p = state.places.find((q) => q.id === id);
    if (!p || busy) return;
    busy = true;
    $("say").textContent = "Loading " + p.name;
    try {
      const loading = loadPlace(id);
      if (mode === "state") nav.flyTo(p.at.clone(), p.at.clone().add(state.camera.position.clone().sub(p.at).setLength(46).setY(26)), 1500);
      await wait(900);
      fadeTo = 1;
      const [files] = await Promise.all([loading, wait(600)]);
      place = p;
      ground.setPlace(files);
      const main = p.towns.find((t) => t.length > 2);
      ground.view.heading = main ? main[3] : 180;
      if (ground.skylineAt(ground.view.heading) > 25) {
        let low = 90;
        for (let b = 0; b < 360; b += 5) if (ground.skylineAt(b) < low) { low = ground.skylineAt(b); ground.view.heading = b; }
      }
      ground.view.pitch = Math.max(11, Math.min(40, ground.skylineAt(ground.view.heading) + 9));
      ground.camera.fov = 62;
      describe(p);
      setMode("ground");
      if (hours === null) {
        const h = darkHours($("date").value, p.lat, p.lon);
        $("hour").value = Math.round((fromMountain("2024-06-07", 23, 37) + 30000 - h.start) / (h.end - h.start) * 1000);
      }
      setClock();
      nameGlows();
      history.replaceState(null, "", "#" + id);
      $("place-name").focus({ preventScroll: true });
      $("panel").scrollTop = 0;
      $("say").textContent = p.name + ". " + $("place-light").textContent;
    } catch (err) {
      $("say").textContent = err.message;
      console.error(err);
    }
    fadeTo = 0;
    busy = false;
  }
  async function leave() {
    if (busy) return;
    busy = true;
    fadeTo = 1;
    await wait(450);
    setMode("state");
    history.replaceState(null, "", location.pathname);
    nav.reset();
    fadeTo = 0;
    busy = false;
    $("whole").focus({ preventScroll: true });
  }
  function setMode(next) {
    mode = next;
    box.dataset.mode = next;
    nav.setEnabled(next === "state");
    canvas.setAttribute("aria-label", next === "state" ? "A 3D map of Utah at night. Drag to turn the map, scroll to zoom, or use the arrow keys to move."
      : "The night sky from " + place.name + ". Drag or use the arrow keys to look around. Use plus and minus to zoom.");
    tags.forEach((t) => { t.el.style.display = next === "state" ? "" : "none"; });
    if (next === "state") labels.querySelectorAll(".glow, .compass").forEach((e) => e.remove());
    resize();
  }
  $("whole").addEventListener("click", () => nav.reset());
  $("to-state").addEventListener("click", leave);
  $("towns").addEventListener("click", () => {
    townsTo = townsTo ? 0 : 1;
    $("towns").setAttribute("aria-checked", String(!!townsTo));
    $("towns-word").textContent = townsTo ? "on" : "off";
    box.classList.toggle("off", !townsTo);
  });

  // look around on the ground, and pick a rose on the map
  const held = new Map();
  let press = null, pinch = 0;
  const clampView = () => { ground.view.pitch = Math.max(-24, Math.min(86, ground.view.pitch)); ground.view.heading = (ground.view.heading + 360) % 360; dirty = true; };
  const zoom = (k) => { ground.camera.fov = Math.max(18, Math.min(88, ground.camera.fov * k)); dirty = true; };
  canvas.addEventListener("pointerdown", (e) => {
    press = [e.clientX, e.clientY];
    if (mode !== "ground") return;
    canvas.setPointerCapture(e.pointerId);
    held.set(e.pointerId, [e.clientX, e.clientY]);
    turn = null;
  });
  canvas.addEventListener("pointermove", (e) => {
    const from = held.get(e.pointerId);
    if (mode !== "ground" || !from) return;
    if (held.size === 1) {
      const k = ground.camera.fov / open[3];
      ground.view.heading -= (e.clientX - from[0]) * k / Math.max(0.35, Math.cos(ground.view.pitch * Math.PI / 180));
      ground.view.pitch += (e.clientY - from[1]) * k;
      clampView();
    }
    held.set(e.pointerId, [e.clientX, e.clientY]);
    if (held.size === 2) {
      const [a, b] = [...held.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom(pinch / d);
      pinch = d;
    }
  });
  const drop = (e) => { held.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener("pointercancel", drop);
  canvas.addEventListener("pointerup", (e) => {
    drop(e);
    if (mode !== "state" || !press || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 5) return;
    const r = canvas.getBoundingClientRect();
    let best = null, near = 24;
    for (const p of state.places) {
      spot.copy(p.at).project(state.camera);
      const d = Math.hypot((spot.x + 1) / 2 * size[0] - (e.clientX - r.left), (1 - spot.y) / 2 * size[1] - (e.clientY - r.top));
      if (d < near) { near = d; best = p; }
    }
    if (best) go(best.id);
  });
  canvas.addEventListener("wheel", (e) => {
    if (mode !== "ground") return;
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.0011));
  }, { passive: false });
  canvas.addEventListener("keydown", (e) => {
    if (mode !== "ground") return;
    const k = ground.camera.fov / 14, by = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, k], ArrowDown: [0, -k] }[e.key];
    if (by) { ground.view.heading += by[0]; ground.view.pitch += by[1]; clampView(); } else if (e.key === "+" || e.key === "=") zoom(0.9);
    else if (e.key === "-") zoom(1.1);
    else return;
    turn = null;
    e.preventDefault();
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Escape" && mode === "ground") leave(); });

  const seen = new THREE.Matrix4();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (towns !== townsTo) {
      towns = calm() ? townsTo : towns + Math.sign(townsTo - towns) * Math.min(dt / 1.1, Math.abs(townsTo - towns));
      state.uniforms.uTowns.value = ground.uniforms.uTowns.value = ease(towns);
      dirty = true;
    }
    if (fade !== fadeTo) {
      fade = calm() ? fadeTo : fade + Math.sign(fadeTo - fade) * Math.min(dt / 0.5, Math.abs(fadeTo - fade));
      shade.style.opacity = ease(fade);
    }
    if (mode === "state") {
      nav.update(dt);
      state.camera.updateMatrixWorld();
      if (dirty || !seen.equals(state.camera.matrixWorld)) {
        seen.copy(state.camera.matrixWorld);
        state.render();
        placeTags();
        dirty = false;
      }
    } else {
      if (turn) {
        const t = Math.min(1, (now - turn.t0) / 900);
        ground.view.heading = turn.from + turn.by * ease(t);
        clampView();
        if (t === 1) turn = null;
      }
      if (dirty) { ground.render(); placeGlows(); dirty = false; }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  if (!calm()) {
    const h = state.home();
    state.camera.position.set(h.position.x - 90, 95, h.target.z + 420);
    state.camera.lookAt(h.target);
    nav.flyTo(h.target, h.position, 3200);
  }
  const wanted = location.hash.slice(1);
  if (state.places.some((p) => p.id === wanted)) go(wanted);
}
