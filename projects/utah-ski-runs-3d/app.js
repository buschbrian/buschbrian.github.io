import { frame, gridAround, restart } from "./ground.js";
import { openNear } from "./near.js";
import { openRuns } from "./runs.js";
import { stage } from "./scene.js";
import { sample } from "./slope.js";
import { STATIONS, TYPICAL_DAYS } from "./snow.js";
import { forest, marbles, ribbon } from "./ribbon.js";

const get = id => document.getElementById(id), asked = new URLSearchParams(location.search);
const make = (name, more, ...inside) => { const e = Object.assign(document.createElement(name), more); e.append(...inside); return e; };
const bold = textContent => make("b", { textContent }), hidden = textContent => make("span", { textContent, className: "unseen" });
const small = matchMedia("(max-width: 900px), (max-height: 560px)"), RAD = Math.PI / 180, FT = 3.28084;
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }), feet = m => whole.format(m < 300 ? Math.round(m * FT / 10) * 10 : Math.round(m * FT / 50) * 50), deg = v => `${Math.round(Math.abs(v))}°`;

// Purple pulls to the skier's left, orange to the right. The color is full at 25 degrees of tilt.
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255), css = c => `rgb(${c.map(v => Math.round(v * 255))})`, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const LEFT = hex("#6633a3"), RIGHT = hex("#ed7a0f"), EVEN = [.965, .955, .93], INK = [.09, .14, .23], FULL = 25;
const tone = tilt => mix(EVEN, tilt < 0 ? LEFT : RIGHT, Math.min(1, Math.abs(tilt) / FULL) ** .8);
// By the codes of pull.js: straight, left, right, trough, ridge.
const COLORS = ["#66728a", "#6633a3", "#ed7a0f", "#0a93b8", "#c4204f"].map(hex), WORDS = ["straight", "sideways", "sideways", "trough", "ridge"];
const RATING = { easy: "Green", intermediate: "Blue", advanced: "Black", expert: "Double black" };
const SEAT = { "in trees": "The mapped line passes through trees, so it may be in the wrong place.", "off to one side": "The mapped line may be near one edge of the real run, so take the numbers with care." };
const KINDS = {
  straight: { name: "Straight", color: 0, title: "Straight down", about: "The ground falls the way the run goes, and neither edge leans much. The runs that keep the most balls come first.", good: r => r.pitch >= 15, rank: r => stays(r), value: r => `${r.pull.stay} of ${balls(r)} stay` },
  sideways: { name: "Sideways", color: 1, title: "Sideways", about: "The run cuts across the slope, so the ground pulls to one side. Runs named as roads or traverses are left out.", good: r => !/traverse|road|cat ?track|access|connect|return/i.test(r.name), rank: r => r.pull.center, value: r => `${r.pull.center}° ${r.pull.side < 0 ? "left" : "right"}` },
  trough: { name: "Trough", color: 3, title: "Trough", about: "The edges lean in, so the ground pulls back to the middle.", good: r => r.pitch >= 10, rank: r => stays(r) * r.pull.trough, value: r => `${r.pull.stay} of ${balls(r)} stay` },
  ridge: { name: "Ridge", color: 4, title: "Ridge", about: "The ground falls away at the edges, so it pulls off both sides, even when the middle goes straight down.", good: () => true, rank: r => (1 - stays(r)) * r.pull.ridge, value: r => `${balls(r) - r.pull.stay} of ${balls(r)} leave` }
};
const balls = r => r.pull.stay + r.pull.offRight + r.pull.offLeft, stays = r => r.pull.stay / balls(r);

const worker = new Worker(new URL("./math-worker.js", import.meta.url), { type: "module" }), asking = new Map();
let sums = 0;
worker.onmessage = ({ data: { id, result, error } }) => { const { resolve, reject } = asking.get(id); asking.delete(id); if (error) reject(new Error(error)); else resolve(result); };
const sum = (job, more) => new Promise((resolve, reject) => { asking.set(sums, { resolve, reject }); worker.postMessage({ id: sums++, job, ...more }); });

// resort and run are what the reader asked for. shown is the run on the screen, with everything that was worked out for it.
let view, data, resort, run = null, shown = null, place, depth = 0, work = 0, framed = null, base = null, list = null, local = false, riding = false;
const skin = ribbon(), beads = marbles();
let trees;
const newer = mine => mine !== work;

async function load() {
  const [info, pulls, bytes] = await Promise.all(["runs.json", "pull.json", "runs.bin"].map(async file => {
    const answer = await fetch(`data/${file}`);
    if (!answer.ok) throw new Error(`${file} ${answer.status}`);
    return file.endsWith("bin") ? answer.arrayBuffer() : answer.json();
  }));
  let id = 0;
  const resorts = openRuns(info, bytes);
  for (const r of resorts) for (const one of r.runs) {
    const { codes, ...pull } = Object.fromEntries(pulls.columns.map((name, i) => [name, pulls.runs[id][i]]));
    Object.assign(one, { id: id++, resort: r, codes, pull: { ...pull, kind: pulls.kinds[pull.kind] } });
    if (/squaw/i.test(one.name)) one.name = ""; // a slur that is still in OpenStreetMap
  }
  return resorts;
}
const title = r => r.name || "Run with no name";

