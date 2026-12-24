import { EARTH, FT, ORDER, load, perMile } from "./model.js";
import { BOULDER, CLASSES, KEY, KIND, SYSTEMS, readable } from "./places.js";
import { ease, stage } from "./scene.js";

const get = id => document.getElementById(id), whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const small = matchMedia("(max-width: 900px), (max-height: 560px)"), asked = new URLSearchParams(location.search);
const make = (name, more, ...inside) => { const e = Object.assign(document.createElement(name), more); e.append(...inside); return e; };
const signed = (v, digits = 1) => (Math.abs(v) < .5 * 10 ** -digits ? "" : v < 0 ? "−" : "+") + Math.abs(v).toFixed(digits);
let view, data, system = "local", zone = null, cut = null, aimCut = .42, curved = true, framed = null, playing = 0, words = null;

const info = id => data.info.systems.find(s => s.id === id);
function say() {
  const s = info(system), z = zone === null ? null : s.zones[zone];
  let text = words || SYSTEMS[system].text;
  if (z) {
    const line = z.type === "OMC" ? `a line tilted ${z.tilt}° from north` : z.type === "TM" ? `the meridian at ${+(-z.lon).toFixed(2)}° W` : `the parallel at ${+z.lat.toFixed(2)}° N`;
    text = words || `${KIND[z.type]}, ${whole.format(z.miles)} square miles. It is built along ${line}${z.away > 5 ? `, ${whole.format(z.away)} miles outside the zone, so its paper leans` : ""}.`;
  }
  get("text").replaceChildren(...(z && !words ? [make("strong", { textContent: readable(z.name) }), " "] : []), text);
  get("share").textContent = z ? `${signed(z.range[0])} to ${signed(z.range[1])}` : `${s.within > 99 ? s.within : Math.round(s.within)}%`;
  get("of").textContent = z ? "feet per mile, the whole range in this zone" : system === "local" ? "of the land in these zones is within 1 foot per mile. They cover 40% of Utah." : "of Utah is within 1 foot per mile";
  document.querySelectorAll("#systems button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.id === system)));
  get("zone").value = zone === null ? "" : zone;
}

// Move the camera to a view that is worked out again when the window changes size.
function frame(make, seconds) {
  framed = make;
  const to = make();
  if (seconds) view.go(to, seconds); else { view.stop("view"); view.place(to); }
}
const TALL = 12;
const home = () => view.fit({ curve: curved ? 1 : 0, tallness: TALL, cut: cut === null ? null : aimCut, turn: cut === null ? -24 : -10, pitch: cut === null ? 32 : 15 });
// The stretch that suits all of Utah turns one road into a cliff, so close views use less of it.
const stretch = z => { const long = Math.max(z.box[2] - z.box[0], z.box[3] - z.box[1]); return long < 9e4 ? 4 : long < 18e4 ? 7 : TALL; };
function setTall(to, seconds) {
  const { uLift } = view.uniforms, from = uLift.value;
  if (from !== to) view.animate("tall", seconds || .01, t => { uLift.value = from + (to - from) * ease(t); });
}
function zoneView() {
  const z = info(system).zones[zone], [x0, y0, x1, y1] = z.box;
  // Look along the lean of the paper, from its low side.
  const a = data.paper(system, z.at[0], z.at[1]), d = 1500, near = (dx, dy) => data.paper(system, z.at[0] + dx, z.at[1] + dy)?.h ?? a.h;
  const east = near(d, 0) - near(-d, 0), north = near(0, d) - near(0, -d);
  const turn = Math.hypot(east, north) > 25 ? Math.atan2(east, north) * 180 / Math.PI + 72 : -24;
  return view.fit({ box: [x0, y0, x1, y1], turn, pitch: 21, curve: curved ? 1 : 0, tallness: stretch(z), only: zone, pad: 1.03 });
}
function reframe(seconds) {
  setTall(zone === null ? TALL : stretch(info(system).zones[zone]), seconds);
  frame(zone === null ? home : zoneView, seconds);
}

function choose(id, quick) {
  if (id === system && !quick) return;
  const from = system, { uTime, uFade } = view.uniforms;
  system = id;
  zone = null;
  view.uniforms.uPick.value = -1;
  view.plumb(null);
  get("tip").hidden = true;
  view.show(id, quick ? id : from);
  finder();
  say();
  layout();
  const gaps = from === "local" || id === "local", seconds = id === "local" || id === "regional" ? 2.6 : 1.8;
  view.animate("paper", quick ? .01 : seconds, t => {
    uTime.value = t;
    uFade.value = quick || !gaps ? 1 : Math.min(1, .25 + t * 3);
    view.refresh();
  });
}
function visit(k, seconds = 2.4) {
  zone = k;
  view.uniforms.uPick.value = k === null ? -1 : k;
  get("tip").hidden = true;
  view.plumb(null);
  view.stop("cut");
  if (cut !== null) setCut(null);
  say();
  layout();
  reframe(seconds);
}
function setCurve(on, seconds = 2.2) {
  const { uCurve } = view.uniforms, from = uCurve.value, to = on ? 1 : 0;
  curved = on;
  get("curve").setAttribute("aria-pressed", String(on));
  view.animate("curve", seconds, t => { uCurve.value = from + (to - from) * ease(t); });
  if (framed) reframe(seconds);
}
function setCut(value) {
  cut = value;
  view.setCut(value);
  get("cut").setAttribute("aria-pressed", String(value !== null));
  get("cut-at").hidden = value === null;
  if (value !== null) get("where-cut").value = Math.round(value * 1000);
}
function toggleCut(on = cut === null, to = .42) {
  if (!on) { view.stop("cut"); setCut(null); return framed && reframe(1.6); }
  if (zone !== null) visit(null, 0);
  aimCut = to;
  setCut(.01);
  frame(home, 2);
  view.animate("cut", 2, t => setCut(.01 + (to - .01) * ease(t)));
}

const STORY = [
  [7.5, () => { setCurve(true, .8); choose("utm"); frame(() => view.fit({ curve: 1, turn: -8, pitch: 12 }), 2.4); }, "The Earth curves and paper does not. A sheet can roll one way, but it can’t cup like a ball, so any flat map of Utah is right in some places and wrong in others."],
  [7.5, () => { toggleCut(true, .5); }, "This is UTM, one sheet for all of Utah. Where the paper meets the ground, a mapped mile is a true mile. In the middle it runs more than a mile and a half below sea level."],
  [6.5, () => { toggleCut(false); choose("spc83"); }, "State Plane 1983 uses three sheets. They bend less, but they were set near sea level, and all of Utah stands above them."],
  [6.5, () => { choose("state"); }, "The draft for 2022 starts by lifting the paper. This single sheet reaches into the land, and half of Utah is within a foot per mile."],
  [7, () => { setCurve(false); choose("regional"); }, "Now lay the Earth flat and cut the paper into 11 sheets, each at the height of its own valleys and ranges."],
  [7.5, () => { choose("local"); frame(() => view.fit({ curve: 0, turn: -24, pitch: 34 }), 2.4); }, "Then come 79 small sheets, most of them named for a highway."],
  [9, () => { visit(info("local").zones.findIndex(z => z.name === BOULDER), 3.4); }, "This one covers SR-12 over Boulder Mountain. Its center line is in Arizona, so here the paper leans, and climbs the mountain with the road."],
  [0, () => { setCurve(true); visit(null, 3); }, null]
];
function halt() {
  clearTimeout(playing);
  playing = 0;
  words = null;
  get("play").textContent = "Play the story";
  say();
}
function play(step = 0) {
  const [seconds, act, text] = STORY[step];
  words = null;
  act();
  words = text;
  if (step === STORY.length - 1) return halt();
  say();
  layout();
  get("play").textContent = "Stop";
  playing = setTimeout(() => play(step + 1), seconds * 1000);
}

function tip(spot, x, y) {
  const box = get("tip");
  box.hidden = !spot;
  view.plumb(spot);
  if (!spot) return;
  const lines = [`Ground ${whole.format(spot.ground / FT)} ft`];
  let title = "No sheet here";
  if (spot.paper !== null) {
    const gap = spot.paper - spot.ground, feet = perMile(gap), paper = spot.paper / FT;
    title = Math.abs(feet) < .05 ? "A mile is a mile here" : `${signed(feet)} feet per mile`;
    lines.push(`Paper ${whole.format(Math.abs(paper))} ft ${paper < 0 ? "below" : "above"} sea level`);
    const z = info(system).zones[spot.zone];
    if (info(system).zones.length > 1) lines.unshift(readable(z.name));
  } else if (spot.paper === null) lines.push("This land uses a regional zone");
  box.replaceChildren(make("strong", { textContent: title }), ...lines.map(textContent => make("span", { textContent })));
  box.style.left = Math.min(x + 16, innerWidth - 260) + "px";
  box.style.top = Math.min(Math.max(70, y - 20), innerHeight - 130) + "px";
}

// Tell the scene which part of the window no panel covers.
function layout() {
  const box = id => get(id).getBoundingClientRect(), card = box("card"), deck = box("deck"), beside = card.width < innerWidth / 2;
  document.documentElement.style.setProperty("--deck", Math.round(innerHeight - deck.top) + "px");
  view.room({ left: beside ? card.right + 20 : 12, right: innerWidth - (small.matches ? 12 : 76), top: beside ? 64 : card.bottom + 10, bottom: deck.top - (beside ? 20 : 64) });
}
function finder() {
  const select = get("zone"), zones = info(system).zones;
  get("find").hidden = zones.length < 4;
  const option = (z, k) => make("option", { value: k, textContent: readable(z.name) });
  select.replaceChildren(make("option", { value: "", textContent: `All ${zones.length} zones` }), ...zones.map((z, k) => [z, k]).sort((a, b) => readable(a[0].name).localeCompare(readable(b[0].name), "en", { numeric: true })).map(([z, k]) => option(z, k)));
}

async function start() {
  data = await load();
  await new Promise(requestAnimationFrame);
  view = stage(get("map"), data, {
    small: small.matches, hovered: tip, touched: () => { get("tip").hidden = true; if (playing) halt(); }, moved: () => { framed = null; }, whole: () => visit(null),
    clicked: (spot, x, y) => { if (spot && spot.zone !== null && info(system).zones.length > 3 && zone !== spot.zone) { if (playing) halt(); visit(spot.zone); } else tip(spot, x, y); }
  });
  for (const id of ORDER) {
    const s = SYSTEMS[id], button = make("button", { type: "button" }, make("b", { textContent: s.count }), make("span", {}, make("strong", { textContent: s.name }), make("small", { textContent: s.year })));
    button.dataset.id = id;
    button.setAttribute("aria-label", `${s.count} ${s.sheets}, ${s.name}`);
    button.onclick = () => { if (playing) halt(); const back = zone !== null; if (back && id === system) return visit(null); choose(id); if (back || framed) reframe(2); };
    get("systems").append(button);
  }
  CLASSES.forEach(color => { const i = make("i", {}); i.style.background = "#" + color; get("ramp").append(i); });
  KEY.forEach(text => get("steps").append(make("span", { textContent: text })));
  for (const [name, x, y] of data.info.places) view.tag(name, x, y, name.includes("Peak") ? "peak" : "town");
  get("play").onclick = () => playing ? halt() : play();
  get("curve").onclick = () => { if (playing) halt(); setCurve(!curved); };
  get("cut").onclick = () => { if (playing) halt(); toggleCut(); };
  get("where-cut").oninput = event => { view.stop("cut"); setCut(event.target.value / 1000); };
  get("zone").onchange = event => { if (playing) halt(); visit(event.target.value === "" ? null : +event.target.value); };
  get("in").onclick = () => { framed = null; view.zoom(.72); };
  get("out").onclick = () => { framed = null; view.zoom(1.38); };
  get("reset").onclick = () => { if (playing) halt(); visit(null); };
  get("about").onclick = () => get("details").showModal();
  get("close").onclick = () => get("details").close();
  addEventListener("resize", () => {
    get("tip").hidden = true;
    view.plumb(null);
    layout();
    if (framed) frame(framed);
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden && playing) halt(); });
  const first = ORDER.includes(asked.get("system")) ? asked.get("system") : "local";
  choose(first, true);
  frame(home);
  get("load").hidden = true;
  document.body.classList.add("ready");
  window.flatten = { view, data, choose, visit, setCurve, setCut, toggleCut, play, frame, EARTH };
}
start().catch(error => {
  console.error(error);
  document.body.classList.add("failed");
  get("load").hidden = false;
  get("load").replaceChildren("The 3D map could not open here. ", make("a", { href: "/notes/79-ways-to-flatten-utah/", textContent: "The Day 22 posters show the same zones." }));
});
