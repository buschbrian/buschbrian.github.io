// Plays an 80 second film of the Beneath Japan map one frame at a time, on one 3840 by 2160 canvas.
// scripts/where-the-plates-went/record.mjs serves the page and saves the frames.
import { curve, ease, fade } from "/scripts/where-the-plates-went/film.mjs";
import { X, Z, secs, toDate, miles, feet, both, tall, fmt, depthColors, breaks, shakeSteps, TOHOKU, KUMAMOTO } from "/projects/beneath-japan/data.mjs";
import { waveTint, slipTint } from "/projects/beneath-japan/scene.mjs";

export const FPS = 60, LENGTH = 80, FRAMES = FPS * LENGTH;
const W = 1920, H = 1080, DARK = "#05090d", INK = "#f1f3ef", SOFT = "#b9c4c8", ACCENT = "#ffd07a", DAY = 86400, YEARS = [0, secs(2026) - 1];

// Scenes dissolve into each other where they overlap. chapter is the chapter of the page that sets up the map.
// Each key has a time in seconds and what changes there: the point looked at in km (x, y, z), the bearing (turn), the tilt
// from straight down, the height in km that fits the picture (size), the lens (fov), the lift of the land and the place of the cut.
const scenes = [
  { chapter: "start", from: 0, to: 31.2, keys: [
    { t: 0, x: 60, y: 0, z: 150, turn: -52, tilt: 77, size: 420, fov: 30, lift: 0, cut: 1300 },
    { t: 5, x: 20, y: 0, z: 60, turn: -8, tilt: 60, size: 1300, lift: 0 },
    { t: 10, x: -10, y: -130, z: 0, turn: 14, tilt: 74, size: 1700, lift: 430 },
    { t: 15.6, x: 0, y: -150, z: 0, turn: 24, tilt: 77, size: 1640 },
    { t: 19.5, x: 60, y: -190, z: -40, turn: -14, tilt: 82, size: 1180, lift: 430 },
    { t: 22.4, x: 40, y: -190, z: -40, turn: -40, tilt: 80, size: 1240, lift: 400 },
    { t: 24.6, lift: 0, cut: 1300 },
    { t: 26.6, x: 0, y: -210, z: 0, turn: -24, tilt: 74, size: 1300, fov: 30 },
    { t: 27.6, cut: "tohoku" },
    { t: 29, x: 120, y: -190, z: -20, turn: -18, tilt: 86, size: 900, fov: 14 },
    { t: 31.2, x: 230, y: -150, z: 0, turn: -18, tilt: 87, size: 720, fov: 12, cut: "tohoku" }
  ] },
  { chapter: "volcanoes", from: 30.4, to: 41, keys: [
    { t: 30.4, x: -560, y: 455, z: 560, turn: 78, tilt: 77, size: 330, fov: 30, lift: 430 },
    { t: 34, x: -330, y: 330, z: 330, turn: 58, tilt: 76, size: 720 },
    { t: 38, x: -20, y: 90, z: 20, turn: 38, tilt: 75, size: 1330 },
    { t: 41, x: 0, y: 80, z: 0, turn: 26, tilt: 74, size: 1360, lift: 430 }
  ] },
  { chapter: "tohoku", from: 40.2, to: 53.2, keys: [
    { t: 40.2, x: 470, y: -40, z: -80, turn: 88, tilt: 58, size: 300, fov: 30, lift: 0 },
    { t: 46.5, x: 465, y: -70, z: -60, turn: 62, tilt: 48, size: 470 },
    { t: 53.2, x: 420, y: -90, z: -20, turn: 26, tilt: 54, size: 800, lift: 0 }
  ] },
  { chapter: "wave", from: 52.4, to: 62.6, keys: [
    { t: 52.4, x: 480, y: 0, z: -70, turn: 98, tilt: 74, size: 330, fov: 30, lift: 0 },
    { t: 57, x: 450, y: 0, z: -70, turn: 80, tilt: 66, size: 500 },
    { t: 62.6, x: 400, y: 0, z: -80, turn: 58, tilt: 60, size: 640, lift: 0 }
  ] },
  { chapter: "near", from: 61.8, to: 71.6, close: true, keys: [
    { t: 61.8, y: 0, turn: 6, tilt: 58, size: 1.5, fov: 30 },          // here y and size are against those of the page
    { t: 66, y: -14, turn: 30, tilt: 67, size: 0.84 },
    { t: 71.6, y: -18, turn: 54, tilt: 69, size: 0.7 }
  ] },
  { chapter: "start", from: 70.8, to: LENGTH, keys: [
    { t: 70.8, x: -230, y: -300, z: -200, turn: -62, tilt: 86, size: 900, fov: 30, lift: 430 },
    { t: 74.2, x: -60, y: -130, z: -40, turn: -20, tilt: 76, size: 1640, lift: 430 },
    { t: 77.4, x: -190, y: 0, z: 60, turn: 4, tilt: 52, size: 1740, lift: 0 },
    { t: LENGTH, x: -190, y: 0, z: 60, turn: 11, tilt: 48, size: 1720, lift: 0 }
  ] }
];
const RUN = [6.4, 15.4], ERUPT = [32, 40.4], RUPTURE = [41.6, 47], AFTER = [47.4, 52.8], WAVE = [53.2, 62.4], SHAKE = [62.8, 64.2], SLIP = [65.2, 69], MINUTES = 60;
const part = (t, [a, b]) => Math.min(Math.max((t - a) / (b - a), 0), 1);
// Days after the 2011 earthquake. The first ones pass slowly, because a quarter of the earthquakes fall in the first.
const days = t => 30 * part(t, AFTER) ** 1.8;

