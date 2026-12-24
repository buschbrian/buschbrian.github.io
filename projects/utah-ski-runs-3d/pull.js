// Which way the ground pulls a skier on one run, and where balls go that start all the way down it.
import { downhill, fallLine } from "./slope.js";

const DEG = 180 / Math.PI, ACROSS = 8;

// line: a point every few metres from the top. left and right: metres to each edge, as a skier going down sees them.
export function strip({ line, left, right }) {
  let gone = 0;
  return line.map(([x, y], i) => {
    const a = line[Math.max(i - 2, 0)], b = line[Math.min(i + 2, line.length - 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (i) gone += Math.hypot(x - line[i - 1][0], y - line[i - 1][1]);
    return { x, y, at: gone, wx: (b[0] - a[0]) / d, wy: (b[1] - a[1]) / d, left: left[i], right: right[i] };
  });
}
// Metres along the run and to the skier's right of its middle.
export function place(stations, x, y, near = 0, reach = Infinity) {
  let best = Infinity, k = 0;
  for (let i = Math.max(0, near - reach); i < Math.min(stations.length, near + reach); i++) { const s = stations[i], d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < best) { best = d; k = i; } }
  const s = stations[k], dx = x - s.x, dy = y - s.y;
  return { k, at: s.at + dx * s.wx + dy * s.wy, side: dx * s.wy - dy * s.wx, left: s.left, right: s.right };
}
// Tilt: how steeply the ground falls to the skier's right, in degrees. Negative is to the left. pitch: down the run.
export function lean(grid, s, x, y) {
  const { slope, dx, dy } = downhill(grid, x, y), rise = Math.tan(slope / DEG);
  return { slope, tilt: Math.atan(rise * (dx * s.wy - dy * s.wx)) * DEG, pitch: Math.atan(rise * (dx * s.wx + dy * s.wy)) * DEG };
}
// The surface of the run as rows of points from the left edge to the right one.
export function surface(grid, stations) {
  const rows = stations.map(s => Array.from({ length: ACROSS + 1 }, (_, j) => {
    const side = -s.left + (s.left + s.right) * j / ACROSS, x = s.x + s.wy * side, y = s.y - s.wx * side;
    return { x, y, ...lean(grid, s, x, y) };
  }));
  return rows;
}
// What the run is like from side to side. Each number is a typical tilt in degrees: of the middle, and of a strip near
// each edge. gather: the edges lean in (more than 0) or fall away (less than 0).
export function shape(rows) {
  const middle = list => list.toSorted((a, b) => a - b)[list.length >> 1], at = j => rows.map(row => row[j].tilt);
  const center = middle(at(ACROSS / 2)), left = middle(at(1)), right = middle(at(ACROSS - 1)), gather = middle(rows.map(row => (row[1].tilt - row[ACROSS - 1].tilt) / 2));
  const same = at(ACROSS / 2).filter(t => Math.sign(t) === Math.sign(center) && Math.abs(t) >= 5).length / rows.length;
  return { center, left, right, gather, kind: same > .7 && Math.abs(center) >= 8 ? "sideways" : gather >= 4 ? "trough" : gather <= -4 ? "ridge" : "straight" };
}
// Rows of balls all the way down the run. Each takes the steepest way for `far` metres. out: 1 when it left to the
// right, -1 to the left, 0 when it stayed. A ball that reaches the foot of the run counts as one that stayed.
export function balls(grid, stations, { every = 30, far = 100, step = 4 } = {}) {
  const long = stations.at(-1).at, all = [];
  for (let from = every / 2; from < long - far / 3; from += every) {
    const i = stations.findIndex(s => s.at >= from), s = stations[i];
    for (const share of [-.75, -.4, 0, .4, .75]) {
      const side = share < 0 ? share * s.left : share * s.right, path = fallLine(grid, s.x + s.wy * side, s.y - s.wx * side, { step, length: far, flat: .5 });
      const track = [];
      let out = 0, after = null, near = i;
      for (let k = 0; k < path.length; k++) {
        const p = place(stations, path[k][0], path[k][1], near, 12);
        near = p.k;
        track.push([p.at, p.side]);
        if (p.at >= long) { path.length = k + 1; break; }
        if (!out && (p.side > p.right || p.side < -p.left)) { out = p.side > 0 ? 1 : -1; after = k * step; }
      }
      if (path.length > 1) all.push({ row: i, path, track, out, after });
    }
  }
  return all;
}
