import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cancelPointRestore, createPointRestore, pointRestoreDecision, storyAfterClose,
} from "../projects/grosvenor-arch/lib/restore.mjs";
import { openArea } from "../projects/grosvenor-arch/lib/layout.mjs";

const terrainPair = [{ surface: "terrain", pos: [100, 0, 100] }, { surface: "terrain", pos: [90, 0, 80] }];
const archPair = [{ surface: "arch", pos: [0, 10, 0] }, { surface: "arch", pos: [1, 12, 1] }];

// Applies load events in order and records the decision after each one.
function replay(points, events) {
  const s = { previewReady: false, surfaceStatus: "loading", terrainStatus: "loading", sliced: false };
  let restore = createPointRestore(points);
  const log = [];
  for (const e of events) {
    if (e === "preview") s.previewReady = true;
    else if (e === "arch") s.surfaceStatus = "ready";
    else if (e === "arch-failed") s.surfaceStatus = "failed";
    else if (e === "terrain") s.terrainStatus = "ready";
    else if (e === "terrain-failed") s.terrainStatus = "failed";
    else if (e === "user-measures") restore = cancelPointRestore();
    else if (e === "slice") s.sliced = true;
    const decision = pointRestoreDecision(restore, s);
    log.push(decision);
    if (decision === "verify" || decision === "discard") restore = cancelPointRestore();
  }
  return log;
}

test("terrain points wait for the arch mesh when terrain and preview finish first", () => {
  assert.deepEqual(replay(terrainPair, ["terrain", "preview", "arch"]), ["wait", "wait", "verify"]);
});

test("terrain points wait for terrain when the arch mesh and preview finish first", () => {
  assert.deepEqual(replay(terrainPair, ["arch", "preview", "terrain"]), ["wait", "wait", "verify"]);
});

test("arch points do not wait for terrain", () => {
  assert.deepEqual(replay(archPair, ["preview", "arch"]), ["wait", "verify"]);
});

test("points from an older link wait for both surfaces", () => {
  const legacy = [{ surface: null, pos: [0, 10, 0] }];
  assert.deepEqual(replay(legacy, ["preview", "arch", "terrain"]), ["wait", "wait", "verify"]);
});

test("a failed layer settles the wait, so the points are checked and not held", () => {
  assert.deepEqual(replay(terrainPair, ["preview", "arch", "terrain-failed"]), ["wait", "wait", "verify"]);
  assert.deepEqual(replay(terrainPair, ["preview", "terrain", "arch-failed"]), ["wait", "wait", "verify"]);
});

test("a newer measurement by the reader wins over a late download", () => {
  assert.deepEqual(replay(terrainPair, ["preview", "arch", "user-measures", "terrain"]), ["wait", "wait", "none", "none"]);
});

test("a slice before the download ends discards the shared points", () => {
  assert.deepEqual(replay(terrainPair, ["preview", "arch", "slice", "terrain"]), ["wait", "wait", "discard", "none"]);
});

test("a restore runs once", () => {
  assert.deepEqual(replay(archPair, ["preview", "arch", "terrain"]), ["wait", "verify", "none"]);
  assert.equal(pointRestoreDecision(createPointRestore([]), { previewReady: true }), "none");
  assert.equal(pointRestoreDecision(null, { previewReady: true }), "none");
});

test("a failed start keeps the shared view, and a deliberate exit removes it", () => {
  const view = { fov: 50 };
  assert.deepEqual(storyAfterClose({ reason: "failed", stop: "across", latestStop: "above", pendingView: view }),
    { stop: "across", pendingView: view, updateUrl: false });
  assert.deepEqual(storyAfterClose({ reason: "exit", stop: "across", latestStop: "above", pendingView: view }),
    { stop: "above", pendingView: null, updateUrl: true });
  assert.deepEqual(storyAfterClose({ reason: "exit", stop: "below", latestStop: null, pendingView: null }),
    { stop: "below", pendingView: null, updateUrl: true });
});

test("clean view ignores hidden panels and frees the whole screen for the ring", () => {
  const base = { width: 400, height: 800, topBottom: 120, barTop: 700, barHidden: false };
  const drawer = { left: 8, top: 450, visible: true };
  const withSheet = openArea({ ...base, clean: false, panels: [drawer] });
  assert.equal(withSheet.bottom, 450);
  assert.equal(withSheet.y, (120 + 450) / 2);
  const clean = openArea({ ...base, clean: true, panels: [drawer] });
  assert.deepEqual([clean.top, clean.bottom, clean.right], [0, 800, 400]);
  const hiddenPanel = openArea({ ...base, clean: false, panels: [{ ...drawer, visible: false }] });
  assert.equal(hiddenPanel.bottom, 700);
});

test("a side panel narrows the open area and the ring never sits under a panel", () => {
  const side = openArea({ width: 1000, height: 600, topBottom: 80, barTop: 500, barHidden: false, clean: false, panels: [{ left: 640, top: 90, visible: true }] });
  assert.equal(side.right, 640);
  assert.equal(side.x, 320);
  const squeezed = openArea({ width: 400, height: 300, topBottom: 200, barTop: 280, barHidden: true, clean: false, panels: [{ left: 8, top: 150, visible: true }] });
  assert.ok(squeezed.y >= squeezed.top);
  assert.equal(squeezed.bottom, squeezed.top);
});

test("terrain shading uses world-space normals, like the world-space sun", () => {
  const source = readFileSync(new URL("../projects/grosvenor-arch/scene-builders.js", import.meta.url), "utf8");
  const terrainVertex = source.slice(source.indexOf("export async function loadTerrain3dep"), source.indexOf("fragmentShader"));
  assert.match(terrainVertex, /vNormal = normalize\(mat3\(modelMatrix\) \* normal\)/);
  assert.doesNotMatch(terrainVertex, /normalMatrix/);
});
