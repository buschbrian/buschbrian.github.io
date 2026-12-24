// Loose river stones around you, in the shallows and on the bars. Lidar is too coarse to show them, so their places and shapes are made up.
// Each stone has a fixed place: it is worked out from the square of ground it lies in, so it is there again when you come back.
import * as THREE from "three";
import { NOISE, LIGHT, BOUNCE, HAZE } from "./shaders.js";
const { floor, hypot, min, max, sin, cos } = Math;
const REACH = 48;
// Three sizes: a few boulders, many cobbles, and small stones close to you. cell: one stone at most in each square of this many meters. fine: how smooth the shape is.
const SIZES = [
  { cell: 5.5, least: 0.30, most: 0.95, share: 0.40, reach: REACH, salt: 11, fine: 3, top: 240 },
  { cell: 1.05, least: 0.09, most: 0.27, share: 0.78, reach: 32, salt: 23, fine: 2, top: 2600 },
  { cell: 0.42, least: 0.035, most: 0.095, share: 0.80, reach: 11, salt: 37, fine: 1, top: 2600 },
];
const hash = (a, b, c) => { let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647 ^ 69069) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); h = Math.imul(h ^ h >>> 15, 2246822519); return ((h ^ h >>> 16) >>> 0) / 4294967296; };

function stone(seed, fine) {
  const g = new THREE.IcosahedronGeometry(1, fine), p = g.attributes.position, v = new THREE.Vector3();
  const cuts = Array.from({ length: 9 }, (_, i) => { const a = hash(seed, i, 1) * 6.28, y = hash(seed, i, 2) * 2 - 1, r = Math.sqrt(1 - y * y); return [new THREE.Vector3(cos(a) * r, y, sin(a) * r), 0.72 + 0.24 * hash(seed, i, 3)]; });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const [n, d] of cuts) { const t = v.dot(n); if (t > 0) r = min(r, d / t); }   // flat faces, then rounded over as rivers do
    v.multiplyScalar(0.45 + 0.55 * r);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute("uv");
  g.computeVertexNormals();
  return g;
}

