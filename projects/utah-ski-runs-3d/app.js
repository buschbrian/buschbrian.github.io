import { frame, gridAround, restart } from "./ground.js";
import { openRuns } from "./runs.js";
import { stage } from "./scene.js";
import { downhill, fallLine, sample } from "./slope.js";
import { readDepth, STATIONS, TYPICAL_DAYS } from "./snow.js";

const get = id => document.getElementById(id), asked = new URLSearchParams(location.search);
const make = (name, more, ...inside) => { const e = Object.assign(document.createElement(name), more); e.append(...inside); return e; };
const small = matchMedia("(max-width: 900px), (max-height: 560px)");
const FT = 3.28084, whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const feet = m => whole.format(m < 300 ? Math.round(m * FT / 10) * 10 : Math.round(m * FT / 50) * 50);
const deg = v => `${Math.round(v)}°`;
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
const RATING = { easy: ["Green", "#2b9a55"], intermediate: ["Blue", "#1c62c9"], advanced: ["Black", "#15171d"], expert: ["Double black", "#c1242c"] };
const OFF = [[0, "#2d1e86"], [20, "#6a2a9f"], [40, "#b8387f"], [60, "#e5603f"], [90, "#f6a71c"]], FLAT = [.55, .58, .65];
const SLOPE = [[0, "#f0e3b4"], [12, "#f3c65f"], [22, "#ec8b36"], [30, "#d2462c"], [38, "#97193d"], [48, "#3c0c37"]];
const FALL = [...hex("#0095cf"), 1], TRACE = [...hex("#0fae74"), 1], BARE = [.45, .5, .6, 1];
const mix = (ramp, v) => {
  let i = 1;
  while (i < ramp.length - 1 && v > ramp[i][0]) i++;
  const [[a, p], [b, q]] = [ramp[i - 1], ramp[i]], t = Math.min(1, Math.max(0, (v - a) / (b - a))), [x, y] = [hex(p), hex(q)];
  return x.map((c, k) => c + (y[k] - c) * t);
};
const table = (ramp, most) => Array.from({ length: most + 1 }, (_, v) => mix(ramp, v));
const OFFS = table(OFF, 90), SLOPES = table(SLOPE, 90), RATED = Object.fromEntries(Object.entries(RATING).map(([k, r]) => [k, hex(r[1])]));
const COLORS = {
  off: { name: "Fall line", title: "Angle between the run and the fall line", ramp: OFF, steps: ["0° straight down", "45°", "90° across"], of: s => s.off === null ? FLAT : OFFS[Math.min(90, Math.round(s.off))] },
  rating: { name: "Rating", title: "Rating in OpenStreetMap", of: (s, r) => RATED[r.rating] },
  slope: { name: "Slope", title: "Slope of the ground under the run", ramp: SLOPE, steps: ["0°", "12°", "24°", "36°", "48°"], of: s => SLOPES[Math.min(90, Math.round(s.slope))] }
};
// What the check against real tree openings found for a run. pipeline/lines.py explains the classes.
const SEAT = {
  "on the run": r => r.offset === null ? "Satellite photos show the mapped line on cleared ground." : `The mapped line is ${off(r.offset)} the middle of the cut run.`,
  "off to one side": () => "The mapped line may be near one edge of the cut run, so take the angle with care.",
  "in trees": () => "The mapped line passes through trees.",
  "glade": () => "This is a run among trees, so the line has no edges to check against.",
  "open ground": () => "This is open ground, so the position of the mapped line could not be checked.",
  "unknown": () => "The position of the mapped line could not be checked."
};
const off = m => m < 3.2 ? "within 10 feet of" : `about ${feet(m)} feet from`;
const RATED_AS = { easy: "green", intermediate: "blue", advanced: "black", expert: "double black" };
const LOOKS = [["Winter", 0], ["Photo", 1], ["Slope", 2], ["Facing", 3]];

