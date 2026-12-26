import { LIMIT, STEP, line, load, loadGround, loadPeople, loadRoads, loadRoutes } from "./model.js";
import { FIRST, albers, arrivals, clock, finding, fromPlace, means, minutesOf, nearest, readHash, search, shares, spoken, step, townList, writeHash } from "./words.js";
import { beats, player } from "./story.js";
import { names, steps } from "./labels.js";

const get = id => document.getElementById(id), root = document.documentElement;
const make = (name, more, ...inside) => { const e = Object.assign(document.createElement(name), more); e.append(...inside); return e; };
const still = matchMedia("(prefers-reduced-motion: reduce)"), small = matchMedia("(max-width: 900px), (max-height: 560px)");
const json = url => fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });
// Towns outside Utah are only names here. The counts stop at the state line.
const BEYOND = [["Las Vegas", 36.17, -115.14], ["Grand Junction", 39.064, -108.55], ["Page", 36.914, -111.458]];
const MAIN = ["Salt Lake City", "Provo", "St. George", "Moab", "Ogden", "Logan", "Vernal", "Cedar City", "Price", "Richfield", "Blanding", "Delta", "Salina", "Kanab", "Green River", "Escalante"];
const RAMP = ["#35507d", "#2b7191", "#22958a", "#5cc07f", "#f2d15c"];

let land, view, series, tags, towns = [], routes = null, state = { ...FIRST }, tale, hourSpots = [], room = [0, 0, 0, 0], blocks = [], moving = 0, saving = 0;
const color = k => k < 0 ? RAMP[4] : land.colors[land.parks[k]];
const place = () => state.town !== null ? towns[state.town] : null;
const spot = () => { const t = place(); return t ? [t.x, t.y] : state.at; };
const times = () => { const t = place(); return t ? minutesOf(t.times) : state.at ? land.times(...state.at) : null; };
// Keeps "4 h 30 min" on one line.
const whole = text => text.replace(/(?<=\d) (?=h\b|min)|(?<=\bh) (?=\d)/g, "\u00a0");
const parts = list => list.map(([text, strong]) => [whole(text), strong]).map(([text, strong]) => strong ? make("strong", { textContent: text }) : text);

function placeName() {
  const t = place();
  if (t) return t.name;
  const near = nearest(towns, state.at);
  return near.i >= 0 && near.km < 40 ? `this place near ${towns[near.i].name}` : "this place";
}

