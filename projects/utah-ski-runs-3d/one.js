import { frame, gridAround } from "./ground.js";
import { forest, marbles, ribbon } from "./ribbon.js";
import { shape } from "./pull.js";
import { stage } from "./scene.js";
import { sample } from "./slope.js";

// Trial of the one-run view with three runs. pipeline/one-run.py makes data/one.json.
const get = id => document.getElementById(id), make = (name, more) => Object.assign(document.createElement(name), more);
const small = matchMedia("(max-width: 900px), (max-height: 560px)"), RAD = Math.PI / 180, FT = 3.28084;
const LEFT = [.40, .20, .64], EVEN = [.965, .955, .93], RIGHT = [.93, .48, .06], INK = [.09, .14, .23], FULL = 25;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), css = c => `rgb(${c.map(v => Math.round(v * 255))})`;
const tone = tilt => mix(EVEN, tilt < 0 ? LEFT : RIGHT, Math.min(1, Math.abs(tilt) / FULL) ** .8);

const worker = new Worker(new URL("./math-worker.js", import.meta.url), { type: "module" }), asking = new Map();
let asked = 0;
worker.onmessage = ({ data: { id, result, error } }) => { const { resolve, reject } = asking.get(id); asking.delete(id); if (error) reject(new Error(error)); else resolve(result); };
const sum = (job, more) => new Promise((resolve, reject) => { asking.set(asked, { resolve, reject }); worker.postMessage({ id: asked++, job, ...more }); });

let view, runs, run, grid, stations, pull, depth = 0, turn = 0, rolled = 0, work = 0, queued = false;
const skin = ribbon(), beads = marbles();
let trees;
const top = (x, y) => sample(grid, x, y);

async function open(next) {
  const mine = ++work;
  halt();
  run = next;
  for (const b of get("runs").children) b.setAttribute("aria-pressed", String(b.textContent === run.name));
  get("load").hidden = false;
  // Move the run from its resort's frame to one around itself.
  const old = frame(run.lon0, run.lat0), mid = run.line[run.line.length >> 1], [lon, lat] = old.from(...mid), here = frame(lon, lat);
  const shift = (x, y) => here.to(...old.from(x, y)), line = run.line.map(p => shift(...p)), edge = (k, f) => f(...line.map(p => p[k]));
  const reach = Math.max(...line.map(p => Math.hypot(...p))) + 500;
  view.open(here, reach);
  const g = await gridAround(here, [edge(0, Math.min) - 450, edge(1, Math.min) - 450, edge(0, Math.max) + 450, edge(1, Math.max) + 450], 15);
  if (mine !== work) return;
  grid = g;
  ({ stations } = await sum("one", { grid, edges: { line, left: run.left, right: run.right } }));
  if (mine !== work) return;
  const list = [];
  for (let i = 0; i < run.trees.length; i += 3) { const [x, y] = shift(run.trees[i], run.trees[i + 1]), z = top(x, y); if (z) list.push({ x, y, z, tall: run.trees[i + 2] }); }
  trees.set(list);
  view.clearTags();
  for (const [text, s] of [["Top", stations[0]], ["Bottom", stations.at(-1)]]) view.label(text, s.x, s.y, top(s.x, s.y) + 4, "note");
  await weigh();
  if (mine !== work) return;
  // Look up the slope from below, a little from one side.
  let east = 0, north = 0;
  for (const s of stations) { const c = 8; east -= top(s.x + c, s.y) - top(s.x - c, s.y); north -= top(s.x, s.y + c) - top(s.x, s.y - c); }
  turn = Math.atan2(east, north) / RAD + 16;
  get("load").hidden = true;
  document.body.classList.add("ready");
  layout();
  home(0);
  roll();
}
const home = seconds => view.go(view.fit(stations.map(s => [s.x, s.y, top(s.x, s.y)]), { turn, pitch: 30, pad: 1.18 }), seconds);

