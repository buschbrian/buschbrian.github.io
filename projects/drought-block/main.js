const $ = (id) => document.getElementById(id);
const launch = $("launch"), status = $("status");
launch.hidden = false;
const ask = new URLSearchParams(location.search);

async function open(focus) {
  launch.disabled = true;
  status.textContent = "Loading the scene…";
  try {
    const { start } = await import("./viewer.js");
    await start((share) => { status.textContent = `Stacking the maps… ${Math.round(share * 100)}%`; });
    $("intro").hidden = true;
    if (focus) $("view").focus({ preventScroll: true });
  } catch (error) {
    console.error(error);
    $("experience").hidden = true;
    $("intro").hidden = false;
    // A dropped connection arrives as a TypeError with the browser's own wording.
    status.textContent = error instanceof TypeError || !error?.message ? "The scene did not load. Check the connection and try again." : error.message;
    launch.disabled = false;
    launch.textContent = "Try again";
  }
}
launch.addEventListener("click", () => open(true));
if (["open", "view", "week", "core"].some((k) => ask.has(k))) open(false);
