// The canyon drive: a camera that follows SR-210 while the paths above it light up
import * as T from "three";

const STEP_M = 12; // one route sample per mesh cell
const RANGE_STEP_M = 50;
const DURATION_S = 80;
const BLEND_MS = 1100;
const FT = 3.28084;
const MI = 1609.344;

// Camera placement around the smoothed road, in km
const BACK_KM = 2.4;
const SIDE_KM = 0.6;
const UP_KM = 1.15;
const AHEAD_KM = 0.55;
const MIN_CLEAR_KM = 0.35;

const $ = sel => document.querySelector(sel);

function gaussian(values, sigma) {
  const reach = Math.ceil(sigma * 2.5);
  const kernel = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2));
  const last = values.length - 1;
  return values.map((_, i) => {
    let sum = 0;
    let weight = 0;
    // Continue the end slope past both ends so the smoothed line does not pull inward
    for (let k = -reach; k <= reach; k++) {
      const j = i + k;
      const w = kernel[k + reach];
      const v = j < 0 ? 2 * values[0] - values[Math.min(last, -j)]
        : j > last ? 2 * values[last] - values[Math.max(0, 2 * last - j)] : values[j];
      sum += v * w;
      weight += w;
    }
    return sum / weight;
  });
}

/**
 * view: {
 *   worldPoint, elevationM, terrainY, aspectWord, getCamera, moveCamera, setLit, reducedMotion,
 *   markerAngle, // radians from the view center down to where the marker should sit
 *   onMove, onStart, onStop
 * }
 */
