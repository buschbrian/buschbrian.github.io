import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applySceneOverrides, resolveStopView, CAMERA_LIMITS } from "../projects/grosvenor-arch/lib/scene-presets.mjs";
import { isWithinLimits } from "../projects/grosvenor-arch/lib/camera.mjs";
import {
  MAX_VIEW_LENGTH, buildUrl, isSliced, parseStop, parseView, readUrlState, serializeView,
} from "../projects/grosvenor-arch/lib/view-state.mjs";

const meta = JSON.parse(readFileSync(new URL("../projects/grosvenor-arch/assets/scene-meta.json", import.meta.url), "utf8"));
const scene = applySceneOverrides(meta);
const below = resolveStopView(scene, "below");
const BASE = "https://buschbrian.github.io/projects/grosvenor-arch/";

const full = {
  camera: { pos: below.pos, target: below.target },
  fov: 50,
  mode: 1,
  slice: 75,
  section: { axis: "ns", offset: 0.3 },
  units: "m",
  points: [{ surface: "arch", pos: [0.3, 34.67, 1.06] }, { surface: "terrain", pos: [-10.5, 20.25, 4] }],
};

test("a full view survives a round trip", () => {
  const text = serializeView(full);
  const { state, dropped } = parseView(text);
  assert.deepEqual(dropped, []);
  assert.deepEqual(state, full);
  assert.equal(serializeView(state), text);
});

test("the view value uses only characters that URLSearchParams keeps as they are", () => {
  const url = new URL(buildUrl(BASE, { stop: "across", view: full }));
  const raw = url.search.split("view=")[1];
  assert.match(raw, /^[A-Za-z0-9_*.-]+$/);
  assert.equal(url.searchParams.get("stop"), "across");
  assert.deepEqual(readUrlState(url.toString()).view, full);
});

test("each stop and the scene cameras round trip through a link", () => {
  for (const stop of ["below", "across", "above"]) {
    const v = resolveStopView(scene, stop);
    const state = { camera: { pos: v.pos, target: v.target }, fov: v.fov };
    const back = parseView(serializeView(state)).state;
    assert.deepEqual(back, state, stop);
    assert.ok(isWithinLimits(back.camera.pos, back.camera.target));
  }
});

test("stop values outside the list are ignored", () => {
  assert.equal(parseStop("below"), "below");
  for (const bad of [null, "", "BELOW", "under", "above ", "1"]) assert.equal(parseStop(bad), null);
  assert.equal(readUrlState(`${BASE}?stop=elsewhere`).stop, null);
});

test("malformed views fall back without throwing", () => {
  const bad = [
    "", "v2_f*50", "v1_c*1*2*3", "v1_c*a*b*c*d*e*f", "v1_c*NaN*1*1*1*1*1", "v1_c*Infinity*1*1*1*1*1",
    "v1_f*10", "v1_f*120", "v1_m*4", "v1_m*1.5", "v1_s*1", "v1_s*76", "v1_x*up*0", "v1_x*ns",
    "v1_u*yd", "v1_p*1*2", "v1_p*1*2*3*4*5*6*7*8*9", "v1_p*9999*0*0", "v1_c*1e3*1*1*1*1*1",
    "v1_c*0*0*0*999*0*0", "v1_q*1", "x".repeat(MAX_VIEW_LENGTH + 1),
  ];
  for (const text of bad) {
    const { state } = parseView(text);
    if (state) {
      for (const key of Object.keys(state)) {
        assert.ok(!["camera", "fov", "mode", "slice", "section", "units", "points"].includes(key) || text.includes(`${key[0]}*`), text);
      }
    }
  }
  assert.equal(parseView("v9_f*50").state, null);
  assert.deepEqual(parseView("v1_f*120").state, {});
  assert.deepEqual(parseView("v1_m*4").dropped, ["m"]);
});

test("each shared endpoint keeps its surface", () => {
  const text = serializeView({ points: full.points });
  assert.match(text, /_p\*a\*0\.3\*34\.67\*1\.06\*t\*-10\.5\*20\.25\*4$/);
  const back = parseView(text).state.points;
  assert.deepEqual(back.map(p => p.surface), ["arch", "terrain"]);
  assert.deepEqual(back.map(p => p.pos), full.points.map(p => p.pos));
});

