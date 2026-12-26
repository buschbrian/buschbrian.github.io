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
// What the ground does across the run at one row, from the middle and near both edges. The limits are a choice: a fall line
// that points 20 degrees or more away from the run is sideways, unless the ground tilts by less than 4 degrees. Edges that
// lean in or fall away by 5 degrees make a trough or a ridge, if they do so by more than the middle tilts.
export const KINDS = ["straight", "sideways", "trough", "ridge"];
export function kindOf(row) {
  const { tilt, pitch } = row[ACROSS / 2], side = Math.abs(tilt), off = Math.atan2(Math.tan(side / DEG), Math.tan(Math.max(0, pitch) / DEG)) * DEG;
  const gather = (row[1].tilt - row[ACROSS - 1].tilt) / 2;
  if (off >= 20 && side >= 4 && side >= Math.abs(gather)) return "sideways";
  return gather >= 5 ? "trough" : gather <= -5 ? "ridge" : "straight";
}
// The kind at each station for a map or a chart, with single odd rows smoothed away: a number into CODES.
export const CODES = ["straight", "left", "right", "trough", "ridge"];
export function codes(rows) {
  const raw = rows.map(row => { const kind = kindOf(row); return CODES.indexOf(kind === "sideways" ? row[ACROSS / 2].tilt < 0 ? "left" : "right" : kind); });
  return raw.map((own, i) => {
    const count = CODES.map(() => 0);
    for (const c of raw.slice(Math.max(0, i - 4), i + 5)) count[c]++;
    return count[own] === Math.max(...count) ? own : count.indexOf(Math.max(...count));
  });
}
// The whole run: the kind that covers most of it, the share of each kind, and typical tilts in the middle and near each
// edge, over the rows of that kind. side: 1 when the sideways part is mostly to the right, -1 to the left.
export function shape(rows) {
  const middle = list => list.toSorted((a, b) => a - b)[list.length >> 1], kinds = rows.map(kindOf);
  const share = Object.fromEntries(KINDS.map(k => [k, kinds.filter(v => v === k).length / rows.length])), kind = KINDS.reduce((a, b) => share[b] > share[a] ? b : a);
  const at = j => rows.filter((_, i) => kinds[i] === kind).map(row => row[j].tilt), across = rows.filter((_, i) => kinds[i] === "sideways").map(row => row[ACROSS / 2].tilt);
  return { kind, share, center: middle(at(ACROSS / 2).map(Math.abs)), left: middle(at(1)), right: middle(at(ACROSS - 1)), side: Math.sign(across.reduce((sum, t) => sum + Math.sign(t), 0)) };
}
// Rows of balls all the way down the run, 30 m apart or a little more on a long one. Each takes the steepest way for `far` metres. out: 1 when it left to the
// right, -1 to the left, 0 when it stayed. A ball that reaches the foot of the run counts as one that stayed.
export function balls(grid, stations, { far = 100, step = 4 } = {}) {
  const long = stations.at(-1).at, every = Math.max(30, long / 50), all = [];
  for (let from = every / 2; from < long - far / 3; from += every) {
    const i = stations.findIndex(s => s.at >= from), s = stations[i];
    for (const [j, share] of [-.75, -.4, 0, .4, .75].entries()) {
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
      if (path.length > 1) all.push({ id: i * 5 + j, row: i, path, track, out, after });
    }
  }
  return all;
}
