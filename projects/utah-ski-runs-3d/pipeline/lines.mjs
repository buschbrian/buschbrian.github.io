// Helpers for the mapped lines, shared by scale.mjs and measure.mjs.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { sample } from "../slope.js";

export const RAD = Math.PI / 180;
export const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lengthOf = line => line.reduce((sum, p, i) => sum + (i ? apart(p, line[i - 1]) : 0), 0);

export function openGrid(cache, slug) {
  const { cols, rows, cell, x0, y0 } = JSON.parse(readFileSync(`${cache}/grids/${slug}.json`)), bytes = readFileSync(`${cache}/grids/${slug}.f32`);
  return { z: new Float32Array(bytes.buffer, bytes.byteOffset, cols * rows), cols, rows, cell, x0, y0 };
}

// n + 1 points at equal distances along a line.
export function divide(line, n) {
  const total = lengthOf(line), out = [];
  let k = 1, before = 0, piece = apart(line[0], line[1]);
  for (let i = 0; i <= n; i++) {
    const at = total * i / n;
    while (before + piece < at && k < line.length - 1) { before += piece; k++; piece = apart(line[k - 1], line[k]); }
    const t = piece ? Math.min(1, (at - before) / piece) : 0, a = line[k - 1], b = line[k];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}
// The spacing of the posted measurement: 10 m or a little more, and at least three points.
export const posted = line => divide(line, Math.max(Math.floor(lengthOf(line) / 10), 2));

// Each part turned so that it ends lower than it starts.
export const downward = (grid, line) => sample(grid, ...line[0]) >= sample(grid, ...line.at(-1)) ? line : line.toReversed();

// The longest way down through the parts of a run, where a part can start within 30 m of the end of another.
export function longest(grid, parts) {
  const drop = parts.map(line => sample(grid, ...line[0]));
  const from = (i, used) => {
    const next = parts.flatMap((line, j) => !used.includes(j) && drop[j] < drop[i] && apart(parts[i].at(-1), line[0]) < 30 ? [from(j, [...used, j])] : []);
    const best = next.sort((a, b) => b.long - a.long)[0];
    return { long: lengthOf(parts[i]) + (best?.long ?? 0), line: [...parts[i], ...(best?.line ?? [])] };
  };
  return parts.map((_, i) => from(i, [i])).sort((a, b) => b.long - a.long)[0].line;
}

// The middle value of a list where each value has a weight.
export function middle(values, weights = values.map(() => 1), share = .5) {
  const order = values.map((_, i) => i).filter(i => !Number.isNaN(values[i])).sort((a, b) => values[a] - values[b]);
  const total = order.reduce((sum, i) => sum + weights[i], 0);
  let sum = 0;
  for (const i of order) if ((sum += weights[i]) >= total * share) return values[i];
  return NaN;
}

// Runs a script once for each resort, a few at a time, and gives back what each one prints as JSON.
export async function eachResort(url, cache, slugs) {
  const out = [], queue = slugs.map((slug, i) => [slug, i]);
  const work = async () => {
    for (let job; (job = queue.shift());) {
      out[job[1]] = await new Promise((done, fail) => execFile(process.execPath, [fileURLToPath(url), cache, job[0]], { maxBuffer: 2 ** 28 },
        (error, text) => error ? fail(error) : done(JSON.parse(text))));
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, availableParallelism()) }, work));
  return out;
}
