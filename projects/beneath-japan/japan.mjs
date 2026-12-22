// Page logic: loads the data, runs the story, and connects the controls to the scene.
import * as T from "three";
import { loadData, X, Z, WEST_LON, EAST_LON, SOUTH_LAT, NORTH_LAT, lonAt, latAt, secs, toDate, classNames, depthColors, depthClass, shakeSteps, shakeStep, TOHOKU, fmt, mi, both, tall, miles, dateText, feet } from "./data.mjs";
import { createScene, kindTint } from "./scene.mjs";
import { buildStory } from "./story.mjs";

const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const stage = $("#stage"), canvas = $("canvas"), labelBox = $("#labels");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const small = matchMedia("(max-width: 860px)");
const DAY = 86400;
const press = (button, on) => button.setAttribute("aria-pressed", String(on));
const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let data, map, story, facts;
let chapter = -1, selected = -1, volcano = -1, playing = null, rupturePlay = null, now = 0, span = null;
const layers = { land: true, plates: true, volcanoes: true, mechanisms: false, boundaries: true, labels: true, drops: false, slip: false };
// What the card of the selected earthquake adds to the map. The choice stays on from one earthquake to the next.
const more = { shaking: false, fault: false };

// ---------------------------------------------------------------- time
// Each period has its own steps, so the slider moves by a month, six hours or a day.
const spans = {
  all: { t0: 0, t1: secs(2026), steps: 312, at: k => secs(2000, k), seconds: 38, unit: "month", ticks: [2000, 2005, 2010, 2015, 2020, 2025].map(y => [secs(y), String(y)]) },
  tohoku: { t0: secs(2011, 2, 9), t1: secs(2011, 3, 10), steps: 128, at: k => secs(2011, 2, 9) + k * DAY / 4, seconds: 26, unit: "6 hours", ticks: [[9, "9 March"], [11, "11"], [16, "16"], [21, "21"], [26, "26"], [31, "31"], [36, "5 April"]].map(([d, s]) => [secs(2011, 2, d), s]) },
  2025: { t0: secs(2025), t1: secs(2026), steps: 365, at: k => secs(2025) + k * DAY, seconds: 16, unit: "day", ticks: ["Jan", "Mar", "May", "Jul", "Sep", "Nov"].map((s, k) => [secs(2025, k * 2), s]) }
};

function setSpan(key) {
  stopPlay();
  span = spans[key];
  span.key = key;
  for (const b of all("#spans button")) press(b, b.dataset.span === key);
  const input = $("#time");
  input.max = span.steps;
  const bins = key === "2025" ? 73 : span.steps, counts = new Array(bins).fill(0);
  for (let i = 0; i < data.n; i++) {
    if (data.time[i] < span.t0 || data.time[i] >= span.t1) continue;
    counts[Math.min(bins - 1, Math.floor((data.time[i] - span.t0) / (span.t1 - span.t0) * bins))]++;
  }
  // Square root, because March 2011 has far more earthquakes than any other month.
  const top = Math.sqrt(Math.max(...counts)), w = 1000 / bins;
  const path = counts.map((c, k) => c ? "M" + (k * w + w * 0.12).toFixed(2) + " 100V" + (100 - 100 * Math.sqrt(c) / top).toFixed(2) + "H" + ((k + 1) * w - w * 0.12).toFixed(2) + "V100Z" : "").join("");
  for (const p of all(".bars path")) p.setAttribute("d", path);
  const place = t => (t - span.t0) / (span.t1 - span.t0) * 100 + "%";
  $("#ticks").replaceChildren(...span.ticks.map(([t, text]) => { const s = element("span", { textContent: text }); s.style.left = "min(" + place(t) + ", calc(100% - " + text.length * 7 + "px))"; return s; }));
  $("#big").replaceChildren(...data.large.filter(i => data.time[i] >= span.t0 && data.time[i] < span.t1).map(i => {
    const dot = element("i"), size = 5 + (data.mag[i] - 7) * 5;
    dot.style.cssText = "left:" + place(data.time[i]) + ";width:" + size + "px;height:" + size + "px";
    dot.dataset.t = data.time[i];
    return dot;
  }));
  drawEruptions();
  setTime(span.t1 - 1);
}

function setTime(t) {
  now = Math.min(t, span.t1 - 1);
  const { uT0, uT1, uMinMag, uOn } = map.uniforms;
  uT0.value = span.t0;
  uT1.value = now;
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < data.n; i++) if (data.time[i] >= span.t0 && data.time[i] <= now && data.mag[i] >= uMinMag.value) counts[depthClass(data.depth[i])]++;
  for (const [k, row] of all("#classes button").entries()) row.lastChild.textContent = fmt(counts[k]);
  const shown = counts.reduce((sum, c, k) => sum + (uOn.value[k] ? c : 0), 0);
  const label = span.key === "tohoku" ? dateText(now + 1, true) : span.key === "2025" ? dateText(now) : toDate(now - DAY).toLocaleDateString("en-GB", { timeZone: "UTC", month: "short", year: "numeric" });
  const least = uMinMag.value ? " of magnitude " + uMinMag.value + " or more" : "";
  const quakes = fmt(shown) + (shown === 1 ? " earthquake" : " earthquakes");
  $("#count").textContent = "Through " + label + ": " + quakes + least;
  $("#time").setAttribute("aria-valuetext", label + ", " + quakes);
  const part = (now + 1 - span.t0) / (span.t1 - span.t0) * 100;
  $("#track").style.setProperty("--at", part + "%");
  $("#time").value = Math.max(1, Math.round(part / 100 * span.steps));
  for (const dot of [...$("#big").children, ...$("#eruptions").children]) dot.classList.toggle("on", +dot.dataset.t <= now);
  showEruptions();
  map.redraw();
}

// ---------------------------------------------------------------- eruptions
// A volcano counts as erupting when an eruption reaches into the last step of the slider. While the years
// play, a one-day eruption would only blink, so it fades out over a second.
function showEruptions() {
  const step = (span.t1 - span.t0) / span.steps, fade = playing ? playing.rate : 0, values = [], counts = [0, 0];
  for (const v of data.volcanoes) {
    let heat = 0, vei = 0, since = 0;
    for (const e of v.eruptions) {
      if (e.from > now) continue;
      since = 1;
      const past = now - step - e.to, on = past <= 0 ? 1 : fade ? Math.max(1 - past / fade, 0) : 0;
      if (on > heat || on && on === heat && e.vei > vei) { heat = on; vei = e.vei; }
    }
    v.erupting = heat > 0.5;
    if (v.erupting) counts[0]++;
    else if (since) counts[1]++;
    values.push(heat, 44 + 24 * vei, since);
  }
  map.setEruptions(values, (now - span.t0) / (span.t1 - span.t0) * span.seconds * 1.1);
  for (const [k, count] of [...counts, data.volcanoes.length - counts[0] - counts[1]].entries()) all("#volcanokey p span")[k].textContent = count;
}
// Marks over the bars: the start of every eruption, or the whole length of those of the selected volcano.
function drawEruptions() {
  const place = t => (Math.min(Math.max(t, span.t0), span.t1) - span.t0) / (span.t1 - span.t0) * 100, one = volcano >= 0;
  const list = (one ? data.volcanoes[volcano].eruptions : data.volcanoes.flatMap(v => v.eruptions)).filter(e => e.from < span.t1 && (one ? e.to > span.t0 : e.from >= span.t0));
  $("#eruptions").classList.toggle("one", one);
  $("#eruptions").hidden = !layers.volcanoes;
  $("#eruptions").replaceChildren(...list.map(e => {
    const mark = element("i");
    mark.style.left = place(e.from) + "%";
    if (one) mark.style.width = place(e.to) - place(e.from) + "%";
    mark.dataset.t = Math.max(e.from, span.t0);
    mark.classList.toggle("on", e.from <= now);
    return mark;
  }));
}

