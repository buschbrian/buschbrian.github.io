// Opens the scene when a reader asks for it.
const $ = (id) => document.getElementById(id);
const launch = $("launch"),
  status = $("status");
if (document.createElement("canvas").getContext("webgl2")) launch.hidden = false;
else status.textContent = "This scene needs WebGL 2, which this browser does not provide.";
launch.addEventListener("click", open);

async function open() {
  launch.disabled = true;
  status.textContent = "Loading the scene";
  try {
    const { start } = await import("./scene.js");
    await start(
      (word) => {
        status.textContent = word;
      },
      () => {
        $("intro").hidden = true;
        $("experience").hidden = false;
      },
    );
    document.querySelector("#nav [aria-pressed=true]")?.focus({ preventScroll: true });
  } catch (err) {
    console.error(err);
    $("experience").hidden = true;
    $("intro").hidden = false;
    status.textContent = /did not load/.test(err.message) ? err.message : "The scene could not start on this computer.";
    launch.disabled = false;
  }
}
if (new URLSearchParams(location.search).has("still") && !launch.hidden) open();
