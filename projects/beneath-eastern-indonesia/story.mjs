// The chapters. Each one has a title, a text made from the data, a camera shot and a map state.
import { region, X, Z, PALU, MORO, shakeStep, fmt, both, tall, miles, latText, lonText, secs } from "./data.mjs";

const list = n => [...Array(n).keys()];
const median = values => {
  const v = [...values].sort((a, b) => a - b), k = v.length >> 1;
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
};
const near = (v, step) => Math.round(v / step) * step;
const numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
// A camera target from a place on the map. y is the height in km.
const over = (lon, lat, y) => [X(lon), y, Z(lat)];

export function buildStory(data) {
  const { n, lat, depth, mag, time, slabDepth } = data;
  const all = list(n), count = test => all.reduce((c, i) => c + (test(i) ? 1 : 0), 0);
  const palu = data.index(PALU), moro = data.index(MORO);

  const shallow = count(i => depth[i] < 70), deep = all.filter(i => depth[i] >= 300);
  const north = deep.filter(i => lat[i] > 0).length;

  // Earthquakes below 70 km, and how many sit within 50 km of the top of a modeled plate.
  let below = 0, close = 0;
  for (const i of all) {
    if (depth[i] < 70) continue;
    below++;
    if (data.tops(data.lon[i], lat[i]).some(([d]) => Math.abs(d - depth[i]) <= 50)) close++;
  }

  // The top of one slab along a line of latitude or longitude, as [place, depth].
  const along = (key, from, to, at) => list(Math.round((to - from) * 20) + 1).map(k => from + k / 20).map(p => [p, slabDepth(key, ...at(p))]).filter(p => p[1] !== null);
  const least = line => line.reduce((a, b) => b[1] < a[1] ? b : a), most = line => line.reduce((a, b) => b[1] > a[1] ? b : a);

  // The Molucca Sea plate at 2.5 degrees north: a crest with a limb on each side.
  const archLat = 2.5, arch = along("hal", 117, 134, lon => [lon, archLat]), crest = least(arch);
  const west = most(arch.filter(p => p[0] < crest[0])), east = most(arch.filter(p => p[0] > crest[0]));

  // The Australian plate at 128 degrees east: a floor with a wall on each side.
  const bowlLon = 128, bowl = along("sum", -12, 7, la => [bowlLon, la]), bottom = most(bowl);
  const southRim = bowl[0], northRim = bowl.at(-1);

  const row = arc => data.volcanoes.filter(v => v.slab && v.arc === arc);
  const under = arc => Math.round(median(row(arc).map(v => v.slab)));
  const active = arc => data.volcanoes.filter(v => v.arc === arc && v.eruptions.length).map(v => v.name).sort();
  const facing = data.volcanoes.filter(v => ["Sangihe", "Halmahera"].includes(v.arc));
  const erupted = data.volcanoes.filter(v => v.eruptions.length), eruptions = erupted.reduce((sum, v) => sum + v.eruptions.length, 0);
  const tambora = data.volcanoes.find(v => v.name === "Tambora"), sunda = data.volcanoes.filter(v => ["Sunda", "Inner Banda"].includes(v.arc));

  const kinds = [0, 1, 2, 3].map(k => data.mechanisms.filter(m => m[1] === k).length);
  const level = i => { const [, roman, word] = shakeStep(data.detail(i).mmi); return roman + ", " + word; };
  const six = count(i => mag[i] >= 5.95), maps = count(i => data.detail(i).shake), assigned = count(i => mag[i] >= 5.95 && data.depthAssigned(i));

  // Everything of magnitude 7 or more deeper than 300 km within two hours of the largest one.
  const trio = all.filter(i => mag[i] >= 7 && depth[i] >= 300 && Math.abs(time[i] - time[moro]) < 7200), minutes = Math.round((time[trio.at(-1)] - time[trio[0]]) / 60);
  const depths = trio.map(i => depth[i]);

  const fault = data.fault(palu);
  const strong = data.detail(palu).people.slice(7).reduce((a, b) => a + b, 0);

  const slabCount = region.plates.reduce((sum, p) => sum + p.slabs.length, 0);
  const facts = { six, maps, assigned, shallow, deep: deep.length, north, below, close, kinds, arch: { crest, west, east }, bowl: { bottom, southRim, northRim }, eruptions, erupted: erupted.length, trio: trio.length, minutes, strong };
  const chapters = [
    {
      key: "start", title: "Earthquakes on every side", select: -1,
      text: "From 2000 through 2025, the USGS catalog lists " + fmt(n) + " earthquakes of magnitude 4.5 or more in this window, close to two a day. " + Math.round(100 * shallow / n) + "% began within " + both(70) + " of sea level. The " + fmt(deep.length) + " that began " + both(300) + " down or deeper fall into two groups: " + fmt(north) + " in the north, under the Celebes Sea and its edges, and " + fmt(deep.length - north) + " in the south, under the Banda and Flores Seas. The land is lifted here so that they all show.",
      shot: { at: [40, -90, 40], turn: 24, tilt: 72, size: 1620, wide: 2600 }, lift: 460, layers: { plates: false, volcanoes: false }
    },
    {
      key: "plates", title: "The deep ones follow sinking plates", select: -1,
      text: "Four large plates meet here: Pacific, Australian, Philippine Sea and Sunda, with smaller ones caught between them. Slab2, a USGS model, has " + numbers[slabCount] + " sinking slabs in this window, drawn here in " + numbers[region.plates.length] + " colors. Of the " + fmt(below) + " earthquakes deeper than " + both(70) + ", " + Math.round(100 * close / below) + "% are within " + both(50) + " of the top of one of them. The model was built from many of the same earthquakes, so part of that match is built in.",
      shot: { at: [20, -110, 20], turn: 16, tilt: 70, size: 1660, wide: 2600 }, lift: 460, layers: { plates: true, volcanoes: false }
    },
    {
      key: "arch", title: "One plate, sinking both ways", select: -1,
      text: "This is a cut from west to east at " + latText(archLat) + ". The Molucca Sea plate hangs over a crest about " + both(near(crest[1], 5)) + " down. From there it falls to about " + both(near(west[1], 10)) + " in the west and " + both(near(east[1], 10)) + " in the east. It has nothing left at the surface, because the land on each side is closing over it. USGS describes it as the only place on Earth where two volcanic arcs are colliding while the sea floor between them sinks in both directions.",
      cut: { lon: 126, lat: archLat, az: 90 }, shot: "face", lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "rows", title: "Two rows of volcanoes, one plate", select: -1,
      text: "A plate that sinks both ways feeds volcanoes on both sides. The Sangihe row, in the west, stands a median of " + both(under("Sangihe")) + " above its top in Slab2, and the Halmahera row, in the east, stands " + both(under("Halmahera")) + " above it. Around that depth, water driven out of the plate helps the hot rock above it to melt. A cone smokes while its volcano erupts. The Smithsonian lists eruptions at " + facing.filter(v => v.eruptions.length).length + " of these " + facing.length + " volcanoes from 2000 through 2025.",
      cut: { lon: 126, lat: 0.2, az: 90 }, shot: { at: over(126.2, 1.2, -130), turn: 14, tilt: 70, size: 820, wide: 1150 }, lift: 0, layers: { plates: true, volcanoes: true }, minMag: 5, erupt: true
    },
    {
      key: "bowl", title: "A plate bent like a bowl", select: -1,
      text: "In the south the Australian plate goes down along Timor. Farther east its edge turns north and then back west to Seram, so the sinking part is bent around the Banda Sea. The lines on it are " + both(50) + " apart in depth. By the USGS account of a large earthquake near Tanimbar in 2023, the Australian plate moves north-northeast here at about 3 in (76 mm) a year, measured against the Sunda plate.",
      shot: { at: over(126.4, -5.8, -240), turn: 62, tilt: 52, size: 1250, wide: 1700 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }, minMag: 6
    },
    {
      key: "across", title: "The bowl in cross-section", select: -1,
      text: "This cut runs from south to north at " + lonText(bowlLon, 0) + ", so Timor’s side is on the left and Seram’s on the right. Slab2 has the plate going down from both ends to about " + both(near(bottom[1], 10)) + " in the middle, under " + latText(bottom[0]) + ". The arch in the Molucca Sea is the same shape upside down, about " + both(near((archLat - bottom[0]) * 111.2, 50)) + " to the north. Depth and distance share one scale below " + both(100) + ".",
      cut: { lon: bowlLon, lat: -2.5, az: 0 }, shot: "face", lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "palu", title: "Palu, 28 September 2018", select: palu, more: ["shaking", "fault"], rupture: true, span: "palu",
      text: "Not every large earthquake here is on a sinking plate. This one, of magnitude " + mag[palu].toFixed(1) + ", tore a strike-slip fault that runs south through the city of Palu on Sulawesi. In the USGS model the fault slipped as much as " + tall(fault.slip) + ", and satellite images show a rupture about " + both(150) + " long. Shaking on land reached " + level(palu) + ", in the USGS map from 2020. An earlier USGS estimate, with stronger shaking, put about " + fmt(near(strong, 10000)) + " people in VIII or more. A tsunami, landslides and liquefaction followed, and none of them are on this map.",
      shot: "close", lift: 0, layers: { plates: false, volcanoes: false }
    },
    {
      key: "deep", title: "Three in " + minutes + " minutes, " + Math.round(miles(Math.min(...depths)) / 10) * 10 + " miles down", select: moro, more: ["shaking"],
      text: "On 23 July 2010, " + numbers[trio.length] + " earthquakes of magnitude " + trio.map(i => mag[i].toFixed(1)).join(", ").replace(/, ([^,]*)$/, " and $1") + " struck under the Moro Gulf in just over an hour. They began between " + both(Math.round(Math.min(...depths))) + " and " + both(Math.round(Math.max(...depths))) + " down, near the lower end of the Molucca Sea plate. The largest was slightly stronger than Palu, but its waves had to cross all that rock, and the strongest shaking on land was only " + level(moro) + ". USGS has a shaking map for " + maps + " of the " + six + " earthquakes of magnitude 6 or more here.",
      shot: "close", lift: 0, layers: { plates: true, volcanoes: false }, minMag: 6
    },
    {
      key: "types", title: "Three ways to break", select: -1,
      text: "Each ball is an earthquake of magnitude 6 or more with a USGS moment tensor, " + data.mechanisms.length + " in all. The colored parts of a ball were pushed outward first. In " + kinds[0] + " of them one block was shoved up over the other. In " + kinds[1] + " the ground pulled apart, and in " + kinds[2] + " two blocks slid past each other. The other " + kinds[3] + " are mixtures, " + Math.round(100 * kinds[3] / data.mechanisms.length) + "% of the total.",
      shot: { at: [30, -110, 20], turn: 30, tilt: 58, size: 1560, wide: 2300 }, lift: 0, layers: { land: false, plates: true, volcanoes: false, mechanisms: true }
    },
    {
      key: "tambora", title: "Tambora and its neighbors", select: -1, volcano: "Tambora", erupt: true,
      text: "The southern row follows the Australian plate from Sumbawa through Flores and out into the Banda Sea. Tambora, at its western end here, has the highest rating of any eruption on this map: " + tambora.top[0] + " of 8 on the explosivity index, for the one that began in " + tambora.top[1] + " and peaked in April 1815. From 2000 through 2025 the Smithsonian lists eruptions at " + sunda.filter(v => v.eruptions.length).length + " of the " + sunda.length + " volcanoes in this row, including " + ["Lewotobi", "Lewotolok"].filter(name => active("Sunda").includes(name)).join(" and ") + ".",
      shot: { at: over(122.6, -8.0, 40), turn: 8, tilt: 62, size: 760, wide: 1450 }, lift: 0, layers: { plates: false, volcanoes: true }, minMag: 7
    }
  ];
  return { chapters, facts };
}
