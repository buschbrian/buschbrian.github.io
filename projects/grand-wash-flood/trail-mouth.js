// Where Grand Wash meets Highway 24 and the Fremont River: the road, the two box culverts under it, the lower parking area, the
// river banks and what the flood leaves behind.
// Measured: the ground, the height of plants and the culverts' four ends (USGS lidar, 2020); the painted center line and where
// growth is green (NAIP aerial photo, September 13, 2021). Recorded by UDOT: two boxes of 70 by 70 inches (2010), paved shoulders
// of 3 ft by the river, 2 ft by the canyon and 12 ft at the parking, and the signs (2023). It has no guardrail here on record.
// Lane width is read from the photo, where UDOT says 10 ft. Drawn in: concrete, cracks, paint wear, stones, plants, mud and
// driftwood. No record says whether cars or people were here that day, so none are drawn. Mud and wood lie only where the flood
// model brought water, and only once it has begun to fall there.
import * as THREE from "three";
import { DATA, get } from "./data.js";
import { juniper, extent, limb, log, plantMaterial, shrub } from "./plants.js";
import { DIRT, boulder, cobble, rockSkin, slab, tint } from "./slope.js";
import { rnd } from "./twigs.js";
import { CUTS, outside } from "./trail-land.js";
import { clump, cottonwood, crowd, olive, riverSheet, tamarisk, wrack } from "./trail-mouth-plants.js";
const { abs, sin, cos, min, max, hypot, floor, round, atan2, sqrt, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  num = (v) => v.toFixed(3),
  V3 = THREE.Vector3;

// the road, by distance from its painted center line. River side is positive
const LANE = 3.35,
  RIVER = LANE + 0.91,
  CANYON = LANE + 0.61,
  WIDE = LANE + 3.66,
  LOT = [299, 371], // where the 12 ft shoulder begins and ends, by distance along the road
  PULL = [213, 440], // where the photo also shows cars parked on dirt beside the pavement
  // the culverts: end in, end out, floor in, floor out, and how much sediment UDOT saw in 2010
  BOX = 1.778,
  BOXES = [
    { in: [1153.0, 923.9], out: [1161.0, 929.4], z: [-15.0, -15.2], silt: 0.25 },
    { in: [1157.7, 917.4], out: [1166.0, 923.1], z: [-15.6, -15.75], silt: 0.1 },
  ];

// The 1 m lidar rounds off the ends of the culverts, so the ground in front of each opening is lowered to the box's floor
for (const b of BOXES)
  for (const [e, o, z] of [
    [b.in, b.out, b.z[0]],
    [b.out, b.in, b.z[1]],
  ]) {
    const l = hypot(e[0] - o[0], e[1] - o[1]),
      f = [(e[0] - o[0]) / l, (e[1] - o[1]) / l];
    for (const k of [0.2, 1.7]) CUTS.push({ x: e[0] + f[0] * k, y: e[1] + f[1] * k, r: 1.35, z: z - 0.03 });
  }

// the part of the flood the mud needs, in a grid of 2 m: deepest water, the minute it was deepest, and its current then
const PEAK = { x0: 960, y0: 740, w: 200, h: 220, s: 2 };

const TALLY = `uniform sampler2D pkT;
vec4 peakAt(vec2 p){return texture2D(pkT,(p-vec2(${PEAK.x0}.,${PEAK.y0}.)+1.)/vec2(${PEAK.w * PEAK.s}.,${PEAK.h * PEAK.s}.));}
// what the water has left here. x: how much of the ground it covers, y: how much of that is gravel, z: long streaks. hard: 1 on pavement
vec3 silt(vec2 p,float hard){vec4 k=peakAt(p);float fell=smoothstep(1.,14.,trM-k.y);if(k.x<.02||fell<=0.)return vec3(0.);
  float n=gn(p*.31)*.5+gn(p*1.27+4.)*.3+gn(p*4.3)*.2,v=length(k.zw),s=0.;vec2 f=v>.05?k.zw/v:vec2(1.,0.);
  // noise drawn out along the current
  for(int i=-3;i<4;i++)s+=gn((p+f*float(i)*.5)*2.3);s=clamp((s/7.-.5)*2.4+.5,0.,1.);
  float lay=smoothstep(.05,.26,k.x+(n-.5)*.30)*fell;
  // fast water keeps fine mud moving and leaves gravel in bars. Slow water drops the mud. Pavement keeps only a stain where water ran fast
  float bars=smoothstep(mix(.30,.46,hard),mix(.72,.74,hard),s*.55+n*.45+mix(.12,.02,hard)),thick=lay*max(mix(1.,bars,smoothstep(mix(1.1,.3,hard),mix(2.8,1.6,hard),v)),.32*hard);
  return vec3(thick,smoothstep(.45,.75,n*.7+s*.3+.16*smoothstep(.6,2.4,v)-.06*hard)*smoothstep(.45,.9,thick)*lay,s);}
`;

// a standard material whose color comes from code. The code may also set lean (east and north tilt), rough and glow (sky shine)
function dressed(key, uniforms, head, color, more = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, ...more });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      "attribute vec4 about;varying vec4 vA;varying vec3 vW;\n" +
      s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvA=about;vec4 wp=modelMatrix*vec4(position,1.);vW=vec3(wp.x,-wp.z,wp.y);");
    s.fragmentShader =
      "varying vec4 vA;varying vec3 vW;uniform vec3 skyC;uniform float uWet;vec2 lean=vec2(0.);float rough=.95,glow=0.;\n" +
      head +
      s.fragmentShader
        .replace("#include <color_fragment>", `{${color}}`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=rough;")
        .replace("#include <normal_fragment_maps>", "normal=normalize(normal+mat3(viewMatrix)*vec3(lean.x,0.,-lean.y));")
        .replace(
          "#include <emissivemap_fragment>",
          "{float fr=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);totalEmissiveRadiance+=skyC*glow*(.03+.62*fr);}",
        );
  };
  m.customProgramCacheKey = () => "mouth-" + key;
  return m;
}
function build(P, A, I) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("about", new THREE.Float32BufferAttribute(A, 4));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