function stopPlay() {
  waving = null;
  if (!playing) return;
  playing = null;
  map.uniforms.uGlow.value = 0;
  map.show("halo", false);
  $("#play").textContent = "Play";
  map.redraw();
}
function startPlay(from = span.t0) {
  stopPlay();
  endWave();
  if (reduced.matches) { setTime(span.t1 - 1); return; }
  playing = { last: performance.now(), rate: (span.t1 - span.t0) / span.seconds };
  map.uniforms.uGlow.value = playing.rate * 0.5;
  map.show("halo", true);
  $("#play").textContent = "Pause";
  setTime(from);
}

// ---------------------------------------------------------------- ruptures
const RUPTURE_END = 175;
function setClock(s) {
  map.clock.value = s;
  map.redraw();
  // In the chapter about the tsunami the slider belongs to the wave.
  if (story[Math.max(chapter, 0)].wave) return;
  $("#ruptureseek").value = Math.min(s, 160);
  $("#ruptureclock").textContent = Math.round(Math.min(s, 160)) + " s after the start";
}
function playRupture(then, end = RUPTURE_END, rate = 16) {
  if (reduced.matches) { setClock(RUPTURE_END); then?.(); return; }
  rupturePlay = { last: performance.now(), t: 0, then, end, rate };
  setClock(0);
}

// ---------------------------------------------------------------- the 2011 tsunami
const WAVE_END = 111, WAVE_STILL = 20, WAVE_RATE = 3; // minutes, minutes, and minutes a second
let waving = null, waveTime = 0, waveOn = false;
function setWaveClock(minutes) {
  if (span.key !== "tohoku") setSpan("tohoku");
  waveTime = Math.min(Math.max(minutes, 0), WAVE_END);
  waveOn = true;
  map.showWave(waveTime * 60 / data.tsunami.step);
  $("#ruptureseek").value = waveTime;
  $("#ruptureclock").textContent = Math.round(waveTime) + " min after the start";
  $("#ruptureseek").setAttribute("aria-valuetext", $("#ruptureclock").textContent);
  $("#buoys").style.setProperty("--at", waveTime / WAVE_END);
  setTime(data.time[data.index(TOHOKU)] + waveTime * 60);
}
// The wave has its own clock, so it goes away when the catalog runs or another period opens.
function endWave() {
  waving = null;
  waveOn = false;
  map.showWave(null);
}
async function playWave() {
  const wanted = chapter;
  stopPlay();
  if (!map.hasWave) {
    $("#ruptureclock").textContent = "Loading the wave…";
    try {
      const grid = await data.wave();
      if (!map.hasWave) map.setWave(grid);
    } catch (error) {
      console.error(error);
      if (chapter === wanted) $("#ruptureclock").textContent = "The wave did not load. Try again.";
      return;
    }
    if (chapter !== wanted) { if (!story[chapter].wave) map.showWave(null); return; }
  }
  if (reduced.matches) { setWaveClock(WAVE_STILL); return; }
  setWaveClock(0);
  waving = { last: performance.now() };
}
// Four buoys in deep water measured the real wave. Their lines share one scale with the model.
function drawBuoys() {
  const PER = 9, path = points => "M" + points.map(([t, v]) => (t / WAVE_END * 100).toFixed(2) + " " + (-v * PER).toFixed(1)).join("L");
  const line = (name, points) => '<path class="' + name + '" d="' + path(points) + '"/>';
  $("#buoys").replaceChildren(...Object.values(data.tsunami.buoys).sort((a, b) => a.km - b.km).flatMap(({ km, crest: [high, , most], seen, model }) => {
    // Before the wave can be there, a buoy records only the shaking of the seafloor.
    const start = model.findIndex(v => v > most / 4) - 15, later = seen.filter(p => p[0] >= start);
    const values = [...seen.map(p => p[1]), ...model], top = Math.max(...values) * PER + 1, low = Math.min(...values) * PER - 1;
    const plot = document.createElementNS("http://www.w3.org/2000/svg", "svg"), heights = feet(high).toFixed(1) + " / " + feet(most).toFixed(1);
    plot.setAttribute("viewBox", "0 " + -top + " 100 " + (top - low));
    plot.setAttribute("preserveAspectRatio", "none");
    plot.setAttribute("role", "img");
    plot.setAttribute("aria-label", "Highest wave " + tall(high) + " measured and " + tall(most) + " in the model");
    plot.style.height = top - low + "px";
    plot.innerHTML = line("level", [[0, 0], [WAVE_END, 0]]) + line("model", model.map((v, t) => [t, v])) + line("early", seen.filter(p => p[0] <= start)) + line("seen", later);
    return [element("p", {}, element("span", { textContent: both(km) + " out" }), element("span", { textContent: heights })), plot];
  }));
}

function tick(time) {
  if (waving) {
    if (!map.moving) setWaveClock(waveTime + Math.min(time - waving.last, 100) / 1000 * WAVE_RATE);
    waving.last = time;
    if (waveTime >= WAVE_END) waving = null;
  }
  if (rupturePlay && !map.moving) {
    rupturePlay.t += Math.min(time - rupturePlay.last, 100) / 1000 * rupturePlay.rate;
    setClock(rupturePlay.t);
    if (rupturePlay.t >= rupturePlay.end) {
      const { then } = rupturePlay;
      rupturePlay = null;
      setClock(RUPTURE_END);
      then?.();
    }
  }
  if (rupturePlay) rupturePlay.last = time;
  if (playing) {
    const t = now + Math.min(time - playing.last, 100) / 1000 * playing.rate;
    playing.last = time;
    setTime(t);
    if (t >= span.t1 - 1) stopPlay();
  }
}

// ---------------------------------------------------------------- layers and view
function setLayer(name, on) {
  layers[name] = on;
  const button = $('[data-layer="' + name + '"]');
  if (button) press(button, on);
  if (name === "land") map.fadeLand(on ? 1 : 0);
  else if (name !== "labels") map.show(name, on);
  $("#platekey").hidden = !layers.plates;
  $("#volcanokey").hidden = $("#eruptions").hidden = !layers.volcanoes;
  $("#kindkey").hidden = !layers.mechanisms;
  $("#slipkey").hidden = !layers.slip;
  map.redraw();
}

function chordMiddle() {
  const ends = map.chord(map.state.cut.az, map.state.cut.offset);
  return ends && [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2, Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1])];
}
const compass = az => {
  const a = ((az % 180) + 180) % 180;
  return a === 0 ? "North–south" : a === 90 ? "East–west" : a < 90 ? "N " + Math.round(a) + "° E" : "N " + Math.round(180 - a) + "° W";
};
let shownState = "";
function showControls() {
  const { lift, cut } = map.state, key = [lift, cut.on, cut.az, cut.offset].join();
  if (key === shownState) return;
  shownState = key;
  $("#lift").value = lift;
  $("#liftout").textContent = lift < 1 ? "In place" : both(Math.round(lift));
  const middle = cut.on && chordMiddle();
  $("#cutpos").value = cut.on ? cut.offset : 900;
  $("#cutout").textContent = middle ? (Math.abs(cut.az - 90) < 0.5 ? latAt(middle[1]).toFixed(1) + "° N" : "through " + latAt(middle[1]).toFixed(1) + "° N, " + lonAt(middle[0]).toFixed(1) + "° E") : "Off";
  $("#cutaz").value = cut.az;
  $("#azout").textContent = compass(cut.az);
  $("#turnrow").classList.toggle("off", !cut.on);
  $("#cutpos").setAttribute("aria-valuetext", $("#cutout").textContent);
  $("#cutaz").setAttribute("aria-valuetext", $("#azout").textContent);
  $("#lift").setAttribute("aria-valuetext", $("#liftout").textContent);
}
const offsetFor = (lon, lat, az) => {
  const [nx, nz] = map.cutNormal(az);
  return nx * X(lon) + nz * Z(lat);
};

