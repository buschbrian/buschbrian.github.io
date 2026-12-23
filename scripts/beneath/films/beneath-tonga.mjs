import { X, Z, both, tall, secs, fmt, region } from "/assets/js/beneath/data.mjs";
import { fade } from "../film.mjs";

export function film({ map, data, facts, setTime, openChapter, story }) {
  const count = t => data.time.findLastIndex(v => v <= t) + 1, years = [9.5, 18.5], end = secs(2026) - 1;
  const quake = data.index(region.featured), chapter = key => story.findIndex(c => c.key === key);
  let clock = "";
  return {
    title: "Beneath Tonga", address: "buschbrian.github.io", length: 46, out: region.view.out, end: 41.6, key: [9.5, 34.6], dips: [34.8, 41.4],
    scenes: [
      { from: 0, to: 34.8, cut: { az: 90, offset: Z(-20.5) }, keys: [
        { t: 0, x: X(184.9), y: 0, z: Z(-20.6), turn: 44, tilt: 60, size: 420, lift: 0, plates: 0, cut: 1 },
        { t: 4.5, x: X(184.7), y: 0, z: Z(-20.3), turn: 36, tilt: 58, size: 540, lift: 0 },
        { t: 8.5, x: 0, y: -60, z: 0, turn: 26, tilt: 60, size: 1400, lift: 0 },
        { t: 11.5, x: 0, y: -290, z: 0, turn: 20, tilt: 72, size: 1880, lift: 300 },
        { t: 18.5, x: 0, y: -310, turn: 4, tilt: 76, size: 1880, plates: 0 },
        { t: 20.5, plates: 1, lift: 300 },
        { t: 23, x: -20, y: -320, z: 0, turn: -24, tilt: 77, size: 1820 },
        { t: 27, x: -20, y: -350, z: 20, turn: -40, tilt: 77, size: 1700, lift: 290, cut: 1 },
        { t: 29.6, x: 0, y: -400, z: 60, turn: -14, tilt: 77, size: 1400, lift: 0 },
        { t: 31.6, x: 20, y: -370, z: 75, turn: 8, tilt: 72, size: 1340, cut: 0 },
        { t: 34.8, x: 20, y: -340, z: 70, turn: 21, tilt: 67, size: 1250, plates: 1, cut: 0, lift: 0 }
      ] },
      { from: 34.8, to: 41.4, keys: [
        { t: 34.8, x: X(data.lon[quake]) + 60, y: -350, z: Z(data.lat[quake]), turn: 16, tilt: 74, size: 1350, lift: 60 },
        { t: 38, y: -480 , size: 900 },
        { t: 41.4, x: X(data.lon[quake]) + 30, y: -600, z: Z(data.lat[quake]), turn: 34, tilt: 74, size: 430, lift: 60 }
      ] },
      { from: 41.4, to: 46, keys: [
        { t: 41.4, x: 0, y: -250, z: 0, turn: 18, tilt: 73, size: 1850, lift: 300, plates: 1 },
        { t: 46, x: 0, y: -250, z: 0, turn: 11, tilt: 73, size: 1780, lift: 300, plates: 1 }
      ] }
    ],
    moments: [
      { t: 0, run() { openChapter(chapter("start")); map.show("volcanoes", true); map.uniforms.uMinMag.value = 9; setTime(end); } },
      { t: years[0], run() { map.uniforms.uMinMag.value = 0; map.uniforms.uGlow.value = end / (years[1] - years[0]) * 0.2; map.show("halo", true); } },
      { t: years[1] + 1.2, run() { map.uniforms.uGlow.value = 0; map.show("halo", false); } },
      { t: 34.8, run() { openChapter(chapter("fiji")); } },
      { t: 41.4, run() { openChapter(chapter("start")); map.setFront(null); } }
    ],
    each(t) {
      if (t >= years[0] && t < years[1] + 1.2) setTime(Math.min((t - years[0]) / (years[1] - years[0]), 1) * end);
      if (t >= 34.8 && t < 41.4) clock = Math.round(Math.min(map.clock.value, region.slip.shown)) + " s";
    },
    captions: [
      { from: 0.6, to: 5, first: true, title: "Beneath Tonga", text: "Tonga, Fiji and Samoa" },
      { from: 9.6, to: 18.8, title: fmt(data.n) + " earthquakes, 2000–2025", text: "Magnitude 4.5 and above. Each ball is where one began." },
      { from: 19.4, to: 23.6, title: "Two of every three deep earthquakes on Earth", text: facts.share + "% of those that began " + both(300) + " down or deeper in 2000–2025 are in this block." },
      { from: 23.9, to: 28.2, title: "Most are inside the Pacific plate", text: "The blue sheet is the sinking plate in the USGS Slab2 model." },
      { from: 29.4, to: 34.6, title: "From the Tonga Trench to " + both(Math.round(facts.end[1] / 10) * 10), text: "This cut runs from west to east. Most of the deep ones are near the bottom." },
      { from: 35.2, to: 41.2, title: "19 August 2018, magnitude " + data.mag[quake].toFixed(1), text: "It began " + both(Math.round(data.depth[quake])) + " down. The fault slipped as much as " + tall(data.fault(quake).slip) + " in the USGS model." }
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