export async function makeTrailMouth(K) {
  const { S, T, R, U, STACK, ROCK, NOISE, DIRT_T, sheet, wind, leaves } = K,
    // the ground as it is drawn, with the cuts
    hAt = (x, y) => {
      let z = T.hAt(x, y);
      if (hypot(x - 1160, y - 923) < 14)
        for (const q of CUTS) {
          const d = hypot(x - q.x, y - q.y);
          if (d < q.r + 1.5) z = min(z, q.z + 2 * max(0, d - q.r));
        }
      return z;
    },
    [J, pic] = await Promise.all([
      get("trail_mouth.json").then((r) => r.json()),
      new THREE.TextureLoader().loadAsync(DATA + "trail_mouth.webp"),
    ]),
    skyC = { value: new THREE.Color(1, 1, 1) },
    put = (o, order = 0) => {
      o.renderOrder = order;
      S.add(o);
      return o;
    };
  // green, height of growth and tone, at 1 m
  const [CX, CY, CN] = J.box,
    cover = (() => {
      const c = document.createElement("canvas");
      c.width = CN;
      c.height = 3 * CN;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(pic.image, 0, 0);
      const a = x.getImageData(0, 0, CN, 3 * CN).data,
        d = new Uint8Array(4 * CN * CN).fill(255);
      for (let k = 0; k < 3; k++) for (let i = 0; i < CN * CN; i++) d[4 * i + k] = a[4 * (k * CN * CN + i)];
      return d;
    })(),
    coverT = new THREE.DataTexture(cover, CN, CN, THREE.RGBAFormat);
  coverT.minFilter = coverT.magFilter = THREE.LinearFilter;
  coverT.needsUpdate = true;
  pic.dispose();
  const coverAt = (x, y, k) => {
    const i = floor(x - CX),
      j = floor(CY - y);
    return i < 0 || j < 0 || i >= CN || j >= CN ? 0 : cover[4 * (j * CN + i) + k] / 255;
  };
  const COVER = `uniform sampler2D cvT;vec3 coverAt(vec2 p){return texture2D(cvT,vec2(p.x-${CX}.,${CY}.-p.y)/${CN}.).rgb;}\n`;

  // ---- the road's line, carried on past the photo along the mapped road
  const way = (() => {
      const l = J.road.map((p) => [p[0], p[1]]),
        m = T.J.road.map((p) => [p[0], p[1]]),
        near = (q) => m.reduce((b, p, i) => (hypot(p[0] - q[0], p[1] - q[1]) < hypot(m[b][0] - q[0], m[b][1] - q[1]) ? i : b), 0),
        on = ([x, y]) => {
          const i = floor((x - T.X0) / T.T),
            j = floor((T.Y1 - y) / T.T);
          return i >= 0 && j >= 0 && i < T.NX && j < T.NY && T.slot[j * T.NX + i] >= 0;
        },
        a = near(l[0]) - 4,
        b = near(l[l.length - 1]) + 4,
        pre = [],
        post = [];
      for (let i = a; i >= 0 && on(m[i]); i--) pre.unshift(m[i]);
      for (let i = b; i < m.length && on(m[i]); i++) post.push(m[i]);
      const all = [...pre, ...l, ...post],
        s = [0];
      for (let i = 1; i < all.length; i++) s.push(s[i - 1] + hypot(all[i][0] - all[i - 1][0], all[i][1] - all[i - 1][1]));
      const s0 = s[pre.length],
        P = [];
      // one point a meter near the culverts and every three farther out, with distance 0 at the start of the photo's line
      for (let t = 0, i = 0; t < s[s.length - 1]; t += abs(t - s0 - 320) < 170 ? 1 : 3) {
        while (s[i + 1] < t) i++;
        const k = (t - s[i]) / (s[i + 1] - s[i] || 1);
        P.push({ s: t - s0, x: mix(all[i][0], all[i + 1][0], k), y: mix(all[i][1], all[i + 1][1], k) });
      }
      for (let r = 0; r < 3; r++)
        for (const k of ["x", "y"]) {
          const v = P.map((p) => p[k]);
          for (let i = 2; i < P.length - 2; i++) P[i][k] = (v[i - 2] + v[i - 1] + v[i] + v[i + 1] + v[i + 2]) / 5;
        }
      P.forEach((p, i) => {
        const a = P[max(0, i - 1)],
          b = P[min(P.length - 1, i + 1)],
          l = hypot(b.x - a.x, b.y - a.y);
        p.dx = (b.x - a.x) / l;
        p.dy = (b.y - a.y) / l;
      });
      return P;
    })(),
    // a place s meters along the road and o meters to the river side of its center line
    roadAt = (s, o = 0) => {
      let a = 0,
        b = way.length - 1;
      while (b - a > 1) {
        const m = (a + b) >> 1;
        way[m].s <= s ? (a = m) : (b = m);
      }
      const k = cl((s - way[a].s) / (way[b].s - way[a].s)),
        p = way[a],
        q = way[b],
        dx = mix(p.dx, q.dx, k),
        dy = mix(p.dy, q.dy, k);
      return { x: mix(p.x, q.x, k) - dy * o, y: mix(p.y, q.y, k) + dx * o, dx, dy };
    },
    // and back again
    onRoad = (x, y) => {
      let k = 0,
        best = 1e9;
      for (let i = 0; i < way.length; i += 4) {
        const d = hypot(way[i].x - x, way[i].y - y);
        if (d < best) [best, k] = [d, i];
      }
      for (let i = max(0, k - 4), e = min(way.length, k + 5); i < e; i++) {
        const d = hypot(way[i].x - x, way[i].y - y);
        if (d < best) [best, k] = [d, i];
      }
      const p = way[k];
      return [p.s + (x - p.x) * p.dx + (y - p.y) * p.dy, (y - p.y) * p.dx - (x - p.x) * p.dy];
    },
    paved = (s, side) => (side > 0 ? RIVER : mix(CANYON, WIDE, sm(LOT[0] - 8, LOT[0], s) * (1 - sm(LOT[1], LOT[1] + 10, s)))),
    // the gravel stops short of the culverts' ends
    shut = (s) => sm(266, 278, s) * (1 - sm(298, 306, s)),
    gravel = (s, side) =>
      side > 0
        ? mix(RIVER + 1.7, RIVER + 0.35, shut(s))
        : mix(max(paved(s, -1) + 1.5, mix(0, 10.4, sm(PULL[0] - 6, PULL[0] + 8, s) * (1 - sm(PULL[1] - 60, PULL[1], s)))), CANYON + 0.4, shut(s));

  // ---- the deepest water at each place, and when
  const pk = new Float32Array(4 * PEAK.w * PEAK.h),
    dry = new Float32Array(PEAK.w * PEAK.h).fill(1e4); // when it falls to 0.3 m again
  {
    const at = [],
      { x0, y0, w, h, s } = PEAK;
    for (let j = 0, k = 0; j < h; j++)
      for (let i = 0; i < w; i++, k++) {
        const x = x0 + i * s,
          y = y0 + j * s,
          z = hAt(x, y);
        pk[4 * k + 1] = 1e4;
        if (z < -9 && T.waterAt(x, y)) at.push([k, x, y, z]);
      }
    for (const m of T.J.water.times) {
      T.set(m);
      for (const [k, x, y, z] of at) {
        const q = T.waterAt(x, y),
          d = q.level - z,
          e = 4 * k;
        if (d > pk[e] + 0.004 && m >= q.come) {
          pk[e] = d;
          pk[e + 1] = m;
          pk[e + 2] = q.u;
          pk[e + 3] = q.v;
          dry[k] = 1e4;
        } else if (d < 0.3 && dry[k] > 9e3 && pk[e] > 0) dry[k] = m;
      }
    }
    T.set(715);
  }
  const peakT = new THREE.DataTexture(pk, PEAK.w, PEAK.h, THREE.RGBAFormat, THREE.FloatType);
  peakT.minFilter = peakT.magFilter = THREE.LinearFilter;
  peakT.needsUpdate = true;
  const peakAt = (x, y) => {
    const i = round((x - PEAK.x0) / PEAK.s),
      j = round((y - PEAK.y0) / PEAK.s),
      k = j * PEAK.w + i;
    return i < 0 || j < 0 || i >= PEAK.w || j >= PEAK.h
      ? { d: 0, m: 1e4, u: 0, v: 0, dry: 1e4 }
      : { d: pk[4 * k], m: pk[4 * k + 1], u: pk[4 * k + 2], v: pk[4 * k + 3], dry: dry[k] };
  };
  const base = { ...T.U, dirtT: DIRT_T, pkT: { value: peakT }, cvT: { value: coverT }, skyC, uWet: U.wet },
    HEAD = NOISE + T.GLSL + DIRT + TALLY;

  // ---- the road
  const chip = { value: chips() },
    skin = (more) => dressed("road", { ...base, chip }, HEAD + "uniform sampler2D chip;\n" + SPAN, ROAD, { transparent: true, polygonOffset: true, ...more }),
    // the ground just below it keeps the depth, so even shallow water shows on the road
    roadSkin = skin({ depthWrite: false, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    bankSkin = skin({ polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  {
    const P = [],
      A = [],
      I = [],
      cols = 17,
      off = (s) => {
        const c = paved(s, -1),
          g = gravel(s, -1),
          r = gravel(s, 1);
        return [-g, -mix(g, c, 0.2), -mix(g, c, 0.4), -mix(g, c, 0.6), -mix(g, c, 0.8), -c, -mix(c, LANE, 0.5), -LANE, -1.7, 0, 1.7, LANE, RIVER, mix(RIVER, r, 0.25), mix(RIVER, r, 0.5), mix(RIVER, r, 0.75), r];
      },
      // the lidar as it is, since the cuts by the culverts reach a little way under the edge
      raw = way.map((p) => off(p.s).map((o) => T.hAt(p.x - p.dy * o, p.y + p.dx * o)));
    way.forEach((p, i) => {
      const O = off(p.s);
      O.forEach((o, c) => {
        const x = p.x - p.dy * o,
          y = p.y + p.dx * o,
          on = c > 4 && c < 13;
        let z = raw[i][c];
        if (on) {
          // pavement is even along its length. The lidar shows every small bump
          let a = 0,
            n = 0;
          for (let k = -4; k <= 4; k++) {
            const v = raw[cl(i + k, 0, way.length - 1)][c],
              w = 5 - abs(k);
            a += v * w;
            n += w;
          }
          z = max(a / n, z - 0.02);
        }
        P.push(x, z + (on ? 0.05 : c === 0 || c === cols - 1 ? 0.02 : 0.04), -y);
        A.push(p.s, o, (O[0] - o) * -1, O[cols - 1] - o);
        if (i && c) {
          const k = i * cols + c;
          I.push(k - cols - 1, k - cols, k - 1, k - 1, k - cols, k);
        }
      });
    });
    const g = build(P, A, I);
    if (g.attributes.normal.getY(8 * cols + 8) < 0) {
      g.index.array.reverse();
      g.computeVertexNormals();
    }
    put(new THREE.Mesh(g, roadSkin), -0.7).receiveShadow = true;
  }

  // ---- the low ground along the river: green litter, sand and gravel bars, and mud wherever the flood has been
  {
    const river = T.J.river.filter((p) => hypot(p[0] - 1160, p[1] - 920) < 330),
      n = CN + 1,
      slot = new Int32Array(n * n).fill(-1),
      P = [],
      A = [],
      I = [],
      veil = (x, y) => {
        const edge = 1 - outside(x, y);
        if (edge <= 0) return [0, 0];
        const z = hAt(x, y),
          pkd = x > PEAK.x0 && y > PEAK.y0 && x < PEAK.x0 + 2 * PEAK.w && y < PEAK.y0 + 2 * PEAK.h ? peakAt(x, y).d : 0;
        let low = 0;
        if (z < -9.5) {
          let d = 99;
          for (const p of river) d = min(d, hypot(p[0] - x, p[1] - y));
          if (d < 75) {
            const [, o] = onRoad(x, y);
            low = sm(RIVER - 0.4, RIVER + 1.2, o) * (1 - sm(60, 75, d)) * (1 - sm(-11.6, -9.8, z)) * (1 - sm(0.9, 1.7, T.slopeAt(x, y)) * sm(-13.8, -12.6, z));
          }
        }
        return [low * edge, low > 0.01 || pkd > 0.02 ? edge : 0];
      },
      W = new Float32Array(2 * n * n);
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) W.set(veil(CX + i, CY - j), 2 * k);
    // no hard steps from one meter to the next
    for (let t = 0; t < 3; t++) {
      const V = W.slice();
      for (let j = 1; j < n - 1; j++)
        for (let i = 1; i < n - 1; i++) {
          const k = 2 * (j * n + i);
          if (V[k + 1]) W[k] = (2 * V[k] + V[k - 2] + V[k + 2] + V[k - 2 * n] + V[k + 2 * n]) / 6;
        }
    }
    const vert = (i, j) => {
      const k = j * n + i;
      if (slot[k] < 0) {
        slot[k] = P.length / 3;
        P.push(CX + i, hAt(CX + i, CY - j) + 0.03, j - CY);
        A.push(W[2 * k], W[2 * k + 1], 0, 0);
      }
      return slot[k];
    };
    for (let j = 0; j < CN; j++)
      for (let i = 0; i < CN; i++) {
        const k = j * n + i;
        if (!(W[2 * k + 1] || W[2 * k + 3] || W[2 * (k + n) + 1] || W[2 * (k + n) + 3])) continue;
        // the same two triangles as the ground under it, which splits each square where its two ends differ least (trail-carve.js)
        const [a, b, c, d] = [vert(i, j), vert(i, j + 1), vert(i + 1, j), vert(i + 1, j + 1)],
          y = (v) => P[3 * v + 1];
        if (abs(y(a) - y(d)) <= abs(y(c) - y(b))) I.push(a, b, d, a, d, c);
        else I.push(a, b, c, c, b, d);
      }
    const low = dressed("low", base, HEAD + COVER, LOW, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -2 });
    put(new THREE.Mesh(build(P, A, I), low), -0.8).receiveShadow = true;
  }

  // ---- the culverts
  const mouths = [];
  {
    const P = [],
      A = [],
      I = [],
      // a flat piece of concrete. about: across, up, how long water has run over it, and which piece
      slabOf = (a, b, c, d, u, v, id) => {
        const o = P.length / 3;
        for (const [q, s, t] of [[a, 0, 0], [b, u, 0], [c, u, v], [d, 0, v]]) {
          P.push(q[0], q[2], -q[1]);
          A.push(s, t, q[2], id);
        }
        I.push(o, o + 1, o + 2, o, o + 2, o + 3);
      };
    BOXES.forEach((b, n) => {
      const L = hypot(b.out[0] - b.in[0], b.out[1] - b.in[1]),
        ax = [(b.out[0] - b.in[0]) / L, (b.out[1] - b.in[1]) / L];
      [b.in, b.out].forEach((e, k) => {
        const f = k ? ax : [-ax[0], -ax[1]], // out of the box
          l = [-f[1], f[0]], // to the left when looking out
          z = b.z[k],
          top = k || n ? z + BOX + 0.34 : -12.98,
          at = (across, out, up) => [e[0] + l[0] * across + f[0] * out, e[1] + l[1] * across + f[1] * out, up],
          id = n * 7 + k * 3 + 1,
          h = BOX / 2,
          half = h + 0.62,
          back = -0.3,
          // the wall in front, around the opening
          face = (x0, x1, y0, y1) => slabOf(at(x1, 0, y0), at(x0, 0, y0), at(x0, 0, y1), at(x1, 0, y1), x1 - x0, y1 - y0, id);
        face(-half, -h, z - 0.6, top);
        face(h, half, z - 0.6, top);
        face(-h, h, z + BOX, top);
        slabOf(at(half, 0, top), at(-half, 0, top), at(-half, back, top), at(half, back, top), 2 * half, 0.3, id + 0.5);
        // walls that open out to each side and step down with the bank
        for (const s of [-1, 1]) {
          const long = 2.3,
            a = 0.72,
            w0 = [s * half, 0],
            w1 = [s * (half + long * sin(a)), long * cos(a)],
            t = [0.24 * cos(a) * s, -0.24 * sin(a)],
            q = (p, up) => at(p[0], p[1], up),
            down = top - 0.95,
            o0 = [w0[0] + t[0], w0[1] + t[1]],
            o1 = [w1[0] + t[0], w1[1] + t[1]],
            side = (a, b, c, d, u, v, e) => (s > 0 ? slabOf(b, a, d, c, u, v, e) : slabOf(a, b, c, d, u, v, e));
          side(q(w0, z - 0.6), q(w1, z - 0.6), q(w1, down), q(w0, top), long, 1.8, id + 0.2);
          side(q(w0, top), q(w1, down), q(o1, down), q(o0, top), long, 0.24, id + 0.6);
          side(q(w1, z - 0.6), q(o1, z - 0.6), q(o1, down), q(w1, down), 0.24, 1.8, id + 0.3);
          side(q(o1, z - 0.6), q(o0, z - 0.6), q(o0, top), q(o1, down), long, 1.8, id + 0.4);
        }
        // the inside, worked out by the shader from a flat piece across the opening
        const g = new THREE.PlaneGeometry(BOX, BOX).translate(0, h, 0),
          m = new THREE.ShaderMaterial({
            uniforms: { ...base, eye: { value: new V3() }, deep: { value: L }, wl: { value: -9 }, floorY: { value: b.silt * BOX * 0.8 }, seed: { value: id }, fogC: { value: new THREE.Color() }, fogD: { value: 0 } },
            vertexShader: "varying vec3 q;varying float far;void main(){q=position;vec4 v=modelViewMatrix*vec4(position,1.);far=-v.z;gl_Position=projectionMatrix*v;}",
            fragmentShader: NOISE + INSIDE,
          }),
          o = new THREE.Mesh(g, m);
        // x across, y up, z out of the box
        o.matrixAutoUpdate = false;
        o.matrix.makeBasis(new V3(-l[0], 0, l[1]), new V3(0, 1, 0), new V3(f[0], 0, -f[1])).setPosition(e[0] - f[0] * 0.04, z, -(e[1] - f[1] * 0.04));
        o.updateMatrixWorld(true);
        put(o);
        const inv = o.matrixWorld.clone().invert();
        mouths.push({ m, inv, x: e[0] + f[0] * 0.8, y: e[1] + f[1] * 0.8, z });
        fill(at, half, top, 2.3 * sin(0.72), 2.3 * cos(0.72));
      });
    });
    // the bank behind each wall, put back where the cut in front of the opening reaches behind it
    function fill(at, half, top, wide, long) {
      const Pf = [],
        Af = [],
        If = [],
        nx = 22,
        ny = 9,
        end = half + wide + 0.4;
      for (let j = 0; j <= ny; j++)
        for (let i = 0; i <= nx; i++) {
          const across = mix(-end, end, i / nx),
            k = cl((abs(across) - half) / wide), // how far out along the wall that opens to the side
            back = (j / ny) ** 1.4 * (3 + long * k),
            q = at(across, long * k - 0.06 - back, 0),
            [s, o] = onRoad(q[0], q[1]),
            under = gravel(s, o) - abs(o), // slip below the road's own edge
            bank = T.hAt(q[0], q[1]) + 0.02 - 0.2 * sm(0, 0.5, under),
            z = mix(k ? min(bank, top - 0.04 - 0.95 * k) : top - 0.04, bank, sm(0, 0.9, back)),
            rim = min((end - abs(across)) * 1.6, 9 * (1 - j / ny));
          Pf.push(q[0], z, -q[1]);
          // 100 more marks it as a bank, for the shader
          Af.push(s, o + 100 * Math.sign(o), rim, rim);
          if (i && j) {
            const k = j * (nx + 1) + i;
            If.push(k - nx - 2, k - nx - 1, k - 1, k - 1, k - nx - 1, k);
          }
        }
      const g = build(Pf, Af, If);
      if (g.attributes.normal.getY(5 * nx) < 0) {
        g.index.array.reverse();
        g.computeVertexNormals();
      }
      put(new THREE.Mesh(g, bankSkin), -0.75).receiveShadow = true;
    }
    put(new THREE.Mesh(build(P, A, I), dressed("concrete", base, HEAD, CONCRETE, { side: THREE.DoubleSide }))).receiveShadow = true;
  }

  signs(S, hAt, roadAt);

  // ---- plants
  const crowds = [],
    leaf = riverSheet(),
    green = (i, k, a, b, lo, hi) => new THREE.Color(a).lerp(new THREE.Color(b), rnd(i, k, 41)).multiplyScalar(mix(lo, hi, rnd(i, k + 1, 41))),
    dull = new THREE.Color(1.26, 0.97, 1.22), // the leaf pictures are greener than the river's plants in the photo
    unit = (g) => {
      const t = 1 / extent(g).top;
      return g.scale(t, t, t);
    };
  {
    const wood = plantMaterial(leaf, { bark: 1, sway: 0.012, wind }),
      reed = plantMaterial(leaf, { near: "0.7, 1.7", sway: 0.1, wind }),
      twig = plantMaterial(sheet, { bark: 1, sway: 0.02, wind }),
      brush = plantMaterial(sheet, { near: "0.6, 1.6", sway: 0.1, wind });
    leaves.push(wood, reed, twig, brush);
    const kinds = {
        cottonA: [wood, cottonwood(1, 3), cottonwood(0, 3)],
        cottonB: [wood, cottonwood(1, 8), cottonwood(0, 8)],
        olive: [wood, unit(olive(1, 2)), unit(olive(0, 2))],
        tamarisk: [wood, unit(tamarisk(1, 5)), unit(tamarisk(0, 5))],
        willow: [reed, clump("willow", 1, 1), clump("willow", 0, 1)],
        reed: [reed, clump("reed", 1, 2), clump("reed", 0, 2)],
        juniperA: [twig, unit(juniper(1, 1)), unit(juniper(2, 1))],
        juniperB: [twig, unit(juniper(1, 4)), unit(juniper(2, 4))],
        sage: [brush, unit(shrub("sage", 1, 1)), unit(shrub("sage", 2, 1))],
        rabbit: [brush, unit(shrub("rabbit", 1, 3)), unit(shrub("rabbit", 2, 3))],
        buffalo: [brush, unit(shrub("buffalo", 1, 1)), unit(shrub("buffalo", 2, 1))],
      },
      lists = Object.fromEntries(Object.keys(kinds).map((k) => [k, []])),
      wet = (x, y) => {
        const [s, o] = onRoad(x, y);
        return o > 0 && hAt(x, y) < -11.5 && s > 0;
      };
    J.plants.forEach(([x, y, h, g], i) => {
      if (outside(x, y) > rnd(i, 3, 17)) return;
      const z = hAt(x, y),
        [, o] = onRoad(x, y),
        low = wet(x, y),
        near = o < 0 && o > -45 && z < -8; // the trees at the foot of the rock by the parking area
      if (o < gravel(0, 1) && o > -9) return;
      const u = rnd(i, 5, 17);
      let k;
      if (low || near) k = h > 5.5 ? (u < 0.5 ? "cottonA" : "cottonB") : h > 2.6 ? (u < 0.6 ? "olive" : u < 0.8 ? "tamarisk" : "cottonB") : low ? "willow" : u < 0.5 ? "rabbit" : "buffalo";
      else k = h > 1.7 && T.slopeAt(x, y) < 1.4 ? (u < 0.5 ? "juniperA" : "juniperB") : u < 0.36 ? "sage" : u < 0.7 ? "buffalo" : "rabbit";
      if (h > 6 && !(low || near)) h = 5;
      const river = kinds[k][0] === wood,
        w = h * (0.85 + 0.35 * rnd(i, 9, 43));
      lists[k].push({
        x,
        y,
        z: z - (river ? 0.12 : 0.05),
        r: 6.28 * rnd(i, 4, 51),
        s: k === "willow" ? max(1.1, w) : w,
        sy: h,
        c:
          k === "tamarisk"
            ? green(i, 5, "#f2e6c4", "#fff0c8", 0.85, 1.15)
            : k === "willow"
              ? green(i, 5, "#e4ead0", "#fbf4d8", 0.8, 1.1).multiply(dull)
              : river
                ? green(i, 5, "#e9efd6", "#fff8dc", 0.95, 1.3).multiply(dull)
                : k.startsWith("juniper")
                  ? green(i, 5, "#eee0b6", "#fff0ca", 1.6, 2.1)
                  : green(i, 8, "#eee0bf", "#fff3d8", 1.05, 1.45),
      });
    });
    // thickets of willow and reed, as thick and as tall as the photo and the lidar show the growth to be
    for (let j = 0; j < 490; j++)
      for (let i = 0; i < 490; i++) {
        const k = j * 490 + i,
          x = 910 + (i + rnd(k, 1, 77)) * 1.02,
          y = 670 + (j + rnd(k, 2, 77)) * 1.02,
          g = coverAt(x, y, 0);
        if (g < 0.43 || hypot(x - 1160, y - 920) > 250 || hAt(x, y) > -12 || outside(x, y) > rnd(k, 3, 77)) continue;
        if (rnd(k, 4, 77) > sm(0.43, 0.6, g) || !wet(x, y)) continue;
        const [s, o] = onRoad(x, y);
        if (o < gravel(s, 1) + 0.6 || mouths.some((q) => hypot(q.x - x, q.y - y) < 5.2)) continue;
        const h = cl(coverAt(x, y, 1) * 8.5 * 0.55 + 0.75, 0.75, 2.6) * (0.75 + 0.5 * rnd(k, 5, 77)),
          // willow keeps to the banks and the edge of the road, reed to the wet middle
          willow = rnd(floor(x / 7), floor(y / 7), 12) * 0.6 + rnd(k, 6, 77) * 0.4 < (h > 1.5 ? 0.6 : 0.36);
        lists[willow ? "willow" : "reed"].push({
          x,
          y,
          z: hAt(x, y) - 0.04,
          r: 6.28 * rnd(k, 7, 77),
          s: mix(1.15, 1.6, rnd(k, 8, 77)),
          sy: h,
          c: (willow ? green(k, 5, "#e4ead0", "#fbf4d8", 0.85, 1.2) : green(k, 5, "#e6edcf", "#fff2cc", 0.85, 1.25)).multiply(dull),
        });
      }
    for (const [k, [mat, a, b]] of Object.entries(kinds))
      crowds.push(crowd(S, [a, b], mat, lists[k], { near: mat === wood ? 40 : k.startsWith("juniper") ? 26 : 22, far: mat === wood ? 900 : mat === reed ? 330 : 240 }));
  }

  // ---- stones, and what the flood leaves on the road
  const shows = [];
  {
    const LEVEL = T.GLSL + "float level(vec2 p){return trWater(p).x;}\n",
      stone = rockSkin({ NOISE, LEVEL, ROCK, uniforms: { ...T.U, stack: STACK, uWet: U.wet }, over: "vW.z-level(vW.xy)", soil: "vec3(.42,.255,.185)" }),
      drift = plantMaterial(sheet, { bark: 3 }),
      mat = plantMaterial(leaf, {}),
      stones = [[], [], []];
    leaves.push(drift, mat);
    // in the wash, on the bars and along the foot of the slopes
    for (let k = 0, n = 0; k < 60000 && n < 4200; k++) {
      const a = 6.2832 * rnd(k, 1, 91),
        r = 240 * sqrt(rnd(k, 2, 91)),
        x = 1160 + r * cos(a),
        y = 920 + r * sin(a),
        z = hAt(x, y),
        t = T.slopeAt(x, y);
      if (z > 6 || t > 0.85 || outside(x, y) > 0.3) continue;
      const [s, o] = onRoad(x, y);
      if (o < gravel(s, 1) + 0.2 && o > -gravel(s, -1) - 0.2) continue;
      const river = o > 0,
        g = coverAt(x, y, 0);
      if (river && (g > 0.42 || z < -16.3)) continue;
      const bed = !river && z < -9 && t < 0.25,
        big = rnd(k, 3, 91) ** (bed || river ? 5 : 3.2);
      if (rnd(k, 4, 91) > (bed ? 0.8 : river ? 0.9 : 0.35)) continue;
      n++;
      const sz = bed || river ? 0.09 + 0.55 * big : 0.14 + 1.5 * big;
      stones[bed || river ? 0 : rnd(k, 5, 91) < 0.5 ? 1 : 2].push({ x, y, z: z - 0.02 * sz, r: 6.28 * rnd(k, 6, 91), s: sz, sy: sz * (0.8 + 0.5 * rnd(k, 7, 91)), sz: sz * (0.8 + 0.4 * rnd(k, 8, 91)), tx: 0.2 * (rnd(k, 9, 91) - 0.5), tz: 0.2 * (rnd(k, 10, 91) - 0.5), c: tint(k, 47, river ? 0.6 : 0.4) });
    }
    crowds.push(crowd(S, [cobble(3, 2), cobble(3, 1)], stone, stones[0], { near: 9, far: 260 }));
    crowds.push(crowd(S, [slab(4, 0.24), slab(4, 0.24)], stone, stones[1], { near: 9, far: 260 }));
    crowds.push(crowd(S, [boulder(5, 1), boulder(5, 0)], stone, stones[2], { near: 24, far: 420 }));

    // each piece appears once the water at its place is past its peak. Until the water is shallow it hides what lies there
    const left = { small: [], stick: [], trunk: [], mat: [] };
    for (let k = 0; k < 9000; k++) {
      const s = 200 + 190 * rnd(k, 1, 33),
        o = -11 + 19 * rnd(k, 2, 33),
        q = roadAt(s, o),
        p = peakAt(q.x, q.y),
        v = hypot(p.u, p.v),
        c = rnd(k, 3, 33),
        // wood and gravel gather in patches
        lump = rnd(floor(s / 4.2), floor(o / 3.1), 5);
      if (p.d < 0.12 || o < -gravel(s, -1) || o > gravel(s, 1)) continue;
      const z = hAt(q.x, q.y) + 0.045,
        turn = -atan2(p.v, p.u),
        v0 = { x: q.x, y: q.y, z, from: min(p.dry, 1e4) - 3 < p.m ? p.m + 2 : p.d > 0.3 ? p.dry - 3 : p.m + 2 };
      if (c < 0.62) {
        if (lump < 0.5 && c > 0.12) continue;
        const sz = 0.05 + 0.24 * rnd(k, 4, 33) ** 3 * cl(v / 1.5, 0.3, 1.2);
        left.small.push({ ...v0, z: z - 0.1 * sz, r: 6.28 * rnd(k, 5, 33), s: sz, sy: sz, c: tint(k, 47, 0.4) });
      } else if (c < 0.7 && p.d > 0.15 && lump > 0.4)
        left.stick.push({ ...v0, z: z + 0.02, r: turn + PI / 2 + 1.5 * (rnd(k, 5, 33) - 0.5), s: 0.5 + 1.5 * rnd(k, 6, 33) ** 2, c: green(k, 7, "#c9b79e", "#a58b6e", 0.6, 1) });
      else if (c < 0.7016 && p.d > 0.35 && left.trunk.every((t) => hypot(t.x - q.x, t.y - q.y) > 15))
        left.trunk.push({ ...v0, z: z + 0.02, r: turn + PI / 2 + 2.4 * (rnd(k, 5, 33) - 0.5), s: 1.1 + 1.7 * rnd(k, 6, 33), c: green(k, 7, "#b9a68c", "#9a8166", 0.6, 0.95) });
      else if (c > 0.93 && lump > 0.3 && v < 1.5) {
        // mats of twigs settle where the water was slow, in rows across the current
        const w = 0.4 + 0.7 * rnd(k, 6, 33) ** 2;
        left.mat.push({ ...v0, z: z - 0.01, r: turn + 1.1 * (rnd(k, 5, 33) - 0.5), s: w, sy: 0.35 + 0.5 * rnd(k, 8, 33), sz: w * (1.3 + rnd(k, 9, 33)), c: green(k, 7, "#e6d6bd", "#c4ab8c", 1.5, 2.3) });
      }
    }
    for (const [name, form, m] of [
      ["small", cobble(7, 1), stone],
      ["stick", limb(4), drift],
      ["trunk", log(3), drift],
      ["mat", wrack(2), mat],
    ]) {
      const l = left[name].sort((a, b) => a.from - b.from);
      if (!l.length) continue;
      const o = new THREE.InstancedMesh(form, m, l.length),
        q = new THREE.Quaternion(),
        M = new THREE.Matrix4(),
        up = new V3(0, 1, 0);
      l.forEach((v, i) => {
        o.setMatrixAt(i, M.compose(new V3(v.x, v.z, -v.y), q.setFromAxisAngle(up, v.r), new V3(v.s, v.sy ?? v.s, v.sz ?? v.s)));
        o.setColorAt(i, v.c);
      });
      o.frustumCulled = false;
      o.count = 0;
      o.receiveShadow = true;
      put(o);
      shows.push([o, l.map((v) => v.from)]);
    }
  }

  return {
    // for the walk: at and look are east and north. For a free camera: p, target and fov
    spots: SPOTS.map((q) => ({ ...q, p: q.p || [...q.at, hAt(...q.at) + 1.7], target: [...q.look, hAt(...q.look)], fov: 58 })),
    road: { at: roadAt, on: onRoad },
    peakAt,
    set(m, e) {
      skyC.value.copy(e.skyC || skyC.value);
      for (const [o, from] of shows) {
        let n = 0;
        while (n < from.length && from[n] <= m) n++;
        o.count = n;
        o.visible = n > 0;
      }
      for (const q of mouths) {
        q.m.uniforms.wl.value = T.levelAt(q.x, q.y) - q.z;
        q.m.uniforms.fogC.value.copy(e.fogC);
        q.m.uniforms.fogD.value = e.fogD;
      }
    },
    step(dt, cam) {
      for (const f of crowds) f(cam);
      for (const q of mouths) q.m.uniforms.eye.value.copy(cam.position).applyMatrix4(q.inv);
    },
  };
}

// Three places to stand. The two on rock stay dry in the model. At the road stop the model's water arrives at the edge, with no depth to
// speak of in any saved minute
const SPOTS = [
  { id: "road", name: "Highway 24 and lower parking", at: [1121, 971.5], look: [1160, 919], pitch: -0.05 },
  { id: "river", name: "Ledge across the Fremont River", at: [1236, 956], look: [1172, 922], pitch: -0.18 },
  { id: "above", name: "Slickrock above Highway 24", at: [1221, 801], look: [1165, 926], pitch: -0.31 },
];

// ---- signs, where UDOT's inventory of 2023 has them, with its sizes and wording. Their colors and wear are drawn in
function signs(S, hAt, roadAt) {
  const c = document.createElement("canvas"),
    x = c.getContext("2d"),
    P = [],
    N = [],
    W = [],
    I = [],
    IN = 0.0254;
  c.width = 1024;
  c.height = 512;
  const cell = { L: [0, 0, 128, 384], R: [128, 0, 128, 384], park: [256, 0, 192, 384], wash: [448, 0, 336, 384], back: [800, 0, 100, 100], wood: [800, 120, 100, 100], steel: [800, 240, 100, 100] },
    sheet = (k, bg) => {
      x.fillStyle = bg;
      x.fillRect(...cell[k]);
    };
  for (const [k, s] of [["L", 1], ["R", -1]]) {
    const [a, b, w, h] = cell[k];
    sheet(k, "#caa21c");
    x.save();
    x.beginPath();
    x.rect(a + 4, b + 4, w - 8, h - 8);
    x.clip();
    x.fillStyle = "#1b1a18";
    // stripes run down toward the side where traffic passes
    for (let i = -3; i < 12; i++) {
      const y = b + i * 64;
      x.beginPath();
      x.moveTo(a, y);
      x.lineTo(a + w, y + s * w);
      x.lineTo(a + w, y + s * w + 32);
      x.lineTo(a, y + 32);
      x.fill();
    }
    x.restore();
  }
  sheet("park", "#d8d6cf");
  x.fillStyle = "#1f2a25";
  x.textAlign = "center";
  x.font = "700 38px Arial, Helvetica, sans-serif";
  ["PARALLEL", "PARKING", "ONLY"].forEach((t, i) => x.fillText(t, 352, 120 + 84 * i, 176));
  x.strokeStyle = "#1f2a25";
  x.lineWidth = 5;
  x.strokeRect(264, 8, 176, 368);
  sheet("wash", "#5a3a22");
  x.strokeStyle = x.fillStyle = "#dcd8cb";
  x.lineWidth = 6;
  x.strokeRect(458, 10, 316, 364);
  x.font = "700 62px Arial, Helvetica, sans-serif";
  x.fillText("GRAND", 616, 250, 290);
  x.fillText("WASH", 616, 322, 290);
  // a walker: the hiking trail symbol UDOT lists for this sign
  x.lineCap = "round";
  x.beginPath();
  x.arc(622, 52, 14, 0, 7);
  x.fill();
  x.lineWidth = 15;
  for (const l of [[[614, 80], [606, 124]], [[606, 124], [628, 150], [624, 180]], [[606, 124], [594, 154], [572, 178]], [[614, 86], [634, 108], [650, 104]]]) {
    x.beginPath();
    l.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)));
    x.stroke();
  }
  x.lineWidth = 5;
  x.beginPath();
  x.moveTo(652, 88);
  x.lineTo(660, 182);
  x.stroke();
  sheet("back", "#8d8f8e");
  sheet("wood", "#7d6a55");
  sheet("steel", "#6f7471");
  // one box: middle, half sizes, the way it faces, and the pictures on its front and its other sides
  const box = (m, half, f, front, rest) => {
    const s = [-f[1], f[0]], // to the left when looking out of the front
      face = (o, u, v, n, k) => {
        const [a, b, w, h] = cell[k],
          at = P.length / 3;
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          P.push(...o.map((q, e) => q + u[e] * i + v[e] * j));
          N.push(...n);
          W.push((a + 2 + ((w - 4) * (i + 1)) / 2) / 1024, 1 - (b + 2 + ((h - 4) * (1 - j)) / 2) / 512);
        }
        I.push(at, at + 1, at + 2, at, at + 2, at + 3);
      },
      out = (k) => [f[0] * k, 0, -f[1] * k],
      wide = (k) => [s[0] * k, 0, -s[1] * k],
      add = (a, b) => a.map((v, i) => v + b[i]),
      up = [0, half[1], 0];
    face(add(m, out(half[2])), wide(half[0]).map((v) => -v), up, out(1), front);
    face(add(m, out(-half[2])), wide(half[0]), up, out(-1), rest);
    face(add(m, wide(half[0])), out(half[2]), up, wide(1), rest);
    face(add(m, wide(-half[0])), out(-half[2]), up, wide(-1), rest);
    face(add(m, up), wide(-half[0]), out(-half[2]), [0, 1, 0], rest);
  };
  // east, north, picture, width and height in inches, height above the road in feet, 1 for traffic bound east, post
  for (const [e, n, k, w, h, ft, to, post] of [
    [1149.1, 928.1, "R", 12, 36, 4, 1, "wood"],
    [1171.3, 917.5, "R", 12, 36, 4, -1, "wood"],
    [1158.1, 934.3, "L", 12, 36, 4, 1, "steel"],
    [1160.6, 913.4, "L", 12, 36, 4, -1, "steel"],
    [1165.6, 901, "park", 12, 24, 5.3, 1, "steel"],
    [1183.3, 879, "park", 12, 21, 6.5, 1, "steel"],
    [1203.4, 861.3, "park", 12, 18, 7, 1, "steel"],
    [1075, 1031.9, "wash", 39, 46, 6.8, 1, "steel"],
    [1296, 830.6, "wash", 36, 42, 6, -1, "wood"],
  ]) {
    let best = null;
    for (let s = 0; s < 577; s += 3) {
      const q = roadAt(s),
        d = hypot(q.x - e, q.y - n);
      if (!best || d < best.d) best = { d, q };
    }
    const q = best.q,
      z = hAt(e, n),
      // the inventory gives the height of the lower edge above the road
      low = max(z + 0.5, hAt(q.x, q.y) + ft * 0.3048),
      f = [-q.dx * to, -q.dy * to],
      hh = (h * IN) / 2,
      r = post === "wood" ? 0.05 : 0.025;
    box([e, (z - 0.3 + low + 1.6 * hh) / 2, -n], [r, (low + 1.6 * hh - z + 0.3) / 2, r], f, post, post);
    box([e + f[0] * (r + 0.012), low + hh, -n - f[1] * (r + 0.012)], [(w * IN) / 2, hh, 0.004], f, k, "back");
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(W, 2));
  g.setIndex(I);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  S.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide })));
}