function faceShot(cut, scale) {
  const ends = map.chord(cut.az, cut.offset), [nx, nz] = map.cutNormal(cut.az);
  const length = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
  return { at: [(ends[0][0] + ends[1][0]) / 2, -300 * scale, (ends[0][1] + ends[1][1]) / 2], turn: Math.atan2(nx, nz) * 180 / Math.PI, tilt: 89.3, size: 720 * scale + 60, wide: length * 1.05, fov: 1.2 };
}
// A view of the block from the side that the cut took away.
function cutShot(cut) {
  const middle = chordMiddle() || [0, 0], [nx, nz] = map.cutNormal(cut.az);
  return { at: [middle[0] * 0.8, -220, middle[1] * 0.8], turn: Math.atan2(nx, nz) * 180 / Math.PI + 22, tilt: 70, size: 1250, wide: 2100 };
}
// A fault of a few tens of miles needs a closer look than the others.
const smallFault = i => more.fault && data.mag[i] <= 8 && data.fault(i);
const closeLift = i => more.shaking && data.detail(i).shake ? (smallFault(i) ? 85 : 130) + 0.12 * data.depth[i] : 0;
// A view of one earthquake: its shaking on the lifted land above, and the earthquake and its fault below.
function closeShot(i) {
  const depth = data.depth[i], lift = closeLift(i), fault = smallFault(i), great = more.fault && data.fault(i) && !fault;
  const high = lift + depth, size = great ? 900 : Math.max(fault ? 240 : 470, high * 1.35 + (fault ? 110 : 260));
  return { at: [X(data.lon[i]), (lift - depth) / 2, Z(data.lat[i])], turn: fault ? 38 : 24, tilt: lift ? 66 : 58, size, wide: size * 1.15 };
}
// Open the lifted surface in front of the earthquake, or the sea would hide what is below.
function openFront(i) {
  const lift = closeLift(i);
  if (!lift) { map.setFront(null); return; }
  const { turn, tilt } = closeShot(i), a = turn * Math.PI / 180, ahead = Math.max(0.42 * (lift + data.depth[i]) * Math.tan(tilt * Math.PI / 180), 110);
  map.setFront({ turn, x: X(data.lon[i]) + Math.sin(a) * ahead, z: Z(data.lat[i]) + Math.cos(a) * ahead });
}
// The camera of the open chapter. A block twice as deep needs a view from farther back.
function chapterShot(scale) {
  const c = story[Math.max(chapter, 0)], { cut } = map.state;
  const shot = close ? closeShot(selected) : cut.on && !c.cut || typeof c.shot === "string" ? cutShot(cut) : c.shot, { at, size, wide } = shot;
  return scale > 1.5 ? { ...shot, at: [at[0], at[1] * 1.9 - 60, at[2]], size: size * 1.35, wide: wide * 1.1 } : shot;
}
const MAP_SHOT = { at: [0, 0, (Z(NORTH_LAT) + Z(SOUTH_LAT)) / 2], turn: 0, tilt: 0.3, size: 1980, wide: 1760, fov: 1.2 };

function setView(view, fly = true) {
  map.state.view = view;
  for (const b of all("#views button")) press(b, b.dataset.view === view);
  if (!fly) { map.applyCut(); return; }
  if (view !== "3d") { layers.land = true; press($('[data-layer="land"]'), true); }
  if (view === "map") map.go(MAP_SHOT, { lift: 0, land: 1 });
  if (view === "section") {
    const cut = map.state.cut.on ? map.state.cut : { on: true, az: 108, offset: offsetFor(data.lon[data.index(TOHOKU)], data.lat[data.index(TOHOKU)], 108) };
    map.go(faceShot(cut, map.state.scale), { lift: 0, land: 1, cut });
  }
  if (view === "3d") {
    map.go(chapterShot(map.state.scale), { lift: close ? closeLift(selected) : map.state.cut.on ? 0 : story[Math.max(chapter, 0)].lift, land: layers.land ? 1 : 0 });
  }
  map.applyCut();
}

// ---------------------------------------------------------------- chapters
function openChapter(k, instant) {
  chapter = (k + story.length) % story.length;
  const c = story[chapter];
  $("#chapter h2").textContent = c.title;
  $("#chapter p").textContent = c.text;
  for (const [i, dot] of all("#dots button").entries()) { if (i === chapter) dot.setAttribute("aria-current", "step"); else dot.removeAttribute("aria-current"); }
  if (!instant || location.hash) history.replaceState(null, "", chapter ? "#" + c.key : location.pathname);
  rupturePlay = null;
  endWave();
  setSpan(c.span || "all");
  setMinMag(c.minMag || 0);
  for (const name of ["plates", "volcanoes", "boundaries"]) setLayer(name, c.layers[name] !== false);
  const land = c.layers.land !== false;
  layers.land = land;
  press($('[data-layer="land"]'), land);
  for (const name of ["drops", "mechanisms"]) setLayer(name, Boolean(c.layers[name]));
  $("#rupture").hidden = !c.rupture && !c.wave;
  $("#wavekey").hidden = !c.wave;
  $("#ruptureplay").textContent = c.wave ? "Replay the wave" : "Replay the rupture";
  const seek = $("#ruptureseek");
  seek.max = c.wave ? WAVE_END : 160;
  seek.step = c.wave ? 0.5 : 1;
  seek.setAttribute("aria-label", c.wave ? "Minutes after the earthquake began" : "Seconds after the rupture began");
  seek.removeAttribute("aria-valuetext");
  more.shaking = Boolean(c.more?.includes("shaking"));
  more.fault = Boolean(c.rupture || c.more?.includes("fault"));
  select(c.select, true);
  const cut = c.cut ? { on: true, az: c.cut.az, offset: offsetFor(c.cut.lon, c.cut.lat, c.cut.az) } : { on: false };
  map.state.view = c.shot === "face" ? "section" : "3d";
  for (const b of all("#views button")) press(b, b.dataset.view === map.state.view);
  const shot = c.shot === "face" ? faceShot(cut, 1) : c.shot === "close" ? closeShot(c.select) : c.shot;
  press($("#depthscale"), false);
  (instant ? map.jump : map.go)(shot, { lift: c.shot === "close" ? closeLift(c.select) : c.lift, land: land ? 1 : 0, scale: 1, cut });
  if (c.rupture) {
    if (instant && !c.play) setClock(RUPTURE_END);
    // First the rupture, then the month that followed it.
    else { setTime(data.time[data.index(TOHOKU)]); playRupture(() => startPlay(data.time[data.index(TOHOKU)])); }
  }
  if (c.wave) playWave();
  if (c.erupt && !reduced.matches) startPlay();
}

