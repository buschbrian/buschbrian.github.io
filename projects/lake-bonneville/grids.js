import * as THREE from "three";

// Turning grids of numbers into textures. The four rivers page uses these too.
export function data2d(array, cols, rows, format, type) {
  const texture = new THREE.DataTexture(array, cols, rows, format, type);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

// Half floats take two bytes each and every graphics card can blend between them. A full float has
// 8 bits for its scale and 23 for its digits. A half float has 5 and 10. So shift the bits down,
// correct the scale, and round. Reading the bits as whole numbers is quick for millions of cells.
export function halves(floats) {
  const bits = new Uint32Array(floats.buffer), out = new Uint16Array(floats.length);
  for (let i = 0; i < out.length; i++) {
    const size = bits[i] & 0x7fffffff;
    out[i] = bits[i] >>> 16 & 0x8000 | (size < 0x38800000 ? 0 : size > 0x477fe000 ? 0x7bff : size + 0x1000 - 0x38000000 >>> 13);
  }
  return out;
}

// Five smaller copies go with each grid, each one half as wide as the last. When the camera is
// far away, one pixel covers many cells. Reading a smaller copy gives their average, where the
// full grid would give one cell picked at random and a ragged, flickering shore.
export function heights(values, cols, rows, meters, lowest = false) {
  let from = new Float32Array(values.length), w = cols, h = rows;
  for (let i = 0; i < values.length; i++) from[i] = meters(values[i]);
  const mipmaps = [];
  for (let level = 0; level < 6; level++) {
    mipmaps.push({ data: halves(from), width: w, height: h });
    const nw = w >> 1, nh = h >> 1, next = new Float32Array(nw * nh);
    for (let r = 0, i = 0; r < nh; r++) {
      for (let c = 0; c < nw; c++, i++) {
        const o = 2 * r * w + 2 * c, a = from[o], b = from[o + 1], d = from[o + w], e = from[o + w + 1];
        next[i] = lowest ? Math.min(a, b, d, e) : (a + b + d + e) / 4;
      }
    }
    [from, w, h] = [next, nw, nh];
  }
  const texture = data2d(mipmaps[0].data, cols, rows, THREE.RedFormat, THREE.HalfFloatType);
  texture.mipmaps = mipmaps;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}
