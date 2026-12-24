// Simulates one sheet of paper as it opens and lies down, and writes every frame to paper.bin.
//   node scripts/map-challenge-explorer/fold_paper.mjs [OUT]
// The creases are Koryo Miura's map fold. The panels are stiff, the creases are springs that let go one after another from
// one corner, and the sheet has weight, air under it and a table to land on. The page only plays the result, so the paper
// can run backward, stop or follow a finger.
// Units: the sheet is 0.8 wide and 1 tall. x = right, y = up, z = toward the viewer. The table is y = 0.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const N = 6, M = 7, CELLS = 8, COLS = N * CELLS + 1, ROWS = M * CELLS + 1;
const WIDE = 0.8, w = WIDE / N, h = 1 / M, LEAN = w * 0.3;
const FPS = 60, SECONDS = 3.6, KEEP = 2, SUBSTEPS = 16, ROUNDS = 7;
const REST = 0.24;                       // how far open a folded map stands on the table
export const READ = 0.46;                // the share of the time at which it is open and upright

const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (v, a, b) => { const u = clamp((v - a) / (b - a)); return u * u * u * (u * (u * 6 - 15) + 10); };
const zigzag = (x) => { const i = Math.floor(x / w + 1e-9), u = x / w - i; return i % 2 ? 1 - u : u; };

// ---- the flat sheet: grid lines run along the creases, and straighten toward the top and bottom edges ----
const count = COLS * ROWS, flat = new Float64Array(count * 2), at = (c, r) => r * COLS + c;
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  const x = c / CELLS * w, y = r / CELLS * h, edge = Math.min(1, Math.min(y, 1 - y) / (h / 2));
  flat[2 * at(c, r)] = x;
  flat[2 * at(c, r) + 1] = y + LEAN * (zigzag(x) - 0.5) * edge;
}
const creaseCol = (c) => c % CELLS === 0 && c > 0 && c < COLS - 1, creaseRow = (r) => r % CELLS === CELLS / 2;

// The rigid fold (Schenk and Guest, 2013, equations 1 to 4), for a point of the flat sheet and how far open it is.
function rigid(x, y, open, out) {
  const i = Math.min(N - 1, Math.floor(x / w + 1e-9)), z = i % 2 ? 1 - (x / w - i) : x / w - i;
  const rows = (y - LEAN * (z - 0.5)) / h - 0.5, j = Math.max(-1, Math.min(M - 1, Math.floor(rows + 1e-9))), v = rows - j;
  const edge = Math.hypot(w, LEAN), t = w / LEAN, sinG = w / edge, a = (1 - open) * 1.5, c = Math.cos(a), q = Math.sqrt(1 + c * c * t * t);
  const S = edge * c * t / q, V = edge / q, L = h * Math.sqrt(1 - (Math.sin(a) * sinG) ** 2), H = h * Math.sin(a) * sinG;
  out[0] = (x / w - N / 2) * S;
  out[1] = -((rows + 0.5 - M / 2) * L + (z - 0.5) * V);
  out[2] = ((j + 1) % 2 ? v : 1 - v) * H - H / 2;
  return out;
}

// ---- constraints: every one is a distance ----
const pairs = [];   // a, b, length, compliance, crease (0 or 1)
const add = (a, b, soft, crease = 0) => pairs.push([a, b, Math.hypot(flat[2 * a] - flat[2 * b], flat[2 * a + 1] - flat[2 * b + 1]), soft, crease]);
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  if (c + 1 < COLS) add(at(c, r), at(c + 1, r), 0);
  if (r + 1 < ROWS) add(at(c, r), at(c, r + 1), 0);
  if (c + 1 < COLS && r + 1 < ROWS) { add(at(c, r), at(c + 1, r + 1), 0); add(at(c + 1, r), at(c, r + 1), 0); }
  // the panels resist bending over one and three cells; the creases carry the angle of the fold
  for (const k of [1, 3]) {
    const across = [c - k, c + k], down = [r - k, r + k], clear = (from, to, test) => { for (let i = from + 1; i < to; i++) if (test(i)) return false; return true; };
    if (across[0] >= 0 && across[1] < COLS) {
      if (creaseCol(c)) add(at(across[0], r), at(across[1], r), 2e-7, 1);
      else if (clear(across[0], across[1], creaseCol)) add(at(across[0], r), at(across[1], r), 4e-8);
    }
    if (down[0] >= 0 && down[1] < ROWS) {
      if (creaseRow(r)) add(at(c, down[0]), at(c, down[1]), 2e-7, 1);
      else if (clear(down[0], down[1], creaseRow)) add(at(c, down[0]), at(c, down[1]), 4e-8);
    }
  }
}

// ---- the hands: where the sheet is held at each moment ----
const REACH = 0.98;                                      // creases keep a memory of the fold
const openAt = (t) => REST + (0.93 - REST) * ease(t, 0.02, 0.44) + (REACH - 0.93) * ease(t, 0.5, 0.85);
const tiltAt = (t) => Math.PI / 2 * (1 - ease(t, 0.47, 0.74)) - 0.10 * ease(t, 0.02, 0.3) * (1 - ease(t, 0.47, 0.7));   // it leans back a little when read
const riseAt = (t) => 0.05 * ease(t, 0.03, 0.3) * (1 - ease(t, 0.5, 0.72));
const p = [0, 0, 0], corner = [0, 0, 0];
const high = (open) => { let low = 1e9; for (const i of [at(0, ROWS - 1), at(CELLS, ROWS - 1), at(0, ROWS - 1 - CELLS / 2), at(CELLS, ROWS - 1 - CELLS / 2)]) low = Math.min(low, rigid(flat[2 * i], flat[2 * i + 1], open, corner)[1]); return -low; };
function hold(i, t, out) {
  // the fold reaches the far corner a moment after the near one
  const far = (flat[2 * i] / WIDE + 1 - flat[2 * i + 1]) / 2, open = openAt(t), late = openAt(Math.max(0, t - 0.11 * far));
  rigid(flat[2 * i], flat[2 * i + 1], open * 0.25 + late * 0.75, p);
  const a = tiltAt(t), foot = high(open), upright = Math.sin(a), y = p[1] + foot * upright;
  // it turns about its foot while upright, and ends with its middle at the origin
  out[0] = p[0];
  out[1] = y * Math.sin(a) + p[2] * Math.cos(a) + riseAt(t);
  out[2] = p[2] * Math.sin(a) - y * Math.cos(a);
  return out;
}