// ---------------------------------------------------------------- selected earthquake or volcano
// The card holds one or the other. The arrows step through whichever kind is on it.
const onVolcanoes = () => volcano >= 0 || selected < 0 && Boolean(story[Math.max(chapter, 0)].erupt);
const position = (lat, lon) => element("span", { textContent: lat.toFixed(2) + "° N, " + lon.toFixed(2) + "° E" });
function setCard() {
  const kind = onVolcanoes() ? "volcano that erupted since 2000" : "large earthquake";
  $("#prev").setAttribute("aria-label", "Previous " + kind);
  $("#next").setAttribute("aria-label", "Next " + kind);
  $("#volcanolist").value = volcano < 0 ? "" : volcano;
  $("#legend").classList.toggle("volcanic", onVolcanoes());
  drawEruptions();
  map.redraw();
}
function select(i, quiet) {
  selected = i;
  volcano = -1;
  if (i < 0) map.setStem(null);
  else map.setStem(data.lon[i], data.lat[i], data.depth[i]);
  if (i < 0) {
    $("#name").textContent = onVolcanoes() ? "Select a volcano" : "Select an earthquake or a volcano";
    $("#when").textContent = "";
    $("#facts").textContent = onVolcanoes()
      ? "Click a cone, or step through the " + active().length + " that erupted from 2000 through 2025."
      : "Click a ball or a cone, or step through the " + data.large.length + " earthquakes of magnitude 7 or more.";
    $("#source").hidden = $("#beach").hidden = $("#felt").hidden = $("#closer").hidden = true;
  } else {
    $("#when").replaceChildren(dateText(data.time[i], true) + " · ", element("span", { textContent: japanTime(data.time[i]) }));
    $("#name").textContent = data.name(i);
    $("#facts").replaceChildren(...placeText(i) ? [placeText(i), element("br")] : [], data.magLabel(i) + " · " + both(Math.round(data.depth[i])) + " deep · ", position(data.lat[i], data.lon[i]));
    $("#source").hidden = false;
    $("#source").href = "https://earthquake.usgs.gov/earthquakes/eventpage/" + data.ids[i];
    $("#source").textContent = "USGS event page";
    describe(i);
    // Move the cut if it hides the earthquake.
    if (!quiet && !(more.shaking || more.fault) && map.hidden(X(data.lon[i]), Z(data.lat[i]))) {
      const { az } = map.state.cut;
      map.go(null, { cut: { offset: offsetFor(data.lon[i], data.lat[i], az) + 15 } }, 700);
    }
  }
  setCard();
  showMore(!quiet);
}
// The hour in Japan, with the date where it is another day there.
function japanTime(t) {
  const there = toDate(t + 9 * 3600), hour = there.toISOString().slice(11, 16);
  return hour + (there.getUTCDate() === toDate(t).getUTCDate() ? "" : " on " + there.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" })) + " in Japan";
}
// The place in the USGS catalog, with miles first. Far from any town the catalog names only a region, and
// a few famous earthquakes have no place at all.
function placeText(i, short) {
  const { name, km, way } = data.place(i), text = way ? (short ? mi(km) : both(km)) + " " + way + " of " + name : name.slice(0, 1).toUpperCase() + name.slice(1);
  return short ? text.replace(/, Japan$/, "") : text;
}

// Volcanoes with a dated eruption in the period of the map, from north to south.
const active = () => data.volcanoes.filter(v => v.eruptions.length).sort((a, b) => b.lat - a.lat);
const plateOf = arc => ["Ryukyu", "Nankai"].includes(arc) ? "Philippine Sea" : "Pacific";
const yearText = y => y < 0 ? -y + " BCE" : y < 1000 ? y + " CE" : String(y);
const dayText = ([y, m, d], year = true) => (d ? d + " " : "") + (m ? new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString("en-GB", { timeZone: "UTC", month: "short" }) + (year ? " " : "") : "") + (year ? yearText(y) : "");
function lastEruption({ last }) {
  if (!last) return "";
  const { going, exact } = last;
  // Both dates get the precision of the less certain one.
  const [from, to] = [last.from, last.to].map(d => last.to[0] && !(last.from[2] && last.to[2]) ? [d[0], d[1], 0] : d);
  if (going) return "Erupting since " + dayText(from);
  if (!exact) return "Last eruption about " + yearText(from[0]);
  return "Last eruption " + (!to[0] || String(from) === String(to) ? dayText(from) : dayText(from, from[0] !== to[0]) + " to " + dayText(to));
}
// VEI is the volcanic explosivity index, from 0 to 8. Many old eruptions have none.
function strongest({ top, known }) {
  if (!top) return "";
  const [vei, year, exact, ties] = top;
  if (known === 1) return " It was VEI " + vei + " of 8.";
  return " The strongest " + (ties > 1 ? "were" : "was") + " VEI " + vei + " of 8, " + (ties > 1 ? "the latest " : "") + (exact ? "in " : "about ") + yearText(year) + ".";
}
function selectVolcano(k, quiet) {
  if (selected >= 0) select(-1, quiet);
  volcano = k;
  const v = data.volcanoes[k], text = [];
  $("#when").textContent = v.type + ", " + (v.arc.includes("Province") ? v.country.replace("-", " and ") : v.arc + " arc");
  $("#name").textContent = v.full;
  $("#facts").replaceChildren(...v.elevation === null ? [] : [v.elevation < 0 ? "Top " + tall(-v.elevation) + " below sea level · " : tall(v.elevation) + " high · "], position(v.lat, v.lon));
  if (v.last) {
    text.push(lastEruption(v) + (v.last.area ? " (" + v.last.area + ")" : "") + (v.last.going ? ". It was still going on " + dayText(v.last.to) + ", the latest date on the list." : "."));
    text.push("The Smithsonian lists " + (v.known === 1 ? "one confirmed eruption" : fmt(v.known) + " confirmed eruptions") + " in the last 11,700 years." + strongest(v));
  } else text.push("The Smithsonian lists no confirmed eruption in the last 11,700 years" + (v.evidence === "dated" ? ", but it files this one under dated eruptions." : ". It rates the evidence of activity as " + v.evidence + "."));
  if (v.slab) text.push("The top of the " + plateOf(v.arc) + " plate is about " + both(v.slab) + " below.");
  $("#felt").textContent = text.join(" ");
  $("#felt").hidden = false;
  $("#beach").hidden = $("#closer").hidden = true;
  $("#source").hidden = false;
  $("#source").href = "https://volcano.si.edu/volcano.cfm?vn=" + v.id;
  $("#source").textContent = "Smithsonian page";
  map.setStem(v.slab ? v.lon : null, v.lat, v.slab);
  if (!layers.volcanoes) setLayer("volcanoes", true);
  setCard();
  if (quiet || map.state.view === "map") return;
  // Fly to it, and close the cut if the cut took it away.
  const { lift } = map.state, reach = lift ? lift + (v.slab || 0) : 0;
  if (map.state.view !== "3d") { map.state.view = "3d"; for (const b of all("#views button")) press(b, b.dataset.view === "3d"); }
  touched = true;
  map.go({ at: [X(v.lon), lift ? (lift - (v.slab || 0)) / 2 + reach * 0.09 : 30, Z(v.lat)], turn: 24, tilt: lift ? 70 : 58, size: Math.max(420, reach * 1.6), wide: 520 }, map.hidden(X(v.lon), Z(v.lat)) ? { cut: { on: false } } : {}, 1300);
}

// ---------------------------------------------------------------- shaking and slip of one earthquake
let close = false;
// Two figures are all that an estimate of people can bear.
const people = v => {
  const step = 10 ** Math.max(Math.floor(Math.log10(v)) - 1, 0), n = Math.round(v / step) * step;
  return n >= 1e6 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace(".0", "") + " million" : fmt(n);
};
// How far above or below the nearest modeled plate top an earthquake began, straight up or down.
function plateNote(i) {
  const tops = [["kur", "Pacific"], ["izu", "Pacific"], ["ryu", "Philippine Sea"]].map(([key, name]) => [data.slabDepth(key, data.lon[i], data.lat[i]), name]).filter(p => p[0] !== null);
  if (!tops.length) return "";
  const [top, name] = tops.reduce((a, b) => Math.abs(b[0] - data.depth[i]) < Math.abs(a[0] - data.depth[i]) ? b : a), gap = Math.round((data.depth[i] - top) / 5) * 5;
  return "It began " + (Math.abs(gap) < 10 ? "close to" : "about " + both(Math.abs(gap)) + (gap > 0 ? " below" : " above")) + " the top of the " + name + " plate in Slab2.";
}
const kindText = ["Reverse fault: one side was pushed up over the other.", "Normal fault: the two sides pulled apart.", "Strike-slip fault: the two sides slid past each other.", "Mixed fault type."];
// The usual beach ball: the lower half of the ball seen from above, with equal areas and north up.
function drawBeach(i) {
  const m = data.mechanisms.find(m => m[0] === i);
  $("#beach").hidden = !m;
  if (!m) return "";
  const plot = $("#beach"), size = plot.width, image = new ImageData(size, size), [, kind, xx, yy, zz, xy, yz, xz] = m;
  const [tint, pale] = [kindTint[kind], "#eceee8"].map(c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)));
  const sign = (px, py) => {
    const s = Math.sqrt(2 - px * px - py * py), x = px * s, y = px * px + py * py - 1, z = py * s;
    return xx * x * x + yy * y * y + zz * z * z + 2 * (xy * x * y + yz * y * z + xz * x * z);
  };
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const px = (col + 0.5) / size * 2 - 1, py = (row + 0.5) / size * 2 - 1, r = Math.hypot(px, py), at = (row * size + col) * 4;
    if (r >= 1) continue;
    const color = sign(px, py) > 0 ? tint : pale, rim = r > 0.93 ? 0.35 : 1;
    image.data.set([...color.map(c => c * rim), Math.min((1 - r) * size / 2, 1) * 255], at);
  }
  plot.getContext("2d").putImageData(image, 0, 0);
  return kindText[kind];
}
function describe(i) {
  const d = data.detail(i), fault = data.fault(i), text = [drawBeach(i)], level = Math.round(data.depth[i] * 100) / 100, large = data.mag[i] >= 5.95;
  // A small earthquake at one of these depths most likely has a default depth, so its distance to a plate means nothing.
  if (!large && [10, 33, 35].includes(level)) text.push("Its depth is exactly " + both(level) + ", a common default for when the recordings cannot settle one.");
  else text.push(plateNote(i));
  if (large && data.depthAssigned(i)) text.push("An analyst assigned the depth.");
  if (d.mmi) text.push("Strongest shaking on land: " + shakeName(d.mmi) + ".");
  if (d.people) {
    const above = k => d.people.slice(k - 1).reduce((a, b) => a + b, 0), k = [6, 5, 4].find(level => above(level) > 0);
    if (k) text.push("USGS estimates that about " + people(above(k)) + " people were in shaking of " + shakeStep(k)[1] + " or more.");
  }
  if (fault && Math.abs(fault.start[2] - data.depth[i]) >= 8) text.push("The fault model starts " + (fault.start[2] > data.depth[i] ? "deeper" : "shallower") + " than the catalog, at " + both(Math.round(fault.start[2])) + ".");
  $("#felt").textContent = text.filter(Boolean).join(" ");
  $("#felt").hidden = !$("#felt").textContent;
  $('[data-more="shaking"]').hidden = !d.shake;
  $('[data-more="fault"]').hidden = !fault;
  $("#closer").hidden = !d.shake && !fault;
}
const shakeName = mmi => mmi < 3.5 ? (mmi < 1.5 ? "I, not felt" : "II to III, weak") : shakeStep(mmi)[1] + ", " + shakeStep(mmi)[2];