// ---- a resort ----
function enter(next) {
  if (resort === next) return;
  if (resort) resort.land = null; // one grid at a time is enough to keep
  resort = next;
  place = frame(resort.lon0, resort.lat0);
  resort.reach = Math.max(...resort.runs.flatMap(r => r.lines.flatMap(l => l.points.map(p => Math.hypot(...p)))));
  view.open(place, resort.reach);
  const V = view.camera.position.constructor;
  view.put({ target: new V(0, 2500, 0), eye: new V(0, 14000, 6000) }); // from high up, so that no close tiles load before the run is known
  hush();
}
const near = r => r.near ||= fetch(`data/near/${r.slug}.bin`).then(answer => { if (!answer.ok) throw new Error(`${r.slug} ${answer.status}`); return answer.arrayBuffer(); }).then(buffer => openNear(buffer, r.runs)).catch(error => { r.near = null; throw error; });
const box = (points, pad) => { const edge = (k, f) => f(...points.map(p => p[k])); return [edge(0, Math.min) - pad, edge(1, Math.min) - pad, edge(0, Math.max) + pad, edge(1, Math.max) + pad]; };
// The other runs, the lifts and the peaks need the ground of the whole resort. It loads after the first run is on the screen.
async function around() {
  const r = resort, [{ ways }, land] = await Promise.all([near(r), r.land ||= gridAround(place, box(r.runs.flatMap(one => one.lines.flatMap(l => l.points)), 100), small.matches || r.reach > 3400 ? 13 : 14).catch(error => { r.land = null; throw error; })]);
  if (r !== resort) return false;
  const up = ([x, y]) => [x, y, sample(land, x, y) || view.height(x, y) || 0];
  if (!r.drawn) r.drawn = r.runs.map((one, i) => {
    const { line } = ways[i], own = one.lines.find(l => Math.hypot(l.points[0][0] - line[0][0], l.points[0][1] - line[0][1]) < 1 && Math.hypot(l.points.at(-1)[0] - line.at(-1)[0], l.points.at(-1)[1] - line.at(-1)[1]) < 1), main = COLORS[KINDS[one.pull.kind].color + (one.pull.kind === "sideways" && one.pull.side > 0)];
    const parts = one.lines.filter(l => l !== own).map(l => ({ points: walk(l.points).map(up), look: () => main }));
    return { one, parts: [{ points: line.filter((_, k) => k % 2 === 0).map(up), look: k => COLORS[one.codes[k]] }, ...parts] };
  });
  view.sets.lifts.set(r.lifts.map(({ line }) => ({ points: walk(line).map(up).map(([x, y, z]) => [x, y, z + 9]), look: () => [.25, .27, .33, 1] })));
  return true;
}
const walk = points => points.flatMap((b, i) => { if (!i) return [b]; const a = points[i - 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 15)); return Array.from({ length: n }, (_, k) => a.map((v, c) => v + (b[c] - v) * (k + 1) / n)); });
function paint() {
  const faint = Boolean(run);
  view.sets.runs.uniforms.uGround.value = faint ? .7 : 2.2;
  view.sets.runs.set((resort.drawn || []).filter(d => d.one !== run).flatMap(({ one, parts }) => parts.map(({ points, look }) => ({ run: one.id, points, thick: faint ? .55 : 1, look: faint ? () => [.60, .66, .76, 1] : k => [...look(k), 1] }))));
  view.clearTags("lift");
  view.clearTags("peak");
  if (faint || !resort.drawn) return view.draw();
  const lift = z => z + 8;
  for (const { name, line } of resort.lifts) if (name) { const ends = [line[0], line.at(-1)].map(([x, y]) => [x, y, view.height(x, y) || 0]), [x, y, z] = ends[0][2] > ends[1][2] ? ends[0] : ends[1]; view.label(name, x, y, lift(z), "lift"); }
  for (const [name, x, y, z] of resort.peaks) if (/[a-z]/i.test(name)) view.label(`${name} ${whole.format(z * FT)} ft`, x, y, lift(z), "peak");
  view.draw();
}
function hush() {
  halt();
  shown = null;
  times = [];
  skin.mesh.visible = trees.group.visible = false;
  beads.hide();
  view.sets.trails.clear();
  view.clearTags();
}

async function overview(next, seconds = 1.8) {
  const mine = ++work, moved = next !== resort;
  enter(next);
  run = null;
  hush();
  busy(`Loading ${resort.label}…`);
  say();
  await around();
  if (newer(mine)) return;
  view.land.uFocus.value.set(0, 0, resort.reach * 1.05, resort.reach * 1.9);
  paint();
  const lines = resort.drawn.flatMap(d => d.parts.map(p => p.points)), [east, north] = lines.reduce(([e, n], p) => [e + p.at(-1)[0] - p[0][0], n + p.at(-1)[1] - p[0][1]], [0, 0]);
  framed = () => view.fit(lines.flat(), { turn: Math.atan2(east, north) / RAD, pitch: 34, pad: 1.03 });
  ready(moved ? 0 : seconds);
}

