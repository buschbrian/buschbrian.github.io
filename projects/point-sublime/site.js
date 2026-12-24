import * as THREE from "three";
import { data2d, halves } from "/projects/lake-bonneville/grids.js";
import { SHEETS } from "./places.js";

const RAD = Math.PI / 180;
export const DATA = new URL("./data/", import.meta.url);

// Bytes from build.py: for each surface between two layers, its height on a coarse grid.
export function surfaces({ cols, rows, count }, bytes) {
  const n = cols * rows * count;
  if (bytes.length !== 2 * n) throw Error("Incomplete rock layers");
  return Float32Array.from({ length: n }, (_, i) => bytes[i] << 8 | bytes[n + i]);
}

// The colors of the sky around the horizon, one column for every five degrees. Between the last sheet and the first,
// where Holmes drew nothing, one blends into the other.
export function dome({ sheets, sky }) {
  const known = sheets.flatMap(([left, right], i) => sky[i][0].map((_, c) => [left + (right - left) * (.045 + .91 * c / 7), sky[i].map(row => row[c])]));
  known.push([known[0][0] + 360, known[0][1]]);
  const out = new Uint8Array(72 * 6 * 4).fill(255);
  for (let c = 0; c < 72; c++) {
    const b = (c * 5 + 2.5 - known[0][0] + 720) % 360 + known[0][0], k = known.findIndex(([at]) => at > b), [[from, a], [to, z]] = [known[k - 1], known[k]], t = (b - from) / (to - from);
    for (let r = 0; r < 6; r++) for (let j = 0; j < 3; j++) out[(r * 72 + c) * 4 + j] = Math.round(a[r][j] + (z[r][j] - a[r][j]) * t);
  }
  return out;
}

export const site = {
  defines: { ROCKS: 1 }, reach: [-1900, 1800], tilt: [-70, 30], area: [-20000, 20000, -14000, 16000], hour: 16, coarse: ["core", "far"],
  // Each sheet has its own place to look. A tall screen shows part of one.
  crest(wide, tall, { sheets }, name = "east") {
    const i = SHEETS.findIndex(s => s.id === name), aspect = wide / tall, half = Math.min(aspect < 1.1 ? 20 : 24, 45 / aspect), top = Math.min(9, half * .42);
    return { turn: aspect < 1.1 ? SHEETS[i].turn : (sheets[i][0] + sheets[i][1]) / 2, pitch: top - half, half };
  },
  uniforms({ info, eye, layers }) {
    const { cols, rows, cell, x, y, count } = info.layers, size = cols * rows;
    const rocks = [0, 4, 8].map(first => {
      const a = new Float32Array(size * 4).fill(-9000);
      for (let k = first; k < Math.min(first + 4, count); k++) for (let i = 0; i < size; i++) a[i * 4 + k - first] = layers[k * size + i] - eye;
      return data2d(halves(a), cols, rows, THREE.RGBAFormat, THREE.HalfFloatType);
    });
    const sky = data2d(dome(info), 72, 6, THREE.RGBAFormat, THREE.UnsignedByteType);
    sky.wrapS = THREE.RepeatWrapping;
    // Holmes's inks as inks.py measured them, then two for the plants, which are close to black on the sheets.
    // The shade of all layers is drawn closer together, since the lowest ones show on small parts of the sheets.
    const mean = [0, 1, 2].map(j => info.inks.reduce((sum, t) => sum + t[0][j], 0) / info.inks.length);
    const tones = [...info.inks.map(([dark, ...rest]) => [dark.map((v, j) => v * .4 + mean[j] * .6), ...rest]), [[58, 40, 24], [96, 72, 42], [138, 108, 64]], [[70, 46, 28], [120, 84, 54], [150, 108, 70]]].flat().map(c => new THREE.Vector3(...c).divideScalar(255));
    return {
      uRocks: { value: rocks }, uRockBox: { value: new THREE.Vector4(x, y, cols * cell, rows * cell) }, uDome: { value: sky }, uTones: { value: tones },
      uSheets: { value: info.sheets.map(s => new THREE.Vector4(...s).multiplyScalar(RAD)) }
    };
  }
};
