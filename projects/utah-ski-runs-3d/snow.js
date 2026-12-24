// A simple model of the top of the snow, and the stations that report its depth.
//
// Three steps:
//   1. hollows fill and ridges thin
//   2. shaded northeast slopes keep more than southwest slopes
//   3. steep ground holds only so much
// It leaves out grooming, skier traffic, cornices, avalanche debris, trees and
// changes with elevation. It also has no wind direction: in the Little
// Cottonwood lidar, shelter from the west or northwest added nothing once
// step 2 was in.
//
// How far to trust it: the pattern matches measured depth with a correlation of
// about 0.7 at Izas, 0.3 to 0.5 at Davos and 0.6 in Little Cottonwood (90 m
// cells, elevation removed). At Izas and at Davos in 2012 it brought the
// downhill direction closer to the measured snow surface than bare ground did.
// At Davos in 2013 it did not.

// Step 1. Hollow relief is the mean ground height within 25 m, less the ground.
// Of the terrain measures tried at Izas in the Pyrenees, relief at 25 m tracked
// snow depth best (Revuelto and others 2014).
const HOLLOW_RADIUS = 25;
// Largest change in log depth, and the relief at which it levels off, as a
// share of the depth. My choice, between fits to Izas (1.0, 2.2) and Davos
// (0.1 to 0.5, 0.6 to 1.2). In low relief about 0.4 m of snow is gained for
// each metre of hollow.
const HOLLOW_GAIN = 0.6;
const HOLLOW_REACH = 1.5;

// Step 2. Fitted to lidar snow depth in Little Cottonwood Canyon, 18 March 2021.
// Sun and southwest wind both favour the northeast side; the data cannot
// separate them.
const NORTH_GAIN = 0.3;
const EAST_GAIN = 0.2;

// Step 3. The depth a slope can hold falls exponentially with its angle, the
// form used by SnowSlide (Bernhardt and Schulz 2010). Values fitted to Davos
// snow maps from 2012 and 2013: 2.6 m at 40 degrees, less by a factor of e for
// every 20 degrees more.
const HOLD_AT_40 = 2.6;
const HOLD_FOLD = 20;
const HOLD_RADIUS = 4;

// Mean over a square window. The window shrinks evenly near an edge, so a
// plain slope stays a plain slope.
function boxMean(source, cols, rows, reach) {
  const across = new Float32Array(source.length);
  const result = new Float32Array(source.length);
  const sum = new Float64Array(Math.max(cols, rows) + 1);
  for (let row = 0; row < rows; row++) {
    const start = row * cols;
    for (let i = 0; i < cols; i++) sum[i + 1] = sum[i] + source[start + i];
    for (let i = 0; i < cols; i++) {
      const half = Math.min(reach, i, cols - 1 - i);
      across[start + i] = (sum[i + half + 1] - sum[i - half]) / (2 * half + 1);
    }
  }
  for (let col = 0; col < cols; col++) {
    for (let i = 0; i < rows; i++) sum[i + 1] = sum[i] + across[i * cols + col];
    for (let i = 0; i < rows; i++) {
      const half = Math.min(reach, i, rows - 1 - i);
      result[i * cols + col] = (sum[i + half + 1] - sum[i - half]) / (2 * half + 1);
    }
  }
  return result;
}

// Top of the snow, for a depth in metres at a level, sheltered place. The grid
// must have no gaps: one missing height spoils its whole row and column.
// Set options.hollow, options.aspect or options.steep to false to leave a step out.
export function snowSurface(grid, depth, options = {}) {
  const { z, cols, rows, cell } = grid;
  const top = Float32Array.from(z);
  if (!(depth > 0)) return { ...grid, z: top };
  const { hollow = true, aspect = true, steep = true } = options;
  const broad = boxMean(z, cols, rows, Math.max(1, Math.round(HOLLOW_RADIUS / cell)));
  const near = boxMean(z, cols, rows, Math.max(1, Math.round(HOLD_RADIUS / cell)));

  for (let row = 0; row < rows; row++) {
    const up = Math.max(row - 1, 0) * cols;
    const down = Math.min(row + 1, rows - 1) * cols;
    const tall = Math.max((down - up) / cols, 1) * cell;
    for (let col = 0; col < cols; col++) {
      const left = Math.max(col - 1, 0);
      const right = Math.min(col + 1, cols - 1);
      const wide = Math.max(right - left, 1) * cell;
      const i = row * cols + col;
      let snow = depth;
      if (hollow) snow *= Math.exp(HOLLOW_GAIN * Math.tanh((broad[i] - z[i]) / (HOLLOW_REACH * depth)));
      if (aspect) {
        // Parts of the slope that face north and east, from 0 to 1.
        const north = (broad[down + col] - broad[up + col]) / tall;
        const east = (broad[row * cols + left] - broad[row * cols + right]) / wide;
        snow *= 1 + (NORTH_GAIN * north + EAST_GAIN * east) / Math.sqrt(1 + north * north + east * east);
      }
      if (steep) {
        const rise = Math.hypot((near[down + col] - near[up + col]) / tall, (near[row * cols + right] - near[row * cols + left]) / wide);
        const angle = Math.atan(rise) * 180 / Math.PI;
        const full = snow / (HOLD_AT_40 * Math.exp((40 - angle) / HOLD_FOLD));
        snow /= Math.sqrt(1 + full * full);
      }
      top[i] = z[i] + snow;
    }
  }
  return { ...grid, z: top };
}

