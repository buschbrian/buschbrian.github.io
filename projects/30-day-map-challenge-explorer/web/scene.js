// Opens one day's scene on its own page. The page sets data-day and data-base on <html>.
const { day, base } = document.documentElement.dataset;
window.XB = base;
const [intro, experience, launch, status] = ["intro", "experience", "launch", "status"].map((id) => document.getElementById(id));

launch.hidden = false;
launch.addEventListener("click", async () => {
  launch.disabled = true;
  status.textContent = "Loading the scene…";
  try {
    const { startExplorer } = await import("./explore.js");
    await startExplorer(Number(day), { solo: true });
    intro.hidden = true;
    experience.hidden = false;
    document.getElementById("scene-name").focus();
  } catch (error) {
    console.error(error);
    document.querySelector("#experience canvas")?.remove();
    launch.hidden = true;
    status.textContent = "The 3D scene could not open. You can still read the note.";
  }
});