// a tile of packed stones: the way each faces, its tone and its height (from the deer scene's road)
function chips(n = 512, cells = 80) {
  const h = new Float32Array(n * n),
    t = new Float32Array(n * n),
    out = new Uint8Array(4 * n * n),
    X = [],
    Y = [],
    Z = [];
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      X.push(i + rnd(i, j, 201));
      Y.push(j + rnd(i, j, 202));
      Z.push(rnd(i, j, 203));
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * cells,
        y = ((j + 0.5) / n) * cells,
        a = floor(x),
        b = floor(y);
      let d1 = 9,
        d2 = 9,
        id = 0;
      for (let q = -1; q < 2; q++)
        for (let p = -1; p < 2; p++) {
          const u = (a + p + cells) % cells,
            v = (b + q + cells) % cells,
            k = v * cells + u,
            d = hypot(X[k] - u + a + p - x, Y[k] - v + b + q - y);
          if (d < d1) [d2, d1, id] = [d1, d, k];
          else if (d < d2) d2 = d;
        }
      h[j * n + i] = cl((d2 - d1) * 1.7) ** 0.6 * (0.55 + 0.45 * Z[id]);
      t[j * n + i] = Z[id];
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i,
        dx = h[j * n + ((i + 1) % n)] - h[j * n + ((i + n - 1) % n)],
        dy = h[((j + 1) % n) * n + i] - h[((j + n - 1) % n) * n + i];
      out.set([128 + 110 * cl(dx, -1, 1), 128 + 110 * cl(dy, -1, 1), 255 * t[k], 255 * h[k]], 4 * k);
    }
  const m = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  m.wrapS = m.wrapT = THREE.RepeatWrapping;
  m.generateMipmaps = true;
  m.minFilter = THREE.LinearMipmapLinearFilter;
  m.magFilter = THREE.LinearFilter;
  m.anisotropy = 8;
  m.needsUpdate = true;
  return m;
}