// ---- one run ----
async function open(next, seconds = 1.8) {
  const mine = ++work, moved = next.resort !== resort;
  enter(next.resort);
  halt();
  run = next;
  busy(`Loading ${title(run)}…`);
  say();
  const { ways, trees: forestAt } = await near(resort);
  if (newer(mine)) return;
  const way = ways[resort.runs.indexOf(next)], edges = box(way.line, 210), wide = (edges[2] - edges[0]) * (edges[3] - edges[1]);
  const grid = await gridAround(place, edges, wide > 12e6 ? 14 : 15);
  if (newer(mine)) return;
  const answer = await sum("one", { grid, way });
  if (newer(mine)) return;
  hush();
  const top = (x, y) => sample(grid, x, y);
  depth = 0;
  shown = { run, way, top, stations: answer.stations, long: answer.stations.at(-1).at, bare: answer.balls };
  lay(answer);
  trees.set(forestAt(way.line, small.matches ? 70 : 110).map(([x, y, tall]) => ({ x, y, z: top(x, y), tall })).filter(t => t.z));
  skin.mesh.visible = trees.group.visible = true;
  const mid = way.line[way.line.length >> 1];
  view.land.uFocus.value.set(mid[0], -mid[1], way.long * .5 + 350, way.long * .5 + 1900);
  for (const [text, [x, y]] of [["Top", way.line[0]], ["Bottom", way.line.at(-1)]]) view.label(text, x, y, top(x, y) + 4, "note");
  // Look up the slope from below, a little from one side.
  let east = 0, north = 0;
  for (const { x, y } of shown.stations) { const c = 8; east += top(x - c, y) - top(x + c, y) || 0; north += top(x, y - c) - top(x, y + c) || 0; }
  const turn = Math.atan2(east, north) / RAD + 16, spots = way.line.map(([x, y]) => [x, y, top(x, y)]);
  framed = () => view.fit(spots, { turn, pitch: 30, pad: 1.18 });
  paint();
  ready(moved ? 0 : seconds);
  roll();
  around().then(done => { if (done && !newer(mine)) paint(); }).catch(error => console.error(error)); // the run is complete without its neighbors
}
function lay({ rows, shape, codes, balls: all }) {
  const { top, way } = shown;
  times = [];
  Object.assign(shown, { rows, shape, codes, balls: all });
  skin.set(rows.map(row => row.map(p => ({ ...p, z: top(p.x, p.y), color: tone(p.tilt) }))), way.sure);
  for (const b of all) b.path = b.path.map(([x, y]) => [x, y, top(x, y)]);
  flat();
  say();
}
async function snow() {
  const mine = work, was = shown, next = depth ? 0 : march();
  get("snow").disabled = true;
  try {
    const answer = await sum("snow", { depth: next });
    if (newer(mine) || was !== shown) return;
    depth = next;
    lay(answer);
    roll();
  } catch (error) { console.error(error); } finally { get("snow").disabled = !shown; }
}
const march = () => STATIONS[resort.slug][0].typical[TYPICAL_DAYS.indexOf("03-01")];

// ---- balls ----
const STEP = 4, color = b => b.out < 0 ? LEFT : b.out > 0 ? RIGHT : INK;
// starts: the second at which each ball lets go. The pieces of the trails go in the order in which they appear, so that
// drawing the first ones shows any moment.
let speed = 28, starts = [], times = [];
function set(from, fast) {
  speed = fast;
  starts = shown.balls.map(from);
  const pieces = shown.balls.flatMap((b, i) => b.path.slice(1).map((p, k) => { const c = [...(b.out && k * STEP >= b.after - STEP ? color(b) : INK), 1]; return { at: starts[i] + (k + 1) * STEP / speed, points: [b.path[k], p], look: () => c }; })).sort((a, b) => a.at - b.at);
  times = pieces.map(p => p.at);
  view.sets.trails.set(pieces);
  beads.start(shown.balls.map(color));
}
const gone = (i, t) => Math.min(shown.balls[i].path.length - 1, Math.max(0, (t - starts[i]) * speed / STEP));
function show(t) {
  let a = 0, b = times.length;
  while (a < b) { const m = (a + b) >> 1; if (times[m] <= t) a = m + 1; else b = m; }
  view.sets.trails.group.traverse(o => { if (o.geometry) o.geometry.instanceCount = a; });
  beads.move(shown.balls.map(({ path }, i) => { const f = gone(i, t), k = Math.min(path.length - 2, Math.floor(f)); return path[k].map((v, c) => v + (path[k + 1][c] - v) * (f - k)); }));
  chart(t);
}
function roll() {
  halt();
  set(() => 0, 28);
  view.animate("roll", 3.7, t => show(t * 3.7));
}
// Stops whatever moves. The balls go to where they end.
function halt() {
  if (!view) return;
  view.stop("roll");
  view.stop("ride");
  if (!shown) return;
  view.sets.trails.uniforms.uGround.value = .35;
  riding = false;
  mark(null);
  if (times.length) show(Infinity);
  get("ride").textContent = "Ski down it";
}

