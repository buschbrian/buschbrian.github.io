import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CAMERA_LIMITS, PHOTO_OVERRIDES, PRESET_OVERRIDES, STOP_VIEWS, STORY_STOPS,
  applySceneOverrides, findUnsupportedClaims, fovForAspect, resolveStopView,
} from "../projects/grosvenor-arch/lib/scene-presets.mjs";
import { clampCamera, compassLabel, headingDegrees, isWithinLimits, spherical } from "../projects/grosvenor-arch/lib/camera.mjs";

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const readText = path => readFileSync(new URL(path, import.meta.url), "utf8");
const meta = readJson("../projects/grosvenor-arch/assets/scene-meta.json");
const scene = applySceneOverrides(meta);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test("overrides only name presets and photos that exist in the scene metadata", () => {
  const presetIds = new Set(meta.presets.map(p => p.id));
  const photoIds = new Set(meta.photos.map(p => p.id));
  for (const id of Object.keys(PRESET_OVERRIDES)) assert.ok(presetIds.has(id), id);
  for (const id of Object.keys(PHOTO_OVERRIDES)) assert.ok(photoIds.has(id), id);
  for (const spec of Object.values(STOP_VIEWS)) {
    assert.ok((spec.source === "photo" ? photoIds : presetIds).has(spec.id), spec.id);
  }
});

test("overrides do not change the scene metadata object", () => {
  const before = JSON.stringify(meta);
  applySceneOverrides(meta);
  assert.equal(JSON.stringify(meta), before);
});

test("every caption the viewer shows is free of unsupported claims", () => {
  for (const p of scene.presets) {
    assert.deepEqual(findUnsupportedClaims(`${p.label} ${p.title} ${p.note}`), [], p.id);
  }
  for (const p of scene.photos) {
    assert.deepEqual(findUnsupportedClaims(`${p.title} ${p.desc}`), [], p.id);
  }
  for (const s of Object.values(STOP_VIEWS)) {
    assert.deepEqual(findUnsupportedClaims(`${s.title} ${s.note}`), [], s.id);
  }
});

test("the claim check finds the old wording", () => {
  for (const text of ["1:1 meter scale", "metric model", "Henrieville Sandstone", "about 150 feet", "181 ft", "360-degree geometry"]) {
    assert.ok(findUnsupportedClaims(text).length > 0, text);
  }
});

test("each story stop resolves to its scene camera", () => {
  for (const stop of STORY_STOPS) {
    const view = resolveStopView(scene, stop);
    assert.ok(view, stop);
    assert.equal(view.stop, stop);
    for (const v of [...view.pos, ...view.target, view.fov]) assert.ok(Number.isFinite(v));
  }
  const below = resolveStopView(scene, "below");
  const photo = meta.photos.find(p => p.id === "dng_0145");
  assert.deepEqual(below.pos, photo.pos);
  assert.deepEqual(below.target, photo.target);
  assert.equal(below.fov, 50);
  assert.equal(resolveStopView(scene, "above").fov, 50);
  assert.deepEqual(resolveStopView(scene, "across").pos, PRESET_OVERRIDES.face.pos);
  assert.equal(resolveStopView(scene, "nonsense").stop, "below");
});

test("the old polar limit clamps photo 0145, and the new limit keeps it", () => {
  const photo = meta.photos.find(p => p.id === "dng_0145");
  const { polar } = spherical(photo.pos, photo.target);
  assert.ok(polar > Math.PI * 0.58, "0145 looks up past the old limit");
  assert.ok(polar < CAMERA_LIMITS.maxPolar, "0145 is inside the new limit");
  const old = clampCamera(photo.pos, photo.target, { ...CAMERA_LIMITS, maxPolar: Math.PI * 0.58 });
  assert.ok(dist(old, photo.pos) > 1);
});

test("all stop, preset and photo cameras are inside the live limits", () => {
  const cams = [
    ...scene.presets.map(p => [p.id, p.pos, p.target]),
    ...scene.photos.map(p => [p.id, p.pos, p.target]),
    ...STORY_STOPS.map(s => { const v = resolveStopView(scene, s); return [s, v.pos, v.target]; }),
  ];
  for (const [id, pos, target] of cams) {
    assert.ok(isWithinLimits(pos, target), id);
  }
});

