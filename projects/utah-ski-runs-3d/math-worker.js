import { hachures } from "./hachures.js";
import { balls, strip, surface } from "./pull.js";
import { compare, fallLine, smooth } from "./slope.js";
import { snowSurface } from "./snow.js";
import { pack } from "./strips.js";

// The slow sums, away from the page's own thread: snow, smoothing, strokes and fall lines.
const SCALE = 10; // the pipeline measured with the same smoothing, in meters
let land, bare, near, gap, run, one;
const covered = (grid, plain, depth) => depth > 0 ? smooth(snowSurface(grid, depth), SCALE) : plain;
const away = ([x, y], points) => { let best = Infinity; for (const [a, b] of points) best = Math.min(best, (a - x) ** 2 + (b - y) ** 2); return Math.sqrt(best); };

const JOBS = {
  // The strokes are drawn near the runs only, so mark the squares within 240 m of one.
  land({ grid, spots, sparse }) {
    land = grid;
    bare = smooth(land, SCALE);
    const cell = 60, across = Math.ceil(land.cols * land.cell / cell) + 1, down = Math.ceil(land.rows * land.cell / cell) + 1, marks = new Uint8Array(across * down);
    let count = 0;
    for (let i = 0; i < spots.length; i += 2) {
      const c = Math.floor((spots[i] - land.x0) / cell), r = Math.floor((land.y0 - spots[i + 1]) / cell);
      for (let y = Math.max(0, r - 4); y <= Math.min(down - 1, r + 4); y++) for (let x = Math.max(0, c - 4); x <= Math.min(across - 1, c + 4); x++) if (!marks[y * across + x]) { marks[y * across + x] = 1; count++; }
    }
    near = (x, y) => marks[Math.floor((land.y0 - y) / cell) * across + Math.floor((x - land.x0) / cell)] === 1;
    gap = Math.min(46, Math.max(24, Math.sqrt(count * cell * cell / 9000))) * (sparse ? 1.4 : 1);
    return [{ bare: bare.z.slice() }];
  },
  comb({ depth }) {
    const soft = covered(land, bare, depth), blue = [.16, .27, .5];
    const strokes = pack(hachures(soft, gap, near).map(s => ({ points: s.points, thick: s.thick, look: i => [...blue, s.shift + i * s.step] })));
    return [{ strokes, soft: soft.z.slice() }];
  },
  run({ grid, path, points, foot, length }) {
    run = { grid, bare: smooth(grid, SCALE), path, points, foot, length };
    return [{}];
  },
  // One run, its edges and the ground around it.
  one({ grid, edges }) {
    one = { grid, bare: smooth(grid, SCALE), stations: strip(edges) };
    return [{ stations: one.stations }];
  },
  pull({ depth }) {
    const over = covered(one.grid, one.bare, depth);
    return [{ soft: over.z.slice(), rows: surface(over, one.stations), balls: balls(over, one.stations) }];
  },
  // The fall line starts at the top of the run and goes on until it is as low as the run's foot or as long as the run.
  weigh({ depth }) {
    const { grid, path, points, foot, length } = run, over = covered(grid, run.bare, depth);
    const trace = g => { const all = fallLine(g, path[0][0], path[0][1], { step: 5, length }), end = all.findIndex(p => p[2] < foot - 5); return end > 0 ? all.slice(0, end) : all; };
    const fall = trace(over), plain = depth > 0 ? trace(run.bare) : null, gaps = fall.map(p => away(p, points)), leave = gaps.findIndex(g => g > 30);
    return [{ depth, fall, plain, leave: leave < 0 ? null : leave * 5, far: Math.max(0, ...gaps), moved: plain && Math.max(0, ...fall.map(p => away(p, plain))), here: compare(over, path) }];
  }
};
onmessage = ({ data: { id, job, ...rest } }) => {
  try {
    const [result] = JOBS[job](rest), moved = [];
    for (const v of [...Object.values(result), ...Object.values(result.strokes || {})]) if (ArrayBuffer.isView(v)) moved.push(v.buffer);
    postMessage({ id, result }, moved);
  } catch (error) {
    postMessage({ id, error: String(error) });
  }
};
