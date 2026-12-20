import { load } from "./model.js";

const get = id => document.getElementById(id);
const buttons = [...document.querySelectorAll("nav button")];
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const fmt = value => number.format(value);
const timeline = get("time");
const play = get("play");
const stories = [
  [0, "The early lake", "The lake occupies a small part of the basin. Its early levels are illustrative."],
  [60, "The lake rises", "A cooler, wetter climate brings more water into the basin."],
  [180, "Stansbury shoreline", "The lake reaches the Stansbury shoreline. Its surface stands about 94 m above the 2026 level."],
  [240, "The basin fills", "The lake spreads south into the Sevier basin. Mountain ranges become islands."],
  [384, "Bonneville highstand", "At its greatest extent, the lake reached Red Rock Pass in Idaho. Water began to spill north."],
  [456, "The Bonneville Flood", "The outlet gives way. The lake drops 108 m in one modeled year. Compare the retreating water with the highstand outline."],
  [552, "Provo shoreline", "The lake settles near a lower outlet. The old highstand lies far above the new shore."],
  [648, "The lake retreats", "As the climate warms, the lake shrinks toward the lowest part of the basin."],
  [768, "Gilbert episode", "The lake rises briefly. Its upper limit is about 18 m above the 2026 level."],
  [852, "Great Salt Lake", "The remaining lake fluctuates in the northern basin. These changes are illustrative."],
  [984, "Great Salt Lake", "The November 2026 level comes from the Saltair gauge on the south arm of Great Salt Lake."]
];

get("about").onclick = () => get("details").closest("dialog").showModal();
get("close").onclick = () => get("details").closest("dialog").close();

async function start() {
  const [{ map }, data] = await Promise.all([import("./scene.js"), load()]);
  const { levels, steps, points } = data.info;
  const view = map(get("map"), data);
  const xy = steps.map(([, , L], i) => i + "," + (65 - (L - 1278) * .214).toFixed(2));
  const curve = "M" + xy.join("L");
  get("line").setAttribute("d", curve);
  get("fill").setAttribute("d", curve + "L1055 68H0Z");
  let frame = 384;
  let animation = 0;
  let end = 1055;
  let current;
  let initial = true;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  function show(value, stored) {
    frame = value;
    const [age, H, L] = steps[frame];
    current = data.sample(stored ?? H);
    view.update(current);
    const [start, title, summary] = stories.findLast(s => s[0] <= frame);
    const point = points.findIndex(p => p.age <= age);
    const illustrative = points[point]?.illustrative ||
      (age !== points[point]?.age && points[point - 1]?.illustrative);
    const date = age < 0 ? fmt(1950 - age).replace(",", "") + " CE" : fmt(age) + " years ago";
    const test = stored !== undefined;
    get("age").textContent = test ? "Model plane" : date;
    get("event").textContent = test ? "Stored lake level" : title;
    get("summary").textContent = test ? "Select a stage to return to the timeline." :
      summary + (illustrative && !summary.includes("illustrative") ? " This interval is illustrative." : "");
    get("level").textContent = fmt(stored ?? L);
    get("feet").textContent = fmt((stored ?? L) / .3048) + " ft";
    get("area").textContent = fmt(current.area_km2);
    get("volume").textContent = fmt(current.volume_km3);
    get("rebound").textContent = "The model puts that rise at " +
      (current.maxRise < 1 ? "less than 1" : "up to " + fmt(current.maxRise)) + " m beneath the lake.";
    timeline.value = frame;
    timeline.setAttribute("aria-valuetext", date + ", " + title);
    get("mark").setAttribute("d", "M" + frame + " 0V68");
    buttons.forEach(button => {
      if (!test && (Number(button.dataset.step) === start || (start === 552 && button.dataset.step === "647") ||
        (start === 768 && button.dataset.step === "823"))) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
  }

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    play.setAttribute("aria-label", "Play history");
    play.querySelector("path").setAttribute("d", "M6 3 21 12 6 21Z");
  }
  function run(last) {
    stop();
    end = last;
    play.setAttribute("aria-label", "Pause history");
    play.querySelector("path").setAttribute("d", "M5 4h5v16H5ZM14 4h5v16h-5Z");
    const first = frame;
    const start = performance.now();
    function tick(now) {
      const next = Math.min(end, first + Math.max(0, Math.floor((now - start) * .024)));
      if (next !== frame) show(next);
      if (next >= end) stop();
      else animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
  }
  play.onclick = () => {
    if (animation) return stop();
    if (initial || frame >= 1055) show(0);
    initial = false;
    run(1055);
  };
  timeline.oninput = () => { stop(); initial = false; show(Number(timeline.value)); };
  buttons.forEach(button => button.onclick = () => {
    stop();
    initial = false;
    const step = Number(button.dataset.step);
    if (step === 456 && reduced.matches) show(551);
    else {
      show(step);
      if (step === 456) run(551);
    }
  });
  const toggle = button => {
    const on = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(on));
    return on;
  };
  get("view").onclick = () => {
    const flat = toggle(get("view"));
    view.reset(flat);
    document.querySelector(".hint").textContent = flat ? "North up · Drag to pan" : "Drag to rotate · Scroll to zoom · 5× relief";
  };
  get("labels").onclick = () => { document.querySelector(".labels").hidden = !toggle(get("labels")); };
  get("compare").onchange = event => view.compare(event.target.checked);
  get("in").onclick = () => view.zoom(1.3);
  get("out").onclick = () => view.zoom(1 / 1.3);
  get("reset").onclick = () => view.reset(get("view").getAttribute("aria-pressed") === "true");
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  window.bonneville = {
    levels: () => [...levels],
    setLevel(i) {
      if (!Number.isInteger(i) || !(i in levels)) throw RangeError("Unknown lake level");
      stop();
      show(frame, levels[i]);
    },
    stats() {
      const { H, cells, area_km2, volume_km3 } = current;
      return { H, cells, area_km2, volume_km3 };
    }
  };
  show(frame);
  get("status").hidden = true;
  timeline.disabled = play.disabled = false;
}

start().catch(error => {
  console.error(error);
  const image = new Image();
  image.id = "static";
  image.src = "/assets/images/bonneville-highstand.jpg";
  image.alt = "Lake Bonneville at its highstand across western Utah and into Idaho and Nevada";
  get("map").replaceChildren(image);
  document.querySelector(".timeline").textContent = "Still view of the highstand. The interactive map needs WebGL 2 and the basin data.";
});
