// Tests how much to smooth the ground before a slope is read from it.   node scale.mjs CACHE
import { readFileSync } from "node:fs";
import { compare, sample, smooth } from "../slope.js";
import { RAD, apart, downward, eachResort, lengthOf, middle, openGrid, posted } from "./lines.mjs";

const [cache, only] = process.argv.slice(2), RADII = [0, 5, 10, 20, 40], FLAT = 5;
const resorts = JSON.parse(readFileSync(`${cache}/matched.json`));

if (only) {
  const raw = openGrid(cache, only), lines = resorts.find(r => r.slug === only).runs.flatMap(run => run.parts.map(part => posted(downward(raw, part))));
  // The same line moved 5 m to one side, about as far as a careful mapper can be wrong.
  const moved = lines.map(line => line.map((p, i) => {
    const a = line[Math.max(i - 1, 0)], b = line[Math.min(i + 1, line.length - 1)], d = apart(a, b);
    return [p[0] - (b[1] - a[1]) / d * 5, p[1] + (b[0] - a[0]) / d * 5];
  }));
  console.log(JSON.stringify(RADII.map(radius => {
    const grid = smooth(raw, radius), rows = [];
    lines.forEach((line, k) => {
      const here = compare(grid, line), there = compare(grid, moved[k]), step = lengthOf(line) / (line.length - 1);
      const drop = i => i + 10 < line.length ? Math.atan((sample(raw, ...line[i]) - sample(raw, ...line[i + 10])) / (10 * step)) / RAD : NaN;
      here.forEach((p, i) => {
        // The pitch over the next 100 m, from the slope and the off angle, against the one from the heights alone.
        const window = here.slice(i, i + 11), mean = window.reduce((sum, q, j) => sum + Math.tan(q.pitch * RAD) * (j % 10 ? 1 : .5), 0) / 10;
        rows.push([step, p.slope, p.off, there[i].slope, there[i].off, Math.atan(mean) / RAD - drop(i)]);
      });
    });
    return rows;
  })));
} else {
  const all = await eachResort(import.meta.url, cache, resorts.map(r => r.slug)), f = v => v.toFixed(1).padStart(8);
  console.log("radius   slope     off  within15 within30  flat %  moved: slope  off  | 100 m pitch: median  95th");
  RADII.forEach((radius, k) => {
    const rows = all.flatMap(r => r[k]), steep = rows.filter(r => r[1] >= FLAT), w = steep.map(r => r[0]), sum = list => list.reduce((s, r) => s + r[0], 0);
    const share = limit => 100 * sum(steep.filter(r => r[2] <= limit)) / sum(steep), check = rows.map(r => Math.abs(r[5]));
    console.log([String(radius).padStart(4), f(middle(rows.map(r => r[1]), rows.map(r => r[0]))), f(middle(steep.map(r => r[2]), w)), f(share(15)), f(share(30)),
      f(100 - 100 * sum(steep) / sum(rows)), f(middle(steep.map(r => Math.abs(r[3] - r[1])), w)), f(middle(steep.map(r => Math.abs(r[4] - r[2])), w)), f(middle(check)), f(middle(check, undefined, .95))].join(" "));
  });
}