export async function openFilm() {
  const page = window.beneathJapan, { map, data, facts } = page, get = q => document.querySelector(q);
  const style = document.createElement("style");
  style.textContent = `
    header, footer, #story, #panel, #timeline, #compass, #scalebar, #grip, #tip { display: none !important; }
    main, #stage { position: fixed !important; inset: 0 auto auto 0 !important; display: block !important; width: ${W}px !important; height: ${H}px !important; max-height: none !important; }`;
  document.head.append(style);
  await Promise.all([400, 500, 600, 700].map(w => document.fonts.load(w + " 20px Inter")));
  const quake = data.index(TOHOKU), city = data.index(KUMAMOTO), start = data.time[quake], slip = data.fault(city);
  const [grid, sea] = await Promise.all([data.shaking(city), data.wave()]);
  if (!map.hasWave) map.setWave(sea);
  const wait = ms => new Promise(done => setTimeout(done, ms)), source = get("#stage canvas");
  await wait(1200);
  // From here the page draws only when the film asks, and its own clock stands still, so nothing moves by itself.
  let step = null;
  window.requestAnimationFrame = f => { step = f; return 0; };
  for (let k = 0; k < 100 && !step; k++) await wait(50);
  if (!step) throw new Error("The page did not hand over its frames");
  const still = performance.now();
  performance.now = () => still;
  map.renderer.setPixelRatio(2);
  const chapterOf = key => ["start", "plate", "cut", "volcanoes", "tohoku", "wave", "types", "two", "near"].indexOf(key);

  // The cut goes through the start of the 2011 earthquake, square to the trench.
  const AZ = 108, [nx, nz] = map.cutNormal(AZ), through = nx * X(data.lon[quake]) + nz * Z(data.lat[quake]);
  const NAMES = ["x", "y", "z", "turn", "tilt", "size", "fov", "lift", "cut"], logs = ["size", "fov"];
  for (const s of scenes) s.at = Object.fromEntries(NAMES.map(n => {
    const keys = s.keys.filter(k => k[n] !== undefined).map(k => [k.t, k[n] === "tohoku" ? through : logs.includes(n) ? Math.log(k[n]) : k[n]]);
    return [n, keys.length ? curve(keys) : null];
  }));

  // Every number in the captions comes from the data of the map.
  const after = [...data.time].filter(t => t > start && t <= start + 30 * DAY).length, erupted = data.volcanoes.filter(v => v.eruptions.length);
  const share = Math.round(100 * facts.close / facts.below), shaken = page.data.detail(city).mmi, level = shakeSteps[Math.min(Math.max(Math.round(shaken), 4), 9) - 4];
  const captions = [
    { from: 0.5, to: 5, big: true, title: "Beneath Japan", text: "What the ground looks like where the earthquakes begin" },
    { from: 6.6, to: 15.2, title: "Lift the land off", text: "Each ball is an earthquake of magnitude 4.5 or more, at the depth where it began. The map has " + fmt(data.n) + " of them, from 2000 through 2025." },
    { from: 16, to: 23, title: "Two plates sink here", text: share + "% of the earthquakes deeper than " + both(70) + " began within " + both(50) + " of the top of a plate in Slab2, a USGS model that uses many of the same earthquakes." },
    { from: 24.4, to: 30.6, title: "Cut it open", text: "The Pacific plate slides under Honshu at about 3.3 in (83 mm) a year. Below " + both(100) + " it goes down at about " + Math.round(facts.slope) + "°." },
    { from: 31.4, to: 40.4, title: "Volcanoes stand above it", text: "Half of those over the Pacific plate have its top less than " + both(Math.round(facts.under[1])) + " below them. " + erupted.length + " volcanoes here erupted from 2000 through 2025. A cone smokes when its volcano erupts, and then the smoke fades." },
    { from: 41, to: 47.1, title: "11 March 2011", text: "Magnitude " + data.mag[quake].toFixed(1) + ". In the USGS model the fault slips as much as " + tall(facts.slip) + " in under three minutes." },
    { from: 47.5, to: 52.6, title: "The month after", text: fmt(after) + " more earthquakes of magnitude 4.5 or more across this map in 30 days." },
    { from: 53.2, to: 61.9, title: "The sea rises over the fault", text: "The fault lifts the sea by as much as " + tall(data.tsunami.up) + ". It splits into two waves, one toward Honshu and one into the Pacific. This is a model, drawn 5,000 times too tall. Its heights along the shore are not reliable." },
    { from: 62.6, to: 70.9, title: "Kumamoto, April 2016", text: "Magnitude " + data.mag[city].toFixed(1) + ", only " + both(Math.round(data.depth[city])) + " down. The colors are a USGS estimate of how hard the land shook, up to " + level[1] + ", " + level[2] + ". Below is the slip in its fault model, up to " + tall(slip.slip) + "." },
    { from: 71.6, to: 76, title: "All of it, all at once", text: "26 years of earthquakes, under one map." },
    { from: 76.5, to: 79.6, title: "Beneath Japan", text: "Earthquakes, plates, slip and shaking from USGS. Volcanoes from the Smithsonian. Boundaries after Bird (2003). Relief from GMRT, six times too tall. The wave is a model.", link: "buschbrian.github.io" }
  ];
  const sheet = document.createElement("canvas"), c = sheet.getContext("2d", { alpha: false });
  sheet.width = W * 2; sheet.height = H * 2;
  const font = (weight, size) => { c.font = weight + " " + size + "px Inter"; };
  const wrap = (text, width) => {
    const rows = [""];
    for (const word of text.replace(/(\d) (?=(mi|km|ft|m|in|mm)\b)|(?<=\d (ft|mi|in)) (?=\()/g, "$1\u00a0").split(" ")) {
      const next = rows.at(-1) ? rows.at(-1) + " " + word : word;
      if (rows.at(-1) && c.measureText(next).width > width) rows.push(word); else rows[rows.length - 1] = next;
    }
    // No single word on the last row.
    return rows.length > 1 && !rows.at(-1).includes(" ") ? wrap(text, width * 0.94) : rows;
  };
  // Digits of one width, so a running number does not shake. x is the right edge.
  function digits(text, x, y, wide) {
    c.textAlign = "center";
    for (const ch of [...text].reverse()) { const w = /\d/.test(ch) ? wide : wide * 0.46; c.fillText(ch, x - w / 2, y); x -= w; }
    c.textAlign = "left";
  }

  // ---- names
  const shown = new Map();
  const styles = { sea: ["italic 500", 25, "#d8ecf4"], feature: ["italic 500", 19, "#c8e0ea"], city: ["600", 20, "#fff"], volcano: ["600", 20, "#ffc9a3"], plate: ["600", 22, "#c4e6fa"], axis: ["500", 17, SOFT] };
  function drawNames(t, show, quiet) {
    const next = [], boxes = [], live = new Set();
    for (const el of get("#labels").children) {
      if (quiet || el.hidden || t > 28 && t < 31 && el.textContent === "Kuril Trench") continue;   // the mark of the 2011 earthquake needs that room
      const [kind, ...rest] = el.className.split(" "), look = styles[kind];
      if (!look || kind === "axis" && t > 40.6 && t < 71.2) continue;
      const align = rest.includes("left") ? "left" : rest.includes("right") ? "right" : "center", x = parseFloat(el.style.left), y = parseFloat(el.style.top);
      c.font = look[0] + " " + look[1] + "px Inter";
      const w = c.measureText(el.textContent).width + 16, left = align === "left" ? x : align === "right" ? x - w : x - w / 2, box = [left, y - 15, left + w, y + 15];
      if (box[0] < 30 || box[2] > W - 30 || y > 800 || (y < 330 && box[2] > W - 420) || boxes.some(o => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue;
      boxes.push(box);
      const key = el.className + el.textContent;
      live.add(key);
      next.push([key, { text: el.textContent, look, kind, align, x, y, ryu: rest.includes("ryu") }]);
    }
    for (const [key, v] of next) shown.set(key, { ...v, on: shown.get(key)?.on ?? 0 });
    c.lineJoin = "round";
    for (const [key, v] of shown) {
      v.on = Math.min(Math.max(v.on + (live.has(key) ? 1 : -1.6) / (FPS * 0.35), 0), 1);
      if (!v.on) { if (!live.has(key)) shown.delete(key); continue; }
      c.globalAlpha = ease(v.on) * show;
      c.font = v.look[0] + " " + v.look[1] + "px Inter";
      c.textAlign = v.align;
      const y = v.y + v.look[1] * 0.35, x = v.x + (v.kind === "city" ? 5 : 0);
      c.lineWidth = 5; c.strokeStyle = "#04080cb0"; c.strokeText(v.text, x, y);
      c.fillStyle = v.ryu ? "#c5f3e2" : v.look[2]; c.fillText(v.text, x, y);
      if (v.kind === "city") { c.beginPath(); c.arc(v.x - 8, v.y, 4.5, 0, 7); c.fillStyle = "#fff"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#0b1218"; c.stroke(); }
    }
    c.textAlign = "left"; c.globalAlpha = 1;
  }
  function drawPin(i, show) {
    if (!show) return;
    const [x, y] = map.screen(X(data.lon[i]), map.height(data.lon[i], data.lat[i], data.depth[i]), Z(data.lat[i])), text = "M " + data.mag[i].toFixed(1) + " began here, " + both(Math.round(data.depth[i])) + " down";
    font(600, 20);
    const w = c.measureText(text).width + 24;
    c.globalAlpha = show; c.lineWidth = 2.5; c.strokeStyle = "#fff"; c.beginPath(); c.arc(x, y, 11, 0, 7); c.stroke();
    c.beginPath(); c.moveTo(x + 9, y - 9); c.lineTo(x + 36, y - 46); c.stroke();
    c.fillStyle = "#0b1218e0"; c.beginPath(); c.roundRect(x + 32, y - 82, w, 38, 8); c.fill();
    c.fillStyle = INK; c.fillText(text, x + 44, y - 56); c.globalAlpha = 1;
  }

  // ---- counters, keys and the bars along the bottom
  const MONTHS = 312, bars = new Array(MONTHS).fill(0), months = [...Array(MONTHS + 1).keys()].map(k => secs(2000, k)), order = [...data.time].sort((a, b) => a - b);
  const monthOf = t => { let k = 0; while (k < MONTHS - 1 && months[k + 1] <= t) k++; return k; };
  for (const t of data.time) bars[monthOf(t)]++;
  const tallest = Math.sqrt(Math.max(...bars)), count = (a, b) => order.filter(t => t >= a && t <= b).length;
  function counter(big, small, last, show) {
    if (!show) return;
    c.globalAlpha = show; c.fillStyle = INK; font(700, 84);
    digits(big, W - 68, 122, 53);
    c.textAlign = "right"; font(500, 24); c.fillStyle = SOFT; c.fillText(small, W - 72, 160);
    if (last) { font(600, 24); c.fillStyle = INK; c.fillText(last, W - 72, 200); }
    c.textAlign = "left"; c.globalAlpha = 1;
  }
  function drawBars(now, show, ticks) {
    if (!show) return;
    const x0 = 72, w = (W - 144) / MONTHS, y1 = H - 40, at = Math.min((monthOf(now) + (now - months[monthOf(now)]) / (months[monthOf(now) + 1] - months[monthOf(now)])), MONTHS);
    for (let k = 0; k < MONTHS; k++) {
      const h = 66 * Math.sqrt(bars[k]) / tallest;
      c.globalAlpha = show * (k <= at ? 1 : 0.28); c.fillStyle = k <= at ? "#ec8734" : SOFT; c.fillRect(x0 + k * w + 0.7, y1 - h, w - 1.4, h);
    }
    c.globalAlpha = show; c.fillStyle = ACCENT; c.fillRect(x0 + at * w - 1.5, y1 - 72, 3, 72);
    font(500, 15); c.fillStyle = SOFT;
    for (const y of [2000, 2005, 2010, 2015, 2020, 2025]) c.fillText(y, x0 + (y - 2000) * 12 * w, H - 16);
    c.globalAlpha = 1;
  }
  // A key on the right: a title, colors in a row and words below them.
  function drawKey(title, colors, words, show, y, smooth) {
    if (!show) return;
    const x = W - 432, w = 360, cell = w / colors.length;
    c.globalAlpha = show; font(600, 18); c.fillStyle = INK; c.fillText(title, x, y);
    if (smooth) { const g = c.createLinearGradient(x, 0, x + w, 0); colors.forEach((v, k) => g.addColorStop(k / (colors.length - 1), v)); c.fillStyle = g; c.beginPath(); c.roundRect(x, y + 12, w, 13, 3); c.fill(); }
    else colors.forEach((v, k) => { c.fillStyle = v; c.fillRect(x + k * cell, y + 12, cell - 3, 13); });
    font(500, 16); c.fillStyle = SOFT;
    words.forEach((v, k) => { c.textAlign = smooth ? (k === 0 ? "left" : k === words.length - 1 ? "right" : "center") : "center"; c.fillText(v, smooth ? x + w * k / (words.length - 1) : x + (k + 0.5) * cell, y + 46); });
    c.textAlign = "left"; c.globalAlpha = 1;
  }
  const depthWords = [0, ...breaks.slice(0, 4)].map((d, k) => k < 4 ? Math.round(miles(d)) + "–" + Math.round(miles(breaks[k])) : Math.round(miles(d)) + "+");
  function drawPanels(t) {
    const run = YEARS[0] + (YEARS[1] - YEARS[0]) * part(t, RUN), year = v => toDate(v).getUTCFullYear() + "";
    const all = count(0, run), runOn = fade(t, 6, 16.4, 0.5);
    counter(year(run), toDate(run).toLocaleDateString("en-US", { timeZone: "UTC", month: "long" }), fmt(all) + (all === 1 ? " earthquake" : " earthquakes"), runOn);
    drawBars(run, runOn);
    drawKey("Depth in miles", depthColors, depthWords, Math.max(fade(t, 6, 30.6, 0.5), fade(t, 47.6, 52.6, 0.4), fade(t, 71.6, 76, 0.4)), t > 71 ? 70 : t > 47 ? 246 : 246 - 176 * ease((t - 16) / 0.9));
    const years = YEARS[0] + (YEARS[1] - YEARS[0]) * part(t, ERUPT), smoking = erupted.filter(v => v.eruptions.some(e => e.from <= years)).length;
    counter(year(years), smoking + (smoking === 1 ? " volcano has erupted" : " volcanoes have erupted"), "", fade(t, 31.4, 40.7, 0.5));
    const s = 175 * part(t, RUPTURE), gone = days(t), min = Math.floor(s / 60);
    counter(min + ":" + String(Math.floor(s % 60)).padStart(2, "0"), "minutes after it began", "", fade(t, 41.2, 47.4, 0.35));
    drawKey("Slip on the fault", slipTint, ["0", tall(facts.slip)], fade(t, 41.2, 47.4, 0.35), 214, true);
    counter(String(Math.floor(gone)), "days after", fmt(count(start + 1, start + gone * DAY)) + " more earthquakes", fade(t, 47.4, 52.9, 0.35));
    const tide = MINUTES * part(t, WAVE);
    counter(String(Math.floor(tide)), "minutes after it began", "", fade(t, 53, 62.2, 0.35));
    drawKey("Height of the sea", waveTint, ["−13 ft", "0", "13 ft (4 m) or more"], fade(t, 53, 62.2, 0.35), 214, true);
    drawKey("Shaking on land, Mercalli scale", shakeSteps.map(v => v[3]), shakeSteps.map(v => v[1]), fade(t, 62.8, 71, 0.4), 70);
    drawKey("Slip on the fault", slipTint, ["0", tall(slip.slip)], fade(t, 65.2, 71, 0.4), 158, true);
  }
  function drawCaption(t) {
    const line = captions.find(v => t >= v.from && t < v.to);
    if (!line) return;
    const drop = (1 - ease((t - line.from) / 0.7)) * 14;
    font(500, line.big ? 32 : 27);
    const rows = wrap(line.text, line.big ? 1200 : 1040), y = (line.link ? 916 : 942) - (rows.length - 1) * 36 + drop - (line.big ? 10 : 0);
    c.globalAlpha = fade(t, line.from, line.to); c.shadowColor = "#04080ce0"; c.shadowBlur = 24;
    c.fillStyle = SOFT; rows.forEach((row, k) => c.fillText(row, 72, y + k * 36));
    if (line.link) { font(600, 27); c.fillStyle = ACCENT; c.fillText(line.link, 72, y + rows.length * 36 + 4); }
    font(700, line.big ? 104 : 54); c.fillStyle = INK; c.fillText(line.title, 70, y - (line.big ? 54 : 46));
    c.shadowBlur = 0; c.globalAlpha = 1;
  }

  // ---- the map
  let open = null, base = null;
  function enter(scene) {
    if (open === scene) return;
    open = scene;
    page.openChapter(chapterOf(scene.chapter), true);
    page.setSpan(scene.chapter === "tohoku" || scene.chapter === "wave" ? "tohoku" : "all");    // this also stops what the chapter plays by itself
    base = map.goal;
    if (scene.close) map.setShaking(grid);
  }
  // A volcano smokes while an eruption lasts and fades over the next year and a half, or a short one would only blink.
  function erupt(now, t) {
    const values = [], FADE = 1.5 * 365 * DAY;
    for (const v of data.volcanoes) {
      let heat = 0, vei = 0, since = 0;
      for (const e of v.eruptions) {
        if (e.from > now) continue;
        since = 1;
        const on = Math.min(Math.max(1 - (now - e.to) / FADE, 0), 1) * ease((now - e.from) / (0.12 * 365 * DAY));
        if (on > heat || on && on === heat && e.vei > vei) { heat = on; vei = e.vei; }
      }
      v.erupting = heat > 0.5;
      values.push(heat, 44 + 24 * vei, since);
    }
    map.setEruptions(values, t * 1.1);
  }
  function paint(scene, t, alpha) {
    enter(scene);
    const v = Object.fromEntries(NAMES.filter(n => scene.at[n]).map(n => [n, logs.includes(n) ? Math.exp(scene.at[n](t)) : scene.at[n](t)])), key = scene.chapter;
    const running = scene === scenes[0] && t < RUN[1] + 2, u = map.uniforms;
    map.inset.left = map.inset.right = map.inset.top = 0; map.inset.bottom = 90;
    if (scene === scenes[0]) page.setTime(YEARS[0] + (YEARS[1] - YEARS[0]) * part(t, RUN));
    else if (key === "volcanoes") { const now = YEARS[0] + (YEARS[1] - YEARS[0]) * part(t, ERUPT); page.setTime(now); erupt(now, t); }
    else if (key === "tohoku") { page.setTime(start + 1 + DAY * days(t)); map.clock.value = 175 * part(t, RUPTURE); }
    else if (key === "wave") page.setWaveClock(MINUTES * part(t, WAVE));
    else if (key === "near") { page.setTime(YEARS[1]); map.shakeOn.value = ease(part(t, SHAKE)); map.clock.value = (slip.ends + 6) * part(t, SLIP); }
    else page.setTime(YEARS[1]);
    if (!scene.close) map.shakeOn.value = 0;
    const glow = running ? 0.35 * (YEARS[1] - YEARS[0]) / (RUN[1] - RUN[0]) * (1 - part(t, [RUN[1], RUN[1] + 0.6])) : key === "tohoku" && t > AFTER[0] ? DAY * Math.max(days(t) - days(t - 0.22), 0.02) : 0;
    u.uGlow.value = glow; map.show("halo", glow > 0);
    const deg = 180 / Math.PI, shot = scene.close
      ? { at: [base.x, base.y + v.y, base.z], turn: v.turn, tilt: v.tilt, size: base.size * v.size, fov: v.fov }
      : { at: [v.x, v.y, v.z], turn: v.turn, tilt: v.tilt, size: v.size, fov: v.fov };
    map.jump(shot, scene.close ? {} : { lift: v.lift, cut: v.cut < 1250 ? { on: true, az: AZ, offset: v.cut } : { on: false } });
    if (scene.close) map.setFront({ turn: v.turn, x: base.x + Math.sin(v.turn / deg) * 110, z: base.z + Math.cos(v.turn / deg) * 110 });
    map.nav.setEnabled(false);
    step(still);
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (alpha < 1) { c.globalAlpha = alpha; backdrop(); }
    c.globalAlpha = alpha; c.drawImage(source, 0, 0, W * 2, H * 2); c.globalAlpha = 1;
    c.setTransform(2, 0, 0, 2, 0, 0);
  }
  function backdrop() {
    const g = c.createRadialGradient(W, H * 0.9, 200, W, H, W * 1.25);
    g.addColorStop(0, "#14222e"); g.addColorStop(0.55, "#0a131b"); g.addColorStop(1, DARK);
    c.fillStyle = g; c.fillRect(0, 0, W * 2, H * 2);
  }
  function draw(frame) {
    const t = frame / FPS, on = scenes.filter(s => t >= s.from && (t < s.to || s === scenes.at(-1)));
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; backdrop();
    on.forEach((scene, k) => paint(scene, t, k ? ease((t - scene.from) / (on[0].to - scene.from)) : 1));
    if (source.width !== W * 2 || source.height !== H * 2) throw new Error("The map is " + source.width + " by " + source.height);
    drawNames(t, fade(t, 5, 78.9, 0.7), on.length > 1 && t < on[1].from + 0.55);     // no new names while the old picture still shows
    drawPin(quake, fade(t, 28.4, 30.5, 0.3)); drawPin(quake, fade(t, 41.2, 45, 0.3)); drawPin(city, fade(t, 64, 71, 0.4));
    let g = c.createLinearGradient(0, H * 0.6, 0, H);
    g.addColorStop(0, "#05090d00"); g.addColorStop(0.5, "#05090d90"); g.addColorStop(1, "#05090dee");
    c.fillStyle = g; c.fillRect(0, H * 0.6, W, H * 0.4);
    g = c.createRadialGradient(W, 0, 0, W, 0, 780);
    g.addColorStop(0, "#05090de8"); g.addColorStop(0.5, "#05090da0"); g.addColorStop(1, "#05090d00");
    c.globalAlpha = fade(t, 5.6, 76, 0.7); c.fillStyle = g; c.fillRect(W - 780, 0, 780, 780); c.globalAlpha = 1;
    drawPanels(t); drawCaption(t);
    c.globalAlpha = Math.max(1 - ease(t / 0.6), ease((t - LENGTH + 0.6) / 0.55));
    if (c.globalAlpha) { c.fillStyle = DARK; c.fillRect(0, 0, W, H); }
    c.globalAlpha = 1;
  }
  async function save(frame) {
    draw(frame);
    const blob = await new Promise(done => sheet.toBlob(done, "image/jpeg", 0.95));
    const reply = await fetch("/frame/" + String(frame).padStart(4, "0"), { method: "POST", body: blob });
    if (!reply.ok) throw new Error("Frame " + frame + " was not saved");
  }
  const lead = from => { shown.clear(); for (let k = Math.max(from - FPS / 2, 0); k < from; k++) draw(k); };
  const film = {
    draw, save, lead, captions, done: 0, error: null,
    async part(from, to) {
      try { lead(from); for (let k = from; k < to; k++) { await save(k); film.done++; } } catch (e) { film.error = String(e.stack ?? e); }
    }
  };
  return film;
}
