import { loadLake } from "/projects/western-reservoirs-3d/model.js";
import { dateOf, dayOf, loadCloseup, loadRecords, yearOf } from "./model.js";
import { CLOSE, LAKES, LOOKS, MORE, STEPS } from "./places.js";
import { FAR, ease, stage } from "./scene.js";
import { OLDEST, RAMP } from "./shaders.js";

const get = id => document.getElementById(id);
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const options = new URLSearchParams(location.search);
const narrow = matchMedia("(max-width: 900px), (max-height: 480px)"), sideways = matchMedia("(max-height: 480px) and (min-width: 561px)"), reduced = matchMedia("(prefers-reduced-motion: reduce)");
const ORDER = ["mead", "powell"], INK = { mead: "#1f55a5", powell: "#0c7a6f" };
const FLOOR = -330; // the bottom of the chart, in feet below each lake's peak
let records, view, name = "both", close = "", day = 0, busy = "", turn = 0;

const dateText = (d, style = "long") => dateOf(d).toLocaleDateString("en-US", { year: "numeric", month: style, day: "numeric", timeZone: "UTC" });
const monthText = d => dateOf(d).toLocaleDateString("en-US", { year: "numeric", month: "long", timeZone: "UTC" });
const thousand = v => whole.format(Math.round(v / 1000) * 1000);
const span = years => years < 1 / 12 ? "less than a month" : years < 1 ? `${Math.round(years * 12) || 1} month${Math.round(years * 12) === 1 ? "" : "s"}` : years < 1.96 ? "about a year" : `${Math.round(years)} years`;
const shown = () => name === "both" ? ORDER : [name];

// ---------- Card ----------
// "Lowest since April 1937" is news only when that day is at least a year back.
function standing(lake, d) {
  if (d <= lake.first + 365) return "";
  const low = lake.since(d, -1), high = lake.since(d, 1), old = v => v !== null && d - v > 365;
  if (high === null) return "Highest so far";
  if (low === null) return "Lowest on record";
  if (old(high)) return "Highest since " + monthText(high);
  return old(low) ? "Lowest since " + monthText(low) : "";
}
let written = "";
function write() {
  const d = Math.round(day);
  get("date").textContent = dateText(d, narrow.matches ? "short" : "long");
  get("time").value = d;
  get("time").setAttribute("aria-valuetext", dateText(d) + ". " + ORDER.filter(k => d >= records[k].first).map(k => `${LAKES[k].name} ${whole.format(records[k].at(d))} feet`).join(", "));
  cursor();
  const mark = [name, d].join();
  if (mark === written) return;
  written = mark;
  for (const k of ORDER) {
    const lake = records[k], column = get("fact-" + k), on = d >= lake.first, feet = lake.at(d);
    column.hidden = !shown().includes(k);
    const cell = part => column.querySelector("." + part);
    cell("level").textContent = on ? whole.format(feet) : "–";
    cell("below").textContent = !on ? "Not filled yet" : d === lake.peakDay ? "The 1983 peak" : `${whole.format(lake.peak - feet)} feet below ${narrow.matches ? "" : "the "}1983 peak`;
    const area = view.lakes[k].area(feet);
    let top = 0;
    if (on) lake.back(d, (from, to) => { top = to; });
    const bare = on && top > feet ? view.lakes[k].area(top) - area : 0;
    cell("bare").textContent = bare < 500 ? "" : `${thousand(bare)} acres left dry`;
    cell("since").textContent = on ? standing(lake, d) : "";
  }
}

