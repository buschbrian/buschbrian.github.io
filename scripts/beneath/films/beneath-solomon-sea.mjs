import { X, Z, both, tall, secs, fmt, region } from "/assets/js/beneath/data.mjs";
import { fade } from "../film.mjs";

export function film({ map, data, facts, setTime, openChapter, story }) {
  const count = t => data.time.findLastIndex(v => v <= t) + 1, years = [9.5, 18.5], end = secs(2026) - 1;
  const [nx, nz] = map.cutNormal(45), offset = nx * X(154.3) + nz * Z(-5.6), quake = data.index(region.featured), chapter = key => story.findIndex(c => c.key === key);
  let clock = "";
  return {
    title: "Beneath the Solomon Sea", address: "buschbrian.github.io", length: 46, out: region.view.out, end: 41.6, key: [9.5, 34.6], dips: [34.8, 41.4],
    scenes: [
      { from: 0, to: 34.8, cut: { az: 45, offset }, keys: [
        { t: 0, x: X(150.9), y: 0, z: Z(-5.0), turn: -6, tilt: 58, size: 420, lift: 0, plates: 0, cut: 1 },
        { t: 4.5, x: X(151.2), y: 0, z: Z(-5.2), turn: 2, tilt: 56, size: 520, lift: 0 },
        { t: 8.5, x: 0, y: -40, z: 0, turn: 14, tilt: 60, size: 1250, lift: 0 },
        { t: 11.5, x: 0, y: -60, z: 0, turn: 20, tilt: 70, size: 1480, lift: 440 },
        { t: 18.5, y: -60, turn: 40, tilt: 74, size: 1480, plates: 0 },
        { t: 20.5, plates: 1, lift: 440 },
        { t: 23, x: -60, y: -60, z: 0, turn: 118, tilt: 74, size: 1420 },
        { t: 27, x: -160, y: -120, z: 0, turn: 190, tilt: 74, size: 1320, lift: 430, cut: 1 },
        { t: 29.6, x: -220, y: -230, z: -40, turn: 172, tilt: 72, size: 1120, lift: 0 },
        { t: 31.6, x: -250, y: -250, z: -60, turn: 160, tilt: 73, size: 1010, cut: 0 },
        { t: 34.8, x: -250, y: -255, z: -60, turn: 152, tilt: 75, size: 960, plates: 1, cut: 0, lift: 0 }
      ] },
      { from: 34.8, to: 41.4, keys: [
        { t: 34.8, x: X(data.lon[quake]) - 20, y: 25, z: Z(data.lat[quake]), turn: 14, tilt: 72, size: 520, lift: 133 },
        { t: 41.4, x: X(data.lon[quake]) - 20, y: 25, z: Z(data.lat[quake]), turn: 34, tilt: 69, size: 400, lift: 133 }
      ] },
      { from: 41.4, to: 46, keys: [
        { t: 41.4, x: -60, y: -60, z: 0, turn: 205, tilt: 72, size: 1450, lift: 440, plates: 1 },
        { t: 46, x: -60, y: -60, z: 0, turn: 212, tilt: 72, size: 1380, lift: 440, plates: 1 }
      ] }
    ],
    moments: [
      { t: 0, run() { openChapter(chapter("start")); map.show("volcanoes", true); map.uniforms.uMinMag.value = 9; setTime(end); } },
      { t: years[0], run() { map.uniforms.uMinMag.value = 0; map.uniforms.uGlow.value = end / (years[1] - years[0]) * 0.2; map.show("halo", true); } },
      { t: years[1] + 1.2, run() { map.uniforms.uGlow.value = 0; map.show("halo", false); } },
      { t: 34.8, run() { openChapter(chapter("gizo")); } },
      { t: 41.4, run() { openChapter(chapter("start")); map.setFront(null); } }
    ],
    each(t) {
      if (t >= years[0] && t < years[1] + 1.2) setTime(Math.min((t - years[0]) / (years[1] - years[0]), 1) * end);
      if (t >= 34.8 && t < 41.4) clock = Math.round(Math.min(map.clock.value, region.slip.shown)) + " s";
    },
    captions: [
      { from: 0.6, to: 5, first: true, title: "Beneath the Solomon Sea", text: "New Britain, Bougainville and the Solomon Islands" },
      { from: 9.6, to: 18.8, title: fmt(data.n) + " earthquakes, 2000–2025", text: "Magnitude 4.5 and above. Each ball is where one began." },
      { from: 19.4, to: 23.6, title: "One plate sinks and turns a corner", text: "The green sheet is its top and thickness in the USGS Slab2 model." },
      { from: 23.9, to: 28.2, title: "The deep earthquakes are inside it", text: facts.inside + " of the " + facts.deep + " that began " + both(300) + " down or deeper lie within the slab as drawn." },
      { from: 29.4, to: 34.6, title: "Past vertical", text: "At its steepest, the plate leans " + Math.round(data.solid.steepest - 90) + "° back under itself. This cut crosses Bougainville." },
      { from: 35.2, to: 41.2, title: "1 April 2007, magnitude " + data.mag[quake].toFixed(1), text: "The fault slipped as much as " + tall(data.fault(quake).slip) + " in the USGS model. Color on land shows the shaking." }
    ],
    counter(t) {
      if (t >= years[0] && t < years[1] + 0.8) {
        const now = Math.min((t - years[0]) / (years[1] - years[0]), 1) * end;
        return { show: fade(t, years[0], years[1] + 0.8), big: String(new Date(Date.UTC(2000, 0, 1) + now * 1000).getUTCFullYear()), small: fmt(count(now)) + " earthquakes" };
      }
      return t >= 35.2 && t < 41.2 ? { show: fade(t, 35.2, 41.2), big: clock, small: "after the start" } : null;
    }
  };
}
