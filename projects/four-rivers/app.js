import { FT, acresAt, fromKey, list, load, toKey } from "./model.js";
import { rivers } from "./rivers.js";
import { ease, stage } from "./scene.js";

const get = id => document.getElementById(id);
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const IDLE = .1; // m, enough to fill the channel when the water has not risen
const names = Object.keys(rivers);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let view, facts, current, info, feet = 0, busy = "", turnOf = 0;

function setWater(value, fromSlider) {
  feet = Math.min(30, Math.max(0, value));
  view.uniforms.uWater.value = Math.max(IDLE, feet * FT);
  if (!fromSlider) get("water").value = Math.round(toKey(feet) * 1000);
  const shown = feet < 10 ? Math.round(feet * 10) / 10 : Math.round(feet);
  get("rise").textContent = shown ? "+" + shown + " ft" : "River level";
  get("rise-m").textContent = shown ? "+" + (feet * FT).toFixed(1) + " m" : "on the day of the survey";
  const start = acresAt(info, 1), more = acresAt(info, Math.max(1, feet)) - start;
  get("area").textContent = feet <= 1 ? "None yet" : whole.format(more < 1000 ? Math.round(more / 10) * 10 : Math.round(more / 100) * 100) + " acres";
  get("water").setAttribute("aria-valuetext", shown ? shown + " feet above the river" : "River level");
  document.documentElement.style.setProperty("--at", toKey(feet));
  view.wake();
}

// The running animation, if any, belongs to one button. Any other input ends it.
function finish() {
  busy = "";
  get("raise").textContent = "Raise the water";
  get("fly").textContent = "Fly the river";
  get("trip").hidden = true;
  document.body.classList.remove("flying");
}
function halt() {
  view.stop();
  finish();
}

function raise() {
  if (busy === "raise") return halt();
  halt();
  busy = "raise";
  get("raise").textContent = "Stop";
  const from = feet > 29.5 ? 0 : feet, a = toKey(from);
  view.animate(11 * (1 - a) + 1, t => setWater(fromKey(a + (1 - a) * t)), finish);
}

function fly() {
  if (busy === "fly") {
    halt();
    return view.go(view.home());
  }
  halt();
  busy = "fly";
  get("fly").textContent = "Stop flying";
  document.body.classList.add("flying");
  const at = view.flight(), from = view.pose(), first = at(0), lead = 2.6, seconds = 2.1 * info.miles;
  get("trip").hidden = false;
  get("trip").style.bottom = innerWidth > 900 ? "" : `${innerHeight - get("deck").getBoundingClientRect().top + 10}px`;
  view.animate(lead + seconds, t => {
    const now = t * (lead + seconds), spot = at(Math.max(0, (now - lead) / seconds));
    view.place(now < lead ? view.between(from, first.view, ease(now / lead)) : spot.view);
    view.wake();
    get("trip").textContent = "River mile " + Math.round(spot.mile) + " · water at " + whole.format(spot.level / FT) + " ft";
  }, () => {
    finish();
    // With reduced motion the flight is a jump to its end, so stay there.
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) view.go(view.home(), 3);
  });
}

function ground(real) {
  halt();
  get("relative").setAttribute("aria-pressed", String(!real));
  get("plain").setAttribute("aria-pressed", String(real));
  document.body.classList.toggle("plain", real);
  get("mode-text").textContent = real
    ? "This is ordinary elevation. The valley slopes with the river, so color mostly shows how far downstream you are, and the old channels fade."
    : "The river is zero everywhere, so the slope of the valley is gone and low ground stands out.";
  const { uTilt, uTone } = view.uniforms, tilt = uTilt.value, tone = uTone.value;
  view.animate(1.8, t => {
    uTilt.value = tilt + ((real ? 1 : 0) - tilt) * ease(t);
    uTone.value = tone + ((real ? 0 : 1) - tone) * ease(t);
    view.wake();
  });
}

