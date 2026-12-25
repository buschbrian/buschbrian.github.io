// The flood water of the river and Pine Creek. Level, depth and speed come from the river model. The waves, streaks and foam are the ones
// made for the Grand Wash flood: standing waves where the water is fast and shallow, streaks that ride the current, and foam where it
// breaks. The surface below is that scene's, cut down for a view from higher up and in the color of the Virgin River.
import * as THREE from "three";
import { WAVES, roughWater, wood } from "../grand-wash-flood/water.js";
import { rnd } from "../grand-wash-flood/twigs.js";

const rgb = (c) => "vec3(" + c.map((v) => v.toFixed(3)).join() + ")";
// Matched by eye to my video from Canyon Junction on November 1, 2026: pale tan silt, in linear light
export const SILT = { deep: [0.185, 0.108, 0.05], pale: [0.42, 0.272, 0.145], froth: [0.55, 0.41, 0.26], foam: [0.78, 0.66, 0.48] };

// aUv: meters left of the middle and meters along the stream, counted upstream. aDepth: meters. aQ: 0 for clear low water, 1 for flood.
// aV: speed in meters a second. aDown: which way is downstream
export function floodWater({ aniso, small }) {
  return new THREE.ShaderMaterial({
    fog: true,
    transparent: true,
    side: THREE.DoubleSide,
    defines: { TRAIL: 1, ...(small && { LIGHT: 1 }) },
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      time: { value: 0 },
      wT: { value: roughWater(aniso) },
      smT: { value: roughWater(aniso, true) },
      uSky: { value: new THREE.Color() },
      uStorm: { value: 0 },
    },
    vertexShader: `
      attribute vec2 aUv, aDown; attribute float aQ, aDepth, aV;
      varying vec2 vUv, vDown; varying float vQ, vDepth, vV; varying vec3 vW;
      #include <fog_pars_vertex>
      void main() {
        vUv = aUv; vDown = aDown; vQ = aQ; vDepth = aDepth; vV = aV;
        vW = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      const float rise = 1.25;
      uniform sampler2D wT, smT; uniform vec3 uSky; uniform float uStorm;
      varying vec2 vUv, vDown; varying float vQ, vDepth, vV; varying vec3 vW;
      #include <fog_pars_fragment>
      ${WAVES}
      void main() {
        float d = vDepth + 0.05 * sin(vUv.y * 0.9 + 2.0 * sin(vUv.x * 0.7));
        if (d < 0.02) discard;
        float V = vV, F = V / sqrt(9.81 * max(d, 0.08));
        vec2 q = vec2(-vUv.y, vUv.x), f = normalize(vDown), side = vec2(-f.y, f.x);
        vec3 v = cameraPosition - vW; float z = length(v); v /= z;
        float close = smoothstep(260.0, 50.0, z), mid_ = smoothstep(900.0, 220.0, z);
        // two copies of each pattern ride the current by turns. Each starts again somewhere else while it is faded out
        float T = 2.6, ph = time / T + lowN(q / 41.0) * 0.35, a = fract(ph), b = fract(ph + 0.5), wa = 1.0 - abs(2.0 * a - 1.0), wb = 1.0 - wa,
          even = 1.0 / sqrt(wa * wa + wb * wb);
        vec2 oa = q - vec2(V * (a - 0.5) * T, 0.0), ob = q - vec2(V * (b - 0.5) * T, 0.0), ja = fract(floor(ph) * vec2(0.618, 0.414)),
          jb = fract(floor(ph + 0.5) * vec2(0.732, 0.236) + 0.5);
        #define RIDE(X, S, O) ((texture2D(X, oa / (S) + ja + O) * wa + texture2D(X, ob / (S) + jb + O) * wb) * 2.0 - 1.0)
        vec4 wide = RIDE(smT, vec2(37.0, 15.0), 0.5), big = RIDE(smT, vec2(11.0, 7.7), 0.0), line = RIDE(smT, vec2(47.0, 5.6), 0.13), mid = RIDE(smT, vec2(4.7, 3.4), 0.3);
        #ifdef LIGHT
        vec4 fine = mid;
        #else
        vec4 fine = RIDE(wT, vec2(2.3, 1.3), 0.7);
        #endif
        float brk = 0.0, h = 0.0; vec2 slope = vec2(0.0);
        if (mid_ > 0.0) {
          h = waves(q, d, V, brk);
          #ifndef LIGHT
          float e = 0.5, spare;
          slope = vec2(waves(q + vec2(e, 0.0), d, V, spare) - h, waves(q + vec2(0.0, e), d, V, spare) - h) / e;
          #endif
          h *= mid_; brk *= mid_; slope *= mid_;
        }
        float busy = smoothstep(0.3, 3.2, V) * (0.55 + 0.6 * smoothstep(0.5, 1.1, F));
        vec2 g = slope * 2.2 + ((wide.rg * 0.20 + big.rg * 0.42 + mid.rg * 0.42 * mid_) * even) * (busy + 0.08) + fine.rg * even * (0.05 + 0.20 * busy) * close;
        vec2 wg = f * g.x + side * g.y;
        vec3 n = normalize(vec3(-wg.x, 1.0, -wg.y));
        float key = max(dot(n, normalize(vec3(-0.42, 0.80, 0.42))), 0.0), lit = clamp(0.12 + 1.05 * key * key * key + h * 0.5, 0.0, 1.3);
        vec3 light = mix(vec3(1.0), uSky / max(dot(uSky, vec3(0.3, 0.6, 0.1)), 0.05), 0.5) * mix(0.5, 1.42, lit) * mix(1.0, 0.86, uStorm);
        // silt, darker in long streaks along the current and in the troughs
        float tone = 0.52 + 0.24 * line.b * even + 0.10 * wide.b * even + 0.10 * big.b * even + 0.16 * mid.b * busy + h * 0.9;
        vec3 silt = mix(${rgb(SILT.deep)}, ${rgb(SILT.pale)}, smoothstep(-0.05, 0.98, tone));
        vec3 clear = mix(vec3(0.026, 0.075, 0.052), vec3(0.075, 0.150, 0.100), smoothstep(0.0, 1.0, tone));
        vec3 col = mix(clear, silt, vQ) * light;
        // foam on breaking crests, along the banks, and in long lines down the current
        float net = 0.5 + (mid.b * 0.30 + big.b * 0.16 + line.b * 0.16 + fine.a * 0.14 * close) * even;
        float lines = smoothstep(0.35, 1.0, line.a * even) * smoothstep(-0.4, 0.5, mid.b + big.b) * smoothstep(0.9, 2.8, V);
        float shore = exp(-pow((d - 0.25) / 0.22, 2.0)) * smoothstep(0.4, 1.8, V), shoal = (1.0 - smoothstep(0.4, 1.3, d)) * smoothstep(0.55, 1.0, F);
        float amount = clamp(brk * 0.8 * smoothstep(-0.02, 0.20, h + 0.08) + lines * 0.5 + shore * 0.55 + shoal * 0.45, 0.0, 1.0) * mix(0.25, 1.0, vQ);
        float foam = smoothstep(0.98 - amount, 1.40 - amount, net) * smoothstep(0.0, 0.25, amount);
        col = mix(col, mix(${rgb(SILT.froth)}, ${rgb(SILT.foam)}, foam * 0.7) * light, foam * 0.8);
        // the sky lies on rough water in soft patches
        float nv = max(dot(n, v), 0.02), fr = (0.04 + 0.55 * pow(1.0 - nv, 3.2)) * (1.0 - foam * 0.7);
        col = mix(col, uSky * mix(0.75, 1.0, uStorm), fr * mix(1.0, 0.72, vQ));
        gl_FragColor = vec4(col, max(smoothstep(0.0, mix(0.5, 0.22, vQ), d), foam * 0.9));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// Logs, branches and mats of litter that ride the current near the camera. river.at(row, u) gives a place on the water, where row counts
// along the stream and u runs from 1 on the left bank to -1 on the right
export function driftwood(scene, river, { small }) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true }),
    bits = [],
    M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    E = new THREE.Euler(),
    P = new THREE.Vector3(),
    Z = new THREE.Vector3();
  ["log", "branch", "litter"].forEach((kind, j) => {
    for (let f = 0; f < 2; f++) {
      const n = Math.ceil([14, 26, 30][j] * (small ? 0.5 : 1)),
        o = new THREE.InstancedMesh(wood(3 + f * 7 + j, kind), mat, n);
      o.frustumCulled = false;
      scene.add(o);
      for (let i = 0; i < n; i++) {
        const u = rnd(i, f + 2 * j, 71);
        bits.push({
          o,
          i,
          j,
          row: -1,
          u: 0,
          age: 0,
          turn: 6.283 * rnd(i, f, 72),
          spin: (rnd(i, f, 73) - 0.5) * 0.7,
          size: [1.1 + 1.9 * u * u, 1 + 1.4 * u, 1 + 1.6 * u][j],
          lag: 0.8 + 0.2 * rnd(i, f, 74),
        });
      }
    }
  });
  const REACH = 40; // rows to each side of the one nearest the camera
  let middle = -1;
  return (dt, camera) => {
    const now = river.nearest(camera.position);
    const jump = Math.abs(now - middle) > REACH / 2;
    if (Math.abs(now - middle) > 4) middle = now;
    for (const b of bits) {
      let w = b.row < 0 || jump ? null : river.at(b.row, b.u);
      if (w) {
        b.row -= (w.speed * b.lag * dt) / w.step;
        b.turn += b.spin * dt * Math.min(1, w.speed);
        b.age += dt;
      }
      if (!w || w.depth < 0.35 || w.mud < 0.5 || Math.abs(b.row - middle) > REACH) {
        b.row = middle + (2 * Math.random() - 1) * REACH;
        b.u = 1.2 * (Math.random() - 0.5);
        b.age = 0;
        w = river.at(b.row, b.u);
      }
      const on = w && w.depth > 0.35 && w.mud > 0.5 ? (dt ? Math.min(1, 0.15 + b.age) : 1) : 0;
      if (on)
        M.compose(
          P.set(w.x, w.y + (b.j ? 0.05 : 0), w.z),
          Q.setFromEuler(E.set(b.j === 2 ? 0 : 0.3 * Math.sin(b.turn * 3), b.turn, 0)),
          Z.setScalar(on * b.size),
        );
      else M.makeScale(0, 0, 0);
      b.o.setMatrixAt(b.i, M);
      b.o.instanceMatrix.needsUpdate = true;
    }
  };
}
