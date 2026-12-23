import * as THREE from "three";
import { createNavControls } from "/assets/js/nav-controls.mjs";
import { load, loadStorm, createScene, DECK, TALL } from "./scene.js";
import { LAST, NATURAL, PEOPLE, between, dayNumber, yearOf, seasonOf, seasonMove, say as date, clock, acresText } from "./model.js";

const $ = (id) => document.getElementById(id);
const { min, max, floor, round, hypot, PI, sin, cos, exp, log } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const RAD = PI / 180, whole = (n) => round(n).toLocaleString("en-US");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SEASON = 214; // days from April 1 through October 31

export async function start(onStep) {
  const data = await load(onStep), { facts, starts, names, lines } = data;
  const root = $("experience"), canvas = $("view"), labels = $("labels");
  root.hidden = false;
  const world = createScene(canvas, data), { camera, uniforms: U, ground } = world;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)"), ask = new URLSearchParams(location.search);
  if (ask.has("shot")) root.classList.add("shot");
  const say = (t) => { $("say").textContent = t; };

  const N = facts.starts.natural, P = facts.starts.people, B = facts.burns, S = facts.storm, MIDNIGHT = S.midnight, STORM_END = (S.frames - 1) * S.step;
  const stormDay = facts.starts.storm_day.index, sqmi = (km2) => whole(km2 * 0.386102);

  // What each view sets. Where looks from: degrees clockwise from north, degrees above level, distance and the point in the middle, in kilometers.
  const VIEWS = {
    years: { name: "33 years of starts", from: [236, 13, 1080, [0, 138, 0]], set: { rise: 1, fold: 0, span: LAST, flare: 70, heat: 0.62, scar: 0, count: 0, glow: 0.80, few: 1, edge: 0.32, face: 0.035, storm: 0, daylight: 0, road: 1 }, pace: 340,
      text: `<p>Each light is one recorded wildfire start. It appears on the ground where the fire was, then rises as the years pass, so the highest lights are the oldest.</p><p>Starts by people build columns over the same towns and highways. Half of them fit on ${P.half_land_pct}% of Utah's land. Half of the natural starts need ${N.half_land_pct}%.</p>` },
    season: { name: "One fire season", from: [236, 9, 1080, [0, 138, 0]], set: { rise: 1, fold: 0, span: SEASON, flare: 1.6, heat: 0.5, scar: 0, count: 0, glow: 1.5, few: 1.5, edge: 0.6, face: 0.07, storm: 0, daylight: 0, road: 1 }, pace: 11,
      text: `<p>The full height is now seven months, April to October. Lightning storms show up as flat sheets, with many starts across the state in a day or two.</p><p>Half of all natural starts were found on ${whole(N.half_days)} days in 33 years. Half of the human-caused starts took ${whole(P.half_days)} days.</p>` },
    calendar: { name: "The calendar", from: [236, 9, 1080, [0, 138, 0]], set: { rise: 1, fold: 1, span: LAST, flare: 70, heat: 0.62, scar: 0, count: 0, glow: 0.62, few: 1, edge: 0, face: 0, storm: 0, daylight: 0, road: 1 }, pace: 340,
      text: `<p>All 33 years are folded into one, with January at the top and December at the bottom. Natural starts crowd into July and August. Starts by people begin in early spring and last into fall.</p><p>July 4 has ${whole(P.july_4)} starts by people, ${(P.july_4 / P.july_8_31_mean).toFixed(1)} times an average day later in July.</p>` },
    storm: { name: "August 17, 2024", from: [219, 23, 740, [-14, 10, 62]], set: { rise: 0, fold: 0, span: 1.2, flare: 0.05, heat: 0, scar: 0, count: 0, glow: 0, few: 1.7, edge: 0, face: 0, storm: 1, daylight: 0.2, road: 0.8 }, pace: 9,
      text: `<p>${N_word(facts.starts.storm_day.natural)} natural starts were found on this day, the most in one day since 2013. Sensors recorded ${whole(S.strikes_in_utah)} lightning strikes to the ground in Utah from 4 a.m. until 2 a.m. the next morning.</p><p>${S.starts_near[2000]} of the ${S.starts} starts had a strike within 2 km (1.2 miles) earlier that day. About a third of Utah's land was that close to one.</p>` },
    burned: { name: "Burned land", from: [205, 43, 960, [0, 0, 84]], set: { rise: 0, fold: 0, span: LAST, flare: 110, heat: 0, scar: 1, count: 1, glow: 0, few: 0.75, edge: 0.30, face: 0, storm: 0, daylight: 0.42, road: 0.9 }, pace: 340,
      text: `<p>Most starts stay small. The ${B.fires} large fires mapped here burned ${sqmi(B.km2_burned_at_least[0])} square miles at least once, ${(B.km2_burned_at_least[0] / 219885 * 100).toFixed(1)}% of Utah. About ${sqmi(B.km2_burned_at_least[1])} of those square miles burned two or more times.</p><p>The largest 1% of starts account for ${round(facts.starts.acres.top_1_pct_share)}% of the acres.</p>` },
  };
  function N_word(n) { return n === 43 ? "Forty-three" : whole(n); }
  const LARGE = ["MILFORD FLAT", "CLAY SPRINGS", "POLE CREEK", "EAST FORK", "BRIANHEAD", "DOLLAR RIDGE", "WESTSIDE COMPLEX", "SEELEY", "BIG POLE", "RATTLE COMPLEX (RATTLE)"];
  const PRETTY = { BRIANHEAD: "Brian Head", "RATTLE COMPLEX (RATTLE)": "Rattle Complex", "WESTSIDE COMPLEX": "Westside Complex" };
  const title = (t) => PRETTY[t] ?? t.toLowerCase().replace(/(^|[\s(-])\w/g, (c) => c.toUpperCase());

  // Everything that moves with the view is one list of numbers, so one curve carries the scene from any state to any other.
  const now = { ...VIEWS.years.set, day: LAST, minute: MIDNIGHT, dark: 0 };
  let view = "years", minute = 0, playing = false, dirty = 3, nav = null, flight = null, turn = null, picked = -1, busyStorm = false;
  const wake = (n = 2) => { dirty = max(dirty, n); };

  function daylight(m) { const h = (m + MIDNIGHT) / 60; return clamp((h - 6.1) / 1.6) * clamp((20.7 - h) / 1.6); }
  function apply() {
    U.uRise.value = now.rise;
    U.uFold.value = now.fold;
    U.uSpan.value = now.span;
    U.uNow.value = now.day;
    U.uFlare.value = now.flare;
    U.uKeep.value.z = now.dark;
    U.uYears.value = max(0.25, min(now.span, max(1, now.day)) / 365.25);
    U.uHeat.value = now.heat;
    U.uScar.value = now.scar;
    U.uCount.value = now.count;
    U.uGlow.value = now.glow;
    U.uFew.value = now.few;
    U.uStorm.value = world.sky ? now.storm : 0;
    U.uDaylight.value = now.daylight + (daylight(minute) * 0.36 + 0.04 - now.daylight) * now.storm;
    world.edgeInk.value = now.edge;
    world.faceInk.value = now.face;
    world.roadInk.setRGB(0.085, 0.085, 0.10).multiplyScalar(now.road);
    if (world.sky) world.sky.set(minute, playing ? 4.5 : 9, !reduce.matches);
    rings();
    wake();
  }

  // The time axis: one outline of Utah for each date, with its label beside the stack.
  const ticks = [];
  function rings() {
    const list = [], faint = now.fold < 0.05 && now.span < 1500 ? clamp(500 / now.span) ** 2 : 1; // many months in view would crowd the stack
    ticks.length = 0;
    const add = (a, strong, text) => { if (a < 0 || a > 1.0001) return; list.push([DECK + a * TALL, (strong ? 0.20 : 0.05) * now.rise * faint]); if (text) ticks.push({ y: DECK + a * TALL, text }); };
    if (now.rise > 0.05) {
      if (now.fold > 0.5) for (let m = 0; m < 12; m++) add(1 - seasonOf(dayNumber(2024, m + 1)), m % 3 === 0, m % 1 === 0 ? MONTHS[m] : "");
      else if (now.fold < 0.05 && now.span > 3000) for (let y = 1992; y <= 2024; y++) add((now.day - dayNumber(y)) / now.span, y % 5 === 0 || y === 1992, y % 5 === 0 || y === 1992 ? String(y) : "");
      else if (now.fold < 0.05 && now.span < 1500) for (let y = yearOf(max(0, now.day - now.span)), m = 0; y <= yearOf(min(now.day, LAST - 1)); m === 11 ? (y++, m = 0) : m++) add((now.day - dayNumber(y, m + 1)) / now.span, true, m ? MONTHS[m].slice(0, 3) : `Jan ${y}`);
    }
    world.setRings(list);
  }

  // Moving between views.
  let tween = null;
  function moveTo(goal, seconds) {
    goal = { dark: 0, ...goal };
    if (reduce.matches || seconds <= 0) { Object.assign(now, goal); apply(); return Promise.resolve(); }
    if (goal.span === SEASON && now.span > SEASON / 2 && now.span <= SEASON * 1.5 && Math.abs(goal.day - now.day) > 400) now.day = goal.day; // seasons years apart do not blend
    const inward = goal.span === SEASON && now.span > SEASON * 1.5, outward = goal.span === LAST && now.span > SEASON / 2 && now.span < LAST / 1.5;
    if (inward || outward && !now.dark) { const year = yearOf(inward ? goal.day - 1 : now.day - 40); U.uKeep.value.set(dayNumber(year), dayNumber(year + 1), now.dark); }
    return new Promise((done) => { tween?.done(); tween = { from: { ...now }, goal, t: 0, seconds, done, inward, season: inward || outward, middle: U.uKeep.value.x + 197 }; wake(); }); // about July 16
  }
  function stepTween(dt) {
    const w = tween;
    w.t = min(1, w.t + dt / w.seconds);
    const [far, dark] = w.season ? seasonMove(w.t, w.inward) : [w.t], k = ease(far);
    for (const [key, to] of Object.entries(w.goal)) {
      const a = w.from[key];
      now[key] = key === "span" || key === "flare" ? exp(log(a) + (log(to) - log(a)) * k) : a + (to - a) * k;
    }
    if (w.season) {
      now.dark = w.inward && w.t < 1 ? max(w.from.dark, dark) : dark;
      // The season that stays lit moves straight from its place in one stack to its place in the other.
      const place = (s) => (s.day - w.middle) / s.span, a = place(w.from);
      now.day = w.middle + (a + (place(w.goal) - a) * k) * now.span;
    }
    if (w.t >= 1) Object.assign(now, w.goal); // rounding can leave a value a hair off
    apply();
    read();
    if (w.t >= 1) { tween = null; w.done(); }
  }

  const wide = () => canvas.clientWidth > 900;
  function shift() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (root.classList.contains("touring")) camera.setViewOffset(w, h, 0, h * 0.085, w, h);
    else if (root.classList.contains("shot")) camera.clearViewOffset();
    else if (wide()) camera.setViewOffset(w, h, 172, h * 0.045, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.13, w, h);
  }
  function eye(from) {
    const [bearing, up, far, at] = from, target = new THREE.Vector3(...at), room = wide() && !root.classList.contains("touring") ? (canvas.clientWidth - 330) / canvas.clientHeight : camera.aspect;
    const d = far * max(1, 1.36 / max(0.3, room)) ** 0.96, a = bearing * RAD, h = up * RAD;
    return { target, position: new THREE.Vector3(target.x + sin(a) * cos(h) * d, target.y + sin(h) * d, target.z - cos(a) * cos(h) * d) };
  }
  // The camera swings around the target instead of cutting through the stack.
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
      bounds: new THREE.Box3(new THREE.Vector3(-300, 0, -350), new THREE.Vector3(300, 330, 350)),
      pick: (ray) => { const i = nearest(ray.ray); if (i >= 0) return world.where(i, new THREE.Vector3()); const { origin: o, direction: d } = ray.ray; return d.y < -0.02 && hypot(o.x - o.y / d.y * d.x, o.z - o.y / d.y * d.z) < 420 ? new THREE.Vector3(o.x - (o.y - 6) / d.y * d.x, 6, o.z - (o.y - 6) / d.y * d.z) : null; },
      fallbackDepth: () => camera.position.distanceTo(nav.controls.target), minAhead: 14, floor: (x, z) => ground(x, z), clearance: 5, minPolar: 0.02, maxPolar: PI - 0.02,
      home: () => eye(VIEWS[view].from),
      label: `3D map of Utah wildfire starts. ${VIEWS[view].name}. Arrow keys move, Home resets the view.`,
    });
    nav.controls.target.copy(target);
    camera.lookAt(target);
    nav.controls.addEventListener("change", () => wake());
    nav.controls.addEventListener("start", endTour);
  }

  // The time bar.
  const causes = [true, true, false];
  const track = $("time");
  let bars = [];
  const acresIn = new Array(33).fill(0);
  for (let i = 0; i < starts.n; i++) acresIn[yearOf(starts.day[i]) - 1992] += starts.acres(i);
  function drawBars() {
    const svg = $("bars"), w = max(60, svg.clientWidth), h = svg.clientHeight || 40;
    let html = "";
    if (view === "storm") {
      if (!world.sky) { svg.innerHTML = ""; return; }
      const n = S.frames - 1, counts = Array.from({ length: n }, (_, i) => world.sky.strikesBy((i + 1) * S.step) - world.sky.strikesBy(i * S.step)), top = max(...counts), each = w / n;
      bars = counts.map((c, i) => ({ text: `<b>${clock(i * S.step + MIDNIGHT)}</b><br>${whole(c)} strikes in Utah in 10 minutes` }));
      counts.forEach((c, i) => { const y = c / top * (h - 2); html += `<rect x="${(i * each + 0.4).toFixed(2)}" y="${(h - y).toFixed(2)}" width="${max(1, each - 0.8).toFixed(2)}" height="${y.toFixed(2)}" fill="#a99bff"/>`; });
    } else if (view === "burned") {
      const top = max(...acresIn), each = w / 33;
      bars = acresIn.map((a, i) => ({ text: `<b>${1992 + i}</b><br>${whole(a)} acres burned` }));
      acresIn.forEach((a, i) => { const tall = a / top * (h - 4); html += `<rect x="${(i * each + 1).toFixed(2)}" y="${(h - tall).toFixed(2)}" width="${(each - 2).toFixed(2)}" height="${tall.toFixed(2)}" rx="1" fill="#e0602a"/>`; });
    } else {
      const sets = [[facts.starts.natural.years, "#e8b030", "natural"], [facts.starts.people.years, "#e5482f", "by people"], [facts.starts.unknown.years, "#7f93b8", "cause not recorded"]].filter((_, i) => causes[i]);
      const sums = Array.from({ length: 33 }, (_, i) => sets.reduce((a, [y]) => a + y[i], 0)), top = max(1, ...sums), each = w / 33;
      bars = sums.map((_, i) => ({ text: `<b>${1992 + i}</b><br>${sets.map(([y, , word]) => `${whole(y[i])} ${word}`).join("<br>")}` }));
      for (let i = 0; i < 33; i++) {
        let y = h;
        sets.forEach(([v, ink], k) => { const tall = v[i] / top * (h - 4) - (k ? 1.5 : 0); if (tall <= 0) return; y -= tall + (k ? 1.5 : 0); html += `<rect x="${(i * each + 1).toFixed(2)}" y="${y.toFixed(2)}" width="${(each - 2).toFixed(2)}" height="${tall.toFixed(2)}" rx="1" fill="${ink}"/>`; });
      }
    }
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.innerHTML = html;
  }
  $("track").addEventListener("pointermove", (e) => {
    const r = $("bars").getBoundingClientRect(), i = floor((e.clientX - r.left) / r.width * bars.length);
    if (e.clientY > r.bottom + 2 || !bars[i]) { $("tip").style.display = "none"; return; }
    tip(bars[i].text, e.clientX, r.top - 14, true);
  });
  $("track").addEventListener("pointerleave", () => { $("tip").style.display = "none"; });
  function tip(html, x, y, over) {
    const t = $("tip");
    t.innerHTML = html;
    t.style.display = "block";
    const w = t.offsetWidth, h = t.offsetHeight;
    t.style.left = `${clamp(over ? x - w / 2 : x + 16, 8, root.clientWidth - w - 8)}px`;
    t.style.top = `${clamp(over ? y - h : y - h - 12, 8, root.clientHeight - h - 8)}px`;
  }

  // The words and counts that follow the time.
  let readAt = 0;
  function read(force) {
    const t = performance.now();
    if (!force && t - readAt < 60) return;
    readAt = t;
    const storm = view === "storm";
    track.value = storm ? minute : now.day;
    const word = storm ? clock(minute + MIDNIGHT) : view === "season" ? date(min(LAST - 1, max(0, now.day - 1)), { month: "short", day: "numeric", year: "numeric" }) : date(min(LAST - 1, max(0, now.day - 1)), { month: "short", year: "numeric" });
    $("when").textContent = word;
    track.setAttribute("aria-valuetext", word);
    if (storm) {
      if (world.sky) { $("strike-count").textContent = whole(world.sky.strikesBy(minute)); $("found-count").textContent = `${world.sky.pins.filter((m) => m <= minute).length} of ${S.starts}`; }
      return;
    }
    const first = max(0, now.day - now.span);
    for (const b of $("causes").querySelectorAll("button")) b.querySelector("b").textContent = whole(between(starts, Number(b.dataset.cause), first, now.day));
    $("causes-note").textContent = view === "season" ? `Starts from ${date(first, { month: "long", day: "numeric" })} to ${date(min(LAST - 1, max(0, now.day - 1)))}` : now.day >= LAST ? "Starts from 1992 through 2024" : `Starts from 1992 to ${date(max(0, now.day - 1), { month: "long", year: "numeric" })}`;
    $("year-word").textContent = String(yearOf(min(LAST - 1, max(0, now.day - 40))));
  }

  function setPlay(on) {
    playing = on;
    $("play").classList.toggle("on", on);
    $("play").setAttribute("aria-label", on ? "Pause" : "Play");
    if (on) hidePick();
    apply();
  }
  $("play").addEventListener("click", () => {
    const go = !playing;
    endTour();
    if (go) {
      if (view === "storm") { if (minute >= STORM_END - 1) minute = 0; } else if (now.day >= LAST - 1) now.day = 0;
    }
    setPlay(go);
  });
  track.addEventListener("input", () => {
    endTour();
    setPlay(false);
    tween = null;
    Object.assign(now, VIEWS[view].set, { dark: 0 });
    if (view === "storm") minute = Number(track.value); else now.day = Number(track.value);
    apply();
    read(true);
  });
  const seasonEnd = (year) => dayNumber(year, 11);
  function pickYear(year) { endTour(); setPlay(false); hidePick(); say(`${year}`); moveTo({ day: seasonEnd(clamp(year, 1992, 2024)) }, 1.6).then(() => { read(true); share(); }); }
  $("year-back").addEventListener("click", () => pickYear(yearOf(now.day - 40) - 1));
  $("year-on").addEventListener("click", () => pickYear(yearOf(now.day - 40) + 1));
  for (const b of $("causes").querySelectorAll("button")) b.addEventListener("click", () => setCause(Number(b.dataset.cause), b.getAttribute("aria-checked") !== "true"));
  const causeMix = [1, 1, 0];
  function setCause(k, on) {
    causes[k] = on;
    $("causes").querySelector(`[data-cause="${k}"]`).setAttribute("aria-checked", String(on));
    if (reduce.matches) causeMix[k] = on ? 1 : 0;
    drawBars();
    hidePick();
    wake();
  }
  function stepCauses(dt) {
    let moving = false;
    for (let k = 0; k < 3; k++) {
      const to = causes[k] ? 1 : 0, d = to - causeMix[k];
      if (!d) continue;
      causeMix[k] = Math.abs(d) < 0.01 ? to : causeMix[k] + d * (1 - exp(-dt * 6));
      moving = true;
    }
    U.uCause.value.set(...causeMix);
    if (moving) wake();
  }
  U.uCause.value.set(...causeMix);

  // Opening a view.
  async function go(name, o = {}) {
    const v = VIEWS[name], seconds = o.seconds ?? 2.8;
    if (name === "storm" && !world.sky) {
      if (busyStorm) return false;
      busyStorm = true;
      note("Loading the storm…", 0);
      try { world.useStorm(await loadStorm(facts)); note(""); } catch (error) { console.error(error); note(error.message, 5000); return false; } finally { busyStorm = false; }
    }
    if (tour) note("");
    const before = view;
    view = name;
    root.dataset.view = name;
    setPlay(false);
    hidePick();
    for (const b of $("nav").querySelectorAll("[data-go]")) { b.setAttribute("aria-pressed", String(b.dataset.go === name)); if (b.dataset.go === name) $("nav").scrollLeft = b.offsetLeft - $("nav").offsetLeft - 40; }
    $("view-name").textContent = v.name;
    $("view-text").innerHTML = v.text;
    const storm = name === "storm";
    track.max = storm ? STORM_END : LAST;
    track.setAttribute("aria-label", storm ? "Time of day" : "Date");
    if (storm) minute = o.minute ?? 14 * 60 - MIDNIGHT;
    drawBars();
    const day = o.day ?? (storm ? stormDay + 1 : name === "season" ? seasonEnd(o.year ?? 2000) : LAST);
    if (storm || before === "storm") now.day = day; // a storm day and 33 years do not blend
    if (!o.quiet) { $("view-name").focus({ preventScroll: true }); say(v.name); }
    nav?.setEnabled(false);
    await Promise.all([moveTo({ ...v.set, day }, seconds), o.still ? null : fly(o.from ?? v.from, seconds)]);
    if (view !== name) return false;
    if (!tour) setNav();
    read(true);
    share();
    return true;
  }
  function share() {
    if (tour) return;
    const u = new URL(location.href);
    const keep = u.searchParams.has("local") ? "&local" : "";
    u.search = `?view=${view}${view === "season" ? `&year=${yearOf(now.day - 40)}` : ""}${keep}`;
    history.replaceState(null, "", u);
  }
  for (const b of $("nav").querySelectorAll("[data-go]")) b.addEventListener("click", () => { endTour(); go(b.dataset.go); });

  let noteTimer = 0;
  function note(text, ms) {
    clearTimeout(noteTimer);
    $("caption").textContent = text;
    $("caption").classList.toggle("on", Boolean(text));
    if (ms) noteTimer = setTimeout(() => $("caption").classList.remove("on"), ms);
  }

  // Finding the start under the pointer.
  const spot = new THREE.Vector3(), aim = new THREE.Vector3();
  function nearest(ray, reach = 9) {
    if (view === "storm" || now.glow < 0.1) return -1;
    let best = -1, score = reach / canvas.clientHeight * 2 * Math.tan(camera.fov * RAD / 2); // the pointer's reach as a slope
    for (let i = 0; i < starts.n; i++) {
      if (!causes[starts.cause[i]] || !world.where(i, spot)) continue;
      aim.subVectors(spot, ray.origin);
      const along = aim.dot(ray.direction);
      if (along <= 1) continue;
      const off = Math.sqrt(max(0, aim.lengthSq() - along * along)) / along;
      if (off < score) { score = off; best = i; }
    }
    return best;
  }
  const caster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function under(e, reach) {
    const r = canvas.getBoundingClientRect();
    caster.setFromCamera(ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
    return nearest(caster.ray, reach);
  }
  function hidePick() { if (picked < 0) return; picked = -1; world.thread(null); $("tip").style.display = "none"; canvas.classList.remove("over"); wake(); }
  function showPick(i, e) {
    picked = i;
    const at = world.where(i, new THREE.Vector3());
    world.thread(at, world.startAt(i)[1]);
    canvas.classList.add("over");
    const m = starts.minute[i], kind = facts.starts.kinds[starts.kind[i]], cause = starts.cause[i] === NATURAL ? "Natural cause" : starts.cause[i] === PEOPLE ? `People: ${kind.startsWith("Missing") ? "no detail recorded" : kind.toLowerCase()}` : "Cause not recorded", a = starts.acres(i);
    tip(`${names[i] ? `<b>${title(names[i])}</b><br>` : ""}${date(starts.day[i])}${m === 65535 ? "" : `, ${clock(m)}`}<br>${cause}<br>${acresText(a)} ${a > 0.95 && a < 1.05 ? "acre" : a < 0.1 ? "acre" : "acres"}`, e.clientX, e.clientY);
    wake();
  }
  let hover = null, press = null;
  canvas.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !e.buttons) hover = e; else if (e.buttons) hidePick(); });
  canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { hover = null; hidePick(); } });
  canvas.addEventListener("pointerdown", (e) => { press = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener("pointerup", (e) => {
    if (!press || e.pointerType === "mouse" || hypot(e.clientX - press.x, e.clientY - press.y) > 8 || performance.now() - press.t > 400) return;
    const i = under(e, 20);
    if (i >= 0) showPick(i, e); else hidePick();
  });
  canvas.addEventListener("wheel", () => { endTour(); hidePick(); }, { passive: true });

  // Labels on the ground, on the time axis and beside the busiest days.
  const tag = (kind, html) => { const el = document.createElement("span"); el.className = kind; el.innerHTML = html; labels.append(el); const t = { el, p: new THREE.Vector3(), wide: el.offsetWidth }; el.hidden = true; return t; };
  const write = (t, html) => { if (t.text === html) return; t.el.hidden = false; t.el.innerHTML = t.text = html; t.wide = t.el.offsetWidth; };
  const show = (t, x, y, on, side = 0) => { t.el.hidden = !on; if (on) t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${side < 0 ? "-100%" : side > 0 ? "0" : "-50%"}, -50%)`; };
  const towns = Object.entries(lines.towns).map(([n, [u, v]]) => { const t = tag("town", n), [x, z] = world.place(u, v); t.p.set(x, ground(x, z) + 3.5, z); return t; });
  const dates = Array.from({ length: 16 }, () => tag("date", "")), events = Array.from({ length: 3 }, () => tag("event", ""));
  const byTitle = new Map(Object.entries(names).map(([i, n]) => [n, Number(i)]));
  const fires = LARGE.filter((n) => byTitle.has(n)).map((n) => { const i = byTitle.get(n), t = tag("fire", `${title(n)}, ${yearOf(starts.day[i])}`), [x, y, z] = world.startAt(i); t.p.set(x, y + 7, z); t.day = starts.day[i]; return t; });
  // The days in one season with the most natural starts, and where on the map they were.
  const busiest = new Map();
  function busyDays(year) {
    if (busiest.has(year)) return busiest.get(year);
    const n = new Map();
    for (let i = 0; i < starts.n; i++) if (starts.cause[i] === NATURAL && yearOf(starts.day[i]) === year) n.set(starts.day[i], (n.get(starts.day[i]) ?? 0) + 1);
    const list = [];
    for (const [day, count] of [...n].sort((a, b) => b[1] - a[1])) { if (list.every((d) => Math.abs(d.day - day) > 9)) list.push({ day, count }); if (list.length === 3) break; }
    busiest.set(year, list);
    return list;
  }
  const CORNERS = (() => { const xs = world.outline.map((p) => p[0]), zs = world.outline.map((p) => p[1]), [a, b, c, d] = [min(...xs), max(...xs), min(...zs), max(...zs)]; return [[a, c], [b - 100, c], [b, c + 110], [b, d], [a, d]]; })();
  const v3 = new THREE.Vector3();
  function project(x, y, z) { v3.set(x, y, z).project(camera); return [(v3.x + 1) / 2 * canvas.clientWidth, (1 - v3.y) / 2 * canvas.clientHeight, v3.z < 1]; }
  function placeLabels() {
    const w = canvas.clientWidth, h = canvas.clientHeight, used = [];
    const free = (x, y, a, b) => { const box = [x - a, y - b, x + a, y + b]; if (used.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) return false; used.push(box); return true; };
    const quiet = root.classList.contains("shot"), base = CORNERS.map(([x, z]) => [...project(x, DECK + 120, z), x, z]).filter((c) => c[2]);
    const left = base.reduce((a, b) => (!a || b[0] < a[0] ? b : a), null), right = base.reduce((a, b) => (!a || b[0] > a[0] ? b : a), null);
    const list = !quiet && now.rise > 0.6 && left ? ticks : [];
    dates.forEach((t, i) => {
      const k = list[i];
      if (!k) { t.el.hidden = true; return; }
      write(t, k.text);
      const [x, y, ok] = project(left[3], k.y, left[4]);
      show(t, max(x - 10, t.wide + 6), y, ok && y > 66 && y < h - 96 && free(x - 40, y, 38, 8), -1);
    });
    const say3 = [];
    if (!quiet && now.rise > 0.9 && right && !tween) {
      if (view === "season") for (const d of busyDays(yearOf(now.day - 40))) { const a = (now.day - d.day - 0.5) / now.span; if (a > 0 && a < 1 && causes[NATURAL]) say3.push([a, `${d.count} natural starts<small>found on ${date(d.day, { month: "long", day: "numeric" })}</small>`]); }
      if (view === "calendar" && causes[PEOPLE] && now.day >= LAST) say3.push([1 - seasonOf(dayNumber(2024, 7, 4)), `July 4<small>${whole(P.july_4)} starts by people</small>`]);
    }
    events.forEach((t, i) => {
      const k = say3[i];
      if (!k) { t.el.hidden = true; return; }
      write(t, k[1]);
      const [x, y, ok] = project(right[3], DECK + k[0] * TALL, right[4]), edge = wide() && !root.classList.contains("touring") ? w - 356 : w - 8;
      const x2 = min(x + 14, edge - t.wide);
      show(t, x2, y, ok && y > 60 && y < h - 96 && free(x2 + t.wide / 2, y, t.wide / 2, 17), 1);
    });
    for (const t of fires) { const [x, y, ok] = project(t.p.x, t.p.y, t.p.z); show(t, x, y, !quiet && view === "burned" && !tween && now.day > t.day && ok && x > 60 && x < w - 60 && y > 66 && y < h - 96 && free(x, y, t.wide / 2 + 4, 9)); }
    for (const t of towns) { const [x, y, ok] = project(t.p.x, t.p.y, t.p.z); show(t, x, y, !quiet && ok && x > 30 && x < w - 30 && y > 66 && y < h - 96 && free(x, y, t.wide / 2 + 6, 9)); }
  }

  // The story: each part opens a view, runs time and turns the camera.
  let tour = 0;
  const wait = (s, id) => new Promise((done) => { const end = performance.now() + s * 1000, look = () => (tour !== id || performance.now() >= end ? done(tour === id) : setTimeout(look, 60)); look(); });
  function run(seconds, from, to, set) {
    if (reduce.matches) { set(to); apply(); read(true); return wait(6, tour); } // without motion, show the end and leave time to read
    return new Promise((done) => { runner = { t: 0, seconds, from, to, set, done }; wake(); });
  }
  let runner = null;
  function endTour() {
    if (!tour) return;
    tour = 0;
    runner = turn = null;
    root.classList.remove("touring");
    $("tour").setAttribute("aria-pressed", "false");
    $("tour").innerHTML = '<span class="long">Play the </span>story';
    note("");
    setCause(0, true);
    setCause(1, true);
    tween?.done(); tween = null; flight?.done(); flight = null;
    Object.assign(now, VIEWS[view].set, { dark: 0 });
    setPlay(false);
    setNav();
    shift();
    read(true);
    share();
  }
  $("tour").addEventListener("click", async () => {
    if (tour) { endTour(); return; }
    const id = tour = performance.now(), on = () => tour === id;
    root.classList.add("touring");
    $("tour").setAttribute("aria-pressed", "true");
    $("tour").textContent = "Stop";
    shift();
    setCause(2, false);
    const early = loadStorm(facts);
    early.catch(() => {});
    const day = (d) => { now.day = d; }, hour = (m) => { minute = m; };
    try {
      if (!await go("years", { quiet: true, day: 0, from: [250, 24, 620, [-10, 20, -40]], seconds: 2.4 }) || !on()) return;
      note("Each light is a recorded wildfire start, on the ground where the fire was. It rises as the years pass.");
      fly([232, 12, 1080, [0, 138, 0]], 15);
      playing = true;
      await run(17, 0, LAST, day);
      playing = false;
      if (!on()) return;
      turn = 2.2;
      note(`Starts by people keep coming back to the same places. Half of them fit on ${P.half_land_pct}% of Utah's land, and they stack into columns.`);
      setCause(NATURAL, false);
      if (!await wait(8.5, id)) return;
      note(`Natural starts, mostly from lightning, spread over about twice as much land. Their pattern is in time.`);
      setCause(PEOPLE, false);
      setCause(NATURAL, true);
      if (!await wait(6.5, id)) return;
      if (!await go("season", { quiet: true, seconds: 5, from: [246, 8, 1080, [0, 138, 0]] }) || !on()) return;
      turn = 2.2;
      note(`In one season, each storm is a flat sheet of starts. Half of all natural starts were found on ${N.half_days} days in 33 years.`);
      if (!await wait(9, id)) return;
      setCause(PEOPLE, true);
      if (!await go("calendar", { quiet: true, seconds: 5, from: [226, 8, 1080, [0, 138, 0]] }) || !on()) return;
      turn = 2.2;
      note(`Folded into one calendar, July 4 stands out with ${P.july_4} starts by people, ${(P.july_4 / P.july_8_31_mean).toFixed(1)} times an average day later in July.`);
      setCause(NATURAL, false);
      if (!await wait(9, id)) return;
      setCause(NATURAL, true);
      await early.catch(() => {});
      if (!await go("storm", { quiet: true, seconds: 4, minute: 8 * 60 - MIDNIGHT }) || !on()) return;
      note(`August 17, 2024. Sensors recorded ${whole(S.strikes_in_utah)} lightning strikes to the ground in Utah, and ${S.starts} natural starts were found.`);
      playing = true;
      turn = 1.6;
      await run(30, 8 * 60 - MIDNIGHT, 21.5 * 60 - MIDNIGHT, hour);
      playing = false;
      if (!on()) return;
      if (!await go("burned", { quiet: true, seconds: 4, day: 0, from: [205, 41, 1040, [0, 0, 60]] }) || !on()) return;
      note(`Most starts stay small. The largest 1% account for ${round(facts.starts.acres.top_1_pct_share)}% of the acres, and some land has burned four times or more.`);
      playing = true;
      turn = 1.4;
      await run(18, 0, LAST, day);
      playing = false;
      if (!await wait(5, id)) return;
      endTour();
      go("years");
    } catch (error) { console.error(error); endTour(); }
  });

  // Frames. The scene draws only when something changes. A slow graphics card gets fewer pixels.
  let last = performance.now(), slow = 0, quick = 0;
  const axis = new THREE.Vector3(0, 1, 0);
  function frame(t) {
    const raw = t - last, dt = min(0.05, raw / 1000);
    last = t;
    const moving = Boolean(tween || flight || runner || playing || nav?.busy);
    if (tween) stepTween(dt);
    if (flight) stepFlight(dt);
    else if (turn && tour && !reduce.matches) {
      const c = nav.controls.target;
      camera.position.sub(c).applyAxisAngle(axis, turn * RAD * dt).add(c);
      camera.lookAt(c);
      wake();
    } else if (!tour) nav?.update();
    if (runner) {
      const r = runner;
      r.t = min(1, r.t + dt / r.seconds);
      r.set(r.from + (r.to - r.from) * r.t);
      apply();
      read();
      if (r.t >= 1) { runner = null; r.done(); }
    } else if (playing && !tour) {
      if (view === "storm") { minute = min(STORM_END, minute + dt * VIEWS.storm.pace); if (minute >= STORM_END) setPlay(false); }
      else { now.day = min(LAST, now.day + dt * VIEWS[view].pace); if (now.day >= LAST) setPlay(false); }
      apply();
      read();
    }
    stepCauses(dt);
    if (hover && !moving && !tour) { const i = under(hover); if (i >= 0) { if (i !== picked) showPick(i, hover); else showPick(i, hover); } else hidePick(); hover = null; }
    if (dirty > 0) {
      dirty--;
      if (nav?.busy) wake();
      world.render();
      placeLabels();
      if (moving) {
        if (raw > 40) slow++; else if (raw < 24) quick++;
        if (slow > 24 && slow > quick && world.ratio > 0.8) { world.quality(max(0.75, world.ratio * 0.8)); slow = quick = 0; }
        if (quick > 200) slow = quick = 0;
      }
    }
    requestAnimationFrame(frame);
  }
  let shaped = "";
  function fit() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h || shaped === `${w} ${h}`) return;
    const first = !shaped;
    shaped = `${w} ${h}`;
    world.resize(w, h);
    shift();
    if (!first && !tour && !flight) { const v = eye(VIEWS[view].from); camera.position.copy(v.position); nav?.controls.target.copy(v.target); camera.lookAt(v.target); }
    camera.updateProjectionMatrix();
    drawBars();
    wake();
  }
  new ResizeObserver(fit).observe(root);
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); note("The graphics card stopped drawing the scene. Reload the page to go on.", 0); });

  fit();
  const opening = eye(VIEWS.years.from);
  camera.position.copy(opening.position);
  camera.lookAt(opening.target);
  setNav();
  apply();
  $("intro").hidden = true;
  window.fires = { world, go, now, starts, VIEWS, wake, apply, eye, setCause, facts, get state() { return { view, minute, playing, tour: Boolean(tour), picked, causes: [...causes] }; }, setMinute: (m) => { minute = m; apply(); read(true); }, look: (from) => { const v = eye(from); camera.position.copy(v.position); nav.controls.target.copy(v.target); camera.lookAt(v.target); wake(4); } };
  requestAnimationFrame(frame);
  const first = ask.get("view");
  await go(Object.hasOwn(VIEWS, first ?? "") ? first : "years", { seconds: 0, quiet: true, year: clamp(Number(ask.get("year")) || 2000, 1992, 2024) });
}