async function open(name) {
  const mine = ++turnOf;
  if (view) halt();
  current = name;
  const river = rivers[name];
  info = facts[name];
  for (const button of document.querySelectorAll("#rivers button")) {
    if (button.dataset.river === name) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
  get("name").textContent = river.name;
  get("where").textContent = river.where;
  get("text").textContent = river.text;
  get("more").replaceChildren();
  if (river.link) {
    const link = document.createElement("a");
    [link.href, link.textContent] = river.link;
    get("more").append(link, " · ");
  }
  const poster = document.createElement("a");
  poster.href = "/assets/images/" + river.poster + ".jpg";
  poster.textContent = "See the poster";
  get("more").append(poster);
  const style = document.documentElement.style, colors = river.ramp.split(" ").map(c => "#" + c);
  style.setProperty("--ramp", "linear-gradient(90deg, " + colors.join(", ") + ")");
  style.setProperty("--back", colors.at(-1));
  style.setProperty("--river", colors[0]);
  get("load").hidden = false;
  get("load").textContent = "Loading the " + river.name + "…";
  const data = await load(name, info);
  if (mine !== turnOf) return; // another river was chosen while this one loaded
  layout();
  view.open(data, river);
  setWater(0);
  get("load").hidden = true;
  document.body.classList.add("ready");
  history.replaceState(null, "", name === names[0] ? location.pathname : "?river=" + name);
}

function tip(spot, x, y) {
  const box = get("tip");
  box.hidden = !spot;
  if (!spot) return;
  const up = spot.above / FT, reach = spot.join;
  const height = up < .5 ? "At river level" : (up < 30 ? Math.round(up) : whole.format(Math.round(up / 5) * 5)) + " ft above the river";
  const water = reach === 255 ? "Beyond the reach of a 40 ft rise" : up < feet && reach > Math.max(1, Math.ceil(feet)) ? "Low, but cut off from the river until +" + reach + " ft"
    : reach <= 1 ? "In or beside the channel" : "Water arrives at about +" + reach + " ft";
  box.replaceChildren(Object.assign(document.createElement("strong"), { textContent: height }),
    document.createElement("br"), water, document.createElement("br"), "Ground at " + whole.format((spot.river + spot.above) / FT) + " ft");
  box.style.left = Math.min(x + 16, innerWidth - 250) + "px";
  box.style.top = Math.max(70, y - 20) + "px";
}

// Tell the scene which part of the window no panel covers.
function layout() {
  const card = get("card").getBoundingClientRect(), deck = get("deck").getBoundingClientRect(), wide = innerWidth > 900;
  view.room({ left: wide ? card.right + 30 : 26, right: innerWidth - (wide ? 90 : 70), top: wide ? 92 : card.bottom + 26, bottom: deck.top - 26 });
  // On a phone the zoom buttons go below the card, whose height depends on the river.
  document.querySelector(".tools").style.top = innerWidth > 420 ? "" : `${card.bottom + 10}px`;
}

async function start() {
  facts = await list();
  view = stage(get("map"), { touched: () => { if (busy) finish(); get("tip").hidden = true; }, hovered: tip });
  for (const name of names) {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: rivers[name].name.replace(" River", "") });
    button.dataset.river = name;
    button.onclick = () => open(name).catch(fail);
    get("rivers").append(button);
  }
  get("water").oninput = event => { if (busy) halt(); setWater(fromKey(event.target.value / 1000), true); };
  get("raise").onclick = raise;
  get("fly").onclick = fly;
  get("relative").onclick = () => ground(false);
  get("plain").onclick = () => ground(true);
  get("in").onclick = () => { halt(); view.zoom(.75); };
  get("out").onclick = () => { halt(); view.zoom(1.33); };
  get("reset").onclick = () => { halt(); view.go(view.home()); };
  get("about").onclick = () => get("details").showModal();
  get("close").onclick = () => get("details").close();
  addEventListener("resize", layout);
  document.addEventListener("visibilitychange", () => { if (document.hidden && busy) halt(); });
  layout();
  const asked = new URLSearchParams(location.search).get("river");
  await open(names.includes(asked) ? asked : names[0]);
  window.fourRivers = { view, setWater, open, ground, info: () => info };
}
function fail(error) {
  console.error(error);
  document.body.classList.add("failed");
  get("load").hidden = false;
  get("load").textContent = "The 3D map could not open here. The posters show the same four rivers.";
}
start().catch(fail);