function sayTime() {
  const m = step(state.minutes), list = series[state.park + 1], at = times();
  get("time").textContent = clock(m);
  get("finding").replaceChildren(...parts(at ? fromPlace(m, at, placeName()) : finding(m, list[m / STEP], state.park < 0 ? null : land.parks[state.park])));
  root.style.setProperty("--at", state.minutes / LIMIT);
  const input = get("minutes");
  if (+input.value !== m) input.value = m;
  input.setAttribute("aria-valuetext", `${spoken(m)}. ${get("finding").textContent}`);
  [...get("bars").children].forEach((bar, i) => { const s = (i + 1) * STEP; bar.classList.toggle("in", s <= m); bar.classList.toggle("now", s === m); });
  document.querySelectorAll("#drives p").forEach(row => row.classList.toggle("in", +row.dataset.time <= m));
  save();
}
function sayPark() {
  root.style.setProperty("--mark", color(state.park));
  const one = state.park >= 0, swatch = (text, color) => { const i = make("i", { textContent: text }); i.style.background = color; return i; };
  get("key").replaceChildren(...one ? ["In reach, near", make("i", { className: "shade" }), "to far"] : ["Parks in reach", make("span", { id: "swatches" }, ...land.parks.map((_, k) => swatch(k + 1, RAMP[k])))]);
  document.querySelectorAll("#parks button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.park === state.park)));
  const come = arrivals(series[state.park + 1]);
  [...get("bars").children].forEach((bar, i) => {
    bar.style.setProperty("--h", (come[i] / .34).toFixed(4));
    bar.classList.toggle("none", !come[i]);
    bar.firstChild.textContent = come[i] >= .005 ? `+${Math.round(come[i] * 100)}%` : "";
  });
  const field = state.park < 0 ? i => land.reach[4][i] : i => land.at(state.park, i), found = steps(land, field);
  tags?.all.forEach(o => { if (o.hour) o.at = found.get(o.hour); });
}
function sayShape() {
  const at = times(), t = place(), all = state.park < 0, over = at && all ? land.parks.filter((_, k) => at[k] > LIMIT) : [], box = get("means");
  const [first, ...rest] = means({ hours: state.hours, park: all ? null : land.parks[state.park], name: at && (t?.name ?? "This place"), over }).split(/(?<=\.) /), more = document.createElement("span");
  more.textContent = " " + rest.join(" ");
  box.replaceChildren(first, more);
}
function sayPlace() {
  const at = times(), t = place();
  get("bars").hidden = !!at;
  get("drives").hidden = !at;
  get("town").value = t ? t.name : at ? "A place on the map" : "";
  sayShape();
  get("clear").hidden = !at;
  get("seek").textContent = t ? t.name : at ? "This place" : "Find a town";
  get("chart-title").textContent = at ? `Drives from ${t ? t.name : "here"}, rounded up to 15 minutes` : "Utahns who come into reach, by 15-minute step";
  const here = tags?.all.find(o => o.id === "here");
  if (here) { here.e.firstChild.textContent = t?.name ?? ""; tags.measure(); }
  if (!at) return;
  get("drives").replaceChildren(...at.map((m, k) => {
    const far = m > LIMIT, row = make("p", { className: far ? "far" : m < 150 ? "short" : "" }, make("i", {}), make("span", {}, make("b", { textContent: land.parks[k] }), " ", clock(m)));
    row.dataset.time = m;
    row.style.setProperty("--c", color(k));
    row.style.setProperty("--w", Math.min(1, m / LIMIT));
    return row;
  }));
}

function save() {
  clearTimeout(saving);
  saving = setTimeout(() => { if (!tale.on) history.replaceState(null, "", location.pathname + location.search + writeHash(state, land.parks, towns)); }, 300);
}
function setMinutes(m) {
  state.minutes = Math.max(0, Math.min(LIMIT, m));
  view.setMinutes(state.minutes);
  sayTime();
}
function setPark(k) {
  state.park = k;
  view.setPark(k);
  // Each shape has its own best side, so the camera goes round to it.
  if (!tale.on) view.fly("all", still.matches ? 0 : 1.6);
  sayPark();
  sayShape();
  sayTime();
}
function setShape(hours) {
  state.hours = hours;
  view.setShape(hours ? 1 : 0);
  get("hours").setAttribute("aria-pressed", String(hours));
  get("ground").setAttribute("aria-pressed", String(!hours));
  sayShape();
  save();
}
function setPlace(town, at = null) {
  state.town = town;
  state.at = town === null ? at : null;
  drive();
  sayPlace();
  sayTime();
}
function drive() {
  const p = spot(), t = place();
  const k = t && routes ? routes.towns.findIndex(o => o.name === t.name) : -1;
  view.setDrives(p, land.parks.map((_, i) => { const l = k < 0 ? [] : line(routes, k, i); return l.length ? l : null; }));
}

// Moves the time by itself: the Play button, the first picture and the story use it.
function halt() {
  cancelAnimationFrame(moving);
  moving = 0;
  document.body.classList.remove("running");
  get("play").setAttribute("aria-label", "Play the drive time");
}
function sweep(to, seconds, label) {
  halt();
  if (seconds <= 0 || document.hidden) return setMinutes(to);
  const from = state.minutes, start = performance.now();
  if (label) { document.body.classList.add("running"); get("play").setAttribute("aria-label", "Pause"); }
  const tick = now => {
    const t = Math.min(1, Math.max(0, (now - start) / seconds / 1000));
    setMinutes(from + (to - from) * t);
    if (t < 1) moving = requestAnimationFrame(tick); else halt();
  };
  moving = requestAnimationFrame(tick);
}
function play() {
  if (moving) { const m = state.minutes; halt(); return setMinutes(Math.round(m / STEP) * STEP); }
  if (state.minutes >= LIMIT) setMinutes(0);
  if (still.matches) return setMinutes(state.minutes + STEP);
  sweep(LIMIT, (LIMIT - state.minutes) / 22, true);
}

function tell(beat, i) {
  if (i === 0) {
    halt();
    if (spot()) setPlace(null);
    if (state.park >= 0) setPark(-1);
    document.body.classList.add("telling");
    get("tale").hidden = false;
    get("next").hidden = !still.matches;
    get("pips").replaceChildren(...beats(land).map(() => make("i", {})));
    layout();
    (still.matches ? get("next") : get("stop")).focus({ preventScroll: true });
  }
  get("caption").textContent = beat.text;
  get("next").textContent = i === 5 ? "Done" : "Next";
  [...get("pips").children].forEach((p, k) => p.classList.toggle("in", k <= i));
  if (state.hours !== beat.hours) setShape(beat.hours);
  view.fly(beat.view, still.matches ? 0 : 2.6);
  if (beat.minutes !== state.minutes) sweep(beat.minutes, still.matches || !beat.sweep ? 0 : beat.sweep);
}
function told() {
  const held = get("tale").contains(document.activeElement);
  halt();
  document.body.classList.remove("telling");
  get("tale").hidden = true;
  setMinutes(Math.round(state.minutes / STEP) * STEP || FIRST.minutes);
  if (!state.hours) setShape(true);
  layout();
  if (held) get("story").focus({ preventScroll: true });
}

// The part of the window that no card covers goes to the scene, and the cards themselves to the labels.
function layout() {
  const box = id => get(id).getBoundingClientRect(), W = innerWidth, H = innerHeight;
  const deck = box("deck");
  // The tools and the search stand on these two, so they are measured after.
  root.style.setProperty("--deck", `${Math.round(H - deck.top)}px`);
  root.style.setProperty("--say", `${Math.round(box("say").bottom)}px`);
  const tools = box("tools"), say = tale?.on ? box("tale") : box("say"), head = document.querySelector("header").getBoundingClientRect();
  const beside = say.width < W / 2;
  const wide = !small.matches;
  view?.setInsets({ top: beside ? head.bottom : say.bottom, bottom: H - (wide || beside || tale?.on ? deck.top : tools.top), left: beside ? Math.round(wide ? say.right * .6 : say.right) : 0, right: beside && !wide ? W - tools.left : 0 });
  blocks = (tale?.on ? [head, say] : [head, say, tools, box("find")]).filter(b => b.width).map(b => [b.left - 6, b.top - 4, b.right + 6, b.bottom + 4]);
  room = [8, head.bottom, W - 8, deck.top - 4];
}
// A park or the chosen town keeps its name behind a low step, and loses it only behind a real wall.
function spotOn([x, y], firm) {
  const p = view.project(x, y);
  if (firm && p.behind) p.behind = view.project(x, y, 25).behind;
  return p;
}
function label() {
  if (!tags) return;
  const a = view.project(0, 0), b = view.project(60, 0), scale = Math.hypot(a.x - b.x, a.y - b.y) / 60;
  const five = times();
  tags.draw(spotOn, room, blocks, o => {
    if (o.kind === "here") { const p = spot(); if (!p) return null; o.at = [p]; return 0; }
    if (o.kind.startsWith("park")) return state.park < 0 || five ? 1 : +o.data.park === state.park ? 1 : 3;
    if (o.hour) return state.hours && !five ? 4.5 + o.hour / 100 : null;
    if (o.town === state.town) return null;
    if (o.main === 0) return 1.5;
    if (o.main > 0) return 4 + o.main / 100;
    return scale > 1.9 ? 6 - Math.min(o.people / 3e5, 1) + (scale > 3.4 || o.people > 3e4 ? 0 : 99) : null;
  });
}
function nameAll() {
  const center = name => land.origins.find(o => o.park === name).xy, list = [];
  list.push({ id: "here", kind: "here", text: "", at: [], firm: true });
  land.parks.forEach((name, k) => list.push({ id: name, kind: "park", text: name, color: color(k), at: [center(name)], firm: true, clear: 1, data: { park: k } }));
  for (const h of [1, 2, 3, 4]) list.push({ id: `h${h}`, kind: "hour", hour: h, text: `${h} h`, at: [], sides: ["over"], clear: 14 });
  towns.forEach((t, i) => list.push({ id: t.name, kind: "town", town: i, people: t.people, main: MAIN.indexOf(t.name), text: t.name, at: [[t.x, t.y]], dot: true, clear: 5, data: { town: i } }));
  for (const [name, lat, lon] of BEYOND) list.push({ id: name, kind: "town beyond", people: 0, main: 20, text: name, at: [albers(lat, lon)], dot: true, clear: 5 });
  get("names").replaceChildren();
  tags = names(get("names"), list);
}

function finder() {
  const input = get("town"), box = get("towns"), finding = on => { document.body.classList.toggle("finding", on); };
  let found = [], at = 0;
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", "Towns");
  const mark = i => {
    at = i;
    [...box.children].forEach((o, k) => o.setAttribute("aria-selected", String(k === i)));
    if (box.children[i]) input.setAttribute("aria-activedescendant", box.children[i].id); else input.removeAttribute("aria-activedescendant");
  };
  const close = () => { box.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
  const choose = i => { setPlace(i); close(); input.blur(); };
  const open = () => {
    const same = place()?.name === input.value;
    found = search(towns, same ? "" : input.value);
    box.replaceChildren(...found.map((i, k) => {
      const o = make("div", { id: `t${k}` }, make("span", { textContent: towns[i].name }), make("small", { textContent: reached(i) }));
      o.setAttribute("role", "option");
      o.onpointerdown = event => event.preventDefault();
      o.onclick = () => choose(i);
      return o;
    }));
    if (!found.length) box.append(make("p", { textContent: "No Utah town by that name here. You can tap the land instead." }));
    box.hidden = false;
    input.setAttribute("aria-expanded", String(found.length > 0));
    mark(input.value && !same ? 0 : -1);
  };
  const reached = i => { const n = minutesOf(towns[i].times).filter(t => t <= step(state.minutes)).length; return `${n} ${n === 1 ? "park" : "parks"} in ${clock(step(state.minutes))}`; };
  input.onfocus = () => { finding(true); input.select(); open(); };
  input.oninput = open;
  input.onblur = () => { close(); finding(false); sayPlace(); };
  input.onkeydown = event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (found.length) mark((at + (event.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + found.length) % found.length); }
    else if (event.key === "Enter") { if (found.length) choose(found[Math.max(0, at)]); }
    else if (event.key === "Escape") input.blur();
  };
  get("seek").onclick = () => { finding(true); input.focus({ preventScroll: true }); };
  get("clear").onpointerdown = event => event.preventDefault();
  get("clear").onclick = () => { setPlace(null); if (document.activeElement === input) open(); else input.focus({ preventScroll: true }); };
}

// Dragging on the chart sets the time freely. Letting go settles on a 15-minute step.
function timeline() {
  const plot = get("plot"), input = get("minutes");
  for (let i = 1; i <= LIMIT / STEP; i++) get("bars").append(make("i", {}, make("b", {})));
  const at = event => { const b = plot.getBoundingClientRect(); return (event.clientX - b.left) / b.width * LIMIT; };
  let on = false;
  plot.onpointerdown = event => { if (event.button) return; event.preventDefault(); halt(); on = true; plot.setPointerCapture(event.pointerId); setMinutes(at(event)); };
  plot.onpointermove = event => { if (on) setMinutes(at(event)); };
  plot.onpointerup = plot.onpointercancel = () => { if (!on) return; on = false; setMinutes(Math.round(state.minutes / STEP) * STEP); };
  input.oninput = () => { halt(); setMinutes(+input.value); };
}

// The scene turns, moves and zooms by itself. A short touch without a drag is a choice.
function gestures() {
  const map = get("map"), canvas = map.querySelector("canvas"), down = new Set();
  let from = null;
  map.addEventListener("pointerdown", event => {
    down.add(event.pointerId);
    from = down.size === 1 && !event.button ? [event.clientX, event.clientY, event.timeStamp] : null;
  });
  const up = event => {
    down.delete(event.pointerId);
    if (event.type === "pointerup" && from && event.timeStamp - from[2] < 600 && Math.hypot(event.clientX - from[0], event.clientY - from[1]) < 7) tap(event.clientX, event.clientY);
    from = null;
  };
  map.addEventListener("pointerup", up);
  map.addEventListener("pointercancel", up);
  map.addEventListener("pointermove", event => { if (!down.size && event.pointerType === "mouse") canvas.style.cursor = tags.at(event.clientX, event.clientY)?.data ? "pointer" : ""; });
  canvas.addEventListener("keydown", event => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (by && event.shiftKey) view.pan(by[0] * 60, by[1] * -60);
    else if (by) view.turn(by[0] * 12, by[1] * -6);
    else if (event.key === "+" || event.key === "=") view.zoom(.8);
    else if (event.key === "-") view.zoom(1.25);
    else if (event.key === "Home") view.reset();
    else return;
    event.preventDefault();
  });
}
function tap(x, y) {
  const name = tags.at(x, y)?.data;
  if (name?.park !== undefined) return setPark(name.park === state.park ? -1 : name.park);
  if (name) return setPlace(name.town);
  const at = view.pick(x, y);
  if (!at) return;
  const near = nearest(towns, at), t = land.times(...at);
  if (!t) return;
  if (near.km < 6) setPlace(near.i); else setPlace(null, at);
}