// Follow a skier from behind. The balls let go as the skier comes near.
function ride() {
  if (riding) { halt(); return home(1.2); }
  halt();
  view.stop("view");
  framed = null;
  riding = true;
  const { long, stations, top } = shown, seconds = Math.min(60, Math.max(14, long / 24)), pace = long / seconds;
  view.sets.trails.uniforms.uGround.value = .06; // thin from close up
  set(b => Math.max(0, (stations[b.row].at - 110) / pace), Math.max(28, pace * 1.2));
  get("ride").textContent = "Stop";
  view.animate("ride", seconds, t => {
    const d = t * long, [x, y] = at(d), [ax, ay] = at(d - 45), [bx, by] = at(d + 45), w = Math.hypot(bx - ax, by - ay) || 1, wx = (bx - ax) / w, wy = (by - ay) / w;
    const z = (px, py) => top(px, py) || top(x, y), ex = x - wx * 62, ey = y - wy * 62, fx = x + wx * 30, fy = y + wy * 30, V = view.camera.position.constructor;
    view.put({ target: new V(fx, z(fx, fy) + 2, -fy), eye: new V(ex, Math.max(z(ex, ey) + 24, top(x, y) + 30), -ey) });
    mark(d);
    show(t * seconds);
  }, () => { halt(); home(2); });
}
const at = d => { const { stations, long } = shown, f = Math.min(stations.length - 1.001, Math.max(0, d / long * (stations.length - 1))), i = Math.floor(f), t = f - i, a = stations[i], b = stations[i + 1]; return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, Math.round(f)]; };

// A dot at one place on the run, and what the ground does there.
let marked = null;
function mark(d) {
  marked = d;
  get("gauge").hidden = d === null;
  if (d === null) return view.dot("skier", null);
  const { rows, top, stations } = shown, [x, y, i] = at(d), row = rows[i], { tilt, pitch } = row[row.length >> 1], s = stations[i];
  view.dot("skier", [x, y, top(x, y) + 1], "#d11f3f");
  get("pull").textContent = Math.abs(tilt) < 5 ? "Straight down" : `Pulls ${tilt < 0 ? "left" : "right"} ${deg(tilt)}`;
  get("steep").textContent = `${deg(pitch)} down the run`;
  // The real ground across the run as the skier sees it, at true scale.
  const spots = Array.from({ length: 25 }, (_, k) => { const side = (k / 12 - 1) * 45; return [side, top(x + s.wy * side, y - s.wx * side) - top(x, y)]; }), X = v => 75 + v / 45 * 75, Y = v => 27 - v / 45 * 75;
  get("ground").setAttribute("d", `M${spots.map(([a, b]) => `${X(a).toFixed(1)} ${Y(b || 0).toFixed(1)}`).join("L")}`);
  const edge = side => X(side).toFixed(1), rim = side => Y((top(x + s.wy * side, y - s.wx * side) || 0) - top(x, y));
  get("rims").setAttribute("d", [-s.left, s.right].map(side => `M${edge(side)} ${(rim(side) - 7).toFixed(1)}v14`).join(""));
  if (!riding) chart(Infinity);
}

