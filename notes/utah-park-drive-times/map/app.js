import { STEP, STEPS, load as loadRings, minutesAt, stepsFor } from "./rings.js";
import { createLayers } from "./layers.js";

const DATA = "/assets/data/day-13-";
const PARKS = ["Arches", "Bryce Canyon", "Canyonlands", "Capitol Reef", "Zion"];
const PARK_COLOR = ["#ff4d5e", "#ff9442", "#46b6ff", "#9d7bff", "#f067ff"];
const RAMP = ["#35507d", "#2b7191", "#22958a", "#5cc07f", "#f2d15c"];
const BG = "#0b0e13";
const LIMIT = STEP * STEPS;
const PER_DOT = 500;
const LABELLED = ["Salt Lake City", "St. George", "Moab", "Logan", "Ogden", "Provo", "Vernal", "Price", "Richfield", "Cedar City"];
const WORDS = ["at least one park", "at least two parks", "at least three parks", "at least four parks", "all five parks"];

const $ = s => document.querySelector(s);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const json = name => fetch(`${DATA}${name}.json`).then(r => { if (!r.ok) throw new Error(name); return r.json(); });
const hm = m => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
const short = m => (m === null ? "over 5 h" : m < 60 || m % 60 === 0 ? hm(m) : `${Math.floor(m / 60)} h ${m % 60}`);
const spoken = m => hm(m).replace(" h", m >= 120 ? " hours" : " hour").replace(" min", " minutes");
const pct = v => (v > 0 && v < 0.005 ? "under 1%" : v > 0.995 && v < 1 ? "over 99%" : `${Math.round(100 * v)}%`);
const tight = v => pct(v).replace("under ", "<").replace("over ", ">");
const esc = t => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mix = (a, b, t) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
  .toString(16).padStart(2, "0")).join("");