// Bring the map in line with the card: shaking on the land, slip on the fault, others in the dark.
function showMore(fly) {
  const c = story[Math.max(chapter, 0)], tohoku = data.index(TOHOKU), some = selected >= 0;
  const shake = some && more.shaking && Boolean(data.detail(selected).shake), fault = some && more.fault ? data.fault(selected) : null;
  for (const b of all("[data-more]")) press(b, more[b.dataset.more]);
  // The Tohoku chapter keeps its own fault on the map while its aftershocks are looked at.
  const shown = fault || (c.rupture && more.fault ? data.fault(tohoku) : null);
  if (shown) {
    map.setFault(shown.patches);
    $("#slipmax").textContent = tall(shown.slip);
  }
  setLayer("slip", Boolean(shown));
  const was = close;
  close = (shake || Boolean(fault)) && !(c.rupture && selected === tohoku && !shake);
  // At full size the 2011 ball would hide the place where the slip starts.
  map.setGlass(shown && c.rupture && !close ? tohoku : -1);
  // The wave belongs to one earthquake.
  if (waveOn) {
    if (!some || selected === tohoku) setWaveClock(waveTime);
    else { waving = null; map.showWave(null); }
  }
  $("#shakekey").hidden = !shake;
  const wanted = selected;
  if (!shake) map.setShaking(null);
  else data.shaking(wanted).then(grid => { if (selected === wanted && more.shaking) map.setShaking(grid); }).catch(error => {
    console.error(error);
    if (selected === wanted) $("#felt").textContent = "The shaking map did not load. Check the connection and press Shaking again.";
  });
  map.focus(close ? selected : -1, Boolean(fault), Boolean(fault && smallFault(selected)));
  if (close) openFront(selected);
  else map.setFront(null);
  if (!fly || !close && !was) return;
  touched = false;
  if (map.state.view !== "3d") { map.state.view = "3d"; for (const b of all("#views button")) press(b, b.dataset.view === "3d"); }
  if (close) {
    const land = shake || !fault;
    layers.land = land;
    press($('[data-layer="land"]'), land);
    if (data.time[selected] > now || data.time[selected] < span.t0) { stopPlay(); if (data.time[selected] < span.t0 || data.time[selected] >= span.t1) setSpan("all"); else setTime(span.t1 - 1); }
    map.go(closeShot(selected), { lift: closeLift(selected), land: land ? 1 : 0, scale: 1, cut: { on: false } }, 1500);
    press($("#depthscale"), false);
    if (fault) playRupture(null, fault.ends + 6, Math.max(fault.ends / 4, 5));
  } else {
    layers.land = c.layers.land !== false;
    press($('[data-layer="land"]'), layers.land);
    map.go(chapterShot(1), { lift: c.lift || 0, land: layers.land ? 1 : 0 });
  }
}
const visible = i => data.time[i] >= span.t0 && data.time[i] <= now && data.mag[i] >= map.uniforms.uMinMag.value && map.uniforms.uOn.value[depthClass(data.depth[i])] && !map.hidden(X(data.lon[i]), Z(data.lat[i]));
function pick(x, y, reach) {
  let best = -1, score = reach;
  if (map.underWave) return best;
  const pixel = 1 / (2 * Math.tan(map.camera.fov * Math.PI / 360)) * stage.clientHeight;
  for (let i = 0; i < data.n; i++) {
    if (!visible(i)) continue;
    const px = X(data.lon[i]), py = map.height(data.lon[i], data.lat[i], data.depth[i]), pz = Z(data.lat[i]), p = map.screen(px, py, pz);
    if (p[2] > 1) continue;
    const far = Math.hypot(map.camera.position.x - px, map.camera.position.y - py, map.camera.position.z - pz);
    const radius = 3.2 * 10 ** (0.235 * (data.mag[i] - 4.5)) * pixel / far;
    const s = Math.hypot(p[0] - x, p[1] - y) - radius * 0.8;
    if (s < score) { score = s; best = i; }
  }
  return best;
}
// The cone under the pointer. A cone is drawn on top of the land, so it wins over an earthquake below it.
function pickVolcano(x, y, reach) {
  const { view, lift } = map.state;
  if (!layers.volcanoes || map.camera.position.y < lift) return -1;
  let best = -1, score = reach;
  for (const [k, v] of data.volcanoes.entries()) {
    const past = view === "section" ? -distanceToCut(v.lon, v.lat) : 0;
    if (map.hidden(X(v.lon), Z(v.lat)) || past > map.uniforms.uSlice.value) continue;
    const [a, b] = map.cone(v).map(p => map.screen(...p));
    if (a[2] > 1) continue;
    // Distance to the line from the foot to the top, less half the width of the cone there.
    const dx = b[0] - a[0], dy = b[1] - a[1], long = Math.hypot(dx, dy) || 1, t = Math.min(Math.max(((x - a[0]) * dx + (y - a[1]) * dy) / long ** 2, 0), 1);
    const s = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) - Math.max(long * (0.55 - 0.4 * t), 2);
    if (s < score) { score = s; best = k; }
  }
  return best;
}
// What is under the pointer: ["volcano" or "quake", its number], or null.
function find(x, y, reach) {
  const v = pickVolcano(x, y, Math.min(reach, 8));
  if (v >= 0) return ["volcano", v];
  const i = pick(x, y, reach);
  return i < 0 ? null : ["quake", i];
}
function browse(dir) {
  if (onVolcanoes()) {
    const list = active(), at = list.indexOf(data.volcanoes[volcano]);
    selectVolcano(data.volcanoes.indexOf(list[at < 0 ? (dir > 0 ? 0 : list.length - 1) : (at + dir + list.length) % list.length]));
    return;
  }
  const list = data.large.filter(i => data.time[i] >= span.t0 && data.time[i] < span.t1);
  if (!list.length) return;
  // With none of them selected, start at the largest.
  const at = list.indexOf(selected);
  const i = at < 0 ? list.reduce((a, b) => data.mag[b] > data.mag[a] ? b : a) : list[(at + dir + list.length) % list.length];
  if (data.time[i] > now) { stopPlay(); setTime(span.t1 - 1); }
  select(i);
}
function setMinMag(value) {
  map.uniforms.uMinMag.value = value;
  for (const b of all("#minmag button")) press(b, +b.dataset.min === value);
  if (span) setTime(now);
}

