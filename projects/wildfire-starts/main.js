const $ = (id) => document.getElementById(id);
const launch = $("launch"), status = $("status");
launch.hidden = false;
const ask = new URLSearchParams(location.search);

async function open(focus) {
  launch.disabled = true;
  status.textContent = "Loading the scene…";
  try {
    const { start } = await import("./viewer.js");
    await start((share) => { status.textContent = `Loading the scene… ${Math.round(share * 100)}%`; });
    if (focus) $("view").focus({ preventScroll: true });
  } catch (error) {
    console.error(error);
    $("experience").hidden = true;
    $("intro").hidden = false;
    status.textContent = error.message || "The scene did not open.";
    launch.disabled = false;
    launch.textContent = "Try again";
  }
}
launch.addEventListener("click", () => open(true));
if (ask.has("open") || ask.has("view")) open(false);
