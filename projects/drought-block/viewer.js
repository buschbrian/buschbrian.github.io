import * as THREE from "three";
import { createNavControls } from "/assets/js/nav-controls.mjs";
import { load, createScene } from "./scene.js";
import { CLASSES, COLS, DEEP, INKS, ROWS, WIDE, WORDS, core as coreOf, dateOf, runsOf, say as date, weekOf } from "./model.js";

const $ = (id) => document.getElementById(id);
const { min, max, floor, round, hypot, PI, sin, cos, exp, log } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const RAD = PI / 180, whole = (n) => round(n).toLocaleString("en-US"), pct = (n) => `${n > 0 && n < 0.95 ? n.toFixed(1) : round(n)}%`;
const SHORT = { year: "numeric", month: "short", day: "numeric" };

export async function start(onStep) {
  const ask = new URLSearchParams(location.search), small = matchMedia("(pointer: coarse) and (max-width: 1100px)").matches || (navigator.deviceMemory ?? 8) < 4;
  const tier = ask.get("tier") ?? (small ? "low" : "high");
  const data = await load(onStep, tier), { facts, shares, play } = data, LAST = facts.weeks - 1;
  const root = $("experience"), canvas = $("view"), labels = $("labels");
  root.hidden = false;
  const world = createScene(canvas, data, tier), { camera, kit, size } = world;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  if (ask.has("shot")) root.classList.add("shot");
  if (tier !== "high") $("cell-size").textContent = "8 km wide and 4 weeks tall";
  const say = (t) => { $("say").textContent = t; };
  const at = (day) => weekOf(facts, day);

  // The highest week for a class between two dates, by share of land.
  function peak(cls, from, to) { let best = from; for (let w = from; w <= to; w++) if (shares.west(cls, w) > shares.west(cls, best)) best = w; return [best, shares.west(cls, best)]; }
  const mass = (year) => facts.masses.find((m) => m.first.startsWith(year));
  const named = { a: mass("2002"), b: facts.masses.find((m) => m.last.startsWith("2017")), c: mass("2018"), d: mass("2020"), e: mass("2024") };
  const over = (m, ...codes) => pct(codes.reduce((a, c) => a + (m.states[c] ?? 0), 0));
  const story = (m, more) => {
    const [w, s] = peak(3, at(m.first), at(m.last)), open_ = m.last === facts.last;
    return `<p>One connected mass of D3 or worse ${open_ ? `began on ${date(facts, at(m.first))} and is still there in the last map, ${m.weeks} weekly maps in all` : `runs ${m.weeks} weeks, from ${date(facts, at(m.first))} to ${date(facts, at(m.last))}`}. At one time or another it covered ${pct(m.touched_share)} of the block.</p><p>${more(w, s)}</p>`;
  };
  const [top2, top2s] = peak(2, 0, LAST), [top4, top4s] = peak(4, 0, LAST);
  // Where looks from: degrees clockwise from north, degrees above level, distance, and the height of the point in the middle as a share of the block.
  const VIEWS = {
    all: { nav: "27 years", name: "27 years of maps", from: [207, 19, 575, 0.45], week: LAST, cls: 2,
      text: `<p>${whole(facts.weeks)} weekly maps, one on top of the other. The oldest is at the floor and ${date(facts, LAST)} is on top. The block opens with severe drought, D2, or worse as the solid part.</p><p>It was widest on ${date(facts, top2)}, when ${pct(top2s)} of the land was at D2 or worse. The buttons above peel the block down to D3 and stop at the largest masses.</p>` },
    y2002: { nav: "2002–05", name: "2002 to 2005", mass: named.a, from: [160, 21, 430, 0.08], cls: 3,
      text: story(named.a, (w, s) => `The cut opens at its widest week, ${date(facts, w)}, with ${pct(s)} of the land at D3 or worse.`) },
    y2012: { nav: "2012–17", name: "2012 to 2017", mass: named.b, from: [228, 23, 470, 0.33], cls: 3,
      text: story(named.b, (w, s) => `No other mass in the block lasts as long. ${over(named.b, "CA", "NV")} of it stands over California and Nevada. The cut opens at ${date(facts, w)}, with ${pct(s)} of the land at D3 or worse.`) },
    y2018: { nav: "2018", name: "2018", mass: named.c, from: [146, 24, 480, 0.38], cls: 3,
      text: story(named.c, (w, s) => `${over(named.c, "AZ", "UT", "CO", "NM")} of it stands over the Four Corners states. The cut opens at ${date(facts, w)}, with ${pct(s)} of the land at D3 or worse.`) },
    y2020: { nav: "2020–23", name: "2020 to 2023", mass: named.d, from: [207, 24, 520, 0.44], cls: 3,
      text: story(named.d, (w, s) => `It holds ${pct(named.d.share_of_all)} of all the D3 and D4 in the block. The cut opens at ${date(facts, w)}, with ${pct(s)} of the land at D3 or worse. A week earlier, D4 reached its own high of ${pct(top4s)}.`) },
    now: { nav: "Since 2024", name: "Since late 2024", mass: named.e, from: [200, 34, 480, 0.68], week: LAST, cls: 3,
      text: story(named.e, () => `The top is the last map, ${date(facts, LAST)}. ${pct(shares.west(2, LAST))} of the land is at D2 or worse, down from ${pct(shares.west(2, at("2026-08-04")))} on August 4.`) },
  };
  for (const v of Object.values(VIEWS)) if (v.week === undefined) v.week = peak(3, at(v.mass.first), at(v.mass.last))[0];

  let view = "all", week = LAST, cls = 2, shown = 2, playing = false, moving = 0, nav = null, flight = null, slide = null, still = 0, dirty = true, building = false;
  const wake = (ms = 160) => { still = max(still, performance.now() + ms); dirty = true; };

  let drawn = -1;
  function setWeek(w) {
    week = clamp(w, 0, LAST);
    const n = round(week);
    if (n !== drawn) { drawn = n; kit.setWeek(play.seek(n), n); read(); }
    wake();
  }
  function setClass(c) {
    cls = c;
    for (const b of $("classes").querySelectorAll("button")) b.setAttribute("aria-pressed", String(Number(b.dataset.class) === c));
    drawBars();
    read();
    wake(700);
  }
  $("classes").innerHTML = [1, 2, 3, 4].map((c) => `<button type="button" data-class="${c}" aria-pressed="false" aria-label="${CLASSES[c]}, ${WORDS[c]} drought${c < 4 ? ", or worse" : ""}"><i style="background: linear-gradient(90deg, ${INKS.slice(c).map((ink, i, l) => `${ink} ${i / l.length * 100}% ${(i + 1) / l.length * 100}%`).join(", ")})"></i>${CLASSES[c]}${c < 4 ? "+" : ""}</button>`).join("");
  for (const b of $("classes").querySelectorAll("button")) b.addEventListener("click", () => { setClass(Number(b.dataset.class)); share(); });

  // On a small screen the panel folds down to its title and the class buttons, so the block gets the room.
  const more = $("panel-more"), panel = $("panel");
  function fold(on) { panel.classList.toggle("folded", on); more.textContent = on ? "More" : "Less"; more.setAttribute("aria-expanded", String(!on)); }
  more.addEventListener("click", () => fold(!panel.classList.contains("folded")));
  fold(matchMedia("(max-width: 900px)").matches);
  matchMedia("(max-width: 900px)").addEventListener("change", (e) => fold(e.matches));

  function read() {
    const w = drawn, s = shares.west(cls, w);
    $("time").value = w;
    $("time").setAttribute("aria-valuetext", `${date(facts, w)}, ${pct(s)} of the land at ${CLASSES[cls]}${cls < 4 ? " or worse" : ""}`);
    $("when").innerHTML = `${date(facts, w, SHORT)}<small>${pct(s)} at ${CLASSES[cls]}${cls < 4 ? "+" : ""}</small>`;
    $("class-note").textContent = `${cls < 4 ? `Solid at ${CLASSES[cls]}, ${WORDS[cls]}, or worse.` : "Solid at D4, exceptional, only."} In the top map, ${s < 0.05 ? "none" : pct(s)} of the land qualifies.`;
    needle();
    if (sample) drawCore();
  }

  // The share of land through time, behind the slider.
  function drawBars() {
    const svg = $("bars"), w = max(60, svg.clientWidth), h = svg.clientHeight || 64, foot = h > 38 ? 13 : 0, x = (i) => (8 + i / LAST * (w - 16)).toFixed(1), y = (v) => ((h - foot) * (1 - v / 100)).toFixed(1);
    let html = "";
    const { mass } = VIEWS[view];
    if (mass) { const a = Number(x(at(mass.first))), b = Number(x(at(mass.last))); html += `<rect class="span" x="${a}" y="0" width="${(b - a).toFixed(1)}" height="${h - foot}"/>`; }
    for (let c = cls; c < 5; c++) {
      let d = `M${x(0)} ${y(0)}`;
      for (let i = 0; i <= LAST; i += 2) d += `L${x(i)} ${y(shares.west(c, i))}`;
      html += `<path d="${d}L${x(LAST)} ${y(0)}Z" fill="${INKS[c]}"/>`;
    }
    html += `<path d="M${x(0)} ${y(0)}H${x(LAST)}" stroke="#2a2017" stroke-opacity=".5"/>`;
    if (foot) for (let year = 2000; year <= 2025; year += 5) html += `<text x="${x(max(0, at(`${year}-01-04`)))}" y="${h - 1}" text-anchor="${year === 2000 ? "start" : "middle"}">${year}</text>`;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.innerHTML = `${html}<rect id="later" y="0" height="${h - foot}"/><path id="needle"/><circle id="knob" r="5.5"/>`;
    needle();
  }
  function needle() { const n = $("needle"); if (!n) return; const w = max(60, $("bars").clientWidth), h = $("bars").clientHeight, x = (8 + drawn / LAST * (w - 16)).toFixed(1); const foot = h > 38 ? h - 13 : h; n.setAttribute("d", `M${x} 0V${foot}`); $("later").setAttribute("x", x); $("later").setAttribute("width", max(0, w - 8 - x)); $("knob").setAttribute("cx", x); $("knob").setAttribute("cy", foot); }

  // Moving the camera around the block.
  const wide = () => canvas.clientWidth > 900;
  let lift = 0;
  function shift() {
    const w = canvas.clientWidth;
    world.view.x = root.classList.contains("shot") ? -0.17 : wide() ? 165 / w : 0;
    const h = canvas.clientHeight, top = $("top").getBoundingClientRect().bottom, foot = panel.getBoundingClientRect().top;
    lift = root.classList.contains("shot") ? 0 : wide() ? 0.055 : clamp(0.5 - (top + foot) / 2 / h, 0, 0.3); // the middle of the space between the buttons and the panel
    if (world.view.y === 0 || reduce.matches) world.view.y = lift;
    wake();
  }
  function eye([bearing, up, far, share]) {
    const target = new THREE.Vector3(0, share * size.y, 0), w = canvas.clientWidth, h = canvas.clientHeight, room = wide() && !root.classList.contains("shot") ? (w - 330) / h : w / h;
    const d = far * max(1, (wide() ? 1.12 : 1) / max(0.3, room)) ** 0.95, a = bearing * RAD, e = up * RAD;
    return { target, position: new THREE.Vector3(target.x + sin(a) * cos(e) * d, target.y + sin(e) * d, target.z - cos(a) * cos(e) * d) };
  }
  const polar = (p, t) => { const v = p.clone().sub(t), d = v.length(); return { d, up: Math.asin(clamp(v.y / d, -1, 1)), a: Math.atan2(v.x, -v.z) }; };
  function fly(from, seconds) {
    const to = eye(from), t0 = nav ? nav.controls.target.clone() : to.target.clone(), a = polar(camera.position, t0), b = polar(to.position, to.target);
    let swing = b.a - a.a;
    swing -= round(swing / (2 * PI)) * 2 * PI;
    return new Promise((done) => { flight?.done(); flight = { t: 0, seconds: reduce.matches ? 0 : seconds, a, b, swing, t0, t1: to.target, done }; wake(); });
  }
  function stepFlight(dt) {
    const f = flight;
    f.t = f.seconds ? min(1, f.t + dt / f.seconds) : 1;
    const k = ease(f.t), target = f.t0.clone().lerp(f.t1, k), d = exp(log(f.a.d) + (log(f.b.d) - log(f.a.d)) * k), up = f.a.up + (f.b.up - f.a.up) * k, a = f.a.a + f.swing * k;
    camera.position.set(target.x + sin(a) * cos(up) * d, target.y + sin(up) * d, target.z - cos(a) * cos(up) * d);
    camera.lookAt(target);
    nav?.controls.target.copy(target);
    wake();
    if (f.t >= 1) { flight = null; f.done(); }
  }
  function setNav() {
    nav?.dispose();
    const target = nav ? nav.controls.target.clone() : eye(VIEWS[view].from).target;
    nav = createNavControls(camera, canvas, {
      bounds: new THREE.Box3(new THREE.Vector3(-130, 0, -160), new THREE.Vector3(130, size.y * 1.2, 160)),
      pick: (ray) => { const r = canvas.getBoundingClientRect(), p = ray.ray.at(1, new THREE.Vector3()).project(camera); return hit((p.x + 1) / 2 * r.width, (1 - p.y) / 2 * r.height); },
      fallbackDepth: () => camera.position.distanceTo(nav.controls.target), minAhead: 8, floor: () => 0, clearance: 2, minPolar: PI / 2 + 0.01, maxPolar: PI - 0.02, // the angle of the line of sight from straight up, so the view stays level or looks down

      home: () => eye(VIEWS[view].from),
      label: `3D block of weekly drought maps. ${VIEWS[view].name}. Arrow keys move, Home resets the view.`,
    });
    nav.controls.target.copy(target);
    camera.lookAt(target);
    nav.controls.addEventListener("change", () => wake());
  }
  function hit(x, y) { const p = world.pick(x, y); if (!p || (p.y < 1 && Math.max(Math.abs(p.x) / size.x, Math.abs(p.z) / size.z) > 1)) return null; return p; }

  function setPlay(on) {
    playing = on;
    $("play").classList.toggle("on", on);
    $("play").setAttribute("aria-label", on ? "Pause" : "Play");
    if (on) { slide = null; hideTip(); } else { setWeek(round(week)); share(); }
  }
  $("play").addEventListener("click", () => { if (!playing && week >= LAST) setWeek(0); setPlay(!playing); });
  $("time").addEventListener("input", () => { slide = null; if (playing) setPlay(false); setWeek(Number($("time").value)); });
  $("time").addEventListener("change", () => share());
  $("time").addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = $("time").getBoundingClientRect(), w = round(clamp((e.clientX - r.left - 8) / (r.width - 16)) * LAST);
    tip(`<b>${date(facts, w, SHORT)}</b><br>${pct(shares.west(cls, w))} at ${CLASSES[cls]}${cls < 4 ? " or worse" : ""}`, e.clientX - 16, r.top);
  });
  $("time").addEventListener("pointerleave", hideTip);

  $("nav").innerHTML = Object.entries(VIEWS).map(([k, v]) => `<button type="button" data-go="${k}" aria-pressed="false">${v.nav}</button>`).join("");
  for (const b of $("nav").querySelectorAll("button")) b.addEventListener("click", () => go(b.dataset.go));
  async function go(name, o = {}) {
    const v = VIEWS[name], seconds = o.seconds ?? 2.6;
    view = name;
    if (playing) setPlay(false);
    hideTip();
    for (const b of $("nav").querySelectorAll("button")) { b.setAttribute("aria-pressed", String(b.dataset.go === name)); if (b.dataset.go === name) $("nav").scrollLeft = b.offsetLeft - $("nav").offsetLeft - 40; }
    $("view-name").textContent = v.name;
    $("view-text").innerHTML = v.text;
    panel.scrollTop = 0;
    if (!o.quiet) panel.classList.remove("core-open");
    if (!o.quiet) { $("view-name").focus({ preventScroll: true }); say(v.name); }
    setClass(o.cls ?? v.cls);
    const to = o.week ?? v.week;
    if (reduce.matches || seconds <= 0) setWeek(to); else slide = { t: 0, seconds, from: week, to };
    nav?.setEnabled(false);
    await fly(v.from, seconds);
    if (view !== name) return;
    setNav();
    share();
  }
  function share() {
    const u = new URL(location.href), q = new URLSearchParams({ view });
    if (cls !== VIEWS[view].cls) q.set("class", `D${cls}`);
    if (round(week) !== VIEWS[view].week && !slide && !building) q.set("week", dateOf(facts, week).toISOString().slice(0, 10));
    if (sample) q.set("core", `${sample.x},${sample.y}`);
    for (const k of ["tier", "debug", "shot"]) if (ask.has(k)) q.set(k, ask.get(k));
    u.search = q;
    history.replaceState(null, "", u);
  }

  // The core sample.
  let sample = null;
  const basinName = (n) => (/basins?$/i.test(n) ? n : `${n} basin`);
  const cities = Object.entries(facts.cities).sort((a, b) => a[0].localeCompare(b[0]));
  $("core-city").innerHTML += cities.map(([n]) => `<option>${n}</option>`).join("");
  $("core-city").addEventListener("change", () => { const c = facts.cities[$("core-city").value]; if (c) drill(floor(c[0] / 2), floor(c[1] / 2), $("core-city").value); else drill(null); });
  $("core-close").addEventListener("click", () => { drill(null); canvas.focus({ preventScroll: true }); });
  function drill(x, y, city = "") {
    if (x !== null && (x < 0 || y < 0 || x >= COLS || y >= ROWS || !(data.edge[y * COLS + x] > 0))) return;
    sample = x === null ? null : { x, y, city, list: coreOf(data.weeks, x, y), basin: data.basinAt(x, y) - 1 };
    $("core-body").hidden = $("core-close").hidden = !sample;
    $("core-hint").hidden = Boolean(sample);
    panel.classList.toggle("core-open", Boolean(sample)); // the story steps aside so the whole core fits
    if (sample) { panel.scrollTop = 0; if (nav) fold(false); hideTip(); }
    if (!city) $("core-city").value = "";
    if (!sample) { $("core-name").textContent = "Core sample"; kit.setCore(null); share(); wake(); return; }
    const [px, pz] = kit.place(x * 2 + 1, y * 2 + 1), basin = facts.basins[sample.basin], r = runsOf(sample.list, 2), r3 = runsOf(sample.list, 3);
    kit.setCore(sample.list, px, pz);
    $("core-name").textContent = city || (basin ? basinName(basin.name) : "Core sample");
    const span = (q) => (q.longest ? `${q.longest} weeks` : "none");
    $("core-facts").innerHTML = `${city && basin ? `<dt>Basin</dt><dd>${basin.name}</dd>` : ""}<dt>Weeks at D2 or worse</dt><dd>${pct(r.share)}</dd><dt>Weeks at D3 or worse</dt><dd>${pct(r3.share)}</dd><dt>Longest run at D2 or worse</dt><dd>${span(r)}</dd>${r.longest ? `<dd class="dates">${date(facts, r.from, SHORT)} to ${r.to === LAST ? "now, still going" : date(facts, r.to, SHORT)}</dd>` : ""}`;
    $("core-chart").setAttribute("aria-label", `Drought class at this place in every week, one row for each year from 2026 at the top to 2000 at the bottom. ${pct(r.share)} of weeks were at D2 or worse. The longest run was ${span(r)}.`);
    drawCore();
    if (!wide()) panel.scrollTop = $("core").offsetTop; // a small panel opens at the core itself
    flag.el.hidden = false;
    flag.el.textContent = city || "Core sample";
    flag.wide = flag.el.offsetWidth;
    share();
    wake();
  }
  // One row for each year with the newest on top, like the block, and one step to the right for each week.
  const slots = Array.from({ length: facts.weeks }, (_, w) => { const d = dateOf(facts, w), y = d.getUTCFullYear(); return [y, floor((d - Date.UTC(y, 0, 1)) / 604800000)]; });
  const CHART = { left: 34, top: 16, step: 4.6, row: 9.2 };
  function drawCore() {
    const c = $("core-chart"), ratio = min(3, devicePixelRatio || 1), W = 280, H = 270;
    if (c.width !== W * ratio) { c.width = W * ratio; c.height = H * ratio; }
    const g = c.getContext("2d");
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, W, H);
    g.font = "10.5px Bahn, sans-serif";
    g.fillStyle = "#5f4c39";
    ["Jan", "Apr", "Jul", "Oct"].forEach((m, i) => g.fillText(m, CHART.left + i * 13 * CHART.step, 10));
    for (let y = 2000; y <= 2026; y++) if (y % 5 === 0 && y < 2025 || y === 2026) { g.textAlign = "right"; g.fillText(y, CHART.left - 5, CHART.top + (2026 - y) * CHART.row + 8); g.textAlign = "left"; }
    slots.forEach(([y, k], w) => {
      const v = sample.list[w];
      g.globalAlpha = w > drawn ? 0.28 : 1;
      g.fillStyle = v ? INKS[v - 1] : "#ebe1cf";
      g.fillRect(CHART.left + k * CHART.step, CHART.top + (2026 - y) * CHART.row, CHART.step + 0.2, CHART.row - 1.2);
    });
    g.globalAlpha = 1;
    const [y, k] = slots[drawn];
    g.strokeStyle = "#2a2017";
    g.lineWidth = 1.5;
    g.strokeRect(CHART.left + k * CHART.step - 1, CHART.top + (2026 - y) * CHART.row - 1, CHART.step + 2, CHART.row + 0.8);
  }
  const weekAt = (e) => { const r = $("core-chart").getBoundingClientRect(), k = 280 / r.width, x = ((e.clientX - r.left) * k - CHART.left) / CHART.step, y = 2026 - floor(((e.clientY - r.top) * k - CHART.top) / CHART.row); return slots.findIndex(([a, b]) => a === y && b === floor(x)); };
  $("core-chart").addEventListener("pointermove", (e) => { const w = weekAt(e); $("core-read").textContent = w < 0 ? "" : `${date(facts, w, SHORT)}: ${nameOf(sample.list[w])}`; });
  $("core-chart").addEventListener("pointerleave", () => { $("core-read").textContent = ""; });
  $("core-chart").addEventListener("click", (e) => { const w = weekAt(e); if (w >= 0) { slide = null; if (playing) setPlay(false); setWeek(w); share(); } });
  const nameOf = (v) => (v ? `${CLASSES[v - 1]}, ${WORDS[v - 1]}` : "no drought or dryness");

  // The label under the pointer.
  function tip(html, x, y) {
    const t = $("tip");
    t.innerHTML = html;
    t.style.display = "block";
    t.style.left = `${clamp(x + 16, 8, root.clientWidth - t.offsetWidth - 8)}px`;
    t.style.top = `${clamp(y - t.offsetHeight - 12, 8, root.clientHeight - t.offsetHeight - 8)}px`;
  }
  function hideTip() { $("tip").style.display = "none"; hover = null; }
  let hover = null, press = null;
  const cellOf = (p) => { const [x, y] = kit.kilometers(p.x, p.z); return [clamp(floor(x / 2), 0, COLS - 1), clamp(floor(y / 2), 0, ROWS - 1)]; };
  function describe(p) {
    let [x, y] = cellOf(p);
    if (!(data.edge[y * COLS + x] > 0)) { // a cut wall sits right on the edge, so look one cell in
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [x + a, y + b]).find(([a, b]) => data.edge[b * COLS + a] > 0);
      if (!near) return "";
      [x, y] = near;
    }
    const b = data.basinAt(x, y) - 1, w = p.y < 0.3 ? drawn : clamp(floor(p.y / kit.week - 0.01), 0, drawn), v = p.y < 0.3 ? 0 : coreOf(data.weeks, x, y)[w];
    if (p.y < 0.3) return b >= 0 ? `<b>${basinName(facts.basins[b].name)}</b>` : "";
    return `<b>${date(facts, w)}</b><br>${nameOf(v)}${b >= 0 ? `<br>${basinName(facts.basins[b].name)}: ${pct(shares.basin(b, cls, w))} at ${CLASSES[cls]}${cls < 4 ? " or worse" : ""}` : ""}`;
  }
  canvas.addEventListener("pointermove", (e) => { hover = e.pointerType === "mouse" && !e.buttons ? e : null; if (e.buttons) $("tip").style.display = "none"; });
  canvas.addEventListener("pointerleave", hideTip);
  canvas.addEventListener("pointerdown", (e) => { press = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener("pointerup", (e) => {
    if (!press || hypot(e.clientX - press.x, e.clientY - press.y) > 6 || performance.now() - press.t > 400 || flight) return;
    const r = canvas.getBoundingClientRect(), p = hit(e.clientX - r.left, e.clientY - r.top);
    const near = spots.find((t) => t.on && Math.abs(e.clientX - r.left - t.on[0]) < t.wide / 2 && e.clientY - r.top > t.on[1] - 30 && e.clientY - r.top < t.on[1] + 10);
    if (near) { const [x, y] = facts.cities[near.name].map((v) => floor(v / 2)); $("core-city").value = near.name; drill(x, y, near.name); return; }
    if (p) { const [x, y] = cellOf(p); drill(x, y); }
  });
  canvas.addEventListener("wheel", hideTip, { passive: true });

  // Labels: cities on the cut face, years beside the block.
  const tag = (kind, html) => { const el = document.createElement("span"); el.className = kind; el.innerHTML = html; labels.append(el); const t = { el, wide: el.offsetWidth }; el.hidden = true; return t; };
  const show = (t, x, y, on, side = 0) => { t.el.hidden = !on; if (on) t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${side < 0 ? "-100%" : side > 0 ? "0" : "-50%"}, ${side ? "-50%" : "-100%"})`; };
  const spots = ["Seattle", "Portland", "Boise", "Salt Lake City", "Reno", "Los Angeles", "Phoenix", "Las Vegas", "Spokane", "Sacramento", "Grand Junction", "Fresno", "Tucson"].map((n) => ({ ...tag("city", n), name: n, at: kit.place(...facts.cities[n]) }));
  const years = Array.from({ length: 6 }, (_, i) => ({ ...tag("date", String(2000 + i * 5)), y: max(0, kit.heightOf((Date.UTC(2000 + i * 5, 0, 1) - Date.parse(facts.first)) / 604800000)) })), cut = tag("cut", ""), flag = tag("city flag", ""), span = tag("mass", "");
  const v3 = new THREE.Vector3();
  function project(x, y, z) { v3.set(x, y, z).project(camera); return [(v3.x + 1) / 2 * canvas.clientWidth, (1 - v3.y) / 2 * canvas.clientHeight, v3.z < 1]; }
  const hull = data.lines.ring.flat().map((p) => kit.place(...p));
  function placeLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight, used = [], floor_ = min($("clock").getBoundingClientRect().top, wide() ? Infinity : panel.getBoundingClientRect().top) - 8, high = kit.uniforms.uCut.value;
    const free = (x, y, a, b) => { const box = [x - a, y - b, x + a, y + b]; if (used.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) return false; used.push(box); return true; };
    const roof = $("top").getBoundingClientRect().bottom, inside = (x, y, tall = 10) => x > 20 && x < w - 20 && y - tall > roof && y < floor_;
    // The years stand beside the block's leftmost outline.
    let left = null;
    for (const [x, z] of hull) { const [px, , ok] = project(x, 0, z); if (ok && (!left || px < left[0])) left = [px, x, z]; }
    if (left) {
      const [x, y, ok] = project(left[1], high, left[2]), text = date(facts, drawn, SHORT);
      if (cut.text !== text) { cut.el.hidden = false; cut.el.textContent = cut.text = text; cut.wide = cut.el.offsetWidth; }
      const cx = max(x - 12, cut.wide + 8);
      show(cut, cx, y, ok && cx < x && inside(cx - cut.wide / 2, y) && free(cx - cut.wide / 2, y, cut.wide / 2 + 4, 10), -1);
      for (const t of years) { const [a, b, on] = project(left[1], t.y, left[2]), c = max(a - 12, t.wide + 8); show(t, c, b, on && t.y <= high && inside(c - 16, b) && free(c - t.wide / 2, b, t.wide / 2 + 4, 9), -1); }
    }
    // A line beside the years marks how long the mass in the text lasts, up to the cut.
    const { mass } = VIEWS[view], low = mass ? kit.heightOf(at(mass.first)) : Infinity;
    span.el.hidden = !left || low >= high;
    if (!span.el.hidden) {
      const [ax, ay] = project(left[1], low, left[2]), [bx, by] = project(left[1], min(high, kit.heightOf(at(mass.last) + 1)), left[2]);
      span.el.hidden = min(ax, bx) < 60; // at the edge of the screen the years take this place
      span.el.style.height = `${hypot(ax - bx, ay - by).toFixed(1)}px`;
      span.el.style.transform = `translate(${(bx - 8).toFixed(1)}px, ${by.toFixed(1)}px) rotate(${Math.atan2(bx - ax, ay - by).toFixed(4)}rad)`;
    }
    if (sample) { const [x, y, ok] = project(...((p) => [p[0], high, p[1]])(kit.place(sample.x * 2 + 1, sample.y * 2 + 1))); show(flag, x, y - 6, ok && inside(x, y, 26) && free(x, y - 12, flag.wide / 2 + 4, 13)); } else flag.el.hidden = true;
    const steep = camera.position.y - high > 0.2 * camera.position.distanceTo(nav?.controls.target ?? v3);
    for (const t of spots) { const [x, y, ok] = project(t.at[0], high, t.at[1]); const on = steep && ok && t.name !== sample?.city && inside(x, y, 26) && free(x, y - 12, t.wide / 2 + 3, 13); show(t, x, y - 6, on); t.on = on ? [x, y] : null; }
  }

  // The clock: quick, plain frames while something moves, then finer ones that build up while it is still.
  let before = performance.now(), slow = 0, moveScale = tier === "high" ? 1.5 : 0.8, hovered = null;
  const FRAMES = 64;
  function fit(moves) {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = min(2, devicePixelRatio || 1), top = Math.sqrt((tier === "high" ? 4.6e6 : 1.6e6) / (w * h));
    world.resize(w, h, moves ? min(dpr, moveScale) : max(min(dpr, top), 0.6));
  }
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = min(0.1, (t - before) / 1000), gap = t - before;
    before = t;
    if (document.hidden) return;
    if (flight) stepFlight(dt); else nav?.update();
    if (slide) { slide.t = min(1, slide.t + dt / slide.seconds); setWeek(slide.from + (slide.to - slide.from) * ease(slide.t)); if (slide.t >= 1) { slide = null; share(); } }
    if (playing) { setWeek(week + dt * 34); if (week >= LAST) setPlay(false); }
    if (Math.abs(lift - world.view.y) > 0.0005) { world.view.y += (lift - world.view.y) * (1 - exp(-dt * 9)); wake(); }
    if (shown !== cls) { shown = reduce.matches || Math.abs(cls - shown) < 0.01 ? cls : shown + (cls - shown) * (1 - exp(-dt * 7)); kit.setClass(shown); wake(); }
    const moves = t < still;
    if (moves) {
      slow = slow * 0.9 + (gap > 21 ? 1 : gap < 18 ? -0.25 : 0);
      if (slow > 4) { moveScale = max(0.45, moveScale * 0.86); slow = 0; }
    }
    if (dirty || moves) { world.reset(); dirty = false; }
    fit(moves);
    if (moves || world.count < FRAMES) {
      if (!moves || t < still) world.draw();
      placeLabels();
    }
    if (hover && !moves && !press_()) { if (hover !== hovered) { hovered = hover; const r = canvas.getBoundingClientRect(), p = hit(hover.clientX - r.left, hover.clientY - r.top), html = p ? describe(p) : ""; if (html) tip(html, hover.clientX, hover.clientY); else $("tip").style.display = "none"; } }
  }
  const press_ = () => nav?.busy;

  $("about-open").addEventListener("click", () => $("about").showModal());
  $("about-close").addEventListener("click", () => $("about").close());
  $("about").addEventListener("click", (e) => { if (e.target === $("about")) $("about").close(); });
  addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.("select, dialog")) return;
    if (/^[1-4]$/.test(e.key)) { setClass(Number(e.key)); share(); }
    if (e.key === " " && !e.target.closest?.("button")) { e.preventDefault(); $("play").click(); }
    if (e.key === "[" || e.key === "]") { setWeek(round(week) + (e.key === "]" ? 1 : -1) * (e.shiftKey ? 52 : 1)); share(); }
  });
  new ResizeObserver(() => { shift(); drawBars(); if (!flight && !nav?.busy) wake(); }).observe(canvas);
  new ResizeObserver(shift).observe(panel);

  // How to move, until the first touch.
  const howto = $("howto"), quiet = () => { howto.classList.add("gone"); };
  howto.textContent = matchMedia("(pointer: coarse)").matches ? "Drag, pinch or tap the block" : "Drag to turn · Scroll to zoom · Click for a core sample";
  howto.hidden = false;
  for (const kind of ["pointerdown", "wheel", "keydown"]) root.addEventListener(kind, quiet, { once: true, passive: true });
  setTimeout(quiet, 12000);
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); location.reload(); });

  // Opening state, from the address when it has one.
  shift();
  const first = Object.hasOwn(VIEWS, ask.get("view")) ? ask.get("view") : "all", asked = /^D[1-4]$/.test(ask.get("class") ?? "") ? Number(ask.get("class")[1]) : undefined;
  const spot = /^(\d+),(\d+)$/.exec(ask.get("core") ?? "");
  if (/^\d+(\.\d+)?,-?\d+(\.\d+)?,\d+,0?\.\d+$/.test(ask.get("cam") ?? "")) VIEWS[first].from = ask.get("cam").split(",").map(Number);
  Object.assign(camera.position, eye(VIEWS[first].from).position);
  const opening = first === "all" && !reduce.matches && !ask.has("week") && !ask.has("shot") && !asked && !spot;
  shown = asked ?? VIEWS[first].cls;
  kit.setClass(shown);
  building = opening;
  requestAnimationFrame(frame);
  await go(first, { quiet: true, seconds: 0, cls: asked, week: !Number.isNaN(Date.parse(ask.get("week") ?? "")) ? at(ask.get("week")) : opening ? 0 : undefined });
  if (spot) {
    const [x, y] = spot.slice(1).map(Number), city = cities.find(([, c]) => floor(c[0] / 2) === x && floor(c[1] / 2) === y)?.[0] ?? "";
    $("core-city").value = city;
    drill(x, y, city);
  }
  if (opening) slide = { t: 0, seconds: 5, from: 0, to: LAST }; // the block builds itself once, from the floor up
  building = false;
  if (ask.has("debug")) window.__drought = { world, kit, data, VIEWS, go, get scale() { return moveScale; }, setWeek, setClass, drill };
}
