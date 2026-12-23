// The chapters. Each one has a title, a text made from the data, a camera shot and a map state.
import { X, Z, at, WEST_LON, SOUTH_LAT, shakeStep, fmt, both, tall } from "/assets/js/beneath/data.mjs";

const GREAT = "official19640328033616_30", DENALI = "ak002e435qpj", ANCHORAGE = "ak018fcnsk91", KODIAK = "us2000cmy3";
const FIVE = ["us7000asvb", "us6000c9hg", "ak0219neiszm", "us7000kg30", "us7000qd1y"], CHIGNIK = FIVE[2];
const DAY = 86400;

const list = n => [...Array(n).keys()];
const median = values => {
  const v = [...values].sort((a, b) => a - b), k = v.length >> 1;
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
};
const near = (v, step) => Math.round(v / step) * step;
// A camera target from a longitude and latitude. y is the height in km.
const over = (lon, lat, y) => { const [u, v] = at(lon, lat); return [X(u), y, Z(v)]; };
const cutAt = (lon, lat, az) => { const [u, v] = at(lon, lat); return { lon: u, lat: v, az }; };

export function buildStory(data) {
  const { n, lon, lat, depth, mag, time, slabDepth } = data;
  const all = list(n), count = test => all.reduce((c, i) => c + (test(i) ? 1 : 0), 0);
  const [great, denali, anchorage, kodiak, chignik] = [GREAT, DENALI, ANCHORAGE, KODIAK, CHIGNIK].map(id => data.index(id)), five = FIVE.map(id => data.index(id));
  const apart = (a, b) => Math.hypot(X(lon[a]) - X(lon[b]), Z(lat[a]) - Z(lat[b]));
  const after = (i, km, days) => count(k => time[k] > time[i] && time[k] < time[i] + days * DAY && apart(k, i) < km);

  // The top and bottom of the plate as drawn, in km, or null where it is not drawn.
  const plate = data.plates.pacific;
  const drawn = i => {
    const c = Math.round((lon[i] - WEST_LON) * 10), r = Math.round((lat[i] - SOUTH_LAT) * 10), k = r * plate.cols + c;
    return plate.cover[k] > 127 ? [plate.top[k] / 10, plate.bottom[k] / 10] : null;
  };
  const inside = i => { const p = drawn(i); return Boolean(p) && depth[i] >= p[0] && depth[i] <= p[1]; };
  const below = all.filter(i => depth[i] >= 30), within = below.filter(inside).length, deep = count(i => depth[i] >= 200);

  // The top of the plate at real places.
  const top = (lo, la) => slabDepth("alu", ...at(lo, la));
  const volcano = name => data.volcanoes.find(v => v.name === name);
  const redoubt = volcano("Redoubt"), city = top(-149.9, 61.22), coast = top(-149.44, 60.1);

  const moment = i => 10 ** (1.5 * mag[i]), energy = moment(great) / all.reduce((sum, i) => sum + moment(i), 0);
  const patches = data.fault(great).patches, corners = patches.flatMap(r => list(4).map(k => [X(r[k * 3]), Z(r[k * 3 + 1])]));
  const long = corners.reduce((m, a) => corners.reduce((q, b) => Math.max(q, Math.hypot(a[0] - b[0], a[1] - b[1])), m), 0);

  const row = data.volcanoes.filter(v => v.slab), erupted = data.volcanoes.filter(v => v.eruptions.length).sort((a, b) => b.eruptions.length - a.eruptions.length);
  const eruptions = erupted.reduce((sum, v) => sum + v.eruptions.length, 0);

  // The stretch without volcanoes, from Hayes to Buzzard Creek: everything deep whose place falls between the two.
  const a = volcano("Hayes"), b = volcano("Buzzard Creek"), way = [X(b.lon) - X(a.lon), Z(b.lat) - Z(a.lat)], gap = Math.hypot(...way);
  const along = i => ((X(lon[i]) - X(a.lon)) * way[0] + (Z(lat[i]) - Z(a.lat)) * way[1]) / gap;
  const aside = i => Math.abs((X(lon[i]) - X(a.lon)) * way[1] - (Z(lat[i]) - Z(a.lat)) * way[0]) / gap;
  const under = count(i => depth[i] >= 70 && along(i) > 0 && along(i) < gap && aside(i) < 100);

  const spread = Math.max(...five.flatMap(i => five.map(k => apart(i, k))));
  const kinds = [0, 1, 2, 3].map(k => data.mechanisms.filter(m => m[1] === k).length);
  const level = i => { const [, roman, word] = shakeStep(data.detail(i).mmi); return roman + ", " + word; };
  const six = count(i => mag[i] >= 5.95), maps = count(i => data.detail(i).shake), assigned = count(i => mag[i] >= 5.95 && data.depthAssigned(i));
  const strong = count(i => mag[i] >= 4.5), before = count(i => time[i] < time[kodiak] && apart(i, kodiak) < 150), swarm = after(kodiak, 150, 30);
  const inPlate = depth[anchorage] - drawn(anchorage)[0], later = after(anchorage, 50, 31);

  const facts = { six, maps, assigned, eruptions, erupted: erupted.length, kinds, below: below.length, within, deep, city, coast, redoubt: redoubt.slab, energy, long, row: median(row.map(v => v.slab)), gap, under, spread, strong, before, swarm, inPlate, later };
  const chapters = [
    {
      key: "start", title: "Alaska, lifted off its earthquakes", select: -1,
      text: "Each ball is an earthquake, and the blue sheet is the Pacific plate sliding under Alaska. The catalog lists " + fmt(n) + " of magnitude 2.5 or more in this block from 2000 through 2025. The other maps in this series start at 4.5. Here that would leave only " + fmt(strong) + ", but the instruments in Alaska catch many of the smaller ones too. The land is lifted so that you can see below it.",
      shot: { at: [0, 20, 20], turn: 22, tilt: 78, size: 1150, wide: 2050 }, lift: 300, layers: { plates: true, volcanoes: false }
    },
    {
      key: "plate", title: "They follow the plate down", select: -1,
      text: "Of the " + fmt(below.length) + " earthquakes that began " + both(30) + " down or deeper, " + Math.round(100 * within / below.length) + "% lie inside the plate as drawn from Slab2, a USGS model built in part from earthquakes like these. They bend with it all the way from the Aleutians to the interior. Below about " + both(200) + " they all but stop. Only " + fmt(deep) + " began that far down.",
      shot: { at: [-60, -110, 0], turn: 235, tilt: 78, size: 900, wide: 1500 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }
    },
    {
      key: "inlet", title: "A slice through Cook Inlet", select: -1,
      text: "This cut runs from the Gulf of Alaska, on the right, across Cook Inlet and into the mountains. The plate slides in at a low angle. Its top is about " + both(near(coast, 5)) + " below Seward on the coast and " + both(near(city, 5)) + " below Anchorage. Farther inland it bends down, and it is about " + both(near(redoubt.slab, 5)) + " below Redoubt, one of the volcanoes on the far side of the inlet.",
      cut: cutAt(-152, 60.2, 110), shot: { at: over(-151.6, 60.1, -95), turn: -20, tilt: 82, size: 440, wide: 880 }, lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "1964", title: "Good Friday, 1964", select: great, more: ["shaking", "fault"],
      text: "This is the strongest earthquake recorded in the United States and the second strongest in the world. The ground shook for about four and a half minutes. It is older than the rest of this map, so only its start, its shaking and the area that broke are here. That area is about " + both(near(long, 10)) + " long. The usual formula gives it more than " + near(energy - 5, 10) + " times the energy of all " + fmt(n) + " of the others together.",
      shot: { at: over(-151, 58.9, 40), turn: 18, tilt: 68, size: 760, wide: 1120 }, lift: 190, layers: { plates: false, volcanoes: false }
    },
    {
      key: "volcanoes", title: "Volcanoes above the bend", select: -1, erupt: true,
      text: "Of the " + data.volcanoes.length + " volcanoes in this block, " + row.length + " stand in a line above the plate, where its top is a median of " + both(near(facts.row, 5)) + " down. Around that depth, water driven out of the plate helps the hot rock above it to melt. The Smithsonian lists " + eruptions + " eruptions at " + erupted.length + " of them from 2000 through 2025, " + erupted[0].eruptions.length + " at " + erupted[0].name + " alone. The strongest was at Okmok in 2008. A cone smokes while its volcano erupts.",
      shot: { at: over(-160.5, 56.2, -20), turn: 28, tilt: 62, size: 640, wide: 1300 }, lift: 0, layers: { plates: true, volcanoes: true, faults: false }, minMag: 6
    },
    {
      key: "gap", title: "Where the volcanoes stop", select: -1,
      text: "The line of volcanoes ends at Hayes, northwest of Anchorage. The next one on the list, Buzzard Creek, is " + both(near(gap, 10)) + " farther on, and it is only a pair of craters about 3,000 years old. Denali, the highest mountain in North America, stands between them and is not a volcano. The plate still goes down below, with " + fmt(under) + " earthquakes " + both(70) + " or deeper under this stretch. Why it feeds no volcanoes here is still debated.",
      shot: { at: over(-151, 62.6, 30), turn: 215, tilt: 77, size: 560, wide: 1000 }, lift: 220, layers: { plates: true, volcanoes: true, faults: false }
    },
    {
      key: "anchorage", title: "Under Anchorage, 2018", select: anchorage, more: ["shaking"],
      text: "On 30 November 2018 an earthquake of magnitude " + mag[anchorage].toFixed(1) + " began " + both(Math.round(depth[anchorage])) + " down, just north of the city. It was not on the boundary between the plates. It was about " + both(near(inPlate, 5)) + " below the top of the Pacific plate, which pulled apart there. The strongest shaking on land was " + level(anchorage) + ". The catalog lists " + fmt(later) + " more earthquakes within " + both(50) + " over the next 31 days.",
      shot: "close", lift: 0, layers: { plates: true, volcanoes: false }
    },
    {
      key: "denali", title: "The Denali Fault, 2002", select: denali, more: ["fault"], rupture: true, span: "denali",
      text: "On 3 November 2002 the ground broke along " + both(340) + " of the Alaska Range, mostly on the Denali Fault. The break ran east, under the Trans-Alaska Pipeline, and shifted the ground there by 14 to 20 ft (4 to 6 m). The pipeline held. It had been built to slide, on a fault that geologists had already mapped. The violet lines are active faults.",
      labels: [["Pipeline crossing", ...at(-145.74, 63.39)]],
      shot: { at: over(-145.4, 63.2, -10), turn: 34, tilt: 62, size: 260, wide: 400 }, lift: 0, layers: { land: false, plates: false, volcanoes: false }
    },
    {
      key: "kodiak", title: "The ocean plate breaks too", select: kodiak, more: ["fault"],
      text: "This earthquake of magnitude " + mag[kodiak].toFixed(1) + " struck southeast of Kodiak on 23 January 2018. It broke the Pacific plate itself, out at sea, before that part had reached the trench. In the 18 years before it the catalog lists " + fmt(before) + " earthquakes within " + both(150) + ". In the 30 days after it there were " + fmt(swarm) + ". USGS describes the main break as strike-slip, two sides sliding past each other.",
      shot: { at: over(-149.2, 56.4, -15), turn: 35, tilt: 50, size: 300, wide: 430 }, lift: 0, layers: { land: false, plates: false, volcanoes: false }
    },
    {
      key: "five", title: "Five in five years", select: chignik, more: ["fault"],
      text: "From July 2020 to July 2025 five earthquakes of magnitude 7 or more began within " + both(near(spread, 5)) + " of each other, near Sand Point. In three of them, USGS says, the plates slipped along or near the boundary between them. In the other two, rock slid sideways inside one plate or the other. The largest, of magnitude " + mag[chignik].toFixed(1) + ", is shown here. The arrows on the card lead to the others, and to great earthquakes nearby in 1938 and 1946.",
      shot: { at: over(-159.3, 55, -25), turn: 22, tilt: 52, size: 380, wide: 640 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }, minMag: 7
    },
    {
      key: "types", title: "Squeezed, stretched and sheared", select: -1,
      text: "Each ball is an earthquake of magnitude 6 or more with a USGS moment tensor, " + data.mechanisms.length + " in all. The colored parts of a ball were pushed outward first. In " + kinds[0] + " of them one block was shoved up over the other. In " + kinds[1] + " the ground pulled apart, and in " + kinds[2] + " two blocks slid past each other. The other " + kinds[3] + " are mixtures.",
      shot: { at: [-20, -60, 40], turn: 14, tilt: 60, size: 1150, wide: 1900 }, lift: 0, layers: { land: false, plates: true, volcanoes: false, mechanisms: true }
    }
  ];
  return { chapters, facts };
}
