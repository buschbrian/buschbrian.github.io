// Day 24, Network: where a raindrop in Utah ends up. Every stream in Utah as NHDPlus V2 has it, colored by the place where
// its water ends and wider for more mean annual flow, on 300 m ground. The streams go on through the reservoirs and past
// the state line, to the end of the data. A press lets a drop fall: it runs downhill to a stream, then to the end.
// Data: scripts/map-challenge-explorer/day24_streams.py.
import { makeGround } from "./day24-ground.js";
import { makeDrops, makeStreams } from "./day24-water.js";

export const files = ["assets/explore/day24.json", "assets/explore/day24-heights.bin", "assets/explore/day24-runoff.bin", "assets/explore/day24-basins.bin", "assets/explore/day24-streams.bin", "assets/explore/day24-reaches.bin"];

const MILE = 0.621371, STREAM = 8, OUT = 8;   // OUT: added to the basin of a cell outside Utah
const DR = [0, 1, 1, 1, 0, -1, -1, -1], DC = [1, 1, 0, -1, -1, -1, 0, 1];   // the eight ways down from a cell
const END = { gulf: "the Mexico border, on the way to the Gulf of California", pacific: "the Pacific Ocean", gsl: "Great Salt Lake", sevier: "Sevier Lake", closed: "a desert sink" };
const RIVERS = ["Green River", "Colorado River", "San Juan River", "Sevier River", "Bear River", "Weber River", "Provo River", "Virgin River", "Escalante River",
  "Raft River", "Price River", "San Rafael River", "Dirty Devil River", "Duchesne River", "White River", "Jordan River", "Beaver River", "Paria River", "Fremont River", "Snake River", "Columbia River"];
const LAKES = ["Great Salt Lake", "Lake Powell", "Sevier Lake", "Utah Lake", "Bear Lake", "Flaming Gorge Reservoir", "Strawberry Reservoir"];

