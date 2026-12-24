import { FT, REGIONS, SHARED, STATES, curveAt, loadLake, loadWest, valueAt } from "./model.js";
import { ease, stage } from "./scene.js";
import { STEPS } from "./tour.js";

const get = id => document.getElementById(id);
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const options = new URLSearchParams(location.search);
const narrow = matchMedia("(max-width: 900px)"), reduced = matchMedia("(prefers-reduced-motion: reduce)");
// Turn and tilt for each lake. A tall window looks up the lake from the dam.
const LOOK = { powell: { wide: [-32, 40], tall: [52, 46] }, mead: { wide: [6, 40], tall: [78, 46] } };
let west, view, name = "reservoirs", month = 10, chosen = -1, busy = "", turn = 0, about = null;
const lakes = {};
const GOAL = { reservoirs: 0, regions: 1, all: 2 }; // how far the water is joined

// Reclamation's own full levels, in acre-feet, from Technical Appendix 3 of its 2026 Final EIS.
const OPERATOR = { "Lake Mead": 26.12e6, "Lake Powell": 23.31e6 };

const isLake = () => name in west.lakes;
const volume = v => v >= 999500 ? (v / 1e6).toFixed(v >= 99.95e6 ? 0 : v >= 9.995e6 ? 1 : 2) + " million acre-feet" : whole.format(v < 10000 ? v : Math.round(v / 100) * 100) + " acre-feet";
const percent = (v, cap) => (v / cap * 100).toFixed(v / cap < .0995 || v / cap === 1 ? 1 : 0) + "%";
const monthName = (k, style = "long") => new Date(west.months[k] + "-15T12:00").toLocaleString("en-US", { month: style, year: "numeric" });
const waterOf = lake => west.reservoirs.find(r => r.name === west.lakes[lake].name);
const regionAt = i => west.regions[i - view.count.reservoirs];

// What the card and the chart are about.
function subject() {
  if (isLake()) return waterOf(name);
  if (about) return about;
  if (chosen >= 0) return view.nameOf(chosen);
  return west.all;
}

function rows(list) {
  get("facts").replaceChildren(...list.map(([term, big, rest = ""]) => {
    const row = document.createElement("div"), dt = document.createElement("dt"), dd = document.createElement("dd"), b = document.createElement("b");
    dt.textContent = term; b.textContent = big;
    dd.append(b, rest && " " + rest);
    row.append(dt, dd);
    return row;
  }));
}
function split(v) { const [first, ...rest] = volume(v).split(" "); return [first, rest.join(" ")]; }

let written = "";
function write() {
  const item = subject(), now = valueAt(item.series, month), k = Math.round(month), settled = item.series[k];
  get("month").textContent = monthName(k);
  get("share").textContent = now == null ? "No value this month" : `${(now / item.cap * 100).toFixed(1)}% full${about && !isLake() ? ", " + about.name.replace(" Reservoir", "") : item === west.all && !narrow.matches ? ", combined" : ""}`;
  get("cursor").setAttribute("x1", month * 100);
  get("cursor").setAttribute("x2", month * 100);
  get("time").setAttribute("aria-valuetext", `${monthName(k)}, ${settled == null ? "no value" : percent(settled, item.cap) + " full"}`);
  const mark = [name, chosen, k, busy === "tour", about?.name].join();
  if (mark === written) return;
  written = mark;
  const told = busy === "tour", theirs = OPERATOR[item.name];
  const basis = document.querySelector("#basis span");
  if (basis) basis.textContent = theirs ? `${percent(settled, item.cap)} of listed capacity. By Reclamation's smaller full level, ${percent(settled, theirs)}.` : "Percent of listed capacity, not of a climate normal.";
  if (isLake()) {
    const lake = west.lakes[name], feet = lake.feet[k], below = lake.full - Math.round(feet);
    if (!told) {
      get("name").textContent = `${lake.name}, ${monthName(k)}`;
      get("text").textContent = `The orange ground is ${whole.format(Math.round((curveAt(lake.curve, lake.full, 2) - curveAt(lake.curve, feet, 2)) / 1000) * 1000)} acres that a full lake would cover.`;
    }
    rows([["Lake level", whole.format(feet), "feet"], ["Below full", whole.format(below), "feet"], ["Usable storage", ...split(settled)]]);
    gauge(lake, feet);
  } else if (about) {
    rows([[about.name, percent(settled, item.cap), "full"], ["Stored", ...split(settled)], ["Capacity", ...split(item.cap)]]);
  } else if (chosen >= 0) {
    const low = Math.min(...item.series.filter(v => v != null)), high = Math.max(...item.series.filter(v => v != null));
    if (!told) {
      get("name").textContent = item.label || item.name;
      get("text").textContent = item.state ? `${SHARED[item.name] || STATES[item.state]}, in the ${REGIONS[item.region].name} region.` : `${item.count} reservoirs with a value for every month.`;
    }
    rows([["Stored", ...(settled == null ? ["No value"] : split(settled))], ["Capacity", ...split(item.cap)],
      ["Share full", settled == null ? "–" : percent(settled, item.cap)], ["Lowest and highest", percent(low, item.cap) + " to " + percent(high, item.cap)]]);
  } else if (name === "regions") {
    if (!told) {
      get("name").textContent = "Where the water is";
      get("text").textContent = "Each tank holds the water of one river region, still at the same scale.";
    }
    rows([...west.regions].sort((a, b) => b.cap - a.cap).map(g => [g.short.replace("Columbia and ", ""), percent(g.series[k], g.cap), `of ${(g.cap / 1e6).toFixed(1)} million acre-feet`]));
  } else {
    const full = west.whole.filter(r => r.series[k] / r.cap >= .8).length, low = west.whole.filter(r => r.series[k] / r.cap < .2).length;
    if (!told) {
      get("name").textContent = name === "all" ? "All the water in one tank" : monthName(k);
      get("text").textContent = name === "all"
        ? `Spread over all of Utah, this much water would be ${(item.series[k] / 54.335e6).toFixed(1)} feet deep.`
        : `${full} of the ${item.count} reservoirs with full records are at least 80% full, and ${low} are under 20%.`;
    }
    rows([["Stored", ...split(item.series[k])], ["Capacity", ...split(item.cap)], ["Share full", (item.series[k] / item.cap * 100).toFixed(1) + "%"]]);
  }
}

