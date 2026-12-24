const $ = (id) => document.getElementById(id), launch = $("launch"), status = $("status"), ask = new URLSearchParams(location.search);
const canDraw = (() => { try { return Boolean(document.createElement("canvas").getContext("webgl2")) && "DecompressionStream" in window; } catch { return false; } })();

async function open() {
  launch.disabled = true;
  status.textContent = "Loading the canyon…";
  let got = 0, failed = false;
  try {
    const { start } = await import("./viewer.js");
    await start((n) => { got += n; if (failed || !$("experience").hidden) return; status.textContent = `Loading the canyon… ${(got / 1e6).toFixed(0)} MB`; });
    $("intro").hidden = true;
  } catch (error) {
    failed = true;
    console.error(error);
    // A scene that had opened leaves its controls behind, so trying again starts the page over.
    if (!$("experience").hidden) {
      const again = new URL(location.href);
      again.searchParams.set("open", "");
      launch.removeEventListener("click", open);
      launch.addEventListener("click", () => location.replace(again));
    }
    $("experience").hidden = true;
    $("intro").hidden = false;
    status.textContent = "Part of the scene did not load. It may help to check the connection and try again.";
    launch.disabled = false;
    launch.textContent = "Try again";
  }
}
if (canDraw) {
  launch.hidden = false;
  launch.addEventListener("click", open);
  if (["open", "place", "view", "shot"].some((n) => ask.has(n))) open();
  // Fetch the code once the page is up, so that a tap waits only for the data.
  else if (!navigator.connection?.saveData) addEventListener("load", () => setTimeout(() => import("./viewer.js").catch(() => {}), 200));
} else status.textContent = "This browser cannot draw the scene. A recent version of Chrome, Edge, Firefox or Safari can.";