// the share of a pixel w wide that a line from a to b covers
const SPAN = "float span(float x,float w,float a,float b){return clamp((min(x+.5*w,b)-max(x-.5*w,a))/w,0.,1.);}\n";

// about: distance along the road, distance to the river side, and how far inside the two edges of the gravel
const ROAD = `
  vec2 p=vW.xy;vec4 g4=vec4(dFdx(p),dFdy(p));
  float u=vA.x,o=vA.y,bank=step(50.,abs(o));o-=100.*bank*sign(o);float w=abs(o),pu=max(1e-4,fwidth(u)),po=max(1e-4,fwidth(o));
  vec4 c1=texture2D(chip,p/.82),c2=texture2D(chip,vec2(p.x*.8+p.y*.6,p.y*.8-p.x*.6)/2.3);
  float big=gn(vec2(u*.07,o*.5))*.5+gn(vec2(u*.31,o*1.3)+7.)*.3+gn(p*2.1)*.2;
  float edge=o>0.?${num(RIVER)}:mix(${num(CANYON)},${num(WIDE)},smoothstep(${LOT[0] - 8}.,${LOT[0]}.,u)*(1.-smoothstep(${LOT[1]}.,${LOT[1] + 10}.,u)));
  // old chip seal: pale and dark stones in tar, worn smoother where the wheels run
  float lane=w-${num(LANE / 2)},wheel=exp(-pow((abs(lane)-.86)/.34,2.)),oil=exp(-pow(lane/.3,2.));
  vec3 tar=mix(vec3(.180,.170,.158),vec3(.245,.230,.212),big)*mix(.55,1.38,c1.a)*mix(.75,1.3,c1.b)*mix(.88,1.12,c2.b);
  tar*=1.-.13*wheel*step(w,${num(LANE)})-.09*oil;
  {
    // cracks across the road, sealed or full of dust, and one along the joint between the lanes
    float k=floor(u/9.+.5),x=u-k*9.-(gh(vec2(k,3.))-.5)*5.5,wob=(gn(vec2(o*1.1,k*7.))-.5)*.3+(gn(vec2(o*5.,k*3.))-.5)*.06;
    float hw=mix(.012,.03,gn(vec2(o*2.3,k+9.))),from=mix(-5.4,1.5,step(.55,gh(vec2(k,5.)))),to=from<0.&&gh(vec2(k,6.))>.4?5.4:.4+2.*from;
    float across=step(from,o)*step(o,max(to,from+3.)),near=span(x-wob,pu,-hw*1.6,hw*1.6)*across,dust=span(x-wob-.006,pu,-hw*.45,hw*.45)*across*smoothstep(.2,.7,gn(vec2(o*3.,k)));
    float j=o-.25-(gn(vec2(u*.35,2.))-.5)*.12;near=max(near,span(j,po,-.022,.022)*smoothstep(.42,.55,gn(vec2(u*.05,5.))));
    tar=mix(tar,vec3(.055,.052,.05)*(.7+.6*c2.a),near*.8);tar=mix(tar,vec3(.33,.24,.18),dust*.7);
  }
  // two solid yellow lines and a white line at each side
  float worn=smoothstep(.16,.56,gn(vec2(u*1.7,o*9.))*.5+.26+.35*c1.a-.22*smoothstep(.5,.8,gn(vec2(u*.4,o*3.+40.))));
  float mid=span(w,po,.05,.15),side=span(w,po,${num(LANE - 0.05)},${num(LANE + 0.05)});vec3 grime=vec3(.75+.35*c1.a)*(.88+.2*big);
  tar=mix(tar,vec3(.62,.40,.085)*grime,mid*worn*.93);tar=mix(tar,vec3(.62,.60,.56)*grime,side*worn*.93);
  // the crumbled edge, then gravel with red dirt in it
  float rim=edge+(gn(vec2(u*1.3,sign(o)*5.))-.5)*.30+(gn(vec2(u*6.,sign(o)*9.))-.5)*.10,loose=smoothstep(-.03-po,.05+po,w-rim);
  float blown=smoothstep(.95,0.,rim-w)*smoothstep(.35,.75,gn(p*1.6)*.7+.3*c2.b);
  vec2 f1;vec3 stone=washBed(p*2.1,.40+.2*gn(p*.4),.0,g4*2.1,f1);stone=mix(stone,vec3(dot(stone,vec3(.33)))*vec3(1.10,.98,.84),.45)*vec3(.74,.70,.62);
  // wheels have packed the dirt where cars pull off
  stone*=mix(1.,.86,smoothstep(.4,.7,gn(vec2(u*.12,o*1.4)))*smoothstep(rim+.3,rim+1.4,w));
  // the banks above the culverts are the ground beside them: tan sand by the canyon, gravel by the river
  if(bank>.5){loose=1.;stone=washBed(p,o>0.?.5:.24+.2*gn(p*.4),.1,g4,f1)*(o>0.?vec3(.84,.77,.66):vec3(1.12,.97,.86))*mix(.86,1.08,gn(p*.9));}
  vec3 col=mix(mix(tar,vec3(.34,.225,.16)*(.7+.5*c1.a),blown*.55),stone,loose);
  lean=mix((c1.xy*2.-1.)*.5*(1.-.35*wheel),f1*.8,loose)*(1.-.6*max(mid,side)*worn);
  // rain: the tar turns dark and shines, and thin water stands in the wheel paths
  float film=uWet*(1.-loose)*smoothstep(.45,.75,gn(p*.6)*.5+.3*wheel+.2*big);
  col*=mix(1.,mix(.56,.74,loose),uWet);rough=mix(.93,mix(.42,.7,loose),uWet);glow=uWet*mix(.30,.06,loose)+film*.5;lean*=1.-.8*film;
  // mud and gravel from the flood, wet and red
  vec3 q=silt(p,1.-loose);
  if(q.x>.004){vec2 f2;vec3 mud=washBed(p*2.1,.06+.60*q.y,0.,g4*2.1,f2)*mix(vec3(.70,.50,.41),vec3(.74,.61,.53),q.y);float thin=smoothstep(.0,.95,q.x);
    float bare=(1.-thin*.96)+.20*smoothstep(.62,.9,c1.a)*(1.-q.y)*(1.-thin);col=mix(mud*mix(.82,1.08,q.z),col*mix(vec3(1.),vec3(1.06,.80,.66),smoothstep(0.,.3,thin)),clamp(bare,0.,1.));
    float pool=smoothstep(.54,.62,gn(p*.45+3.)*.7+gn(p*1.9)*.3)*(1.-q.y)*smoothstep(.25,.6,thin);col*=mix(1.,.72,pool);lean=mix(lean,f2*.8,thin)*(1.-.92*pool);rough=mix(rough,mix(.55,.14,pool),thin);glow=mix(glow,mix(.22,1.05,pool),thin);loose=max(loose,thin);}
  diffuseColor.rgb=col;
  float ends=min(vA.z,vA.w)+(gn(p*2.7)-.5)*.35;diffuseColor.a=smoothstep(.02,.55,ends);
`;

