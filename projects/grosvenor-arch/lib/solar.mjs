// Approximate sun direction for a solar study. The formulas follow the NOAA
// general solar position equations (fractional year series). The input is
// local solar time, so the result does not depend on time zones.
// This is a simulation aid. It does not predict shadows or daylight.

const DEG = Math.PI / 180;

function fractionalYear(dayOfYear, solarHour) {
  return ((2 * Math.PI) / 365) * (dayOfYear - 1 + (solarHour - 12) / 24);
}

export function declinationDegrees(dayOfYear, solarHour = 12) {
  const g = fractionalYear(dayOfYear, solarHour);
  const rad =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  return rad / DEG;
}

// Minutes that apparent solar time runs ahead of mean solar time.
export function equationOfTimeMinutes(dayOfYear, solarHour = 12) {
  const g = fractionalYear(dayOfYear, solarHour);
  return (
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g))
  );
}

// Altitude above the horizon and azimuth clockwise from true north, in degrees.
export function solarPosition({ dayOfYear, solarHour, latitudeDeg }) {
  const decl = declinationDegrees(dayOfYear, solarHour) * DEG;
  const lat = latitudeDeg * DEG;
  const hourAngle = (solarHour - 12) * 15 * DEG;
  const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
  const altitude = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const az = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat),
  );
  const azimuthDeg = ((az / DEG + 180) % 360 + 360) % 360;
  return {
    altitudeDeg: altitude / DEG,
    azimuthDeg,
    declinationDeg: decl / DEG,
    belowHorizon: altitude < 0,
  };
}

// Unit vector toward the sun in scene axes: +x east, +y up, -z north.
export function sunVector(altitudeDeg, azimuthDeg) {
  const el = altitudeDeg * DEG;
  const az = azimuthDeg * DEG;
  const c = Math.cos(el);
  return [c * Math.sin(az), Math.sin(el), -c * Math.cos(az)];
}

// Converts local solar time to clock time in a standard time zone.
// utcOffsetHours is -7 for Mountain Standard Time. longitudeDeg is east-positive.
export function clockHourFromSolar(solarHour, dayOfYear, longitudeDeg, utcOffsetHours) {
  const offsetMinutes = 4 * (longitudeDeg - 15 * utcOffsetHours) + equationOfTimeMinutes(dayOfYear, solarHour);
  return solarHour - offsetMinutes / 60;
}

export function formatClock(hour) {
  const total = Math.round((((hour % 24) + 24) % 24) * 60);
  const h24 = Math.floor(total / 60) % 24;
  const m = total % 60;
  const suffix = h24 < 12 ? "a.m." : "p.m.";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

// Utah uses Mountain Daylight Time (UTC-6) from March to early November and
// Mountain Standard Time (UTC-7) for the rest of the year.
export const STUDY_DAYS = Object.freeze([
  { id: "capture", label: "December 12 (capture day)", dayOfYear: 346, utcOffsetHours: -7, zone: "MST" },
  { id: "winter", label: "December 21 (winter solstice)", dayOfYear: 355, utcOffsetHours: -7, zone: "MST" },
  { id: "spring", label: "March 20 (equinox)", dayOfYear: 79, utcOffsetHours: -6, zone: "MDT" },
  { id: "summer", label: "June 21 (summer solstice)", dayOfYear: 172, utcOffsetHours: -6, zone: "MDT" },
  { id: "autumn", label: "September 22 (equinox)", dayOfYear: 265, utcOffsetHours: -6, zone: "MDT" },
]);

// Picks a sky palette for a sun altitude. The keys match the viewer presets.
export function skyForAltitude(altitudeDeg) {
  if (altitudeDeg < -6) return "night";
  if (altitudeDeg < 0) return "blue";
  if (altitudeDeg < 12) return "golden";
  return "morning";
}
