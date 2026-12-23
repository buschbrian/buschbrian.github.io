// The chapters. Each one has a title, a text made from the data, a camera shot and a map state.
import { X, Z, shakeStep, fmt, both, tall, latText } from "/assets/js/beneath/data.mjs";

const FIJI = "us1000gcii", LATER = "us2000h9e2", SAMOA = "usp000h1ys", PAIR = ["usp000ba6g", "usp000ba6m"];
// Reviewed earthquakes of magnitude 4.5 or more that began 300 km down or deeper, in the whole USGS catalog
// from 2000 through 2025. Counted on 22 December 2026.
const WORLD_DEEP = 8444;
// The median of the Slab2 uncertainty grid between 18 and 20.6 degrees south, where the top is 350 to 560 km deep.
const SLAB_UNCERTAINTY = 37;

const list = n => [...Array(n).keys()];
const median = values => {
  const v = [...values].sort((a, b) => a - b), k = v.length >> 1;
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
};
const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const near = (v, step) => Math.round(v / step) * step;
// A camera target from a place on the map. y is the height in km.
const over = (lon, lat, y) => [X(lon), y, Z(lat)];

export function buildStory(data) {
  const { n, lon, lat, depth, mag, time, slabDepth } = data;
  const all = list(n), count = test => all.reduce((c, i) => c + (test(i) ? 1 : 0), 0);
  const fiji = data.index(FIJI), later = data.index(LATER), samoa = data.index(SAMOA), pair = PAIR.map(id => data.index(id));

  // The top and bottom of the plate as drawn, in km, or null where it is not drawn.
  const plate = data.plates.pacific;
  const drawn = i => {
    const c = Math.round((lon[i] - 176) * 10), r = Math.round((lat[i] + 26) * 10), k = r * plate.cols + c;
    return plate.cover[k] > 127 ? [plate.top[k] / 10, plate.bottom[k] / 10] : null;
  };
  const inside = i => { const p = drawn(i); return Boolean(p) && depth[i] >= p[0] && depth[i] <= p[1]; };
  const past = i => { const p = drawn(i); return p ? depth[i] - p[1] : -1; };

  const shallow = count(i => depth[i] < 70), below = all.filter(i => depth[i] >= 70), deep = all.filter(i => depth[i] >= 300);
  const within = below.filter(inside).length, share = Math.round(100 * deep.length / WORLD_DEEP);
  const under = median(deep.filter(inside).map(i => depth[i] - drawn(i)[0]));

  // Earthquakes in steps of 50 km, from 300 km down.
  const steps = list(7).map(k => [300 + 50 * k, count(i => depth[i] >= 300 + 50 * k && depth[i] < 350 + 50 * k)]);
  const most = steps.reduce((a, b) => b[1] > a[1] ? b : a), least = steps.slice(0, 5).reduce((a, b) => b[1] < a[1] ? b : a);

  // The top of the plate along the line of the cut, from west to east.
  const cutLat = -20.5, line = list(321).map(k => 176 + k / 20).map(lo => [lo, slabDepth("ker", lo, cutLat)]).filter(p => p[1] !== null);
  const end = line[0], slope = line.slice(10).map((p, k) => [p[1], Math.atan2(line[k][1] - p[1], X(p[0]) - X(line[k][0])) * 180 / Math.PI]);
  const steepest = slope.reduce((a, b) => b[1] > a[1] ? b : a), gentle = slope[0];
  const H = data.terrain.heights;
  let trench = 0;
  for (const h of H) if (h < trench) trench = h;

  const row = data.volcanoes.filter(v => v.slab), erupted = data.volcanoes.filter(v => v.eruptions.length).sort((a, b) => b.eruptions.length - a.eruptions.length);
  const eruptions = erupted.reduce((sum, v) => sum + v.eruptions.length, 0), hunga = data.volcanoes.find(v => v.name.startsWith("Hunga"));

  const kinds = [0, 1, 2, 3].map(k => data.mechanisms.filter(m => m[1] === k).length);
  const level = i => { const [, roman, word] = shakeStep(data.detail(i).mmi); return roman + ", " + word; };
  const six = count(i => mag[i] >= 5.95), maps = count(i => data.detail(i).shake), assigned = count(i => mag[i] >= 5.95 && data.depthAssigned(i));

  const days = Math.floor((time[later] - time[fiji]) / 86400), followed = count(i => time[i] > time[fiji] && time[i] < time[fiji] + 31 * 86400 && depth[i] >= 300);
  const minutes = Math.round((time[pair[1]] - time[pair[0]]) / 60);
  const apart = Math.hypot(X(lon[pair[1]]) - X(lon[pair[0]]), Z(lat[pair[1]]) - Z(lat[pair[0]]), depth[pair[1]] - depth[pair[0]]);

  // Deep earthquakes below the bottom of the plate as drawn, and how many of them are close to one line.
  const lost = deep.filter(i => past(i) > 0), lostLat = -19.3, band = lost.filter(i => Math.abs(lat[i] - lostLat) < 1.3), lostBy = median(band.map(past));

  const facts = { six, maps, assigned, shallow, below: below.length, within, deep: deep.length, share, under, steps, most, least, end, steepest, gentle, trench, row: median(row.map(v => v.slab)), eruptions, erupted: erupted.length, days, followed, minutes, apart, lost: lost.length, band: band.length, lostBy, kinds };
  const chapters = [
    {
      key: "start", title: "Two of every three deep earthquakes", select: -1,
      text: "Each ball is an earthquake, and the blue sheet is the Pacific plate sinking to the west under Tonga and Fiji. From 2000 through 2025 the USGS catalog has " + fmt(WORLD_DEEP) + " earthquakes of magnitude 4.5 or more that began " + both(300) + " down or deeper, in the whole world. " + fmt(deep.length) + " of them, " + share + "%, are in this block. The land is lifted here so that you can see below it.",
      shot: { at: [-30, -110, 0], turn: 18, tilt: 72, size: 1450, wide: 2150 }, lift: 460, layers: { plates: true, volcanoes: false }
    },
    {
      key: "plates", title: "They are inside the plate", select: -1,
      text: "The catalog lists " + fmt(n) + " earthquakes in this window, and " + Math.round(100 * shallow / n) + "% began within " + both(70) + " of sea level. Of the deeper ones, " + Math.round(100 * within / below.length) + "% lie inside the plate as drawn from Slab2, a USGS model built from many of the same earthquakes. They do not follow its top. At " + both(300) + " and deeper they sit a median of " + both(near(under, 5)) + " below it, so these are breaks within the plate and not slips between two plates.",
      shot: { at: [-120, -330, 0], turn: 8, tilt: 80, size: 1150, wide: 1850 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }
    },
    {
      key: "trench", title: "From the trench to the bottom", select: -1,
      text: "This is a cut from west to east at " + latText(cutLat) + ". The plate goes down at the Tonga Trench, on the right. Farther south, at the Horizon Deep, the seafloor on this map reaches " + tall(-trench) + " below sea level. The plate steepens to about " + near(steepest[1], 5) + "° near " + both(near(steepest[0], 10)) + ", and then it nearly levels off. In Slab2 its top ends about " + both(near(end[1], 10)) + " down, under the sea south of Fiji.",
      cut: { lon: 183, lat: cutLat, az: 90 }, shot: "face", lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "bottom", title: "Quiet halfway, busy at the bottom", select: -1,
      text: "Earthquakes thin out on the way down and then come back. Between " + both(least[0]) + " and " + both(least[0] + 50) + " there are " + fmt(least[1]) + ". Between " + both(most[0]) + " and " + both(most[0] + 50) + " there are " + fmt(most[1]) + ", more than " + Math.floor(most[1] / least[1]) + " times as many. The deepest began " + both(Math.round(depth[data.deepest])) + " down, in 2007. That is also the deepest in the world among earthquakes of this size in these years.",
      shot: { at: over(181.4, -20.6, -430), turn: 300, tilt: 78, size: 980, wide: 1750 }, lift: 0, layers: { land: false, plates: false, volcanoes: false }
    },
    {
      key: "volcanoes", title: "A line of volcanoes, mostly under water", select: -1, erupt: true,
      text: "The Tofua and Kermadec volcanoes stand in a row, a median of " + both(near(facts.row, 5)) + " above the top of the plate. Around that depth, water driven out of the plate helps the hot rock above it to melt. The Smithsonian lists " + eruptions + " eruptions at " + erupted.length + " of the " + data.volcanoes.length + " volcanoes on this map from 2000 through 2025. The strongest was at " + hunga.name + ". It reached " + hunga.top[0] + " of 8 on the explosivity index and peaked on 15 January 2022. A cone smokes while its volcano erupts.",
      shot: { at: over(184.4, -20.6, -40), turn: 62, tilt: 62, size: 900, wide: 1700 }, lift: 0, layers: { plates: true, volcanoes: true }, minMag: 6
    },
    {
      key: "fiji", title: "Fiji, 19 August 2018", select: fiji, more: ["shaking", "fault"], rupture: true, span: "fiji",
      text: "The largest earthquake here, of magnitude " + mag[fiji].toFixed(1) + ", began " + both(Math.round(depth[fiji])) + " down, inside the sunken plate. The fault slipped up to " + tall(data.fault(fiji).slip) + ", but the strongest shaking on land was only " + level(fiji) + ". Another " + followed + " deep earthquakes followed in 31 days, one of them of magnitude " + mag[later].toFixed(1) + ".",
      shot: "close", lift: 0, layers: { plates: false, volcanoes: false }
    },
    {
      key: "pair", title: "Two in " + words[minutes] + " minutes", select: pair[1],
      text: "On 19 August 2002 an earthquake of magnitude " + mag[pair[0]].toFixed(1) + " began " + both(Math.round(depth[pair[0]])) + " down. " + words[minutes][0].toUpperCase() + words[minutes].slice(1) + " minutes later another of " + mag[pair[1]].toFixed(1) + " began " + both(Math.round(depth[pair[1]])) + " down, about " + both(near(apart, 10)) + " away from the first. Press the arrows on the card to step between them. The map shows how close they were in time and place. It cannot show whether one set off the other.",
      shot: { at: over(179.6, -22.8, -470), turn: 335, tilt: 74, size: 1000, wide: 1500 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }, minMag: 6
    },
    {
      key: "samoa", title: "Samoa, 29 September 2009", select: samoa, more: ["shaking", "fault"],
      text: "Near Samoa the trench turns west and the sinking plate ends. This earthquake, of magnitude " + mag[samoa].toFixed(1) + ", broke the Pacific plate on the ocean side of the trench, before that part had gone down. USGS describes it as the seafloor pulling apart where the plate bends. Later studies found that at least one more earthquake of similar size, a thrust on the plate boundary, was hidden in the same recordings. The tsunami that followed is not on this map.",
      shot: "close", lift: 0, layers: { plates: true, volcanoes: false }
    },
    {
      key: "beneath", title: "Where the model and the earthquakes differ", select: -1,
      text: "This cut runs from west to east at " + latText(lostLat) + ". The deep earthquakes here cut across the plate, from near its top to below its bottom. Over the whole map " + lost.length + " of them lie below the plate as drawn, and " + band.length + " of those are within " + both(145) + " of this line, by a median of " + both(near(lostBy, 5)) + ". Slab2 gives its own depth here an uncertainty of about " + both(SLAB_UNCERTAINTY) + ". So the gap may say more about the model than about the plate.",
      cut: { lon: 183, lat: lostLat, az: 90 }, shot: "face", lift: 0, layers: { plates: true, volcanoes: false }
    },
    {
      key: "types", title: "No single way to break", select: -1,
      text: "Each ball is an earthquake of magnitude 6 or more with a USGS moment tensor, " + data.mechanisms.length + " in all. The colored parts of a ball were pushed outward first. In " + kinds[0] + " of them one block was shoved up over the other. In " + kinds[1] + " the ground pulled apart, and in " + kinds[2] + " two blocks slid past each other. The other " + kinds[3] + " are mixtures, " + Math.round(100 * kinds[3] / data.mechanisms.length) + "% of the total.",
      shot: { at: [-20, -230, 0], turn: 22, tilt: 66, size: 1350, wide: 2050 }, lift: 0, layers: { land: false, plates: true, volcanoes: false, mechanisms: true }
    }
  ];
  return { chapters, facts };
}