function wire() {
  get("parks").append(...[-1, ...land.parks.keys()].map(k => {
    const b = make("button", { type: "button" }, make("i", {}), make("span", { textContent: k < 0 ? "All five" : land.parks[k] }));
    b.dataset.park = k;
    b.style.setProperty("--c", color(k));
    b.onclick = () => setPark(k);
    return b;
  }));
  get("play").onclick = play;
  get("hours").onclick = () => setShape(true);
  get("ground").onclick = () => setShape(false);
  get("in").onclick = () => view.zoom(.7);
  get("out").onclick = () => view.zoom(1 / .7);
  get("reset").onclick = () => view.reset();
  get("about").onclick = () => { halt(); get("details").showModal(); };
  get("close").onclick = () => get("details").close();
  get("details").onclick = event => { if (event.target === get("details")) get("details").close(); };
  get("story").onclick = () => tale.play();
  get("next").onclick = () => tale.next();
  get("stop").onclick = () => tale.stop();
  // Any touch or key ends the story, except the ones that step through it.
  addEventListener("pointerdown", event => { if (tale.on && !event.target.closest("#next, #stop")) tale.stop(); }, true);
  addEventListener("keydown", event => {
    if (!tale.on || ["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
    if (still.matches && event.key !== "Escape") return;
    if (event.key === " " || event.key === "Enter") event.preventDefault();
    tale.stop();
  }, true);
  addEventListener("resize", () => { tags.measure(); layout(); view.resize(); });
  new ResizeObserver(layout).observe(get("say"));
  document.addEventListener("visibilitychange", () => { if (document.hidden) { tale.stop(); halt(); } });
  addEventListener("hashchange", () => restore());
}
function restore() {
  const next = readHash(location.hash, land.parks, towns);
  setShape(next.hours);
  setPark(next.park);
  setPlace(next.town, next.at);
  return next.minutes;
}

function sorry(text) {
  document.body.classList.add("failed");
  get("load").hidden = false;
  get("load").replaceChildren(text + " ", make("a", { href: "/notes/utah-park-drive-times/map/", textContent: "Open the 2D map" }), " or ", make("a", { href: "/notes/utah-park-drive-times/", textContent: "read the note" }), ".");
}
const late = (job, use) => job.then(use).catch(error => console.warn(error));

async function start() {
  if (!document.createElement("canvas").getContext("webgl2")) return sorry("This 3D map needs WebGL, which is off or missing in this browser.");
  const [grid, reach, rows, scene] = await Promise.all([load(), json("/assets/data/day-13-reach.json"), json("/assets/data/day-13-towns.json"), import("./scene.js")]);
  land = grid;
  series = shares(land, reach);
  towns = townList(rows);
  tale = player(beats(land), { act: tell, done: told, still: () => still.matches });
  view = await scene.createScene(document.querySelector("canvas"), land, { reduced: still.matches, small: small.matches });
  timeline();
  wire();
  finder();
  gestures();
  nameAll();
  layout();
  const minutes = restore();
  get("town").disabled = false;
  get("load").hidden = true;
  document.body.classList.add("ready");
  layout();
  view.fly("all", 0);
  view.onFrame(label);
  if (still.matches || location.hash) setMinutes(minutes); else { state.minutes = 0; sweep(minutes, 2.6); }
  late(loadPeople(), p => view.setPeople(p));
  late(loadGround(land.w), g => view.setGround(g));
  late(loadRoads(), r => view.setRoads(r));
  late(loadRoutes(), r => { routes = r; if (state.town !== null) drive(); });
  window.hours = { view, land, state };
}
start().catch(error => { console.error(error); sorry("The 3D map could not open here."); });
