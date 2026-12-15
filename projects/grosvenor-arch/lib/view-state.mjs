// Share-link state for the Grosvenor Arch viewer.
// ?stop=below|across|above selects the story stop.
// ?view=v2_... holds an optional 3D view. URLSearchParams leaves "_", "*",
// "." and "-" as they are, so the value stays readable.
//
// Example: view=v2_c*-21.59*24.24*14.57*0.95*35.16*2.6_f*50_m*0_s*75_u*ft
//   c  camera position x y z, then target x y z (meters, scene axes)
//   f  field of view in degrees
//   m  shading mode 0 to 3
//   s  elevation slice in meters above the floor, 2 to 75 (75 = full height)
//   x  vertical section: axis "ew" or "ns", then the offset in meters
//   u  units: "ft" or "m"
//   p  up to two measurement points. In v2 each point is a surface tag
//      ("a" arch surface model, "t" USGS terrain), then x y z.
//      Older v1 links have x y z only, so their surface is unknown (null).
//
// Each field is checked alone. A bad field is dropped, and the others stay.
// A point is only a claim. The viewer checks it against the loaded geometry.

import { CAMERA_LIMITS, STORY_STOPS } from "./scene-presets.mjs";
import { clampCamera } from "./camera.mjs";
import { SECTION_AXES } from "./section.mjs";

export const VIEW_PREFIX = "v2";
export const LEGACY_PREFIX = "v1";
export const SURFACE_TAGS = Object.freeze({ a: "arch", t: "terrain" });
const TAG_FOR_SURFACE = Object.freeze({ arch: "a", terrain: "t" });
export const SLICE_MIN = 2;
export const SLICE_MAX = 75;
export const MODES = Object.freeze([0, 1, 2, 3]);
export const UNITS = Object.freeze(["ft", "m"]);
export const MAX_POINTS = 2;
export const MAX_VIEW_LENGTH = 600;

// Box that holds the arch model and its near terrain, in meters.
export const SCENE_BOX = Object.freeze({ minX: -260, maxX: 260, minY: -40, maxY: 200, minZ: -260, maxZ: 260 });
// The camera may be farther out, but the target must stay near the arch.
export const TARGET_BOX = Object.freeze({ minX: -240, maxX: 240, minY: -20, maxY: 140, minZ: -240, maxZ: 240 });

const NUMBER = /^-?\d{1,4}(\.\d{1,4})?$/;

function num(text) {
  if (typeof text !== "string" || !NUMBER.test(text)) return null;
  const v = Number(text);
  return Number.isFinite(v) ? v : null;
}

function inBox(p, box) {
  return p[0] >= box.minX && p[0] <= box.maxX && p[1] >= box.minY && p[1] <= box.maxY && p[2] >= box.minZ && p[2] <= box.maxZ;
}

const round = (v, digits) => Number(v.toFixed(digits));
const fmt = (v, digits) => String(round(v, digits));

export function parseStop(value) {
  return STORY_STOPS.includes(value) ? value : null;
}

export function roundSlice(value) {
  return Math.round(value * 2) / 2;
}

// True when the slice hides part of the rock. 75 means full height.
export function isSliced(slice) {
  return Number.isFinite(slice) && slice < SLICE_MAX;
}

// Points: v2 has [tag, x, y, z] for each point, v1 has [x, y, z].
// Returns null when any part is not valid.
function parsePoints(vals, tagged) {
  const size = tagged ? 4 : 3;
  if (vals.length === 0 || vals.length % size !== 0 || vals.length > MAX_POINTS * size) return null;
  const points = [];
  for (let i = 0; i < vals.length; i += size) {
    let group = vals.slice(i, i + size);
    let surface = null;
    if (tagged) {
      if (!Object.hasOwn(SURFACE_TAGS, group[0])) return null;
      surface = SURFACE_TAGS[group[0]];
      group = group.slice(1);
    }
    const pos = group.map(num);
    if (pos.some(v => v === null) || !inBox(pos, SCENE_BOX)) return null;
    points.push({ surface, pos });
  }
  return points;
}

