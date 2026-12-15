import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STUDY_DAYS, clockHourFromSolar, declinationDegrees, equationOfTimeMinutes, formatClock,
  skyForAltitude, solarPosition, sunVector,
} from "../projects/grosvenor-arch/lib/solar.mjs";

const meta = JSON.parse(readFileSync(new URL("../projects/grosvenor-arch/assets/scene-meta.json", import.meta.url), "utf8"));
const lat = meta.transform.lat0;
const lon = meta.transform.lon0;

test("the sun is due south at local solar noon on every study day", () => {
  for (const day of STUDY_DAYS) {
    const p = solarPosition({ dayOfYear: day.dayOfYear, solarHour: 12, latitudeDeg: lat });
    assert.ok(Math.abs(p.azimuthDeg - 180) < 1e-6, day.id);
    assert.ok(Math.abs(p.altitudeDeg - (90 - lat + p.declinationDeg)) < 1e-6, day.id);
  }
});

test("declination stays within the tilt of the earth and has the right sign by season", () => {
  for (let d = 1; d <= 365; d += 1) assert.ok(Math.abs(declinationDegrees(d)) < 23.6);
  assert.ok(declinationDegrees(172) > 23);
  assert.ok(declinationDegrees(355) < -23);
  assert.ok(Math.abs(declinationDegrees(79)) < 1);
});

test("morning sun is east of south and afternoon sun is west of south", () => {
  for (const day of STUDY_DAYS) {
    const am = solarPosition({ dayOfYear: day.dayOfYear, solarHour: 9, latitudeDeg: lat });
    const pm = solarPosition({ dayOfYear: day.dayOfYear, solarHour: 15, latitudeDeg: lat });
    assert.ok(am.azimuthDeg > 0 && am.azimuthDeg < 180, day.id);
    assert.ok(pm.azimuthDeg > 180 && pm.azimuthDeg < 360, day.id);
    assert.ok(Math.abs(am.altitudeDeg - pm.altitudeDeg) < 0.5, day.id);
  }
});

test("the sun is below the horizon at solar midnight and early on a winter morning", () => {
  for (const day of STUDY_DAYS) {
    assert.ok(solarPosition({ dayOfYear: day.dayOfYear, solarHour: 0, latitudeDeg: lat }).belowHorizon);
  }
  assert.ok(solarPosition({ dayOfYear: 355, solarHour: 6, latitudeDeg: lat }).belowHorizon);
  assert.ok(!solarPosition({ dayOfYear: 172, solarHour: 6, latitudeDeg: lat }).belowHorizon);
});

test("the sun vector is a unit vector in scene axes", () => {
  const south = sunVector(0, 180);
  assert.ok(Math.abs(south[2] - 1) < 1e-12);
  const east = sunVector(0, 90);
  assert.ok(Math.abs(east[0] - 1) < 1e-12);
  const up = sunVector(90, 0);
  assert.ok(Math.abs(up[1] - 1) < 1e-12);
  const v = sunVector(33, 141);
  assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-12);
});

test("the equation of time stays within its known range", () => {
  for (let d = 1; d <= 365; d += 1) assert.ok(Math.abs(equationOfTimeMinutes(d)) < 17.5);
  assert.ok(equationOfTimeMinutes(307) > 15);
  assert.ok(equationOfTimeMinutes(42) < -13);
});

test("solar noon at the arch comes after noon on Mountain Standard Time", () => {
  const clock = clockHourFromSolar(12, 346, lon, -7);
  const longitudeMinutes = -4 * (lon + 105);
  const expected = 12 + (longitudeMinutes - equationOfTimeMinutes(346)) / 60;
  assert.ok(Math.abs(clock - expected) < 1e-9);
  assert.ok(clock > 12 && clock < 12.75);
  assert.equal(formatClock(12.5), "12:30 p.m.");
  assert.equal(formatClock(9.75), "9:45 a.m.");
  assert.equal(formatClock(0), "12:00 a.m.");
});

test("sky palettes follow the sun altitude", () => {
  assert.equal(skyForAltitude(40), "morning");
  assert.equal(skyForAltitude(5), "golden");
  assert.equal(skyForAltitude(-3), "blue");
  assert.equal(skyForAltitude(-20), "night");
});