export function createDrive(route, byId, view) {
  const total = route.length_m;
  const count = Math.ceil(total / STEP_M) + 1;
  const dist = Array.from({ length: count }, (_, i) => Math.min(total, i * STEP_M));
  const crossings = route.crossings.map(([id, from, to]) => ({ id, from, to, mid: (from + to) / 2 }));
  const pathCount = new Set(crossings.map(c => c.id)).size;

  // Route samples in local meters
  let seg = 0;
  const samples = dist.map(d => {
    while (seg < route.points.length - 2 && route.points[seg + 1][2] < d) seg++;
    const [ax, ay, ad] = route.points[seg];
    const [bx, by, bd] = route.points[seg + 1];
    const t = bd > ad ? T.MathUtils.clamp((d - ad) / (bd - ad), 0, 1) : 0;
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  });
  const elevFt = samples.map(([x, y]) => view.elevationM(x, y) * FT);

  let track = [];
  let active = false;
  let playing = false;
  let at = 0;
  let raf = null;
  let lastTime = 0;
  let blend = null;
  let litKey = "";

  // Camera positions and targets for every sample; rebuilt when the relief changes
  function buildTrack() {
    const ground = samples.map(([x, y]) => view.worldPoint(x, y));
    const smooth = (axis, sigma) => gaussian(ground.map(p => p[axis]), sigma);
    const x = smooth("x", 42);
    const z = smooth("z", 42);
    const y = smooth("y", 30);
    const dirX = gaussian(x.map((_, i) => x[Math.min(count - 1, i + 1)] - x[Math.max(0, i - 1)]), 45);
    const dirZ = gaussian(z.map((_, i) => z[Math.min(count - 1, i + 1)] - z[Math.max(0, i - 1)]), 45);
    const eyes = x.map((_, i) => {
      const len = Math.hypot(dirX[i], dirZ[i]) || 1;
      const dx = dirX[i] / len;
      const dz = dirZ[i] / len;
      return { dx, dz, ex: x[i] - dx * BACK_KM - dz * SIDE_KM, ez: z[i] - dz * BACK_KM + dx * SIDE_KM };
    });
    // Rise over side ridges early and gently instead of jumping at them
    const clear = eyes.map((e, i) => Math.max(y[i] + UP_KM, view.terrainY(e.ex, e.ez) + MIN_CLEAR_KM));
    const lifted = gaussian(clear.map((_, i) => Math.max(...clear.slice(Math.max(0, i - 40), i + 41))), 32);
    track = eyes.map((e, i) => ({
      ground: ground[i],
      road: new T.Vector3(x[i], y[i], z[i]),
      eye: new T.Vector3(e.ex, lifted[i], e.ez),
      target: new T.Vector3(x[i] + e.dx * AHEAD_KM + e.dz * 0.3, y[i] + 0.25, z[i] + e.dz * AHEAD_KM - e.dx * 0.3)
    }));
  }

  function sampleTrack(key, d, out) {
    const f = T.MathUtils.clamp(d / STEP_M, 0, count - 1);
    const i = Math.min(count - 2, Math.floor(f));
    return out.lerpVectors(track[i][key], track[i + 1][key], Math.min(1, f - i));
  }

  const eye = new T.Vector3();
  const target = new T.Vector3();
  const ground = new T.Vector3();
  const road = new T.Vector3();

  function currentCrossings() {
    return crossings.filter(c => at >= c.from && at <= c.to);
  }

  function updateLit() {
    const lit = new Set(crossings.filter(c => c.from <= at).map(c => c.id));
    const now = currentCrossings()[0]?.id ?? null;
    const key = `${lit.size}:${now}`;
    if (key === litKey) return lit;
    litKey = key;
    view.setLit(lit, now);
    return lit;
  }

  function updateText(lit) {
    const now = currentCrossings();
    const p = now.length ? byId.get(now[0].id) : null;
    const finished = at >= total;
    const miles = (at / MI).toFixed(1);
    $("#drive-now").classList.toggle("under", Boolean(p));
    $("#drive-name").textContent = finished ? "End of the road at Alta"
      : p ? p.name : at < crossings[0].from ? "Entering Little Cottonwood" : "Between mapped paths";
    $("#drive-detail").textContent = finished
      ? `${pathCount} mapped paths cross this road`
      : p ? `Falls ${Math.round(p.drop_ft).toLocaleString("en-US")} ft, faces ${view.aspectWord(p.aspect)}`
        : nextText();
    $("#drive-mile").textContent = `Mile ${miles} of ${(total / MI).toFixed(1)}`;
    $("#drive-count").textContent = `${lit.size} of ${pathCount} paths`;
    const i = Math.round(at / STEP_M);
    $("#drive-elev").textContent = `${(Math.round(elevFt[Math.min(count - 1, i)] / 10) * 10).toLocaleString("en-US")} ft`;
    const range = $("#drive-range");
    range.value = String(Math.round(at));
    range.setAttribute("aria-valuetext", `Mile ${miles}, ${p ? `under ${p.name}` : "between mapped paths"}`);
    const percent = `${100 * at / total}%`;
    $("#drive-head").style.left = percent;
    $("#drive-done").setAttribute("width", String(1000 * at / total));
    $("#drive-play").textContent = playing ? "Pause" : finished ? "Replay" : "Play";
  }

  function nextText() {
    const next = crossings.find(c => c.from > at);
    if (!next) return "";
    const gap = (next.from - at) / MI;
    return `Next: ${byId.get(next.id).name}${gap >= 0.1 ? ` in ${gap.toFixed(1)} mi` : ""}`;
  }

  function draw(now) {
    sampleTrack("eye", at, eye);
    sampleTrack("target", at, target);
    sampleTrack("ground", at, ground);
    sampleTrack("road", at, road);
    // Pitch the camera so the marker clears the controls at any window shape
    const down = Math.atan2(eye.y - road.y, Math.hypot(eye.x - road.x, eye.z - road.z)) - view.markerAngle();
    target.y = eye.y - Math.hypot(eye.x - target.x, eye.z - target.z) * Math.tan(T.MathUtils.clamp(down, -0.5, 1.3));
    if (blend) {
      const u = Math.min(1, (now - blend.start) / BLEND_MS);
      const e = u * u * (3 - 2 * u);
      eye.lerpVectors(blend.eye, eye, e);
      target.lerpVectors(blend.target, target, e);
      if (u >= 1) blend = null;
    }
    updateText(updateLit());
    view.moveCamera(eye, target, ground, Math.min(count - 1, Math.floor(at / STEP_M)));
  }

  function tick(now) {
    raf = null;
    if (!active) return;
    // Hidden tabs stop the clock, so never jump ahead by more than a tenth of a second
    const dt = Math.min(0.1, Math.max(0, now - lastTime) / 1000);
    lastTime = now;
    if (playing && !blend) at = Math.min(total, at + dt * total / DURATION_S);
    if (at >= total) playing = false;
    draw(now);
    if (playing || blend) raf = requestAnimationFrame(tick);
  }

  function run() {
    lastTime = performance.now();
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function startBlend() {
    if (view.reducedMotion.matches) {
      blend = null;
      return;
    }
    const from = view.getCamera();
    blend = { start: performance.now(), eye: from.eye, target: from.target };
  }

  function pause() {
    if (!active) return;
    playing = false;
    blend = null;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    updateText(updateLit());
  }

  function goTo(d) {
    at = T.MathUtils.clamp(d, 0, total);
    view.onMove();
    startBlend();
    run();
  }

  function play() {
    if (view.reducedMotion.matches) return;
    if (at >= total) at = 0;
    view.onMove();
    playing = true;
    startBlend();
    run();
  }

  function buildStrip() {
    const svg = $("#drive-strip");
    const ns = "http://www.w3.org/2000/svg";
    const lo = Math.min(...elevFt);
    const hi = Math.max(...elevFt);
    const y = ft => 42 - 34 * (ft - lo) / (hi - lo);
    const every = 8;
    const line = elevFt.filter((_, i) => i % every === 0 || i === count - 1)
      .map((ft, i, all) => `${(1000 * (i === all.length - 1 ? total : i * every * STEP_M) / total).toFixed(1)},${y(ft).toFixed(1)}`);
    const area = `M0,48 L${line.join(" L")} L1000,48 Z`;
    const add = (tag, attrs, parent) => {
      const el = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      parent.append(el);
      return el;
    };
    svg.replaceChildren();
    const defs = add("defs", {}, svg);
    add("rect", { id: "drive-done", x: 0, y: 0, width: 0, height: 48 }, add("clipPath", { id: "drive-done-clip" }, defs));
    add("path", { d: area }, add("clipPath", { id: "drive-area-clip" }, defs));
    add("path", { d: area, class: "road" }, svg);
    for (const [cls, clip] of [["ahead", "none"], ["passed", "url(#drive-done-clip)"]]) {
      const group = add("g", { class: cls, "clip-path": clip }, svg);
      const bands = add("g", { "clip-path": "url(#drive-area-clip)" }, group);
      for (const c of crossings) {
        add("rect", { x: 1000 * c.from / total, y: 0, width: Math.max(1.5, 1000 * (c.to - c.from) / total), height: 48 }, bands);
      }
    }
    // A whole number of steps past the end, so the last step always reaches Alta
    $("#drive-range").max = String(Math.ceil(total / RANGE_STEP_M) * RANGE_STEP_M);
    $("#drive-range").step = String(RANGE_STEP_M);
    $("#drive-key").textContent =
      `Pink marks road inside a mapped path: ${(route.inside_m / MI).toFixed(1)} of ${(total / MI).toFixed(1)} miles`;
  }

  buildStrip();
  $("#drive-play").onclick = () => (playing ? pause() : play());
  $("#drive-prev").onclick = () => goTo((crossings.findLast(c => c.mid < at - 30) ?? { mid: 0 }).mid);
  $("#drive-next").onclick = () => goTo((crossings.find(c => c.mid > at + 1) ?? { mid: total }).mid);
  $("#drive-range").addEventListener("input", e => {
    playing = false;
    blend = null;
    at = Math.min(total, Number(e.target.value));
    view.onMove();
    run();
  });

  return {
    samples,
    get active() { return active; },
    get playing() { return playing; },
    pause,
    start() {
      active = true;
      at = 0;
      litKey = "";
      buildTrack();
      $("#drive").hidden = false;
      $("#drive-play").hidden = view.reducedMotion.matches;
      view.onStart();
      if (view.reducedMotion.matches) run();
      else play();
    },
    stop() {
      if (!active) return;
      pause();
      active = false;
      $("#drive").hidden = true;
      view.setLit(null, null);
      view.onStop();
    },
    // The relief scale moves the road and the camera with it
    rebuild() {
      if (!active) return;
      buildTrack();
      run();
    },
    refresh() {
      if (active) run();
    }
  };
}
