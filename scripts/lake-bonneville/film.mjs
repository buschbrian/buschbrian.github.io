// Plays a 72 second film of the Lake Bonneville map one frame at a time, on one 3840 by 2160 canvas.
// scripts/where-the-plates-went/record.mjs serves the page and saves the frames.
import { curve, ease, fade } from "/scripts/where-the-plates-went/film.mjs";
import { load } from "/projects/lake-bonneville/model.js";

export const FPS = 60, LENGTH = 72, FRAMES = FPS * LENGTH;
const W = 1920, H = 1080, DARK = "#08161d", INK = "#f9f6ef", SOFT = "#dce5e4", RUST = "#ff8a5c", BLUE = "#8fd3e0";

// Scenes overlap for a moment and dissolve into each other. Each key has a time in seconds and what changes there:
// years ago, the bearing the camera looks from, its pitch, its distance, the target in grid cells from the middle,
// the lifted block (raise) and the time solid (lift).
const scenes = [
  { from: 0, to: 23, keys: [
    { t: 0, age: -76, yaw: 246, pitch: 11, dist: 0.1, dx: 80, dy: 360 },
    { t: 5, age: -76, yaw: 230, pitch: 19, dist: 0.24, dx: 70, dy: 310 },
    { t: 7.8, age: 35000, yaw: 214, pitch: 36, dist: 0.8, dx: 0, dy: 0 },
    { t: 9, age: 31500 },
    { t: 13, yaw: 228, pitch: 23, dist: 0.42, dx: 30, dy: 230 },
    { t: 17, yaw: 206, pitch: 23, dist: 0.44, dx: -70, dy: -230 },
    { t: 19, age: 18500 },
    { t: 21, yaw: 188, pitch: 33, dist: 0.76, dx: 0, dy: -60 },
    { t: 23, age: 18400, yaw: 182, pitch: 32, dist: 0.72, dx: 0, dy: -40 }
  ] },
  { from: 22.2, to: 28.6, site: "Salt Lake City", keys: [
    { t: 22.2, age: 18500, yaw: 272, pitch: 11, dist: 0.044, dx: 269, dy: 231 },
    { t: 28.6, age: 18500, yaw: 238, pitch: 15, dist: 0.024, dx: 269, dy: 231 }
  ] },
  { from: 27.8, to: 53.4, keys: [
    { t: 27.8, age: 18200, yaw: 158, pitch: 24, dist: 0.3, dx: 190, dy: 720 },
    { t: 32, age: 18200, yaw: 170, pitch: 24, dist: 0.052, dx: 207, dy: 888 },
    { t: 34.2, yaw: 172, pitch: 23, dist: 0.04, dx: 194, dy: 930 },
    { t: 35.4, yaw: 166, pitch: 24, dist: 0.044, dx: 168, dy: 978 },
    { t: 36.6, yaw: 156, pitch: 26, dist: 0.056, dx: 124, dy: 1050 },
    { t: 38, yaw: 154, pitch: 30, dist: 0.082, dx: 66, dy: 1090 },
    { t: 40.6, age: 18199, yaw: 172, pitch: 38, dist: 0.2, dx: 80, dy: 980 },
    { t: 45.4, age: 15000, yaw: 200, pitch: 34, dist: 0.7, dx: 0, dy: -40 },
    { t: 49, age: 11600 },
    { t: 52.4, age: -76, yaw: 220, pitch: 24, dist: 0.4, dx: 40, dy: 240 },
    { t: 53.4, age: -76, yaw: 222 }
  ] },
  { from: 52.6, to: 62, raise: 1, keys: [
    { t: 52.6, age: 18500, yaw: 196, pitch: 15, dist: 0.9, dx: -240, dy: 0 },
    { t: 56.2, age: 18500 },
    { t: 56.8, age: 18200 },                                          // the flood year takes almost a second here too
    { t: 57.7, age: 18199 },
    { t: 60.8, age: -76 },
    { t: 62, age: -76, yaw: 236, pitch: 18, dist: 0.88, dx: -150, dy: 190 }
  ] },
  { from: 61.2, to: LENGTH, lift: 1, keys: [
    { t: 61.2, age: 34900, yaw: 190, pitch: 13, dist: 0.86, dx: -480, dy: 40 },
    { t: 61.8, age: 34900 },
    { t: 68, age: -76 },
    { t: LENGTH, age: -76, yaw: 258, pitch: 19, dist: 0.96, dx: -170, dy: 640 }
  ] }
];
// The home page plays this scene with no words. It runs one second past COVER, and that second dissolves into its start.
export const COVER = 12;
const cover = { from: 0, to: COVER + 1, keys: [
  { t: 0, age: 34000, yaw: 210, pitch: 36, dist: 0.46, dx: 20, dy: -130 },
  { t: 5, age: 18500 },
  { t: 6.4, age: 18200, yaw: 190, pitch: 32, dist: 0.41, dx: 20, dy: -130 },
  { t: 7.2, age: 18199 },
  { t: 8.4, age: 16000 },
  { t: 11.4, age: 11600 },
  { t: COVER + 1, age: 11000, yaw: 211, pitch: 36, dist: 0.46, dx: 20, dy: -130 }
] };
const SPILL = [32.4, 40.4], SPILL_OFF = [43, 44.4];                 // the flood runs, and later its route fades
const PALE = [52.6, 53.4];                                          // from here the sky is behind the words, so they are dark
for (const s of [...scenes, cover]) s.at = Object.fromEntries(["age", "yaw", "pitch", "dist", "dx", "dy"].map(n => [n, curve(s.keys.filter(k => k[n] !== undefined).map(k => [k.t, n === "dist" ? Math.log(k[n]) : k[n]]))]));

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const near = (v, step) => whole.format(Math.round(v / step) * step);
const feet = (m, step = 10) => near(m / 0.3048, step) + " ft (" + near(m, step === 10 ? 1 : step) + " m)";

