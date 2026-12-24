import { LIMIT, PACE, load, network, schedule } from "./model.js";
import { ease, stage } from "./scene.js";

const $ = s => document.querySelector(s), DATA = "/projects/walk-to-transit/data/";
const FIRST = 4, LAST = 25; // hours on the clock; 25 is 1 a.m.
const NAMES = { weekday: "Thursday, November 5", saturday: "Saturday, November 7", sunday: "Sunday, November 8" };
// Places in meters from the southwest corner of the model.
const STARTS = [["Jordan Park", 3565, 5513], ["Pioneer Park", 5228, 7161], ["Liberty Park", 7447, 5362]];
const LABELS = [["Downtown", 6076, 7541, "area"], ["University of Utah", 10043, 7501, "area"], ["Sugar House", 8731, 2851, "area"], ["Glendale", 2493, 3970, "area"],
  ["Rose Park", 3055, 9100, "area"], ["The Avenues", 8028, 8576, "area"], ["I-15", 4984, 3944, "road"], ["I-80", 1266, 7647, "road"], ["Jordan River", 3280, 6515, "water"]];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const state = { day: "weekday", time: 12 * 3600, spot: null, walk: null, reach: [], circle: 0, walked: 0, all: false };
let map, net, plan, data, hours, playing = 0, walking = 0, blending = 0;

const clock = s => { const m = Math.round(s / 60), h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const hourName = h => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const short = name => name.replace(/\s*\([^)]*\)\s*$/, "").replace(/^To /, ""); // a sign without its cross streets
const SIDES = { NB: "northbound", SB: "southbound", EB: "eastbound", WB: "westbound" };
const stopName = name => name.replace(/\s*\(([NSEW]B)\)\s*$/, (_, side) => `, ${SIDES[side]}`);
const phone = () => innerWidth <= 760 && innerHeight > 520, SHOWN = () => phone() || innerHeight <= 520 ? 1 : innerHeight <= 800 ? 3 : 4;
const click = matchMedia("(pointer: coarse)").matches ? "Tap" : "Click";
// Sunrise was about 7:05 am and sunset about 5:20 pm in early November.
// The clock never rests between .46 and .56, where the ground is a middle gray that hides the streets.
const night = s => {
  const h = s / 3600, step = (a, b) => ease(Math.min(1, Math.max(0, (h - a) / (b - a)))), v = 1 - step(6.5, 7.4) + step(16.9, 18);
  return v <= .46 || v >= .56 ? v : v < .51 ? .46 : .56;
};

const wide = () => 175 * Math.max(1, 1.25 / (innerWidth / innerHeight)); // units away to see the whole city
const needed = () => state.spot ? map.fit(18) : wide();
let framed = { needed: 1, width: 0, height: 0 };
const remember = () => { framed = { needed: needed(), width: innerWidth, height: innerHeight }; };
function frame(time = 0) {
  const { size } = data.ground, { x, y } = state.spot ?? { x: size[0] * .5, y: size[1] * .47 };
  remember();
  map.look(x, y, framed.needed, { time: reduced.matches ? 0 : time });
}
// The light moves toward the hour at a steady pace, so a jump on the clock is a short sunset and not a flash.
let light = 0, lighting = 0;
function dusk() {
  if (lighting) return;
  if (reduced.matches) return map.night(light = night(state.time));
  let last = performance.now();
  const step = now => {
    const goal = night(state.time), most = (now - last) / 1000 * 2.2; last = now;
    light += Math.max(-most, Math.min(most, goal - light)); map.night(light);
    lighting = light === goal ? 0 : requestAnimationFrame(step);
  };
  lighting = requestAnimationFrame(step);
}

