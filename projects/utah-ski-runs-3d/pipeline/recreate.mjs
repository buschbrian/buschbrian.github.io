// Off angles along pairs of lines, for recreate.py.   node recreate.mjs CACHE < pairs.json > angles.json
// Each pair is the same stretch of a run as mapped and as traced from lidar. The ground is averaged over 10 m, as in measure.mjs.
import { readFileSync } from "node:fs";
import { compare, smooth } from "../slope.js";
import { divide, lengthOf, middle, openGrid } from "./lines.mjs";

const cache = process.argv[2], pairs = JSON.parse(readFileSync(0));
const angle = (ground, line) => {
  const points = compare(ground, divide(line, Math.max(Math.round(lengthOf(line) / 10), 2))).filter(p => p.slope >= 5);
  return points.length ? points.map(p => p.off) : [];
};
const out = {};
for (const [slug, runs] of Object.entries(pairs)) {
  const ground = smooth(openGrid(cache, slug), 10);
  for (const [run, spans] of Object.entries(runs)) {
    const both = [0, 1].map(k => middle(spans.flatMap(span => angle(ground, span[k]))));
    if (!both.some(Number.isNaN)) out[run] = both;
  }
}
process.stdout.write(JSON.stringify(out));