// ---- the run laid out flat ----
// Top at the top, as seen from below, so the skier's right is on the left. The colors and edges are drawn once.
const plan = document.createElement("canvas");
let scale;
function flat() {
  const c = get("chart"), w = c.clientWidth, h = c.clientHeight, ratio = Math.min(2, devicePixelRatio), pen = plan.getContext("2d");
  if (!w || !shown) return;
  for (const one of [c, plan]) { one.width = Math.round(w * ratio); one.height = Math.round(h * ratio); }
  const { stations, rows, codes, way, long } = shown, gutter = 74, middle = (gutter + w) / 2, wide = Math.max(...stations.map(s => Math.max(s.left, s.right))) * 1.7, step = (h - 10) / (stations.length - 1);
  scale = { ratio, w, h, X: side => middle - side / wide * (w - gutter) / 2, Y: along => 5 + along / long * (h - 10) };
  const { X, Y } = scale;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  rows.forEach((row, i) => {
    const s = stations[i], n = row.length - 1, side = j => -s.left + (s.left + s.right) * j / n;
    for (let j = 1; j <= n; j++) { pen.fillStyle = css(tone((row[j - 1].tilt + row[j].tilt) / 2)); pen.fillRect(X(side(j)), Y(s.at) - step / 2, X(side(j - 1)) - X(side(j)) + .6, step + .8); }
  });
  pen.strokeStyle = css(INK);
  pen.lineWidth = 1.5;
  for (const side of ["left", "right"]) for (let i = 1; i < stations.length; i++) {
    if (way.sure[i] < .5 && i % 4 > 1) continue; // broken where no tree edge was found
    pen.beginPath();
    for (const s of [stations[i - 1], stations[i]]) pen.lineTo(X(side === "left" ? -s.left : s.right), Y(s.at));
    pen.stroke();
  }
  // What each stretch of the run is, in words where there is room.
  pen.font = "600 12px Inter, Arial, sans-serif";
  pen.textBaseline = "middle";
  let free = 0;
  for (let i = 0, k; i < codes.length; i = k) {
    for (k = i; k < codes.length && codes[k] === codes[i];) k++;
    const y0 = Math.max(5, Y(stations[i].at) - step / 2), y1 = Math.min(h - 5, Y(stations[k - 1].at) + step / 2), y = (y0 + y1) / 2;
    pen.fillStyle = css(COLORS[codes[i]]);
    pen.fillRect(0, y0, 7, Math.max(1, y1 - y0 - 1));
    if (y1 - y0 < 15 || y - 7 < free) continue;
    pen.fillStyle = css(INK);
    pen.fillText(WORDS[codes[i]], 12, y);
    free = y + 7;
  }
}
function chart(t) {
  if (!scale || !shown) return;
  const { ratio, w, h, X, Y } = scale, pen = get("chart").getContext("2d");
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, w * ratio, h * ratio);
  pen.drawImage(plan, 0, 0);
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.save();
  pen.beginPath(); pen.rect(74, 0, w, h); pen.clip();
  pen.lineWidth = 1.1;
  shown.balls.forEach((b, i) => {
    const n = Math.min(b.track.length - 1, Math.floor(gone(i, t)));
    pen.strokeStyle = pen.fillStyle = css(color(b));
    pen.beginPath();
    for (let k = 0; k <= n; k++) pen.lineTo(X(b.track[k][1]), Y(b.track[k][0]));
    pen.stroke();
    pen.beginPath(); pen.arc(X(b.track[n][1]), Y(b.track[n][0]), 2.2, 0, 7); pen.fill();
  });
  pen.restore();
  if (marked === null) return;
  pen.strokeStyle = pen.fillStyle = "#d11f3f";
  pen.beginPath(); pen.moveTo(74, Y(marked)); pen.lineTo(w, Y(marked)); pen.stroke();
  pen.beginPath(); pen.arc(X(0), Y(marked), 5, 0, 7); pen.fill();
}