async function weigh() {
  const mine = work, answer = await sum("pull", { depth });
  if (mine !== work) return;
  pull = answer;
  skin.set(pull.rows.map(row => row.map(p => ({ ...p, z: top(p.x, p.y), color: tone(p.tilt) }))));
  skin.mesh.visible = true;
  for (const b of pull.balls) b.path = b.path.map(([x, y]) => [x, y, top(x, y)]);
  trails(pull.balls);
  say();
  chart(1);
  view.draw();
}
// The pieces are in the order that the balls roll, so showing the first ones shows the start of every trail.
function trails(balls) {
  const most = Math.max(...balls.map(b => b.path.length)), pieces = [];
  trails.ends = [];
  for (let k = 1; k < most; k++) { for (const b of balls) if (k < b.path.length) { const c = b.out && (k - 1) * 4 >= b.after - 4 ? b.out < 0 ? LEFT : RIGHT : INK; pieces.push({ points: [b.path[k - 1], b.path[k]], look: () => [...c, 1] }); } trails.ends.push(pieces.length); }
  view.sets.trails.set(pieces);
}
function show(share) {
  const steps = share * trails.ends.length, k = Math.floor(steps), count = share >= 1 ? trails.ends.at(-1) : trails.ends[k - 1] || 0;
  view.sets.trails.group.traverse(o => { if (o.geometry) o.geometry.instanceCount = count; });
  beads.move(pull.balls.map(({ path }) => { const i = Math.min(path.length - 1, k), j = Math.min(path.length - 1, k + 1), t = steps - k; return path[i].map((v, c) => v + (path[j][c] - v) * t); }));
}
function roll() {
  halt();
  beads.start(pull.balls.map(b => b.out < 0 ? LEFT : b.out > 0 ? RIGHT : INK));
  const mine = ++rolled;
  view.animate("roll", 3.6, t => { if (mine === rolled) { show(t); chart(t); } });
}
function halt() {
  view.stop("roll");
  view.stop("ride");
  view.dot("skier", null);
  view.sets.trails.uniforms.uGround.value = .35;
  get("gauge").hidden = true;
  get("ride").textContent = "Ski down it";
}

// Follow a skier from behind.
function ride() {
  if (!get("gauge").hidden) { halt(); return home(1.2); }
  view.stop("view");
  view.sets.trails.uniforms.uGround.value = .06; // thin from close up
  if (pull.balls.length) { show(1); chart(1); }
  get("gauge").hidden = false;
  get("ride").textContent = "Stop";
  const long = stations.at(-1).at, seconds = Math.min(34, Math.max(14, long / 22));
  const at = d => { const f = Math.min(stations.length - 1.001, Math.max(0, d / long * (stations.length - 1))), i = Math.floor(f), t = f - i, a = stations[i], b = stations[i + 1]; return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, i]; };
  view.animate("ride", seconds, t => {
    const d = t * long, [x, y, i] = at(d), [ax, ay] = at(d - 45), [bx, by] = at(d + 45), w = Math.hypot(bx - ax, by - ay) || 1, wx = (bx - ax) / w, wy = (by - ay) / w;
    const ex = x - wx * 62, ey = y - wy * 62, fx = x + wx * 30, fy = y + wy * 30, V = view.camera.position.constructor, eye = new V(ex, Math.max(top(ex, ey) + 24, top(x, y) + 30), -ey), target = new V(fx, top(fx, fy) + 2, -fy);
    view.put({ target, eye });
    view.dot("skier", [x, y, top(x, y) + 1], "#d11f3f");
    const { tilt, pitch } = pull.rows[i][pull.rows[i].length >> 1];
    get("gauge").replaceChildren(make("b", { textContent: Math.abs(tilt) < 5 ? "Straight down" : `Pulls ${tilt < 0 ? "left" : "right"} ${Math.round(Math.abs(tilt))}°` }), ` · ${Math.round(pitch)}° down the run`);
    get("gauge").style.setProperty("--tone", css(Math.abs(tilt) < 5 ? INK : tilt < 0 ? LEFT : RIGHT));
  }, () => { halt(); home(2); });
}

