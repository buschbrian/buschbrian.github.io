const $ = (id) => document.getElementById(id);
const launch = $("launch"), status = $("status"), loading = $("loading");
launch.hidden = false;
const ask = new URLSearchParams(location.search);

async function open(focus) {
  launch.disabled = true;
  status.textContent = "Loading the scene…";
  loading.value = 0;
  loading.hidden = false;
  try {
    const { start } = await import("./viewer.js");
    await start((share) => { status.textContent = "Stacking the maps…"; loading.value = share; });
    loading.hidden = true;
    $("intro").hidden = true;
    if (focus) $("view").focus({ preventScroll: true });
  } catch (error) {
    console.error(error);
    loading.hidden = true;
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
