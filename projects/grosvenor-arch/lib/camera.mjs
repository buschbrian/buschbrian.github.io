// Camera limits as plain math. The runtime raises the camera to the floor and
// then lets OrbitControls clamp the distance and the polar angle. This module
// repeats that order, so a shared link and the live controls agree.

import { CAMERA_LIMITS } from "./scene-presets.mjs";

const EPS = 1e-6;

const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function spherical(pos, target) {
  const dx = pos[0] - target[0];
  const dy = pos[1] - target[1];
  const dz = pos[2] - target[2];
  const radius = Math.hypot(dx, dy, dz);
  if (radius === 0) return { radius: 0, polar: 0, azimuth: 0 };
  return {
    radius,
    polar: Math.acos(clampNum(dy / radius, -1, 1)),
    azimuth: Math.atan2(dx, dz),
  };
}

function fromSpherical(target, radius, polar, azimuth) {
  const s = Math.sin(polar);
  return [
    target[0] + radius * s * Math.sin(azimuth),
    target[1] + radius * Math.cos(polar),
    target[2] + radius * s * Math.cos(azimuth),
  ];
}

function step(pos, target, limits) {
  const p = [pos[0], Math.max(pos[1], limits.floorY), pos[2]];
  let { radius, polar, azimuth } = spherical(p, target);
  if (radius === 0) {
    radius = limits.minDistance;
    polar = Math.PI / 2;
    azimuth = 0;
  }
  polar = clampNum(polar, Math.max(limits.minPolar, EPS), Math.min(limits.maxPolar, Math.PI - EPS));
  radius = clampNum(radius, limits.minDistance, limits.maxDistance);
  return fromSpherical(target, radius, polar, azimuth);
}

// Applies the floor, polar and distance limits until the position is stable.
// The position settles in one or two steps for all real targets.
export function clampCamera(pos, target, limits = CAMERA_LIMITS) {
  let p = [Number(pos[0]), Number(pos[1]), Number(pos[2])];
  for (let i = 0; i < 6; i += 1) {
    const next = step(p, target, limits);
    const moved = Math.hypot(next[0] - p[0], next[1] - p[1], next[2] - p[2]);
    p = next;
    if (moved < 1e-9) break;
  }
  return p;
}

export function isWithinLimits(pos, target, limits = CAMERA_LIMITS, tolerance = 1e-6) {
  const clamped = clampCamera(pos, target, limits);
  return Math.hypot(clamped[0] - pos[0], clamped[1] - pos[1], clamped[2] - pos[2]) <= tolerance;
}

// Compass heading of a view direction. Scene axes: +x east, +y up, -z north.
export function headingDegrees(direction) {
  const deg = (Math.atan2(direction[0], -direction[2]) * 180) / Math.PI;
  return (deg + 360) % 360;
}

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function compassLabel(deg) {
  return DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