// ---------------------------------------------------------------- labels
const places = [
  ["Sea of Japan", "sea", 134.6, 40.3], ["Pacific Ocean", "sea", 145.2, 34.2], ["Philippine Sea", "sea", 135.2, 30.2],
  ["Japan Trench", "feature", 144.3, 38.9], ["Kuril Trench", "feature", 146.0, 42.4], ["Izu–Bonin Trench", "feature", 142.6, 31.2], ["Nankai Trough", "feature", 135.4, 32.6],
  ["Tokyo", "city", 139.69, 35.69], ["Sendai", "city", 140.87, 38.27], ["Sapporo", "city", 141.35, 43.06], ["Osaka", "city", 135.5, 34.69],
  ["Fukuoka", "city", 130.4, 33.59], ["Vladivostok", "city", 131.89, 43.12], ["Busan", "city", 129.08, 35.18]
];
const plateNames = [["Pacific plate", "kur", 135.6, 41.4, ["kur"]], ["Pacific plate", "izu", 138.0, 31.0, ["izu"]], ["Philippine Sea plate", "ryu", 132.6, 33.6, ["ryu"]]];

function drawLabels() {
  // Under the wave no earthquakes show, so their part of the key makes room for the buoys.
  $("#legend").classList.toggle("sea", map.underWave);
  const w = stage.clientWidth, h = stage.clientHeight, { inset, state } = map, view = state.view, out = [], boxes = [];
  const narrow = w < 700;
  const fits = (x, y, text, align, kind) => {
    const axis = kind === "axis", bw = text.length * (narrow || axis ? 6.2 : kind === "sea" ? 8.6 : 7) + 8, bh = axis ? 7 : 9, left = align === "left" ? x : align === "right" ? x - bw : x - bw / 2, box = [left, y - bh, left + bw, y + bh];
    if (box[0] < inset.left + 4 || box[2] > w - inset.right - 4 || box[1] < inset.top || box[3] > h - inset.bottom) return false;
    if (boxes.some(o => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) return false;
    boxes.push(box);
    return true;
  };
  const put = (kind, text, x, y, align = "") => { if (fits(x, y, text, align, kind)) out.push([kind + (align ? " " + align : ""), text, x, y]); };
  const spot = (lon, lat, depth) => map.screen(X(lon), map.height(lon, lat, depth), Z(lat));
  const above = map.camera.position.y > state.lift;

  const pin = $("#pin"), chosen = data.volcanoes[volcano];
  pin.hidden = chosen ? !layers.volcanoes || !above || map.hidden(X(chosen.lon), Z(chosen.lat)) : selected < 0 || !visible(selected);
  if (!pin.hidden) {
    const [foot, top] = chosen ? map.cone(chosen).map(q => map.screen(...q)) : [];
    const p = chosen ? [(foot[0] + top[0]) / 2, (foot[1] + top[1]) / 2] : spot(data.lon[selected], data.lat[selected], data.depth[selected]);
    pin.style.transform = "translate(" + p[0] + "px," + p[1] + "px)";
    const flip = p[0] > w - inset.right - 185;
    pin.classList.toggle("flip", flip);
    pin.firstChild.textContent = chosen ? chosen.name : "M " + data.mag[selected].toFixed(1) + " · " + both(Math.round(data.depth[selected]));
    boxes.push(flip ? [p[0] - 175, p[1] - 36, p[0] + 16, p[1] + 16] : [p[0] - 16, p[1] - 36, p[0] + 175, p[1] + 16]);
  }

  if (!narrow) boxes.push([w - inset.right - 72, h - inset.bottom - 88, w - inset.right, h - inset.bottom]);
  const ends = state.cut.on && map.chord(state.cut.az, state.cut.offset), cutting = ends && view !== "map";
  const middle = cutting && [(ends[0][0] + ends[1][0]) / 2, 46, (ends[0][1] + ends[1][1]) / 2], held = middle && !narrow && view !== "section" && map.screen(...middle);
  if (held) boxes.push([held[0] - 20, held[1] - 20, held[0] + 20, held[1] + 20]);
  if (view !== "map") {
    // Depth scale on the outline of the block: outside its right or left edge, or just inside one of
    // them where the panels leave no room. When two show about as many, the earlier one wins.
    // On a cut only the ends of the face count, because the face hides the corners behind it.
    const corners = cutting ? [...ends] : [[WEST_LON, NORTH_LAT], [EAST_LON, NORTH_LAT], [EAST_LON, SOUTH_LAT], [WEST_LON, SOUTH_LAT]].map(([lo, la]) => [X(lo), Z(la)]);
    const edge = corners.map(p => [map.screen(p[0], -300 * state.scale, p[1])[0], p]).sort((a, b) => b[0] - a[0]);
    const [right, left] = [edge[0][1], edge.at(-1)[1]].map(([x, z]) => [100, 200, 300, 400, 500, 600].filter(d => !map.covered(x, -d * state.scale, z)).map(d => [d, ...map.screen(x, -d * state.scale, z)]));
    // The numbers beside the edge, which side of it they start from, and how far they sit from it.
    const places = [[right, "left", 6, 0], [left, "right", -6, 0], [right, "right", -6, -8], [left, "left", 6, -8]].slice(narrow || view === "section" ? 2 : 0);
    // Count what fits there, then take those boxes out again.
    const shown = ([rows, align, dx, dy]) => {
      const before = boxes.length, count = rows.filter(([d, x, y]) => fits(x + dx, y + dy, both(d), align, "axis")).length;
      boxes.length = before;
      return count;
    };
    const scores = places.map((place, k) => shown(place) - k / 2), [rows, align, dx, dy] = places[scores.indexOf(Math.max(...scores))];
    for (const [d, x, y] of rows) put("axis", both(d), x + dx, y + dy, align);
  }
  if (cutting && view === "section") {
    const length = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]);
    const [a, b] = [map.screen(ends[0][0], 60, ends[0][1]), map.screen(ends[1][0], 60, ends[1][1])];
    const lean = Math.round(state.cut.az), [west, east] = lean < 45 || lean > 135 ? ["South", "North"] : ["West", "East"];
    const flipped = lean > 135;
    put("end", flipped ? east : west, a[0], a[1] - 14, "left");
    put("end", flipped ? west : east, b[0], b[1] - 14, "right");
    for (let km = 0; km <= length; km += 200) {
      const p = map.screen(ends[0][0] + (ends[1][0] - ends[0][0]) * km / length, -660 * state.scale, ends[0][1] + (ends[1][1] - ends[0][1]) * km / length);
      put("axis", fmt(Math.round(miles(km))) + (km ? "" : " mi"), p[0], p[1] + 12);
      put("axis dim", fmt(km) + (km ? "" : " km"), p[0], p[1] + 27);
    }
  }
  if (layers.labels && layers.volcanoes && above) for (const v of data.volcanoes) {
    if (!v.erupting || v === chosen || map.hidden(X(v.lon), Z(v.lat)) || view === "section" && -distanceToCut(v.lon, v.lat) > map.uniforms.uSlice.value) continue;
    const p = map.screen(...map.cone(v)[0]);
    put("volcano", v.name, p[0], p[1] + 12);
  }
  if (layers.labels) {
    if (above || !layers.land) for (const [text, kind, lo, la] of places) {
      if (!layers.land && kind === "sea") continue;
      if (view === "section" && kind !== "city" || map.hidden(X(lo), Z(la)) || layers.land && map.sheetHidden(X(lo), Z(la))) continue;
      if (view === "section" && Math.abs(map.uniforms ? distanceToCut(lo, la) : 0) > 120) continue;
      const p = spot(lo, la, null);
      if (kind === "city") put(kind, text, p[0] + 8, p[1] - (view === "section" ? 14 : 0), "left");
      else put(kind, text, p[0], p[1]);
    }
    if (layers.plates && view !== "map") for (const [text, key, lo, la] of plateNames) {
      let at = null;
      if (cutting) {
        // On a cut, name the plate where the face crosses it.
        let best = null;
        for (let k = 0; k <= 160; k++) {
          const x = ends[0][0] + (ends[1][0] - ends[0][0]) * k / 160, z = ends[0][1] + (ends[1][1] - ends[0][1]) * k / 160, d = data.slabDepth(key, lonAt(x), latAt(z)), wanted = key === "ryu" ? 60 : 250;
          if (d !== null && (!best || Math.abs(d - wanted) < Math.abs(best[2] - wanted))) best = [x, z, d];
        }
        if (best && best[2] > 30) at = map.screen(best[0], map.height(lonAt(best[0]), latAt(best[1]), best[2] + (key === "ryu" ? 30 : 60)), best[1]);
      } else {
        const d = data.slabDepth(key, lo, la);
        if (d !== null && !map.covered(X(lo), -d, Z(la))) at = spot(lo, la, d);
      }
      if (at) put("plate " + key, text, at[0], at[1]);
    }
  }
  while (labelBox.children.length < out.length) labelBox.append(document.createElement("span"));
  for (const [k, node] of [...labelBox.children].entries()) {
    const l = out[k];
    node.hidden = !l;
    if (!l) continue;
    if (node.className !== l[0]) node.className = l[0];
    if (node.textContent !== l[1]) node.textContent = l[1];
    node.style.left = l[2].toFixed(1) + "px";
    node.style.top = l[3].toFixed(1) + "px";
  }

  // Compass, scale bar and the handle on the cut.
  const v = map.camera.position, to = map.nav.controls.target;
  $("#compass svg").style.transform = "rotate(" + Math.atan2(v.x - to.x, v.z - to.z) + "rad)";
  const bar = $("#scalebar"), measured = map.camera.fov < 3;
  bar.hidden = !measured;
  if (measured) {
    const perKm = h / (2 * v.distanceTo(to) * Math.tan(map.camera.fov * Math.PI / 360));
    // Miles on top and kilometers below, each a round number.
    const round = [500, 200, 100, 50, 20, 10, 5], km = round.find(d => d * perKm < 170) || 5, mile = round.find(d => d * 1.609344 * perKm < 170) || 5;
    const [top, low] = bar.children;
    top.style.width = mile * 1.609344 * perKm + "px";
    top.firstChild.textContent = mile + " mi";
    low.style.width = km * perKm + "px";
    low.firstChild.textContent = km + " km";
  }
  const grip = $("#grip");
  grip.hidden = !held;
  if (held) {
    const [nx, nz] = map.cutNormal(state.cut.az), p = held, r = map.screen(middle[0] + nx * 100, 46, middle[2] + nz * 100);
    grip.style.transform = "translate(" + p[0] + "px," + p[1] + "px)";
    grip.hidden = Math.hypot(r[0] - p[0], r[1] - p[1]) < 4 || p[0] < inset.left || p[0] > w - inset.right;
    grip.way = [(r[0] - p[0]) / 100, (r[1] - p[1]) / 100];
  }
  showControls();
}
const distanceToCut = (lo, la) => {
  const { cut } = map.state, [nx, nz] = map.cutNormal(cut.az);
  return nx * X(lo) + nz * Z(la) - cut.offset;
};

