// What the page says and how it finds things. Nothing here touches the document, so the tests can run it.
import { LIMIT, STEP } from "./model.js";

const COUNT = ["none", "one", "two", "three", "four", "all five"];
export const clock = m => m > LIMIT ? "over 5 h" : [Math.floor(m / 60) && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(" ") || "0 min";
export const spoken = m => clock(m).replace(/\bh\b/, m >= 60 && m < 120 ? "hour" : "hours").replace("min", "minutes");
export const step = m => Math.max(0, Math.min(LIMIT, Math.floor(m / STEP + 1e-6) * STEP));
export const percent = v => v < .01 ? "fewer than 1%" : `${Math.round(v * 100)}%`;
export const slug = name => plain(name).replace(/ /g, "-");
export const plain = text => text.normalize("NFD").replace(/[\u0300-\u036f.'’]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/^saint\b/, "st");

// The share of Utahns in reach at a step: all five parks when park is -1, otherwise that park.
export function shares(land, reach) {
  const steps = Array.from({ length: LIMIT / STEP + 1 }, (_, i) => i * STEP);
  return [
    steps.map(m => land.share(m)[4]),
    ...land.parks.map(name => steps.map(m => (reach.people_within_by_park[name][m] ?? 0) / reach.population_2020))
  ];
}
// How much of that share arrives at each step, for the chart.
export const arrivals = list => list.slice(1).map((v, i) => Math.max(0, v - list[i]));

// The line under the title, in parts: [text, strong].
export function finding(m, share, park) {
  const goal = park ? park : "all five parks";
  if (m < STEP) return [["Raise the drive time to see how many Utahns can reach "], [goal + "."]];
  if (!share) return [["No one in Utah can reach "], [`${goal} within `], [clock(m), true], ["."]];
  const p = percent(share);
  return [["Within "], [clock(m), true], [", "], [p, true], [` of Utahns can reach ${goal}.`]];
}
export function fromPlace(m, times, name) {
  const n = times.filter(t => t <= m).length, near = Math.min(...times);
  const from = [[name, true]];
  if (n) return [["From "], ...from, [", "], [n === 5 ? "all five parks" : `${COUNT[n]} of the five parks`, true], [` ${n === 1 ? "is" : "are"} within ${clock(m)}.`]];
  if (near > LIMIT) return [["From "], ...from, [", every park is over 5 h away."]];
  return [["From "], ...from, [", the closest park is "], [clock(near), true], [" away."]];
}

const list = names => names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
// What height and the lights mean. over: the parks more than 5 hours from the chosen place, which leaves it on the flat land.
export function means({ hours, park = null, name = null, over = [] }) {
  if (!hours) return "Height is elevation, exaggerated. Each light is 250 Utahns.";
  if (over.length) return `${name} is over 5 h from ${over.length === 5 ? "all five parks" : list(over)}, so it is on the flat land beside the raised part.`;
  return `Height is the time to ${park ?? "the farthest park"}. The flat land is over 5 h from ${park ? "it" : "at least one"}. Each light is 250 Utahns.`;
}

// A town whose name starts with the words comes first, then one with a later word that does, then any match. Larger towns break ties.
export function search(towns, text, limit = 6) {
  const q = plain(text);
  const rank = name => { const n = plain(name); return n.startsWith(q) ? 0 : n.includes(" " + q) ? 1 : q.length > 2 && n.includes(q) ? 2 : 3; };
  return towns.map((t, i) => ({ i, t, r: q ? rank(t.name) : 0 })).filter(o => o.r < 3)
    .sort((a, b) => a.r - b.r || b.t.people - a.t.people).slice(0, limit).map(o => o.i);
}

export const FIRST = { minutes: 270, park: -1, town: null, at: null, hours: true };
export function readHash(hash, parks, towns) {
  const q = new URLSearchParams(hash.replace(/^#/, "")), state = { ...FIRST };
  const m = Number(q.get("t"));
  if (q.get("t") && Number.isFinite(m)) state.minutes = step(Math.round(m / STEP) * STEP);
  state.park = parks.findIndex(name => slug(name) === q.get("park"));
  const town = towns.findIndex(t => slug(t.name) === q.get("town"));
  if (town >= 0) state.town = town;
  else if (/^-?\d{1,3}(\.\d+)?,-?\d{1,3}(\.\d+)?$/.test(q.get("at") ?? "")) state.at = q.get("at").split(",").map(Number);
  state.hours = q.get("shape") !== "ground";
  return state;
}
export function writeHash(state, parks, towns) {
  const out = [];
  if (step(state.minutes) !== FIRST.minutes) out.push(`t=${step(state.minutes)}`);
  if (state.park >= 0) out.push(`park=${slug(parks[state.park])}`);
  if (state.town !== null) out.push(`town=${slug(towns[state.town].name)}`);
  else if (state.at) out.push(`at=${state.at.map(v => Math.round(v * 10) / 10).join(",")}`);
  if (!state.hours) out.push("shape=ground");
  return out.length ? "#" + out.join("&") : "";
}

// Latitude and longitude to the scene's kilometers: Albers, center 40° N 112° W, parallels 34° and 46°, NAD83.
const A = 6378.137, E2 = 0.00669438002290, E = Math.sqrt(E2), RAD = Math.PI / 180;
const m = p => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
const q = p => { const s = E * Math.sin(p); return (1 - E2) * (Math.sin(p) / (1 - s * s) - Math.log((1 - s) / (1 + s)) / (2 * E)); };
const P1 = 34 * RAD, P2 = 46 * RAD, N = (m(P1) ** 2 - m(P2) ** 2) / (q(P2) - q(P1)), C = m(P1) ** 2 + N * q(P1);
const rho = p => A * Math.sqrt(C - N * q(p)) / N, R0 = rho(40 * RAD);
export function albers(lat, lon) {
  const r = rho(lat * RAD), a = N * (lon + 112) * RAD;
  return [r * Math.sin(a), R0 - r * Math.cos(a)];
}

// The posted list from the 2D map, used until routes.json arrives.
export const townList = rows => rows.map(([name, lat, lon, people, times]) => {
  const [x, y] = albers(lat, lon);
  return { name, x, y, people, times };
});
export const minutesOf = times => times.map(t => t ?? Infinity);
export function nearest(towns, [x, y]) {
  let best = -1, km = Infinity;
  towns.forEach((t, i) => { const d = Math.hypot(t.x - x, t.y - y); if (d < km) { km = d; best = i; } });
  return { i: best, km };
}
