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
const state = { day: "weekday", time: 12 * 3600, spot: null, walk: null, reach: [], circle: 0 };
let map, net, plan, data, hours, playing = 0, walking = 0, blending = 0;

const clock = s => { const m = Math.round(s / 60), h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const hourName = h => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// Sunrise was about 7:05 am and sunset about 5:20 pm in early November.
const night = s => { const h = s / 3600, step = (a, b) => ease(Math.min(1, Math.max(0, (h - a) / (b - a)))); return 1 - step(6.5, 7.4) + step(16.9, 18); };

const wide = () => 175 * Math.max(1, 1.25 / (innerWidth / innerHeight)); // units away to see the whole city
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
  const found = plan.next(state.day, state.time, state.reach), { signs, stops } = data.stops;
  const routes = new Set(found.map(f => signs[f.sign][0])).size; // both directions of a route count once
  $("#found").textContent = found.length ? `${plural(routes, "route")} to catch in the next hour` : "Nothing to catch in the next hour";
  $("#found").classList.toggle("none", !found.length);
  $("#list").replaceChildren(...found.slice(0, 5).map(f => {
    const li = document.createElement("li"), [route, type, head] = signs[f.sign], wait = Math.round((f.time - state.time) / 60), walk = Math.max(1, Math.round(f.meters / PACE / 60));
    const badge = document.createElement("b"), text = document.createElement("span"), small = document.createElement("small"), when = document.createElement("em");
    badge.textContent = type === "3" ? route : route.replace(" Line", ""); badge.className = type === "3" ? "bus" : "rail";
    text.textContent = head; small.textContent = `${walk} min walk to ${stops[f.stop]}`; text.append(small);
    when.textContent = `${wait} min`; li.append(badge, text, when);
    return li;
  }));
  $("#more").textContent = found.length > 5 ? `and ${found.length - 5} more` : "";
}

function show() {
  $("#when").textContent = clock(state.time);
  $("#time").value = state.time; $("#time").setAttribute("aria-valuetext", `${clock(state.time)}, ${NAMES[state.day]}`);
  $("#date").textContent = NAMES[state.day];
  const h = Math.floor(state.time / 3600), v = hours[state.day][h], share = v[1] / hours.residents;
  $("#share").textContent = share && share < .1 ? `${(share * 100).toFixed(1)}%` : `${Math.round(share * 100)}%`;
  $("#hour").textContent = `of Wasatch Front residents are a 10-minute walk from service every 15 minutes or better, ${hourName(h)} to ${hourName(h + 1)}`;
  $("#cursor").style.left = `${(state.time / 3600 - FIRST) / (LAST - FIRST) * 100}%`;
  map.night(night(state.time)); tiers(); list();
}

function chart() {
  const w = 1000, h = 100, top = .6, day = hours[state.day], x = k => (k - FIRST) / (LAST - FIRST) * w, y = n => h - n / hours.residents / top * h;
  const area = column => { let d = `M0 ${h}`; for (let k = FIRST; k < LAST; k++) d += `L${x(k)} ${y(day[k][column])}L${x(k + 1)} ${y(day[k][column])}`; return `${d}L${w} ${h}Z`; };
  $("#any").setAttribute("d", area(4)); $("#fifteen").setAttribute("d", area(1)); $("#ten").setAttribute("d", area(0));
}

function start(spot, { fly = false, name = "" } = {}) {
  cancelAnimationFrame(walking);
  const walk = net.from(spot), { node, x, y } = data.stops, stopWalk = Float32Array.from(node, n => walk[n]);
  state.spot = spot; state.reach = []; state.circle = 0;
  for (let i = 0; i < node.length; i++) {
    if (stopWalk[i] <= LIMIT) state.reach.push([i, stopWalk[i]]);
    if (Math.hypot(x[i] * data.unit - spot.x, y[i] * data.unit - spot.y) <= LIMIT) state.circle++;
  }
  map.door(spot, walk, stopWalk, data.streets);
  map.label("start", spot.x, spot.y);
  if (fly) map.look(spot.x, spot.y, innerWidth < 760 ? 52 : 36, { time: reduced.matches ? 0 : 1500 });
  for (const b of document.querySelectorAll("#starts button")) b.setAttribute("aria-pressed", b.textContent === name);
  $("#door").hidden = false; $("#hint").textContent = "Click any street to start somewhere else.";
  const reached = m => state.reach.filter(r => r[1] <= m).length;
  const say = m => {
    $("#minutes").textContent = `${Math.min(10, Math.floor(m / PACE / 60))} min`;
    $("#stops").innerHTML = m >= LIMIT ? `The circle holds <b>${plural(state.circle, "stop")}</b>. The streets reach <b>${reached(LIMIT)}</b>.` : `${plural(reached(m), "stop")} so far`;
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
  map = stage($("#map"), { picked(x, y) { const spot = net.snap(x, y); if (spot) start(spot); else $("#hint").textContent = "No street close to that spot. Try another."; } });
  map.build(data, net);
  map.labels([{ name: "start", text: "Start", kind: "start", x: 0, y: 0, show: false, up: .3 }, ...LABELS.map(([text, x, y, kind]) => ({ name: text, text, x, y, kind }))]);
  const fit = () => map.free(innerWidth < 760 ? 0 : $("#card").offsetWidth + 24, $("#deck").offsetHeight);
  fit(); addEventListener("resize", fit);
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
  $("#city").addEventListener("click", () => map.look(ground.size[0] * .5, ground.size[1] * .47, wide(), { time: 1200 }));
  map.look(ground.size[0] * .5, ground.size[1] * .47, wide());
  document.body.classList.add("ready"); $("#load").hidden = true;
  const [name, x, y] = STARTS[0];
  setTimeout(() => { if (!state.spot) start(net.snap(x, y, 250), { fly: true, name }); }, 1600);
  window.walk = { map, net, plan, data, state, start, show }; // for checks while this is a draft
}
open().catch(error => { console.error(error); $("#load").textContent = "The map did not load. Reload the page to try again."; });