// ---------------------------------------------------------------- layout
// The panels cover parts of the canvas. The camera centers the block in what is left.
function measure() {
  const wide = !small.matches;
  Object.assign(map.inset, wide
    ? { left: $("#story").offsetWidth, right: $("#panel").offsetWidth, top: 52, bottom: $("#timeline").offsetHeight }
    : { left: 0, right: 0, top: 0, bottom: 0 });
  if (map.goal && !map.moving && !touched) restoreShot();
  map.redraw();
}
let touched = false;
function restoreShot() {
  const { view, cut, scale } = map.state;
  map.jump(view === "map" ? MAP_SHOT : view === "section" ? faceShot(cut, scale) : chapterShot(scale), {});
}

// ---------------------------------------------------------------- start
function fillLegend() {
  $("#classes").replaceChildren(...classNames.map((name, k) => {
    const dot = element("i"), button = element("button", { type: "button" }, dot, element("span", { textContent: name }), element("span"));
    dot.style.backgroundColor = depthColors[k];
    press(button, true);
    button.onclick = () => {
      const on = map.uniforms.uOn.value;
      on[k] = on[k] ? 0 : 1;
      press(button, Boolean(on[k]));
      setTime(now);
    };
    return button;
  }));
  // The balls grow 1.7 times for each step of one in magnitude. The key keeps the same ratios.
  $("#sizes").append(...[4.5, 6, 7, 8, 9.1].map(m => {
    const dot = element("i"), size = 2.4 * 10 ** (0.235 * (m - 4.5));
    dot.style.width = dot.style.height = size + "px";
    return element("span", {}, dot, String(m));
  }));
  $("#kindkey").replaceChildren(...["Reverse: squeezed together", "Normal: pulled apart", "Strike-slip: slid past", "Mixed"].map((text, k) => {
    const dot = element("i");
    dot.style.setProperty("--tint", kindTint[k]);
    return element("p", {}, dot, text, element("span", { textContent: facts.kinds[k] }));
  }));
  const option = v => element("option", { value: data.volcanoes.indexOf(v), textContent: v.full }), byName = (a, b) => a.full.localeCompare(b.full);
  const recent = active().sort(byName), others = data.volcanoes.filter(v => !v.eruptions.length).sort(byName);
  $("#volcanolist").append(element("optgroup", { label: "Erupted 2000–2025" }, ...recent.map(option)), element("optgroup", { label: "Others" }, ...others.map(option)));
  drawBuoys();
  $("#shakekey div").replaceChildren(...shakeSteps.map(([, roman, word, tint]) => {
    const step = element("span", { title: roman + ", " + word }, element("i"), roman);
    step.firstChild.style.background = tint;
    return step;
  }));
}

