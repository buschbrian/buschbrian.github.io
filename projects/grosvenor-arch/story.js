// The Grosvenor Arch story. Stop buttons, the ?stop= value and the launch of
// the 3D model. The 3D code, three.js, Spark and the scene files load only
// after the reader selects "Open the 3D model".
import { DEFAULT_STOP, STORY_STOPS } from "./lib/scene-presets.mjs";
import { buildUrl, readUrlState } from "./lib/view-state.mjs";
import { storyAfterClose } from "./lib/restore.mjs";

const launchButton = document.getElementById("ga-launch");
const launchStatus = document.getElementById("ga-launch-status");
const layer = document.getElementById("scene-layer");
const shareNote = document.getElementById("ga-share-note");
const stopGroup = document.querySelector("[data-stop-buttons]");
const stopButtons = [...document.querySelectorAll("[data-stop]")];
const outside = [
  document.querySelector(".skip-link"),
  document.querySelector(".site-header"),
  document.getElementById("main"),
  document.querySelector(".site-footer"),
].filter(Boolean);

let urlState = readUrlState(window.location.href);
let currentStop = urlState.stop || DEFAULT_STOP;
let pendingView = urlState.view && Object.keys(urlState.view).length > 0 ? urlState.view : null;
let session = null;
let starting = false;

function setStatus(text) {
  launchStatus.textContent = text;
}

function showStop(stop) {
  currentStop = STORY_STOPS.includes(stop) ? stop : DEFAULT_STOP;
  for (const button of stopButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.stop === currentStop));
  }
  for (const figure of document.querySelectorAll("[data-stop-figure]")) {
    figure.hidden = figure.dataset.stopFigure !== currentStop;
  }
  for (const text of document.querySelectorAll("[data-stop-text]")) {
    text.hidden = text.dataset.stopText !== currentStop;
  }
}

// A stop the reader selects replaces any shared 3D view in the link, so the
// model opens at that stop.
function selectStop(stop) {
  showStop(stop);
  pendingView = null;
  shareNote.hidden = true;
  window.history.replaceState(window.history.state, "", buildUrl(window.location.href, { stop: currentStop, view: null }));
}

function hasWebGL2() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function openLayer() {
  for (const el of outside) el.inert = true;
  document.body.classList.add("ga-scene-open");
  layer.hidden = false;
}

// A deliberate exit returns to the story at the latest stop, and removes the
// shared view from the link. A failed start keeps the shared view and the
// address, so "try again" opens the same view. The hash stays as it is.
function closeLayer({ message = "", reason = "exit" } = {}) {
  const active = session;
  session = null;
  const after = storyAfterClose({
    reason,
    stop: currentStop,
    latestStop: reason === "exit" ? active?.getStop?.() : null,
    pendingView,
  });
  if (active) active.dispose();
  layer.hidden = true;
  document.body.classList.remove("ga-scene-open");
  for (const el of outside) el.inert = false;
  pendingView = after.pendingView;
  shareNote.hidden = !pendingView;
  if (after.updateUrl) {
    window.history.replaceState(window.history.state, "", buildUrl(window.location.href, { stop: after.stop, view: null }));
  }
  urlState = readUrlState(window.location.href);
  showStop(after.updateUrl ? urlState.stop || after.stop : after.stop);
  launchButton.disabled = false;
  setStatus(message);
  launchButton.focus();
}

async function launch() {
  if (starting || session) return;
  if (!hasWebGL2()) {
    setStatus("This browser cannot show the 3D model, because WebGL 2 is not available. The views and text on this page still work.");
    return;
  }
  starting = true;
  launchButton.disabled = true;
  setStatus("Loading the 3D viewer.");
  let mod;
  try {
    mod = await import("./app.js");
  } catch (error) {
    console.error(error);
    starting = false;
    launchButton.disabled = false;
    setStatus("The 3D viewer code did not load. Check the connection, then select Open the 3D model again.");
    return;
  }
  openLayer();
  try {
    session = mod.startScene({
      layer,
      stop: currentStop,
      view: pendingView,
      onExit: () => closeLayer(),
    });
    await session.ready;
    setStatus("");
  } catch (error) {
    if (error?.name === "AbortError") return;
    console.error(error);
    closeLayer({
      reason: "failed",
      message: `${error?.message || "The 3D model did not start."} The story is still here. Select Open the 3D model to try again.`,
    });
  } finally {
    starting = false;
  }
}

if (stopGroup) {
  stopGroup.hidden = false;
  for (const button of stopButtons) {
    button.addEventListener("click", () => selectStop(button.dataset.stop));
  }
}
showStop(currentStop);
if (pendingView) shareNote.hidden = false;
if (urlState.dropped.length > 0) {
  setStatus("Part of the saved 3D view in this link is not valid. The model will open without that part.");
}
launchButton.addEventListener("click", launch);
