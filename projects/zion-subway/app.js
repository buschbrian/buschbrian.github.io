import * as THREE from "three";
import { SparkRenderer, SplatMesh, dyno } from "@sparkjsdev/spark";
import { createNavControls } from "/assets/js/nav-controls.mjs";

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeInOut = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const TOUR_SPEED = 2;
const YAW_LIMIT = THREE.MathUtils.degToRad(75);
const PITCH_LIMIT = THREE.MathUtils.degToRad(38);
const WORLD_UP = new THREE.Vector3(0, 1, 0);
// Meters from the route. Past these, the splat breaks into holes and loose splats (docs/subway-corridor-2026-12-21.md).
const CORRIDOR = { side: 1.25, up: 2, down: 0.5 };
const FREE_PIVOT_M = 3;

function setProgress(pct, text) {
  $("loading-bar").style.width = `${clamp(pct, 4, 100)}%`;
  if (text) $("loading-status").textContent = text;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} did not load (${res.status})`);
  return res.json();
}

// The full model is in parts, because the repository does not accept a file larger than 5 MB.
async function fetchParts(urls) {
  const parts = await Promise.all(urls.map(async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} did not load (${res.status})`);
    return res.arrayBuffer();
  }));
  const bytes = new Uint8Array(parts.reduce((sum, p) => sum + p.byteLength, 0));
  let offset = 0;
  for (const p of parts) {
    bytes.set(new Uint8Array(p), offset);
    offset += p.byteLength;
  }
  return bytes;
}

function lookQuaternion(forward, up) {
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), forward, up);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

function createModifier(uMode, uCamPos) {
  return dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const mod = dyno.dyno({
      inTypes: { gsplat: dyno.Gsplat, mode: "int", camPos: "vec3" },
      outTypes: { gsplat: dyno.Gsplat },
      inputs: { gsplat, mode: uMode, camPos: uCamPos },
      statements: ({ inputs, outputs }) => dyno.unindentLines(`
        ${outputs.gsplat} = ${inputs.gsplat};
        if (${inputs.mode} == 1) {
          float t = clamp(length(${inputs.gsplat}.center - ${inputs.camPos}) / 7.0, 0.0, 1.0);
          vec3 nearC = vec3(1.00, 0.85, 0.54);
          vec3 midC = vec3(0.84, 0.33, 0.36);
          vec3 farC = vec3(0.14, 0.20, 0.44);
          ${outputs.gsplat}.rgba.rgb = t < 0.35
            ? mix(nearC, midC, t / 0.35)
            : mix(midC, farC, (t - 0.35) / 0.65);
        } else if (${inputs.mode} == 2) {
          ${outputs.gsplat}.scales = min(${inputs.gsplat}.scales, vec3(0.0035));
        }
      `),
    });
    return { gsplat: mod.outputs.gsplat };
  });
}

