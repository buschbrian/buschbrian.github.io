// The chapters. Each one has a title, a text made from the data, a camera shot and a map state.
import { X, Z, TOHOKU, AOMORI, fmt, dateText, secs } from "./data.mjs";

const list = n => [...Array(n).keys()];
const median = values => {
  const v = [...values].sort((a, b) => a - b), k = v.length >> 1;
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
};
const quantile = (values, p) => {
  const v = [...values].sort((a, b) => a - b), at = p * (v.length - 1), i = Math.floor(at);
  return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (at - i);
};
const near = (v, step) => Math.round(v / step) * step;

export function buildStory(data) {
  const { n, lon, lat, depth, time, slabDepth } = data;
  const all = list(n), count = test => all.reduce((c, i) => c + (test(i) ? 1 : 0), 0);
  const quake = data.index(TOHOKU), aomori = data.index(AOMORI), deepest = data.deepest;
  const pacific = (lo, la) => slabDepth("kur", lo, la) ?? slabDepth("izu", lo, la);

  const shallow = count(i => depth[i] < 70), deep = count(i => depth[i] >= 300);
  const perYear = list(26).map(k => count(i => time[i] >= secs(2000 + k) && time[i] < secs(2001 + k)));
  const usual = median(perYear);

  // Earthquakes below 70 km, and how many sit within 50 km of the top of a modeled slab.
  let below = 0, close = 0;
  for (const i of all) {
    if (depth[i] < 70) continue;
    below++;
    const tops = ["kur", "izu", "ryu"].map(k => slabDepth(k, lon[i], lat[i])).filter(d => d !== null);
    if (tops.some(d => Math.abs(d - depth[i]) <= 50)) close++;
  }

  // Slope of the plate along the section through the 2011 epicenter, 108 degrees from north.
  const az = 108, along = [];
  for (let km = -1100; km <= 200; km += 2) {
    const x = X(lon[quake]) + Math.sin(az * Math.PI / 180) * km, z = Z(lat[quake]) - Math.cos(az * Math.PI / 180) * km;
    const d = pacific(x / X(138.5) * 1 + 137.5, 37.5 - z / Z(36.5));
    if (d !== null) along.push([km, d]);
  }
  const reach = d => along.reduce((best, p) => Math.abs(p[1] - d) < Math.abs(best[1] - d) ? p : best);
  const [a100, a400] = [reach(100), reach(400)];
  const slope = Math.atan2(a400[1] - a100[1], Math.abs(a400[0] - a100[0])) * 180 / Math.PI;

  const arc = data.volcanoes.filter(v => v.slab && ["Northeast Japan", "Izu", "Kuril"].includes(v.arc));
  const under = arc.map(v => v.slab);

  const slip = Math.max(...data.rupture.map(r => r[12]));
  const after = count(i => time[i] > time[quake] && time[i] <= time[quake] + 30 * 86400);
  const firstDay = count(i => time[i] > time[quake] && time[i] <= time[quake] + 86400);
  const kinds = [0, 1, 2, 3].map(k => data.mechanisms.filter(m => m[1] === k).length);

  let pac = 0, phs = 0;
  for (let lo = 128; lo <= 147; lo += 0.1) {
    pac = Math.max(pac, slabDepth("izu", lo, 34.6) ?? 0, slabDepth("kur", lo, 34.6) ?? 0);
    phs = Math.max(phs, slabDepth("ryu", lo, 34.6) ?? 0);
  }

  const facts = { shallow, deep, usual, below, close, slope, under: [quantile(under, 0.25), median(under), quantile(under, 0.75)], arc: arc.length, slip, after, firstDay, kinds, pac, phs };
  const chapters = [
    {
      key: "start", title: "Shallow in the east, deep in the west", select: -1,
      text: "From 2000 through 2025, the USGS catalog lists " + fmt(n) + " earthquakes of magnitude 4.5 or more in this window. " + Math.round(100 * shallow / n) + "% began within 70 km of sea level, most of them near the trenches east of Japan. The " + fmt(deep) + " that began 300 km down or deeper lie farther west, under the Sea of Japan and northeast China, and under the Izu Islands. The land is lifted here so that they all show.",
      shot: { at: [40, -75, 40], turn: 22, tilt: 74, size: 1420, wide: 2250 }, lift: 430, layers: { plates: false, volcanoes: false }
    },
    {
      key: "plate", title: "The deep ones follow a sinking plate", select: -1,
      text: "The Pacific plate starts down at the trenches and slides under Japan. At the 2011 epicenter it moves west at about 83 mm a year, by the USGS account of that earthquake. Slab2, a USGS model, puts the top of the plate about " + near(pacific(140.87, 38.27), 5) + " km under Sendai and " + near(pacific(131.89, 43.12), 10) + " km under Vladivostok. Of the " + fmt(below) + " earthquakes deeper than 70 km, " + fmt(close) + " are within 50 km of a modeled plate top. The model uses many of the same earthquakes, so it should fit them well.",
      shot: { at: [-10, -95, 0], turn: 10, tilt: 74, size: 1440, wide: 2250 }, lift: 430, layers: { plates: true, volcanoes: false }
    },
    {
      key: "cut", title: "A cut square to the trench", select: -1,
      text: "This section crosses the Japan Trench at a right angle, through the start of the 2011 earthquake. Below 100 km, depth and distance share one scale, so the slope is the real one: between 100 and 400 km down, the top of the plate falls at about " + Math.round(slope) + "°. The ocean floor comes in from the right and bends down under Honshu.",
      cut: { lon: lon[quake], lat: lat[quake], az }, shot: "face", lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "volcanoes", title: "Volcanoes above the plate", select: -1,
      text: "Japan’s volcanoes stand in lines, and the plate below explains where. The Smithsonian lists " + arc.length + " volcanoes active in the last 11,700 years above the Pacific plate in this window. Slab2 puts the top of the plate a median of " + Math.round(facts.under[1]) + " km below them, and half are between " + Math.round(facts.under[0]) + " and " + Math.round(facts.under[2]) + " km. Around that depth, water driven out of the plate helps the hot rock above it to melt.",
      shot: { at: [130, 60, -120], turn: 66, tilt: 77, size: 1120, wide: 2050 }, lift: 330, layers: { plates: true, volcanoes: true, drops: true }, minMag: 7
    },
    {
      key: "tohoku", title: "Tohoku, 11 March 2011", select: quake, span: "tohoku", rupture: true,
      text: "The magnitude " + data.mag[quake].toFixed(1) + " earthquake began " + Math.round(depth[quake]) + " km down, where the Pacific plate slides under northern Honshu. In the USGS slip model the fault moved as much as " + Math.round(slip) + " m, most of it between the starting point and the trench. The catalog lists " + fmt(firstDay) + " more earthquakes in this window in the next 24 hours and " + fmt(after) + " in 30 days. For all of 2011 it lists " + fmt(perYear[11]) + ", against a median of " + fmt(Math.round(usual)) + " a year.",
      shot: { at: [420, -40, -60], turn: 62, tilt: 50, size: 720, wide: 900 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }
    },
    {
      key: "types", title: "Three ways to break", select: -1,
      text: "Each ball is an earthquake of magnitude 6 or more with a USGS moment tensor, " + data.mechanisms.length + " in all. The colored parts of a ball were pushed outward first. In " + kinds[0] + " of them one block was shoved up over the other, most along the plate boundary. In " + kinds[1] + " the ground pulled apart, as in the plate where it bends near the trench. In " + kinds[2] + " two blocks slid past each other. The other " + kinds[3] + " are mixtures.",
      shot: { at: [330, -70, -60], turn: 44, tilt: 57, size: 1060, wide: 1450 }, lift: 0, layers: { land: false, plates: true, volcanoes: false, mechanisms: true }
    },
    {
      key: "two", title: "Two plates under western Japan", select: -1,
      text: "At 34.6° N the cut crosses two sinking plates. In Slab2, the Philippine Sea plate reaches about " + near(phs, 10) + " km under the strait north of Kyushu. The Pacific plate comes in from the east, passes below it and reaches about " + near(pac, 10) + " km west of Osaka.",
      cut: { lon: 137.5, lat: 34.6, az: 90 }, shot: { at: [0, -200, 180], turn: 12, tilt: 73, size: 1080, wide: 2020 }, lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "deep", title: "The deepest earthquakes", select: deepest,
      text: "The deepest earthquake north of 41.5° N began " + Math.round(depth[deepest]) + " km down under northeast China on " + dateText(time[deepest]) + ". The catalog has " + count(i => depth[i] >= 500) + " earthquakes deeper than 500 km in this window. All of them lie along the sinking Pacific plate, far west of the trenches.",
      shot: { at: [-230, -250, -220], turn: -32, tilt: 78, size: 1150, wide: 2150 }, lift: 260, layers: { plates: true, volcanoes: false }
    },
    {
      key: "aomori", title: "Off Aomori, 8 December 2025", select: aomori, span: "2025",
      text: "The largest earthquake of 2025 in this window began " + Math.round(depth[aomori]) + " km down off Aomori on " + dateText(time[aomori]) + ". The view shows only 2025: " + fmt(count(i => time[i] >= secs(2025))) + " earthquakes.",
      cut: { lon: lon[aomori], lat: 40.5, az: 90 }, shot: { at: [200, -170, -330], turn: 22, tilt: 69, size: 900, wide: 1650 }, lift: 0, layers: { plates: true, volcanoes: true }
    }
  ];
  return { chapters, facts };
}
