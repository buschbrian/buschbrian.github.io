// Utah residents as points of light, one for each PER people. The places in a cell are random but the same each time.
import * as THREE from "three";
import { crowdFragment, crowdVertex } from "./shaders.js";
export const PER = 250;

export function crowd(land, people, shared) {
  let seed = 13;
  const chance = () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const spots = [], part = [], w = land.w >> 1, h = land.h + 1 >> 1, dense = new Float32Array(w * h);
  let left = PER / 2;
  for (let i = 0; i < people.n; i++) {
    const c = people.col[i], r = people.row[i];
    dense[(r >> 1) * w + Math.min(w - 1, c >> 1)] += people.count[i];
    // What is left over goes to the next cell, so the number of points fits the number of people.
    for (left += people.count[i]; left >= PER; left -= PER) { spots.push(c + chance(), 0, r + chance()); part.push(chance()); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  geometry.setAttribute("aChance", new THREE.Float32BufferAttribute(part, 1));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({ uniforms: { ...shared, uDot: { value: 2 }, uDotOn: { value: 1 } }, vertexShader: crowdVertex, fragmentShader: crowdFragment, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
  points.frustumCulled = false;
  points.renderOrder = 3;

  // The light of the crowd on the steps around it.
  let light = dense;
  for (let k = 0; k < 2; k++) {
    const next = new Float32Array(w * h);
    for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
      const i = r * w + c;
      next[i] = (4 * light[i] + 2 * (light[i - 1] + light[i + 1] + light[i - w] + light[i + w]) + light[i - w - 1] + light[i - w + 1] + light[i + w - 1] + light[i + w + 1]) / 16;
    }
    light = next;
  }
  const glow = new THREE.DataTexture(Uint8Array.from(light, v => 255 * (1 - Math.exp(-v / 5000))), w, h, THREE.RedFormat, THREE.UnsignedByteType);
  glow.minFilter = glow.magFilter = THREE.LinearFilter;
  glow.unpackAlignment = 1;
  glow.needsUpdate = true;
  return { points, glow, count: part.length };
}
