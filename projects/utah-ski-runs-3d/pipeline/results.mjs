// Prints the results for the whole set, by rating and by resort.   node results.mjs CACHE
import { readFileSync } from "node:fs";
import { middle } from "./lines.mjs";

const resorts = JSON.parse(readFileSync(`${process.argv[2]}/measured.json`)), FT = 3.28084;
const runs = resorts.flatMap(r => r.runs.map(run => ({ ...run, slug: r.slug, lat0: r.lat0, lon0: r.lon0 })));
const RATINGS = ["easy", "intermediate", "advanced", "expert"], mid = (list, f, share) => middle(list.map(f), undefined, share);
const n = (value, wide = 7, digits = 1) => (value == null || Number.isNaN(value) ? "-" : value.toFixed(digits)).padStart(wide);
const show = r => `${r.slug.padEnd(16)}${String(r.name).slice(0, 30).padEnd(31)}${r.rating.slice(0, 6).padEnd(7)}${n(r.length, 6, 0)} m  pitch ${n(r.pitch, 5)} ground ${n(r.ground, 5)}  off ${n(r.off, 5)}  in30 ${n(100 * r.within30, 4, 0)}%  leaves ${r.fall?.leaves ?? "-"}  way ${r.ways[0]} ${Object.keys(r.tags).length ? JSON.stringify(r.tags) : ""}`;

console.log("\nPosted numbers, new minus posted");
for (const [key, f] of [["pitch, degrees", r => r.pitch - r.posted.pitch], ["length, m", r => r.length - r.posted.length], ["drop, m", r => r.drop - r.posted.drop]]) {
  console.log(key.padEnd(16), [0, .025, .5, .975, 1].map(s => n(mid(runs, f, s))).join(""), "  within 1:", runs.filter(r => Math.abs(f(r)) <= 1).length);
}
for (const r of runs.toSorted((a, b) => Math.abs(b.pitch - b.posted.pitch) - Math.abs(a.pitch - a.posted.pitch)).slice(0, 12)) console.log(n(r.pitch - r.posted.pitch), show(r));

const row = (label, list) => {
  const clear = list.filter(r => r.off != null), metres = clear.reduce((s, r) => s + r.length * r.clear, 0), left = list.filter(r => r.fall?.leaves != null);
  const part = key => 100 * clear.reduce((s, r) => s + r[key] * r.length * r.clear, 0) / metres;
  console.log(label.padEnd(16), n(list.length, 5, 0), n(mid(list, r => r.posted.pitch)), n(mid(list, r => r.pitch)), n(mid(list, r => r.ground)), n(mid(list, r => r.ground - r.pitch)), n(mid(list, r => r.ground100)), n(mid(list, r => r.max)),
    n(mid(list, r => r.slope)), n(mid(clear, r => r.off)), n(part("within15"), 7, 0), n(part("within30"), 7, 0), n(100 * left.length / list.length, 7, 0), n(mid(left, r => r.fall.leaves), 7, 0), n(mid(list.filter(r => r.fall?.full), r => r.fall.apart), 7, 0));
};
console.log("\n                  runs posted  pitch ground   more  gr100    max  slope    off  in15%  in30% leave%  after  apart");
row("all", runs);
for (const rating of RATINGS) row(rating, runs.filter(r => r.rating === rating));
for (const { slug } of resorts) row(slug, runs.filter(r => r.slug === slug));

console.log("\nLadder at each resort (8 runs or more): median pitch, then median ground, green to double black");
for (const { slug } of resorts) {
  const at = key => RATINGS.map(rating => { const list = runs.filter(r => r.slug === slug && r.rating === rating); return list.length < 8 ? "     -" : n(mid(list, r => r[key]), 6); }).join("");
  console.log(slug.padEnd(16), at("pitch"), " |", at("ground"), " |", at("off"));
}
console.log("\nOverlap: share of pairs where the harder rating is steeper");
for (let k = 1; k < 4; k++) {
  const [a, b] = [k - 1, k].map(i => runs.filter(r => r.rating === RATINGS[i])), won = key => 100 * a.reduce((s, p) => s + b.filter(q => q[key] > p[key]).length, 0) / a.length / b.length;
  console.log(RATINGS[k - 1], "to", RATINGS[k], ["pitch", "ground", "ground100", "max", "slope", "length"].map(key => `${key} ${won(key).toFixed(0)}%`).join("  "));
}
const listed = runs.filter(r => r.name && r.length >= 300 && r.slope >= 12);
console.log(`\n${listed.length} named runs of 300 m or more on ground of 12 degrees or more. Furthest from the fall line:`);
for (const r of listed.toSorted((a, b) => b.off - a.off).slice(0, 25)) console.log(show(r));
console.log("Closest to the fall line:");
for (const r of listed.toSorted((a, b) => a.off - b.off).slice(0, 20)) console.log(show(r));
console.log("Largest difference between the ground and the pitch of the same 100 m:");
for (const r of runs.toSorted((a, b) => (b.ground - b.pitch) - (a.ground - a.pitch)).slice(0, 15)) console.log(show(r));
console.log("Follow the fall line furthest:");
for (const r of listed.filter(r => r.fall?.leaves == null && r.fall?.full).toSorted((a, b) => b.fall.length - a.fall.length).slice(0, 12)) console.log(n(r.fall.length, 6, 0), show(r));

console.log("\nPossible data errors");
const ways = runs.flatMap(r => r.uphill.map(() => r));
console.log(ways.length, "ways of", runs.reduce((s, r) => s + r.ways.length, 0), "drawn uphill, in", new Set(ways).size, "runs");
for (const r of [...new Set(ways)].toSorted((a, b) => b.drop - a.drop).slice(0, 12)) console.log(show(r), "uphill", r.uphill.join(" "));
console.log("Climbs more than 15 m on the way down:", runs.filter(r => r.up > 15).length);
for (const r of runs.toSorted((a, b) => b.up - a.up).slice(0, 12)) console.log(n(r.up), show(r));
console.log("Steepest place over 55 degrees:", runs.filter(r => r.max > 55).length, " the steepest 100 m goes up:", runs.filter(r => r.pitchUp).length);
for (const r of runs.toSorted((a, b) => b.max - a.max).slice(0, 15)) console.log(n(r.max), show(r));