// ---------- Chart ----------
let plot;
function chart() {
  const canvas = get("lines"), w = canvas.clientWidth, h = canvas.clientHeight, scale = Math.min(3, devicePixelRatio);
  if (!w) return;
  canvas.width = w * scale; canvas.height = h * scale;
  const g = canvas.getContext("2d"), end = records.mead.last, x = d => d / end * w, y = below => 5 + below / FLOOR * (h - 7);
  plot = { w, h, x, y };
  g.scale(scale, scale);
  g.font = "11.5px Inter, Arial, sans-serif";
  g.strokeStyle = "#cfd3cb"; g.fillStyle = "#4c6167"; g.lineWidth = 1;
  for (const below of [0, -100, -200, -300]) {
    const at = Math.round(y(below)) + .5;
    g.setLineDash(below ? [] : [3, 3]);
    g.beginPath(); g.moveTo(0, at); g.lineTo(w, at); g.stroke();
  }
  g.setLineDash([]);
  g.lineJoin = "round";
  for (const k of ORDER) {
    const lake = records[k], on = shown().includes(k);
    g.strokeStyle = INK[k]; g.globalAlpha = on ? 1 : .22; g.lineWidth = 1.7;
    g.beginPath();
    // The highest and lowest day in each half pixel, so no peak is lost.
    const per = Math.max(1, Math.floor(end / w / 2));
    for (let i = 0; i < lake.feet.length; i += per) {
      let low = i, high = i;
      for (let j = i; j < Math.min(i + per, lake.feet.length); j++) { if (lake.feet[j] < lake.feet[low]) low = j; if (lake.feet[j] > lake.feet[high]) high = j; }
      for (const j of low < high ? [low, high] : [high, low]) g.lineTo(x(lake.first + j), Math.min(h + 20, y(lake.feet[j] - lake.peak)));
    }
    g.stroke();
    g.globalAlpha = 1;
  }
  const names = narrow.matches ? [] : [["mead", 1955, -36], ["powell", 1966.5, -262]];
  g.font = "650 12.5px Inter, Arial, sans-serif"; g.lineWidth = 4; g.strokeStyle = "#faf8f2";
  for (const [k, year, below] of names) if (shown().includes(k)) { const at = [x(dayOf("1935-02-02") + (year - 1935.09) * 365.25), y(below)]; g.strokeText(LAKES[k].name, ...at); g.fillStyle = INK[k]; g.fillText(LAKES[k].name, ...at); }
  get("ticks").replaceChildren(...[1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].filter(v => !narrow.matches || v % 20 === 0).map(year => {
    const tick = document.createElement("span");
    tick.textContent = year;
    tick.style.left = dayOf(year + "-01-01") / end * 100 + "%";
    return tick;
  }));
  cursor();
}
function cursor() {
  if (!plot) return;
  const at = plot.x(day);
  get("cursor").style.transform = `translateX(${at}px)`;
  for (const k of ORDER) {
    const dot = get("dot-" + k), lake = records[k], below = lake.at(day) - lake.peak;
    dot.hidden = !shown().includes(k) || day < lake.first || below < FLOOR;
    if (!dot.hidden) dot.style.transform = `translate(${at}px, ${plot.y(below)}px)`;
  }
}

// ---------- State ----------
function setDay(value) {
  day = Math.min(records.mead.last, Math.max(0, value));
  view.setDay(day);
  write();
}
// The start of the record for the lakes in view.
const opening = () => name === "powell" ? records.powell.first : 0;

