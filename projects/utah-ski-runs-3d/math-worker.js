import { balls, codes, shape, strip, surface } from "./pull.js";
import { smooth } from "./slope.js";
import { snowSurface } from "./snow.js";

// The slow sums, away from the page's own thread. The pipeline smooths the ground over the same 10 m.
let one;
const read = grid => { const rows = surface(grid, one.stations); return { rows, shape: shape(rows), codes: codes(rows), balls: balls(grid, one.stations) }; };
const JOBS = {
  // One run, its edges and the ground around it.
  one({ grid, way }) {
    one = { grid, stations: strip(way) };
    return { stations: one.stations, ...read(smooth(grid, 10)) };
  },
  snow: ({ depth }) => read(smooth(snowSurface(one.grid, depth), 10))
};
onmessage = ({ data: { id, job, ...rest } }) => {
  try { postMessage({ id, result: JOBS[job](rest) }); } catch (error) { postMessage({ id, error: String(error) }); }
};
