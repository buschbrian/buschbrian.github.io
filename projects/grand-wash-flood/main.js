// Opens the scene when a reader asks for it, or at once when the address names a view.
const $ = (id) => document.getElementById(id);
const launch = $("launch"),
  status = $("status"),
  asked = new URLSearchParams(location.search).get("view"),
  view = ["storm", "lot", "trail"].includes(asked) ? asked : "wash";
if (document.createElement("canvas").getContext("webgl2")) launch.hidden = false;
else status.textContent = "This scene needs WebGL 2, which this browser does not provide.";
launch.addEventListener("click", open);

async function open() {
  launch.disabled = true;
  status.textContent = "Loading the canyon";
  try {
    await import("./scene.js");
    $("intro").hidden = true;
    $("experience").hidden = false;
    document.querySelector(`#nav [data-v="${view}"]`)?.focus({ preventScroll: true });
  } catch (err) {
    // a module that failed is not run again, so a retry has to reload the page
    console.error(err);
    status.textContent = "The scene did not load. Reload the page to try again.";
  }
}
if (asked && !launch.hidden) open();