// Snow stations run by the Natural Resources Conservation Service, first choice
// first. Distance is from the middle of the mapped runs. typical
// is the median depth in metres on the days in TYPICAL_DAYS, over the years
// given. Made by pipeline/snow-stations.py.
export const TYPICAL_DAYS = ["01-01", "02-01", "03-01", "04-01"];
export const STATIONS = {
  "beaver-mountain": [
    { id: "1115:UT:SNTL", name: "Klondike Narrows", elevation: 2219, distanceKm: 3.7, typical: [0.79, 1.07, 1.45, 1.32], years: [2010, 2026] },
    { id: "484:ID:SNTL", name: "Franklin Basin", elevation: 2481, distanceKm: 9.6, typical: [0.98, 1.33, 1.73, 1.66], years: [1997, 2026] },
  ],
  "cherry-peak": [
    { id: "1113:UT:SNTL", name: "Tony Grove RS", elevation: 1926, distanceKm: 15.4, typical: [0.48, 0.74, 0.81, 0.48], years: [2010, 2026] },
    { id: "1115:UT:SNTL", name: "Klondike Narrows", elevation: 2219, distanceKm: 13.5, typical: [0.79, 1.07, 1.45, 1.32], years: [2010, 2026] },
  ],
  "powder-mountain": [
    { id: "1300:UT:SNTL", name: "Powder Mountain", elevation: 2588, distanceKm: 1.1, typical: [1.02, 1.24, 1.57, 1.91], years: [2022, 2026] },
    { id: "332:UT:SNTL", name: "Ben Lomond Peak", elevation: 2344, distanceKm: 15.1, typical: [1.02, 1.6, 2.01, 1.93], years: [1998, 2026] },
  ],
  "nordic-valley": [
    { id: "333:UT:SNTL", name: "Ben Lomond Trail", elevation: 1820, distanceKm: 10.0, typical: [0.81, 1.09, 1.27, 1.02], years: [2002, 2026] },
    { id: "582:UT:SNTL", name: "Little Bear", elevation: 1993, distanceKm: 12.0, typical: [0.51, 0.69, 0.81, 0.44], years: [2005, 2026] },
  ],
  "snowbasin": [
    { id: "332:UT:SNTL", name: "Ben Lomond Peak", elevation: 2344, distanceKm: 20.6, typical: [1.02, 1.6, 2.01, 1.93], years: [1998, 2026] },
    { id: "474:UT:SNTL", name: "Farmington", elevation: 2414, distanceKm: 25.6, typical: [1.19, 1.63, 2.03, 2.11], years: [1998, 2026] },
  ],
  "park-city": [
    { id: "814:UT:SNTL", name: "Thaynes Canyon", elevation: 2822, distanceKm: 3.7, typical: [0.84, 1.22, 1.52, 1.57], years: [1998, 2026] },
    { id: "366:UT:SNTL", name: "Brighton", elevation: 2679, distanceKm: 6.7, typical: [0.79, 1.14, 1.27, 1.35], years: [1998, 2026] },
  ],
  "deer-valley": [
    { id: "814:UT:SNTL", name: "Thaynes Canyon", elevation: 2822, distanceKm: 4.3, typical: [0.84, 1.22, 1.52, 1.57], years: [1998, 2026] },
    { id: "366:UT:SNTL", name: "Brighton", elevation: 2679, distanceKm: 8.5, typical: [0.79, 1.14, 1.27, 1.35], years: [1998, 2026] },
  ],
  "solitude": [
    { id: "366:UT:SNTL", name: "Brighton", elevation: 2679, distanceKm: 2.3, typical: [0.79, 1.14, 1.27, 1.35], years: [1998, 2026] },
    { id: "628:UT:SNTL", name: "Mill-D North", elevation: 2725, distanceKm: 5.9, typical: [0.91, 1.17, 1.59, 1.57], years: [2005, 2026] },
  ],
  "brighton": [
    { id: "366:UT:SNTL", name: "Brighton", elevation: 2679, distanceKm: 0.8, typical: [0.79, 1.14, 1.27, 1.35], years: [1998, 2026] },
    { id: "814:UT:SNTL", name: "Thaynes Canyon", elevation: 2822, distanceKm: 5.3, typical: [0.84, 1.22, 1.52, 1.57], years: [1998, 2026] },
  ],
  "alta": [
    { id: "766:UT:SNTL", name: "Snowbird", elevation: 2795, distanceKm: 3.1, typical: [1.16, 1.64, 2.18, 2.4], years: [2003, 2026] },
    { id: "1308:UT:SNTL", name: "Atwater", elevation: 2667, distanceKm: 1.7, typical: [1.19, 1.89, 2.5, 3.15], years: [2023, 2026] },
  ],
  "snowbird": [
    { id: "766:UT:SNTL", name: "Snowbird", elevation: 2795, distanceKm: 0.6, typical: [1.16, 1.64, 2.18, 2.4], years: [2003, 2026] },
    { id: "1308:UT:SNTL", name: "Atwater", elevation: 2667, distanceKm: 2.9, typical: [1.19, 1.89, 2.5, 3.15], years: [2023, 2026] },
  ],
  "sundance": [
    { id: "820:UT:SNTL", name: "Timpanogos Divide", elevation: 2493, distanceKm: 5.9, typical: [0.81, 1.08, 1.38, 1.14], years: [1997, 2026] },
    { id: "1039:UT:SNTL", name: "Cascade Mountain", elevation: 2362, distanceKm: 10.9, typical: [0.77, 1.02, 1.24, 1.14], years: [2003, 2026] },
  ],
  "eagle-point": [
    { id: "339:UT:SNTL", name: "Big Flat", elevation: 3146, distanceKm: 3.0, typical: [0.84, 1.13, 1.4, 1.5], years: [1997, 2026] },
    { id: "621:UT:SNTL", name: "Merchant Valley", elevation: 2655, distanceKm: 5.5, typical: [0.66, 0.84, 1.02, 1.07], years: [2004, 2026] },
  ],
  "brian-head": [
    { id: "1154:UT:SNTL", name: "Brian Head", elevation: 3060, distanceKm: 1.5, typical: [0.69, 0.94, 1.19, 1.22], years: [2012, 2026] },
    { id: "390:UT:SNTL", name: "Castle Valley", elevation: 2926, distanceKm: 9.9, typical: [0.56, 0.79, 1.02, 0.81], years: [2004, 2026] },
  ],
};