// A ruler for the lake: full, now, the level that power needs, and the lowest outlets.
function gauge(lake, feet) {
  const bottom = lake.dead - 45, y = f => 8 + (lake.full - f) / (lake.full - bottom) * 136;
  const marks = [[lake.full, "Full"], [lake.power, "Minimum for power"], [lake.dead, "Lowest outlets"]];
  let now = y(feet);
  const near = marks.map(([f]) => y(f)).find(v => Math.abs(v - now) < 14);
  if (near !== undefined) now = near - 14;
  get("gauge").setAttribute("aria-label", `Level ${whole.format(feet)} feet. ` + marks.map(([f, text]) => `${text}: ${whole.format(f)} feet.`).join(" "));
  get("gauge").innerHTML = `<rect x="1" y="8" width="52" height="136" rx="3" fill="#e9c6a2"/><rect x="1" y="${y(feet)}" width="52" height="${144 - y(feet)}" fill="#366da3"/>
    <rect x="1" y="${y(lake.dead)}" width="52" height="${144 - y(lake.dead)}" fill="#173f88"/><rect x="1" y="8" width="52" height="136" rx="3" fill="none" stroke="#4c6167"/>` +
    marks.map(([f, text]) => `<line x1="53" x2="64" y1="${y(f)}" y2="${y(f)}" stroke="#4c6167"/><text x="70" y="${y(f) + 4}">${text}</text><text x="286" y="${y(f) + 4}" text-anchor="end">${whole.format(f)} ft</text>`).join("") +
    `<path d="M53 ${y(feet)}L64 ${now}" stroke="#b2401f" stroke-width="2" fill="none"/><text class="now" x="70" y="${now + 4}">${monthName(Math.round(month), "short")}</text><text class="now" x="286" y="${now + 4}" text-anchor="end">${whole.format(feet)} ft</text>`;
}

function chart() {
  const { series, cap } = subject(), y = v => (100 - Math.min(1.04, v / cap) * 100).toFixed(1);
  const runs = [];
  series.forEach((v, k) => { if (v == null) return; if (k && series[k - 1] != null && runs.length) runs.at(-1).push([k, v]); else runs.push([[k, v]]); });
  get("curve").setAttribute("d", runs.map(run => "M" + run.map(([k, v]) => `${k * 100} ${y(v)}`).join("L")).join(""));
  get("area").setAttribute("d", runs.map(run => `M${run[0][0] * 100} 100L${run.map(([k, v]) => `${k * 100} ${y(v)}`).join("L")}L${run.at(-1)[0] * 100} 100Z`).join(""));
}

function setMonth(value) {
  month = Math.min(10, Math.max(0, value));
  get("time").value = month;
  view.month(month);
  write();
}