function refresh() {
  written = "";
  for (const button of document.querySelectorAll("#views button")) button.setAttribute("aria-pressed", String(button.dataset.view === name));
  for (const button of document.querySelectorAll("#places button")) {
    button.setAttribute("aria-pressed", String(button.dataset.place === close));
  }
  document.body.classList.toggle("touring", busy === "tour");
  document.body.classList.toggle("close", Boolean(close));
  if (busy !== "tour") {
    get("name").textContent = close ? CLOSE[close].name : "Every shoreline on record";
    get("text").textContent = close ? CLOSE[close].text : "Color shows how long the ground has been out of the water. Each line is a year's highest shore that the lake has not come back to.";
  }
  chart();
  write();
  layout();
}
// Tell the stage which part of the window no panel covers.
function layout() {
  const box = id => get(id).getBoundingClientRect(), card = box("card"), deck = box("deck"), tools = document.querySelector(".tools").getBoundingClientRect();
  view.room(options.has("shot") ? { left: 30, top: 70, right: innerWidth - 30, bottom: innerHeight - 40 }
    : sideways.matches ? { left: card.right + 14, right: innerWidth - 10, top: 60, bottom: deck.top - 10 }
    : narrow.matches ? { left: 10, right: innerWidth - 10, top: card.bottom + 22, bottom: deck.top - 12 }
    : { left: card.right + 18, right: innerWidth - 30, top: 84, bottom: deck.top - 16 }, options.has("shot") ? [] : [{ l: tools.left, r: tools.right, t: tools.top, b: tools.bottom }]);
}
function halt() {
  view.stop();
  const was = busy;
  busy = "";
  turn++;
  view.playing(false);
  get("tour").textContent = "Guided tour";
  get("play").setAttribute("aria-label", "Play the record");
  get("play").querySelector("path").setAttribute("d", "M6 3.5v13l11-6.5z");
  if (was === "tour") refresh();
  if (was) setDay(Math.round(day));
}

const loaded = {};
function closeup(which) {
  return loaded[which] ??= loadCloseup(which, records.closeups).then(data => view.lakes[data.lake].closeup({ ...data, side: records.closeups.side, cell: records.closeups.cell, slope: CLOSE[which].slope }))
    .catch(error => { delete loaded[which]; throw error; });
}
function poseOf(which) {
  const { lake, corner } = records.closeups.places[which], half = records.closeups.side * records.closeups.cell / 2, { look, middle } = CLOSE[which];
  const { x, z } = view.lakes[lake].spot(corner[0] + half, corner[1] - half), [w, h] = view.size();
  return { x: x + middle[0], y: 0, z: z + middle[1], ...look, dist: look.dist * Math.max(1, 1.15 * h / w) };
}
async function open(next, which = "", { still = false, seconds = 1.9 } = {}) {
  const mine = turn, old = close && records.closeups.places[close].lake;
  name = next;
  close = which;
  refresh();
  const lake = which && view.lakes[records.closeups.places[which].lake];
  const ready = which ? closeup(which) : null;
  ready?.catch(() => {});
  const leaving = old && (!lake || lake.close?.name !== which);
  if (leaving) view.fade(view.lakes[old], 0, still ? 0 : .5);
  const trip = still ? (view.place(which ? poseOf(which) : view.home(next, LOOKS)), true) : view.go(which ? poseOf(which) : view.home(next, LOOKS), seconds);
  if (ready) {
    const wait = setTimeout(() => { get("load").hidden = false; get("load").textContent = `Loading ${CLOSE[which].name}…`; }, 900);
    try {
      const data = await ready;
      if (leaving && !still) await new Promise(done => setTimeout(done, 520));
      if (mine === turn && close === which) { lake.look(data); view.fade(lake, 1, still ? 0 : .8); }
    } catch (error) {
      console.error(error);
      get("load").hidden = false;
      get("load").textContent = `The close-up of ${CLOSE[which].name} could not load. The map still works.`;
      setTimeout(() => { get("load").hidden = true; }, 4000);
      await trip;
      return mine === turn;
    } finally { clearTimeout(wait); }
    get("load").hidden = true;
  }
  return await trip && mine === turn;
}

