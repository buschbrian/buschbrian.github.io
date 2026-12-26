// Which way the ground pulls on every run.   node pull.mjs CACHE
// Run near.py first. Writes data/pull.json: { columns, runs }, with one row for each run in the order of runs.json.
// codes has one digit into CODES of pull.js for every 10 m or so. Shares are percent of the length of the longest part. stay, right and left count the balls. Bare ground, averaged over 10 m.
import { readFileSync, writeFileSync } from "node:fs";
import { openNear } from "../near.js";
import { KINDS, balls, codes, shape, strip, surface } from "../pull.js";
import { openRuns } from "../runs.js";
import { smooth } from "../slope.js";
import { eachResort, openGrid } from "./lines.mjs";

const [cache, only] = process.argv.slice(2), data = new URL("../data/", import.meta.url), buffer = file => { const b = readFileSync(new URL(file, data)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const resorts = openRuns(JSON.parse(readFileSync(new URL("runs.json", data))), buffer("runs.bin"));
if (only) {
  const { runs } = resorts.find(r => r.slug === only), grid = smooth(openGrid(cache, only), 10), { ways } = openNear(buffer(`near/${only}.bin`), runs);
  console.log(JSON.stringify(ways.map(way => {
    const stations = strip(way), rows = surface(grid, stations), s = shape(rows), all = balls(grid, stations), count = out => all.filter(b => b.out === out).length;
    return [KINDS.indexOf(s.kind), s.side, ...KINDS.map(k => Math.round(100 * s.share[k])), Math.round(s.center), Math.round(s.left), Math.round(s.right), count(0), count(1), count(-1), Math.round(100 * way.sure.reduce((a, b) => a + b, 0) / way.sure.length), codes(rows).filter((_, i) => i % 2 === 0).join("")];
  })));
} else {
  const rows = (await eachResort(import.meta.url, cache, resorts.map(r => r.slug))).flat();
  writeFileSync(new URL("pull.json", data), JSON.stringify({ columns: ["kind", "side", ...KINDS, "center", "left", "right", "stay", "offRight", "offLeft", "sure", "codes"], kinds: KINDS, runs: rows }));
  console.log(rows.length, "runs", KINDS.map((k, i) => `${k} ${rows.filter(r => r[0] === i).length}`).join(", "));
}