function connect() {
  canvas.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "]") browse(1);
    if (e.key === "[") browse(-1);
    if (["+", "=", "-", "_"].includes(e.key)) {
      e.preventDefault();
      const to = map.nav.controls.target, factor = e.key === "-" || e.key === "_" ? 1.18 : 1 / 1.18;
      map.nav.flyTo(to.clone(), map.camera.position.clone().sub(to).multiplyScalar(factor).add(to), 220);
    }
  });
  let down = null, pointer = null;
  canvas.addEventListener("pointerdown", e => { down = [e.offsetX, e.offsetY]; $("#tip").hidden = true; });
  canvas.addEventListener("pointerup", e => {
    if (down && Math.hypot(e.offsetX - down[0], e.offsetY - down[1]) < 5) {
      const hit = find(e.offsetX, e.offsetY, e.pointerType === "touch" ? 16 : 7);
      if (hit) (hit[0] === "volcano" ? selectVolcano : select)(hit[1], true);
    }
    down = null;
  });
  canvas.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse" || e.buttons || playing) return;
    if (!pointer) requestAnimationFrame(() => {
      const [x, y] = pointer, tip = $("#tip");
      pointer = null;
      const [kind, i] = map.moving ? [] : find(x, y, 4) || [];
      canvas.style.cursor = kind ? "pointer" : "";
      tip.hidden = !kind || i === (kind === "volcano" ? volcano : selected);
      if (tip.hidden) return;
      const v = data.volcanoes[i];
      tip.replaceChildren(...kind === "volcano"
        ? [element("b", { textContent: v.full }), lastEruption(v) || "No confirmed eruption"]
        : [element("b", { textContent: "M " + data.mag[i].toFixed(1) + " · " + both(Math.round(data.depth[i])) + " deep" }), [placeText(i, true) || data.name(i), dateText(data.time[i])].join(" · ")]);
      tip.style.transform = "translate(" + Math.min(x + 14, stage.clientWidth - tip.offsetWidth - 8) + "px," + Math.max(y - tip.offsetHeight - 10, 4) + "px)";
    });
    pointer = [e.offsetX, e.offsetY];
  });
  canvas.addEventListener("pointerleave", () => { $("#tip").hidden = true; });

  const grip = $("#grip");
  let drag = null;
  grip.addEventListener("pointerdown", e => { grip.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, offset: map.state.cut.offset, way: grip.way }; });
  grip.addEventListener("pointermove", e => {
    if (!drag) return;
    const [wx, wy] = drag.way, along = ((e.clientX - drag.x) * wx + (e.clientY - drag.y) * wy) / (wx * wx + wy * wy);
    moveCut({ offset: Math.max(-900, Math.min(880, drag.offset + along)) });
  });
  for (const type of ["pointerup", "pointercancel"]) grip.addEventListener(type, () => { drag = null; });

  $("#lift").addEventListener("input", e => {
    const km = +e.target.value;
    map.settle();
    if (layers.land) { map.liftTo(km); return; }
    // Lifting brings the land back, so both change in one move.
    layers.land = true;
    press($('[data-layer="land"]'), true);
    map.go(null, { land: 1, lift: km }, 500);
  });
  $("#cutpos").addEventListener("input", e => moveCut({ on: +e.target.value < 895, offset: +e.target.value }));
  $("#cutaz").addEventListener("input", e => {
    // Turn the cut around the place where it crosses the middle of its line.
    const middle = map.state.cut.on && chordMiddle(), az = +e.target.value, [nx, nz] = map.cutNormal(az);
    moveCut({ on: true, az, offset: middle ? Math.max(-900, Math.min(880, nx * middle[0] + nz * middle[1])) : 0 });
  });
  for (const b of all("#views button")) b.onclick = () => { touched = false; setView(b.dataset.view); };
  for (const b of all("#spans button")) b.onclick = () => { endWave(); setSpan(b.dataset.span); };
  for (const b of all("#minmag button")) b.onclick = () => setMinMag(+b.dataset.min);
  for (const b of all("[data-layer]")) b.onclick = () => setLayer(b.dataset.layer, !layers[b.dataset.layer]);
  $("#depthscale").onclick = () => {
    const scale = map.state.scale > 1.5 ? 1 : 2;
    press($("#depthscale"), scale === 2);
    map.go(map.state.view === "section" ? faceShot(map.state.cut, scale) : map.state.view === "map" || touched ? null : chapterShot(scale), { scale }, 900);
  };
  $("#time").addEventListener("input", e => { stopPlay(); endWave(); setTime(span.at(+e.target.value) - 1); });
  $("#play").onclick = () => { if (rupturePlay) { rupturePlay = null; setClock(RUPTURE_END); } if (playing) stopPlay(); else startPlay(now < span.t1 - DAY ? now : span.t0); };
  $("#ruptureplay").onclick = () => {
    if (story[chapter].wave) { select(data.index(TOHOKU), !close); playWave(); return; }
    stopPlay(); setLayer("slip", true); setTime(data.time[data.index(TOHOKU)]); playRupture(() => startPlay(data.time[data.index(TOHOKU)]));
  };
  $("#ruptureseek").addEventListener("input", e => {
    if (story[chapter].wave) { waving = null; stopPlay(); if (map.hasWave) setWaveClock(+e.target.value); return; }
    rupturePlay = null; setClock(+e.target.value >= 160 ? RUPTURE_END : +e.target.value); });
  for (const b of all("[data-more]")) b.onclick = () => { more[b.dataset.more] = !more[b.dataset.more]; showMore(true); };
  $("#volcanolist").onchange = e => { if (e.target.value) selectVolcano(+e.target.value); };
  $("#prev").onclick = () => browse(-1);
  $("#next").onclick = () => browse(1);
  $("#back").onclick = () => step(-1);
  $("#forward").onclick = () => step(1);
  $("#reset").onclick = () => { touched = false; layers.labels = true; press($('[data-layer="labels"]'), true); for (const [k, b] of all("#classes button").entries()) { map.uniforms.uOn.value[k] = 1; press(b, true); } openChapter(chapter); };
  $("#notes").onclick = () => $("dialog").showModal();
  addEventListener("hashchange", () => { const k = story.findIndex(c => "#" + c.key === location.hash); if (k >= 0 && k !== chapter) step(k - chapter); });
}
function step(by) { touched = false; openChapter(chapter + by); }
function moveCut(change) {
  map.settle();
  Object.assign(map.state.cut, change);
  if (map.state.cut.on && map.state.lift) map.liftTo(0);
  map.applyCut();
  if (map.state.view === "section") map.jump(faceShot(map.state.cut, map.state.scale), {});
  showControls();
}

async function start() {
  const bar = $("#status b");
  const show = part => { bar.style.width = Math.round(part * 100) + "%"; };
  const texture = new T.TextureLoader().loadAsync(small.matches ? "relief-small.webp" : "relief.webp");
  data = await loadData(part => show(part * 0.8));
  ({ chapters: story, facts } = buildStory(data));
  $("#total").textContent = fmt(data.n);
  $("#retrieved").textContent = new Date(data.retrieved).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
  const at = d => data.depth.reduce((c, v) => c + (v === d ? 1 : 0), 0);
  const [nearest, ...others] = Object.values(data.tsunami.buoys).sort((a, b) => a.km - b.km).map(b => b.crest), over = others.map(c => Math.round((c[2] / c[0] - 1) * 100));
  $("#shakemaps").textContent = facts.maps + " of the " + facts.six;
  $("#faults").textContent = Object.keys(data.products.faults).length;
  $("#nearbuoy").textContent = tall(nearest[2]) + " high, against " + tall(nearest[0]) + " measured";
  $("#farbuoys").textContent = Math.min(...over) + "% to " + Math.max(...over) + "%";
  $("#fixed").textContent = "The catalog puts " + fmt(at(10)) + " of them at exactly 6.2 mi (10 km) and " + fmt(at(35)) + " at exactly 22 mi (35 km). Those are default depths, used when the recordings could not settle one, and they show as flat layers.";
  map = createScene({ canvas, stage, data, small: small.matches, reduced, onDraw: drawLabels, onMove: () => { touched = true; }, onTurn: () => { for (const b of all("#views button")) press(b, b.dataset.view === "3d"); } });
  map.tick = tick;
  map.setRelief(await texture);
  show(1);
  fillLegend();
  $("#dots").replaceChildren(...story.map((c, k) => {
    const dot = element("button", { type: "button", title: c.title, onclick: () => step(k - chapter) });
    dot.setAttribute("aria-label", "Chapter " + (k + 1) + ": " + c.title);
    return dot;
  }));
  connect();
  setClock(RUPTURE_END);
  const first = Math.max(story.findIndex(c => "#" + c.key === location.hash), 0);
  map.state.cut = { on: false, az: 90, offset: 1300 };
  chapter = first;
  measure();
  new ResizeObserver(measure).observe(stage);
  if (first || reduced.matches) openChapter(first, true);
  else {
    // Open on the map people know, then lift the land off.
    openChapter(0, true);
    map.jump({ ...story[0].shot, at: [30, 0, 40], tilt: 44, turn: 6, size: 1750 }, { lift: 0 });
    setTimeout(() => { if (chapter === 0 && !touched) map.go(story[0].shot, { lift: story[0].lift }, 3400); }, 900);
  }
  showControls();
  map.start();
  $("#status").hidden = true;
  document.body.classList.add("ready");
  // For automated checks and the video capture.
  window.beneathJapan = { map, data, facts, get chapter() { return chapter; }, openChapter, setView, setTime, setSpan, setClock, setWaveClock, pick, select, find, selectVolcano };
}

start().catch(error => {
  console.error(error);
  $("#status").firstChild.textContent = "The map could not load. It needs WebGL 2. Try reloading the page or another browser.";
  $("#status i").hidden = true;
});
