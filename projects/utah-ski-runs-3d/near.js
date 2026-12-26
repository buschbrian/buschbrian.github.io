// Opens data/near/RESORT.bin: the edges of the runs and the trees beside them. pipeline/near.py describes the format.
const CELL = 3, STEP = 10;
const longest = lines => lines.reduce((a, b) => far(b.points) > far(a.points) ? b : a).points;
const far = points => points.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);

// runs: the runs of the resort from openRuns. Each gets `way`: { line, left, right, sure }, a point every 5 m or so along
// its longest part. sure has 1 where trees show both edges, .5 for one of them and 0 where both are assumed.
export function openNear(buffer, runs) {
  const [size, cols, count] = new Uint32Array(buffer, 0, 3), [x0, y0] = new Float32Array(buffer, 16, 2), bytes = new Uint8Array(buffer, 24);
  let k = 0;
  const ways = runs.map(run => {
    const points = longest(run.lines), long = far(points), n = Math.max(1, Math.floor(long / STEP + .5)) + 1, line = divide(points, long, 2 * n - 2);
    const both = [0, 1].map(side => Array.from({ length: n }, (_, i) => bytes[k + 2 * i + side]));
    k += 2 * n;
    // Between two stations the edge is halfway.
    const half = (list, f) => line.map((_, i) => (f(list[i >> 1]) + f(list[(i + 1) >> 1])) / 2);
    return { line, long, left: half(both[0], v => (v & 127) / 2), right: half(both[1], v => (v & 127) / 2), sure: line.map((_, i) => ((both[0][i >> 1] >> 7) + (both[1][i >> 1] >> 7)) / 2) };
  });
  if (k !== size) throw new Error(`The edges have ${size} bytes and the runs need ${k}`);
  // The trees within reach of a point list, as [x, y, height].
  const trees = (line, reach) => {
    const out = [], near = new Set(), box = 40, key = (x, y) => Math.floor(x / box) * 1e5 + Math.floor(y / box), r = Math.ceil(reach / box);
    for (const [x, y] of line) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) near.add(key(x + i * box, y + j * box));
    let at = size, cell = 0;
    for (let i = 0; i < count; i++) {
      for (let shift = 0; ; shift += 7) { const b = bytes[at++]; cell += (b & 127) * 2 ** shift; if (b < 128) break; }
      const x = x0 + cell % cols * CELL, y = y0 - Math.floor(cell / cols) * CELL, tall = bytes[at++];
      if (near.has(key(x, y))) out.push([x, y, tall]);
    }
    return out;
  };
  return { ways, trees };
}
function divide(points, long, n) {
  const out = [];
  let k = 1, gone = 0, piece = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
  for (let i = 0; i <= n; i++) {
    const at = long * i / n;
    while (gone + piece < at && k < points.length - 1) { gone += piece; k++; piece = Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]); }
    const t = piece ? Math.min(1, (at - gone) / piece) : 0, a = points[k - 1], b = points[k];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}