// math-worker.js does the slow sums. Of several requests for one job, only the newest waits its turn.
const mathWorker = new Worker(new URL("./math-worker.js", import.meta.url), { type: "module" }), asking = new Map(), latest = new Map();
let sums = 0;
mathWorker.onmessage = ({ data: { id, result, error } }) => { const { resolve, reject } = asking.get(id); asking.delete(id); if (error) reject(new Error(error)); else resolve(result); };
const sum = (job, more, moved = []) => new Promise((resolve, reject) => { asking.set(sums, { resolve, reject }); mathWorker.postMessage({ id: sums++, job, ...more }, moved); });
function newest(job, act) {
  const busy = latest.has(job);
  latest.set(job, act);
  if (busy) return;
  (async () => { while (latest.get(job)) { const now = latest.get(job); latest.set(job, null); await now().catch(error => console.error(error)); } latest.delete(job); })();
}

const STOP = Symbol("stop"); // thrown when another resort was asked for, or when the page has already said what went wrong
let view, data, place, resort, land, bare, soft, runs = [], byId = new Map(), picked = null, colors = "off", look = 0, depth = 0, framed = null, turnNow = 0, playing = 0, words = null, study = null, dropped = null, lost = null, staged = false, settled = false, work = 0;

async function load() {
  const [info, bytes] = await Promise.all(["runs.json", "runs.bin"].map(async (file, i) => {
    const answer = await fetch(`data/${file}`);
    if (!answer.ok) throw new Error(`${file} ${answer.status}`);
    return i ? answer.arrayBuffer() : answer.json();
  }));
  let id = 0;
  const resorts = openRuns(info, bytes);
  for (const r of resorts) for (const run of r.runs) run.id = id++;
  return resorts;
}

