import { get, load } from "/projects/holmes-zion-3d/model.js";
import { LABELS, PLACES, SHEETS } from "./places.js";

const $ = id => document.getElementById(id);
const root = $("view"), ask = new URLSearchParams(location.search), small = Math.min(innerWidth, innerHeight) < 700 || (navigator.deviceMemory ?? 8) < 4;
document.body.classList.toggle("shot", ask.has("shot"));

const details = $("details");
$("about").onclick = () => details.showModal();
$("close").onclick = () => details.close();
details.onclick = e => { if (e.target === details) details.close(); };

const press = (button, on) => button.setAttribute("aria-pressed", on);
const clock = h => { const m = Math.round(h * 60), at = Math.floor(m / 60); return `${(at + 11) % 12 + 1}:${String(m % 60).padStart(2, "0")} ${at < 12 ? "a.m." : "p.m."}`; };
const POINTS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const compass = b => POINTS[Math.round(b / 45) % 8];
const FIRST = 83, SPAN = 260; // bearings that the strip covers
// Degrees along the strip. Bearings behind the viewer count as the nearer end.
const along = b => Math.min(SPAN, Math.max(0, (b - FIRST + 410) % 360 - 50));

function fail(error) {
  console.error(error);
  document.body.classList.remove("ready");
  document.body.classList.add("failed");
  $("load").hidden = false;
  $("load").innerHTML = "The scene did not load. It needs a browser with WebGL 2.<br><a href=\"https://www.loc.gov/resource/g4332gm.gnp00002/?sp=16\">The Library of Congress has the three sheets.</a>";
}

