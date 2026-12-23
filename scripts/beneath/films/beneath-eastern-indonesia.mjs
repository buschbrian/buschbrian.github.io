import { X, Z, both, tall, secs, fmt, region } from "/assets/js/beneath/data.mjs";
import { fade } from "../film.mjs";

export function film({ map, data, facts, setTime, openChapter, story }) {
  const count = t => data.time.findLastIndex(v => v <= t) + 1, years = [9.5, 18.5], end = secs(2026) - 1;
  const [nx, nz] = map.cutNormal(90), offset = nx * X(126) + nz * Z(2.5), quake = data.index(region.featured), chapter = key => story.findIndex(c => c.key === key);
  const round = km => both(Math.round(km / 10) * 10);
  let clock = "";
  return {
    title: "Beneath Eastern Indonesia", address: "buschbrian.github.io", length: 46, out: region.view.out, end: 41.6, key: [9.5, 34.6], dips: [34.8, 41.4],
    scenes: [
      { from: 0, to: 34.8, cut: { az: 90, offset }, keys: [
        { t: 0, x: X(125.6), y: 0, z: Z(0.6), turn: -8, tilt: 56, size: 560, lift: 0, plates: 0, cut: 1 },
        { t: 4.5, x: X(125.2), y: 0, z: Z(-0.4), turn: -2, tilt: 55, size: 700, lift: 0 },
        { t: 8.5, x: 0, y: -40, z: 0, turn: 10, tilt: 58, size: 1700, lift: 0 },
        { t: 11.5, x: 0, y: -80, z: 0, turn: 16, tilt: 70, size: 1850, lift: 460 },
        { t: 18.5, y: -80, turn: 34, tilt: 72, size: 1850, plates: 0 },
        { t: 20.5, plates: 1, lift: 460 },
        { t: 23, x: 40, y: -100, z: 0, turn: 42, tilt: 72, size: 1780, lift: 450, cut: 1 },
        { t: 25.4, x: X(126.2), y: -190, z: Z(1.5), turn: 14, tilt: 72, size: 1250, lift: 0 },
        { t: 27, x: X(126.2), y: -230, z: Z(2.0), turn: 6, tilt: 76, size: 1080, cut: 0 },
        { t: 29.2, x: X(126.2), y: -230, z: Z(2.0), turn: 2, tilt: 77, size: 1040, cut: 0, land: 1 },
        { t: 31, land: 0, cut: 1, x: X(126.4), y: -230, z: Z(-3.5), turn: 32, tilt: 62, size: 1250 },
        { t: 34.8, x: X(126.4), y: -240, z: Z(-5.8), turn: 66, tilt: 54, size: 1250, plates: 1, cut: 1, lift: 0, land: 0 }
      ] },
      { from: 34.8, to: 41.4, keys: [
        { t: 34.8, x: X(119.9), y: 15, z: Z(-0.8), turn: 62, tilt: 66, size: 420, lift: 60 },
        { t: 41.4, x: X(119.9), y: 15, z: Z(-0.8), turn: 84, tilt: 68, size: 290, lift: 60 }
      ] },
      { from: 41.4, to: 46, keys: [
        { t: 41.4, x: 0, y: -80, z: 0, turn: 18, tilt: 70, size: 1850, lift: 460, plates: 1 },
        { t: 46, x: 0, y: -80, z: 0, turn: 25, tilt: 70, size: 1780, lift: 460, plates: 1 }
      ] }
    ],
    moments: [
      { t: 0, run() { openChapter(chapter("start")); map.show("volcanoes", true); map.uniforms.uMinMag.value = 9; setTime(end); } },
      { t: years[0], run() { map.uniforms.uMinMag.value = 0; map.uniforms.uGlow.value = end / (years[1] - years[0]) * 0.2; map.show("halo", true); } },
      { t: years[1] + 1.2, run() { map.uniforms.uGlow.value = 0; map.show("halo", false); } },
      { t: 34.8, run() { openChapter(chapter("palu")); } },
      { t: 41.4, run() { openChapter(chapter("start")); map.setFront(null); } }
    ],
    each(t) {
      if (t >= years[0] && t < years[1] + 1.2) setTime(Math.min((t - years[0]) / (years[1] - years[0]), 1) * end);
      if (t >= 34.8 && t < 41.4) clock = Math.round(Math.min(map.clock.value, region.slip.shown)) + " s";
    },
    captions: [
      { from: 0.6, to: 5, first: true, title: "Beneath Eastern Indonesia", text: "Sulawesi, the Moluccas and the Banda Sea" },
      { from: 9.6, to: 18.8, title: fmt(data.n) + " earthquakes, 2000–2025", text: "Magnitude 4.5 and above. Each ball is where one began." },
      { from: 19.4, to: 24, title: "Six sinking slabs", text: "The colored sheets are their tops and thickness in the USGS Slab2 model." },
      { from: 25.2, to: 29.6, title: "The Molucca Sea plate sinks both ways", text: "It falls to about " + round(facts.arch.west[1]) + " in the west and " + round(facts.arch.east[1]) + " in the east." },
      { from: 30.4, to: 34.6, title: "A plate bent like a bowl", text: "The Australian plate bends around the Banda Sea, about " + round(facts.bowl.bottom[1]) + " down." },
      { from: 35.2, to: 41.2, title: "Palu, 28 September 2018, magnitude " + data.mag[quake].toFixed(1), text: "The fault slipped as much as " + tall(data.fault(quake).slip) + " in the USGS model. Color on land shows the shaking." }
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