// ---- one resort ----
const walk = part => {
  const out = [];
  for (let i = 1; i < part.length; i++) {
    const [a, b] = [part[i - 1], part[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10));
    for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  out.push(part.at(-1));
  return out;
};
const top = (x, y) => sample(land, x, y) || view.height(x, y) || 0;

function paint() {
  const { of } = COLORS[colors];
  if (land) view.sets.runs.set(runs.flatMap(r => r.drawn.map(line => ({ run: r.id, points: line.points, look: i => [...of(line.look[i], r), 1] }))));
  const { title, ramp, steps } = COLORS[colors];
  get("key-title").textContent = title;
  const swatches = ramp ? Array.from({ length: 9 }, (_, i) => mix(ramp, ramp[0][0] + (ramp.at(-1)[0] - ramp[0][0]) * (i + .5) / 9)) : Object.values(RATING).map(r => hex(r[1]));
  get("ramp").replaceChildren(...swatches.map(c => { const i = make("i", {}); i.style.background = `rgb(${c.map(v => v * 255)})`; return i; }));
  get("steps").replaceChildren(...(steps || Object.values(RATING).map(r => r[0])).map(textContent => make("span", { textContent })));
}

// Snow, when there is any, is laid on the ground first. Then the strokes and any loose fall line are drawn again.
function comb() {
  const mine = land;
  newest("comb", async () => {
    if (mine !== land) return;
    const { strokes, soft: z } = await sum("comb", { depth });
    if (mine !== land) return;
    soft = { ...land, z };
    view.sets.hachures.put(strokes);
    if (dropped) release(dropped);
    view.draw();
  });
}
const lock = on => { for (const id of ["run", "depth", "reset"]) get(id).disabled = on; };
async function open(slug, seconds = 2) {
  const mine = ++work;
  land = soft = bare = framed = null;
  lock(true);
  get("marks").replaceChildren();
  resort = data.find(r => r.slug === slug);
  place = frame(resort.lon0, resort.lat0);
  forget();
  picked = null;
  view.shared.uPick.value = -1;
  runs = resort.runs;
  byId = new Map(runs.map(r => [r.id, r]));
  const all = runs.flatMap(r => r.lines.flatMap(l => l.points)), edge = (k, f) => f(...all.map(p => p[k]));
  view.open(place, Math.max(...all.map(p => Math.hypot(...p))));
  get("resort").value = slug;
  finder();
  say();
  layout();
  get("load").hidden = false;
  get("load").textContent = `Loading ${resort.label}…`;
  let grid;
  try {
    const box = [edge(0, Math.min) - 350, edge(1, Math.min) - 350, edge(0, Math.max) + 350, edge(1, Math.max) + 350];
    grid = await gridAround(place, box, small.matches || Math.max(box[2] - box[0], box[3] - box[1]) > 6500 ? 13 : 14);
  } catch (error) {
    if (mine === work) {
      console.error(error);
      stopStory();
      say();
      get("load").replaceChildren("The terrain did not load. ", make("button", { type: "button", textContent: "Try again", onclick: () => { restart(); open(slug, 0).catch(quit); } }), " or see the ", make("a", { href: "/notes/utah-ski-runs-rated-and-measured/", textContent: "Day 21 maps" }), ".");
    }
    throw STOP;
  }
  if (mine !== work) throw STOP;
  land = grid;
  for (const r of runs) r.drawn = r.lines.map(({ points, slopes, offs }) => {
    const spots = walk(points).map(([x, y]) => [x, y, top(x, y)]), last = slopes.length - 1;
    return { points: spots, look: spots.map((_, i) => { const k = Math.round(i / (spots.length - 1) * last); return { slope: slopes[k], off: offs[k] }; }) };
  });
  paint();
  const spots = Float32Array.from(runs.flatMap(r => r.drawn.flatMap(l => l.points.flatMap(p => [p[0], p[1]]))));
  sum("land", { grid: land, spots, sparse: small.matches }).then(({ bare: z }) => { if (mine === work) { bare = { ...grid, z }; soft ||= bare; } });
  comb();
  const [east, north] = runs.reduce(([e, n], r) => r.lines.reduce(([e, n], { points: p }) => [e + p.at(-1)[0] - p[0][0], n + p.at(-1)[1] - p[0][1]], [e, n]), [0, 0]);
  turnNow = Math.atan2(east, north) * 180 / Math.PI;
  view.sets.lifts.set(resort.lifts.map(({ line }) => ({ points: walk(line).map(([x, y]) => [x, y, top(x, y) + 9]), look: () => [.25, .27, .33, 1] })));
  view.clearTags();
  for (const [name, x, y, z] of resort.peaks) if (/[a-z]/i.test(name)) view.label(`${name} ${whole.format(z * FT)} ft`, x, y, top(x, y) + 6, "peak");
  for (const { name, line } of resort.lifts) if (name) { const [x, y] = top(...line[0]) > top(...line.at(-1)) ? line[0] : line.at(-1); view.label(name, x, y, top(x, y) + 8, "lift"); }
  get("load").hidden = true;
  lock(false);
  document.body.classList.add("ready");
  home(seconds);
  marks();
}
function home(seconds = 1.6) {
  framed = () => view.fit(runs.flatMap(r => r.drawn.flatMap(l => l.points)), { turn: turnNow, pitch: 31, pad: 1.03 });
  view.go(framed(), seconds);
}

// ---- one run ----
// The fall line starts at the top of the run and goes on until it is as low as the run's foot or as long as the run.
async function examine(run) {
  const points = run.drawn.flatMap(l => l.points), pad = 450, edge = (k, f) => f(...points.map(p => p[k]));
  const box = [edge(0, Math.min) - pad, edge(1, Math.min) - pad, edge(0, Math.max) + pad, edge(1, Math.max) + pad], wide = Math.max(box[2] - box[0], box[3] - box[1]);
  const grid = await gridAround(place, box, wide > 3600 || small.matches ? 14 : 15);
  if (picked !== run.id) return;
  const path = run.drawn.reduce((a, b) => b.points[0][2] > a.points[0][2] ? b : a).points;
  await sum("run", { grid, path, points, foot: edge(2, Math.min), length: run.length }, [grid.z.buffer]);
  if (picked !== run.id) return;
  study = { run, path };
  await weigh();
}
async function weigh() {
  const mine = study;
  const { fall, plain, ...rest } = await sum("weigh", { depth });
  if (!mine || mine !== study) return;
  const lay = p => p.map(([x, y]) => [x, y, top(x, y)]);
  Object.assign(study, rest, { fall: lay(fall) });
  view.sets.fall.set(fall.length > 1 ? [{ points: study.fall, look: () => FALL }] : []);
  view.sets.snow.set(plain?.length > 1 ? [{ points: lay(plain), thick: .6, look: () => BARE }] : []);
  chart();
  say();
  view.draw();
}
const apart = (a, b) => Math.max(0, ...a.map(([x, y]) => Math.min(...b.map(p => Math.hypot(p[0] - x, p[1] - y)))));
function chart() {
  const { here, path } = study, svg = get("profile"), n = path.length, X = i => i / (n - 1) * 300, most = Math.max(40, ...here.map(h => h.slope || 0)) + 3, Y = v => 80 - Math.max(0, v) / most * 74;
  const curve = f => here.map((h, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(f(h) || 0).toFixed(1)}`).join("");
  const part = (name, more) => { const e = document.createElementNS("http://www.w3.org/2000/svg", name); for (const [k, v] of Object.entries(more)) e.setAttribute(k, v); return e; };
  const slope = curve(h => h.slope), along = curve(h => Math.abs(h.pitch));
  const words = (x, y, text, anchor = "start") => { const e = part("text", { x, y, "text-anchor": anchor }); e.textContent = text; return e; };
  svg.replaceChildren(
    part("path", { d: `${slope}L300 80L0 80Z`, fill: "#0095cf2e" }), part("path", { d: slope, fill: "none", stroke: "#0095cf", "stroke-width": 2 }),
    part("path", { d: along, fill: "none", stroke: "#17233b", "stroke-width": 2 }), part("path", { d: "M0 80H300", stroke: "#17233b44" }),
    words(0, 94, "Top"), words(300, 94, "Bottom", "end"), words(150, 94, "Blue is the ground, dark is the run", "middle"));
  svg.setAttribute("aria-label", `Slope from the top of the run to the bottom. The ground reaches ${deg(Math.max(...here.map(h => h.slope || 0)))}. Along the run it reaches ${deg(Math.max(...here.map(h => Math.abs(h.pitch) || 0)))}.`);
}
function forget() {
  study = dropped = lost = null;
  view.dot("skier", null);
  view.dot("ball", null);
  view.stop("ski");
  view.clearTags("note");
  view.clearTags("fall");
  view.sets.fall.clear();
  view.sets.snow.clear();
  view.sets.trace.clear();
}
// The middle of the openings in the forest, traced from lidar without the mapped lines. pipeline/recreate.py makes them.
function traces(list) {
  const line = flat => walk(Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]])).map(([x, y]) => [x, y, top(x, y)]);
  view.sets.trace.set(list.flatMap(r => (r.trace || []).map(flat => ({ points: line(flat), look: () => TRACE }))));
  view.draw();
}
async function choose(id, seconds = 1.8) {
  if (!land) return;
  forget();
  picked = id;
  view.shared.uPick.value = id ?? -1;
  get("run").value = id ?? "";
  say();
  layout();
  if (id === null) return home(seconds);
  const run = byId.get(id), points = run.drawn.flatMap(l => l.points), high = points.reduce((p, q) => q[2] > p[2] ? q : p), low = points.reduce((p, q) => q[2] < p[2] ? q : p);
  traces([run]);
  view.label(run.name || "Run with no name", high[0], high[1], high[2] + 6, "note");
  await examine(run).catch(error => { console.error(error); if (picked === id) { lost = id; say(); } });
  if (picked !== id) return;
  layout();
  // Look up the fall line, a little from one side, so that the slope and both lines show.
  const { dx, dy } = soft ? downhill(soft, ...middle(study?.path || points)) : {}, turn = dx || dy ? Math.atan2(dx, dy) : Math.atan2(low[0] - high[0], low[1] - high[1]);
  const shown = [...points, ...(study?.fall || []).slice(0, Math.ceil(run.length / 5))];
  framed = () => view.fit(shown, { turn: turn * 180 / Math.PI + 22, pitch: 30, pad: 1.25 });
  view.go(framed(), seconds);
}
const middle = line => line[line.length >> 1];
function ski() {
  if (!study) return;
  const { path, fall } = study, at = (line, d) => { let i = 1, gone = 0; for (; i < line.length; i++) { const s = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); if (gone + s >= d) { const t = (d - gone) / s; return line[i].map((v, k) => line[i - 1][k] + (v - line[i - 1][k]) * t); } gone += s; } return line.at(-1); };
  const far = path.reduce((s, p, i) => i ? s + Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0, 0);
  view.animate("ski", Math.min(14, Math.max(5, far / 110)), t => { view.dot("skier", at(path, t * far), "#17233b"); if (fall.length > 1) view.dot("ball", at(fall, t * far), "#0095cf"); });
}
// A fall line from any place on the map. With snow, a thin gray line shows the one on bare ground.
function release(spot) {
  if (!soft) return [];
  if (picked !== null) { forget(); picked = null; get("run").value = ""; layout(); }
  view.shared.uPick.value = NOBODY;
  const trace = grid => fallLine(grid, spot.x, spot.y, { step: 6, length: 2500 }).map(([x, y]) => [x, y, top(x, y)]);
  const fall = trace(soft), plain = depth > 0 ? trace(bare) : null;
  dropped = spot;
  view.clearTags("fall");
  view.sets.trace.clear();
  view.sets.snow.set(plain?.length > 1 ? [{ points: plain, thick: .6, look: () => BARE }] : []);
  if (fall.length < 3) { view.sets.fall.clear(); words = ["This place is too level for a fall line to start."]; return say(); }
  const long = (fall.length - 1) * 6, drop = fall[0][2] - fall.at(-1)[2], moved = plain ? apart(fall, plain) : null;
  view.sets.fall.set([{ points: fall, look: () => FALL }]);
  view.label("Fall line from here", ...fall[0], "fall");
  if (!playing) words = ["From here the fall line drops ", make("b", { textContent: `${feet(drop)} feet` }), ` in ${feet(long)} feet, an average of ${deg(Math.atan(drop / long) * 180 / Math.PI)}.`, moved === null ? "" : moved < 5 ? " The snow hardly moves it." : ` The snow moves it by up to ${feet(moved)} feet.`];
  say();
  return [fall, plain || []];
}

// ---- words ----
function say() {
  const run = picked === null ? null : byId.get(picked), text = get("text");
  get("one").hidden = !run;
  if (words) text.replaceChildren(...[words].flat());
  else if (run) text.replaceChildren(make("b", { textContent: `${RATING[run.rating][0]} run` }), `, ${feet(run.length)} feet long with a drop of ${feet(run.drop)} feet.${run.official ? run.official === "same" ? " The resort gives it the same rating." : ` The resort rates it ${RATED_AS[run.official]}.` : ""}`);
  else {
    const clear = runs.reduce((s, r) => s + r.length * r.clear, 0), close = runs.reduce((s, r) => s + r.length * r.clear * (r.within30 || 0), 0) / clear;
    text.replaceChildren("The thin strokes run down the fall line. ", make("b", { textContent: `${Math.round(close)}%` }), ` of the run length at ${resort.label} is within 30° of it. Select a run, or any slope.`);
  }
  if (!run) return;
  const fact = (value, name) => make("div", {}, make("dt", { textContent: name }), make("dd", { textContent: value }));
  get("facts").replaceChildren(fact(deg(run.pitch), "steepest 100 m along the run"), fact(deg(run.ground), "slope of the ground there"), fact(run.off === null ? "–" : deg(run.off), "middle angle off the fall line"));
  const leaves = get("leaves");
  get("ski").disabled = !study?.fall;
  if (lost === run.id) leaves.replaceChildren("The detailed terrain did not load, so there is no fall line for this run. ", make("button", { type: "button", textContent: "Try again", onclick: () => { restart(); choose(run.id, 0); } }));
  else if (!study?.fall) leaves.textContent = "Working out the fall line…";
  else {
    const snow = depth > 0 ? ` with ${(depth * FT).toFixed(1)} feet of snow` : " on bare ground";
    const main = study.fall.length < 3 ? "The top of this run is too level for a fall line to start." : study.leave === null ? `The fall line from the top stays within 100 feet of the run${snow}.` : `The fall line from the top leaves the run after about ${feet(Math.max(10, study.leave))} feet and gets ${feet(study.far)} feet away${snow}.`;
    leaves.textContent = main + (study.moved === null || study.fall.length < 3 ? "" : study.moved < 5 ? " The snow hardly moves it." : ` The snow moves it by up to ${feet(study.moved)} feet.`) + " " + (run.lidar !== null ? `Lidar puts the mapped line ${off(run.lidar)} the middle of the cut run.` : run.trace && run.seat !== "in trees" ? "" : SEAT[run.seat](run)) + (run.trace ? " The green line is the middle of the opening in the trees, traced from lidar alone." : "");
  }
}
function finder() {
  const named = runs.filter(r => r.name).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  get("run").replaceChildren(make("option", { value: "", textContent: `All ${runs.length} runs` }), ...named.map(r => make("option", { value: r.id, textContent: r.name })));
}
function tip(run, x, y) {
  const box = get("tip");
  box.hidden = !run;
  view.shared.uHover.value = run ? run.id : -1;
  view.renderer.domElement.classList.toggle("over", Boolean(run));
  view.draw();
  if (!run) return;
  box.replaceChildren(make("strong", { textContent: run.name || "Run with no name" }), make("span", { textContent: `${RATING[run.rating][0]}, ${deg(run.pitch)} along the run` }), make("span", { textContent: run.off === null ? "Too level for a fall line" : `${deg(run.off)} off the fall line` }));
  box.style.left = Math.min(x + 16, innerWidth - 250) + "px";
  box.style.top = Math.min(Math.max(60, y - 20), innerHeight - 110) + "px";
}
function under(spot) {
  if (!spot || !runs[0]?.drawn) return null;
  let best = null, near = Math.max(5, spot.pixel * (small.matches ? 18 : 11));
  for (const r of runs) for (const l of r.drawn) for (const [x, y] of l.points) { const d = Math.hypot(x - spot.x, y - spot.y); if (d < near) { near = d; best = r; } }
  return best;
}

// ---- snow ----
function setDepth(value) {
  depth = value;
  get("depth").value = value;
  get("deep").textContent = value ? `${(value * FT).toFixed(1)} feet` : "none";
  if (study) newest("weigh", weigh);
  if (land) comb();
}
const NOBODY = 1e6; // no run has this number, so all of them turn pale
const DEEPEST = 3; // meters, about the deepest snow that the model was tested on
// Two marks can be close together. Then they move apart just enough to be read.
function spread(box) {
  const marks = [...box.children].sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left));
  for (const b of marks) b.style.marginLeft = 0;
  if (marks.length < 2) return;
  const [a, b] = marks.map(m => m.getBoundingClientRect()), over = a.right + 6 - b.left;
  if (over > 0) { marks[0].style.marginLeft = `${-over / 2}px`; marks[1].style.marginLeft = `${over / 2}px`; }
}
// Setting the snow stops the story. A fall line that starts from an open slope stays, and is traced again.
function soak(value) {
  if (dropped) { stopStory(true); staged = false; words = null; } else stopStory();
  setDepth(value);
  say();
}
async function marks() {
  const mine = work, { slug } = resort, box = get("marks"), [near] = STATIONS[slug];
  const add = (metres, text, title) => {
    const b = make("button", { type: "button", textContent: text, title }), at = Math.min(1, metres / DEEPEST);
    b.style.left = `${at * 100}%`;
    b.onclick = () => soak(Math.min(DEEPEST, metres));
    box.append(b);
    spread(box);
  };
  box.replaceChildren();
  const march = near.typical[TYPICAL_DAYS.indexOf("03-01")];
  add(march, small.matches ? "March 1" : "Usual March 1", `${(march * FT).toFixed(1)} feet, the middle depth on March 1 at the ${near.name} station, ${near.years.join(" to ")}`);
  try {
    const now = await readDepth(slug);
    if (mine === work) add(now.metres, "Now", `${(now.metres * FT).toFixed(1)} feet at the ${now.station.name} station on ${now.date}`);
  } catch { /* the slider still works without today's depth */ }
}

// ---- story, controls ----
// Each step stops quietly when the reader has stopped the story or gone to another resort. visit answers whether it goes on.
const visit = async (slug, name, seconds) => {
  const mine = playing;
  if (resort.slug !== slug || !land) await open(slug, 0);
  if (playing !== mine) return false;
  await choose(name ? runs.find(r => r.name === name).id : null, seconds);
  return playing === mine;
};
const STORY = [
  [8, () => visit("alta", null, 2), "The thin strokes point straight down the slope at each place. That direction is the fall line. The runs are colored by how far they turn away from it."],
  [9, async () => { if (await visit("alta", "Alf's High Rustler", 2.6)) ski(); }, "Alf’s High Rustler at Alta keeps to the fall line almost all the way. The blue line starts at the same place and only follows the slope."],
  [10, async () => { if (await visit("alta", "High Traverse (Upper Level)", 2.6)) ski(); }, "The High Traverse does the opposite. The slope is about 38° there, but the run cuts across it and is never steeper than 13° for long."],
  [10, async () => { if (await visit("deer-valley", "Exchange", 2)) ski(); }, "This is how a green run crosses steep ground. Exchange at Deer Valley is about 9° along the run, on a slope of 29°."],
  [11, async () => { if (await visit("park-city", "Aplande", 2)) ski(); }, "A resort’s trail map is a painting, not a survey. On Park City’s map, Aplande slants about 40° away from straight down the page. On the ground it follows the fall line almost all the way, about 4° off."],
  [11, async () => {
    if (!await visit("park-city", null, 2.6)) return;
    staged = true;
    view.shared.uPick.value = NOBODY;
    traces(runs);
  }, "The green lines are openings in the forest that lidar shows, traced without the map. At the nine resorts that were checked, 89% of their length is on a mapped run. Wide bowls and places where runs join have no line."],
  [12, async () => {
    const mine = playing;
    if (!await visit("snowbasin", null, 0)) return;
    staged = true;
    setDepth(1.85);
    while (latest.has("comb")) await new Promise(done => setTimeout(done, 30));
    if (playing !== mine) return;
    const [x, y] = place.to(-111.86345, 41.20345);
    const lines = release({ x, y });
    framed = () => view.fit(lines.flatMap(l => l.slice(0, 150)), { turn: 40, pitch: 38, pad: 1.15 });
    view.go(framed(), 3);
  }, "Snow fills hollows and thins on ridges. In a simple model, six feet of it turns the fall line by about 1.5° at a typical place on the runs, and by more than 6° at one place in ten. Near a crest, that can send it a different way. Gray is bare ground, blue is with snow."],
  [0, () => { setDepth(0); return visit("alta", null, 2.6); }, null]
];
// staged: the story has drawn lines or snow that only its own words explain. They go when the story stops.
// With keep, the picture and the words stay, so that a reader can look around in them.
function stopStory(keep) {
  clearTimeout(playing);
  playing = 0;
  get("play").textContent = "Play the story";
  if (keep) return;
  words = null;
  if (!staged) return;
  staged = false;
  forget();
  view.shared.uPick.value = -1;
  setDepth(0);
}
async function play(step = 0) {
  const [seconds, act, text] = STORY[step], mine = playing = {};
  words = text;
  staged = settled = false;
  if (!step) setDepth(0);
  get("play").textContent = "Stop";
  await act();
  if (playing !== mine) return;
  settled = true;
  if (!text) { stopStory(); return say(); }
  say();
  layout();
  playing = setTimeout(() => play(step + 1).catch(quit), seconds * 1000);
}
const quit = error => { if (error === STOP) return; console.error(error); stopStory(); say(); };
function layout() {
  const card = get("card").getBoundingClientRect(), deck = get("deck").getBoundingClientRect(), beside = card.width < innerWidth / 2;
  document.documentElement.style.setProperty("--deck", Math.round(innerHeight - deck.top) + "px");
  const blocks = [...document.querySelectorAll("#card, header a, .end button, .tools")].map(e => e.getBoundingClientRect()).filter(b => b.width).map(b => [b.left, b.top, b.right, b.bottom]);
  view.room({ left: beside ? card.right + 16 : 8, right: innerWidth - (small.matches ? 8 : 68), top: beside ? 56 : card.bottom + 8, bottom: deck.top - 14, blocks });
  spread(get("marks"));
}
function buttons(root, list, act, on) {
  get(root).replaceChildren(...list.map(([textContent, value]) => {
    const b = make("button", { type: "button", textContent });
    b.setAttribute("aria-pressed", String(value === on));
    b.onclick = () => { for (const o of get(root).children) o.setAttribute("aria-pressed", String(o === b)); act(value); };
    return b;
  }));
}

async function start() {
  data = await load();
  view = stage(get("map"), {
    small: small.matches, plain: on => { get("plain").hidden = !on; }, touched: () => { framed = null; get("tip").hidden = true; if (playing) { stopStory(settled); say(); } },
    hovered: (spot, x, y) => tip(under(spot), x, y),
    clicked: (spot, x, y) => { if (!spot || !land) return; words = null; staged = false; const run = under(spot); tip(null); if (run) choose(run.id); else release(spot); }
  });
  get("resort").replaceChildren(...data.map(r => make("option", { value: r.slug, textContent: r.label })));
  buttons("colors", Object.entries(COLORS).map(([k, c]) => [c.name, k]), k => { colors = k; paint(); }, colors);
  buttons("looks", LOOKS, k => { look = k; view.land.uLook.value = k; view.sets.hachures.uniforms.uFade.value = k ? .5 : .8; view.draw(); }, look);
  view.sets.hachures.uniforms.uFade.value = .8;
  get("resort").onchange = e => { stopStory(); open(e.target.value, 0).catch(quit); };
  get("run").onchange = e => { stopStory(); choose(e.target.value === "" ? null : +e.target.value); };
  get("depth").oninput = e => soak(+e.target.value);
  get("play").onclick = () => { if (playing) { stopStory(); say(); } else play().catch(quit); };
  get("ski").onclick = ski;
  get("back").onclick = get("reset").onclick = () => { stopStory(); choose(null); };
  get("in").onclick = () => { framed = null; view.zoom(.72); };
  get("out").onclick = () => { framed = null; view.zoom(1.38); };
  get("about").onclick = () => get("details").showModal();
  get("close").onclick = () => get("details").close();
  addEventListener("resize", () => { layout(); if (framed) view.put(framed()); });
  setDepth(0);
  const first = data.some(r => r.slug === asked.get("resort")) ? asked.get("resort") : "alta";
  await open(first, 0).catch(quit);
  window.falls = { view, data, open, choose, setDepth, release, ski, get study() { return study; } };
}
start().catch(error => {
  console.error(error);
  document.body.classList.add("failed");
  get("load").hidden = false;
  get("load").replaceChildren("The 3D map could not open here. ", make("a", { href: "/notes/utah-ski-runs-rated-and-measured/", textContent: "The Day 21 maps show the same runs." }));
});