const tierCache = new Map();
function tiers() {
  const hour = Math.floor(state.time / 3600), key = state.day + hour;
  if (!tierCache.has(key)) {
    const t = plan.tiers(state.day, hour), walk = set => net.walk([...set].map(s => [data.stops.node[s], 0]));
    const level = Float32Array.from(data.stops.stops, (_, s) => t.ten.has(s) ? 3 : t.fifteen.has(s) ? 2 : t.any.has(s) ? 1 : 0);
    tierCache.set(key, [walk(t.any), walk(t.fifteen), walk(t.ten), level]);
  }
  if (key === state.key) return;
  state.key = key;
  map.tiers(...tierCache.get(key));
  cancelAnimationFrame(blending);
  if (reduced.matches) return map.mix(1);
  const start = performance.now(), step = now => { const t = Math.min(1, (now - start) / 450); map.mix(ease(t)); if (t < 1) blending = requestAnimationFrame(step); };
  blending = requestAnimationFrame(step);
}

function list() {
  if (!state.spot) return;
  const { signs, stops } = data.stops, found = plan.next(state.day, state.time, state.reach.filter(r => r[1] <= state.walked));
  const routes = new Set(found.map(f => signs[f.sign][0])).size; // both directions of a route count once
  $("#found").textContent = found.length ? `${plural(routes, "route")} to catch in the next hour` : state.walked < LIMIT ? "Nothing to catch yet" : "Nothing to catch in the next hour";
  $("#found").classList.toggle("none", !found.length && state.walked >= LIMIT);
  $("#list").replaceChildren(...found.slice(0, state.all ? found.length : SHOWN()).map(f => {
    const li = document.createElement("li"), [route, type, head] = signs[f.sign], wait = Math.round((f.time - state.time) / 60), walk = Math.max(1, Math.round(f.meters / PACE / 60));
    const badge = document.createElement("b"), text = document.createElement("span"), small = document.createElement("small"), when = document.createElement("em");
    badge.textContent = type === "3" ? route : route.replace(" Line", ""); badge.className = type === "3" ? "bus" : "rail";
    text.textContent = short(head); small.textContent = `${walk} min walk to ${stopName(stops[f.stop])}`; text.append(small);
    when.textContent = `${wait} min`; li.append(badge, text, when);
    return li;
  }));
  $("#more").hidden = found.length <= SHOWN(); $("#more").textContent = state.all ? "Show fewer" : `Show ${found.length - SHOWN()} more`; $("#more").setAttribute("aria-expanded", state.all);
}

function show() {
  $("#when").textContent = clock(state.time);
  $("#time").value = state.time; $("#time").setAttribute("aria-valuetext", `${clock(state.time)}, ${NAMES[state.day]}`);
  $("#date").textContent = NAMES[state.day];
  const h = Math.floor(state.time / 3600), v = hours[state.day][h], share = v[1] / hours.residents;
  $("#share").textContent = share && share < .1 ? `${(share * 100).toFixed(1)}%` : `${Math.round(share * 100)}%`;
  $("#hour").textContent = `of Wasatch Front residents are a 10‑minute walk from service every 15 minutes or better, from ${hourName(h)} to ${hourName(h + 1)}`;
  $("#cursor").style.left = `${(state.time / 3600 - FIRST) / (LAST - FIRST) * 100}%`;
  dusk(); tiers(); list();
}

function chart() {
  const w = 1000, h = 100, top = .6, day = hours[state.day], x = k => (k - FIRST) / (LAST - FIRST) * w, y = n => h - n / hours.residents / top * h;
  const area = column => { let d = `M0 ${h}`; for (let k = FIRST; k < LAST; k++) d += `L${x(k)} ${y(day[k][column])}L${x(k + 1)} ${y(day[k][column])}`; return `${d}L${w} ${h}Z`; };
  $("#any").setAttribute("d", area(4)); $("#fifteen").setAttribute("d", area(1)); $("#ten").setAttribute("d", area(0));
}