// the river's low ground. about: how much of it is dressed, and its soft outer edge
const LOW = `
  vec2 p=vW.xy;vec4 g4=vec4(dFdx(p),dFdy(p));vec3 cv=coverAt(p);float n1=gn(p*.7),n2=gn(p*3.1),n3=gn(p*.17+8.);
  float lv=trWater(p).x,above=vW.z-max(lv,-17.4),damp=max(uWet,1.-smoothstep(.02,.45,above));
  float grass=smoothstep(.40,.55,cv.r+(n1-.5)*.13+(n2-.5)*.08);
  vec2 f1,f2;vec3 bar=washBed(p,.22+.5*smoothstep(.45,.7,n3*.6+n1*.4),.42*smoothstep(.55,.35,n3),g4,f1)*vec3(.84,.77,.66)*mix(.80,1.1,smoothstep(.35,.75,cv.b));
  vec4 st=bed(0.,p,1.1,g4);vec3 litter=mix(vec3(.215,.165,.098),vec3(.36,.29,.17),n2*.6+st.z)*(.45+1.2*st.z);litter=mix(litter,vec3(.115,.155,.052)*(.6+1.3*st.z),smoothstep(.35,.7,n1*.6+n2*.4)*.75);
  // steep banks are bare cut soil
  float steep=smoothstep(.72,.5,normalize(vNormal*mat3(viewMatrix)).y);vec3 cut=vec3(.40,.225,.155)*(.55+.9*gn(vec2(p.x+p.y,vW.z*9.)))*(.8+.4*n2);
  vec3 col=mix(mix(bar,litter,grass),cut,steep*.8);lean=mix(f1*.9,st.xy*.5,grass);
  col*=mix(vec3(1.),vec3(.66,.60,.57),damp);rough=mix(.95,.55,damp);glow=.10*damp*(1.-grass);
  vec3 q=silt(p,0.);float a=vA.x;
  if(q.x>.004){vec3 mud=washBed(p*1.5,.08+.60*q.y,0.,g4*1.5,f2)*mix(vec3(.70,.50,.41),vec3(.76,.63,.55),q.y);float k=q.x*mix(1.,.72,grass);
    float pool=smoothstep(.60,.70,gn(p*.45+3.)*.7+gn(p*1.9)*.3)*(1.-q.y)*k;mud*=mix(1.,.72,pool);
    col=mix(col,mud*mix(.86,1.06,q.z),k);lean=mix(lean,f2*.8,k)*(1.-.9*pool);rough=mix(rough,mix(.55,.14,pool),k);glow=mix(glow,mix(.22,1.,pool),k);a=max(a,k);}
  diffuseColor.rgb=col;diffuseColor.a=a*vA.y;
`;