export function parseView(raw, limits = CAMERA_LIMITS) {
  const result = { state: null, dropped: [] };
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_VIEW_LENGTH) return result;
  const parts = raw.split("_");
  if (parts[0] !== VIEW_PREFIX && parts[0] !== LEGACY_PREFIX) return result;
  const tagged = parts[0] === VIEW_PREFIX;
  const state = {};
  const seen = new Set();
  for (const part of parts.slice(1)) {
    const [key, ...vals] = part.split("*");
    if (seen.has(key)) {
      result.dropped.push(key);
      continue;
    }
    seen.add(key);
    if (key === "c") {
      const n = vals.map(num);
      if (n.length !== 6 || n.some(v => v === null)) { result.dropped.push("c"); continue; }
      const pos = n.slice(0, 3);
      const target = n.slice(3);
      if (!inBox(target, TARGET_BOX) || Math.hypot(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]) > limits.maxDistance * 2) {
        result.dropped.push("c");
        continue;
      }
      state.camera = { pos: clampCamera(pos, target, limits).map(v => round(v, 2)), target };
    } else if (key === "f") {
      const v = vals.length === 1 ? num(vals[0]) : null;
      if (v === null || v < limits.minFov || v > limits.maxFov) { result.dropped.push("f"); continue; }
      state.fov = v;
    } else if (key === "m") {
      const v = vals.length === 1 ? num(vals[0]) : null;
      if (v === null || !MODES.includes(v)) { result.dropped.push("m"); continue; }
      state.mode = v;
    } else if (key === "s") {
      const v = vals.length === 1 ? num(vals[0]) : null;
      if (v === null || v < SLICE_MIN || v > SLICE_MAX) { result.dropped.push("s"); continue; }
      state.slice = roundSlice(v);
    } else if (key === "x") {
      const v = vals.length === 2 ? num(vals[1]) : null;
      if (!SECTION_AXES.includes(vals[0]) || v === null || Math.abs(v) > 260) { result.dropped.push("x"); continue; }
      state.section = { axis: vals[0], offset: v };
    } else if (key === "u") {
      if (vals.length !== 1 || !UNITS.includes(vals[0])) { result.dropped.push("u"); continue; }
      state.units = vals[0];
    } else if (key === "p") {
      const points = parsePoints(vals, tagged);
      if (!points) { result.dropped.push("p"); continue; }
      state.points = points;
    } else {
      result.dropped.push(key || "?");
    }
  }
  // Measurement is off while the slice hides rock, so points from a sliced
  // view are dropped.
  if (state.points && isSliced(state.slice)) {
    delete state.points;
    result.dropped.push("p");
  }
  result.state = state;
  return result;
}

export function serializeView(state) {
  const parts = [VIEW_PREFIX];
  if (state.camera) {
    const v = [...state.camera.pos, ...state.camera.target].map(x => fmt(x, 2));
    parts.push(`c*${v.join("*")}`);
  }
  if (Number.isFinite(state.fov)) parts.push(`f*${fmt(state.fov, 1)}`);
  if (MODES.includes(state.mode)) parts.push(`m*${state.mode}`);
  if (Number.isFinite(state.slice)) parts.push(`s*${fmt(roundSlice(state.slice), 1)}`);
  if (state.section && SECTION_AXES.includes(state.section.axis) && Number.isFinite(state.section.offset)) {
    parts.push(`x*${state.section.axis}*${fmt(state.section.offset, 2)}`);
  }
  if (UNITS.includes(state.units)) parts.push(`u*${state.units}`);
  // Only points with a known surface go into a link.
  const points = Array.isArray(state.points)
    ? state.points.filter(p => p && Object.hasOwn(TAG_FOR_SURFACE, p.surface) && Array.isArray(p.pos)).slice(0, MAX_POINTS)
    : [];
  if (points.length > 0 && !isSliced(state.slice)) {
    const flat = points.flatMap(p => [TAG_FOR_SURFACE[p.surface], ...p.pos.map(x => fmt(x, 2))]);
    parts.push(`p*${flat.join("*")}`);
  }
  return parts.join("_");
}

// Reads ?stop and ?view from a URL. Bad values give null.
export function readUrlState(href) {
  const url = new URL(href);
  const stop = parseStop(url.searchParams.get("stop"));
  const view = url.searchParams.has("view") ? parseView(url.searchParams.get("view")) : { state: null, dropped: [] };
  return { stop, view: view.state, dropped: view.dropped };
}

// Builds a URL with the stop and optional view. Other query values and the
// hash stay as they are.
export function buildUrl(href, { stop, view } = {}) {
  const url = new URL(href);
  if (stop === null) url.searchParams.delete("stop");
  else if (parseStop(stop)) url.searchParams.set("stop", stop);
  if (view === null) url.searchParams.delete("view");
  else if (view) url.searchParams.set("view", serializeView(view));
  return url.toString();
}
