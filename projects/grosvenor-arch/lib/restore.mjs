// When shared measurement points from a link can be restored.
// Plain data only, so the order of late downloads can be tested.
//
// Load status of a layer: "loading", "ready", "failed" or "none".
// Measurement needs the preview and the arch surface model, so a shared point
// waits for both, and also for the surface that it names. A point from an
// older link has no surface name, so it waits for both surfaces.
// Any measurement action by the reader cancels the restore, so a late download
// never replaces newer points.

export function createPointRestore(points) {
  return { points: Array.isArray(points) && points.length > 0 ? points : null };
}

export function cancelPointRestore() {
  return { points: null };
}

// Returns "none", "wait", "discard" or "verify".
export function pointRestoreDecision(restore, { previewReady, surfaceStatus, terrainStatus, sliced }) {
  if (!restore || !restore.points) return "none";
  if (sliced) return "discard";
  if (!previewReady) return "wait";
  const status = { arch: surfaceStatus, terrain: terrainStatus };
  const needed = new Set(["arch"]);
  for (const p of restore.points) {
    if (p.surface === "arch" || p.surface === "terrain") needed.add(p.surface);
    else needed.add("terrain");
  }
  for (const name of needed) {
    if (status[name] === "loading") return "wait";
  }
  return "verify";
}

// What the story keeps when the 3D view closes. A failed start keeps the
// shared view and the address, so "try again" opens the same view. A
// deliberate exit returns to the latest stop and removes the shared view.
export function storyAfterClose({ reason, stop, latestStop, pendingView }) {
  if (reason === "failed") return { stop, pendingView: pendingView || null, updateUrl: false };
  return { stop: latestStop || stop, pendingView: null, updateUrl: true };
}