// ---- run ----
const x = new Float64Array(count * 3), v = new Float64Array(count * 3), old = new Float64Array(count * 3), goal = [0, 0, 0];
for (let i = 0; i < count; i++) { hold(i, 0, goal); x.set(goal, i * 3); }
const frames = Math.round(FPS * SECONDS), dt = 1 / FPS / SUBSTEPS, kept = [];
const length = new Float64Array(pairs.length), A = [0, 0, 0], B = [0, 0, 0];
const store = () => kept.push(Float32Array.from(x));
store();
let worst = 0;
for (let f = 1; f <= frames; f++) {
  const t1 = f / frames;
  pairs.forEach(([a, b, rest, , crease], k) => {
    if (!crease) { length[k] = rest; return; }
    const far = (flat[2 * a] / WIDE + 1 - flat[2 * a + 1]) / 2, open = openAt(Math.max(0, t1 - 0.11 * far));
    rigid(flat[2 * a], flat[2 * a + 1], open, A); rigid(flat[2 * b], flat[2 * b + 1], open, B);
    length[k] = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
  });
  // held firmly, then let go so that it falls the last of the way, then pressed flat
  const loose = ease(t1, 0.5, 0.62) * (1 - ease(t1, 0.82, 0.98)), grip = 1 - 0.955 * loose;
  for (let s = 0; s < SUBSTEPS; s++) {
    const t = (f - 1 + (s + 1) / SUBSTEPS) / frames;
    old.set(x);
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      v[k + 1] -= 2.4 * dt * loose;
      // air: a sheet resists being pushed face first, more where it is open
      const drag = Math.exp(-(2.2 + 5 * loose) * dt);
      for (let e = 0; e < 3; e++) { v[k + e] *= e === 1 ? drag : Math.exp(-3 * dt); x[k + e] += v[k + e] * dt; }
    }
    for (let i = 0; i < count; i++) {
      hold(i, t, goal);
      const c = i % COLS, r = (i / COLS) | 0, middle = 1 - Math.max(Math.abs(c / (COLS - 1) - 0.5), Math.abs(r / (ROWS - 1) - 0.5)) * 2;
      const pull = (0.02 + 0.10 * middle) * grip + 0.25 * ease(t, 0.93, 1);   // held in the middle, so the edges trail
      for (let e = 0; e < 3; e++) x[i * 3 + e] += (goal[e] - x[i * 3 + e]) * pull;
    }
    for (let n = 0; n < ROUNDS; n++) {
      for (let m = 0; m < pairs.length; m++) {
        const k = n % 2 ? pairs.length - 1 - m : m, q = pairs[k], a = q[0] * 3, b = q[1] * 3;
        const dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const g = (d - length[k]) / d / (2 + q[3] / (dt * dt));
        x[a] -= dx * g; x[a + 1] -= dy * g; x[a + 2] -= dz * g; x[b] += dx * g; x[b + 1] += dy * g; x[b + 2] += dz * g;
      }
      for (let i = 0; i < count; i++) if (x[i * 3 + 1] < 0) {
        x[i * 3 + 1] = 0;
        x[i * 3] += (old[i * 3] - x[i * 3]) * 0.3; x[i * 3 + 2] += (old[i * 3 + 2] - x[i * 3 + 2]) * 0.3;
      }
    }
    for (let k = 0; k < x.length; k++) v[k] = (x[k] - old[k]) / dt;
  }
  for (const [a, b, rest, soft, crease] of pairs) if (!soft && !crease) worst = Math.max(worst, Math.abs(Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]) / rest - 1));
  if (f % KEEP === 0) store();
}

// ---- pack: 16-bit steps between frames, low and high bytes apart, which gzip shrinks best ----
const SCALE = 20000, values = kept.length * count * 3, packed = new Uint8Array(values * 2);
let last = new Int32Array(count * 3), k = 0;
for (const frame of kept) {
  const next = Int32Array.from(frame, (value) => Math.round(value * SCALE));
  for (let e = 0; e < 3; e++) for (let i = 0; i < count; i++) {
    const d = next[i * 3 + e] - last[i * 3 + e], u = d < 0 ? -2 * d - 1 : 2 * d;
    packed[k] = u & 255; packed[values + k++] = u >> 8;
    if (u > 65535) throw new Error("step too large");
  }
  last = next;
}
const head = new Uint32Array([COLS, ROWS, kept.length, SCALE]);
const out = gzipSync(Buffer.concat([Buffer.from(head.buffer), packed]), { level: 9 });
writeFileSync(process.argv[2] ?? new URL("../../projects/30-day-map-challenge-explorer/assets/paper.bin", import.meta.url), out);
const end = kept.at(-1), tall = Math.max(...Array.from({ length: count }, (_, i) => end[i * 3 + 1]));
console.log({ frames: kept.length, points: count, constraints: pairs.length, bytes: out.length, worstStretch: +worst.toFixed(4), endHeight: +tall.toFixed(4) });