function start(spot, { fly = false, name = "" } = {}) {
  cancelAnimationFrame(walking);
  const walk = net.from(spot), { node, x, y } = data.stops, stopWalk = Float32Array.from(node, n => walk[n]);
  Object.assign(state, { spot, reach: [], circle: 0, walked: 0, all: false });
  for (let i = 0; i < node.length; i++) {
    if (stopWalk[i] <= LIMIT) state.reach.push([i, stopWalk[i]]);
    if (Math.hypot(x[i] * data.unit - spot.x, y[i] * data.unit - spot.y) <= LIMIT) state.circle++;
  }
  map.door(spot, walk, stopWalk, data.streets);
  map.label("start", spot.x, spot.y); map.label("half", spot.x, spot.y + LIMIT + 25);
  document.body.classList.add("walking");
  for (const b of document.querySelectorAll("#starts button")) b.setAttribute("aria-pressed", b.textContent === name);
  $("#door").hidden = false; $("#hint").textContent = `${click} any street to start somewhere else.`;
  fit();
  if (fly) frame(1500); else remember();
  const reached = m => state.reach.filter(r => r[1] <= m).length;
  const say = m => {
    const had = reached(state.walked);
    state.walked = Math.min(m, LIMIT);
    if (m >= LIMIT || reached(state.walked) !== had) list();
    $("#minutes").textContent = `${Math.min(10, Math.floor(m / PACE / 60))} min`;
    $("#stops").innerHTML = m >= LIMIT ? `The half-mile circle holds <b>${plural(state.circle, "stop")}</b>. The streets reach <b>${reached(LIMIT)}</b>.` : `${plural(reached(m), "stop")} so far`;
  };
  list();
  if (reduced.matches) { map.progress({ open: 1, fill: .03, walk: 1000, focus: 1 }); return say(LIMIT); }
  const began = performance.now() + (fly ? 900 : 0), step = now => {
    const t = Math.max(0, (now - began) / 1000), open = ease(Math.min(1, t / .8)), go = Math.max(0, t - 1.1), m = go * 125;
    map.progress({ open, fill: .13 * (1 - Math.min(1, go / 5) * .75), walk: Math.min(m, 1000), focus: ease(Math.min(1, t / .8)) });
    say(m);
    if (m < 1000) walking = requestAnimationFrame(step);
  };
  walking = requestAnimationFrame(step);
}

// The whole city again, in full color, without the walk.
function clear() {
  cancelAnimationFrame(walking);
  Object.assign(state, { spot: null, reach: [], walked: 0 });
  map.progress({ open: 0, fill: 0, walk: 0, focus: 0 });
  map.label("start", 0, 0, false); map.label("half", 0, 0, false);
  for (const b of document.querySelectorAll("#starts button")) b.setAttribute("aria-pressed", false);
  $("#door").hidden = true; $("#hint").textContent = `${click} any street to start a walk.`; document.body.classList.remove("walking");
  fit();
  frame(1200);
}

// The open part of the window, between the panels. A list opened to its full length covers the map for a moment, so it counts as closed.
function fit() {
  const more = [...$("#list").children].slice(SHOWN()), scroll = $("#card").scrollTop;
  for (const row of more) row.style.display = "none";
  const deck = $("#deck").getBoundingClientRect();
  document.body.style.setProperty("--deck", `${deck.height}px`);
  const card = $("#card").getBoundingClientRect();
  for (const row of more) row.style.display = "";
  $("#card").scrollTop = scroll;
  map.free(phone() ? { left: 0, top: card.bottom, bottom: innerHeight - deck.top } : { left: card.right, top: 0, bottom: innerHeight - deck.top });
}

function hover(stop, x, y) {
  const tip = $("#tip");
  tip.hidden = stop < 0;
  if (stop < 0) return;
  const h = Math.floor(state.time / 3600), { count, ways, first, last, wait } = plan.hour(state.day, h, stop);
  const name = document.createElement("b"), text = document.createElement("span");
  name.textContent = stopName(data.stops.stops[stop]);
  text.textContent = !count ? "No departures this hour"
    : first >= h * 3600 ? `First departure of the day: ${clock(first)}`
    : last < (h + 1) * 3600 ? `Last departure of the day: ${clock(last)}`
    : wait < Infinity ? `Longest wait this hour: ${Math.round(wait / 60)} min${ways > 1 ? " in the best served direction" : ""}`
    : `${plural(count, "departure")} this hour`;
  tip.replaceChildren(name, text);
  tip.style.left = `${Math.min(x + 14, innerWidth - tip.offsetWidth - 10)}px`; tip.style.top = `${Math.max(10, y - tip.offsetHeight - 12)}px`;
}