test("older v1 links keep their points with an unknown surface", () => {
  const { state, dropped } = parseView("v1_p*0.3*34.67*1.06*-10.5*20.25*4");
  assert.deepEqual(dropped, []);
  assert.deepEqual(state.points, [{ surface: null, pos: [0.3, 34.67, 1.06] }, { surface: null, pos: [-10.5, 20.25, 4] }]);
});

test("forged or malformed endpoint tags are refused", () => {
  for (const text of [
    "v2_p*x*1*2*3", "v2_p*constructor*1*2*3", "v2_p*__proto__*1*2*3", "v2_p*1*2*3",
    "v2_p*a*1*2", "v2_p*a*1*2*3*t*4*5*6*a*7*8*9", "v2_p*a*999*0*0", "v2_p*A*1*2*3",
  ]) {
    const { state, dropped } = parseView(text);
    assert.equal(state.points, undefined, text);
    assert.ok(dropped.includes("p"), text);
  }
});

test("points with no known surface are left out of a new link", () => {
  const text = serializeView({ points: [{ surface: null, pos: [1, 2, 3] }, { surface: "arch", pos: [4, 5, 6] }] });
  assert.ok(text.endsWith("_p*a*4*5*6"));
  assert.ok(!serializeView({ points: [{ surface: "rock", pos: [1, 2, 3] }] }).includes("p*"));
});

test("a bad field is dropped and the good fields stay", () => {
  const { state, dropped } = parseView("v1_f*50_m*9_u*m_s*80");
  assert.deepEqual(state, { fov: 50, units: "m" });
  assert.deepEqual(dropped.sort(), ["m", "s"]);
});

test("a repeated field is dropped after its first use", () => {
  const { state, dropped } = parseView("v1_m*1_m*2");
  assert.equal(state.mode, 1);
  assert.deepEqual(dropped, ["m"]);
});

test("a camera outside the controls is moved to the nearest allowed place", () => {
  const { state } = parseView("v1_c*0*-40*0*0*35*0");
  assert.ok(state.camera.pos[1] >= CAMERA_LIMITS.floorY - 0.01);
  assert.ok(isWithinLimits(state.camera.pos, state.camera.target, CAMERA_LIMITS, 0.02));
  const again = parseView(serializeView(state)).state;
  for (let i = 0; i < 3; i += 1) assert.ok(Math.abs(again.camera.pos[i] - state.camera.pos[i]) <= 0.02);
});

test("a target far from the arch is refused", () => {
  assert.deepEqual(parseView("v1_c*0*10*0*900*10*0").dropped, ["c"]);
});

test("points are dropped while the slice hides rock", () => {
  const { state, dropped } = parseView("v1_s*30_p*0*10*0*1*12*1");
  assert.equal(state.slice, 30);
  assert.equal(state.points, undefined);
  assert.ok(dropped.includes("p"));
  assert.ok(isSliced(30));
  assert.ok(!isSliced(75));
  assert.ok(!serializeView({ slice: 30, points: [{ surface: "arch", pos: [0, 1, 2] }] }).includes("p*"));
  assert.equal(parseView("v2_s*30_p*a*0*10*0").state.points, undefined);
});

test("the slice rounds to the slider step", () => {
  assert.equal(parseView("v1_s*30.3").state.slice, 30.5);
  assert.equal(parseView("v1_s*2").state.slice, 2);
  assert.equal(parseView("v1_s*75").state.slice, 75);
});

test("building a link keeps the hash and other values", () => {
  const href = `${BASE}?ref=atlas#how-it-was-made`;
  const out = new URL(buildUrl(href, { stop: "above" }));
  assert.equal(out.hash, "#how-it-was-made");
  assert.equal(out.searchParams.get("ref"), "atlas");
  assert.equal(out.searchParams.get("stop"), "above");
  const cleared = new URL(buildUrl(`${BASE}?stop=above&view=v1_f*50#x`, { view: null }));
  assert.equal(cleared.searchParams.has("view"), false);
  assert.equal(cleared.searchParams.get("stop"), "above");
  assert.equal(cleared.hash, "#x");
});
