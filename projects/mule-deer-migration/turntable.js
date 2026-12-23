// Runs the deer viewer on the note page once a reader asks for it.
const root = document.getElementById("build");
const host = root.querySelector(".build-view");
const open = root.querySelector("#build-open");
const stages = root.querySelector(".build-stages");
const say = root.querySelector("#build-say");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const WORDS = [
  "30 bones. They carry the walk, and the skin and muscles follow.",
  "128 rounded parts, each tied to one bone.",
  "The parts melt into one skin, so the seams disappear.",
  "The light and dark of the coat come from my own photo of a mule deer.",
  "150,000 separate hairs follow the direction the coat lies.",
];
let view,
  stage = 0,
  goal = 0,
  turn = 1.25,
  phase = 0.1,
  last = 0,
  seen = true,
  hold = 0,
  held = null;

if (document.createElement("canvas").getContext("webgl2")) open.hidden = false;

open.addEventListener("click", async () => {
  open.disabled = true;
  say.textContent = "Building the deer";
  await new Promise((done) => setTimeout(done, 40));
  try {
    const { viewer } = await import("./viewer.js");
    view = await viewer(host);
  } catch (err) {
    console.error(err);
    open.disabled = false;
    say.textContent = "The viewer could not start on this computer.";
    return;
  }
  host.classList.add("is-live");
  open.hidden = true;
  stages.hidden = false;
  view.el.tabIndex = 0;
  view.el.setAttribute("role", "img");
  view.el.setAttribute("aria-label", "3D model of a mule deer. Drag, or press the left and right arrow keys, to turn it.");
  view.el.addEventListener("pointerdown", (e) => {
    held = e.clientX;
    view.el.setPointerCapture(e.pointerId);
  });
  view.el.addEventListener("pointermove", (e) => {
    if (held === null) return;
    turn += (e.clientX - held) * 0.008;
    held = e.clientX;
    hold = 4;
    paint();
  });
  for (const end of ["pointerup", "pointercancel"])
    view.el.addEventListener(end, () => {
      held = null;
    });
  view.el.addEventListener("keydown", (e) => {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!way) return;
    e.preventDefault();
    turn += way * 0.15;
    hold = 4;
    paint();
  });
  new ResizeObserver(() => {
    view.size();
    paint();
  }).observe(host);
  new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
  }).observe(host);
  pick(0);
  stages.querySelector("button").focus({ preventScroll: true });
  if (!calm) requestAnimationFrame(tick);
});

stages.addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (button) pick(+button.dataset.stage);
});

function pick(i) {
  goal = i;
  for (const button of stages.children) button.setAttribute("aria-pressed", String(+button.dataset.stage === i));
  say.textContent = WORDS[i];
  if (calm) {
    stage = i;
    paint();
  }
}
function paint() {
  view.draw(stage, phase, turn);
}
function tick(ms) {
  const dt = Math.min(0.1, (ms - last) / 1000);
  last = ms;
  if (seen && document.visibilityState === "visible") {
    stage += Math.max(-dt * 2.4, Math.min(dt * 0.8, goal - stage));
    phase += dt * 0.95;
    hold = Math.max(0, hold - dt);
    if (held === null && !hold) turn += dt * 0.12;
    paint();
  }
  requestAnimationFrame(tick);
}