export async function openFilm() {
  const { view } = window.bonneville, data = await load(), { uniforms } = view, get = id => document.getElementById(id);
  const style = document.createElement("style");
  style.textContent = `
    header, .intro, .timeline, .north, .maptools, .hint, .trace, #rail { display: none !important; }
    main { position: fixed; inset: 0 auto auto 0; display: block !important; width: ${W}px; height: ${H}px !important; min-height: 0 !important; }
    .stage { width: ${W}px; height: ${H}px; }
    .place { font-size: 19px !important; } .state { font-size: 21px !important; } .note, #pin span { font-size: 20px !important; }`;
  document.head.append(style);
  await Promise.all([400, 500, 600, 700].map(w => document.fonts.load(w + " 20px Inter")));
  const source = document.querySelector("#map canvas"), wait = ms => new Promise(done => setTimeout(done, ms));
  // The sharp relief arrives after the map, and the shore detail is its last part. Until then a small plain texture holds its place.
  for (let k = 0; k < 300 && uniforms.uDetail.value.isDataTexture; k++) { view.draw(); await wait(100); }
  if (uniforms.uDetail.value.isDataTexture) throw new Error("The sharp relief did not arrive");
  await wait(2500);
  window.requestAnimationFrame = () => 0;

  // Every number in the captions comes from the model.
  const high = data.sample(data.at(18500)[1]), flood = [data.at(18200)[2], data.at(18199)[2]], city = data.probe(...data.info.sites["Salt Lake City"]);
  const cityNow = city.depth(high.H);
  const captions = [
    { from: 0.5, to: 5, big: true, title: "Lake Bonneville", text: "Great Salt Lake is what is left of it" },
    { from: 9, to: 13.6, title: "The lake rises", text: "A cooler, wetter climate brings more water into the basin." },
    { from: 14, to: 18.6, title: "Mountains become islands", text: "The lake spreads south into the Sevier basin." },
    { from: 19, to: 22.2, title: "About " + near(high.area_km2 / 2.589988, 100) + " square miles", text: "At its highest the lake covered " + near(high.area_km2, 100) + " km² in this model." },
    { from: 23, to: 27.9, title: "Salt Lake City, underwater", text: "About " + feet(cityNow) + " of water stood over this spot." },
    { from: 28.7, to: 32.2, title: "Red Rock Pass, Idaho", text: "Just north of here the lake is about to spill over a low divide." },
    { from: 32.6, to: 40.8, title: "The Bonneville Flood", text: "The lake drops " + feet(flood[0] - flood[1]) + " in one modeled year. The route is approximate, and the depth and width are illustrative." },
    { from: 45, to: 48.4, title: "The lake settles, then shrinks", text: "The red line marks the shore it left behind." },
    { from: 49, to: 52.6, title: "What is left", text: "As the climate warms, the water draws back to the lowest ground." },
    { from: 53.4, to: 57, title: "The lake was heavy", text: "In the model its weight bent the ground down by as much as " + feet(high.maxRise) + ". The sheet below is stretched 800 times." },
    { from: 57.3, to: 61.2, title: "The ground springs back", text: "The land rose most where the lake was deepest, so the old shoreline is no longer level." },
    { from: 62, to: 67.6, title: "35,000 years in one solid", text: "Each layer is the ground the lake covered at one time. The oldest is at the bottom, and the rust band is the flood." },
    { from: 68, to: 71.5, title: "Lake Bonneville", text: "Levels after Currey, Oviatt, Miller and the Utah Geological Survey. Rebound after Bills and others (2018). Terrain from USGS and NOAA. Relief is exaggerated three times.", link: "buschbrian.github.io" }
  ];
  const hydro = data.info.hydro, sheet = document.createElement("canvas"), c = sheet.getContext("2d", { alpha: false });
  sheet.width = W * 2; sheet.height = H * 2;
  const font = (weight, size) => { c.font = weight + " " + size + "px Inter"; };
  function write(text, x, y, width, line) {
    let row = "";
    for (const word of text.replace(/(\d) (?=(mi|km|ft|m|square)\b)|(?<=\d (ft|mi)) (?=\()/g, "$1\u00a0").split(" ")) {
      const next = row ? row + " " + word : word;
      if (row && c.measureText(next).width > width) { c.fillText(row, x, y); y += line; row = word; } else row = next;
    }
    c.fillText(row, x, y);
    return y + line;
  }
  // Digits of one width, so a running number does not shake. x is the right edge.
  function digits(text, x, y, wide) {
    c.textAlign = "center";
    for (const ch of [...text].reverse()) { const w = /\d/.test(ch) ? wide : wide * 0.46; c.fillText(ch, x - w / 2, y); x -= w; }
    c.textAlign = "left";
  }

  const shown = new Map();
  const chip = (text, x, y, show) => {
    font(600, 20); const w = c.measureText(text).width + 24;
    c.globalAlpha = show; c.fillStyle = "#f9f6eff2"; c.beginPath(); c.roundRect(x - w / 2, y - 18, w, 36, 8); c.fill();
    c.fillStyle = "#122f38"; c.textAlign = "center"; c.fillText(text, x, y + 7); c.textAlign = "left";
  };
  function drawNames(t) {
    c.lineJoin = "round";
    const deep = uniforms.uRise.value > 0.01, names = [...document.querySelectorAll(".labels > span")], last = names.slice(-2);
    for (const el of [...names, ...document.querySelectorAll(".terrace"), get("pin")]) {
      const terrace = el.className === "terrace", pin = el.id === "pin";
      const on = pin ? !el.hidden : terrace ? deep && !el.hidden : !deep && el.style.visibility === "visible" && (el.classList.contains("note") || t < 57 || t > 63);   // room for the two shoreline notes
      const now = Math.min(Math.max((shown.get(el) ?? 0) + (on ? 1 : -1) / (FPS * 0.25), 0), 1);
      shown.set(el, now);
      const x = parseFloat(el.style.left), y = parseFloat(el.style.top), text = el.textContent.replace(/([\d,]+) m\b(?!\))/, (_, m) => el.classList.contains("note") ? feet(+m.replace(",", "")) : _),
        show = ease(now) * (text === "Wasatch Range" ? 1 - fade(t, 50, 54, 0.5) : 1) * fade(t, 8.6, 68.2, 0.8) * (t < PALE[1] ? ease((800 - y) / 60) : 1);   // no names under the captions
      if (!show || !text || Number.isNaN(x)) continue;
      if (pin) { chip(text, x, y - 46, show * fade(t, 22.7, 28.3, 0.35)); continue; }
      if (el.classList.contains("note")) { chip(text, x, last.includes(el) ? y - 30 : y + 32, show); continue; }
      c.globalAlpha = show;
      const middle = ["range", "water", "state"].some(k => el.classList.contains(k)), flip = el.classList.contains("flip");
      if (terrace) { c.fillStyle = "#122f38"; c.fillRect(x, y - 0.75, 44, 1.5); }
      c.font = (el.classList.contains("water") ? "italic 500 " : "600 ") + (el.classList.contains("state") ? 21 : 19) + "px Inter";
      c.letterSpacing = el.classList.contains("state") ? "4.6px" : el.classList.contains("range") ? "1px" : "0px";
      c.textAlign = middle ? "center" : flip ? "right" : "left";
      const at = middle ? x : terrace ? x + 54 : flip ? x - 14 : x + 14;
      c.lineWidth = 5; c.strokeStyle = terrace ? "#ffffffb0" : "#0b1d26a8"; c.strokeText(text, at, y + 7);
      c.fillStyle = terrace ? "#122f38" : "#fff"; c.fillText(text, at, y + 7);
      c.letterSpacing = "0px"; c.textAlign = "left";
      if (!middle && !terrace) { c.beginPath(); c.arc(x, y, 5.5, 0, 7); c.fillStyle = el.classList.contains("pass") ? "#b2401f" : "#122f38"; c.fill(); c.lineWidth = 2.2; c.strokeStyle = "#fff"; c.stroke(); }
    }
    c.globalAlpha = 1;
  }
  // The level of the lake through time, with the part that has passed filled in.
  function drawTime(t, age, s, dark, part) {
    const show = part * fade(t, 5.2, 68.4, 0.6) * (1 - fade(t, 22.4, 28.2, 0.5)) * Math.min(...scenes.slice(3).map(v => ease(Math.abs(t - v.from) / 0.35))), ink = dark ? "#122f38" : INK, soft = dark ? "#3d545b" : SOFT, blue = dark ? "#075e76" : BLUE;
    if (!show) return;
    const x0 = 72, x1 = W - 72, y1 = H - 40, tall = 62, X = a => x0 + (x1 - x0) * (35000 - a) / 35076, Y = L => y1 - tall * (L - 1270) / 290;
    const line = until => { c.beginPath(); c.moveTo(x0, Y(hydro[0][1])); for (const [a, L] of hydro) { if (a < until) break; c.lineTo(X(a), Y(L)); } };
    c.globalAlpha = show; c.lineJoin = "round";
    line(-1e9); c.lineWidth = 1.6; c.strokeStyle = dark ? "#122f3870" : "#ffffff70"; c.stroke();
    line(age); c.lineTo(X(age), Y(data.at(age)[2])); c.lineWidth = 3; c.strokeStyle = blue; c.stroke();
    c.lineTo(X(age), y1); c.lineTo(x0, y1); c.closePath(); c.fillStyle = blue + "40"; c.fill();
    c.fillStyle = dark ? "#b2401f" : RUST; c.fillRect(X(age) - 1.5, y1 - tall - 6, 3, tall + 6);
    font(500, 15); c.fillStyle = soft; c.fillText("Lake level, 35,000 years ago", x0, H - 16); c.textAlign = "right"; c.fillText("2026", x1, H - 16);
    const years = Math.round(age), step = t > 30 && t < 50 && years <= 18205 && years >= 18190 ? 1 : 100;   // single years only in the flood itself
    c.fillStyle = ink; font(700, 84);
    digits(years <= 50 ? "2026" : step === 1 ? whole.format(years) : whole.format((years < 18190 ? Math.floor : Math.round)(years / 100) * 100), W - 68, 122, 53);
    font(500, 24); c.fillStyle = soft; c.textAlign = "right";
    if (years > 50) c.fillText("years ago", W - 72, 158);
    font(600, 24); c.fillStyle = ink; c.fillText(near(s.area_km2 / 2.589988, 100) + " mi² of water", W - 72, 200);
    c.textAlign = "left"; c.globalAlpha = 1;
  }
  function drawCaption(t) {
    const line = captions.find(v => t >= v.from && t < v.to);
    if (!line) return;
    const show = fade(t, line.from, line.to), pale = t > PALE[0], top = (pale ? 118 : line.big ? 890 : 838) + (1 - ease((t - line.from) / 0.7)) * 14;
    c.globalAlpha = show; c.fillStyle = pale ? "#122f38" : INK; c.shadowColor = pale ? "#0000" : "#08161dc0"; c.shadowBlur = 24;
    font(700, line.big ? 104 : 54); c.fillText(line.title, 70, top);
    font(500, line.big ? 32 : 27); c.fillStyle = pale ? "#3d545b" : SOFT;
    const y = write(line.text, 72, top + (line.big ? 54 : 44), pale ? 640 : 900, 36);
    if (line.link) { font(600, 27); c.fillStyle = "#b2401f"; c.fillText(line.link, 72, y + 4); }
    c.shadowBlur = 0; c.globalAlpha = 1;
  }

  let picked = null;
  function paint(scene, t, alpha, spill) {
    const v = n => scene.at[n](t), age = t >= SPILL[0] && t <= SPILL[1] && scene === scenes[2] ? 18200 - ease((t - SPILL[0]) / (SPILL[1] - SPILL[0])) : v("age");
    const place = scene.site ? city : null;
    if (picked !== place) { picked = place; view.select(place); }
    const s = data.sample(data.at(age)[1]);
    view.update(s, age, { yaw: v("yaw"), pitch: v("pitch"), dist: Math.exp(v("dist")), dx: v("dx"), dy: v("dy"), lift: scene.lift ?? 0, raise: scene.raise ?? 0 }, false, spill);
    uniforms.uTime.value = t;
    if (place) get("pin").firstElementChild.textContent = feet(place.depth(s.H)) + " deep";
    view.draw();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = alpha; c.drawImage(source, 0, 0); c.globalAlpha = 1;
    c.setTransform(2, 0, 0, 2, 0, 0);
    return { age, s };
  }
  function draw(frame) {
    const t = frame / FPS, on = scenes.filter(s => t >= s.from && (t < s.to || s === scenes.at(-1)));
    let now;
    on.forEach((scene, k) => {
      const mix = k ? ease((t - scene.from) / (on[0].to - scene.from)) : 1, main = scene === scenes[2];
      const spill = main && t >= SPILL[0] ? Math.min(ease((t - SPILL[0]) / (SPILL[1] - SPILL[0])), 1) : -1, off = ease((t - SPILL_OFF[0]) / (SPILL_OFF[1] - SPILL_OFF[0]));
      now = paint(scene, t, mix, off < 1 ? spill : -1);
      if (main && off > 0 && off < 1) paint(scene, t, off, -1);
    });
    if (source.width !== W * 2 || source.height !== H * 2) throw new Error("The map is " + source.width + " by " + source.height);
    drawNames(t);
    const pale = ease((t - PALE[0]) / (PALE[1] - PALE[0]));
    let g = c.createLinearGradient(0, H * 0.56, 0, H);
    g.addColorStop(0, "#08161d00"); g.addColorStop(0.45, "#08161d80"); g.addColorStop(1, "#08161de8");
    c.globalAlpha = 1 - pale; c.fillStyle = g; c.fillRect(0, H * 0.56, W, H * 0.44);
    g = c.createRadialGradient(W, 0, 0, W, 0, 700);
    g.addColorStop(0, "#08161dc8"); g.addColorStop(1, "#08161d00");
    c.globalAlpha = fade(t, 5, 99, 0.7) * (1 - fade(t, 22.4, 28.2, 0.5)) * (1 - pale); c.fillStyle = g; c.fillRect(W - 700, 0, 700, 700);
    g = c.createLinearGradient(0, H - 150, 0, H);
    g.addColorStop(0, "#f9f6ef00"); g.addColorStop(1, "#f9f6efc0");
    c.globalAlpha = pale * fade(t, 0, 68.4, 0.6); c.fillStyle = g; c.fillRect(0, H - 150, W, 150); c.globalAlpha = 1;
    drawTime(t, now.age, now.s, false, 1 - pale); drawTime(t, now.age, now.s, true, pale); drawCaption(t);
    c.globalAlpha = ease((t - LENGTH + 0.7) / 0.65);
    if (c.globalAlpha) { c.fillStyle = DARK; c.fillRect(0, 0, W, H); }
    c.globalAlpha = 1;
  }
  function drawCover(frame) {
    const t = frame / FPS;
    if (t < 1) paint(cover, t + COVER, 1, -1);
    paint(cover, t, t < 1 ? ease(t) : 1, -1);
  }
  async function save(frame, name = String(frame).padStart(4, "0")) {
    if (name.startsWith("cover")) drawCover(frame); else draw(frame);
    const blob = await new Promise(done => sheet.toBlob(done, "image/jpeg", 0.95));
    const reply = await fetch("/frame/" + name, { method: "POST", body: blob });
    if (!reply.ok) throw new Error("Frame " + frame + " was not saved");
  }
  const lead = from => { shown.clear(); for (let k = Math.max(from - FPS / 2, 0); k < from; k++) draw(k); };
  const film = {
    draw, save, lead, captions, done: 0, error: null,
    async cover(from = 0, to = COVER * FPS / 2) {
      try { for (let k = from; k < to; k++) { await save(k * 2, "cover-" + String(k).padStart(4, "0")); film.done++; } } catch (e) { film.error = String(e.stack ?? e); }
    },
    async part(from, to) {
      try { lead(from); for (let k = from; k < to; k++) { await save(k); film.done++; } } catch (e) { film.error = String(e.stack ?? e); }
    }
  };
  return film;
}
