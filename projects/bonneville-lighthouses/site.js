// The true ground around one lighthouse: four nested squares of real terrain, its water, stones and brush.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { patch, GROUND } from "./shade.js";
import { makeTown, leaves } from "./town.js";

const HALF = 256,
  POST = 257; // posts from the middle to an edge; posts per side of the shading bytes

async function unpack(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " " + r.status);
  let b = new Uint8Array(await r.arrayBuffer());
  if (b[0] === 0x1f && b[1] === 0x8b)
    b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  return b;
}

function readLevel(b, at, n, info) {
  const m = n * n,
    q = POST * POST,
    h = new Float32Array(m),
    row = new Int32Array(n);
  let o = 0;
  for (let j = 0; j < n; j++) {
    let left = 0; // running sums undo the packing
    for (let i = 0; i < n; i++, o++) {
      const z = b[at + o] | (b[at + m + o] << 8),
        d = (z >>> 1) ^ -(z & 1);
      left = (left + d) | 0;
      row[i] = (row[i] + left) & 0xffff;
      h[o] = info.lo + row[i] * info.step;
    }
  }
  let p = at + 2 * m;
  const part = () => b.subarray(p, (p += q));
  return { h, rise: part(), sets: part(), ao: part(), rock: part(), wet: part(), end: p };
}

async function photograph(url, into) {
  // one picture holds the four squares; each becomes its own texture so none shows at another's edge
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " " + r.status);
  const b = await r.blob();
  await Promise.all(
    into.map(async (u, k) => {
      const t = new THREE.Texture(await createImageBitmap(b, (k % 2) * 1024, (k >> 1) * 1024, 1024, 1024));
      Object.assign(t, { flipY: false, colorSpace: THREE.SRGBColorSpace, anisotropy: 8, needsUpdate: true });
      u.value = t;
    }),
  );
}
const blank = new THREE.DataTexture(new Uint8Array([90, 84, 72, 255]), 1, 1);
blank.needsUpdate = true;

const texture = (data, w, format, type) => {
  const t = new THREE.DataTexture(data, w, w, format, type);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
};

