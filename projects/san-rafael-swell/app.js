import { FT, FULL, TODAY, load, restored, stateAt } from "./model.js";
import { LABELS, PLACES, ROCK, story } from "./places.js";
import { ease, stage } from "./scene.js";

const get = id => document.getElementById(id), whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const small = matchMedia("(max-width: 900px), (max-height: 560px)"), asked = new URLSearchParams(location.search);
const make = (name, more, ...inside) => { const e = Object.assign(document.createElement(name), more); e.append(...inside); return e; };
const round = (value, step) => whole.format(Math.round(value / step) * step);
let view, data, time = TODAY, back = null, playing = false, cut = null, place = PLACES[0], restoring = 0, state, framed = null, liftBefore = 2, timer = 0;

function say() {
  const [name, when, text] = story(time);
  const layer = back === null ? null : ROCK[back];
  get("stage").textContent = layer ? layer[0] + " put back" : name;
  get("when").textContent = layer ? about(back) : when || "Drag back in time, or choose a layer to put back";
  get("title").textContent = back === null && time < TODAY ? name : place.title;
  get("text").textContent = back === null && time < TODAY ? text : place.text;
  get("time").setAttribute("aria-valuetext", name + (when ? ", " + when.toLowerCase() : ""));
  document.querySelectorAll("#column button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.layer === back)));
  get("today").disabled = back === null && time === TODAY;
  get("cut-word").textContent = back === null && time < TODAY ? "" : "The faint layers are the missing rock. ";
}
function about(k) {
  const { cubicMiles, most } = data.info.gone[k];
  return `About ${cubicMiles < 100 ? round(cubicMiles, 5) : round(cubicMiles, 10)} cubic miles of rock, up to ${round(most / FT, 100)} feet thick`;
}

function setTime(value, fromSlider) {
  time = Math.min(TODAY, Math.max(0, value));
  back = null;
  if (!fromSlider) get("time").value = Math.round(time * 1000);
  view.stop("layer");
  view.setState(state = stateAt(time, data.info.thickness));
  say();
}
function finish() {
  playing = false;
  clearInterval(timer);
  get("play").textContent = "Play the story";
}
function pause() {
  view.stop("time");
  if (playing) finish();
}
// Stop the story and any layer on its way back. The caller sets a new time, so nothing stays halfway.
function halt() {
  pause();
  view.stop("layer");
}
// Move the camera to a view that is worked out again when the window changes size.
function frame(make, seconds) {
  framed = make;
  // Fit the block at the height it is changing to.
  const lift = view.uniforms.uLift, now = lift.value;
  lift.value = picked();
  const to = make();
  lift.value = now;
  if (seconds) view.go(to, seconds); else { view.stop("view"); view.place(to); }
}
function play() {
  if (playing) return halt();
  halt();
  playing = true;
  get("play").textContent = "Stop";
  get("tip").hidden = true;
  const from = time >= TODAY - .01 || back !== null ? 0 : time;
  if (cut === null) frame(() => view.home(-28, 25), 1.6);
  if (!view.reduced()) return view.animate("time", (TODAY - from) * 7, t => setTime(from + (TODAY - from) * t), finish);
  // Without motion, the story is a set of still stages.
  const stages = [.2, .4, .6, .8, 1, 1.5, 2, 2.3, 2.5, 2.7, 2.85, TODAY].filter(t => t > from);
  setTime(stages.shift());
  timer = setInterval(() => {
    setTime(stages.shift());
    if (!stages.length) finish();
  }, 1800);
}
// Put one layer after another back on today's ground.
function putBack(k) {
  halt();
  document.body.classList.remove("open");
  get("show").setAttribute("aria-expanded", "false");
  if (back === k) return setTime(TODAY);
  const from = back === null ? null : restoring;
  back = k;
  if (time !== TODAY) { time = TODAY; get("time").value = TODAY * 1000; }
  say();
  const start = from ?? 0;
  view.animate("layer", Math.min(2.6, .7 + Math.abs(k - start) * .16), t => {
    restoring = start + (k - start) * ease(t);
    view.setState(state = restored(restoring));
  });
}

function setCut(value) {
  cut = value;
  view.setCut(value);
  const on = value !== null;
  get("cut").setAttribute("aria-pressed", String(on));
  get("cut-at").hidden = !on;
  if (on) get("where-cut").value = Math.round(value * 1000);
}
const picked = () => +document.querySelector("#scale [aria-pressed='true']").dataset.lift;
const placeView = () => place.view ? view.spot(place) : view.home();
const mark = factor => document.querySelectorAll("#scale button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.lift === factor)));
// The layers are thin next to the width of the Swell, so the cut opens with more height and gives it back later.
function closeCut() {
  view.stop("cut");
  setCut(null);
  layout();
  scale(liftBefore);
  if (framed) frame(placeView, 1.6);
}
function toggleCut() {
  pause();
  if (cut !== null) return closeCut();
  liftBefore = picked();
  setCut(.02);
  layout();
  scale(4, 2.4);
  frame(() => view.home(24, 22, .36), 2.4);
  view.animate("cut", 2.4, t => setCut(.02 + .34 * ease(t)));
}
function tone(elevation) {
  const from = view.uniforms.uTone.value, to = elevation ? 1 : 0;
  get("rock").setAttribute("aria-pressed", String(!elevation));
  get("elevation").setAttribute("aria-pressed", String(elevation));
  document.body.classList.toggle("tinted", elevation);
  view.animate("tone", .5, t => { view.uniforms.uTone.value = from + (to - from) * t; });
}
function scale(factor, seconds = .7) {
  const from = view.uniforms.uLift.value;
  mark(factor);
  view.animate("lift", seconds, t => { view.uniforms.uLift.value = from + (factor - from) * ease(t); });
}
function visit(id, quick) {
  place = PLACES.find(p => p.id === id) || PLACES[0];
  halt();
  if (cut !== null) closeCut();
  setTime(TODAY);
  document.querySelectorAll("#places button").forEach(b => {
    if (b.dataset.place !== place.id) return b.removeAttribute("aria-current");
    b.setAttribute("aria-current", "true");
    const strip = get("places");
    strip.scrollLeft = b.offsetLeft - strip.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2;
  });
  layout();
  frame(placeView, quick ? 0 : 2.2);
  history.replaceState(null, "", place === PLACES[0] ? location.pathname : "?place=" + place.id);
}

function tip(spot, x, y) {
  const box = get("tip");
  box.hidden = !spot;
  if (!spot) return;
  const ground = data.ground(spot.x, spot.y), today = back === null && time === TODAY, bare = spot.top - ground.h < 5;
  const k = !spot.face && today || !spot.face && bare && back !== null ? ground.rock : data.layerAt(spot.h - (spot.face ? 0 : 2), spot.x, spot.y, state.bend);
  const lines = [ROCK[k][2]];
  if (today || back !== null) {
    if (!spot.face) lines.push(`Ground at ${whole.format(ground.h / FT)} ft today`);
    const missing = data.topOf(FULL, spot.x, spot.y) - ground.h;
    if (missing > 60 && !spot.face) lines.push(`About ${round(missing / FT, 100)} ft of rock is gone above it`);
    if (spot.face) lines.push(spot.h > 0 ? `${round(spot.h / FT, 100)} ft above sea level` : `${round(-spot.h / FT, 100)} ft below sea level`);
  }
  box.replaceChildren(make("strong", { textContent: ROCK[k][0] }), ...lines.filter(Boolean).map(textContent => make("span", { textContent })));
  box.style.left = Math.min(x + 16, innerWidth - 260) + "px";
  box.style.top = Math.min(Math.max(70, y - 20), innerHeight - 130) + "px";
}

// Tell the scene which part of the window no panel covers.
function layout() {
  const box = id => get(id).getBoundingClientRect(), card = box("card"), deck = box("deck"), beside = card.width < innerWidth / 2;
  document.documentElement.style.setProperty("--deck", Math.round(innerHeight - deck.top) + "px");
  view.room({ left: beside ? card.right + 24 : 14, right: small.matches ? innerWidth - 14 : box("column").left - 24, top: beside ? box("places").bottom + 24 : card.bottom + 14, bottom: deck.top - (small.matches ? 62 : 18) });
}

function column() {
  const { thickness } = data.info, list = get("layers");
  for (let k = 14; k >= 0; k--) {
    const swatch = make("i", {}), name = make("span", { textContent: ROCK[k][0] });
    swatch.style.background = "#" + ROCK[k][1];
    const feet = k && k < 13 ? make("small", { textContent: round(thickness[k - 1] / FT, 10) + " ft" }) : "";
    const row = k && k <= FULL ? make("button", { type: "button", title: "Put the rock back up to the top of this layer" }, swatch, name, feet) : make("p", {}, swatch, name, feet);
    if (k && k <= FULL) {
      row.dataset.layer = k;
      row.onclick = () => putBack(k);
    }
    row.style.setProperty("--thick", Math.round(18 + Math.sqrt(k && k < 14 ? thickness[k - 1] : 250) * .42) + "px");
    list.append(row);
  }
  for (const k of [15, 16]) {
    const swatch = make("i", {});
    swatch.style.background = "#" + ROCK[k][1];
    get("cover").append(make("p", {}, swatch, make("span", { textContent: ROCK[k][0] })));
  }
}

async function start() {
  data = await load();
  await new Promise(requestAnimationFrame);
  view = stage(get("map"), data, { small: small.matches, hovered: tip, touched: () => { get("tip").hidden = true; }, moved: () => { framed = null; }, whole: () => frame(() => view.home(), 2.2) });
  column();
  for (const p of PLACES) {
    const button = make("button", { type: "button", textContent: p.name });
    button.dataset.place = p.id;
    button.onclick = () => visit(p.id);
    get("places").append(button);
  }
  for (const label of LABELS) view.tag(...label);
  get("time").oninput = event => { halt(); setTime(event.target.value / 1000, true); };
  get("where-cut").oninput = event => { view.stop("cut"); setCut(event.target.value / 1000); };
  get("play").onclick = play;
  get("today").onclick = () => { halt(); setTime(TODAY); };
  get("cut").onclick = toggleCut;
  get("rock").onclick = () => tone(false);
  get("elevation").onclick = () => tone(true);
  document.querySelectorAll("#scale button").forEach(b => { b.onclick = () => scale(+b.dataset.lift); });
  get("in").onclick = () => { framed = null; view.zoom(.72); };
  get("out").onclick = () => { framed = null; view.zoom(1.38); };
  get("reset").onclick = () => visit(place.id);
  get("show").onclick = () => { const open = document.body.classList.toggle("open"); get("show").setAttribute("aria-expanded", String(open)); };
  get("about").onclick = () => get("details").showModal();
  get("close").onclick = () => get("details").close();
  addEventListener("resize", () => {
    get("tip").hidden = true;
    layout();
    if (framed) frame(framed);
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden && playing) halt(); });
  setTime(TODAY);
  layout();
  visit(asked.get("place"), true);
  get("load").hidden = true;
  document.body.classList.add("ready");
  window.swell = { view, data, setTime, putBack, setCut, visit, tone, scale };
}
start().catch(error => {
  console.error(error);
  document.body.classList.add("failed");
  get("load").hidden = false;
  get("load").replaceChildren("The 3D map could not open here. ", make("a", { href: "/notes/shading-the-san-rafael-swell/", textContent: "The Day 27 map shows the same ground." }));
});