function refresh() {
  written = "";
  for (const button of document.querySelectorAll("#views button")) button.setAttribute("aria-pressed", String(button.dataset.view === name));
  const strip = get("views"), on = strip.querySelector('[aria-pressed="true"]');
  strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2;
  document.body.classList.toggle("in-lake", isLake());
  document.body.classList.toggle("in-regions", name === "regions");
  get("gauge").toggleAttribute("hidden", !isLake());
  get("key").hidden = isLake();
  get("sheet").hidden = !isLake() || busy === "tour";
  get("clear").hidden = chosen < 0 || isLake() || busy === "tour";
  get("clear").textContent = name === "regions" ? "Back to all regions" : "Back to all reservoirs";
  chart();
  write();
  layout();
}

// Tell the stage which part of the window no panel covers, so the map sits in the middle of it.
function layout() {
  const box = id => get(id).getBoundingClientRect(), card = box("card"), deck = box("deck");
  const tools = document.querySelector(".tools").getBoundingClientRect();
  view.room(options.has("shot") ? { left: 30, top: 70, right: innerWidth - 30, bottom: innerHeight - 40 }
    : narrow.matches ? { left: 10, right: innerWidth - 10, top: card.bottom + 26, bottom: deck.top - 12 }
    : { left: card.right + 18, right: innerWidth - 30, top: 84, bottom: deck.top - 16 }, options.has("shot") ? [] : [{ l: tools.left, r: tools.right, t: tools.top, b: tools.bottom }]);
}

// Finish joining the water for the view that is open.
const settle = () => { if (!isLake()) view.joinTo(GOAL[name]); };

function halt() {
  view.stop();
  settle();
  const was = busy;
  busy = "";
  about = null;
  turn++;
  get("tour").textContent = "Guided tour";
  get("play").setAttribute("aria-label", "Play the months");
  get("play").querySelector("path").setAttribute("d", "M6 3.5v13l11-6.5z");
  if (was === "tour") refresh();
  if (was) setMonth(Math.round(month)); // never stop between two months
}
const pause = seconds => new Promise(done => setTimeout(done, reduced.matches ? 0 : seconds * 1000));
const moved = (to, seconds, also) => new Promise(done => view.go(to, seconds, also, done));

async function lakeOf(which) {
  if (!lakes[which]) {
    get("load").hidden = false;
    get("load").textContent = `Loading ${west.lakes[which].name}…`;
    try {
      const info = { ...west.lakes[which], look: LOOK[which] };
      lakes[which] = view.buildLake(await loadLake(which, info), info.places);
    } finally { get("load").hidden = true; }
  }
  return lakes[which];
}

// Change the view. A lake opens by flying at its cylinder and landing in the real basin.
async function open(next, { still = false, then } = {}) {
  const mine = turn, from = name;
  const target = () => then ? then() : view.home(GOAL[next]);
  if (next in west.lakes) {
    const r = waterOf(next), ready = lakeOf(next);
    ready.catch(() => {});
    if (!(from in west.lakes) && !still) {
      await view.joinTo(0, 1.2 * view.joined());
      if (mine !== turn) return false;
      const near = view.near(r.i);
      // Moving the map on the way calls the trip off, and the water goes back to where it was.
      const there = await new Promise(done => view.go({ ...near, dist: near.dist * .62 }, 1.7, undefined, arrived => { if (!arrived) settle(); done(arrived); }));
      if (!there || mine !== turn) return false;
    }
    view.veil.classList.add("on");
    try {
      const [lake] = await Promise.all([ready, pause(.34)]);
      if (mine !== turn) return false;
      name = next; chosen = -1;
      view.select(-1);
      view.lake(lake);
      refresh();
      const to = target();
      view.place(still ? to : { ...to, dist: Math.max(to.dist, Math.min(to.dist * 1.9, 415)), pitch: 64 });
      setMonth(month);
      await pause(.08);
      view.veil.classList.remove("on");
      if (!still) await moved(to, 2);
    } catch (error) {
      console.error(error);
      get("load").hidden = false;
      get("load").textContent = `${west.lakes[next].name} could not load. Please try again.`;
      setTimeout(() => { get("load").hidden = true; }, 4000);
      settle();
      view.go(view.home());
      return false;
    } finally { view.veil.classList.remove("on"); }
    return mine === turn;
  }
  const goal = GOAL[next];
  if (from in west.lakes) {
    view.veil.classList.add("on");
    await pause(.34);
    if (mine !== turn) { view.veil.classList.remove("on"); return false; }
    name = next;
    view.west();
    setMonth(month);
    if (!still && view.joined() === 0) view.place(view.near(waterOf(from).i));
    view.veil.classList.remove("on");
  }
  name = next;
  if (chosen >= 0 && next !== "reservoirs") { chosen = -1; view.select(-1); }
  refresh();
  const to = target(), seconds = Math.max(1.6, Math.abs(goal - view.joined()) * 2.6);
  if (still) { view.join(goal); view.place(to); return true; }
  await Promise.all([moved(to, seconds), view.joinTo(goal, seconds)]);
  return mine === turn;
}