// ---- words ----
const joined = (parts, last = " and ") => parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")}${last}${parts.at(-1)}`;
function describe() {
  const { shape: { kind, share, center, left, right, side }, codes, balls, run: { off: line } } = shown, part = `${Math.round(share[kind] * 100)}%`, most = share[kind] >= .95 ? "all the way down" : `for ${part} of its length`;
  const across = [1, 2].map(c => codes.filter(v => v === c).length), swings = Math.min(...across) > .2 * (across[0] + across[1]), fits = line !== null && line < 15;
  const [next, rest] = Object.entries(share).filter(([k]) => k !== kind).sort((a, b) => b[1] - a[1])[0], also = rest < .2 ? "" : ` Another ${Math.round(rest * 100)}% ${{ straight: "goes straight down", sideways: "cuts across the slope", trough: "is in a trough", ridge: "is on a ridge" }[next]}.`;
  if (kind === "sideways") return swings
    ? [bold("To one side, then to the other."), ` The run cuts across the slope ${most}. The ground typically tilts ${deg(center)}.${also}`]
    : [bold(`To the skier’s ${side < 0 ? "left" : "right"}.`), ` The run cuts across the slope ${most}. The ground typically tilts ${deg(center)} to that side.${also}`];
  // Both edges can tilt the same way. Then the run is on one side of the trough or the ridge.
  const one = Math.min(Math.abs(left), Math.abs(right)) >= 3 && left * right > 0, stay = balls.filter(b => !b.out).length, off = c => balls.filter(b => b.out === c).length;
  if (one && kind !== "straight") return [bold(`To the skier’s ${left < 0 ? "left" : "right"}.`), ` The run follows one side of a ${kind === "ridge" ? "low ridge" : "trough"} ${most}. The ground tilts that way by ${deg(left)} at the left edge and ${deg(right)} at the right.${also}`];
  if (kind === "ridge") { const both = left <= -3 && right >= 3; return [bold(both ? "Off both sides." : "Off one side."), ` ${fits ? `The middle of the run is only ${deg(line)} off the fall line. But it follows` : "The run follows"} a low ridge ${most}, and the ground falls away by ${both ? `${deg(left)} at the left edge and ${deg(right)} at the right` : `${deg(Math.max(-left, right))} at the ${-left > right ? "left" : "right"} edge`}.${also}`]; }
  if (kind === "trough") return [bold("Back to the middle."), ` The run goes down a trough ${most}. ${left >= 3 && right <= -3 ? `Both edges lean in, by ${deg(left)} on the left and ${deg(right)} on the right` : `The ${left > -right ? "left" : "right"} edge leans in by ${deg(Math.max(left, -right))}, and the other is nearly level across`}.${also}`];
  if (stay * 2 >= balls.length) return [bold("Hardly to either side."), ` The ground falls the way the run goes ${most}.${also}`];
  const main = off(1) > off(-1) ? 1 : -1;
  return [bold(off(main) > .75 * (balls.length - stay) ? `A little to the skier’s ${main > 0 ? "right" : "left"}.` : "A little to each side."), ` The ground falls almost the way the run goes ${most}, but the small tilt still turns most of the balls off.${also}`];
}
function say() {
  const on = Boolean(run), done = on && shown?.run === run;
  document.body.classList.toggle("one", on);
  document.body.classList.toggle("wait", on && !done);
  get("name").replaceChildren(...on ? [make("i", { className: `mark ${run.rating}` }), title(run)] : [resort.label]);
  get("facts").textContent = on ? `${RATING[run.rating]} run, ${feet(run.length)} feet long, ${deg(run.pitch)} at its steepest.${run.official && run.official !== "same" ? ` The resort rates it ${RATING[run.official].toLowerCase()}.` : ""}` : `${resort.runs.length} runs`;
  get("resort").value = resort.slug;
  if (get("run").dataset.of !== resort.slug) {
    get("run").replaceChildren(make("option", { value: "", textContent: "All of them" }), ...resort.runs.filter(r => r.name).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })).map(r => make("option", { value: r.id, textContent: `${r.name} (${RATING[r.rating].toLowerCase()})` })));
    get("run").dataset.of = resort.slug;
  }
  get("run").querySelector(".unnamed")?.remove();
  if (on && !run.name) get("run").append(make("option", { value: run.id, textContent: title(run), className: "unnamed" }));
  get("run").value = on ? run.id : "";
  for (const id of ["drop", "ride", "snow"]) get(id).disabled = !done;
  get("snow").setAttribute("aria-pressed", String(done && depth > 0));
  get("snow").textContent = `${(march() * FT).toFixed(0)} feet of snow`;
  get("snow").title = "The usual depth on March 1 at the nearest snow station";
  if (!on) summary();
  if (!done) { if (on) { get("text").textContent = ""; get("note").textContent = ""; } return; }
  const [lead, ...more] = describe();
  get("text").replaceChildren(shown.shape.share[shown.shape.kind] < .5 ? bold("It changes on the way down.") : lead, ...more);
  const all = shown.balls, stay = all.filter(b => !b.out).length, off = c => all.filter(b => b.out === c).length, sides = [[1, "right"], [-1, "left"]].filter(([c]) => off(c)).map(([c, word]) => `${off(c)} to the ${word}`);
  const was = new Map(shown.bare.map(b => [b.id, b.out])), turned = all.filter(b => was.get(b.id) !== b.out).length;
  get("note").replaceChildren(...stay ? [bold(`${stay === all.length ? "All" : `${stay} of`} ${all.length} balls`), ` ${stay === 1 ? "stays" : "stay"} on the run.${all.length - stay === 1 ? ` The other one rolls off to the ${off(1) ? "right" : "left"}.` : sides.length ? ` The rest roll off, ${joined(sides)}.` : ""}`] : [bold(`All ${all.length} balls`), ` roll off the run, ${sides.length === 1 ? `all to the ${off(1) ? "right" : "left"}` : joined(sides)}.`],
    depth ? ` With this much snow, ${turned === 0 ? "none goes" : `${turned} go`}${turned === 1 ? "es" : ""} a different way than on bare ground.` : "", SEAT[run.seat] ? ` ${SEAT[run.seat]}` : "", shown.way.sure.filter(v => v >= .5).length < shown.way.sure.length / 2 ? " Most of this run has no tree edges, so its width here is a guess." : "");
  get("chart").setAttribute("aria-valuenow", 0);
  get("chart").removeAttribute("aria-valuetext");
  get("chart").setAttribute("aria-label", `The run from top to bottom. ${get("text").textContent} ${get("note").textContent}`);
}
function summary() {
  const part = runs => { const total = runs.reduce((s, r) => s + r.length, 0); return Object.keys(KINDS).map(k => runs.reduce((s, r) => s + r.length * r.pull[k], 0) / total); };
  const here = part(resort.runs), all = part(data.flatMap(r => r.runs));
  get("text").replaceChildren(bold(`${Math.round(here[0])}% straight, ${Math.round(here[1])}% sideways.`), ` That is by length. For all of Utah it is ${Math.round(all[0])}% and ${Math.round(all[1])}%. Select a run to see which way it pulls.`);
  const bar = (name, shares) => make("div", {}, make("span", { textContent: name }), make("div", { role: "img", ariaLabel: `${name}: ${joined(Object.keys(KINDS).map((k, i) => `${k} ${Math.round(shares[i])}%`))}` }, ...shares.map((v, i) => { const e = make("i", { title: `${KINDS[Object.keys(KINDS)[i]].name} ${Math.round(v)}%` }); e.style.flexGrow = v; e.className = Object.keys(KINDS)[i]; return e; })));
  get("bars").replaceChildren(bar(resort.label, here), bar("All of Utah", all));
}