const about = n => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} million` : n >= 1000 ? (Math.round(n / 1000) * 1000).toLocaleString("en-US") : "fewer than 1,000");

// One park's ramp: its own color near the park, darker with each quarter hour.
const parkRamp = k => Array.from({ length: STEPS }, (_, i) => mix(mix(PARK_COLOR[k], "#ffffff", 0.12 * (1 - i / 6 > 0 ? 1 - i / 6 : 0)), "#2a3448", 0.76 * Math.pow(i / (STEPS - 1), 0.8)));

const state = { minutes: 270, count: 5, park: -1, from: null, times: null };
let map = null;   // set when the ArcGIS map is ready

async function start() {
  const early = Promise.all(["lakes", "rivers", "parks", "utah", "origins", "relief"].map(json));
  const ringsLoading = loadRings(`${DATA}map-rings.gz`);
  const [reach, townList, points] = await Promise.all(["reach", "towns", "points"].map(json));
  const pop = reach.population_2020;
  const towns = Object.fromEntries(townList.map(([name, , , people, times]) => [name, { name, people, times, xy: points.towns[name] }]));

  // The posted share of Utahns in reach at each step, for the present choice.
  const share = m => (m < STEP ? 0 : state.park >= 0 ? reach.people_within_by_park[PARKS[state.park]][m] / pop : reach.share_at_least_k[m][state.count - 1]);
  const target = () => (state.park >= 0 ? PARKS[state.park] : WORDS[state.count - 1]);

  // Time control and chart: one bar for each 15-minute step, as tall as the number of residents who come into reach.
  const chart = $("#chart"), slider = $("#minutes"), hours = $("#hours"), status = $("#status");
  const NS = "http://www.w3.org/2000/svg";
  const add = (tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v);
    if (text) e.textContent = text;
    return chart.appendChild(e);
  };
  const EDGE = 8;   // room for the handle and the last hour at the right end
  let bars = [], hand = null, W = 300, H = 60;
  const x = m => (m / LIMIT) * (W - EDGE);
  function draw() {
    W = Math.max(200, chart.clientWidth);
    const full = chart.clientHeight || 92;
    H = full - 24;
    chart.setAttribute("viewBox", `0 0 ${W} ${full}`);
    chart.replaceChildren();
    const gain = Array.from({ length: STEPS }, (_, i) => share((i + 1) * STEP) - share(i * STEP)), top = Math.max(...gain);
    const colors = state.park >= 0 ? parkRamp(state.park).map(c => mix(c, "#ffffff", 0.14)) : gain.map(() => RAMP[state.count - 1]);
    for (let h = 1; h <= 5; h++) {
      add("line", { class: "hour", x1: x(h * 60), x2: x(h * 60), y1: 6, y2: H });
      add("text", { x: h === 5 ? W : x(h * 60), y: H + 21, "text-anchor": h === 5 ? "end" : "middle" }, `${h} h`);
    }
    bars = gain.map((v, i) => {
      const h = Math.max(v > 0 ? 1.5 : 0, (v / top) * (H - 10));
      return add("rect", { class: "bar", x: x(i * STEP) + 0.75, width: x(STEP) - 1.5, y: H - h, height: h, fill: colors[i] });
    });
    add("line", { class: "base", x1: 0, x2: W - EDGE, y1: H, y2: H });
    hand = {
      past: add("line", { class: "past", x1: 0, y1: H, y2: H }),
      line: add("line", { class: "head-line", y1: 0, y2: H }),
      grip: add("circle", { class: "grip", r: 7, cy: H }),
    };
    chart.setAttribute("aria-label", `Residents of Utah who come into reach of ${target()} at each 15-minute step, up to 5 hours.` +
      (state.park < 0 && state.count === 5 ? " The tallest step is 4 hours 30 minutes: the share rises from 31% to 63%." : ""));
    moveHand(state.minutes);
  }
  function moveHand(m) {
    if (!hand) return;
    hand.past.setAttribute("x2", x(m));
    for (const a of ["x1", "x2"]) hand.line.setAttribute(a, x(m));
    hand.grip.setAttribute("cx", x(m));
    bars.forEach((b, i) => { b.style.opacity = i * STEP < m - 0.5 ? 1 : 0.3; });
    rowsEl.style.setProperty("--x", m / LIMIT);
  }

  // Key: five classes with the share of residents in each. Selecting one follows its edge.
  const key = $("#key");
  key.innerHTML = RAMP.map((c, i) => `<button type="button" data-count="${i + 1}" style="--c:${c}"><b></b>${["1 park", "2", "3", "4", "All 5"][i]}</button>`).join("");
  const keys = [...key.children];
  key.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) choose(-1, Number(b.dataset.count));
  });

  // One row for each park, on the same hours as the chart.
  const rowsEl = $("#rows");
  const rows = PARKS.map((park, k) => {
    const li = document.createElement("li");
    li.innerHTML = `<button type="button" class="row" aria-pressed="false" style="--c:${PARK_COLOR[k]}"><span class="name">${park}</span><span class="t">–</span><i></i><u></u><span class="sr-only"></span></button>`;
    rowsEl.append(li);
    const b = li.firstChild;
    b.addEventListener("click", () => choose(state.park === k ? -1 : k));
    b.addEventListener("pointerenter", () => map?.lift(k));
    b.addEventListener("pointerleave", () => map?.lift(-1));
    return { b, t: b.querySelector(".t"), line: b.querySelector("i"), note: b.querySelector(".sr-only") };
  });

  function apply() {
    const m = state.minutes;
    $("#time-out").textContent = hm(m);
    slider.value = m;
    slider.setAttribute("aria-valuetext", spoken(m));
    $("#answer").innerHTML = `<b>${esc(tight(share(m)))}</b> of Utahns can reach <b>${target()}</b>`;
    const gain = (share(m) - share(m - STEP)) * pop;
    $("#gain").innerHTML = gain < 1 ? "No one new at this step" : `<b>+${about(gain)}</b> people at this step`;
    keys.forEach((b, i) => {
      b.firstChild.textContent = tight(reach.share_at_least_k[m][i]);
      b.setAttribute("aria-pressed", String(state.park < 0 && state.count === i + 1));
      b.setAttribute("aria-label", `${pct(reach.share_at_least_k[m][i])} of Utahns: ${WORDS[i]}`);
    });
    if (state.times) {
      rows.forEach((r, k) => {
        const t = state.times[k], beyond = t === null || t > m;
        r.t.textContent = t === null ? "over 5 h" : hm(t);
        r.line.style.setProperty("--w", (t ?? LIMIT) / LIMIT);
        r.b.classList.toggle("beyond", beyond);
        r.b.classList.toggle("over", t === null);
        r.note.textContent = beyond ? ", longer than the selected drive time" : "";
      });
      $("#tally").innerHTML = tally(state.times);
    }
    map?.refresh();
  }
  function tally(times) {
    const n = times.filter(t => t !== null && t <= state.minutes).length;
    return `<b>${n === 5 ? "All five" : n === 0 ? "None" : n} of the parks</b> within ${hm(state.minutes)}`.replace("All five of the parks", "All five parks").replace("1 of the parks", "1 of the 5 parks").replace(/([234]) of the parks/, "$1 of the 5 parks").replace("None of the parks", "No park");
  }
  const announce = () => {
    const m = state.minutes;
    status.textContent = state.park >= 0 || state.count < 5
      ? `Within ${spoken(m)}: ${pct(share(m))} of Utahns can reach ${target()}.`
      : `Within ${spoken(m)}: ${pct(reach.share_at_least_k[m][4])} of Utahns can reach all five parks, ${pct(reach.share_at_least_k[m][0])} at least one.`;
  };

  // The map and the handle glide from one step to the next. `clock` is what the map shows, in minutes.
  let clock = 0, hand0 = state.minutes, frame = 0, last = 0, playing = false, sweep = null;
  const glide = now => {
    const dt = Math.min(64, now - (last || now));
    last = now;
    if (playing) {
      hand0 = Math.min(LIMIT, hand0 + dt * 0.032);
      const step = Math.min(LIMIT, Math.max(STEP, Math.floor(hand0 / STEP + 1e-6) * STEP));
      clock = hand0;
      if (step !== state.minutes) { state.minutes = step; apply(); }
      if (hand0 >= LIMIT) stop();
    } else {
      const ease = 1 - Math.exp(-dt / 70);
      hand0 += (state.minutes - hand0) * ease;
      if (Math.abs(state.minutes - hand0) < 0.4) hand0 = state.minutes;
      if (sweep) {
        const t = Math.min(1, (now - sweep) / 1300);
        clock = state.minutes * (1 - Math.pow(1 - t, 2.4));
        if (t === 1) sweep = null;
      } else {
        clock += (state.minutes - clock) * ease;
        if (Math.abs(state.minutes - clock) < 0.4) clock = state.minutes;
      }
    }
    moveHand(hand0);
    const more = map?.step(clock / STEP, now);
    frame = playing || sweep || more || hand0 !== state.minutes || clock !== state.minutes ? requestAnimationFrame(glide) : 0;
    if (!frame) last = 0;
  };
  const wake = () => {
    if (calm.matches) { hand0 = clock = state.minutes; sweep = null; }
    if (!frame) frame = requestAnimationFrame(glide);
  };
  const setMinutes = m => {
    state.minutes = Math.min(LIMIT, Math.max(STEP, Math.round(m / STEP) * STEP));
    sweep = null;
    apply();
    wake();
  };

  const playButton = $("#play");
  const setPlaying = on => {
    $("#play-text").textContent = on ? "Pause" : "Play";
    $("#play-icon").setAttribute("d", on ? "M2 1 H5 V11 H2 Z M7 1 H10 V11 H7 Z" : "M2 1 L11 6 L2 11 Z");
  };
  let stepper = 0;
  function stop() {
    if (!playing && !stepper) return;
    playing = false;
    clearInterval(stepper);
    stepper = 0;
    setPlaying(false);
    announce();
    saveHash();
  }
  playButton.addEventListener("click", () => {
    if (playing || stepper) return stop();
    setPlaying(true);
    if (calm.matches) {   // whole steps, no motion between them
      if (state.minutes >= LIMIT) setMinutes(STEP);
      stepper = setInterval(() => { setMinutes(state.minutes + STEP); if (state.minutes >= LIMIT) stop(); }, 700);
      return;
    }
    sweep = null;
    hand0 = state.minutes >= LIMIT ? 0 : state.minutes;
    playing = true;
    wake();
  });
  slider.addEventListener("input", () => { stop(); setMinutes(Number(slider.value)); });
  slider.addEventListener("change", () => { announce(); saveHash(); });
  let dragging = false;
  const drag = e => {
    const r = chart.getBoundingClientRect();
    const m = Math.min(LIMIT, Math.max(STEP, Math.round((((e.clientX - r.left) / (r.width - EDGE)) * LIMIT) / STEP) * STEP));
    if (m !== state.minutes) setMinutes(m);
  };
  hours.addEventListener("pointerdown", e => {
    if (e.button) return;
    stop();
    dragging = true;
    hours.setPointerCapture(e.pointerId);
    drag(e);
    slider.focus({ preventScroll: true, focusVisible: false });
    e.preventDefault();
  });
  hours.addEventListener("pointermove", e => dragging && drag(e));
  for (const type of ["pointerup", "pointercancel"]) hours.addEventListener(type, () => { if (dragging) { dragging = false; announce(); saveHash(); } });

  function choose(park, count = state.count) {
    state.park = park;
    state.count = count;
    document.documentElement.style.setProperty("--accent", park >= 0 ? mix(PARK_COLOR[park], "#ffffff", 0.2) : mix(RAMP[count - 1], "#ffffff", count < 4 ? 0.35 : 0));
    rows.forEach((r, k) => r.b.setAttribute("aria-pressed", String(k === park)));
    key.classList.toggle("off", park >= 0);
    draw();
    apply();
    if (map) { map.select(); sweep = playing ? null : performance.now(); }
    wake();
    announce();
    saveHash();
  }

  // Where the drives start. Towns have drive times worked out in advance; other places read them from the areas.
  const fromEl = $("#from"), msg = $("#from-msg");
  const brief = name => name.replace(/(miles?) (north|south)?(east|west)? of/, (_, m, a, b) => `${m} ${[a, b].map(d => d?.[0].toUpperCase() ?? "").join("")} of`);
  function setFrom(from, times) {
    state.from = from;
    state.times = times;
    fromEl.value = brief(from.name);
    msg.textContent = times.every(t => t === null) ? "This place is more than 5 h from every park, or outside the mapped area." : "";
    apply();
    map?.start();
    wake();
    saveHash();
  }
  const setTown = name => setFrom({ name, xy: towns[name].xy, town: true }, towns[name].times);
  const say = () => {
    status.textContent = `Drive times from ${state.from.name}: ` + PARKS.map((p, k) => `${p} ${state.times[k] === null ? "over 5 hours" : spoken(state.times[k])}`).join(", ") + ".";
  };
  const townXY = Object.values(towns);
  const nearest = ([px, py]) => {
    let best = null, d = Infinity;
    for (const t of townXY) { const q = Math.hypot(t.xy[0] - px, t.xy[1] - py); if (q < d) { d = q; best = t; } }
    return { town: best, meters: d };
  };
  const nameAt = xy => {
    const { town, meters } = nearest(xy), miles = Math.round(meters / 1609.34);
    if (miles < 3) return `Near ${town.name}`;
    const turn = (Math.atan2(xy[0] - town.xy[0], xy[1] - town.xy[1]) * 180) / Math.PI;
    return `${miles} miles ${["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round((turn + 360) / 45) % 8]} of ${town.name}`;
  };
  async function setPlace(xy, name = nameAt(xy), hidden = false) {
    const { parks } = await ringsLoading;
    setFrom({ name, xy, town: false, hidden }, minutesAt(parks, ...xy));
    say();
  }

  // Town picker. Matches rank: name starts with the text, then a word starts with it, then it appears
  // anywhere; ties go to the larger town. An empty box lists the largest towns.
  const listEl = $("#town-list");
  let matches = [], active = -1;
  function search(q) {
    q = q.trim().toLowerCase();
    const scored = townList.map(([n, , , p]) => {
      const low = n.toLowerCase();
      const score = !q ? 0 : low.startsWith(q) ? 0 : low.split(/[\s.-]+/).some(w => w.startsWith(q)) ? 1 : low.includes(q) ? 2 : 9;
      return { n, p, score };
    }).filter(t => t.score < 9);
    return scored.sort((a, b) => a.score - b.score || b.p - a.p).slice(0, 8);
  }
  function renderList(q) {
    matches = search(q);
    active = matches.length ? 0 : -1;
    const ql = q.trim().toLowerCase();
    const bold = n => {
      const i = ql ? n.toLowerCase().indexOf(ql) : -1;
      return i < 0 ? esc(n) : `${esc(n.slice(0, i))}<b>${esc(n.slice(i, i + ql.length))}</b>${esc(n.slice(i + ql.length))}`;
    };
    listEl.innerHTML = matches.length
      ? matches.map((t, i) => `<li role="option" id="town-opt-${i}" aria-selected="${i === active}" data-name="${esc(t.n)}"><span>${bold(t.n)}</span></li>`).join("")
      : '<li role="option" aria-disabled="true" aria-selected="false">No Utah town matches. Try another name, or select a place on the map.</li>';
    listEl.hidden = false;
    fromEl.setAttribute("aria-expanded", "true");
    highlight();
  }
  function highlight() {
    listEl.querySelectorAll("[data-name]").forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
    const li = listEl.querySelector(`#town-opt-${active}`);
    if (li) { fromEl.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
    else fromEl.removeAttribute("aria-activedescendant");
  }
  function closeList(revert) {
    listEl.hidden = true;
    fromEl.setAttribute("aria-expanded", "false");
    fromEl.removeAttribute("aria-activedescendant");
    if (revert) fromEl.value = brief(state.from?.name ?? "");
  }
  function pick(name) {
    closeList(false);
    setTown(name);
    say();
  }
  fromEl.addEventListener("focus", () => { fromEl.select(); renderList(""); });
  fromEl.addEventListener("input", () => renderList(fromEl.value));
  fromEl.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (listEl.hidden) return renderList(fromEl.value);
      if (matches.length) active = (active + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      highlight();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && matches[active]) pick(matches[active].n);
      else msg.textContent = "Pick a Utah city or town from the list.";
    } else if (e.key === "Escape") {
      closeList(true);
      fromEl.blur();
    }
  });
  fromEl.addEventListener("blur", () => closeList(true));
  listEl.addEventListener("mousedown", e => {
    e.preventDefault();  // keep focus in the box until the pick is made
    const li = e.target.closest("[data-name]");
    if (li) pick(li.dataset.name);
  });
  $("#locate").addEventListener("click", () => {
    if (!navigator.geolocation) return (msg.textContent = "This browser cannot share a location.");
    msg.textContent = "Finding your location…";
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        await mapReady;
        // The position is projected here in the browser. It is never sent, and saveHash leaves it out.
        setPlace(await map.project(coords.longitude, coords.latitude), "Your location", true);
      },
      () => (msg.textContent = "Your browser did not share your location. Type a town instead."),
      { timeout: 10000, maximumAge: 600000 },
    );
  });

  // The link keeps the time, the choice and the place: #t=270&from=Moab, #t=180&park=Zion, #t=240&count=3&at=12.3,-45.6
  let quiet = true;
  function saveHash() {
    if (quiet) return;
    const h = new URLSearchParams({ t: state.minutes });
    if (state.park >= 0) h.set("park", PARKS[state.park]);
    else if (state.count < 5) h.set("count", state.count);
    if (state.from.town) h.set("from", state.from.name);
    else if (!state.from.hidden) h.set("at", state.from.xy.map(v => (v / 1000).toFixed(1)).join());
    try { history.replaceState(null, "", "#" + h); } catch { /* Too many changes at once. The next one saves. */ }
  }
  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    const t = Number(h.get("t")), park = PARKS.indexOf(h.get("park")), count = Number(h.get("count"));
    if (t >= STEP && t <= LIMIT) state.minutes = Math.round(t / STEP) * STEP;
    state.park = park;
    state.count = count >= 1 && count <= 5 ? Math.round(count) : 5;
    const at = (h.get("at") ?? "").split(",").map(Number);
    if (towns[h.get("from")]) setTown(h.get("from"));
    else if (at.length === 2 && at.every(v => Number.isFinite(v) && Math.abs(v) < 700)) setPlace(at.map(v => v * 1000));
    else setTown("Salt Lake City");
    choose(state.park, state.count);
  }

  let mapDone;
  const mapReady = new Promise(done => (mapDone = done));
  readHash();
  hand0 = state.minutes;
  quiet = false;
  addEventListener("hashchange", () => { quiet = true; readHash(); quiet = false; });
  draw();
  new ResizeObserver(draw).observe(chart);

  if (document.documentElement.classList.contains("embed")) document.querySelectorAll(".links a").forEach(l => (l.target = "_top"));

  // The map. Everything above works before it loads.
  const [[lakes, rivers, parkShapes, utah, origins, relief], rings, picture] = await Promise.all([early, ringsLoading,
    fetch(`${DATA}map-relief.webp`).then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: "none" }))]);
  await customElements.whenDefined("arcgis-map");
  const load = m => $arcgis.import(`@arcgis/core/${m}.js`);
  const [ArcMap, FeatureLayer, Graphic, GraphicsLayer, Layer, BaseLayerViewGL2D, Extent, Polygon, Point, SpatialReference, reactiveUtils] =
    await Promise.all(["Map", "layers/FeatureLayer", "Graphic", "layers/GraphicsLayer", "layers/Layer", "views/2d/layers/BaseLayerViewGL2D",
      "geometry/Extent", "geometry/Polygon", "geometry/Point", "geometry/SpatialReference", "core/reactiveUtils"].map(load));

  // Albers centered on Utah, the same projection as the Day 4 map. All data arrives in it, in whole meters.
  const spatialReference = new SpatialReference({ wkt:
    'PROJCS["Utah Albers (NAD83)",GEOGCS["GCS_North_American_1983",DATUM["D_North_American_1983",' +
    'SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],' +
    'PROJECTION["Albers"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],' +
    'PARAMETER["Central_Meridian",-111.5],PARAMETER["Standard_Parallel_1",37.5],' +
    'PARAMETER["Standard_Parallel_2",41.5],PARAMETER["Latitude_Of_Origin",39.5],UNIT["Meter",1.0]]' });
  const pt = ([px, py]) => new Point({ x: px, y: py, spatialReference });

  const layerFrom = ({ geometry, fields, rows: data }, props) => new FeatureLayer({
    source: data.map((r, i) => new Graphic({
      geometry: { type: geometry, [geometry === "polygon" ? "rings" : "paths"]: r[fields.length], spatialReference },
      attributes: { oid: i + 1, ...Object.fromEntries(fields.map((f, j) => [f, r[j]])) },
    })),
    objectIdField: "oid",
    fields: [{ name: "oid", type: "oid" }, ...fields.map(f => ({ name: f, type: "string" }))],
    geometryType: geometry,
    spatialReference,
    popupEnabled: false,
    ...props,
  });
  const fill = (color, outline) => ({ type: "simple-fill", color, outline });
  const line = (color, width) => ({ type: "simple-line", color, width, cap: "round", join: "round" });
  const parkRenderer = one => ({
    type: "unique-value",
    field: "park",
    uniqueValueInfos: PARKS.map((p, k) => {
      const rgb = [1, 3, 5].map(i => parseInt(PARK_COLOR[k].slice(i, i + 2), 16)), on = one < 0 || one === k;
      return { value: p, symbol: fill([...rgb, on ? 0.2 : 0.05], { color: [...rgb, on ? 1 : 0.4], width: one === k ? 1.8 : 1.2 }) };
    }),
  });

  const custom = createLayers({ BaseLayerViewGL2D, Layer, Polygon, spatialReference, rings, relief, picture, ramp: RAMP, back: BG, border: utah.rows[0][0][0] });
  const { show } = custom;
  const parksLayer = layerFrom(parkShapes, { title: "National parks", copyright: "NPS Land Resources Division", renderer: parkRenderer(-1) });
  const roads = await roadLayer();
  async function roadLayer() {
    const data = await json("roads-west");
    return layerFrom(data, {
      title: "Roads",
      copyright: "© OpenStreetMap contributors",
      orderBy: [{ valueExpression: "Decode($feature.cls, 'interstate', 3, 'us', 2, 1)", order: "ascending" }],
      renderer: {
        type: "unique-value",
        field: "cls",
        uniqueValueInfos: [
          { value: "interstate", symbol: line([232, 238, 244, 0.6], 1.1) },
          { value: "us", symbol: line([222, 230, 238, 0.4], 0.75) },
          { value: "state", symbol: line([210, 220, 230, 0.2], 0.5) },
        ],
      },
    });
  }
  const townLayer = new GraphicsLayer({ title: "Towns" });
  const marks = new GraphicsLayer({ title: "Start and visitor centers" });
  const xs = utah.rows[0][0][0].map(p => p[0]), ys = utah.rows[0][0][0].map(p => p[1]);
  const extent = new Extent({ xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys), spatialReference });

  const slot = $("#map-slot"), stage = $("#stage");
  const sized = () => slot.clientWidth > 100 && slot.clientHeight > 100;
  if (!sized()) await new Promise(done => {
    const watcher = new ResizeObserver(() => sized() && (watcher.disconnect(), done()));
    watcher.observe(slot);
  });
  const side = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--side")) || 0;
  const home = () => extent.clone().expand(side() ? 1.05 : 1.07);
  const el = document.createElement("arcgis-map");
  el.setAttribute("aria-label", "Map of drive times from Utah to its five national parks");
  el.spatialReference = spatialReference;
  el.extent = home();
  el.map = new ArcMap({ layers: [
    custom.land,
    layerFrom(lakes, { title: "Lakes", copyright: "© OpenStreetMap contributors", renderer: { type: "simple", symbol: fill("#122438", { color: "#37638a", width: 0.5 }) } }),
    layerFrom(rivers, { title: "Rivers", copyright: "© OpenStreetMap contributors", renderer: { type: "simple", symbol: line([74, 132, 178, 0.75], 0.8) } }),
    parksLayer,
    roads,
    layerFrom(utah, { title: "Utah", copyright: "UGRC", renderer: { type: "simple", symbol: fill([0, 0, 0, 0], { color: [255, 255, 255, 0.6], width: 1 }) } }),
    townLayer,
    custom.life,
    marks,
  ] });
  slot.append(el);
  await el.viewOnReady();
  const view = el.view;
  view.background = { color: BG };
  view.constraints = { rotationEnabled: false, minScale: 20e6, maxScale: 150000, geometry: Polygon.fromExtent(extent.clone().expand(3)) };
  let touched = false;
  const pad = () => {
    view.padding = side() ? { left: side() + 16, top: 12, right: 60, bottom: 26 } : { left: 6, top: 6, right: 6, bottom: 30 };
    view.ui.padding = { left: side() ? side() + 24 : 0, top: 0, right: 0, bottom: 0 };
  };
  const fit = animate => view.width > 100 && view.height > 100 && view.goTo(home(), { animate, duration: 500 }).catch(() => {});
  pad();
  view.on(["drag", "mouse-wheel", "double-click"], () => (touched = true));
  const zoom = f => { touched = true; view.goTo({ scale: view.scale * f }, { animate: !calm.matches, duration: 250 }).catch(() => {}); };
  $("#zoom-in").addEventListener("click", () => zoom(0.5));
  $("#zoom-out").addEventListener("click", () => zoom(2));
  $("#zoom-home").addEventListener("click", () => { touched = false; fit(!calm.matches); });

  // Labels as HTML over the map. A pass in priority order moves a label to a free side or hides it.
  const labelsEl = $("#labels"), labels = [];
  const label = (html, cls, xy, rank, spots, gap = 8) => {
    const e = document.createElement("span");
    e.className = cls;
    e.innerHTML = html;
    labelsEl.append(e);
    const l = { el: e, point: xy && pt(xy), rank, spots, gap, w: 0, h: 0, near: 0 };
    labels.push(l);
    return l;
  };
  const SPOT = {   // where the label's box sits around its point
    right: (l, p) => [p.x + l.gap, p.y - l.h / 2], left: (l, p) => [p.x - l.gap - l.w, p.y - l.h / 2],
    above: (l, p) => [p.x - l.w / 2, p.y - l.gap - l.h], below: (l, p) => [p.x - l.w / 2, p.y + l.gap],
    ne: (l, p) => [p.x + l.gap, p.y - l.h + 2], se: (l, p) => [p.x + l.gap, p.y - 2],
    nw: (l, p) => [p.x - l.w - l.gap, p.y - l.h + 2], sw: (l, p) => [p.x - l.w - l.gap, p.y - 2],
    center: (l, p) => [p.x - l.w / 2, p.y - l.h / 2],
  };
  // The preferred sides first. A park or a start never goes without its name, so those search farther out.
  function* around(l, p) {
    for (const s of l.spots) yield SPOT[s](l, p);
    if (l.rank < 2.3) for (let r = 12; r < 50; r += 6) for (let i = 0; i < 16; i++) {
      const c = Math.cos((i * Math.PI) / 8), s = Math.sin((i * Math.PI) / 8);
      yield [p.x + c * r + (c - 1) * l.w / 2, p.y + s * r + (s - 1) * l.h / 2];
    }
  }
  const PARK_SPOTS = [["ne", "right", "above", "nw"], ["right", "se", "below", "left"], ["left", "below", "sw", "nw"], ["left", "nw", "above", "right"], ["below", "se", "right", "left"]];
  const parkXY = PARKS.map(p => origins.rows.find(r => r[1] === p)[2]), parkPt = parkXY.map(pt);
  const parkLabels = PARKS.map((p, k) => {
    const l = label(`${p}<small></small>`, "park", parkXY[k], 0, PARK_SPOTS[k], 9);
    l.el.style.color = mix(PARK_COLOR[k], "#ffffff", 0.45);
    return l;
  });
  const startLabel = label("", "start", null, 1, ["right", "left", "above", "below", "ne", "nw"], 9);
  const townSpots = { "St. George": ["left", "below", "above", "right"], Moab: ["se", "right", "below", "sw"], "Cedar City": ["left", "above", "right"] };
  const townLabels = {};
  townList.toSorted((a, b) => b[3] - a[3]).forEach(([name], i) => {
    const at = LABELLED.indexOf(name), l = label(name, "town", towns[name].xy, at >= 0 ? 2 + at / 10 : 5 + i / 100, townSpots[name] ?? ["right", "left", "above", "below"], 6);
    l.near = at >= 0 ? Infinity : 1.6e6;
    townLabels[name] = l;
    townLayer.add(new Graphic({
      geometry: pt(towns[name].xy),
      attributes: { name },
      visible: at >= 0,
      symbol: { type: "simple-marker", size: 4, color: "#eef2f6", outline: { color: BG, width: 1 } },
    }));
  });
  for (const [kind, num, ...xy] of points.shields) label(num, "route", xy, kind === "I" ? 3.5 : 6, ["center"], 0).near = num === "215" ? 1.6e6 : kind === "I" ? 6e6 : 3.4e6;
  labels.sort((a, b) => a.rank - b.rank);
  const measure = () => { for (const l of labels) { l.el.hidden = false; l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; } };
  const placeLabels = () => {
    const left = side(), boxes = parkPt.map(p => view.toScreen(p)).filter(Boolean).map(p => [p.x - 6, p.y - 6, p.x + 6, p.y + 6]);
    const start = state.from && view.toScreen(pt(state.from.xy));
    if (start) boxes.push([start.x - 6, start.y - 6, start.x + 6, start.y + 6]);
    const free = b => b[0] >= left && b[2] <= view.width && b[1] >= 0 && b[3] <= view.height - 16 &&
      !boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    for (const l of labels) {
      const p = l.point && (!l.near || view.scale < l.near) && l !== townLabels[state.from?.name] && view.toScreen(l.point);
      let spot = null;
      if (p) for (const at of around(l, p)) {
        const [bx, by] = at.map(Math.round), box = [bx - 2, by, bx + l.w + 2, by + l.h];
        if (free(box)) { spot = [bx, by, box]; break; }
      }
      l.el.hidden = !spot;
      if (!spot) continue;
      boxes.push(spot[2]);
      l.el.style.textAlign = spot[0] + l.w <= p.x ? "right" : "";
      l.el.style.transform = `translate(${spot[0]}px, ${spot[1]}px)`;
    }
  };

  // The drives from each town: { towns, segments, routes[town][park] }. ~i means segment i drawn backward.
  let routes = null;
  const routeOf = (name, k) => {
    const town = routes ? routes.towns.findIndex(t => t.name === name) : -1, out = [];
    for (const s of routes?.routes[town]?.[k] ?? []) {
      const flat = routes.segments[s < 0 ? ~s : s], piece = [];
      for (let i = 0; i < flat.length; i += 2) piece.push([flat[i], flat[i + 1]]);
      if (s < 0) piece.reverse();
      out.push(...(out.length ? piece.slice(1) : piece));
    }
    return out.length > 1 ? out : null;
  };

  // The parks and the start, and the five drives between them.
  let lifted = -1, drawn = 0;
  const bright = k => (state.park >= 0 ? k === state.park : lifted >= 0 ? k === lifted : state.times[k] !== null && state.times[k] <= state.minutes);
  function marksNow() {
    marks.removeAll();
    parkPt.forEach((geometry, k) => {
      const dim = state.park >= 0 && k !== state.park;
      marks.add(new Graphic({ geometry, attributes: { park: k }, symbol: { type: "simple-marker", size: k === state.park ? 12 : dim ? 7 : 9.5, color: PARK_COLOR[k], outline: { color: "#ffffff", width: dim ? 0 : 1.5 } } }));
    });
    if (state.from) marks.add(new Graphic({ geometry: pt(state.from.xy), symbol: { type: "simple-marker", size: 9, color: BG, outline: { color: "#ffffff", width: 2.5 } } }));
  }
  map = {
    refresh() {
      parkLabels.forEach((l, k) => {
        const t = state.times?.[k];
        l.el.lastChild.textContent = t === undefined ? "" : short(t);
        l.el.classList.toggle("beyond", state.times ? !bright(k) : false);
      });
      show.drives.forEach(d => { d.bright = bright(d.park); });
      custom.redraw();
    },
    start() {
      const { xy, town, name } = state.from;
      const turn = k => Math.atan2(parkXY[k][0] - xy[0], parkXY[k][1] - xy[1]);
      const middle = Math.atan2(PARKS.reduce((n, _, k) => n + Math.sin(turn(k)), 0), PARKS.reduce((n, _, k) => n + Math.cos(turn(k)), 0));
      const swing = k => { const d = turn(k) - middle; return Math.atan2(Math.sin(d), Math.cos(d)); };
      const order = PARKS.map((_, k) => k).sort((a, b) => swing(a) - swing(b));
      show.drives = PARKS.map((_, k) => {
        const route = town ? routeOf(name, k) : null;
        if (town && !route) return null;
        return { park: k, color: PARK_COLOR[k], bright: bright(k), dash: route ? 0 : 7, points: route ?? [xy, parkXY[k]], slot: route ? order.indexOf(k) : 2, cut: 2, light: -1 };
      }).filter(Boolean);
      show.drivesVersion++;
      drawn = calm.matches ? 0 : performance.now();
      startLabel.point = pt(xy);
      startLabel.el.textContent = town || name === "Your location" ? name : "Selected place";
      marksNow();
      this.refresh();
      measure();
      placeLabels();
    },
    select() {
      show.park = state.park;
      show.count = state.count;
      if (state.park >= 0) show.parkRamp = parkRamp(state.park);
      show.front = state.park >= 0 ? mix(PARK_COLOR[state.park], "#ffffff", 0.72) : state.count === 5 ? "#fff6d6" : mix(RAMP[state.count - 1], "#ffffff", 0.78);
      parksLayer.renderer = parkRenderer(state.park);
      marksNow();
      this.refresh();
    },
    lift(k) { lifted = k; if (state.times) this.refresh(); },
    // Called for each frame while something moves. Returns true while the drives are still being drawn.
    step(steps, now) {
      show.clock = steps;
      const t = drawn ? (now - drawn) / 1100 : 9;
      for (const d of show.drives) {
        d.cut = t < 1 ? 1 - Math.pow(1 - Math.max(0, t), 2) : 2;
        d.light = t < 1 ? d.cut : -1;
      }
      if (t >= 1) drawn = 0;
      custom.redraw();
      return t < 1;
    },
    async project(lon, lat) {
      const operator = await load("geometry/operators/projectOperator");
      await operator.load();
      const p = operator.execute(new Point({ longitude: lon, latitude: lat }), spatialReference);
      return [p.x, p.y];
    },
  };
  mapDone();

  json("routes").then(r => {
    routes = r;
    if (state.from?.town) { map.start(); wake(); }
  });

  // Residents as points of light, Census blocks summed to 2.5 km cells.
  json("people").then(({ cell, col, row, people }) => {
    let seed = 13;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const at = [];
    people.forEach((n, i) => {
      for (let d = Math.floor(n / PER_DOT + random()); d > 0; d--) at.push([(col[i] + random()) * cell, (row[i] + random()) * cell]);
    });
    at.sort((a, b) => a[1] - b[1]);
    const steps = stepsFor(rings, at), stride = 20, data = new ArrayBuffer(at.length * stride), f = new Float32Array(data), u = new Uint8Array(data);
    at.forEach((p, i) => { f[i * 5] = p[0]; f[i * 5 + 1] = p[1]; u.set(steps.subarray(i * 10, i * 10 + 10), i * stride + 8); });
    show.dots = { data, n: at.length, stride };
    custom.redraw();
  });

  // Reading a place: near a pointer on hover, in the panel after a click or a tap.
  const tip = $("#tip");
  let pointer = null;
  const readTip = () => {
    if (!pointer) return;
    const { x: px, y: py } = pointer;
    pointer = null;
    const p = view.toMap({ x: px, y: py });
    if (!p || px < side()) return (tip.hidden = true);
    const { town, meters } = nearest([p.x, p.y]), snap = meters < 9 * view.resolution;
    const times = snap ? town.times : minutesAt(rings.parks, p.x, p.y);
    tip.innerHTML = `<strong>${esc(snap ? town.name : nameAt([p.x, p.y]))}</strong><p>${tally(times)}</p>` + PARKS.map((name, k) =>
      `<div class="${times[k] === null || times[k] > state.minutes ? "beyond" : ""}" style="--c:${mix(PARK_COLOR[k], "#ffffff", 0.35)}"><span>${name}</span><span>${short(times[k])}</span></div>`).join("");
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.transform = `translate(${px + 18 + w > view.width ? px - 18 - w : px + 18}px, ${Math.max(8, Math.min(view.height - h - 24, py - h / 2))}px)`;
  };
  view.on("pointer-move", e => {
    if (e.pointerType !== "mouse" || e.buttons) return (tip.hidden = true);
    const near = parkAt(e);
    slot.style.cursor = near >= 0 ? "pointer" : "";
    if (!pointer) requestAnimationFrame(readTip);
    pointer = { x: e.x, y: e.y };
  });
  stage.addEventListener("pointerleave", () => { pointer = null; tip.hidden = true; });
  view.on("drag", () => (tip.hidden = true));
  const parkAt = e => parkPt.findIndex(p => { const q = view.toScreen(p); return q && Math.hypot(q.x - e.x, q.y - e.y) < (e.pointerType === "touch" ? 20 : 13); });
  view.on("click", e => {
    if (e.x < side()) return;
    const park = parkAt(e);
    if (park >= 0) return choose(state.park === park ? -1 : park);
    tip.hidden = true;
    const p = [e.mapPoint.x, e.mapPoint.y], near = nearest(p);
    if (near.meters < Math.max(3000, 9 * view.resolution)) pick(near.town.name);
    else setPlace(p);
  });

  const towns2 = townLayer.graphics.toArray();
  reactiveUtils.watch(() => view.scale < 1.6e6, close => towns2.forEach(g => { g.visible = close || LABELLED.includes(g.attributes.name); }), { initial: true });
  reactiveUtils.watch(() => [view.extent?.xmin, view.extent?.ymax, view.scale, view.size.join()], placeLabels);
  reactiveUtils.watch(() => view.size.join(), () => { pad(); touched || fit(false); });
  document.fonts.ready.then(() => { measure(); placeLabels(); });
  await fit(false);

  map.select();
  if (state.from) map.start();
  apply();
  await view.whenLayerView(custom.land);
  await reactiveUtils.whenOnce(() => custom.views.land?.meshes?.counts || !view.updating);
  $("#loading").hidden = true;
  if (!calm.matches && !playing) { clock = 0; sweep = performance.now(); }
  wake();
}

start().catch(err => {
  $("#loading").hidden = false;
  $("#loading").textContent = "The map did not load. Reload the page.";
  throw err;
});