const CONCRETE = `
  vec2 q=vA.xy;float id=vA.w,n=gn(q*1.7+id*3.),m=gn(q*7.+id),fine=gn(q*41.),above=vW.z;
  vec3 col=mix(vec3(.40,.355,.305),vec3(.53,.485,.43),n)*(.82+.22*m+.16*fine);
  // marks of the boards it was cast in, rust red mud up to the last floods, and dark runs from the top edge
  float board=abs(fract(q.y/.31)-.5);col*=1.-.18*smoothstep(.47,.5,board);
  float line=smoothstep(.25,-.35,above+14.05-(n-.5)*.9);col=mix(col,vec3(.40,.225,.155)*(.7+.5*m),.55*line);
  col*=1.-.38*smoothstep(.55,.8,gn(vec2(q.x*5.+id,q.y*.35)))*smoothstep(1.9,.2,2.-q.y);
  vec4 w=trWater(vW.xy);float k=peakAt(vW.xy).x,wet=max(uWet,1.-smoothstep(.02,.3,above-w.x));
  col*=mix(vec3(1.),vec3(.62,.57,.54),wet);rough=mix(.92,.5,wet);glow=.12*wet;lean=vec2(fine-.5,m-.5)*.18;
  diffuseColor.rgb=col;
`;

// a look into the box from the opening: a ray to its walls, roof, floor or water, or out of its far end
const INSIDE = `
  uniform vec3 eye,skyC,fogC;uniform float deep,wl,floorY,seed,fogD;varying vec3 q;varying float far;
  void main(){
    vec3 d=normalize(q-eye),o=q;if(d.z>-1e-3)d.z=-1e-3;
    float h=${num(BOX / 2)},H=${num(BOX)},low=max(floorY,wl);
    float tx=((d.x>0.?h:-h)-o.x)/(abs(d.x)<1e-4?1e-4:d.x),ty=((d.y>0.?H:low)-o.y)/(abs(d.y)<1e-4?1e-4:d.y),tz=deep/-d.z;
    vec3 c;float t;bool water=wl>floorY+.02;
    if(o.y<low){c=water?vec3(.40,.19,.13):vec3(.36,.22,.155);t=0.;}
    else if(tz<min(tx,ty)){c=vec3(.52,.40,.33);t=tz;gl_FragColor=vec4(c*skyC*.62,1.);
      #include <colorspace_fragment>
      return;}
    else if(tx<ty){t=tx;vec3 p=o+d*t;float n=gn(vec2(p.z*2.+seed,p.y*3.)),line=smoothstep(.5,.0,p.y-.9-n*.5);c=mix(vec3(.42,.375,.33),vec3(.36,.21,.15),line)*(.7+.5*n);}
    else{t=ty;vec3 p=o+d*t;float n=gn(p.xz*2.3+seed),m=gn(p.xz*9.);c=d.y>0.?vec3(.36,.33,.295)*(.7+.5*n):water?mix(vec3(.36,.17,.11),vec3(.58,.32,.23),smoothstep(.45,.75,gn(vec2(p.x*6.,p.z*.9+seed)))):vec3(.40,.25,.18)*(.6+.5*n+.3*m);}
    vec3 p=o+d*t;float z=-p.z,open=.86*exp(-z/1.05)+.30*exp(-(deep-z)/1.2)+.035;
    c*=skyC*open*mix(.75,1.,smoothstep(0.,.25,min(h-abs(p.x),min(H-p.y,p.y-low+.2))));
    c=mix(c,fogC,1.-exp(-pow(far*fogD,2.)));
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }
`;