// ---- lists ----
function browse(kind) {
  list = kind;
  get("list").hidden = !kind;
  for (const b of get("kinds").children) b.setAttribute("aria-expanded", String(b.value === kind));
  if (!kind) return layout();
  const { title: name, about, good, rank, value } = KINDS[kind], count = new Map();
  const fits = (local ? resort.runs : data.flatMap(r => r.runs)).filter(r => r.name && r.length >= 300 && balls(r) >= 20 && r.pull.kind === kind && r.pull.sure >= 40 && !SEAT[r.seat] && good(r)).sort((a, b) => rank(b) - rank(a));
  // One resort does not fill the list for the whole state.
  const top = fits.filter(r => { const n = count.get(r.resort) || 0; count.set(r.resort, n + 1); return local || n < 3; }).slice(0, 12);
  get("list-name").textContent = name;
  get("list-about").textContent = about;
  get("scope").replaceChildren(...[["All of Utah", false], [resort.label, true]].map(([textContent, is]) => { const b = make("button", { type: "button", textContent }); b.setAttribute("aria-pressed", String(is === local)); b.onclick = () => { local = is; browse(kind); get("scope").children[+is].focus(); }; return b; }));
  get("items").replaceChildren(...top.map(r => make("li", {}, make("button", { type: "button", onclick: () => { if (small.matches) get("shut").click(); pick(r); } }, make("i", { className: `mark ${r.rating}` }), make("span", {}, make("strong", { textContent: r.name }), hidden(`, ${RATING[r.rating]}, `), make("small", { textContent: r.resort.label })), make("em", { textContent: value(r) })))));
  if (!top.length) get("items").replaceChildren(make("li", { textContent: `No named run at ${resort.label} fits here.` }));
  lit();
  layout();
}
const lit = () => { for (const li of get("items").children) li.firstChild.setAttribute?.("aria-current", String(run !== null && li.querySelector("strong")?.textContent === run.name && li.querySelector("small").textContent === run.resort.label)); };

// ---- page ----
let last = () => {};
function pick(what) {
  tip(null);
  last = () => what.runs ? overview(what) : open(what);
  last().catch(failed(work));
  if (list && get("scope").lastChild.textContent !== resort.label) { browse(list); [...get("items").querySelectorAll('[aria-current="true"]')][0]?.focus(); } else lit();
  const url = new URL(location), r = what.runs ? null : what;
  url.searchParams.set("resort", (r?.resort || what).slug);
  url.searchParams.delete("run");
  url.searchParams.delete("way");
  if (r?.name) url.searchParams.set("run", r.name); else if (r) url.searchParams.set("way", r.ways[0]); // the number in OpenStreetMap
  history.replaceState(null, "", url);
}
const failed = mine => error => {
  console.error(error);
  if (newer(mine)) return;
  busy("");
  get("load").replaceChildren("Some of the terrain or the run data did not load. ", make("button", { type: "button", textContent: "Try again", onclick: () => { restart(); last().catch(failed(work)); } }), " or see the ", make("a", { href: "/notes/utah-ski-runs-rated-and-measured/", textContent: "Day 21 maps" }), ".");
};
function busy(text) { get("load").hidden = false; get("load").textContent = text; }
function ready(seconds) {
  get("load").hidden = true;
  document.body.classList.add("ready");
  base = framed;
  layout();
  flat();
  view.go(framed(), seconds);
}
const home = seconds => { framed = base; if (framed) view.go(framed(), seconds); };
function layout() {
  const card = get("card").getBoundingClientRect(), deck = get("deck").getBoundingClientRect(), side = get("list").getBoundingClientRect(), beside = card.width < innerWidth / 2;
  document.documentElement.style.setProperty("--deck", Math.round(innerHeight - deck.top) + "px");
  const blocks = [...document.querySelectorAll("#card, header a, .end button, .tools, #list")].map(e => e.getBoundingClientRect()).filter(b => b.width).map(b => [b.left, b.top, b.right, b.bottom]);
  view.room({ left: beside ? card.right + 16 : 8, right: (side.width && !small.matches ? side.left : innerWidth) - (small.matches ? 8 : 68), top: beside ? 56 : card.bottom + 8, bottom: deck.top - 14, blocks });
}
function under(spot) {
  if (!spot || !resort.drawn) return null;
  let best = null, close = Math.max(5, spot.pixel * (small.matches ? 18 : 10));
  for (const { one, parts } of resort.drawn) for (const { points } of parts) for (const [x, y] of points) { const d = Math.hypot(x - spot.x, y - spot.y); if (d < close) { close = d; best = one; } }
  return best === run ? null : best;
}
function tip(r, x, y) {
  const e = get("tip");
  e.hidden = !r;
  view.shared.uHover.value = r ? r.id : -1;
  view.renderer.domElement.classList.toggle("over", Boolean(r));
  view.draw();
  if (!r) return;
  e.replaceChildren(make("strong", { textContent: title(r) }), make("span", { textContent: `${RATING[r.rating]}, mostly ${r.pull.kind === "sideways" ? `sideways, to the ${r.pull.side < 0 ? "left" : "right"}` : r.pull.kind === "straight" ? "straight down" : `a ${r.pull.kind}`}` }), make("span", { textContent: `${r.pull.stay} of ${balls(r)} balls stay on it` }));
  e.style.left = Math.min(x + 16, innerWidth - 250) + "px";
  e.style.top = Math.min(Math.max(60, y - 20), innerHeight - 110) + "px";
}
// Pointing at the flat run marks the same place on the mountain.
function scrub() {
  const c = get("chart"), to = d => { if (shown?.run !== run || riding) return; mark(d === null ? null : Math.min(shown.long, Math.max(0, d))); if (d === null) chart(Infinity); c.setAttribute("aria-valuenow", Math.round((marked || 0) / shown.long * 100)); if (d !== null) c.setAttribute("aria-valuetext", `${get("pull").textContent}, ${get("steep").textContent}`); };
  const move = e => { if (!scale || !shown || riding) return; view.stop("roll"); if (times.length) show(Infinity); to((e.clientY - c.getBoundingClientRect().top - 5) / (scale.h - 10) * shown.long); };
  c.addEventListener("pointerdown", e => { c.setPointerCapture(e.pointerId); move(e); });
  c.addEventListener("pointermove", move);
  c.addEventListener("pointerleave", () => to(null));
  c.addEventListener("pointerup", e => { if (e.pointerType !== "mouse") to(null); });
  c.addEventListener("blur", () => to(null));
  c.addEventListener("keydown", e => { const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (by && shown) { e.preventDefault(); to((marked ?? 0) + by * shown.long / 40); } });
}