try {
  const { DATA, site, surfaces } = await import("./site.js");
  const [model, packed, { stage }] = await Promise.all([load(part => { $("load").textContent = `Loading the canyon… ${Math.round(part * 100)}%`; }, DATA), get("layers.gz", "", DATA), import("/projects/holmes-zion-3d/viewer.js")]);
  model.layers = surfaces(model.info.layers, packed);
  const spot = Object.fromEntries(model.info.places.map(p => [p.name, [p.x, p.y]]));
  const { sheets } = model.info, stops = [...SHEETS, ...PLACES], buttons = [];
  let here = "east", side = null, wanted = null, share = .5, bearing = 0, chosen = ask.has("time"), shifts = 0;
  const onRim = () => SHEETS.some(s => s.id === here);

  // The strip shows which way the view faces. On the rim, the button of the sheet in view is marked.
  function moved(pose) {
    const [wide, tall] = view?.size ?? [1, 1], across = pose.bend > .5 ? 2 * pose.half * wide / tall : 40;
    bearing = (pose.turn % 360 + 360) % 360;
    $("window").style.left = ((bearing - across / 2 - FIRST) / SPAN) * 100 + "%";
    $("window").style.width = across / SPAN * 100 + "%";
    $("strip").setAttribute("aria-valuenow", Math.round(FIRST + along(bearing)));
    $("strip").setAttribute("aria-valuetext", `${Math.round(bearing)} degrees, ${compass(bearing)}`);
    const now = onRim() ? facing()?.id : here;
    for (const b of buttons) b.setAttribute("aria-current", b.dataset.id === now);
  }
  const facing = () => SHEETS[sheets.findIndex(([left, right]) => bearing >= left - 5 && bearing < right + 4)];
  // After a turn by hand, the text and the light follow the sheet in view.
  function follow() {
    if (!onRim() || view.flying) return;
    const sheet = facing();
    $("text").textContent = sheet?.text ?? "The three sheets leave out this side, toward the plateau behind the point.";
    if (!sheet || sheet.id === here) return;
    here = sheet.id;
    if (!chosen) shift(sheet.hour);
  }
  let view = null;
  view = stage(root, model, { small, site, moved });
  view.setLift(1.25);
  view.setLabels(LABELS.map(l => { const [x, y] = l.spot ?? spot[l.at ?? l.name]; return { ...l, x, y }; }));

  const target = p => SHEETS.includes(p) ? view.crest(p.id) : (([x, y]) => view.around({ x, y, ...p.view }))(p.spot ?? spot[p.at]);
  function go(id, seconds) {
    const p = stops.find(q => q.id === id) ?? stops[0];
    here = p.id;
    // The sheets only fit the view from the rim, so going elsewhere also calls off sheets that are still loading.
    if (!onRim() && wanted === "sheets") wanted = side;
    if (!onRim() && side === "sheets") {
      const later = wanted === "today";
      compare(null);
      if (later) choose("today");
    }
    view.go(() => target(p), seconds);
    $("text").textContent = p.text;
    if (p.hour && !chosen) shift(p.hour);
  }
  for (const p of stops) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: p.name });
    b.dataset.id = p.id;
    b.onclick = () => go(p.id);
    $(SHEETS.includes(p) ? "looks" : "places").append(b);
    buttons.push(b);
  }
  $("in").onclick = () => view.zoom(.75);
  $("out").onclick = () => view.zoom(1 / .75);
  $("reset").onclick = () => go(here, 1.6);

  // Turn on the rim toward a bearing, or go back to the rim first.
  function face(b) {
    const { half, turn } = view.pose, [, tall] = view.size;
    if (!onRim()) go(b < 164 ? "east" : b < 253 ? "south" : "west");
    else view.turn(((turn - b + 540) % 360 - 180) * tall / (2 * half), 0);
  }
  const strip = $("strip"), point = e => { const box = strip.getBoundingClientRect(); face(FIRST + SPAN * Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))); };
  strip.onpointerdown = e => { strip.setPointerCapture(e.pointerId); point(e); };
  strip.onpointermove = e => { if (strip.hasPointerCapture(e.pointerId) && onRim()) point(e); };
  strip.onkeydown = e => {
    const by = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -45, PageUp: 45, Home: -SPAN, End: SPAN }[e.key];
    if (by) { face(FIRST + Math.min(SPAN, Math.max(0, along(bearing) + by))); e.preventDefault(); }
  };
  for (const e of [strip, root.querySelector("canvas")]) for (const type of ["pointerup", "keyup"]) e.addEventListener(type, () => requestAnimationFrame(() => requestAnimationFrame(follow)));

  // Two pictures side by side with a line to drag between them.
  function slide(part) {
    share = Math.min(1, Math.max(0, part));
    $("split").style.left = share * 100 + "%";
    $("split").setAttribute("aria-valuenow", Math.round(share * 100));
    view.compare(side && (side === "sheets" ? "plate" : side), share);
  }
  async function compare(next) {
    wanted = next;
    if (next === "sheets") await view.plate(new URL("sheets.webp", DATA).href);
    if (next === "today") await view.aerial(new URL("today.webp", DATA).href);
    if (wanted !== next) return;
    side = next;
    press($("sheets"), side === "sheets");
    press($("today"), side === "today");
    $("split").hidden = !side;
    $("left").textContent = side === "sheets" ? "Holmes, 1882" : "Drawn from data";
    $("right").textContent = side === "sheets" ? "Drawn from data" : "Today";
    view.names(side !== "sheets");
    if (side === "sheets" && !onRim()) go("east");
    slide(share < .05 || share > .95 ? .5 : share);
  }
  const choose = name => compare(wanted !== name ? name : side === name ? null : side).catch(error => {
    console.error(error);
    if (wanted !== name) return;
    wanted = side;
    $("text").textContent = "That picture did not load. The rest of the page still works.";
  });
  $("sheets").onclick = () => choose("sheets");
  $("today").onclick = () => choose("today");
  const split = $("split");
  split.onpointerdown = e => { split.setPointerCapture(e.pointerId); };
  split.onpointermove = e => { if (split.hasPointerCapture(e.pointerId)) { const box = root.getBoundingClientRect(); slide((e.clientX - box.left) / box.width); } };
  split.onkeydown = e => {
    const by = { ArrowLeft: -.02, ArrowDown: -.02, ArrowRight: .02, ArrowUp: .02, PageDown: -.1, PageUp: .1, Home: -1, End: 1 }[e.key];
    if (by) { slide(share + by); e.preventDefault(); }
  };

  const lifts = [...document.querySelectorAll("[data-lift]")];
  for (const b of lifts) b.onclick = () => { for (const o of lifts) press(o, o === b); view.setLift(+b.dataset.lift); };
  const stones = [...document.querySelectorAll("[data-stone]")];
  for (const b of stones) b.onclick = () => { press(b, b.getAttribute("aria-pressed") !== "true"); view.stones(...stones.map(o => +(o.getAttribute("aria-pressed") === "true"))); };
  function sun(h) { $("hour").textContent = clock(h); $("sun").setAttribute("aria-valuetext", clock(h)); view.setSun(h); }
  // Each sheet starts with its own light, until someone picks a time.
  function shift(to) {
    const from = +$("sun").value, start = performance.now(), run = ++shifts, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(function step(now) {
      if (run !== shifts) return;
      const t = still ? 1 : Math.min(1, Math.max(0, (now - start) / 1200));
      $("sun").value = from + (to - from) * t * t * (3 - 2 * t);
      sun(+$("sun").value);
      if (t < 1) requestAnimationFrame(step);
    });
  }
  $("sun").oninput = () => { chosen = true; shifts++; sun(+$("sun").value); };
  $("sun").value = ask.get("time") ?? stops.find(p => p.id === ask.get("place"))?.hour ?? site.hour;
  sun(+$("sun").value);
  $("again").onclick = () => view.begin();

  root.addEventListener("lost", () => fail(Error("The graphics card stopped")));
  $("load").hidden = true;
  document.body.classList.add("ready");
  go(ask.get("place") ?? "east", .01);
  if (!ask.has("place") && !ask.has("shot")) view.begin();
  if (ask.has("compare")) choose(ask.get("compare"));
  window.scene = view;
} catch (error) { fail(error); }