const SERVICE = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data";
// How old a reading may be before the second station is used. My choice.
const MAX_AGE_DAYS = 7;

// Latest reading on or before a day, or null when there is none to trust.
export function latestReading(values = []) {
  const good = values.filter(({ value }) => Number.isFinite(value) && value >= 0 && value < 400);
  return good.length ? good.reduce((a, b) => (b.date > a.date ? b : a)) : null;
}

// Depth in metres near a resort, today or on a date given as YYYY-MM-DD.
// station is an entry from STATIONS; date is the day of the reading.
export async function readDepth(slug, date) {
  const stations = STATIONS[slug];
  if (!stations) throw new Error(`No snow station for ${slug}`);
  const end = date ?? new Date().toLocaleDateString("en-CA", { timeZone: "America/Denver" });
  const begin = new Date(Date.parse(end) - MAX_AGE_DAYS * 86400000).toISOString().slice(0, 10);
  const query = `stationTriplets=${stations.map((s) => s.id).join(",")}&elements=SNWD&duration=DAILY&beginDate=${begin}&endDate=${end}`;
  const reply = await fetch(`${SERVICE}?${query}`, { signal: AbortSignal.timeout(15000) });
  if (!reply.ok) throw new Error(`Snow station service answered ${reply.status}`);
  const records = await reply.json();
  for (const station of stations) {
    const record = records.find((r) => r.stationTriplet === station.id);
    const reading = latestReading(record?.data?.[0]?.values);
    if (reading) return { metres: reading.value * 0.0254, station, date: reading.date };
  }
  throw new Error(`No recent snow depth near ${slug}`);
}