function select(i, fly = true) {
  chosen = i;
  view.select(i);
  refresh();
  if (i >= 0 && fly) view.go(view.near(i), 1.6);
}

function play() {
  if (busy === "play") return halt();
  halt();
  busy = "play";
  get("play").setAttribute("aria-label", "Pause");
  get("play").querySelector("path").setAttribute("d", "M5 3.5h3.6v13H5zM11.4 3.5H15v13h-3.6z");
  // The months have their own clock, so the map can turn while they play.
  const from = month > 9.9 ? 0 : month, began = performance.now(), mine = turn;
  (function step(now) {
    if (mine !== turn) return;
    const at = Math.min(10, from + Math.max(0, now - began) / 950);
    setMonth(reduced.matches ? Math.floor(at) : at);
    if (at < 10) requestAnimationFrame(step); else halt();
  })(began);
}

async function tour(first = 0) {
  if (busy === "tour") { halt(); return view.go(view.home()); }
  halt();
  busy = "tour";
  const mine = turn;
  get("tour").textContent = "Stop the tour";
  if (chosen >= 0) select(-1, false);
  for (const step of STEPS.slice(first)) {
    about = step.about ? [...west.regions, ...west.reservoirs].find(r => r.name === step.about) : null;
    refresh();
    get("name").textContent = step.title;
    get("text").textContent = step.text;
    const [a, b] = step.month;
    if (step.view !== name) {
      if (step.view === "all") setMonth(a);
      if (!await open(step.view, { then: () => step.look(view) }) || mine !== turn) return;
      if (Math.abs(month - a) > .01) setMonth(a);
    } else {
      const start = month, to = step.look(view);
      if (Math.abs(start - a) > .01 || step !== STEPS[0]) await moved(to, 2.4, t => setMonth(start + (a - start) * t));
      else await moved(to, 1.2);
      if (mine !== turn) return;
    }
    const from = view.pose(), drift = { ...from, turn: from.turn + 5 };
    await new Promise(done => view.animate(step.seconds, t => {
      view.place(view.between(from, drift, t));
      if (a !== b) setMonth(a + (b - a) * ease(Math.min(1, t * 1.25)));
    }, done));
    if (reduced.matches) await new Promise(done => setTimeout(done, step.seconds * 1000));
    if (mine !== turn) return;
  }
  halt();
}

function tip(hit, x, y) {
  const box = get("tip");
  box.hidden = !hit;
  if (!hit) return;
  const title = document.createElement("strong"), text = document.createElement("span");
  if ("vessel" in hit) {
    const item = view.nameOf(hit.vessel), now = item.series[Math.round(month)];
    title.textContent = item.label || item.name;
    text.textContent = (now == null ? "No value this month" : `${percent(now, item.cap)} full: ${volume(now)}`) + ` of ${volume(item.cap)}`;
  } else {
    const lake = west.lakes[name], feet = (hit.meters - lake.datum) / FT, level = lake.feet[Math.round(month)];
    if (hit.lake && feet < level) { title.textContent = whole.format(level - feet) + " feet deep"; text.textContent = `In ${monthName(Math.round(month))}`; }
    else if (hit.lake) { title.textContent = "Dry ground"; text.textContent = `${whole.format(lake.full - feet)} feet under water when the lake is full`; }
    else { title.textContent = whole.format(Math.round(feet / 10) * 10) + " feet"; text.textContent = "Above the full lake"; if (feet < lake.full) text.textContent = "Below the dam"; }
  }
  box.replaceChildren(title, text);
  box.style.left = Math.min(x + 16, innerWidth - box.offsetWidth - 12) + "px";
  box.style.top = Math.max(8, y - box.offsetHeight - 14) + "px";
}

