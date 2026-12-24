import { load } from "./model.js";
import { LABELS, PLACES } from "./places.js";

const $ = id => document.getElementById(id);
const root = $("view"), ask = new URLSearchParams(location.search), small = Math.min(innerWidth, innerHeight) < 700 || (navigator.deviceMemory ?? 8) < 4;
const DATA = new URL("./data/", import.meta.url), START = 9.5;
document.body.classList.toggle("shot", ask.has("shot"));

const details = $("details");
$("about").onclick = () => details.showModal();
$("close").onclick = () => details.close();
details.onclick = e => { if (e.target === details) details.close(); };

const press = (button, on) => button.setAttribute("aria-pressed", on);
const clock = h => { const m = Math.round(h * 60), at = Math.floor(m / 60); return `${(at + 11) % 12 + 1}:${String(m % 60).padStart(2, "0")} ${at < 12 ? "a.m." : "p.m."}`; };

function fail(error) {
  console.error(error);
  document.body.classList.remove("ready");
  document.body.classList.add("failed");
  $("load").hidden = false;
  $("load").innerHTML = "The scene did not load. It needs a browser with WebGL 2.<br><a href=\"/notes/holmes-zion-panorama/\">The Day 6 map shows the same view.</a>";
}

try {
  const [model, { stage }] = await Promise.all([load(part => { $("load").textContent = `Loading the terrain… ${Math.round(part * 100)}%`; }), import("./viewer.js")]);
  const spot = Object.fromEntries(model.info.places.map(p => [p.name, [p.x, p.y]]));
  let here = "crest", side = null, wanted = null, share = .5, line = false;
  const view = stage(root, model, { small });
  view.setLift(1.25);
  view.setLabels(LABELS.map(l => { const [x, y] = l.spot ?? spot[l.at ?? l.name]; return { ...l, x, y }; }));

  const target = p => p.id === "crest" ? view.crest() : (([x, y]) => view.around({ x, y, ...p.view }))(p.spot ?? spot[p.at]);
  function go(id, seconds) {
    const p = PLACES.find(q => q.id === id) ?? PLACES[0];
    // The plate only fits Holmes’s view, so going elsewhere also calls off a plate that is still loading.
    if (p.id !== "crest" && wanted === "plate") wanted = side;
    here = p.id;
    if (here !== "crest" && side === "plate") compare(null);
    if (here !== "crest" && line) skyline(false);
    view.go(() => target(p), here, seconds);
    $("text").textContent = p.text;
    for (const b of $("places").children) b.setAttribute("aria-current", b.dataset.id === here);
  }
  for (const p of PLACES) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: p.name });
    b.dataset.id = p.id;
    b.onclick = () => go(p.id);
    $("places").append(b);
  }
  $("in").onclick = () => view.zoom(.75);
  $("out").onclick = () => view.zoom(1 / .75);
  $("reset").onclick = () => go(here, 1.6);

  // Two pictures side by side with a line to drag between them.
  function slide(part) {
    share = Math.min(1, Math.max(0, part));
    $("split").style.left = share * 100 + "%";
    $("split").setAttribute("aria-valuenow", Math.round(share * 100));
    view.compare(side, share);
  }
  async function compare(next) {
    wanted = next;
    if (next === "plate") await view.plate(new URL("plate.webp", DATA).href);
    if (next === "today") await view.aerial(new URL("today.webp", DATA).href);
    if (wanted !== next) return;
    side = next;
    press($("plate"), side === "plate");
    press($("today"), side === "today");
    $("split").hidden = !side;
    $("left").textContent = side === "plate" ? "Holmes, 1882" : "Drawn from data";
    $("right").textContent = side === "plate" ? "Drawn from data" : "Today";
    view.names(side !== "plate");
    if (side === "plate" && here !== "crest") go("crest");
    slide(share < .05 || share > .95 ? .5 : share);
  }
  const choose = name => compare(wanted !== name ? name : side === name ? null : side).catch(error => {
    console.error(error);
    if (wanted !== name) return;
    wanted = side;
    $("text").textContent = "That picture did not load. The rest of the page still works.";
  });
  $("plate").onclick = () => choose("plate");
  $("today").onclick = () => choose("today");
  const split = $("split");
  split.onpointerdown = e => { split.setPointerCapture(e.pointerId); };
  split.onpointermove = e => { if (split.hasPointerCapture(e.pointerId)) { const box = root.getBoundingClientRect(); slide((e.clientX - box.left) / box.width); } };
  split.onkeydown = e => {
    const by = { ArrowLeft: -.02, ArrowDown: -.02, ArrowRight: .02, ArrowUp: .02, PageDown: -.1, PageUp: .1, Home: -1, End: 1 }[e.key];
    if (by) { slide(share + by); e.preventDefault(); }
  };
  function skyline(on) {
    line = on;
    press($("skyline"), on);
    view.skyline(on);
    if (on && here !== "crest") go("crest");
  }
  $("skyline").onclick = () => skyline(!line);

  const lifts = [...document.querySelectorAll("[data-lift]")];
  for (const b of lifts) b.onclick = () => { for (const o of lifts) press(o, o === b); view.setLift(+b.dataset.lift); };
  const stones = [...document.querySelectorAll("[data-stone]")];
  for (const b of stones) b.onclick = () => { press(b, b.getAttribute("aria-pressed") !== "true"); view.stones(...stones.map(o => +(o.getAttribute("aria-pressed") === "true"))); };
  function sun(h) { $("hour").textContent = clock(h); $("sun").setAttribute("aria-valuetext", clock(h)); view.setSun(h); }
  $("sun").oninput = () => sun(+$("sun").value);
  $("sun").value = ask.get("time") ?? START;
  sun(+$("sun").value);
  $("again").onclick = () => view.begin();

  root.addEventListener("lost", () => fail(Error("The graphics card stopped")));
  $("load").hidden = true;
  document.body.classList.add("ready");
  if (ask.has("place")) go(ask.get("place"), .01); else { go("crest", .01); if (!ask.has("shot")) view.begin(); }
  if (ask.has("compare")) choose(ask.get("compare"));
  window.scene = view;
} catch (error) { fail(error); }