export function makeStones(world) {
  const { shared, river } = world;
  const shape = (seed, fine) => {
    const src = stone(seed, fine), pos = src.attributes.position, seen = new Map(), list = [], ix = [];
    for (let i = 0; i < pos.count; i++) { const k = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((x) => Math.round(x * 5000)).join(); if (!seen.has(k)) { seen.set(k, list.length / 3); list.push(pos.getX(i), pos.getY(i), pos.getZ(i)); } ix.push(seen.get(k)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(list, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    return g;
  };
  const material = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: shared,
    vertexShader: "in vec4 aMore; out vec3 vP, vN, vO; out vec4 vMore; void main() { vec4 p = instanceMatrix * vec4(position, 1.); vP = p.xyz; mat3 m = mat3(instanceMatrix); vec3 s = vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])); vN = normalize(m * (normal / s)); vO = position; vMore = aMore; gl_Position = projectionMatrix * viewMatrix * p; }",
    fragmentShader: `precision highp float; precision highp sampler2DArray; in vec3 vP, vN, vO; in vec4 vMore; out vec4 outColor; uniform sampler2D uRiverLight; uniform sampler2DArray uScans; uniform float uCount, uMirror; ${NOISE}${LIGHT}${BOUNCE}${HAZE}
      void main() { float dist = distance(vP, uEye); if (dist > ${REACH}. - 5. * vMore.w || distance(vP, uScan.xyz) < uScan.w) discard; if (uMirror > -900. && vP.y < uMirror) discard;
        vec3 N = normalize(vN); float u = (vMore.x * .5 + .5) / uCount, a = gn3(vO * 5. + vMore.w * 90.), b = gn3(vO * 17. + vMore.w * 40.);
        vec3 t = texture(uScans, vec3((abs(N.y) > .6 ? vP.xz : vP.xy + vP.z) * .9 + vMore.w, 2.)).rgb;
        vec3 c = mix(vec3(.335, .250, .190), vec3(.285, .255, .232), smoothstep(.15, .45, vMore.z)); c = mix(c, vec3(.330, .195, .145), step(.84, vMore.z)); c = mix(c, vec3(.42, .375, .325), step(.93, vMore.z)); c *= .8 + .4 * fract(vMore.w * 7.3);
        c *= (.72 + .5 * a) * (.85 + .3 * b) * mix(1., t.z * t.z * 2.4, .5);
        float h = vP.y - vMore.y, wet = 1. - smoothstep(.015, .07 + .05 * a, h); c *= mix(1., .42, wet);
        vec4 l = texture(uRiverLight, vec2(.9, u)); float under = .55 + .45 * N.y, low = smoothstep(-.9, .3, vO.y);
        vec3 glow = uSunCol * tame(bounced(texture(uRiverLight, vec2(.1, u)), texture(uRiverLight, vec2(.3, u)), texture(uRiverLight, vec2(.5, u)), texture(uRiverLight, vec2(.7, u)))) + uSkyCol * uRockGlow * l.y * l.y;
        vec3 light = uSunCol * max(0., dot(N, uSun)) * sunlit(vP + N * .05, N) + (uSkyCol * l.x * l.x * under * 1.5 + glow) * mix(.35, 1., low);
        vec3 V = normalize(uEye - vP), R = reflect(-V, N); vec3 o = c * light + (uSkyCol * l.x * l.x * smoothstep(0., .8, R.y) * 2. + glow) * wet * (.03 + .5 * pow(1. - max(0., dot(N, V)), 5.));
        outColor = vec4(haze(o, dist), 1.); }` });
  const group = new THREE.Group(), sets = SIZES.map((z, i) => [0, 1].map((j) => {
    const g = shape(5 + i * 7 + j, z.fine), m = new THREE.InstancedMesh(g, material, z.top / 2), more = new THREE.InstancedBufferAttribute(new Float32Array(z.top * 2), 4);
    g.setAttribute("aMore", more);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    more.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    group.add(m);
    return { m, more };
  }));
  const out = { group, last: null, small: sets.slice(1).flat().map((s) => s.m) }, M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), size = new THREE.Vector3();
  function lay(x0, z0, k0) {
    if (out.last && hypot(x0 - out.last[0], z0 - out.last[1]) < 4) return false;
    out.last = [x0, z0];
    for (const s of sets.flat()) s.m.count = 0;
    for (const [level, { cell, least, most, share, reach, salt, top }] of SIZES.entries()) {
      const n = Math.ceil(reach / cell), a = floor(x0 / cell), b = floor(z0 / cell);
      for (let j = b - n; j <= b + n; j++) for (let i = a - n; i <= a + n; i++) {
        const h = hash(i, j, salt);
        if (h > share) continue;
        const x = (i + hash(i, j, salt + 1)) * cell, z = (j + hash(i, j, salt + 2)) * cell;
        if (hypot(x - x0, z - z0) > reach) continue;
        const near = river.nearest(x, z, k0), f = river.floor(near.k, near.side);
        if (f === null || f > 1.25) continue;
        const l = river.floor(near.k, near.side - 0.7), u = river.floor(near.k, near.side + 0.7);
        if (l === null || u === null || Math.abs(l - u) > 0.5) continue;   // not on a ledge or against a wall
        // Stones gather on bars and in patches, and thin out in the deep parts.
        const patch = 0.5 + 0.5 * sin(x * 0.21 + 3 * sin(z * 0.13)) * cos(z * 0.17 + x * 0.05);
        if (h > share * (0.30 + 0.70 * patch) * (f > 0.8 ? 0.5 : 1) * (f < -0.6 ? 0.5 : 1)) continue;
        const kind = sets[level][hash(i, j, salt + 3) < 0.5 ? 0 : 1], c = kind.m.count;
        if (c >= top / 2) continue;
        const big = hash(i, j, salt + 4), r = least + (most - least) * big * big, y = river.at(river.level, near.k), own = hash(i, j, salt + 5);
        size.set(r * (1 + 0.5 * own), r * (0.48 + 0.3 * hash(i, j, salt + 6)), r * (0.8 + 0.3 * hash(i, j, salt + 7)));
        at.set(x, y + f + size.y * 0.12, z);
        M.compose(at, q.setFromEuler(e.set((own - 0.5) * 0.5, hash(i, j, salt + 8) * 6.28, (big - 0.5) * 0.5)), size);
        kind.m.setMatrixAt(c, M);
        kind.more.setXYZW(c, near.k, y, hash(i, j, salt + 9), own);
        kind.m.count = c + 1;
      }
    }
    for (const s of sets.flat()) { s.m.instanceMatrix.needsUpdate = true; s.more.needsUpdate = true; }
    return true;
  }
  out.lay = lay;
  return out;
}