export function makeSites({ S, info, surface, mapLook, waterLook, plants, part }) {
  const n = info.n,
    ref = S.ref;

  function landMaterial(L, k, q) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.96, envMapIntensity: 0.35 });
    return patch(m, "site-land" + (k ? (k === 3) + 1 : 0) + !!q.real, {
      edit: (s) => {
        Object.assign(s.uniforms, mapLook.uniforms, {
          uH: { value: L.tex },
          uL: { value: L.light },
          uCell: { value: L.cell },
          uPad: { value: q.plan },
          uYard: { value: q.yard },
          uPhoto: q.photos[k],
          uPhotoUp: q.photos[Math.min(k + 1, 3)],
          uHas: q.has,
        });
        s.vertexShader = s.vertexShader
          .replace("varying vec3 vW;", "varying vec3 vW; varying vec2 vM;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvM = position.xz * 1000.;");
        s.fragmentShader = s.fragmentShader
          .replace(
            "varying vec3 vW;",
            "varying vec3 vW; varying vec2 vM; uniform sampler2D uH, uL; uniform float uCell; uniform vec4 uPad; uniform vec3 uYard; uniform sampler2D uPhoto, uPhotoUp; uniform float uHas;",
          )
          .replace("void main() {", mapLook.glsl + GROUND + "vec3 gN; vec4 gL; float gB;\nvoid main() {")
          .replace(
            "#include <map_fragment>",
            /* glsl */ `
          vec2 hq = (vM / uCell + ${HALF}.5) / ${n}.; gL = texture2D(uL, (vM / uCell * .5 + ${HALF / 2}.5) / ${POST}.);
          vec4 hs_ = texture2D(uH, hq); vec2 sl = hs_.ba;
          gN = normalize(vec3(-sl.x * uVE, 1., -sl.y * uVE)); float rel = hs_.r, elev = vW.y / uVE * 1000. + ${ref.toFixed(1)}, px = length(fwidth(vM)) * .7;
          vec3 real = groundCol(vM, elev, rel, length(sl), gL.a, px, gB);
          ${
            k
              ? ""
              : `vec2 yd = vM - uPad.xy; yd = vec2(dot(yd, uPad.zw), dot(yd, vec2(-uPad.w, uPad.z))); yd = max(abs(yd - vec2(uYard.z, 0.)) - uYard.xy, 0.);
          float yard = smoothstep(3.4, .4, length(yd) + 1.4 * (ns(vM / .9) - .5)); real = mix(real, vec3(.355, .322, .270) * (.78 + .34 * ns(vM / .16) * smoothstep(.25, .05, px) + .14 * ns(vM / 1.7)), yard); gB = mix(gB, ns(vM / .16) * .03 * smoothstep(.25, .05, px), yard);`
          }
          if (uNow * uHas > 0.) {
            vec3 ph = texture2D(uPhoto, hq).rgb; float rim = smoothstep(.84, .98, max(abs(vM.x), abs(vM.y)) / (${n / 2} * uCell));
            if (rim > 0.) ph = mix(ph, ${k < 3 ? `texture2D(uPhotoUp, (vM / uCell * .25 + ${HALF}.5) / ${n}.).rgb` : "todayColor(vW)"}, rim);
            ph = mix(vec3(dot(ph, vec3(.3, .6, .1))), ph, .86); ph *= mix(1., .80 + .26 * ns(vM / .19) + .14 * ns(vM / .055), smoothstep(.22, .04, px)); ${
              k || !q.real ? "" : `ph = mix(ph, vec3(.43, .41, .37) * (.86 + .16 * ns(vM / .3) + .12 * ns(vM / 2.1)), yard);`
            }
            ${q.real ? "" : "ph *= mix(1., clamp(dot(real, vec3(.3, .6, .1)) / .17, .55, 1.6), .5); // open ground keeps its grain of brush and gravel"}
            ${k || q.real ? "" : "ph = mix(ph, real, yard); // the terrace is built, not photographed"}
            real = mix(real, ph, uNow * uHas); gB *= 1. - ${q.real ? ".8" : ".3"} * uNow * uHas;
          }
          diffuseColor.rgb = mix(mapColor(vW), real, uReal);`,
          )
          .replace(
            "#include <normal_fragment_maps>",
            /* glsl */ `
          normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);
          { vec3 sx = dFdx(-vViewPosition) * 1000., sy = dFdy(-vViewPosition) * 1000., r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1); vec3 gr = sign(dt) * (dFdx(gB) * r1 + dFdy(gB) * r2); normal = normalize(abs(dt) * normal - gr * .55 * uReal); }`,
          )
          .replace(
            "#include <aomap_fragment>",
            /* glsl */ `
          float up_ = ${info.t0.toFixed(1)} + gL.r * ${(info.t1 - info.t0).toFixed(1)}, dn_ = ${info.t0.toFixed(1)} + gL.g * ${(info.t1 - info.t0).toFixed(1)};
          float lit = mix(1., smoothstep(up_ - .12, up_ + .16, uHour) * smoothstep(dn_ + .12, dn_ - .16, uHour), step(.002, uDay));
          reflectedLight.directDiffuse *= lit; reflectedLight.directSpecular *= lit; reflectedLight.indirectDiffuse *= mix(1., gL.b, .9);
          totalEmissiveRadiance += diffuseColor.rgb * lampLight(vW, gN, 1.);`,
          );
      },
    });
  }

  function landMesh(L, k, q) {
    const st = k > 1 ? 2 : 1,
      c = (n - 1) / st + 1,
      inner = k ? HALF / 4 / st : -1,
      mid = (c - 1) / 2,
      P = new Float32Array((c * c + 4 * c) * 3),
      ix = [];
    const put = (v, i, j, drop) => {
      P[3 * v] = ((i - mid) * st * L.cell) / 1000;
      P[3 * v + 1] = (L.abs[j * st * n + i * st] - drop) / 1000;
      P[3 * v + 2] = ((j - mid) * st * L.cell) / 1000;
    };
    for (let j = 0, v = 0; j < c; j++) for (let i = 0; i < c; i++, v++) put(v, i, j, 0);
    const z = (i, j) => L.abs[clamp(j) * st * n + clamp(i) * st],
      clamp = (v) => (v < 0 ? 0 : v > c - 1 ? c - 1 : v);
    const split = (i, j) => {
      const p = z(i, j) + z(i + 1, j + 1),
        q = z(i + 1, j) + z(i, j + 1),
        mid = (9 * (p + q) - z(i - 1, j - 1) - z(i + 2, j + 2) - z(i + 2, j - 1) - z(i - 1, j + 2)) / 16;
      return Math.abs(p - mid) < Math.abs(q - mid);
    };
    for (let j = 0; j < c - 1; j++)
      for (let i = 0; i < c - 1; i++) {
        if (k && i >= mid - inner && i < mid + inner && j >= mid - inner && j < mid + inner) continue; // the finer square goes here
        const a = j * c + i; // split each cell along the diagonal that follows the ground, or ridges come out serrated
        if (split(i, j)) ix.push(a, a + c + 1, a + 1, a, a + c, a + c + 1);
        else ix.push(a, a + c, a + 1, a + 1, a + c, a + c + 1);
      }
    let v = c * c; // a short curtain hides hairline gaps along the edge
    for (const e of [(t) => [t, 0], (t) => [t, c - 1], (t) => [0, t], (t) => [c - 1, t]])
      for (let t = 0; t < c; t++, v++) {
        const [i, j] = e(t);
        put(v, i, j, L.cell * 2);
        if (t) {
          const [i0, j0] = e(t - 1),
            a = j0 * c + i0,
            b = j * c + i;
          ix.push(a, b, v - 1, b, v, v - 1, b, a, v - 1, v, b, v - 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(P.length).fill(0.577), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(ix), 1));
    const m = new THREE.Mesh(g, landMaterial(L, k, q));
    m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  }

  function waterMesh(levels, q) {
    const c = 97,
      w = HALF * info.sites[0].levels[3].cell,
      P = new Float32Array(c * c * 3),
      ix = [];
    for (let j = 0, v = 0; j < c; j++)
      for (let i = 0; i < c; i++, v++) {
        const a = i / 48 - 1,
          b = j / 48 - 1,
          x = Math.sign(a) * a * a * w,
          z = Math.sign(b) * b * b * w;
        P[3 * v] = x / 1000;
        P[3 * v + 1] = (surface(q.x + x / 1000, q.y - z / 1000) - q.lake) / 1000;
        P[3 * v + 2] = z / 1000;
      }
    for (let j = 0; j < c - 1; j++)
      for (let i = 0; i < c - 1; i++) {
        const a = j * c + i;
        ix.push(a, a + c, a + 1, a + 1, a + c, a + c + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute(
      "normal",
      new THREE.BufferAttribute(
        new Float32Array(P.length).map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    g.setIndex(ix);
    const m = new THREE.Mesh(
      g,
      waterLook("site", {
        u: Object.fromEntries(levels.map((L, k) => ["uH" + k, { value: L.tex }])),
        pars: "uniform sampler2D uH0, uH1, uH2, uH3;",
        depth:
          "float ma = max(abs(vM.x), abs(vM.y)); vec2 dx_ = dFdx(vM), dy_ = dFdy(vM); float dp = -(" +
          levels
            .map((L, k) => {
              // gradients given outright, so no seam shows where one square hands over to the next
              const f = `(${n}. * ${L.cell.toFixed(1)})`,
                t = `textureGrad(uH${k}, (vM / ${L.cell.toFixed(1)} + ${HALF}.5) / ${n}., dx_ / ${f}, dy_ / ${f}).g`;
              return k < 3 ? `ma < ${(HALF * L.cell - L.cell).toFixed(1)} ? ${t} : ` : t;
            })
            .join("") +
          ");",
      }),
    );
    m.receiveShadow = true;
    m.renderOrder = 1;
    m.frustumCulled = false;
    return m;
  }

  // Where the hill falls away from the building's level ground, a stone retaining wall holds it up, with steps down the easiest side.
  function terrace(q) {
    const A = info.apron,
      hx = q.long / 2 + A,
      hz = q.wide / 2 + A,
      cs = Math.cos(q.turn),
      sn = Math.sin(q.turn),
      drop = (u, v) => q.foot.y - q.ground(q.foot.x + (u + q.mid) * cs + v * sn, q.foot.z - (u + q.mid) * sn + v * cs);
    // each side: which way it faces, its length, and a map from (along, out from the wall face) to the plan
    const sides = [
      [0, hz, (a, o) => [hx + o, a]],
      [1, hx, (a, o) => [a, hz + o]],
      [2, hz, (a, o) => [-hx - o, a]],
      [3, hx, (a, o) => [a, -hz - o]],
    ].map(([k, half, at]) => {
      const d = [];
      for (let a = -half; a <= half; a += 0.8) d.push(drop(...at(a, 0.7)));
      return { k, half, at, deep: Math.max(...d), door: drop(...at(0, 1.2)) };
    });
    if (Math.max(...sides.map((s) => s.deep)) < 0.8) return null;
    const lots = { footing: [], paving: [], trimstone: [] };
    const block = (m, s, a, o, y0, y1, w, t) => {
      const g = new THREE.BoxGeometry(s.k % 2 ? w : t, y1 - y0, s.k % 2 ? t : w),
        [x, z] = s.at(a, o);
      g.translate(x + q.mid, (y0 + y1) / 2, z);
      g.deleteAttribute("uv");
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
      lots[m].push(g);
    };
    const walled = sides.filter((s) => s.deep >= 0.8),
      way = walled.reduce((a, b) => (b.door < a.door ? b : a));
    for (const s of sides) block("paving", s, 0, -A / 2 + 0.25, -0.7, 0.05, 2 * s.half - 0.4, A - 0.9);
    for (const s of walled) {
      const foot = -s.deep - 1.2,
        gap = s === way && way.door > 0.3 ? 1.9 : 0,
        runs = gap
          ? [
              [-s.half, -gap],
              [gap, s.half],
            ]
          : [[-s.half, s.half]];
      block("footing", s, 0, -0.3, foot, gap ? 0.02 : 0.1, 2 * s.half, 0.6);
      for (const [a, b] of runs) {
        block("footing", s, (a + b) / 2, -0.3, 0, 0.8, b - a, 0.6);
        block("trimstone", s, (a + b) / 2, -0.3, 0.8, 0.96, b - a, 0.74);
        const n = Math.max(1, Math.round((b - a) / 7));
        for (let i = 0; i <= n; i++) {
          const x = Math.min(b - 0.45, Math.max(a + 0.45, a + ((b - a) * i) / n));
          block("footing", s, x, -0.25, foot, 1.02, 0.9, 0.95);
          block("trimstone", s, x, -0.25, 1.02, 1.2, 1.1, 1.15);
        }
      }
      if (gap)
        for (let i = 0; i < 70; i++) {
          const y = -0.165 * (i + 1),
            o = 0.32 * (i + 0.5),
            land = -drop(...s.at(0, o + 0.3));
          if (land > y - 0.02) break;
          block("paving", s, 0, o, Math.min(land, y) - 1, y, 2.9, 0.33);
          for (const e of [-1, 1]) block("trimstone", s, e * 1.62, o, Math.min(land, y) - 1, y + 0.42, 0.34, 0.33);
          q.walk = { s, far: o + 1.5 };
        }
    }
    const g = new THREE.Group();
    for (const [m, l] of Object.entries(lots)) {
      const o = new THREE.Mesh(mergeGeometries(l), part(m));
      l.forEach((b) => b.dispose());
      o.castShadow = o.receiveShadow = true;
      g.add(o);
    }
    g.position.copy(q.foot);
    g.rotation.y = q.turn;
    return g;
  }

  return async function open(site, building, photo) {
    const q = { ...site, photos: [0, 1, 2, 3].map(() => ({ value: blank })), has: { value: 0 } },
      [b, town] = await Promise.all([
        unpack("data/" + q.file),
        q.around && unpack("data/" + q.around).then((v) => JSON.parse(new TextDecoder().decode(v))),
      ]),
      th = ((90 - q.front) * Math.PI) / 180;
    let at = 0;
    q.foot = new THREE.Vector3(q.tower[0], q.pad - q.lake, -q.tower[1]);
    q.turn = th; // metres from the listed point, up from the lake
    q.plan = new THREE.Vector4(q.foot.x, q.foot.z, Math.cos(th), -Math.sin(th));
    q.yard = new THREE.Vector3(q.long / 2, q.wide / 2, q.mid);
    const levels = q.levels.map((f, k) => {
      const L = { cell: f.cell, ...readLevel(b, at, n, f) };
      at = L.end;
      const abs = (L.abs = new Float32Array(n * n)),
        hf = new Uint16Array(n * n * 4),
        lt = new Uint8Array(POST * POST * 4),
        half = THREE.DataUtils.toHalfFloat;
      for (let j = 0, o = 0; j < n; j++)
        for (let i = 0; i < n; i++, o++) {
          const x = ((i - HALF) * f.cell) / 1000,
            z = ((j - HALF) * f.cell) / 1000,
            w = L.wet[(j >> 1) * POST + (i >> 1)];
          abs[o] = L.h[o] + surface(q.x + x, q.y - z) - q.lake;
          hf[4 * o] = half(L.h[o]);
          hf[4 * o + 1] = half(w ? L.h[o] : Math.max(L.h[o], 30));
          const l = i ? 1 : 0,
            r = i < n - 1 ? 1 : 0,
            u = j ? n : 0,
            d = j < n - 1 ? n : 0;
          hf[4 * o + 2] = half((L.h[o + r] - L.h[o - l]) / (l + r) / f.cell);
          hf[4 * o + 3] = half((L.h[o + d] - L.h[o - u]) / ((u + d) / n) / f.cell); // slopes from full-precision heights
        }
      for (let o = 0; o < POST * POST; o++) {
        lt[4 * o] = L.rise[o];
        lt[4 * o + 1] = L.sets[o];
        lt[4 * o + 2] = L.ao[o];
        lt[4 * o + 3] = L.rock[o];
      }
      L.tex = texture(hf, n, THREE.RGBAFormat, THREE.HalfFloatType);
      L.light = texture(lt, POST, THREE.RGBAFormat, THREE.UnsignedByteType);
      return L;
    });
    q.ground = (x, z) => {
      // metres; the finest square that covers the point
      for (const L of levels) {
        const u = x / L.cell + HALF,
          v = z / L.cell + HALF;
        if (u < 1 || v < 1 || u > n - 2 || v > n - 2) continue;
        const a = u | 0,
          c = v | 0,
          f = u - a,
          g = v - c,
          o = c * n + a,
          h = L.abs;
        return (h[o] * (1 - f) + h[o + 1] * f) * (1 - g) + (h[o + n] * (1 - f) + h[o + n + 1] * f) * g;
      }
      return 0;
    };
    const byte = (L, k, x, z) => L[k][Math.round(z / L.cell / 2 + HALF / 2) * POST + Math.round(x / L.cell / 2 + HALF / 2)];
    q.rock = (x, z) => byte(levels[0], "rock", x, z) / 255;
    q.sunny = (x, z) => ["rise", "sets"].map((k) => info.t0 + (byte(levels[0], k, x, z) / 255) * (info.t1 - info.t0)); // hours of first and last sun
    q.span = q.sunny(q.foot.x, q.foot.z);
    const g = new THREE.Group(),
      near = new THREE.Group();
    g.position.set(q.x, 0, -q.y);
    levels.forEach((L, k) => g.add(landMesh(L, k, q)));
    q.water = waterMesh(levels, q);
    g.add(q.water);
    near.scale.setScalar(0.001);
    const model = building.model.clone(); // its own copy, because the site on screen may use the same building
    near.add(model);
    model.position.copy(q.foot);
    model.rotation.y = th;
    const walls = q.real ? null : terrace(q);
    if (walls) {
      near.add(walls);
      q.yard.x += info.apron - 3;
      q.yard.y += info.apron - 3;
    }
    q.near4 = { uPh0: q.photos[0], uPh1: q.photos[1] };
    if (town) makeTown(near, town, q, plants.leaf);
    else plants(near, q, !!walls);
    g.add(near);
    const e = (HALF * q.levels[3].cell) / 1000 - 0.7;
    q.group = g;
    q.building = { ...building, model };
    q.near = near;
    q.hole = new THREE.Vector4(q.x - e, -q.y - e, q.x + e, -q.y + e);
    let asked = null,
      gone = false;
    const drop = () => q.photos.forEach((u) => u.value !== blank && u.value.dispose());
    q.photograph = () =>
      (asked ??= photograph("data/" + q.photo, q.photos).then(
        () => (gone ? drop() : (q.has.value = 1)),
        (e) => {
          asked = null;
          throw e;
        },
      ));
    if (photo) await q.photograph();
    q.dispose = () => {
      gone = true;
      drop();
      near.remove(model);
      if (walls) {
        near.remove(walls);
        walls.children.forEach((o) => o.geometry.dispose());
      }
      g.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          o.material.dispose?.();
        }
        if (o.isInstancedMesh) o.dispose();
      });
      levels.forEach((L) => {
        L.tex.dispose();
        L.light.dispose();
      });
    };
    return q;
  };
}

// ---- brush, bunchgrass and loose stone ----
export function makePlants() {
  const rng = (s) => () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const geo = (p, n, c) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    return g;
  };
  function brush(seed, sprigs = 170, w0 = 1) {
    // a sagebrush: sprigs on a rounded crown, darker inside and toward the ground
    const r = rng(seed),
      p = [],
      n = [],
      c = [],
      lobes = Array.from({ length: 6 }, () => [(r() - 0.5) * 0.8, 0.22 + r() * 0.28, (r() - 0.5) * 0.8, 0.2 + r() * 0.16]);
    for (let k = 0; k < sprigs; k++) {
      const [lx, ly, lz, lr] = lobes[k % 6],
        a = r() * 6.283,
        u = r() * 1.5 - 0.5,
        s = Math.sqrt(Math.max(0, 1 - u * u)),
        d = new THREE.Vector3(s * Math.cos(a), Math.min(1, u), s * Math.sin(a)),
        o = d
          .clone()
          .multiplyScalar(lr)
          .add(new THREE.Vector3(lx, ly, lz));
      if (o.y < 0.02) o.y = 0.02 + r() * 0.05;
      const t = new THREE.Vector3(r() - 0.5, r() * 0.6, r() - 0.5).normalize(),
        up = d
          .clone()
          .lerp(new THREE.Vector3(0, 1, 0), 0.45)
          .normalize(),
        h = (0.09 + r() * 0.1) * w0,
        w = (0.018 + r() * 0.02) * w0,
        sh = 0.42 + 0.58 * THREE.MathUtils.smoothstep(o.y, 0.05, 0.62),
        v = 0.85 + r() * 0.3;
      for (const q of [o.clone().addScaledVector(t, w), o.clone().addScaledVector(t, -w), o.clone().addScaledVector(up, h)]) {
        p.push(q.x, q.y, q.z);
        const m = d
          .clone()
          .lerp(new THREE.Vector3(0, 1, 0), 0.35)
          .normalize();
        n.push(m.x, m.y, m.z);
        c.push(0.2 * sh * v, 0.205 * sh * v, 0.128 * sh * v);
      }
    }
    return geo(p, n, c);
  }
  function tuft(seed) {
    const r = rng(seed),
      p = [],
      n = [],
      c = [];
    for (let k = 0; k < 26; k++) {
      const a = r() * 6.283,
        l = 0.16 + r() * 0.2,
        o = 0.02 + r() * 0.06,
        x = Math.cos(a),
        z = Math.sin(a),
        b = 0.08 + r() * 0.14,
        w = 0.006;
      p.push(x * o - z * w, 0, z * o + x * w, x * o + z * w, 0, z * o - x * w, x * (o + b), l, z * (o + b));
      for (let q = 0; q < 3; q++) {
        n.push(x * 0.3, 0.9, z * 0.3);
        const s = q === 2 ? 1.1 : 0.5;
        c.push(0.36 * s, 0.295 * s, 0.16 * s);
      }
    }
    return geo(p, n, c);
  }
  function stone(seed) {
    // a block split along flat planes
    const r = rng(seed),
      g = new THREE.IcosahedronGeometry(1, 2),
      P = g.attributes.position,
      v = new THREE.Vector3(),
      cuts = Array.from({ length: 11 }, () => [new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.52 + r() * 0.3]);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      for (const [d, h] of cuts) {
        const e = v.dot(d) - h;
        if (e > 0) v.addScaledVector(d, -e * 0.96);
      }
      P.setXYZ(i, v.x, v.y * 0.72, v.z);
    }
    g.computeVertexNormals();
    const c = new Float32Array(P.count * 3);
    for (let i = 0; i < c.length; i += 3) {
      const s = 0.88 + r() * 0.2;
      c[i] = 0.305 * s;
      c[i + 1] = 0.276 * s;
      c[i + 2] = 0.238 * s;
    }
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    g.deleteAttribute("uv");
    return g;
  }
  const kinds = {
    brush: [brush(3), brush(8), brush(21)],
    bush: [brush(4, 56, 1.7), brush(12, 56, 1.7)],
    tuft: [tuft(5)],
    stone: [stone(2), stone(9), stone(14)],
  };
  const foliage = (leafy) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, envMapIntensity: 0.35, side: THREE.DoubleSide });
    m.dispose = () => {};
    return patch(m, leafy ? "leaves" : "plants", {
      ve: false,
      edit: (s) => {
        if (leafy) leaves(s);
        s.vertexShader = s.vertexShader
          .replace("varying vec3 vW;", "varying vec3 vW; attribute vec2 aSun; varying float vLit; uniform float uHour, uDay;")
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvLit = mix(1., smoothstep(aSun.x - .12, aSun.x + .16, uHour) * smoothstep(aSun.y + .12, aSun.y - .16, uHour), step(.002, uDay));",
          );
        s.fragmentShader = s.fragmentShader
          .replace("uniform vec4 uHole;", "uniform vec4 uHole; varying float vLit;")
          .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal *= faceDirection;")
          .replace("#include <aomap_fragment>", "reflectedLight.directDiffuse *= vLit; reflectedLight.directSpecular *= 0.;");
      },
    });
  };
  const mat = foliage();
  const plants = (near, q, walls) => {
    const r = rng(Math.round(q.pad * 100)),
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      T = new THREE.Vector3(),
      E = new THREE.Euler(),
      Y = q.yard,
      cs = Math.cos(q.turn),
      sn = Math.sin(q.turn),
      col = new THREE.Color(),
      wide = Math.max(0, Math.hypot(Y.x, Y.y) - 12); // a bigger building needs its brush spread farther
    const clear = (x, z) => {
      const dx = x - q.foot.x,
        dz = z - q.foot.z,
        u = Math.abs(dx * cs - dz * sn - Y.z) - Y.x,
        v = Math.abs(dx * sn + dz * cs) - Y.y;
      return Math.hypot(Math.max(u, 0), Math.max(v, 0));
    };
    const onSteps = (x, z) => {
      if (!q.walk) return false;
      const dx = x - q.foot.x,
        dz = z - q.foot.z,
        u = dx * cs - dz * sn - Y.z,
        v = dx * sn + dz * cs,
        [out, along] = [
          [u - Y.x, v],
          [v - Y.y, u],
          [-u - Y.x, v],
          [-v - Y.y, u],
        ][q.walk.s.k];
      return Math.abs(along) < 2.6 && out > 0 && out < q.walk.far + 1;
    };
    const sow = (gs, count, reach, keep, size, from = 0) =>
      gs.forEach((g) => {
        const own = new THREE.BufferGeometry(), // the shape is shared; the hours of sun belong to this place
          m = new THREE.InstancedMesh(own, mat, Math.ceil(count / gs.length)),
          hours = new Float32Array(m.count * 2);
        for (const [n, a] of Object.entries(g.attributes)) own.setAttribute(n, a);
        own.setIndex(g.index);
        own.setAttribute("aSun", new THREE.InstancedBufferAttribute(hours, 2));
        let k = 0;
        for (let t = 0; t < count * 6 && k < m.count; t++) {
          const a = r() * 6.283,
            d = (from && from + wide) + (reach + wide - (from && from + wide)) * Math.pow(r(), 0.62),
            x = q.foot.x + Math.cos(a) * d,
            z = q.foot.z + Math.sin(a) * d;
          if (clear(x, z) < (walls ? 3.6 : 2.6) || onSteps(x, z)) continue;
          const y = q.ground(x, z);
          if (y < 0.3) continue;
          const sl = Math.hypot(q.ground(x + 1, z) - y, q.ground(x, z + 1) - y),
            rk = q.rock(x, z);
          if (r() > keep(rk, sl, x, z)) continue;
          const [s, sy, sink] = size(rk);
          E.set((r() - 0.5) * 0.25, r() * 6.283, (r() - 0.5) * 0.25);
          m.setMatrixAt(k, M.compose(T.set(x, y - sink * s, z), Q.setFromEuler(E), new THREE.Vector3(s, sy, s)));
          hours.set(q.sunny(x, z), 2 * k);
          const v = 0.82 + r() * 0.36;
          m.setColorAt(k++, col.setRGB(v, v * (0.97 + r() * 0.06), v * (0.94 + r() * 0.1)));
        }
        m.count = k;
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        near.add(m);
      });
    const patchy = (x, z, l) =>
      0.5 + 0.5 * Math.sin(x / l + 1.7 * Math.sin((z / l) * 0.8)) * Math.cos((z / l) * 1.1 + Math.sin((x / l) * 0.6));
    sow(
      kinds.brush,
      3300,
      85,
      (k, s, x, z) => (1 - k) * (1 - Math.min(1, s)) * (0.15 + 0.85 * patchy(x, z, 17)),
      () => {
        const s = 0.6 + r() * 0.75;
        return [s, s * (0.8 + r() * 0.4), 0.03];
      },
    );
    sow(
      kinds.bush,
      9500,
      290,
      (k, s, x, z) => (1 - k) * (1 - Math.min(1, s)) * (0.15 + 0.85 * patchy(x, z, 17)),
      () => {
        const s = 0.6 + r() * 0.75;
        return [s, s * (0.8 + r() * 0.4), 0.03];
      },
      78,
    );
    sow(
      kinds.tuft,
      9000,
      95,
      (k, s) => (1 - k * 0.8) * (1 - Math.min(1, s * 0.8)),
      () => {
        const s = 0.7 + r() * 0.8;
        return [s, s, 0.02];
      },
    );
    sow(
      kinds.stone,
      2100,
      230,
      (k, s) => 0.06 + 0.94 * Math.min(1, k * 1.2),
      (k) => {
        const s = 0.1 + Math.pow(r(), 3.2) * (0.5 + 1.3 * k);
        return [s, s * (0.7 + r() * 0.5), 0.28];
      },
    );
  };
  plants.leaf = foliage(true);
  return plants;
}
