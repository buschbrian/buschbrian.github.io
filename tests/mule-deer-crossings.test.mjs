import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const model = JSON.parse(read("projects/mule-deer-migration/data/crossings.json"));
const scene = JSON.parse(read("projects/mule-deer-migration/data/scene.json"));
const record = read("docs/mule-deer-crossings-2026-12-23.md");
const percent = value => `${Math.round(value * 100)}%`;

test("The crossing model uses every tracked crossing in the scene", () => {
  const deer = new Set(scene.hits.map(hit => scene.routes[hit[3]].d)).size;
  assert.equal(model.crossings, scene.hits.length);
  assert.equal(model.deer, deer);
  const total = model.profile.deer.reduce((sum, value) => sum + value, 0) * model.profile.step;
  assert.ok(Math.abs(total - deer) < 0.5, `${total} deer`);
});

test("The crossings and deer near each site match the scene", () => {
  for (const site of model.sites) {
    const near = scene.hits.filter(hit => Math.abs(hit[1] - site.mile) <= 0.5);
    assert.equal(site.crossings.reduce((sum, value) => sum + value, 0), near.length);
    assert.equal(site.deer, new Set(near.map(hit => scene.routes[hit[3]].d)).size);
  }
});

test("The record gives the same results as the model", () => {
  for (const { mile, adds, picked, first, deer, crossings } of model.sites) {
    const row = `| ${mile.toFixed(1)} | ${percent(adds)} | ${percent(picked)} | ${percent(first)} | ${deer} | ${crossings.join(", ")} |`;
    assert.ok(record.includes(row), row);
  }
  const { halves, year_2020: late, other, sites } = model;
  for (const { served, best } of [halves, late]) assert.ok(record.includes(`${percent(served)} of the need, and the best possible three serve ${percent(best)}`));
  assert.ok(Object.values(other).every(([mile]) => Math.abs(mile - sites[0].mile) <= 0.5));
  assert.equal(Object.keys(other).length, 10);
  const [a, b, c] = model.if_bridge_used.map(mile => mile.toFixed(1));
  assert.ok(record.includes(`the picks become miles ${a}, ${b} and ${c}`), `${a}, ${b}, ${c}`);
  assert.ok(record.includes(`All ${late.seen_before} deer that crossed in 2020`));
  assert.equal(late.deer, late.seen_before);
});
