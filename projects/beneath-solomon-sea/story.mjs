// The chapters. Each one has a title, a text made from the data, a camera shot and a map state.
import { X, Z, shakeStep, fmt, both, tall, latText, lonText } from "/assets/js/beneath/data.mjs";

const GIZO = "usp000f83m", BOUGAINVILLE = "us10007uph", NEW_IRELAND = "usp000a3qq";

const list = n => [...Array(n).keys()];
const median = values => {
  const v = [...values].sort((a, b) => a - b), k = v.length >> 1;
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
};
const near = (v, step) => Math.round(v / step) * step;
const numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
// A camera target from a place on the map. y is the height in km.
const over = (lon, lat, y) => [X(lon), y, Z(lat)];

export function buildStory(data) {
  const { n, lon, lat, depth, mag, time, solid } = data;
  const all = list(n), count = test => all.reduce((c, i) => c + (test(i) ? 1 : 0), 0);
  const gizo = data.index(GIZO), bougainville = data.index(BOUGAINVILLE), first = data.index(NEW_IRELAND);

  const shallow = count(i => depth[i] < 70), below = n - shallow, deep = all.filter(i => depth[i] >= 300);
  const close = count(i => depth[i] >= 70 && data.gap(i).km <= 50), inside = deep.filter(i => data.gap(i).side === 1).length;

  // The western end on a line that runs a little east of north: a crest with a limb on each side.
  const west = { lon: 146.2, lat: -6.5, az: 20 };
  const line = list(121).map(k => (k - 60) * 0.05).map(t => [t, data.slabDepth("sol", west.lon + t * Math.tan(west.az * Math.PI / 180) / Math.cos(west.lat * Math.PI / 180), west.lat + t)]).filter(p => p[1] !== null);
  const crest = line.reduce((a, b) => b[1] < a[1] ? b : a), most = side => Math.max(...line.filter(side).map(p => p[1]));
  const south = most(p => p[0] < crest[0]);
  // The grid stops before the northern side does, so its lower end comes from the solid: the deepest cell on its top.
  let north = 0;
  for (const [t] of line) {
    const c = Math.round((west.lon + t * Math.tan(west.az * Math.PI / 180) / Math.cos(west.lat * Math.PI / 180) - 144) * 10), r = Math.round((west.lat + t + 12) * 10);
    for (let d = 0; d < solid.deep; d++) {
      const k = (d * solid.rows + r) * solid.cols + c;
      if (solid.body[k] > 128 && Math.abs(solid.top[k] - 128) < 40) north = Math.max(north, d * solid.step);
    }
  }

  const row = arc => data.volcanoes.filter(v => v.arc === arc), over_slab = [...row("Bismarck"), ...row("Bougainville")].filter(v => v.slab).map(v => v.slab);
  const erupted = data.volcanoes.filter(v => v.eruptions.length).sort((a, b) => b.eruptions.length - a.eruptions.length), eruptions = erupted.reduce((sum, v) => sum + v.eruptions.length, 0);

  const kinds = [0, 1, 2, 3].map(k => data.mechanisms.filter(m => m[1] === k).length);
  const level = i => { const [, roman, word] = shakeStep(data.detail(i).mmi); return roman + ", " + word; };
  const six = count(i => mag[i] >= 5.95), maps = count(i => data.detail(i).shake), assigned = count(i => mag[i] >= 5.95 && data.depthAssigned(i));

  // Everything of magnitude 7.5 or more in the two days that began with the New Ireland earthquake.
  const trio = all.filter(i => mag[i] >= 7.5 && time[i] >= time[first] && time[i] < time[first] + 2 * 86400);
  const hours = trio.map(i => Math.round((time[i] - time[first]) / 3600));

  // Deep earthquakes in the east, where Slab2 has no slab within reach.
  const alone = deep.filter(i => data.gap(i).side === 2 && data.gap(i).km > 140), span = values => [Math.min(...values), Math.max(...values)];
  const [nearest] = span(alone.map(i => data.gap(i).km)), aloneDepth = span(alone.map(i => depth[i])), aloneLon = span(alone.map(i => lon[i]));

  const facts = { six, maps, assigned, shallow, below, close, deep: deep.length, inside, kinds, crest, south, north, under: median(over_slab), eruptions, erupted: erupted.length, trio: trio.map(i => data.ids[i]), hours, alone: alone.map(i => data.ids[i]), nearest, aloneDepth, aloneLon };
  const chapters = [
    {
      key: "start", title: "A plate that leans back under itself", select: -1,
      text: "The floor of the Solomon Sea sinks under New Britain and Bougainville. The green sheet is the part that has gone down. It drops almost straight, turns a corner, and in places goes past vertical and hangs back under itself. Each ball is an earthquake. The land is lifted here so that you can see below it.",
      shot: { at: [-60, -40, 0], turn: 205, tilt: 72, size: 1450, wide: 2500 }, lift: 460, layers: { plates: true, volcanoes: false }
    },
    {
      key: "plates", title: "The deep ones are inside it", select: -1,
      text: "The USGS catalog lists " + fmt(n) + " earthquakes of magnitude 4.5 or more in this window from 2000 through 2025, and " + Math.round(100 * shallow / n) + "% began within " + both(70) + " of sea level. Of the deeper ones, " + Math.round(100 * close / below) + "% are within " + both(50) + " of the top of the slab in Slab2, a USGS model built from many of the same earthquakes. Of the " + deep.length + " that began " + both(300) + " down or deeper, " + inside + " lie inside the slab as drawn. The lines on it are " + both(50) + " apart in depth. Follow one and it turns by about a right angle between New Britain and Bougainville.",
      shot: { at: [-120, -300, -60], turn: 160, tilt: 60, size: 1150, wide: 1900 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }
    },
    {
      key: "past", title: "Past vertical", select: -1,
      text: "This cut crosses Bougainville from southwest to northeast. The plate comes in flat from the left, bends down, and by about " + both(220) + " it leans back the way it came. Lower down it swings out again. In Slab2 the steepest part leans " + Math.round(solid.steepest - 90) + "° past vertical. A depth grid cannot hold that, because one place on the map then has the plate at two or three depths. USGS gives this part as separate lines, and the map joins them to the grid.",
      cut: { lon: 154.3, lat: -5.6, az: 45 }, shot: "face", lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "arch", title: "At the western end, an arch", select: -1,
      text: "Near Lae the same plate goes down on both sides. Its crest is about " + both(near(crest[1], 5)) + " below New Guinea. In Slab2 one side reaches " + both(near(south, 10)) + " in the south and the other about " + both(near(north, 10)) + " in the north. The Molucca Sea plate in eastern Indonesia has the same shape. The land on each side has closed over both of them.",
      cut: west, shot: "face", lift: 0, layers: { plates: true, volcanoes: true }
    },
    {
      key: "volcanoes", title: "Volcanoes along the bend", select: -1,
      text: "A row of volcanoes follows the slab from the Bismarck Sea past Rabaul to Bougainville. The " + over_slab.length + " that have it below them in Slab2 stand a median of " + both(near(facts.under, 5)) + " above its top. Around that depth, water driven out of the plate helps the hot rock above it to melt. The Smithsonian lists " + eruptions + " eruptions at " + erupted.length + " of the " + data.volcanoes.length + " volcanoes on this map from 2000 through 2025. " + erupted[0].name + " has " + erupted[0].eruptions.length + " of them, more than any other. A cone smokes while its volcano erupts.",
      shot: { at: over(150.8, -5.4, -40), turn: 14, tilt: 62, size: 860, wide: 1750 }, lift: 0, layers: { plates: true, volcanoes: true }, minMag: 6, erupt: true
    },
    {
      key: "gizo", title: "Solomon Islands, 1 April 2007", select: gizo, more: ["shaking", "fault"], rupture: true, span: "2007",
      text: "This earthquake, of magnitude " + mag[gizo].toFixed(1) + ", is the largest here. It broke the shallow edge of the plate. In the USGS model the fault slipped as much as " + tall(data.fault(gizo).slip) + " over about a minute and a half, and shaking on land reached " + level(gizo) + ". A tsunami followed, and it is not on this map.",
      shot: "close", lift: 0, layers: { plates: false, volcanoes: false }
    },
    {
      key: "inside", title: "A break inside the plate", select: bougainville, more: ["shaking", "fault"],
      text: "In January 2017 an earthquake of magnitude " + mag[bougainville].toFixed(1) + " began " + both(Math.round(depth[bougainville])) + " under Bougainville. USGS places it within the sinking plate, not on the surface where the two plates meet. It was nearly as large as the one in 2007 but much deeper, and the strongest shaking on land was " + level(bougainville) + ".",
      shot: "close", lift: 0, layers: { plates: true, volcanoes: false }, minMag: 6
    },
    {
      key: "days", title: numbers[trio.length][0].toUpperCase() + numbers[trio.length].slice(1) + " large earthquakes in two days", select: first, more: ["shaking", "fault"],
      text: "On 16 November 2000 an earthquake of magnitude " + mag[trio[0]].toFixed(1) + " struck New Ireland. One of " + mag[trio[1]].toFixed(1) + " followed " + hours[1] + " hours later, and another of " + mag[trio[2]].toFixed(1) + " came " + hours[2] + " hours after the first. The first was a strike-slip earthquake above the slab, on the boundary between two small plates. The other two were on the slab or close to it. Press the arrows on the card to step through them.",
      shot: "close", lift: 0, layers: { plates: true, volcanoes: false }, minMag: 6
    },
    {
      key: "alone", title: numbers[alone.length][0].toUpperCase() + numbers[alone.length].slice(1) + " with no plate around them", select: alone.reduce((a, b) => mag[b] > mag[a] ? b : a),
      text: "Near Guadalcanal, " + numbers[alone.length] + " earthquakes began between " + both(Math.round(aloneDepth[0])) + " and " + both(Math.round(aloneDepth[1])) + " down. The nearest part of the slab in Slab2 is at least " + both(near(nearest, 10)) + " away, and the slab here ends far above them. USGS says that earthquakes this deep happen inside sunken plates. Which plate that would be here, this map cannot say.",
      shot: { at: over(157.6, -8.2, -290), turn: 330, tilt: 72, size: 980, wide: 1500 }, lift: 0, layers: { land: false, plates: true, volcanoes: false }
    },
    {
      key: "types", title: "Mostly squeezed", select: -1,
      text: "Each ball is an earthquake of magnitude 6 or more with a USGS moment tensor, " + data.mechanisms.length + " in all. The colored parts of a ball were pushed outward first. In " + kinds[0] + " of them, " + Math.round(100 * kinds[0] / data.mechanisms.length) + "%, one block was shoved up over the other. In " + kinds[1] + " the ground pulled apart, and in " + kinds[2] + " two blocks slid past each other. The other " + kinds[3] + " are mixtures.",
      shot: { at: [0, -110, 20], turn: 20, tilt: 55, size: 1300, wide: 2350 }, lift: 0, layers: { land: false, plates: true, volcanoes: false, mechanisms: true }
    }
  ];
  return { chapters, facts };
}