async function init() {
  const container = $("viewport");
  const isCompact = window.innerWidth <= 900;
  const isConstrained =
    window.matchMedia("(pointer: coarse)").matches ||
    isCompact ||
    Boolean(navigator.connection && navigator.connection.saveData);
  if (isCompact) {
    $("controls-drawer").hidden = true;
    $("btn-drawer").setAttribute("aria-expanded", "false");
  }

  setProgress(10, "Loading the walk...");
  const [meta, manifest] = await Promise.all([
    fetchJson("./assets/scene-meta.json"),
    fetchJson("./assets/splats/manifest.json"),
  ]);

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompact ? 1.5 : 2));
  container.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15130f);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.02, 400);
  scene.add(new SparkRenderer({
    renderer,
    enableLod: isConstrained || Boolean(manifest.stream),
    lodSplatCount: isConstrained ? 900_000 : 2_000_000,
    sortRadial: true,
    maxStdDev: Math.sqrt(8),
  }));

  // One path sample is one video frame, except in the gap between the two clips.
  const last = meta.path.length - 1;
  const positions = meta.path.map((p) => new THREE.Vector3(...p));
  const turns = meta.forward.map((f) => lookQuaternion(new THREE.Vector3(...f), WORLD_UP));
  const stops = meta.stops.map((s) => ({
    ...s,
    position: new THREE.Vector3(...s.pos),
    turn: lookQuaternion(new THREE.Vector3(...s.forward), new THREE.Vector3(...s.up)),
  }));

  const requested = new URLSearchParams(window.location.search).get("stop");
  const firstStop = stops.find((s) => s.id === requested) || stops[3];
  const state = {
    sample: firstStop.sample,
    stop: firstStop,
    lock: 1,
    yaw: 0,
    pitch: 0,
    travel: null,
    tour: false,
    keys: new Set(),
  };
  let free = false;

  const uMode = dyno.dynoInt(0);
  const uCamPos = dyno.dynoVec3(new THREE.Vector3());
  let activeSplat = null;

  const basePos = new THREE.Vector3();
  const baseTurn = new THREE.Quaternion();
  const yawTurn = new THREE.Quaternion();
  const pitchTurn = new THREE.Quaternion();
  const X_AXIS = new THREE.Vector3(1, 0, 0);

  function placeCamera() {
    const i = Math.min(Math.floor(state.sample), last - 1);
    const t = state.sample - i;
    basePos.lerpVectors(positions[i], positions[i + 1], t);
    baseTurn.slerpQuaternions(turns[i], turns[i + 1], t);
    // At a stop, the camera uses the exact position and direction of the video frame.
    if (state.stop && state.lock > 0) {
      basePos.lerp(state.stop.position, state.lock);
      baseTurn.slerp(state.stop.turn, state.lock);
    }
    yawTurn.setFromAxisAngle(WORLD_UP, state.yaw);
    pitchTurn.setFromAxisAngle(X_AXIS, state.pitch);
    camera.position.copy(basePos);
    camera.quaternion.copy(yawTurn).multiply(baseTurn).multiply(pitchTurn);
  }

  function setCaption(title, note) {
    $("caption-title").textContent = title;
    $("caption-note").textContent = note;
  }

  const frame = document.createElement("img");
  frame.className = "video-frame";
  frame.hidden = true;
  container.append(frame);
  const compareOn = () => !frame.hidden;

  function setCompare(on) {
    if (on && state.stop) {
      state.yaw = 0;
      state.pitch = 0;
      frame.src = `./assets/frames/${state.stop.id}.jpg`;
      frame.alt = `Video frame at this stop: ${state.stop.title}`;
    }
    frame.hidden = !(on && state.stop);
    $("btn-compare").setAttribute("aria-pressed", String(compareOn()));
    $("btn-compare").textContent = compareOn() ? "Show 3D model" : "Show video frame";
  }

  const stopButtons = new Map();
  function markStop() {
    for (const [id, b] of stopButtons) {
      const on = Boolean(state.stop) && state.stop.id === id;
      b.setAttribute("aria-pressed", String(on));
      if (on) $("preset-bar").scrollLeft = b.offsetLeft - ($("preset-bar").clientWidth - b.offsetWidth) / 2;
    }
    $("btn-compare").disabled = !state.stop || Boolean(state.travel);
  }

  function setTour(on) {
    state.tour = on;
    $("btn-tour").setAttribute("aria-pressed", String(on));
    $("btn-tour").textContent = on ? "Pause the walk" : "Walk upstream";
  }

  function leaveStop() {
    if (compareOn()) setCompare(false);
    state.travel = null;
    if (!state.stop) return;
    state.stop = null;
    state.lock = 0;
    markStop();
  }

  function goToStop(stop) {
    setFree(false);
    setTour(false);
    setCompare(false);
    const distance = Math.abs(stop.sample - state.sample);
    state.travel = {
      start: performance.now(),
      duration: reducedMotion ? 1 : clamp(distance * 14, 900, 3600),
      from: state.sample,
      fromLock: state.stop === stop ? state.lock : 0,
      yaw: state.yaw,
      pitch: state.pitch,
    };
    state.stop = stop;
    state.lock = state.travel.fromLock;
    setCaption(stop.title, stop.note);
    markStop();
  }

  function moveBy(samples) {
    if (!samples) return;
    leaveStop();
    state.sample = clamp(state.sample + samples, 0, last);
  }

  for (const stop of stops) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    const key = document.createElement("span");
    key.className = "preset-key";
    key.textContent = stop.key;
    btn.append(key, stop.label);
    btn.addEventListener("click", () => goToStop(stop));
    $("preset-bar").append(btn);
    stopButtons.set(stop.id, btn);

    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "photo-chip";
    chip.setAttribute("aria-label", `Go to the video frame: ${stop.title}`);
    const img = document.createElement("img");
    img.src = `./assets/thumbs/${stop.id}.jpg`;
    img.alt = "";
    img.loading = "lazy";
    chip.append(img);
    chip.addEventListener("click", () => goToStop(stop));
    $("photo-strip").append(chip);
  }
  setCaption(firstStop.title, firstStop.note);
  markStop();

  // The scene axes are +X east, +Y up, and -Z true north. The plan is in meters, with north at the top.
  const metersPerUnit = meta.meters_per_unit;
  const toPlan = (p) => [p.x * metersPerUnit, p.z * metersPerUnit];
  const walked = [0];
  for (let i = 1; i <= last; i += 1) {
    walked.push(walked[i - 1] + positions[i].distanceTo(positions[i - 1]) * metersPerUnit);
  }
  const feetAndMeters = (m) => `${Math.round(m / 0.3048)} ft (${Math.round(m)} m)`;
  const total = feetAndMeters(walked[last]);

  const routeMap = $("route-map");
  const svgNode = (tag, attrs, text) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text) node.textContent = text;
    return node;
  };
  const plan = positions.map(toPlan);
  const xs = plan.map((p) => p[0]);
  const ys = plan.map((p) => p[1]);
  const pad = 7;
  const left = Math.min(...xs) - pad;
  const top = Math.min(...ys) - pad;
  const barLeft = Math.max(...xs) + 18;
  const barY = top + 62;
  routeMap.setAttribute("viewBox", [
    left,
    top,
    barLeft + 44 - left,
    Math.max(...ys) - top + pad,
  ].map((v) => v.toFixed(1)).join(" "));
  const tick = (length, up) => `M${barLeft},${barY}v${up}M${barLeft},${barY}h${length}v${up}`;
  const you = svgNode("g", {});
  you.append(
    svgNode("path", { class: "map-view", d: "M0,0L-9,-17A19.2,19.2 0 0 1 9,-17Z" }),
    svgNode("circle", { class: "map-dot", r: 3.4 }),
  );
  routeMap.append(
    svgNode("polyline", { points: plan.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ") }),
    svgNode("path", { class: "map-north", d: `M${barLeft + 15},${top + 14}l5,15l-5,-4l-5,4Z` }),
    svgNode("text", { x: barLeft + 15, y: top + 11, "text-anchor": "middle" }, "N"),
    svgNode("path", { class: "map-scale", d: tick(30.48, -3) + tick(30, 3) }),
    svgNode("text", { x: barLeft, y: barY - 5 }, "100 ft"),
    svgNode("text", { x: barLeft, y: barY + 13 }, "30 m"),
    you,
  );

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const native = Math.tan(THREE.MathUtils.degToRad(meta.frame_vfov_deg / 2));
    // A tall screen gets a taller field of view, so the walls stay in the picture.
    const half = clamp(Math.tan(THREE.MathUtils.degToRad(26)) / (w / h), native, Math.tan(THREE.MathUtils.degToRad(41)));
    camera.aspect = w / h;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half));
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    const frameHeight = (h * native) / half;
    frame.style.height = `${frameHeight}px`;
    frame.style.width = `${frameHeight * meta.frame_aspect}px`;
  }
  resize();
  window.addEventListener("resize", resize);

  async function mountSplat(part, label, useLod) {
    const fileBytes = await fetchParts(part.files);
    const next = new SplatMesh({ fileBytes, fileType: "spz", lod: useLod, raycastable: false });
    next.matrixAutoUpdate = false;
    next.matrix.set(...meta.splat_matrix);
    next.worldModifier = createModifier(uMode, uCamPos);
    next.updateGenerator();
    await next.initialized;
    if (activeSplat) {
      scene.remove(activeSplat);
      activeSplat.dispose();
    }
    activeSplat = next;
    scene.add(next);
    $("stat-quality").textContent = label;
  }

  const count = (n) => n.toLocaleString("en-US");
  const previewLabel = `${count(manifest.preview.splats)} splats (preview)`;
  setProgress(40, "Loading the preview model...");
  await mountSplat(manifest.preview, previewLabel, false);
  setProgress(100, "Ready");
  const overlay = $("loading-overlay");
  overlay.classList.add("done");
  window.setTimeout(() => { overlay.hidden = true; }, 500);

  const heroButton = $("btn-load-hero");
  async function loadHero() {
    heroButton.hidden = true;
    $("stat-quality").textContent = "Loading full detail...";
    try {
      await mountSplat(manifest.hero, `${count(manifest.hero.splats)} splats`, isConstrained);
    } catch (err) {
      console.error(err);
      $("stat-quality").textContent = previewLabel;
      heroButton.hidden = false;
    }
  }
  const heroLabel = () => manifest.stream
    ? `Load full detail (up to ${Math.round(manifest.stream.totalBytes / 1e6)} MB)`
    : `Load full detail (${Math.round(manifest.hero.totalBytes / 1e6)} MB)`;

  // A streamed model has a level-of-detail tree in chunks. The browser gets only the chunks that the view needs.
  // The preview stays on screen until the streamed model has as many splats as the preview.
  async function mountStream(part, label) {
    const head = await fetch(part.file, { method: "HEAD" });
    if (!head.ok) throw new Error(`${part.file} did not load (${head.status})`);
    const next = new SplatMesh({ url: part.file, paged: true, raycastable: false });
    next.matrixAutoUpdate = false;
    next.matrix.set(...meta.splat_matrix);
    next.worldModifier = createModifier(uMode, uCamPos);
    next.updateGenerator();
    await next.initialized;
    next.opacity = 0;
    scene.add(next);
    const start = performance.now();
    while ((next.paged?.numSplats ?? 0) < manifest.preview.splats) {
      if (performance.now() - start > 30_000) {
        scene.remove(next);
        next.dispose();
        throw new Error("The streamed model did not load in 30 seconds");
      }
      await new Promise((resolve) => { window.setTimeout(resolve, 250); });
    }
    next.opacity = 1;
    if (activeSplat) {
      scene.remove(activeSplat);
      activeSplat.dispose();
    }
    activeSplat = next;
    $("stat-quality").textContent = label;
  }

  // If the streamed model does not load, the button loads the full file instead.
  async function loadStream() {
    heroButton.hidden = true;
    $("stat-quality").textContent = "Loading full detail...";
    try {
      await mountStream(manifest.stream, `${count(manifest.stream.splats)} splats, streamed`);
    } catch (err) {
      console.error(err);
      manifest.stream = null;
      $("stat-quality").textContent = previewLabel;
      heroButton.textContent = heroLabel();
      heroButton.hidden = false;
    }
  }
  heroButton.textContent = heroLabel();
  heroButton.addEventListener("click", () => (manifest.stream ? loadStream() : loadHero()));
  if (isConstrained) heroButton.hidden = false;
  else if (manifest.stream) loadStream();
  else loadHero();

  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      uMode.value = Number(btn.dataset.mode);
      if (activeSplat) activeSplat.updateVersion();
      document.querySelectorAll("[data-mode]").forEach((b) => {
        b.classList.toggle("on", b === btn);
        b.setAttribute("aria-pressed", String(b === btn));
      });
    });
  });

  function toggleTour() {
    if (state.tour) {
      setTour(false);
      return;
    }
    setFree(false);
    leaveStop();
    if (state.sample > last - 1) state.sample = 0;
    setCaption("Walking upstream", "The view follows the route of the video at two times its speed. Drag to pause.");
    setTour(true);
  }

  function setCleanView(on) {
    document.body.classList.toggle("clean-view", on);
    $("btn-restore-hud").hidden = !on;
  }

  $("btn-tour").addEventListener("click", toggleTour);
  $("btn-compare").addEventListener("click", () => setCompare(!compareOn()));
  $("btn-hud").addEventListener("click", () => setCleanView(true));
  $("btn-restore-hud").addEventListener("click", () => setCleanView(false));
  $("btn-drawer").addEventListener("click", (e) => {
    const drawer = $("controls-drawer");
    drawer.hidden = !drawer.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!drawer.hidden));
  });
  $("walk-range").addEventListener("input", (e) => {
    setFree(false);
    setTour(false);
    leaveStop();
    state.sample = (Number(e.target.value) / 100) * last;
  });

  const nearest = { sample: 0, point: new THREE.Vector3() };
  function nearestOnRoute(p) {
    let best = Infinity;
    for (let i = 0; i < last; i += 1) {
      const a = positions[i];
      const b = positions[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = dx * dx + dz * dz;
      const t = len ? clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / len, 0, 1) : 0;
      const ex = p.x - a.x - dx * t;
      const ez = p.z - a.z - dz * t;
      const d = ex * ex + ez * ez;
      if (d < best) {
        best = d;
        nearest.sample = i + t;
        nearest.point.lerpVectors(a, b, t);
      }
    }
    return nearest;
  }

  function keepInCorridor(p) {
    const { point } = nearestOnRoute(p);
    const side = CORRIDOR.side / metersPerUnit;
    const dx = p.x - point.x;
    const dz = p.z - point.z;
    const h = Math.hypot(dx, dz);
    if (h > side) {
      p.x = point.x + (dx * side) / h;
      p.z = point.z + (dz * side) / h;
    }
    p.y = clamp(p.y, point.y - CORRIDOR.down / metersPerUnit, point.y + CORRIDOR.up / metersPerUnit);
    return p;
  }

  const canvas = renderer.domElement;
  const nav = createNavControls(camera, canvas, {
    bounds: new THREE.Box3().setFromPoints(positions).expandByScalar(CORRIDOR.up / metersPerUnit),
    fallbackDepth: FREE_PIVOT_M / metersPerUnit,
    constrain: keepInCorridor,
    keyTarget: window,
    label: "3D view of the Subway",
  });
  nav.setEnabled(false);
  canvas.tabIndex = -1;
  const depthFrom = new THREE.Vector3();

  let routeCaption = null;
  const blend = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), t0: -1 };
  const routePos = new THREE.Vector3();
  function setFree(on) {
    if (on === free) return;
    free = on;
    $("btn-free").setAttribute("aria-pressed", String(on));
    $("btn-free").textContent = on ? "Back to the route" : "Free camera";
    $("btn-free").title = on ? "Go back to the route (F)" : "Leave the route (F)";
    canvas.tabIndex = on ? 0 : -1;
    if (on) {
      setTour(false);
      leaveStop();
      routeCaption = [$("caption-title").textContent, $("caption-note").textContent];
      const ahead = camera.getWorldDirection(new THREE.Vector3());
      nav.controls.target.copy(camera.position).addScaledVector(ahead, FREE_PIVOT_M / metersPerUnit);
      nav.setHome(camera.position, nav.controls.target);
      nav.setEnabled(true);
      setCaption("Free camera", "Drag to turn around a point 10 ft (3 m) ahead, scroll or pinch to move toward it, and double-click or double-tap to step forward. The camera stays within 4 ft (1.25 m) of the route to the side and 7 ft (2 m) above it, where the model holds together.");
    } else {
      nav.setEnabled(false);
      blend.position.copy(camera.position);
      blend.quaternion.copy(camera.quaternion);
      blend.t0 = performance.now();
      state.sample = nearestOnRoute(camera.position).sample;
      state.yaw = 0;
      state.pitch = 0;
      if (routeCaption) setCaption(...routeCaption);
    }
  }
  $("btn-free").addEventListener("click", () => setFree(!free));

  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (free || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY };
    setTour(false);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || !e.isPrimary) return;
    if (compareOn()) setCompare(false);
    const perPixel = THREE.MathUtils.degToRad(camera.fov) / window.innerHeight;
    state.yaw = clamp(state.yaw + (e.clientX - drag.x) * perPixel, -YAW_LIMIT, YAW_LIMIT);
    state.pitch = clamp(state.pitch + (e.clientY - drag.y) * perPixel, -PITCH_LIMIT, PITCH_LIMIT);
    drag = { x: e.clientX, y: e.clientY };
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("wheel", (e) => {
    if (free) return;
    e.preventDefault();
    setTour(false);
    moveBy(-e.deltaY * 0.03);
  }, { passive: false });

  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const stop = stops.find((s) => s.key === k);
    if (stop) goToStop(stop);
    else if (e.repeat) return;
    else if (k === "t") toggleTour();
    else if (k === "v" && !$("btn-compare").disabled) setCompare(!compareOn());
    else if (k === "h") setCleanView(!document.body.classList.contains("clean-view"));
    else if (k === "f") setFree(!free);
    else if (!free && (k === "w" || k === "s")) {
      setTour(false);
      state.keys.add(k);
    }
  });
  window.addEventListener("keyup", (e) => state.keys.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => state.keys.clear());

  let lastTime = performance.now();
  let shownSample = -1;
  let shownHeading = -1;
  const view = new THREE.Vector3();
  const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    if (free) {
      nav.update(dt);
      state.sample = nearestOnRoute(camera.position).sample;
      if (uMode.value === 1 && activeSplat && camera.position.distanceToSquared(depthFrom) > 1e-6) {
        depthFrom.copy(camera.position);
        activeSplat.updateVersion();
      }
    } else if (state.travel) {
      const { start, duration, from, fromLock, yaw, pitch } = state.travel;
      const u = clamp((now - start) / duration, 0, 1);
      const e = easeInOut(u);
      state.sample = THREE.MathUtils.lerp(from, state.stop.sample, e);
      state.lock = THREE.MathUtils.lerp(fromLock, 1, e);
      state.yaw = yaw * (1 - e);
      state.pitch = pitch * (1 - e);
      if (u >= 1) {
        state.travel = null;
        markStop();
      }
    } else if (state.tour) {
      state.sample = Math.min(state.sample + dt * meta.samples_per_second * TOUR_SPEED, last);
      const settle = Math.exp(-dt * 1.5);
      state.yaw *= settle;
      state.pitch *= settle;
      if (state.sample >= last) {
        setTour(false);
        goToStop(stops[stops.length - 1]);
      }
    } else if (state.keys.size) {
      moveBy(((state.keys.has("w") ? 1 : 0) - (state.keys.has("s") ? 1 : 0)) * dt * 18);
    }

    if (!free) {
      placeCamera();
      if (blend.t0 >= 0) {
        const u = reducedMotion ? 1 : clamp((now - blend.t0) / 700, 0, 1);
        const k = easeInOut(u);
        camera.position.lerpVectors(blend.position, routePos.copy(camera.position), k);
        camera.quaternion.slerpQuaternions(blend.quaternion, camera.quaternion.clone(), k);
        if (u >= 1) blend.t0 = -1;
      }
    }
    uCamPos.value.copy(camera.position);
    if (shownSample !== state.sample) {
      shownSample = state.sample;
      const pct = (state.sample / last) * 100;
      $("walk-range").value = String(pct);
      $("walk-val").textContent = `${Math.round(pct)}%`;
      const i = Math.min(Math.floor(state.sample), last - 1);
      const distance = THREE.MathUtils.lerp(walked[i], walked[i + 1], state.sample - i);
      $("stat-distance").textContent = `${feetAndMeters(distance)} of ${total}`;
      if (uMode.value === 1 && activeSplat) activeSplat.updateVersion();
    }
    camera.getWorldDirection(view);
    const heading = (Math.round(THREE.MathUtils.radToDeg(Math.atan2(view.x, -view.z))) + 360) % 360;
    if (shownHeading !== heading) {
      shownHeading = heading;
      $("compass-needle").setAttribute("transform", `rotate(${-heading} 20 20)`);
      $("compass-deg").textContent = `${CARDINALS[Math.round(heading / 45) % 8]} ${String(heading).padStart(3, "0")}°`;
    }
    const [px, py] = toPlan(camera.position);
    you.setAttribute("transform", `translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${heading})`);
    renderer.render(scene, camera);
  });
}

init().catch((err) => {
  console.error(err);
  setProgress(100, `The 3D scene did not start: ${err.message}`);
});