async function start() {
  if (options.has("shot")) document.body.classList.add("shot");
  west = await loadWest();
  view = stage(get("map"), west, {
    touched: () => { if (busy === "tour") halt(); get("tip").hidden = true; },
    hovered: tip,
    chosen: i => {
      if (busy === "tour") halt();
      get("tip").hidden = true;
      if (i < 0) { if (chosen >= 0) select(-1); return; }
      select(i);
    }
  });
  // Close to the dam, looking up the lake.
  view.close = () => {
    const { spots, toY, uniforms } = lakes.powell, dam = spots[0];
    return { x: dam.x + 9, y: toY(uniforms.uLevel.value), z: dam.z - 8, dist: 52, turn: 28, pitch: 24 };
  };
  get("names").append(...west.reservoirs.map(r => r.label).sort((a, b) => a.localeCompare(b)).map(label => Object.assign(document.createElement("option"), { value: label })));
  const ticks = get("ticks");
  west.months.forEach((_, k) => {
    if (narrow.matches && k % 5) return;
    const tick = document.createElement("span");
    tick.textContent = k === 0 || k === 10 ? monthName(k, "short") : monthName(k, "short").split(" ")[0];
    tick.style.left = k * 10 + "%";
    ticks.append(tick);
  });
  const asked = west.months.indexOf(options.get("month"));
  if (asked >= 0) month = asked;
  get("load").hidden = true;
  setMonth(month);
  refresh();
  view.place(view.home());
  document.body.classList.add("ready");

  get("time").addEventListener("input", event => { const at = +event.target.value; if (busy) halt(); setMonth(at); });
  // Keys step by one month, and a dragged slider settles on the nearest one.
  get("time").addEventListener("keydown", event => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -3, PageUp: 3, Home: -10, End: 10 }[event.key];
    if (!step) return;
    event.preventDefault();
    if (busy) halt();
    setMonth(Math.round(month) + step);
  });
  get("time").addEventListener("change", () => setMonth(Math.round(month)));
  get("play").addEventListener("click", play);
  get("tour").addEventListener("click", () => tour());
  get("views").addEventListener("click", event => {
    const next = event.target.dataset.view;
    if (!next) return;
    halt();
    if (next === name) { if (chosen >= 0) select(-1, false); return view.go(view.home()); }
    open(next);
  });
  const find = () => {
    const wanted = get("find").value.trim().toLowerCase();
    if (!wanted) return;
    const hit = west.reservoirs.find(r => r.label.toLowerCase() === wanted) || west.reservoirs.filter(r => r.label.toLowerCase().includes(wanted)).sort((a, b) => b.cap - a.cap)[0];
    get("find").setCustomValidity(hit ? "" : "No reservoir with that name is on this map.");
    get("find").reportValidity();
    if (!hit) return;
    halt();
    const go = () => { get("find").value = ""; get("find").blur(); select(hit.i); };
    if (name === "reservoirs") go(); else open("reservoirs", { then: () => view.home() }).then(done => { if (done) go(); });
  };
  get("find").addEventListener("change", find);
  get("find").addEventListener("input", () => get("find").setCustomValidity(""));
  get("find").addEventListener("keydown", event => { if (event.key === "Enter") find(); });
  get("clear").addEventListener("click", () => { halt(); select(-1); view.go(view.home()); });
  get("sheet").querySelector("input").addEventListener("change", event => { for (const lake of Object.values(lakes)) view.sheet(lake, event.target.checked ? 1 : 0); });
  get("labels").addEventListener("click", event => {
    const on = event.currentTarget.getAttribute("aria-pressed") !== "true";
    event.currentTarget.setAttribute("aria-pressed", String(on));
    view.labels(on);
  });
  get("reset").addEventListener("click", () => { if (busy === "tour") halt(); view.stop(); view.go(view.home()); });
  get("in").addEventListener("click", () => { if (busy === "tour") halt(); view.zoom(.72); });
  get("out").addEventListener("click", () => { if (busy === "tour") halt(); view.zoom(1.38); });
  addEventListener("resize", layout);
  addEventListener("keydown", event => { if (event.key === "Escape" && busy) halt(); });

  const first = options.get("view"), named = options.get("reservoir");
  if (first && document.querySelector(`[data-view="${CSS.escape(first)}"]`)) await open(first, { still: true });
  else if (named) { get("find").value = named; find(); }
  window.reservoirs = { view, west, setMonth, select, open, tour, name: () => name };
}

get("about").addEventListener("click", () => get("details").showModal());
get("why")?.addEventListener("click", () => { get("details").showModal(); get("percentages").focus(); get("percentages").scrollIntoView(); });
get("close").addEventListener("click", () => get("details").close());
get("details").addEventListener("click", event => { if (event.target === get("details")) get("details").close(); });
start().catch(error => {
  console.error(error);
  get("load").hidden = false;
  get("load").textContent = "The 3D map could not open on this device. The map notes show the same reservoirs.";
});
