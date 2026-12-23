import { X, Z, at, both, tall, secs, fmt, region } from "/assets/js/beneath/data.mjs";
import { fade } from "../film.mjs";

const over = (lon, lat) => { const [u, v] = at(lon, lat); return { x: X(u), z: Z(v) }; };
const AZ = 110, slice = over(-152, 60.2), rad = Math.PI / 180;

export function film({ map, data, facts, setTime, openChapter, story }) {
  const count = t => data.time.subarray(0, data.n).findLastIndex(v => v <= t) + 1, years = [9.5, 18.5], end = secs(2026) - 1;
  const denali = data.index(region.featured), chapter = key => story.findIndex(c => c.key === key);
  const [great, fault, close] = [36.8, 43.8, 53];
  // Get the shaking of 1964 now, or the first frames of that scene would come without it.
  data.shaking(data.index("official19640328033616_30"));
  let clock = "";
  return {
    title: "Beneath Alaska", address: "buschbrian.github.io", length: 57.6, out: region.view.out, end: close + 0.2, key: [9.5, great - 0.2], dips: [great, fault, close],
    depths: [0, 50, 100, 150], credit: "Alaska DGGS faults",
    scenes: [
      { from: 0, to: great, cut: { az: AZ, offset: Math.cos(AZ * rad) * slice.x + Math.sin(AZ * rad) * slice.z }, keys: [
        { t: 0, ...over(-153.4, 59.7), y: -30, turn: 40, tilt: 63, size: 330, lift: 0, plates: 0, cut: 1 },
        { t: 4.5, ...over(-153, 60.1), y: -40, turn: 32, tilt: 61, size: 450, lift: 0 },
        { t: 8.5, x: 0, y: -60, z: 40, turn: 24, tilt: 58, size: 1480, lift: 0 },
        { t: 11.5, x: 0, y: -90, z: 40, turn: 20, tilt: 75, size: 1330, lift: 290 },
        { t: 18.5, x: 0, y: -100, z: 20, turn: 6, tilt: 77, size: 1300, plates: 0 },
        { t: 20.3, plates: 1 },
        { t: 21.5, turn: -14 },
        { t: 27, x: -60, y: -120, z: 0, turn: -122, tilt: 77, size: 1180, lift: 290, cut: 1 },
        { t: 30.6, ...over(-153, 60), y: -130, turn: -56, tilt: 78, size: 900, lift: 0 },
        { t: 33, ...over(-151.8, 60.1), y: -135, turn: -22, tilt: 81, size: 600, cut: 0 },
        { t: great, ...over(-151.7, 60.1), y: -130, turn: -14, tilt: 80, size: 530, plates: 1, cut: 0, lift: 0 }
      ] },
      { from: great, to: fault, keys: [
        { t: great, ...over(-150.6, 59.6), y: 10, turn: 12, tilt: 70, size: 760, lift: 190 },
        { t: fault, ...over(-151.2, 58.8), y: -20, turn: 27, tilt: 68, size: 850, lift: 190 }
      ] },
      { from: fault, to: close, keys: [
        { t: fault, ...over(-146.9, 63.35), y: -20, turn: 22, tilt: 66, size: 190, land: 0 },
        { t: close, ...over(-144.9, 63), y: -25, turn: 42, tilt: 60, size: 290, land: 0 }
      ] },
      { from: close, to: 58, keys: [
        { t: close, x: 0, y: -40, z: 20, turn: 20, tilt: 74, size: 1300, lift: 290, plates: 1 },
        { t: 58, x: 0, y: -40, z: 20, turn: 13, tilt: 74, size: 1250, lift: 290, plates: 1 }
      ] }
    ],
    moments: [
      { t: 0, run() { openChapter(chapter("start")); map.show("volcanoes", true); map.uniforms.uMinMag.value = 9; setTime(end); } },
      { t: years[0], run() { map.uniforms.uMinMag.value = 0; map.uniforms.uGlow.value = end / (years[1] - years[0]) * 0.2; map.show("halo", true); } },
      { t: years[1] + 1.2, run() { map.uniforms.uGlow.value = 0; map.show("halo", false); } },
      { t: great, run() { openChapter(chapter("1964")); } },
      { t: fault, run() { openChapter(chapter("denali")); } },
      { t: close, run() { openChapter(chapter("start")); map.setFront(null); } }
    ],
    each(t) {
      if (t >= years[0] && t < years[1] + 1.2) setTime(Math.min((t - years[0]) / (years[1] - years[0]), 1) * end);
      if (t >= fault && t < close) clock = Math.round(Math.min(map.clock.value, region.slip.shown)) + " s";
    },
    captions: [
      { from: 0.6, to: 5, first: true, title: "Beneath Alaska", text: "From the Aleutian Islands to the Alaska Range" },
      { from: 9.6, to: 18.8, title: fmt(data.n) + " earthquakes, 2000–2025", text: "Magnitude 2.5 and above. Each ball is where one began." },
      { from: 19.4, to: 23.6, title: "The Pacific plate slides under Alaska", text: "The blue sheet is the plate in the USGS Slab2 model." },
      { from: 23.9, to: 29, title: "The deeper earthquakes follow it down", text: Math.round(100 * facts.within / facts.below) + "% of those that began " + both(30) + " down or deeper lie inside the plate as drawn." },
      { from: 30.4, to: great - 0.2, title: "The plate below Cook Inlet", text: "Its top is about " + both(Math.round(facts.city / 5) * 5) + " below Anchorage and " + both(Math.round(facts.redoubt / 5) * 5) + " below Redoubt." },
      { from: great + 0.4, to: fault - 0.2, title: "Good Friday 1964, magnitude 9.2", text: "Pink marks the area that broke. The land is colored by how hard it shook." },
      { from: fault + 0.4, to: close - 0.2, title: "3 November 2002, magnitude " + data.mag[denali].toFixed(1), text: "The break ran east along the Denali Fault, under the Trans-Alaska Pipeline." }
    ],
    counter(t) {
      if (t >= years[0] && t < years[1] + 0.8) {
        const now = Math.min((t - years[0]) / (years[1] - years[0]), 1) * end;
        return { show: fade(t, years[0], years[1] + 0.8), big: String(new Date(Date.UTC(2000, 0, 1) + now * 1000).getUTCFullYear()), small: fmt(count(now)) + " earthquakes" };
      }
      return t >= fault + 0.4 && t < close - 0.2 ? { show: fade(t, fault + 0.4, close - 0.2), big: clock, small: "after the start" } : null;
    }
  };
}