function play(on) {
  cancelAnimationFrame(playing); playing = 0;
  $("#play").setAttribute("aria-pressed", on); $("#play").textContent = on ? "Pause" : "Play the day";
  if (!on) return;
  if (state.time >= (LAST - .2) * 3600) state.time = FIRST * 3600;
  let last = performance.now();
  const step = now => {
    state.time = Math.min((LAST - .01) * 3600, state.time + (now - last) / 1000 * 2700); last = now; show();
    if (state.time < (LAST - .02) * 3600) playing = requestAnimationFrame(step); else play(false);
  };
  playing = requestAnimationFrame(step);
}

async function open() {
  const json = async f => { const r = await fetch(DATA + f); if (!r.ok) throw new Error(f); return r.json(); };
  const [streets, stops, buildings, ground, shares] = await Promise.all([load(DATA + "streets.bin.gz"), load(DATA + "stops.bin.gz"), load(DATA + "buildings.bin.gz"), json("ground.json"), json("clock.json")]);
  data = { streets, stops, buildings, ground, unit: ground.unit }; hours = shares;
  net = network(streets, ground.unit); plan = schedule(stops);
  map = stage($("#map"), { picked(x, y) { const spot = net.snap(x, y); if (spot) start(spot); else $("#hint").textContent = "No street close to that spot. Try another."; }, hovered: hover });
  map.build(data, net);
  map.labels([{ name: "start", text: "Start", kind: "start", x: 0, y: 0, show: false, up: .3 },
    { name: "half", text: "Half a mile", kind: "half", x: 0, y: 0, show: false }, ...LABELS.map(([text, x, y, kind]) => ({ name: text, text, x, y, kind }))]);
  fit();
  addEventListener("resize", () => {
    const held = state.spot && map.holds(state.spot.x, state.spot.y, LIMIT);
    if (state.spot) list();
    fit();
    const now = needed(), bar = innerWidth === framed.width && Math.abs(innerHeight - framed.height) < 120;
    // A phone's address bar changes only the height, by a little. That moves the camera only if the circle no longer fits.
    if (bar ? held && !map.holds(state.spot.x, state.spot.y, LIMIT) : Math.max(now / framed.needed, framed.needed / now) > 1.12) frame();
  });
  chart(); show();
  for (const [name, x, y] of STARTS) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = name; b.setAttribute("aria-pressed", false);
    b.addEventListener("click", () => start(net.snap(x, y, 250), { fly: true, name })); $("#starts").append(b);
  }
  $("#time").addEventListener("input", e => { play(false); state.time = Number(e.target.value); show(); });
  $("#play").addEventListener("click", () => play(!playing));
  for (const b of document.querySelectorAll("#days button")) b.addEventListener("click", () => {
    state.day = b.dataset.day;
    for (const o of document.querySelectorAll("#days button")) o.setAttribute("aria-pressed", o === b);
    chart(); show();
  });
  $("#city").addEventListener("click", clear);
  $("#more").addEventListener("click", () => { state.all = !state.all; list(); });
  frame();
  document.body.classList.add("ready"); $("#load").hidden = true;
  $("#hint").textContent = `${click} any street to start a walk.`;
  const [name, x, y] = STARTS[0];
  setTimeout(() => { if (!state.spot) start(net.snap(x, y, 250), { fly: true, name }); }, 1600);
  window.walk = { map, net, plan, data, state, start, show }; // for checks while this is a draft
}
open().catch(error => { console.error(error); $("#load").textContent = "The map did not load. Reload the page to try again."; });