async function start() {
  data = await load();
  view = stage(get("map"), {
    small: small.matches, plain: on => { get("plain").hidden = !on; }, touched: () => { framed = null; if (riding) halt(); },
    hovered: (spot, x, y) => { const r = riding ? null : under(spot); tip(r, x, y); },
    clicked: spot => { const r = riding ? null : under(spot); if (r) pick(r); }
  });
  view.land.uContour.value = .5;
  trees = forest(view.land.uSun.value);
  view.scene.add(trees.group, skin.mesh, beads.points);
  const dots = () => { beads.points.material.uniforms.uScale.value = innerHeight * Math.min(2, devicePixelRatio) * 1.6; };
  dots();
  get("resort").replaceChildren(...data.map(r => make("option", { value: r.slug, textContent: r.label })));
  get("resort").onchange = e => pick(data.find(r => r.slug === e.target.value));
  get("run").onchange = e => pick(resort.runs.find(r => r.id === +e.target.value && e.target.value !== "") || resort);
  get("all").onclick = () => pick(resort);
  for (const b of get("kinds").children) b.onclick = () => browse(list === b.value ? null : b.value);
  get("shut").onclick = () => { const was = list; browse(null); [...get("kinds").children].find(b => b.value === was)?.focus(); };
  get("ramp").style.background = `linear-gradient(90deg, ${[-1, -.5, -.2, 0, .2, .5, 1].map(t => css(tone(-t * FULL))).join(",")})`;
  get("drop").onclick = () => { if (riding) { halt(); home(1); } roll(); };
  get("ride").onclick = ride;
  get("ride").hidden = view.reduced.matches; // the flat run shows the same facts without the motion
  get("snow").onclick = () => { if (riding) { halt(); home(1); } snow(); };
  get("in").onclick = () => { framed = null; view.zoom(.72); };
  get("out").onclick = () => { framed = null; view.zoom(1.38); };
  get("reset").onclick = () => { halt(); home(1.2); };
  get("about").onclick = () => get("details").showModal();
  get("close").onclick = () => get("details").close();
  addEventListener("keydown", e => { if (e.key === "Escape" && list) get("shut").click(); });
  addEventListener("resize", () => { layout(); dots(); flat(); chart(Infinity); if (framed) view.put(framed()); });
  scrub();
  const first = data.find(r => r.slug === asked.get("resort")), named = first?.runs.find(r => r.name && r.name === asked.get("run")) || first?.runs.find(r => r.ways.includes(+asked.get("way")));
  const opening = named || first || data.find(r => r.slug === "park-city").runs.find(r => r.name === "Devil's Friend");
  last = () => opening.runs ? overview(opening) : open(opening);
  await last().catch(failed(work));
  window.pull = { view, data, pick, ride, roll, snow, browse, get shown() { return shown; }, get riding() { return riding; } };
}
start().catch(error => {
  console.error(error);
  document.body.classList.add("failed");
  get("load").hidden = false;
  get("load").replaceChildren("The 3D map could not open here. ", make("a", { href: "/notes/utah-ski-runs-rated-and-measured/", textContent: "The Day 21 maps show the same runs." }));
});
