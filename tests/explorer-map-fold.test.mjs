import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const COLS = 49, ROWS = 57, POINTS = COLS * ROWS;
const file = gunzipSync(await readFile(new URL("../projects/30-day-map-challenge-explorer/assets/paper.bin", import.meta.url)));
const [cols, rows, count, scale] = [0, 4, 8, 12].map(at => file.readUInt32LE(at));
const bytes = file.subarray(16), half = bytes.length / 2, frames = [], last = new Int32Array(POINTS * 3);
for (let f = 0, k = 0; f < count; f++) {
  for (let e = 0; e < 3; e++) for (let i = 0; i < POINTS; i++, k++) {
    const u = bytes[k] | bytes[half + k] << 8;
    last[i * 3 + e] += u & 1 ? -(u + 1) / 2 : u / 2;
  }
  frames.push(Float64Array.from(last, v => v / scale));
}
const spread = (frame, e) => { let low = Infinity, high = -Infinity; for (let i = e; i < frame.length; i += 3) { low = Math.min(low, frame[i]); high = Math.max(high, frame[i]); } return high - low; };

test("the paper file has the grid and the frames the page expects", () => {
  assert.deepEqual([cols, rows], [COLS, ROWS]);
  assert.equal(bytes.length, count * POINTS * 3 * 2);
});

test("the sheet starts folded and ends flat, at its full size", () => {
  const first = frames[0], end = frames.at(-1);
  assert.ok(spread(first, 1) < 0.7, `folded: ${spread(first, 1)} tall`);
  assert.ok(spread(end, 1) < 0.02, `flat: ${spread(end, 1)} thick`);
  assert.ok(Math.abs(spread(end, 0) - 0.8) < 0.01 && Math.abs(spread(end, 2) - 1) < 0.01, `${spread(end, 0)} by ${spread(end, 2)}`);
});

test("the paper does not stretch while it opens", () => {
  const length = (f, a, b) => Math.hypot(f[3 * a] - f[3 * b], f[3 * a + 1] - f[3 * b + 1], f[3 * a + 2] - f[3 * b + 2]);
  const flat = frames.at(-1);
  let worst = 0;
  for (const f of frames) for (let r = 0; r < ROWS; r += 4) for (let c = 0; c + 8 < COLS; c += 8) {
    const a = r * COLS + c, b = a + 1;
    worst = Math.max(worst, Math.abs(length(f, a, b) / length(flat, a, b) - 1));
  }
  assert.ok(worst < 0.1, `${(worst * 100).toFixed(1)}%`);
});