function run(from, to, seconds) {
  const mine = turn;
  view.playing(true);
  return new Promise(done => {
    let began = 0;
    (function step(now) {
      if (mine !== turn) return done(false);
      began ||= now ?? performance.now();
      const t = Math.min(1, ((now ?? began) - began) / 1000 / seconds);
      setDay(from + (to - from) * t);
      if (t < 1) return requestAnimationFrame(step);
      view.playing(false);
      done(true);
    })();
  });
}
async function play() {
  if (busy === "play") return halt();
  halt();
  busy = "play";
  get("tip").hidden = true;
  get("play").setAttribute("aria-label", "Pause");
  get("play").querySelector("path").setAttribute("d", "M5 3.5h3.6v13H5zM11.4 3.5H15v13h-3.6z");
  const end = records.mead.last, from = day > end - 30 || day < opening() ? opening() : day;
  if (await run(from, end, (end - from) / 365.25 / 2.2)) halt();
}
async function tour() {
  if (busy === "tour") { halt(); return open(name === "both" ? "both" : name); }
  halt();
  busy = "tour";
  const mine = turn;
  get("tip").hidden = true;
  get("tour").textContent = "Stop the tour";
  for (const step of STEPS) {
    const [a, b] = step.days.map(dayOf);
    get("name").textContent = step.title;
    get("text").textContent = step.text;
    const from = day, began = performance.now();
    // The days run to the first one of this step while the camera flies.
    const wind = (now = began) => { if (mine !== turn) return; const t = Math.min(1, (now - began) / 2000); setDay(from + (a - from) * ease(t)); if (t < 1) requestAnimationFrame(wind); };
    if (reduced.matches) setDay(a); else wind();
    if (step.view !== name || (step.close || "") !== close || step === STEPS[0]) { if (!await open(step.view, step.close, { seconds: 2.4 })) return; }
    await new Promise(done => setTimeout(done, reduced.matches ? 0 : Math.max(0, 2100 - (performance.now() - began))));
    if (mine !== turn) return;
    if (reduced.matches) { setDay(b); await new Promise(done => setTimeout(done, step.seconds * 1000)); if (mine !== turn) return; continue; }
    const start = view.pose();
    view.animate(step.seconds + 2.5, t => view.place(view.between(start, { ...start, turn: start.turn + 7 }, t)));
    if (!await run(a, b, step.seconds)) return;
    await new Promise(done => setTimeout(done, 2500));
    if (mine !== turn) return;
  }
  halt();
}

function tip(hit, x, y) {
  const box = get("tip");
  box.hidden = !hit;
  if (!hit) return;
  const title = document.createElement("strong"), text = document.createElement("span"), lake = records[hit.of.name], d = Math.round(day), level = lake.at(d);
  const height = whole.format(hit.feet) + " feet above sea level";
  if (!hit.lake || hit.feet > lake.peak) { title.textContent = height; text.textContent = hit.lake || hit.feet > lake.peak ? "Above every lake level on record" : "Below the dam, or cut off from the lake"; }
  else if (d < lake.first) { title.textContent = "Before " + LAKES[hit.of.name].name; text.textContent = height; }
  else if (hit.feet <= level) { title.textContent = `${whole.format(level - hit.feet)} feet deep`; text.textContent = `The bottom is ${height}.`; }
  else {
    let when = null;
    lake.back(d, (from, to, on) => { if (when === null && to >= hit.feet) when = on; });
    if (when === null) { title.textContent = "Not covered yet"; text.textContent = height; }
    else {
      const share = lake.share(hit.feet, d) * 100;
      title.textContent = `Dry for ${span((d - when) / 365.25)}`;
      text.textContent = `Last under water on ${dateText(when)}. Covered on ${share < 1 ? "less than 1" : Math.round(share)}% of days since ${yearOf(lake.first)}. ${height}.`;
    }
  }
  box.replaceChildren(title, text);
  box.style.left = Math.min(x + 16, innerWidth - box.offsetWidth - 12) + "px";
  box.style.top = Math.max(8, y - box.offsetHeight - 14) + "px";
}