// The run laid out flat, top at the top, as seen from below. So the skier's right is on the left.
function chart(share) {
  const c = get("chart"), w = c.clientWidth, h = c.clientHeight, ratio = Math.min(2, devicePixelRatio);
  if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) { c.width = Math.round(w * ratio); c.height = Math.round(h * ratio); }
  const pen = c.getContext("2d"), wide = Math.max(...stations.map(s => Math.max(s.left, s.right))) * 1.7, long = stations.at(-1).at;
  const X = side => w / 2 - side / wide * w / 2, Y = at => 5 + at / long * (h - 10);
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.clearRect(0, 0, w, h);
  pull.rows.forEach((row, i) => {
    const s = stations[i], y = Y(s.at) - (h - 10) / stations.length / 2, tall = (h - 10) / (stations.length - 1) + .8;
    for (let j = 1; j < row.length; j++) { const a = -s.left + (s.left + s.right) * (j - 1) / (row.length - 1), b = -s.left + (s.left + s.right) * j / (row.length - 1); pen.fillStyle = css(tone((row[j - 1].tilt + row[j].tilt) / 2)); pen.fillRect(X(b), y, X(a) - X(b) + .6, tall); }
  });
  pen.lineWidth = 1.5;
  pen.strokeStyle = css(INK);
  for (const side of ["left", "right"]) { pen.beginPath(); stations.forEach((s, i) => pen[i ? "lineTo" : "moveTo"](X(side === "left" ? -s.left : s.right), Y(s.at))); pen.stroke(); }
  const k = share * (trails.ends.length);
  for (const b of pull.balls) {
    const c = b.out < 0 ? LEFT : b.out > 0 ? RIGHT : INK, n = Math.min(b.track.length - 1, Math.floor(k));
    pen.strokeStyle = pen.fillStyle = css(c);
    pen.lineWidth = 1.1;
    pen.beginPath();
    for (let i = 0; i <= n; i++) pen[i ? "lineTo" : "moveTo"](X(b.track[i][1]), Y(b.track[i][0]));
    pen.stroke();
    pen.beginPath(); pen.arc(X(b.track[n][1]), Y(b.track[n][0]), 2.3, 0, 7); pen.fill();
  }
}
function say() {
  const { kind, center, left: atLeft, right: atRight } = shape(pull.rows), round = v => `${Math.round(Math.abs(v))}°`;
  const stay = pull.balls.filter(b => !b.out).length, all = pull.balls.length, off = [-1, 1].map(s => pull.balls.filter(b => b.out === s).length), b = textContent => make("b", { textContent });
  const main = {
    sideways: () => [b(`To the skier’s ${center < 0 ? "left" : "right"}, all the way.`), ` The run cuts across the slope. The ground typically tilts ${round(center)} sideways.`],
    ridge: () => [b("Off both sides."), ` The run goes straight down a low ridge. The middle tilts only ${round(center)}, but the ground falls away by ${round(atLeft)} at the left edge and ${round(atRight)} at the right.`],
    trough: () => [b("Back to the middle."), ` The run goes down a shallow trough. The middle tilts only ${round(center)}, and the edges lean in.`],
    straight: () => [b("Hardly at all."), ` The ground typically tilts ${round(center)} sideways, so the run follows the fall line.`]
  }[kind]();
  get("text").replaceChildren(...main);
  const left = off[0] && off[1] ? `${off[1]} rolled off to the skier’s right and ${off[0]} to the left.` : off[0] ? `${off[0]} rolled off to the skier’s left.` : off[1] ? `${off[1]} rolled off to the skier’s right.` : "None rolled off.";
  get("note").replaceChildren(b(`${stay} of ${all} balls`), ` stay on the run for ${Math.round(100 * FT / 10) * 10} feet. ${left} They start all the way down the run and take the steepest way.`);
  get("chart").setAttribute("aria-label", `The run laid out flat, from top to bottom. ${get("text").textContent} ${get("note").textContent}`);
}
function layout() {
  const card = get("card").getBoundingClientRect(), deck = get("deck").getBoundingClientRect(), beside = card.width < innerWidth / 2;
  document.documentElement.style.setProperty("--deck", Math.round(innerHeight - deck.top) + "px");
  const blocks = [...document.querySelectorAll("#card, .tools")].map(e => e.getBoundingClientRect()).map(b => [b.left, b.top, b.right, b.bottom]);
  view.room({ left: beside ? card.right + 16 : 8, right: innerWidth - (small.matches ? 8 : 68), top: beside ? 24 : card.bottom + 8, bottom: deck.top - 14, blocks });
}
function soak(value) {
  depth = value;
  get("deep").textContent = value ? `${(value * FT).toFixed(1)} feet` : "none";
  if (queued) return;
  queued = true;
  weigh().finally(() => { queued = false; if (depth !== value) soak(depth); else { view.stop("roll"); beads.start(pull.balls.map(b => b.out < 0 ? LEFT : b.out > 0 ? RIGHT : INK)); show(1); } });
}

async function start() {
  runs = await (await fetch("data/one.json")).json();
  view = stage(get("map"), { small: small.matches, plain: () => {}, hovered: () => {}, clicked: () => {}, touched: () => { if (!get("gauge").hidden) { view.dot("skier", null); halt(); } } });
  view.controls.minDistance = 25;
  view.low.gap = 6;
  view.land.uContour.value = .5;
  trees = forest(view.land.uSun.value);
  view.scene.add(trees.group, skin.mesh, beads.points);
  beads.points.material.uniforms.uScale.value = innerHeight * Math.min(2, devicePixelRatio) * 1.6;
  get("runs").replaceChildren(...runs.map(r => { const b = make("button", { type: "button", textContent: r.name }); b.onclick = () => open(r).catch(fail); return b; }));
  get("ramp").style.background = `linear-gradient(90deg, ${[-1, -.5, -.2, 0, .2, .5, 1].map(t => css(tone(-t * FULL))).join(",")})`;
  get("drop").onclick = () => { if (!get("gauge").hidden) { halt(); view.dot("skier", null); home(1); } roll(); };
  get("ride").onclick = ride;
  get("depth").oninput = e => soak(+e.target.value);
  get("in").onclick = () => view.zoom(.72);
  get("out").onclick = () => view.zoom(1.38);
  get("reset").onclick = () => { halt(); view.dot("skier", null); home(1.2); };
  addEventListener("resize", () => { layout(); if (pull) { home(0); chart(1); } });
  await open(runs[0]);
  window.one = { view, runs, open, ride, roll, soak, get pull() { return pull; }, get stations() { return stations; } };
}
const fail = error => { console.error(error); get("load").hidden = false; get("load").textContent = "The terrain did not load. Reload the page to try again."; };
start().catch(fail);
