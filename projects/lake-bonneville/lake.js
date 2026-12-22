import { load } from "./model.js";
import { presets, fly, tourShot, stills, LENGTH } from "./tour.js";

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
  [456, "The Bonneville Flood", "The lake drops 108 m in one modeled year. Blue traces the approximate flood route through Marsh Creek and the Portneuf to the Snake River."],
  [552, "Provo shoreline", "The lake settles near a lower outlet. The old highstand lies far above the new shore."],
  [648, "The lake retreats", "As the climate warms, the lake shrinks toward the lowest part of the basin."],
  [768, "Gilbert episode", "The lake rises briefly. Its upper limit is about 18 m above the 2026 level."],
  [852, "Great Salt Lake", "The remaining lake fluctuates in the northern basin. These changes are illustrative."],
  [984, "Great Salt Lake", "The November 2026 level comes from the Saltair gauge on the south arm of Great Salt Lake."]
];

get("about").onclick = () => get("details").closest("dialog").showModal();
get("close").onclick = () => get("details").closest("dialog").close();

async function start() {
  const [{ map }, data] = await Promise.all([import("./scene.js"),
    load(part => get("bar").style.setProperty("--part", part * .8))]);
  const { levels, steps, points } = data.info;
  const view = map(get("map"), data, inspect, interrupt);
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

  let mode = "lake", location = null, transition = 0, tourTime = null, touring = false;
  let dateAge, dateLabel, followingOutlet = false;

  function show(value, stored, shot, exact) {
    frame = value;
    const [age, H, L] = exact ?? steps[frame];
    dateAge = age;
    current = data.sample(stored ?? H);
    if (followingOutlet && (frame < 456 || frame >= 552)) {
      followingOutlet = false;
      shot ??= presets[mode];
    }
    const spill = frame >= 456 && frame < 552 && stored === undefined ? 18200 - age : -1;
    view.update(current, age, shot, Boolean(animation || transition), spill);
    const [start, title, summary] = stories.findLast(s => s[0] <= frame);
    const point = points.findIndex(p => p.age <= age);
    const illustrative = points[point]?.illustrative ||
      (age !== points[point]?.age && points[point - 1]?.illustrative);
    const date = dateLabel = formatAge(age);
    const test = stored !== undefined;
    get("age").textContent = test ? "Model plane" : date;
    get("event").textContent = test ? "Stored lake level" : mode === "deep" ? "Deep Time" : mode === "weight" ? "The weight of the lake" : title;
    get("summary").textContent = test ? "Select a stage to return to the timeline." :
      mode === "deep" ? "Each layer marks where the lake covered the ground. The rust band marks the flood. Drag the timeline to lower the top layer." :
      mode === "weight" ? "The sheet under the block is the modeled sag of the ground, stretched 800 times. Its lines are 10 m apart. Drag the timeline to load and unload the lake." :
      summary + (illustrative && !summary.includes("illustrative") ? " This interval is illustrative." : "");
    get("level").textContent = fmt(stored ?? L);
    get("feet").textContent = fmt((stored ?? L) / .3048) + " ft";
    get("area").textContent = fmt(current.area_km2);
    get("volume").textContent = fmt(current.volume_km3);
    get("rebound").textContent = "In the model, this lake pushes it down by " +
      (current.maxRise < 1 ? "less than 1" : "up to " + fmt(current.maxRise)) + "\xa0m.";
    timeline.value = frame;
    timeline.setAttribute("aria-valuetext", date + ", " + title);
    get("mark").setAttribute("d", "M" + frame + " 0V68");
    updateLocal();
    buttons.forEach(button => {
      if (!test && (Number(button.dataset.step) === start || (start === 552 && button.dataset.step === "647") ||
        (start === 768 && button.dataset.step === "823"))) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
  }

  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    cancelAnimationFrame(transition);
    transition = 0;
    touring = false;
    get("tour").textContent = tourTime === null ? "▶  Guided tour" : "▶  Resume tour";
    play.setAttribute("aria-label", tourTime === null ? "Play history" : "Resume tour");
    play.querySelector("path").setAttribute("d", "M6 3 21 12 6 21Z");
  }
  function outletPose() {
    const shot = tourShot(51).shot;
    if (mode === "view") Object.assign(shot, { yaw: 180, pitch: 89.999 });
    if (mode === "weight") return { ...presets.weight };
    return shot;
  }
  function run(last, follow = false) {
    interrupt();
    if (follow) followingOutlet = true;
    end = last;
    play.setAttribute("aria-label", "Pause history");
    play.querySelector("path").setAttribute("d", "M5 4h5v16H5ZM14 4h5v16h-5Z");
    const first = frame;
    const from = view.currentPose();
    const outlet = follow && outletPose();
    const start = performance.now();
    function tick(now) {
      const next = Math.min(end, first + Math.max(0, Math.floor((now - start) * .024)));
      if (next !== frame) {
        const shot = follow ? fly(from, outlet, Math.min(1, (next - first) / 36)) : undefined;
        show(next, undefined, shot);
      }
      if (next >= end) { stop(); view.finish(); }
      else animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
  }
  function formatAge(age) {
    return age <= 0 ? Math.round(1950 - age) + " CE" : fmt(age) + " years ago";
  }
  function updateLocal() {
    if (!location) return;
    const wet = current.H >= location.threshold;
    get("now").textContent = dateLabel + " · " + (wet ? fmt(location.depth(current.H)) + " m deep" : "Dry");
    get("cursor").setAttribute("d", "M" + 350 * (35000 - dateAge) / 35076 + " 0V60");
  }
  function clear() {
    location = null;
    get("sites").value = "";
    get("local").hidden = true;
    get("figures").hidden = get("explain").hidden = false;
    view.select(null);
  }
  function inspect(x, y, name = "") {
    interrupt();
    if (mode === "deep" || mode === "weight") return;
    location = data.probe(x, y);
    if (!location) return clear();
    const { years, maximum, intervals, profile } = location;
    get("sites").value = name;
    get("location").textContent = name || "Grid cell " + x + ", " + y;
    get("local").hidden = false;
    get("figures").hidden = get("explain").hidden = true;
    get("duration").textContent = years ? "Underwater for about " + fmt(years) +
      " years · Up to " + fmt(maximum) + " m deep" : "This ground stays dry throughout the model.";
    get("dates").textContent = years ? intervals.length + (intervals.length === 1 ? " wet period" : " wet periods") +
      " · First wet " + formatAge(intervals[0][0]) + " · Last wet " + formatAge(intervals.at(-1)[1]) : "";
    const line = profile.map(([age, d]) => (350 * (35000 - age) / 35076).toFixed(2) + "," +
      (58 - 55 * d / Math.max(1, maximum)).toFixed(2)).join("L");
    get("depth").setAttribute("d", "M0 58L" + line + "L350 58Z");
    get("pin").firstElementChild.textContent = years ? "Up to " + fmt(maximum) + " m of water" : "";
    view.select(location);
    updateLocal();
  }
  for (const name of Object.keys(data.info.sites)) get("sites").add(new Option(name, name));
  get("sites").onchange = () => {
    const name = get("sites").value;
    if (!name) return clear();
    const [x, y] = data.info.sites[name];
    inspect(x, y, name);
    // Look toward the Wasatch from the west, close enough to read the depth pole.
    const outlet = name in data.route.sites || name === "Red Rock Pass";
    const close = outlet ? { dist: .11 } : { dist: .03, yaw: 248, pitch: 21 };
    move({ ...presets[mode], ...(mode === "view" ? { dist: .2 } : close), dx: x - data.info.cols / 2, dy: y - data.info.rows / 2 });
  };
  get("clear").onclick = clear;

  function setMode(next) {
    mode = next;
    const deep = mode === "deep", weight = mode === "weight";
    for (const id of Object.keys(presets)) get(id).setAttribute("aria-pressed", String(mode === id));
    view.mode(mode === "view");
    get("section").hidden = !deep;
    get("outline").hidden = deep;
    get("sagkey").hidden = !weight;
    get("sites").hidden = deep || weight || tourTime !== null;
    document.body.classList.toggle("touring", tourTime !== null);
    document.querySelector(".hint").textContent = deep ? "Height shows time · Drag to rotate" : weight ? "Drag to rotate" :
      (mode === "view" ? "Drag to pan" : "Drag to rotate") + " · Click for water history";
    if (!deep && get("slice").checked) {
      get("slice").checked = false;
      section();
    }
    if ((deep || weight) && location) clear();
    get("explain").hidden = weight || deep || Boolean(location);
  }
  function interrupt() {
    const wasTour = tourTime !== null;
    const moving = animation || transition;
    tourTime = null;
    stop();
    get("exit").hidden = true;
    document.body.classList.remove("touring");
    get("sites").hidden = mode === "deep" || mode === "weight";
    const now = view.currentPose();
    if (Math.abs(now.lift - presets[mode].lift) + Math.abs(now.raise - presets[mode].raise) > .001) {
      show(frame, undefined, presets[mode]);
    } else if (wasTour || moving) view.finish();
  }
  function move(to) {
    followingOutlet = false;
    const from = view.currentPose();
    const start = performance.now();
    function step(now) {
      const t = reduced.matches ? 1 : Math.min(1, Math.max(0, (now - start) / 1350));
      if (t === 1) transition = 0;
      show(frame, undefined, fly(from, to, t));
      if (t < 1) transition = requestAnimationFrame(step);
    }
    transition = requestAnimationFrame(step);
  }
  function choose(id) {
    interrupt();
    if (id === "deep" && mode !== "deep") frame = 1055;
    if (id === "weight" && mode !== "weight") frame = 384;
    initial = false;
    setMode(id);
    move(presets[id]);
  }
  for (const id of Object.keys(presets)) get(id).onclick = () => choose(id);
  function section() {
    const on = get("slice").checked;
    get("plane").disabled = !on;
    view.cut(on, Number(get("plane").value));
  }
  get("slice").onchange = () => { interrupt(); section(); };
  get("plane").oninput = section;

  function frameFor(age) {
    if (age <= -76) return 1055;
    if (age === 18200) return 456;
    if (age === 18199) return 552;
    let a = 0, b = steps.length - 1;
    while (b > a + 1) {
      const mid = (a + b) >> 1;
      if (steps[mid][0] > age) a = mid;
      else b = mid;
    }
    return Math.abs(steps[a][0] - age) < Math.abs(steps[b][0] - age) ? a : b;
  }
  function tourAt(seconds) {
    followingOutlet = false;
    tourTime = Math.min(LENGTH, Math.max(0, seconds));
    const { shot, age } = tourShot(tourTime);
    const next = shot.lift > .01 ? "deep" : shot.raise > .01 ? "weight" : "lake";
    if (next !== mode) setMode(next);
    const exact = data.at(age);
    show(frameFor(age), undefined, shot, exact);
    if (tourTime >= 42 && tourTime < 47) {
      get("event").textContent = "Red Rock Pass";
      get("summary").textContent = "Just north of the pass, the lake spilled over a low divide near Zenda. Blue marks the approximate route down Marsh Creek valley.";
    }
    if (tourTime >= 82 && next === "weight") {
      get("event").textContent = "The ground springs back";
      get("summary").textContent = "As the water left, the land rose. It rose most where the lake was deepest, so the old shoreline is no longer level.";
    }
    if (tourTime >= 94) get("event").textContent = "35,000 years in one solid";
    if (touring) get("tour").textContent = "Ⅱ  Pause · " + Math.floor(tourTime) + " / " + LENGTH + " s";
  }
  function beginTour() {
    if (touring) { stop(); view.finish(); return; }
    stop();
    if (tourTime === null) {
      clear();
      tourTime = 0;
      setMode("lake");
      get("exit").hidden = false;
      get("sites").hidden = true;
    }
    const start = performance.now() - tourTime * 1000;
    touring = true;
    play.setAttribute("aria-label", "Pause tour");
    play.querySelector("path").setAttribute("d", "M5 4h5v16H5ZM14 4h5v16h-5Z");
    let previous = -1;
    function tick(now) {
      const t = Math.max(0, (now - start) / 1000);
      const still = stills.find(s => s <= t);
      const time = reduced.matches ? still : t;
      if (time !== previous) {
        tourAt(time);
        if (reduced.matches) view.finish();
      }
      previous = time;
      if (t < LENGTH) animation = requestAnimationFrame(tick);
      else {
        tourTime = null;
        stop();
        get("exit").hidden = true;
        document.body.classList.remove("touring");
        view.finish();
      }
    }
    animation = requestAnimationFrame(tick);
  }
  get("tour").onclick = beginTour;
  get("exit").onclick = () => choose("lake");
  play.onclick = () => {
    if (tourTime !== null) return beginTour();
    if (animation) { stop(); view.finish(); return; }
    if (initial || frame >= 1055) show(0);
    initial = false;
    run(1055);
  };
  timeline.oninput = () => { interrupt(); initial = false; show(Number(timeline.value)); };
  buttons.forEach(button => button.onclick = () => {
    interrupt();
    initial = false;
    const step = Number(button.dataset.step);
    if (step === 456 && reduced.matches) {
      followingOutlet = mode !== "deep";
      show(551, undefined, followingOutlet ? outletPose() : undefined);
    } else {
      show(step);
      if (step === 456) run(551, mode !== "deep");
    }
  });
  get("labels").onclick = () => {
    const off = get("map").classList.toggle("unlabeled");
    get("labels").setAttribute("aria-pressed", String(!off));
    view.finish();
  };
  get("compare").onchange = event => view.lines(event.target.checked);
  get("in").onclick = () => view.zoom(1.3);
  get("out").onclick = () => view.zoom(.77);
  get("reset").onclick = () => choose(mode);
  document.addEventListener("visibilitychange", () => { if (document.hidden && animation) { stop(); view.finish(); } });
  window.bonneville = {
    probe: data.probe,
    seekTour(seconds) {
      if (!Number.isFinite(seconds)) throw RangeError("Invalid tour time");
      stop();
      clear();
      tourTime = 0;
      setMode("lake");
      get("exit").hidden = false;
      get("tour").textContent = "▶  Resume tour";
      tourAt(seconds);
    },
    levels: () => [...levels],
    setLevel(i) {
      if (!Number.isInteger(i) || !(i in levels)) throw RangeError("Unknown lake level");
      stop();
      show(frame, levels[i]);
    },
    view,
    stats() {
      const { H, cells, area_km2, volume_km3 } = current;
      return { H, cells, area_km2, volume_km3 };
    }
  };
  setMode("lake");
  await view.ready;
  show(frame, undefined, presets.lake);
  view.draw();
  document.body.classList.add("ready");
  get("status").hidden = true;
  get("tour").disabled = get("sites").disabled = false;
  timeline.disabled = play.disabled = false;
}

start().catch(error => {
  console.error(error);
  const image = new Image();
  image.id = "static";
  image.src = "/assets/images/bonneville-highstand.jpg";
  image.alt = "Lake Bonneville at its highstand across western Utah and into Idaho and Nevada";
  get("map").replaceChildren(image);
  document.querySelector(".actions").hidden = document.querySelector(".views").hidden = true;
  document.body.classList.add("ready");
  document.querySelector(".timeline").textContent = "Still view of the highstand. The interactive map needs WebGL 2 and the basin data.";
});