async function start() {
  if (options.has("shot")) document.body.classList.add("shot");
  const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(" ")})`;
  get("ramp").style.background = `linear-gradient(90deg, ${RAMP.map((c, i) => `${css(c)} ${i * 25}%`).join(", ")})`;
  for (const mark of document.querySelectorAll("#key span")) mark.style.left = Math.sqrt(mark.dataset.years / OLDEST) * 100 + "%";
  const [found, scene] = await Promise.all([loadRecords(), fetch("/projects/western-reservoirs-3d/data/scene.json?v=1").then(r => { if (!r.ok) throw Error("scene.json " + r.status); return r.json(); })]);
  records = found;
  view = stage(get("map"), { touched: () => { if (busy) halt(); get("tip").hidden = true; }, hovered: tip });
  await Promise.all(ORDER.map(async k => {
    const info = { ...scene.lakes[k], full: records[k].peak };
    view.add(k, await loadLake(k, info), records[k], [LAKES[k].label, ...MORE[k], ...info.places]);
  }));
  view.arrange(false);
  view.names();
  get("time").max = records.mead.last;
  const asked = dayOf(options.get("day"));
  day = Number.isNaN(asked) ? records.mead.last : Math.min(records.mead.last, Math.max(0, asked));

  for (const [id, { name: label }] of Object.entries(CLOSE)) {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = label; button.dataset.place = id; button.dataset.lake = records.closeups.places[id].lake;
    button.addEventListener("click", () => { halt(); get("tip").hidden = true; open(button.dataset.lake, close === id ? "" : id); });
    button.addEventListener("focus", () => button.scrollIntoView({ block: "nearest", inline: "nearest" }));
    get("places").append(button);
  }
  for (const button of document.querySelectorAll("#views button")) button.addEventListener("click", () => { halt(); get("tip").hidden = true; open(button.dataset.view); });
  get("tour").addEventListener("click", tour);
  get("play").addEventListener("click", play);
  get("time").addEventListener("input", event => {
    const at = +event.target.value; // stopping the playback writes its own day to the slider
    if (busy) halt();
    get("tip").hidden = true;
    setDay(at);
  });
  get("time").addEventListener("keydown", event => {
    // One day at a time would take all year. Arrow keys move by a month and the page keys by a year.
    const move = { ArrowLeft: -30, ArrowDown: -30, ArrowRight: 30, ArrowUp: 30, PageUp: 365, PageDown: -365 }[event.key];
    if (!move) return;
    event.preventDefault();
    if (busy) halt();
    setDay(day + move);
  });
  get("labels").addEventListener("click", () => { const on = get("labels").getAttribute("aria-pressed") !== "true"; get("labels").setAttribute("aria-pressed", String(on)); view.labels(on); });
  get("reset").addEventListener("click", () => { halt(); view.go(close ? poseOf(close) : view.home(name, LOOKS), 1.2); });
  const zoom = by => { halt(); const v = view.pose(); view.go({ ...v, dist: Math.min(FAR, Math.max(4, v.dist * by)) }, .4); };
  get("in").addEventListener("click", () => zoom(.7));
  get("out").addEventListener("click", () => zoom(1.4));
  get("about").addEventListener("click", () => get("details").showModal());
  get("close").addEventListener("click", () => get("details").close());
  addEventListener("keydown", event => {
    if (event.key === "Escape") { get("tip").hidden = true; if (busy) halt(); }
    if (event.key === " " && !event.target.closest("button, a, dialog, input")) { event.preventDefault(); play(); }
  });
  let settle = 0;
  addEventListener("resize", () => { clearTimeout(settle); settle = setTimeout(() => { if (busy) halt(); get("tip").hidden = true; refresh(); view.arrange(view.tall()); view.setDay(day); view.place(close ? poseOf(close) : view.home(name, LOOKS)); }, 160); });

  view.start();
  const wanted = options.get("place"), place = Object.hasOwn(CLOSE, wanted) ? wanted : "", first = options.get("lake");
  setDay(day);
  refresh();
  view.arrange(view.tall());
  await open(place ? records.closeups.places[place].lake : ORDER.includes(first) ? first : "both", place, { still: true });
  get("load").hidden = true;
  document.body.classList.add("ready");
}
start().catch(error => {
  console.error(error);
  get("load").hidden = false;
  get("load").textContent = "The map could not load. It needs a browser with WebGL 2. The Day 2 note has the still charts.";
});