export default async function build(ctx) {
  const { THREE, makeWorld, viewOf, look, json, buffer, $, fmt } = ctx;
  const texture = async (path) => new THREE.TextureLoader().loadAsync(XB + path);
  const [M, heights, runoff, basins, points, reaches, light, lakes] = await Promise.all([json(XB + files[0]), ...files.slice(1).map(buffer),
    ctx.picture("assets/explore/day24-ground.webp"), texture("assets/explore/day24-lakes.webp")]);
  light.anisotropy = lakes.anisotropy = 8;
  const N = M.reaches, V = M.vertices, order = M.order, color = order.map((k) => new THREE.Color(M.colors[k]));
  const XY = new Float32Array(points), way = new Uint8Array(runoff), basin = new Uint8Array(basins);
  let at = 0;
  const take = (Type) => { const a = new Type(reaches, at, N); at += a.byteLength; return a; };
  const [step, FLOW, PATH, LEN, DAYS] = Array.from({ length: 5 }, () => take(Float32Array));
  const [COUNT, NAME, TOP, BOTTOM] = Array.from({ length: 4 }, () => take(Uint16Array)), kind = take(Uint8Array);
  const DEST = kind.map((k) => k & 7), IN = kind.map((k) => k >> 3), DOWN = Int32Array.from(step, (d, i) => i + d < 0 ? -1 : i + d);

  const world = makeWorld({ id: 24, sky: "night", fog: 0.00042, dof: false });
  const ground = makeGround(ctx, world, M, { heights: new Uint16Array(heights), light, lakes, basins: basin });
  const G = ground.grid, height = ground.height;
  const tall = innerHeight > innerWidth;
  world.view = viewOf(look(tall ? -10 : 75, tall ? -150 : -72), tall ? 1850 : 920, 0.93);

  // ---- the lines: the reaches, then the state line and the divides between the basins ----
  const extra = [M.outline, ...M.divides], lines = N + extra.length, total = V + extra.reduce((s, l) => s + l.length / 2, 0);
  const xy = new Float32Array(total * 2), left = new Float32Array(total).fill(-1), counts = new Uint32Array(lines), starts = new Uint32Array(lines), owner = new Uint16Array(V);
  xy.set(XY); counts.set(COUNT);
  for (let i = 0, v = 0; i < lines; i++) {
    starts[i] = v;
    if (i >= N) { xy.set(extra[i - N], 2 * v); counts[i] = extra[i - N].length / 2; v += counts[i]; continue; }
    const n = COUNT[i], last = v + n - 1;
    left[last] = 0;
    for (let k = last - 1; k >= v; k--) left[k] = left[k + 1] + Math.hypot(XY[2 * k + 2] - XY[2 * k], XY[2 * k + 3] - XY[2 * k + 1]);
    const scale = LEN[i] / (left[v] || 1);   // the drawn line is a little simpler than the river
    for (let k = v; k <= last; k++) { left[k] = left[k] * scale + PATH[i]; owner[k] = i; }
    v += n;
  }
  const byFlow = [...Array.from(extra, (_, i) => N + i), ...Array.from(FLOW.keys()).sort((a, b) => FLOW[b] - FLOW[a])];
  const streams = makeStreams(ctx, world, ground, { order: byFlow, starts, counts, xy, left, lines });
  const drops = makeDrops(ctx, world, ground, streams, 14000);

  // ---- what is lit: everything, one destination, or the way of one drop ----
  let iso = -1, drop = null, flowOn = !ctx.reducedMotion.matches;
  function paint() {
    const T = streams.table, gray = new THREE.Color("#4a5666"), on = drop && new Set(drop.reaches);
    for (let i = 0; i < N; i++) {
      const c = IN[i] || beyond[i] || on?.has(i) ? color[DEST[i]] : gray;
      let k = IN[i] ? 1.15 : 0.8, w = 0.3 * Math.pow(FLOW[i] + 1, 0.28);
      if (on) { if (on.has(i)) { k = 1.5; w = Math.max(w * 1.2, 2.2); } else k *= 0.22; }
      else if (iso >= 0 && DEST[i] !== iso) k *= 0.1;
      T.set([c.r * k, c.g * k, c.b * k, w], 4 * i);
    }
    extra.forEach((_, i) => T.set(i ? [0.34, 0.36, 0.40, 0.7] : [0.30, 0.31, 0.33, 0.9], 4 * (N + i)));
    streams.style.needsUpdate = true;
    world.pickRev = (world.pickRev ?? 0) + 1;
  }
  // the reaches past the state line that Utah's water goes through
  const beyond = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (IN[i]) for (let j = DOWN[i]; j >= 0 && !beyond[j]; j = DOWN[j]) beyond[j] = 1;

  // ---- the nearest stream to a place, from a grid of 2 km cells ----
  const CELL = 2, X0 = -1190, Y0 = -990, CW = 985, CH = 1030, first = new Uint32Array(CW * CH + 1);
  const cellsOf = (v, f) => {
    const a = 2 * v, x0 = Math.min(XY[a], XY[a + 2]), x1 = Math.max(XY[a], XY[a + 2]), y0 = Math.min(XY[a + 1], XY[a + 3]), y1 = Math.max(XY[a + 1], XY[a + 3]);
    for (let r = Math.floor((y0 - Y0) / CELL); r <= Math.floor((y1 - Y0) / CELL); r++) for (let c = Math.floor((x0 - X0) / CELL); c <= Math.floor((x1 - X0) / CELL); c++) f(r * CW + c);
  };
  for (let v = 0; v < V - 1; v++) if (owner[v] === owner[v + 1]) cellsOf(v, (k) => first[k + 1]++);
  for (let k = 0; k < CW * CH; k++) first[k + 1] += first[k];
  const held = new Uint32Array(first[CW * CH]), fill = first.slice(0, -1);
  for (let v = 0; v < V - 1; v++) if (owner[v] === owner[v + 1]) cellsOf(v, (k) => { held[fill[k]++] = v; });
  function nearest(x, z, r, favor = 0) {   // favor: how much a big river counts as nearer than a small one
    const y = -z; let best = null, score = Infinity;
    for (let j = Math.max(0, Math.floor((y - r - Y0) / CELL)); j <= Math.min(CH - 1, Math.floor((y + r - Y0) / CELL)); j++) {
      for (let i = Math.max(0, Math.floor((x - r - X0) / CELL)); i <= Math.min(CW - 1, Math.floor((x + r - X0) / CELL)); i++) {
        for (let k = first[j * CW + i]; k < first[j * CW + i + 1]; k++) {
          const v = held[k], a = 2 * v, dx = XY[a + 2] - XY[a], dy = XY[a + 3] - XY[a + 1];
          const t = Math.min(1, Math.max(0, ((x - XY[a]) * dx + (y - XY[a + 1]) * dy) / (dx * dx + dy * dy || 1e-9)));
          const d = Math.hypot(XY[a] + dx * t - x, XY[a + 1] + dy * t - y);
          if (d > r) continue;
          const s = d / (1 + favor * Math.log10(FLOW[owner[v]] + 1));
          if (s < score) { score = s; best = { reach: owner[v], v, t, d }; }
        }
      }
    }
    return best;
  }

  // ---- the way of a drop: over the land by the runoff grid, then down the streams ----
  const cellAt = (x, z) => { const c = Math.round((x - G.fx) / G.km), r = Math.round((z - G.fz) / G.km); return c < 0 || r < 0 || c >= G.cols || r >= G.rows ? -1 : r * G.cols + c; };
  const inState = (x, z) => { const k = cellAt(x, z); return k >= 0 && basin[(Math.floor(k / G.cols) >> 1) * (G.cols / 2) + (k % G.cols >> 1)] < OUT; };
  function overLand(x, z) {
    const pts = [x, z];
    let k = cellAt(x, z), n = 0;
    while (way[k] < 8 && n++ < 5000) { k += DR[way[k]] * G.cols + DC[way[k]]; pts.push(G.fx + (k % G.cols) * G.km, G.fz + Math.floor(k / G.cols) * G.km); }
    const out = pts.slice();   // rounded, so that it does not step from cell to cell
    for (let s = 0; s < 2; s++) for (let i = 2; i < pts.length - 2; i++) out[i] = (pts[i - 2] + 2 * pts[i] + pts[i + 2]) / 4;
    const hit = way[k] === STREAM ? nearest(pts.at(-2), pts.at(-1), 1.2) : null;
    if (hit) out.push(XY[2 * hit.v] + (XY[2 * hit.v + 2] - XY[2 * hit.v]) * hit.t, -(XY[2 * hit.v + 1] + (XY[2 * hit.v + 3] - XY[2 * hit.v + 1]) * hit.t));
    const lake = !hit ? lakeAt(pts.at(-2), pts.at(-1)) : null;
    return { pts: out, hit, dest: hit ? DEST[hit.reach] : lake ? lake.dest : order.indexOf("closed") };
  }
  const depth = (() => {   // the lake map again, to ask whether a place is in the water
    const c = document.createElement("canvas"); c.width = lakes.image.width / 2; c.height = lakes.image.height / 2;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(lakes.image, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data, wet = new Uint8Array(c.width * c.height);
    for (let i = 0; i < wet.length; i++) wet[i] = d[4 * i] > 127 ? 1 : 0;
    return wet;
  })();
  const lakeAt = (x, z) => {
    const k = cellAt(x, z);
    if (k < 0 || !depth[k]) return null;
    let best = null, d = Infinity;
    for (const l of M.lakes) { const q = Math.hypot(l.at[0] - x, -l.at[1] - z) / Math.sqrt(l.km2); if (q < d) { d = q; best = l; } }
    return best;
  };

  function follow(x, z, hit) {
    const land = hit ? { pts: [x, z], hit, dest: DEST[hit.reach] } : overLand(x, z), pts = land.pts, on = pts.slice(pts.length / 2).fill(-1), vertex = on.slice(), list = [];
    if (land.hit) {
      let v = land.hit.v + 1;
      for (let r = land.hit.reach; r >= 0; r = DOWN[r], v = r >= 0 ? starts[r] : 0) {
        list.push(r);
        for (; v < starts[r] + COUNT[r]; v++) { pts.push(XY[2 * v], -XY[2 * v + 1]); on.push(r); vertex.push(v); }
      }
    }
    const n = pts.length / 2, cum = new Float32Array(n), up = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    for (let i = 0; i < n; i++) {
      const r = on[i];
      up[i] = r < 0 ? height(pts[2 * i], pts[2 * i + 1]) / ctx.EX * 1000 : BOTTOM[r] + (TOP[r] - BOTTOM[r]) * Math.min(1, Math.max(0, (left[vertex[i]] - PATH[r]) / (LEN[r] || 1)));
    }
    const start = land.hit, inStream = start ? left[start.v] + (left[start.v + 1] - left[start.v]) * start.t : 0;
    const share = start ? (inStream - PATH[start.reach]) / (LEN[start.reach] || 1) : 0;
    const names = [];
    for (const r of list) { const s = M.streamNames[NAME[r]]; if (s && names.at(-1) !== s) names.push(s); }
    const endReach = list.at(-1), days = list.reduce((s, r, i) => s + DAYS[r] * (i ? 1 : share), 0);
    return { x, z, pts, on, cum, up, reaches: list, dest: land.dest, names, miles: inStream * MILE, days, all: cum[n - 1],
      land: cum[Math.max(0, on.findIndex((r) => r >= 0))] || (list.length ? 0 : cum[n - 1]), start: start ? nameOf(start.reach) : "", end: list.length ? { x: pts[2 * n - 2], y: -pts[2 * n - 1], name: nameOf(endReach) } : null };
  }
  const nameOf = (r) => M.streamNames[NAME[r]] || "an unnamed stream";
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  // where a length along a way is: the index of its point and the share of the step after it
  function along(way_, s, from = 0) {
    let i = from;
    const { cum } = way_;
    if (cum[i] > s) i = 0;
    while (i < cum.length - 2 && cum[i + 1] < s) i++;
    return { i, t: Math.min(1, Math.max(0, (s - cum[i]) / (cum[i + 1] - cum[i] || 1))) };
  }
  const place = (w, { i, t }, out) => { const a = 2 * i, b = Math.min(a + 2, w.pts.length - 2); return out.set(w.pts[a] + (w.pts[b] - w.pts[a]) * t, 0, w.pts[a + 1] + (w.pts[b + 1] - w.pts[a + 1]) * t); };

  // ---- rain: many drops at once ----
  const white = new THREE.Color("#eaf4ff"), TRAIL = 0.42, inUtah = [];
  for (let k = 0; k < basin.length; k++) if (basin[k] < OUT) inUtah.push(k);
  let rain = [], tally = null, clock = 0;
  const speed = (r) => 7 + 15 * Math.log10(FLOW[r] + 1);   // km each second on the screen
  function pour(n) {
    tally = { n, by: order.map(() => 0) }; rain = [];
    const half = G.cols / 2, still = ctx.reducedMotion.matches;
    for (let i = 0; i < n; i++) {
      const k = inUtah[Math.floor(Math.random() * inUtah.length)], x = G.fx + ((k % half) * 2 + Math.random() * 2 - 0.5) * G.km, z = G.fz + (Math.floor(k / half) * 2 + Math.random() * 2 - 0.5) * G.km;
      const { pts, hit, dest } = overLand(x, z);
      if (still) { tally.by[dest]++; continue; }
      rain.push({ pts, hit, dest, wait: Math.random() * 3.2, x, z, y: 34, i: 0, s: 0, reach: -1, v: 0, t: 0, trail: [], gone: 0 });
    }
    count();
  }
  function count() {
    if (!tally) return;
    order.forEach((_, i) => { const e = $(`d24-count-${i}`); if (e) e.textContent = `${fmt(tally.by[i])} of ${fmt(tally.n)} drops`; });
  }
  function run(d, dt) {
    if (d.gone) { d.gone += dt; return; }
    if ((d.wait -= dt) > 0) return;
    if (d.y > 0) { d.y = Math.max(0, d.y - 46 * dt); return; }
    if (d.reach < 0) {   // over the land
      let s = 7 * dt;
      while (s > 0) {
        const a = 2 * d.i;
        if (a + 2 >= d.pts.length) {
          tally.by[d.dest]++; tally.changed = true;
          if (!d.hit) { d.gone = 1e-6; return; }
          d.reach = d.hit.reach; d.v = d.hit.v; d.t = d.hit.t; break;
        }
        const L = Math.hypot(d.pts[a + 2] - d.pts[a], d.pts[a + 3] - d.pts[a + 1]) || 1e-6, rest = L - d.s;
        if (s < rest) { d.s += s; s = 0; } else { s -= rest; d.s = 0; d.i++; d.trail.push(d.pts[2 * d.i], d.pts[2 * d.i + 1], clock); }
        const b = 2 * d.i, u = d.s / L;
        d.x = d.pts[b] + ((d.pts[b + 2] ?? d.pts[b]) - d.pts[b]) * u; d.z = d.pts[b + 1] + ((d.pts[b + 3] ?? d.pts[b + 1]) - d.pts[b + 1]) * u;
      }
      return;
    }
    let s = speed(d.reach) * dt;
    for (;;) {
      if (d.v >= starts[d.reach] + COUNT[d.reach] - 1) {
        if (DOWN[d.reach] < 0) { d.gone = 1e-6; return; }
        d.reach = DOWN[d.reach]; d.v = starts[d.reach]; d.t = 0;
        continue;
      }
      const a = 2 * d.v, dx = XY[a + 2] - XY[a], dy = XY[a + 3] - XY[a + 1], L = Math.hypot(dx, dy) || 1e-6, rest = (1 - d.t) * L;
      if (s < rest) { d.t += s / L; d.x = XY[a] + dx * d.t; d.z = -(XY[a + 1] + dy * d.t); return; }
      s -= rest; d.v++; d.t = 0;
      d.trail.push(XY[2 * d.v], -XY[2 * d.v + 1], clock);
    }
  }
  // a trail holds the points that the drop went by (x, z, time), so it keeps to the river
  function drawTrail(d, c, k, w, life) {
    const q = d.trail;
    let gone = 0;
    while (gone < q.length - 3 && clock - q[gone + 5] > life) gone += 3;
    if (gone) q.splice(0, gone);
    let x = d.x, z = d.z, a = 1;
    for (let i = q.length - 3; i >= 0; i -= 3) {
      const b = Math.max(0, 1 - (clock - q[i + 2]) / life);
      drops.add(x, z, 0, a * a, q[i], q[i + 1], 0, b * b, c, k, w);
      x = q[i]; z = q[i + 1]; a = b;
    }
  }

  // ---- one drop, and the camera that goes with it ----
  const P = new THREE.Vector3(), Q = new THREE.Vector3(), head = { text: "", p: new THREE.Vector3(), prio: -1, maxDist: 0 };
  let ride = null;
  function fall(x, z, hit) {
    drop = follow(x, z, hit); drop.s = 0; drop.at = { i: 0, t: 0 }; drop.y = ctx.reducedMotion.matches ? 0 : 20; drop.trail = []; drop.speed = 0;
    drop.moving = !ctx.reducedMotion.matches; iso = -1; ride = null;
    paint(); ctx.renderPanel();
  }
  function letGo() { drop = null; ride = null; head.maxDist = 0; if (ctx.controls) ctx.controls.enabled = true; paint(); ctx.renderPanel(); }
  function startRide() {
    if (drop.s >= drop.all) drop.s = 0;
    drop.moving = true; drop.trail = [];
    if (ctx.reducedMotion.matches) return ctx.flyTo(wholeWay());
    drop.y = 0; ride = { dir: null, far: 26, lift: 0, from: ctx.controls.object.position.clone(), look: ctx.controls.target.clone(), t: 0 };
    ctx.controls.enabled = false;
  }
  function wholeWay() {
    const b = new THREE.Box3();
    for (let i = 0; i < drop.pts.length; i += 2) b.expandByPoint(P.set(drop.pts[i], 0, drop.pts[i + 1]));
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const far = Math.max(60, Math.max(s.x, s.z) * 2.3), at = look(c.x, -c.z);
    if (innerWidth > 1100) at.addScaledVector(ctx.RIGHT, far * 0.11);   // clear of the panel
    return viewOf(at, far, 0.95);
  }
  function stopRide() { if (!ride) return; ride = null; if (ctx.controls) ctx.controls.enabled = true; ctx.renderPanel(); }
  function moveDrop(dt) {
    if (drop.y > 0) { drop.y = Math.max(0, drop.y - 24 * dt); return; }
    if (!drop.moving) return;
    const rest = drop.all - drop.s, want = Math.min(4 + drop.s * 0.11, 74) * Math.min(1, 0.12 + rest / 60);
    drop.speed += (want - drop.speed) * Math.min(1, dt * 3);
    drop.s = Math.min(drop.all, drop.s + drop.speed * dt);
    const from = drop.at.i;
    drop.at = along(drop, drop.s, from);
    for (let i = from + 1; i <= drop.at.i; i++) drop.trail.push(drop.pts[2 * i], drop.pts[2 * i + 1], clock);
    if (drop.s >= drop.all) { drop.moving = false; if (ride) stopRide(); else ctx.renderPanel(); }
  }
  const inBox = (x, z) => x > G.fx && z > G.fz && x < G.fx + G.cols * G.km && z < G.fz + G.rows * G.km;
  function moveCamera(dt) {
    const cam = ctx.controls.object;
    ride.t += dt;
    ride.far += (Math.min(inBox(drop.x, drop.z) ? 130 : 230, 17 + drop.speed * (inBox(drop.x, drop.z) ? 1.6 : 3)) - ride.far) * Math.min(1, dt * 0.9);
    place(drop, along(drop, Math.min(drop.all, drop.s + ride.far * 0.55), drop.at.i), P);
    place(drop, along(drop, Math.max(0, drop.s - ride.far * 0.5)), Q);
    const ahead = Math.atan2(P.x - Q.x, P.z - Q.z);
    if (ride.dir === null) ride.dir = ahead;
    ride.dir += Math.atan2(Math.sin(ahead - ride.dir), Math.cos(ahead - ride.dir)) * Math.min(1, dt * 0.8);
    place(drop, drop.at, Q); Q.y = height(Q.x, Q.z);
    ride.lift += (Q.y - ride.lift) * Math.min(1, ride.t < 0.1 ? 1 : dt * 1.5);
    Q.y = ride.lift;
    const pitch = 0.76;
    P.set(Q.x - Math.sin(ride.dir) * Math.cos(pitch) * ride.far, Q.y + Math.sin(pitch) * ride.far, Q.z - Math.cos(ride.dir) * Math.cos(pitch) * ride.far);
    P.y = Math.max(P.y, height(P.x, P.z) + 1.5);
    const u = Math.min(1, ride.t / 2.6), k = u * u * (3 - 2 * u);
    cam.position.copy(ride.from).lerp(P, k); ctx.controls.target.copy(ride.look).lerp(Q, k);
    cam.lookAt(ctx.controls.target);
  }
  let told = 0;
  function tell(dt) {   // the numbers that go with the drop
    if (!drop) return;
    place(drop, drop.at, head.p); head.p.y = height(head.p.x, head.p.z) + 0.3;
    if ((told -= dt) > 0) return;
    told = 0.2;
    const r = drop.on[Math.min(drop.at.i + 1, drop.on.length - 1)], name = r < 0 ? "" : M.streamNames[NAME[r]] || "";
    head.maxDist = name ? 5000 : 0;
    if (name !== head.text && head.el) head.el.textContent = head.text = name;
    const dot = $("d24-dot");
    if (dot) { const p = profileAt(drop.s); dot.setAttribute("cx", p[0]); dot.setAttribute("cy", p[1]); }
  }

  // ---- each frame ----
  let mainCam = null, lastMain = 0;
  const isActive = () => performance.now() - lastMain < 300;
  world.beforeRender = (camera, renderer) => {
    if (camera === ctx.controls?.object) { mainCam = camera; lastMain = performance.now(); }
    ground.look(camera); streams.look(camera);
    const u = streams.uniforms;
    renderer.getDrawingBufferSize(u.res.value); u.ratio.value = renderer.getPixelRatio(); u.near.value = camera.near;
  };
  world.update = (dt) => {
    const u = streams.uniforms;
    u.flow.value += ((flowOn ? 1 : 0) - u.flow.value) * Math.min(1, dt * 5);
    if (flowOn) u.time.value = (u.time.value + dt) % 1e4;
    clock += dt;
    drops.clear();
    if (drop) {
      moveDrop(dt);
      place(drop, drop.at, P); drop.x = P.x; drop.z = P.z;
      if (drop.y > 0) drops.add(P.x, P.z, drop.y, 1, P.x, P.z, drop.y + 3, 0, white, 1.4, 3);
      else {
        drawTrail(drop, white, 1.5, 3, 1.6);
      }
      drops.add(P.x, P.z, drop.y, 1, P.x, P.z, drop.y, 1, white, 1.9, 8);
      if (ride) moveCamera(dt);
      tell(dt);
    }
    if (rain.length) {
      let alive = false, wet = 0;
      for (const d of rain) {
        run(d, dt);
        if (d.gone > 0.5) continue;
        alive = true;
        if (d.wait > 0) continue;
        if (d.reach < 0) wet++;
        if (d.y > 0) { const k = Math.min(1, (34 - d.y) / 8); drops.add(d.x, d.z, d.y, 0.9 * k, d.x, d.z, d.y + 2.4, 0, white, 0.8, 1.3); continue; }
        const c = d.dest < 5 ? color[d.dest] : white, k = 1 - d.gone * 2;
        drawTrail(d, c, 1.5 * k, 2, TRAIL);
        drops.add(d.x, d.z, 0, 1, d.x, d.z, 0, 1, white, 1.15 * k, 2.6);
      }
      u.wet.value += (0.45 * Math.min(1, wet / rain.length) - u.wet.value) * Math.min(1, dt * 2);   // the streams swell while the rain comes in
      if (!alive) { rain = []; u.wet.value = 0; }
      if (tally.changed) { tally.changed = false; count(); }
    }
    drops.send();
  };
  world.enter = () => { if (!ctx.reducedMotion.matches) pour(700); };
  world.stop = stopRide;
  world.leave = () => { rain = []; };

  // ---- what lies under the pointer ----
  function under(ray) {
    if (!mainCam) return null;
    const p = ctx.marchHeight(ray, height);
    if (!p) return null;
    const px = mainCam.position.distanceTo(p) * 2 * Math.tan(mainCam.fov * Math.PI / 360) / innerHeight, hit = nearest(p.x, p.z, Math.max(0.15, 7 * px), 0.5), lake = lakeAt(p.x, p.z);
    return { x: p.x, z: p.z, hit: hit && !(lake && hit.d > 3 * px) ? hit : null, lake, utah: inState(p.x, p.z) };
  }
  const tag = (k) => `<span style="color:${M.colors[k]}">${M.names[k]}</span>`;
  const miles = (km) => { const m = km * MILE; return m < 10 ? m.toFixed(1) : fmt(Math.round(m)); };
  world.pick = (ray) => {
    if (ride) return null;
    const h = under(ray);
    if (!h) return null;
    if (h.hit) {
      const r = h.hit.reach, k = order[DEST[r]], km = left[h.hit.v] + (left[h.hit.v + 1] - left[h.hit.v]) * h.hit.t;
      return `<b>${cap(nameOf(r))}</b> → ${tag(k)}<br>mean annual flow ${FLOW[r] < 10 ? FLOW[r].toFixed(1) : fmt(Math.round(FLOW[r]))} cfs<br>${miles(km)} river miles to ${END[k]}<br><span style="opacity:.7">press to let a drop go here</span>`;
    }
    if (h.lake) {
      const k = order[h.lake.dest];
      return `<b>${h.lake.name}</b><br>${h.lake.name === "Great Salt Lake" || h.lake.name === "Sevier Lake" ? "where the water ends" : `drains to ${tag(k)}`}${h.lake.name === "Great Salt Lake" ? "<br>drawn at 4,205 ft" : h.lake.name === "Lake Powell" ? "<br>drawn full" : ""}`;
    }
    if (!h.utah) return null;
    const w = overLand(h.x, h.z);
    return `Rain here runs to ${w.hit ? `<b>${nameOf(w.hit.reach)}</b> → ` : ""}${tag(order[w.dest])}<br><span style="opacity:.7">press to let a drop fall</span>`;
  };
  const canvas = ctx.renderer.domElement, ndc = new THREE.Vector2(), ray = new THREE.Raycaster();
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { if (isActive()) { down = { x: e.clientX, y: e.clientY, ride: !!ride }; stopRide(); } }, { capture: true });
  canvas.addEventListener("wheel", () => { if (isActive()) stopRide(); }, { capture: true, passive: true });
  canvas.addEventListener("pointerup", (e) => {
    const d = down; down = null;
    if (!d || d.ride || !isActive() || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
    ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, mainCam);
    const h = under(ray);
    if (h && (h.hit || h.utah && !(h.lake && ["Great Salt Lake", "Sevier Lake"].includes(h.lake.name)))) fall(h.x, h.z, h.hit);
    else if (drop) letGo();
  });

  // ---- the panel ----
  const PW = 266, PH = 62;
  let scale = null;
  const profileAt = (s) => { const { i, t } = along(drop, s), y = drop.up[i] + ((drop.up[i + 1] ?? drop.up[i]) - drop.up[i]) * t; return [(3 + (PW - 6) * s / (drop.all || 1)).toFixed(1), (PH - 4 - (PH - 10) * (y - scale.lo) / (scale.hi - scale.lo || 1)).toFixed(1)]; };
  function profile() {
    const S = Array.from({ length: 160 }, (_, i) => drop.all * i / 159);
    scale = { lo: Math.min(...drop.up), hi: Math.max(...drop.up) };
    const pts = S.map((s) => profileAt(s).join(" ")), [x, y] = profileAt(drop.s), feet = (m) => fmt(Math.round(m * 3.28084 / 10) * 10);
    return `<svg viewBox="0 0 ${PW} ${PH}" width="100%" role="img" aria-label="Height of the way down, from ${feet(drop.up[0])} to ${feet(drop.up.at(-1))} feet" style="display:block;margin-top:8px">
        <path d="M${pts.join("L")}L${PW - 3} ${PH}L3 ${PH}Z" fill="${M.colors[order[drop.dest]]}" opacity=".22"/><path d="M${pts.join("L")}" fill="none" stroke="${M.colors[order[drop.dest]]}" stroke-width="1.6"/>
        <circle id="d24-dot" cx="${x}" cy="${y}" r="3.6" fill="#fff"/></svg>
      <div class="row" style="justify-content:space-between;margin:0;opacity:.72"><span>${feet(drop.up[0])} ft</span><span>${feet(drop.up.at(-1))} ft</span></div>`;
  }
  function dropPanel() {
    const k = order[drop.dest], few = drop.names.length > 7 ? [...drop.names.slice(0, 3), "…", ...drop.names.slice(-3)] : drop.names;
    const time = drop.days < 1.5 ? "about a day" : `about ${fmt(Math.round(drop.days))} days`;
    return `<h4>One drop</h4>
      <div>${few.length ? few.join(" → ") + " → " : ""}<b style="color:${M.colors[k]}">${cap(drop.reaches.length ? END[k] : "a salt flat or desert basin with no stream")}</b></div>
      ${profile()}
      ${drop.reaches.length ? `<div class="hint">${fmt(Math.round(drop.miles))} river miles, ${time} at the model's average speed${drop.land > 0.4 ? `, after ${miles(drop.land)} miles over land` : ""}.</div>` : ""}
      <div class="row" style="flex-wrap:wrap">
        <button id="d24-ride" type="button">${ctx.reducedMotion.matches ? "Show the whole way" : ride ? "Stop" : "Follow it down"}</button>
        ${k === "gsl" ? '<button id="d24-lake" type="button">See where it ends up</button>' : ""}
        <button id="d24-clear" type="button">Clear</button>
      </div>`;
  }
  world.panel = () => `${drop ? dropPanel() : `<h4>Let it rain</h4>
      <div class="hint" style="margin-top:0">Press any place in Utah to let a drop fall there.</div>
      <div class="row" style="flex-wrap:wrap"><button id="d24-rain" type="button">Rain on Utah</button><button id="d24-bear" type="button">Trace the Bear River</button><button id="d24-powell" type="button">Rivers under Lake Powell</button></div>`}
      <h4>Share of Utah's stream miles</h4>
      ${order.map((k, i) => `<button type="button" class="row d24-dest" id="d24-dest-${i}" data-i="${i}" aria-pressed="${iso === i}" style="opacity:${iso < 0 || iso === i ? 1 : 0.45}"><span class="sw" style="background:${M.colors[k]}"></span><span style="flex:1"><b>${M.names[k]}</b><br><span style="opacity:.7" id="d24-count-${i}">${tally ? `${fmt(tally.by[i])} of ${fmt(tally.n)} drops` : M.via[k]}</span></span><span class="big" style="font-size:22px;color:${M.colors[k]}">${M.share[k]}%</span></button>`).join("")}
      <div class="row"><button id="d24-flow" type="button" class="${flowOn ? "on" : ""}" aria-pressed="${flowOn}">Flow ${flowOn ? "on" : "off"}</button>${iso >= 0 ? '<button id="d24-all" type="button">All destinations</button>' : ""}</div>
      <div class="hint">Color shows where the water ends. Width shows mean annual flow. Choose a destination to show only its streams. The rain falls evenly over the state, so its count follows land area. The speed on the screen is not real. Heights are 3x.</div>
      <div class="credit">Streams: USGS and EPA NHDPlus V2. Terrain: USGS 3DEP. Lakes: USGS NHD, some through UGRC. Great Salt Lake is at 4,205 ft and Lake Powell is full.</div>`;

  // the Bear River from its first reach in Utah to Great Salt Lake
  const gsl = order.indexOf("gsl"), bearName = M.streamNames.indexOf("Bear River");
  let bear = -1;
  for (let i = 0; i < N; i++) if (NAME[i] === bearName && DEST[i] === gsl && IN[i] && (bear < 0 || PATH[i] > PATH[bear])) bear = i;
  world.bind = () => {
    const on = (id, f) => { const e = $(id); if (e) e.onclick = f; };
    on("d24-rain", () => { pour(1000); ctx.renderPanel(); });
    on("d24-bear", () => { const v = starts[bear]; fall(XY[2 * v], -XY[2 * v + 1], { reach: bear, v, t: 0, d: 0 }); ctx.flyTo(wholeWay()); });
    on("d24-powell", () => ctx.flyTo(viewOf(look(88, -292), 150, 0.72), 2.4));
    on("d24-ride", () => { if (ride) stopRide(); else { startRide(); ctx.renderPanel(); } });
    on("d24-lake", () => { const inlet = drop.end; ctx.openDay(8, (day) => day.arriveFromStream(inlet)); });
    on("d24-clear", letGo);
    for (const el of document.querySelectorAll(".d24-dest")) el.onclick = () => { const i = +el.dataset.i; iso = iso === i ? -1 : i; if (drop) letGo(); else { paint(); ctx.renderPanel(); } };
    on("d24-flow", () => { flowOn = !flowOn; ctx.renderPanel(); });
    on("d24-all", () => { iso = -1; paint(); ctx.renderPanel(); });
  };

  // ---- names ----
  const pin = (text, x, y, maxDist, prio) => world.labels.push({ text, p: new THREE.Vector3(x, height(x, -y) + 0.4, -y), maxDist, prio });
  for (const l of M.lakes) if (LAKES.includes(l.name)) pin(l.name, l.at[0], l.at[1], l.km2 > 300 ? 1000 : 420, 1);
  for (const name of RIVERS) {   // at the middle of the river's own length in Utah, or of all of it for a river outside
    const id = M.streamNames.indexOf(name), mine = [];
    for (let i = 0; i < N; i++) if (NAME[i] === id && (IN[i] || beyond[i]) && FLOW[i] > 15) mine.push(i);
    const home = mine.some((i) => IN[i]) ? mine.filter((i) => IN[i]) : mine;
    if (!home.length) continue;
    home.sort((a, b) => PATH[a] - PATH[b]);
    const r = home[home.length >> 1], v = starts[r] + (COUNT[r] >> 1);
    pin(name.replace(" River", ""), XY[2 * v], XY[2 * v + 1], IN[r] ? 520 : 2600, 2);
  }
  world.labels.push(head);
  paint();
  return world;
}