test("the camera clamp is stable when applied again", () => {
  const target = meta.transform.arch_span_three;
  const inputs = [
    [0, -50, 0], [600, 10, 600], [0.3, 34.7, 1.06], [-900, 400, 20], [2, 2, 2], [0, 1000, 0], [-21.59, 0, 14.57],
  ];
  for (const pos of inputs) {
    const once = clampCamera(pos, target);
    const twice = clampCamera(once, target);
    assert.ok(dist(once, twice) < 1e-6, String(pos));
    assert.ok(once[1] >= CAMERA_LIMITS.floorY - 1e-9);
    const { radius, polar } = spherical(once, target);
    assert.ok(radius >= CAMERA_LIMITS.minDistance - 1e-6 && radius <= CAMERA_LIMITS.maxDistance + 1e-6);
    assert.ok(polar <= CAMERA_LIMITS.maxPolar + 1e-6);
  }
});

test("portrait screens get a wider vertical view, landscape screens keep theirs", () => {
  assert.equal(fovForAspect(50, 1.6), 50);
  assert.equal(fovForAspect(50, 2.2), 50);
  const portrait = fovForAspect(50, 0.9);
  assert.ok(portrait > 50 && portrait < 90);
  const hRef = 2 * Math.atan(Math.tan((25 * Math.PI) / 180) * 1.6);
  const hPortrait = 2 * Math.atan(Math.tan((portrait * Math.PI) / 360) * 0.9);
  assert.ok(Math.abs(hRef - hPortrait) < 1e-9);
  assert.equal(fovForAspect(50, 0.3), 90);
});

test("compass heading follows the scene axes", () => {
  assert.equal(headingDegrees([0, 0, -1]), 0);
  assert.equal(headingDegrees([1, 0, 0]), 90);
  assert.equal(headingDegrees([0, 0, 1]), 180);
  assert.equal(headingDegrees([-1, 0, 0]), 270);
  assert.equal(compassLabel(359), "N");
  assert.equal(compassLabel(134), "SE");
});

test("the story page states the same facts as the scene metadata", () => {
  const html = readText("../projects/grosvenor-arch/index.html");
  const manifest = readJson("../projects/grosvenor-arch/assets/splats/manifest.json");
  const n = v => v.toLocaleString("en-US");
  const facts = [
    n(meta.views_registered),
    n(meta.terrain_3dep.fit_sample_points),
    `${meta.terrain_3dep.fit_residual_mad_m} m`,
    `${meta.quality_metrics.held_out_fg_psnr_db} dB`,
    `${meta.quality_metrics.held_out_median_fg_psnr_db} dB`,
    String(meta.quality_metrics.held_out_fg_ssim),
    String(meta.quality_metrics.eval_views),
    `${Math.round(manifest.hero.totalBytes / 1e6)} MB`,
    `${Math.round(manifest.preview.totalBytes / 1e6)} MB`,
    String(meta.photos.length),
    String(Object.keys(meta.flights).length),
  ];
  for (const fact of facts) assert.ok(html.includes(fact), `missing ${fact}`);
  assert.ok(html.includes(`datetime="${meta.capture_date}"`));
  assert.deepEqual(findUnsupportedClaims(html.replace(/<script[\s\S]*?<\/script>/g, "")), []);
  assert.ok(!html.includes(String(meta.transform.arch_height_m)));
});

test("the story page does not load the 3D code or scene files before launch", () => {
  const html = readText("../projects/grosvenor-arch/index.html");
  assert.ok(!/src="\.\/app\.js"/.test(html));
  assert.ok(!/modulepreload/.test(html));
  assert.ok(!/scene-meta\.json|manifest\.json|r2\.dev/.test(html));
  assert.ok(/<script type="importmap">/.test(html));
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.equal((html.match(/<main[\s>]/g) || []).length, 1);
});
