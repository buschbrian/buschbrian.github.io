const $ = (id) => document.getElementById(id);
const launch = $("launch"), status = $("status");
launch.hidden = false;
const ask = new URLSearchParams(location.search);

async function open() {
  launch.disabled = true;
  status.textContent = "Loading the canyon…";
  try {
    const { start } = await import("./viewer.js");
    await start((share) => { status.textContent = `Loading the canyon… ${Math.round(share * 100)}%`; });
  } catch (error) {
    console.error(error);
    $("experience").hidden = true;
    $("intro").hidden = false;
    status.textContent = error.message || "The scene did not open.";
    launch.disabled = false;
    launch.textContent = "Try again";
  }
}
launch.addEventListener("click", open);
if (ask.has("open") || ask.has("at")) open();
