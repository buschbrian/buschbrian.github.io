// Day 8, Utopia: If the lake came back. Great Salt Lake at any level, flooded the way the posted map was flooded
// (src/explore_prep_day08.py): each 40 m cell knows the first half-foot step of South Arm level that wets it and the
// arm or bay it joins, so the water here follows walls, causeways and diked ponds, not just a contour. A finer terrain
// patch (200 m vertices, 40 m shading) replaces the West's 2 km mesh over the basin.

import { unpack } from '/projects/lake-bonneville/model.js';
import { halves } from '/projects/lake-bonneville/grids.js';

const FT = 0.3048;

// The elevation grid is stored as in the Lake Bonneville map: 5 cm steps up to 16 m above the datum, where a lake
// could stand, and half meters above that.
function elevations(buffer, w, h) {
  const codes = unpack(new Uint8Array(buffer), w, h), out = new Float32Array(codes.length);
  for (let i = 0; i < out.length; i++) out[i] = codes[i] < 320 ? codes[i] * 0.05 : 16 + (codes[i] - 320) * 0.5;
  return halves(out);
}

// The recap terrain's Albers (GRS80), forward, for the labels: Snyder, Map Projections (1987), eqs. 14-12 to 14-15.
function albers(proj) {
  const P = Object.fromEntries(proj.split(' ').filter((s) => s.includes('=')).map((s) => s.replace('+', '').split('=')));
  const a = 6378137, f = 1 / 298.257222101, e2 = 2 * f - f * f, e = Math.sqrt(e2), r = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const q = (p) => { const s = Math.sin(p); return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); };
  const p1 = +P.lat_1 * r, p2 = +P.lat_2 * r, p0 = +P.lat_0 * r, l0 = +P.lon_0 * r;
  const n = (m(p1) ** 2 - m(p2) ** 2) / (q(p2) - q(p1)), C = m(p1) ** 2 + n * q(p1);
  const rho0 = a * Math.sqrt(C - n * q(p0)) / n;
  return (lon, lat) => {
    const rho = a * Math.sqrt(C - n * q(lat * r)) / n, th = n * (lon * r - l0);
    return [rho * Math.sin(th) / 1000, (rho0 - rho * Math.cos(th)) / 1000];
  };
}

// name, lat, lon, kind (water names are set apart, as on the card), priority when labels would collide (lower wins)
const PLACES = [   // GNIS (DomesticNames_UT) except where marked
  ['North Arm', 41.45, -112.75, 'water', 0], ['South Arm', 41.03, -112.42, 'water', 0],   // placed as on the card
  ['Antelope Island', 40.958, -112.207, 'land', 1], ['Stansbury Island', 40.8383, -112.503, 'land', 1],
  ['Fremont Island', 41.1727, -112.3563, 'land', 2], ['Gunnison Island', 41.3388, -112.8586, 'land', 2],
  ['Carrington Island', 41.0063, -112.5705, 'land', 2], ['Promontory Point', 41.2049, -112.4294, 'land', 3],
  ['Farmington Bay', 40.9166, -112.1008, 'water', 1], ['Bear River Bay', 41.3577, -112.3544, 'water', 1],
  ['Bridger Bay', 41.0505, -112.2597, 'water', 3],
  ['Spiral Jetty', 41.4377, -112.6689, 'land', 3],   // approximate, from the jetty's published position
  ['Saltair', 40.7668, -112.2061, 'land', 3],        // approximate: the Saltair pavilion
];

// Asked for as soon as the page opens on this day, before the shared terrain is ready.
export const files = ["assets/explore/day08.json", "assets/explore/day08-dem.bin", "assets/explore/day08-flood.bin", "assets/explore/day08-mesh.bin"];

export default async function build(ctx) {
  const { THREE, EX, makeWorld, surf, HV, realGeo, viewOf, json, $, fmt, reliefTex, terrain, days } = ctx;
  const M = await json(XB + 'assets/explore/day08.json');
  const bin = (name) => ctx.buffer(`assets/explore/day08-${name}.bin`);
  const [demBuf, floodBuf, meshBuf] = await Promise.all([bin('dem'), bin('flood'), bin('mesh')]);
  const G = M.grid, W = G.w * G.res, H = G.h * G.res;
  const X0 = G.x0, Y0 = G.y0;                       // south-west corner, km in the terrain Albers

  // ---- textures: elevation (half float, metres NAVD 88 less M.demDatum) and the flood's first step and region ----
  if (M.demDatum === undefined || M.mesh.x0 === undefined) throw new Error('day08 assets predate the registration fix; rerun src/explore_prep_day08.py');
  const DATUM = M.demDatum;
  const demTex = new THREE.DataTexture(elevations(demBuf, G.w, G.h), G.w, G.h, THREE.RedFormat, THREE.HalfFloatType);
  demTex.magFilter = demTex.minFilter = THREE.LinearFilter; demTex.needsUpdate = true;
  const f3 = new Uint8Array(floodBuf), rg = new Uint8Array(G.w * G.h * 2);
  for (let i = 0, n = G.w * G.h; i < n; i++) { rg[2 * i] = f3[3 * i]; rg[2 * i + 1] = f3[3 * i + 1] | (f3[3 * i + 2] << 4); }
  const floodTex = new THREE.DataTexture(rg, G.w, G.h, THREE.RGFormat, THREE.UnsignedByteType);
  floodTex.magFilter = floodTex.minFilter = THREE.NearestFilter; floodTex.needsUpdate = true;

  // ---- the West mesh, lowered under the patch so the two never fight ----
  const geo = realGeo.clone();
  geo.userData.hv = HV;
  const pos = geo.attributes.position, inset = 1.0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = -pos.getZ(i);
    if (x > X0 + inset && x < X0 + W - inset && y > Y0 + inset && y < Y0 + H - inset) pos.setY(i, pos.getY(i) - 0.8);
  }
  const world = makeWorld({ id: 8, sky: 'day', tint: [1.12, 1.12, 1.18], sat: 0.4, fog: 0.0012, geo });

  // ---- the patch: 200 m vertices, blended into the West mesh over its outer 4 km ----
  const mw = M.mesh.w, mh = M.mesh.h, step = M.mesh.spacing, mesh = new Float32Array(meshBuf);
  const pg = new THREE.PlaneGeometry(1, 1, mw - 1, mh - 1);
  const pp = pg.attributes.position;
  const vy = new Float32Array(mw * mh);                          // the placed heights (km), rows south first, for picking
  const vx0 = M.mesh.x0, vy0 = M.mesh.y0;                        // the vertex grid's south-west vertex, as exported
  for (let iy = 0; iy < mh; iy++) for (let ix = 0; ix < mw; ix++) {
    const k = iy * mw + ix, row = mh - 1 - iy;                 // PlaneGeometry's first row is the north edge
    const x = vx0 + ix * step, y = vy0 + row * step;
    const edge = Math.min(x - X0, X0 + W - x, y - Y0, Y0 + H - y);
    const t = Math.min(1, Math.max(0, edge / 4)), s = t * t * (3 - 2 * t);
    const h = mesh[row * mw + ix] / 1000 * EX;
    vy[row * mw + ix] = s * h + (1 - s) * surf(HV, x, -y);
    pp.setXYZ(k, x, vy[row * mw + ix], -y);
  }
  // Height of the patch at (x, y) km, bilinear on the vertex grid (the mesh's own triangles differ by metres at most)
  const patchY = (x, y) => {
    const fx = (x - vx0) / step, fy = (y - vy0) / step;
    const ix = Math.max(0, Math.min(mw - 2, Math.floor(fx))), iy = Math.max(0, Math.min(mh - 2, Math.floor(fy)));
    const tx = Math.min(1, Math.max(0, fx - ix)), ty = Math.min(1, Math.max(0, fy - iy));
    const a = vy[iy * mw + ix], b = vy[iy * mw + ix + 1], c = vy[(iy + 1) * mw + ix], d = vy[(iy + 1) * mw + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
  pg.computeBoundingSphere();
  const fogU = THREE.UniformsLib.fog;
  const t0 = terrain.te.map((v) => v / 1000);
  const common = {
    dem: { value: demTex }, flood: { value: floodTex }, grid: { value: new THREE.Vector4(X0, Y0, W, H) },
    texel: { value: new THREE.Vector2(1 / G.w, 1 / G.h) }, res: { value: G.res * 1000 },
    S: { value: M.gauge.today.south }, todayS: { value: M.gauge.today.south },
    base: { value: M.steps[0] }, stepFt: { value: M.steps[1] - M.steps[0] },
    gap: { value: M.gap }, offN: { value: M.offsets.north }, offS: { value: M.offsets.south },
    healthyTop: { value: M.healthy[1] }, wash: { value: 1 }, time: { value: 0 },
  };
  const SHARED = `
    uniform sampler2D dem, flood; uniform vec4 grid; uniform vec2 texel; uniform float res;
    uniform float S, todayS, base, stepFt, gap, offN, offS, healthyTop, wash, time;
    varying vec3 vW;
    vec2 uvAt(vec3 w) { return vec2((w.x - grid.x) / grid.z, (-w.z - grid.y) / grid.w); }
    float elev(vec2 uv) { return texture2D(dem, uv).r + ${DATUM.toFixed(1)}; }   // metres NAVD 88
    // first wet step (255 never), region (1 north, 2 south, 3 Farmington, 4 Bear River), in the lake model
    vec3 cellOf(vec2 uv) { vec2 t = floor(texture2D(flood, uv).rg * 255.0 + 0.5); return vec3(t.x, mod(t.y, 16.0), floor(t.y / 16.0)); }
    float levelFt(float southFt, float reg) { return reg == 1.0 ? southFt - gap + offN : southFt + offS; }  // NAVD 88 ft
    // The shoreline moves in the prep's half-foot steps: a cell is water when its packed first step is at or below the
    // step that the South Arm level has reached. Bed elevation never decides membership; it only shades depth.
    float stepOf(float southFt) { return floor((southFt - base) / stepFt + 1e-3); }
    float wetCell(vec2 uv, float southFt) { float f = cellOf(uv).x; return (f < ${M.steps.length}.0 && f <= stepOf(southFt)) ? 1.0 : 0.0; }
    // membership spread bilinearly between the four nearest cell centres, for an antialiased edge on the cell grid
    float wetCov(vec2 uv, float southFt) {
      vec2 p = uv / texel - 0.5, i = floor(p), f = p - i;
      float a = wetCell((i + vec2(0.5, 0.5)) * texel, southFt), b = wetCell((i + vec2(1.5, 0.5)) * texel, southFt);
      float c = wetCell((i + vec2(0.5, 1.5)) * texel, southFt), d = wetCell((i + vec2(1.5, 1.5)) * texel, southFt);
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    // The flood decides which cells are wet. Inside them and one cell beyond, the drawn shore follows the ground at the
    // same half-foot step, so it is not a staircase of 40 m cells.
    float nearWet(vec2 uv, float southFt) {
      return max(wetCell(uv, southFt), max(max(wetCell(uv + vec2(texel.x, 0.0), southFt), wetCell(uv - vec2(texel.x, 0.0), southFt)),
        max(wetCell(uv + vec2(0.0, texel.y), southFt), wetCell(uv - vec2(0.0, texel.y), southFt))));
    }
    float bedDepth(vec2 uv, float southFt, float reg) { return levelFt(southFt, reg) * ${FT} - elev(uv); }`;
  const patchMat = new THREE.ShaderMaterial({
    fog: true, uniforms: THREE.UniformsUtils.merge([fogU, { relief: { value: null }, terr: { value: new THREE.Vector4(t0[0], t0[1], t0[2] - t0[0], t0[3] - t0[1]) } }]),
    vertexShader: `#include <fog_pars_vertex>
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      uniform sampler2D relief; uniform vec4 terr;
      ${SHARED}
      void main() {
        vec2 uv = uvAt(vW);
        vec3 c = texture2D(relief, vec2((vW.x - terr.x) / terr.z, (-vW.z - terr.y) / terr.w)).rgb;
        c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.4) * vec3(1.12, 1.12, 1.18);
        // fine relief from the 40 m model, as a ratio over flat ground, so it sharpens the West's 500 m relief
        float ex = elev(uv + vec2(texel.x, 0.0)) - elev(uv - vec2(texel.x, 0.0));
        float ey = elev(uv + vec2(0.0, texel.y)) - elev(uv - vec2(0.0, texel.y));
        // faded out once a pixel spans several 40 m texels, so distant relief doesn't sparkle (the texture has no mips),
        // and over the patch's outer 6 km, so it meets the West's own shading without a seam
        float detail = 1.0 - smoothstep(1.5, 5.0, length(fwidth(uv) / texel));
        float rim = min(min(uv.x, 1.0 - uv.x) * grid.z, min(uv.y, 1.0 - uv.y) * grid.w);
        detail *= smoothstep(0.0, 6.0, rim);
        vec3 n = normalize(mix(vec3(0.0, 0.0, 1.0), normalize(vec3(-ex * 3.0, -ey * 3.0, 2.0 * res)), detail));
        // a low warm sun from the west-southwest (the reel's 245 degrees) and a cool sky fill, as a ratio over flat ground
        vec3 Ls = normalize(vec3(-0.862, -0.402, 0.42));
        vec3 sun = vec3(1.0, 0.84, 0.64) * 1.7, sky = vec3(0.60, 0.69, 0.86);
        vec3 lit = sky * (0.55 + 0.45 * n.z) + sun * max(dot(n, Ls), 0.0);
        vec3 flat_ = sky + sun * Ls.z;
        c *= clamp(lit / flat_, 0.3, 1.6);
        // the ground the Strike Team's healthy range would cover, up to 4,205 ft: a pale wash, as on the card
        if (wash > 0.5 && wetCell(uv, healthyTop) > 0.5) c = mix(c, vec3(0.74, 0.85, 0.97), 0.42);
        // wet sand: dry ground at the waterline, and ground the next foot of rise would cover
        float under = step(0.5, wetCov(uv, S));
        vec2 o2 = texel * 2.0;
        float edge = max(max(wetCell(uv + vec2(o2.x, 0.0), S), wetCell(uv - vec2(o2.x, 0.0), S)),
                         max(wetCell(uv + vec2(0.0, o2.y), S), wetCell(uv - vec2(0.0, o2.y), S)));
        float sand = (1.0 - under) * max(edge, wetCell(uv, S + 1.0) * 0.6);
        c = mix(c, c * vec3(0.70, 0.73, 0.78), sand * 0.55);
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
    // drawn over the West mesh where the two meet in the patch's outer kilometre
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  Object.assign(patchMat.uniforms, common);
  patchMat.uniforms.relief.value = reliefTex;
  world.scene.add(new THREE.Mesh(pg, patchMat));

  // ---- the water: a flat sheet at the South Arm's level, cut to the flood ----
  const waterGeo = new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2).translate(X0 + W / 2, 0, -(Y0 + H / 2));
  const waterMat = new THREE.ShaderMaterial({
    fog: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    uniforms: THREE.UniformsUtils.merge([fogU]),
    vertexShader: `#include <fog_pars_vertex>
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      ${SHARED}
      float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 uv = uvAt(vW);
        // membership from the flood step, antialiased across the cell grid (areas and volumes come from the prep)
        float cov = wetCov(uv, S);
        float aa = clamp(fwidth(cov), 0.05, 0.5);
        float edgeA = smoothstep(0.5 - aa, 0.5 + aa, cov);
        float top = levelFt(base + stepOf(S) * stepFt, cellOf(uv).y == 1.0 ? 1.0 : 2.0) * 0.3048 - elev(uv);
        float slope = max(fwidth(top), 0.02);
        // Walls and dikes hold water back where the ground alone would not, so a dry cell needs a wet neighbor.
        edgeA = max(edgeA * smoothstep(-0.35, -0.05, top), nearWet(uv, S) * smoothstep(-0.5, 0.5, top / slope));
        if (edgeA < 0.01) discard;
        vec3 c0 = cellOf(uv);
        float d = max(bedDepth(uv, S, c0.y), 0.0);           // depth for shading only
        bool before = wetCell(uv, todayS) > 0.5;
        // each water keeps the card's hue, from a light shallow tint to a deep one as the bed falls away
        vec3 sh, dp;
        if (!before) { sh = vec3(0.36, 0.74, 0.86); dp = vec3(0.04, 0.30, 0.62); }          // water back
        else if (c0.y == 1.0) { sh = vec3(0.74, 0.56, 0.72); dp = vec3(0.34, 0.16, 0.38); } // North Arm
        else { sh = vec3(0.46, 0.68, 0.72); dp = vec3(0.07, 0.24, 0.40); }                  // South Arm and bays
        float k = 1.0 - exp(-d / 3.0);
        vec3 col = mix(sh, dp, k);
        // the lake bed shows through as faint relief, so drowned bars and shelves can be read
        float bx = elev(uv + vec2(texel.x * 2.0, 0.0)) - elev(uv - vec2(texel.x * 2.0, 0.0));
        float by = elev(uv + vec2(0.0, texel.y * 2.0)) - elev(uv - vec2(0.0, texel.y * 2.0));
        col *= 1.0 + clamp((bx + by * 0.5) * 0.22, -0.16, 0.16);
        // gentle wind ripples, a slope field from two drifting octaves, calmed once a pixel outgrows them
        float pxKm = length(fwidth(vW.xz));
        float calm = 1.0 - smoothstep(0.02, 0.2, pxKm);
        #define WAVE(q) (vnoise((q) * 5.0 + vec2(time * 0.35, -time * 0.25)) * 0.6 + vnoise((q) * 13.0 - vec2(time * 0.5, time * 0.2)) * 0.4)
        float e = 0.02, h0 = WAVE(vW.xz), hx = WAVE(vW.xz + vec2(e, 0.0)), hz = WAVE(vW.xz + vec2(0.0, e));
        float amp = 0.010 * calm;
        vec3 n = normalize(vec3(-(hx - h0) / e * amp, 1.0, -(hz - h0) / e * amp));
        // the day sky, reflected more at grazing angles (Schlick)
        vec3 v = normalize(cameraPosition - vW);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        float up = clamp(reflect(-v, n).y, 0.0, 1.0);
        vec3 skyc = mix(vec3(0.69, 0.76, 0.82), mix(vec3(0.27, 0.44, 0.66), vec3(0.08, 0.20, 0.44), smoothstep(0.4, 1.0, up)), smoothstep(0.0, 0.35, up));
        col = mix(col, skyc, fres * 0.8);
        // the low warm sun's glint, broadened and dimmed with distance
        vec3 Ls = normalize(vec3(-0.82, 0.42, 0.38));
        float sp = mix(90.0, 18.0, smoothstep(0.02, 0.3, pxKm));
        col += vec3(1.0, 0.84, 0.62) * pow(max(dot(reflect(-Ls, n), v), 0.0), sp) * mix(0.25, 0.9, calm);
        // a soft lace of foam where the water meets dry ground
        float shore = 0.0;
        for (int j = 0; j < 4; j++) {
          vec2 o = j == 0 ? vec2(texel.x, 0.0) : j == 1 ? vec2(-texel.x, 0.0) : j == 2 ? vec2(0.0, texel.y) : vec2(0.0, -texel.y);
          shore += (1.0 - wetCell(uv + o * 1.5, S)) * 0.25;
        }
        float lace = shore * (0.55 + 0.45 * smoothstep(0.35, 0.75, h0)) * mix(0.6, 1.0, calm);
        col = mix(col, vec3(0.93, 0.95, 0.97), clamp(lace, 0.0, 1.0) * 0.7);
        // shallows let the bed show through; deep water is nearly opaque
        gl_FragColor = vec4(col, mix(0.78, 0.96, k) * edgeA);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  Object.assign(waterMat.uniforms, common);
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.renderOrder = 2;
  world.scene.add(water);
  const sheetY = (s) => (s + M.offsets.south) * FT / 1000 * EX + 0.012;   // a hair above the bed, so coarse vertices can't poke through

  // ---- labels ----
  const fwd = albers(terrain.proj);
  const chk = days.map((d) => { const [x, y] = fwd(d.lon, d.lat); return Math.hypot(x - d.x, y - d.y); });
  if (Math.max(...chk) > 0.05) console.warn('day 8: label projection off by', Math.max(...chk).toFixed(3), 'km');
  // Labels are this day's own HTML, in the panel's typeface with a soft halo, moved by transform and thinned each frame
  // so none overlap (the more important label wins). Water names are spaced italic capitals, as on the card. Canvas
  // sprites were tried first; with the variable Bahnschrift they sometimes drew glyphs with holes.
  world.labels = [];
  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
  const halo = '0 0 2px rgba(250,251,252,.95), 0 0 4px rgba(250,251,252,.9), 0 0 8px rgba(250,251,252,.6)';
  const tags = PLACES.map(([text, lat, lon, kind, prio]) => {
    const [x, y] = fwd(lon, lat);
    const water = kind === 'water';
    const el = document.createElement('div');
    el.textContent = water ? text.toUpperCase() : text;
    el.style.cssText = 'position:absolute;left:0;top:0;white-space:nowrap;will-change:transform;font-family:Bahn,"Segoe UI",sans-serif;' +
      (water ? 'font-style:italic;font-weight:600;font-size:12px;letter-spacing:.2em;color:#1f4f86;'
             : 'font-weight:600;font-size:13px;color:#1c2430;') + `text-shadow:${halo};display:none`;
    layer.appendChild(el);
    return { el, prio, water, p: new THREE.Vector3(x, patchY(x, y) + (water ? 0.3 : 0.6), -y), w: 0, h: 0, shown: false, tx: '' };
  }).sort((a, b) => a.prio - b.prio);
  const _v = new THREE.Vector3(), boxes = [];
  world.beforeRender = (camera) => {
    // only the visitor's own view of this day, not this day drawn through a portal from elsewhere
    const mine = !!$('d08-level') && ctx.controls && camera === ctx.controls.object;
    if (!mine) { if (layer.isConnected) layer.remove(); return; }
    if (!layer.isConnected) {
      ($('labels') || document.body).appendChild(layer);
      for (const t of tags) { t.el.style.display = 'block'; t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; t.el.style.display = 'none'; t.shown = false; t.tx = ''; }
    }
    boxes.length = 0;
    for (const t of tags) {
      if (!t.w) { t.el.style.display = 'block'; t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; t.el.style.display = t.shown ? 'block' : 'none'; }   // the page was hidden when this layer was attached
      _v.copy(t.p).project(camera);
      let show = !(_v.z > 1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05), x0 = 0, y0 = 0;
      if (show) {
        const cx = (_v.x + 1) / 2 * innerWidth, cy = (1 - _v.y) / 2 * innerHeight;
        x0 = cx - t.w / 2; y0 = t.water ? cy - t.h / 2 : cy - t.h - 2;
        const x1 = x0 + t.w, y1 = y0 + t.h;
        show = !boxes.some((b) => x0 < b[2] + 6 && x1 > b[0] - 6 && y0 < b[3] + 2 && y1 > b[1] - 2);
        if (show) boxes.push([x0, y0, x1, y1]);
      }
      if (show !== t.shown) { t.el.style.display = show ? 'block' : 'none'; t.shown = show; }
      if (show) { const tx = `translate3d(${x0.toFixed(1)}px,${y0.toFixed(1)}px,0)`; if (tx !== t.tx) { t.el.style.transform = tx; t.tx = tx; } }
    }
  };

  // ---- the level, its numbers and the gauge record ----
  const st = M.stats, base = M.steps[0], dS = M.steps[1] - M.steps[0];
  const statAt = (s) => {
    const f = Math.min(st.length - 1, Math.max(0, (s - base) / dS)), i = Math.min(st.length - 2, Math.floor(f)), t = f - i;
    return { area: st[i].area_km2 + (st[i + 1].area_km2 - st[i].area_km2) * t, vol: st[i].volume_km3 + (st[i + 1].volume_km3 - st[i].volume_km3) * t };
  };
  const now = statAt(M.gauge.today.south);
  const mon = (iso) => new Date(iso + 'T12:00:00').toLocaleString('en-US', { month: 'short', year: 'numeric' });
  const rec = M.gauge.south.map(([m, v]) => ({ t: +m.slice(0, 4) + (+m.slice(5, 7) - 0.5) / 12, m, v, label: `${mon(m + '-15')}, monthly mean` }));
  const lo = Math.floor(Math.min(...rec.map((r) => r.v))) - 1, hi = Math.ceil(Math.max(...rec.map((r) => r.v))) + 1;
  const range = [M.steps[0], M.steps.at(-1)];
  let inlet = null, arrivedFromStream = false;
  const inletMarker = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), new THREE.MeshBasicMaterial({ color: "#fdd78a" }));
  inletMarker.visible = false;
  world.scene.add(inletMarker);
  let S = M.gauge.today.south, when = 'Nov 3, 2026 (provisional)', playing = -1;

  function setLevel(s, label) {
    S = Math.min(range[1], Math.max(range[0], s));
    when = label;
    for (const m of [patchMat, waterMat]) m.uniforms.S.value = S;
    water.position.y = sheetY(S);
    if (inlet) inletMarker.position.y = Math.max(patchY(inlet.x, inlet.y), water.position.y) + 0.35;
    world.pickRev = (world.pickRev ?? 0) + 1;              // the hover readout depends on the level
    readout();
  }
  const stepAt = (s) => M.steps[Math.max(0, Math.min(M.steps.length - 1, Math.floor((s - base) / dS + 1e-3)))];   // as the shader's stepOf
  function readout() {
    const a = statAt(S), dA = a.area - now.area, dV = a.vol - now.vol;
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('d08-level', `${S.toFixed(1)} ft`);
    set('d08-when', when);
    const sh = stepAt(S);
    set('d08-step', Math.abs(sh - S) < 0.05 ? `Shoreline at the ${sh.toFixed(1)} ft step` :
      `Shoreline held at the ${sh.toFixed(1)} ft step. It moves in half-foot steps.`);
    set('d08-area', `${fmt(Math.round(a.area / 2.589988))} sq mi`);
    set('d08-area-km', `${fmt(Math.round(a.area))} km²`);
    set('d08-vol', `${(a.vol / 1233.48183754752e-9 / 1e6).toFixed(1)} million acre-ft`);
    set('d08-vol-km', `${a.vol.toFixed(1)} km³`);
    const sgn = (v) => (v >= 0 ? '+' : '−') + fmt(Math.abs(Math.round(v)));
    set('d08-delta', Math.abs(S - M.gauge.today.south) < 0.05 ? 'Today’s lake' :
      `${sgn(dA / 2.589988)} sq mi, ${dV >= 0 ? '+' : '−'}${Math.abs(dV / 1233.48183754752e-9 / 1e6).toFixed(1)} million acre-ft vs. today`);
    const sl = $('d08-slider'); if (sl && document.activeElement !== sl) sl.value = S;
    drawChart();
  }
  // The record never changes: drawn once offscreen, then each update blits it and adds the level line and the dot.
  const CW = 300, CH = 74;
  const cX = (t) => 4 + (t - 1847) / (2027 - 1847) * (CW - 8), cY = (v) => CH - 12 - (v - lo) / (hi - lo) * (CH - 18);
  let chartBase = null;
  function baseChart() {
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(120,170,230,0.22)'; g.fillRect(0, cY(M.healthy[1]), CW, cY(M.healthy[0]) - cY(M.healthy[1]));
    g.strokeStyle = 'rgba(244,239,230,0.8)'; g.lineWidth = 1; g.beginPath();
    rec.forEach((r, i) => (i ? g.lineTo(cX(r.t), cY(r.v)) : g.moveTo(cX(r.t), cY(r.v)))); g.stroke();
    g.fillStyle = 'rgba(244,239,230,0.6)'; g.font = '10px Bahn, sans-serif';
    for (const y of [1850, 1900, 1950, 2000]) g.fillText(String(y), cX(y) - 10, CH - 1);
    return c;
  }
  function drawChart() {
    const c = $('d08-chart'); if (!c) return;
    chartBase ??= baseChart();
    const g = c.getContext('2d');
    g.clearRect(0, 0, CW, CH);
    g.drawImage(chartBase, 0, 0);
    g.strokeStyle = '#ffc79a'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, cY(S)); g.lineTo(CW, cY(S)); g.stroke();
    if (playing >= 0) {   // the marker rides the same interpolated month as the lake
      const i = Math.min(rec.length - 2, Math.floor(playing)), f = playing - i, a = rec[i], b = rec[i + 1];
      g.fillStyle = '#ffc79a'; g.beginPath(); g.arc(cX(a.t + (b.t - a.t) * f), cY(a.v + (b.v - a.v) * f), 3, 0, 7); g.fill();
    }
  }

  const lowD = M.gauge.low[0], highD = M.gauge.high[0];
  const PRESETS = [
    ['Record low', M.gauge.low[1], `${mon(lowD)}, record low`],
    ['Today', M.gauge.today.south, 'Nov 3, 2026 (provisional)'],
    ['4,198 ft', 4198.0, 'Low end of healthy range'],
    ['4,205 ft', 4205.0, 'Top of healthy range'],
    ['Record high', M.gauge.high[1], `${mon(highD)}, record high`],
  ];
  // On a wide window the panel covers the right side, so the camera looks to the right of the lake.
  const aside = innerWidth > 900 ? 17 : 0;
  world.view = viewOf(new THREE.Vector3(-44 + aside, surf(HV, -44, -118), -118), 172, 0.86);
  world.dof = false;   // blur hides the shoreline, which is the subject
  world.minDist = 2; world.maxDist = 1500;
  // Play: the level follows the monthly record, interpolated between months, while the camera eases over two seconds
  // onto the whole lake and then drifts slowly round it; any drag or zoom hands the camera back.
  const ease = (u) => u * u * (3 - 2 * u);
  const lakeLook = world.view.look.clone();
  let cam0 = null, follow = false;
  const sph = new THREE.Spherical(), _o = new THREE.Vector3(), _t = new THREE.Vector3();
  function startPlay() {
    playing = 0;
    const c = ctx.controls;
    if (c && !ctx.reducedMotion.matches) {
      if (!c.__d08) { c.addEventListener('start', () => { follow = false; }); c.__d08 = true; }
      cam0 = { target: c.target.clone(), sph: new THREE.Spherical().setFromVector3(_o.copy(c.object.position).sub(c.target)) };
      follow = true;
    }
    const b = $('d08-play'); if (b) b.textContent = 'Stop';
  }
  function stopPlay() {
    playing = -1; follow = false;
    const b = $('d08-play'); if (b) b.textContent = 'Play 1847–2026';
  }
  function driveCamera() {
    const c = ctx.controls; if (!c || !cam0) return;
    const u = ease(Math.min(1, playing / 120)), p = ease(Math.min(1, playing / (rec.length - 1)));
    _t.copy(cam0.target).lerp(lakeLook, u);
    sph.radius = cam0.sph.radius + (175 - cam0.sph.radius) * u;
    sph.phi = cam0.sph.phi + (0.82 - cam0.sph.phi) * u;
    sph.theta = cam0.sph.theta + 0.45 * p;
    c.target.copy(_t);
    c.object.position.copy(_t).add(_o.setFromSpherical(sph));
  }
  world.update = (dt) => {
    waterMat.uniforms.time.value += dt;
    if (playing >= 0) {
      playing += dt * 60;                                     // 60 months a second: 1847 to 2026 in about 36 s
      if (playing >= rec.length - 1) { stopPlay(); setLevel(M.gauge.today.south, 'Nov 3, 2026 (provisional)'); return; }
      const i = Math.floor(playing), f = playing - i, a = rec[i], b = rec[i + 1];
      setLevel(a.v + (b.v - a.v) * f, a.label);
      if (follow) driveCamera();
    }
  };
  world.stop = () => { stopPlay(); };
  world.enter = () => { setLevel(S, when); };
  world.leave = () => {
    inlet = null;
    arrivedFromStream = false;
    inletMarker.visible = false;
  };
  world.arriveFromStream = (point) => {
    arrivedFromStream = true;
    if (point) {
      const col = Math.floor((point.x - X0) / G.res), row = Math.floor((point.y - Y0) / G.res);
      const radius = Math.ceil(1 / G.res), limit = M.steps.indexOf(4205);
      let distance = 1;
      // Match a recorded outlet to the flood grid within one kilometer.
      for (let j = Math.max(0, row - radius); j <= Math.min(G.h - 1, row + radius); j++) {
        for (let i = Math.max(0, col - radius); i <= Math.min(G.w - 1, col + radius); i++) {
          const k = 3 * (j * G.w + i);
          const d = Math.hypot(X0 + (i + 0.5) * G.res - point.x, Y0 + (j + 0.5) * G.res - point.y);
          if (d > distance || !f3[k + 2] || f3[k] > limit || !f3[k + 1]) continue;
          inlet = point;
          distance = d;
        }
      }
    }
    setLevel(M.gauge.today.south, PRESETS[1][2]);
    if (!inlet) return world.view;
    inletMarker.position.x = inlet.x;
    inletMarker.position.z = -inlet.y;
    inletMarker.visible = true;
    return viewOf(inletMarker.position, 30, 0.96);
  };
  world.panel = () => `<h4>Great Salt Lake, South Arm at Saltair</h4>
    ${arrivedFromStream ? `<p class="hint">${inlet
      ? `The gold marker shows where the stream network ends near the lake (${inlet.name}).`
      : "This trace drains toward Great Salt Lake. The network ends before a lake inlet can be matched."} Choose a lake level to see the shoreline move.</p>` : ""}
    <div class="row" style="justify-content:space-between"><span class="big" id="d08-level"></span><span id="d08-when" style="text-align:right;opacity:.8"></span></div>
    <div id="d08-step" style="font-size:12px;opacity:.75"></div>
    <input id="d08-slider" type="range" aria-label="South Arm lake level in feet" min="${range[0]}" max="${range[1]}" step="0.1" value="${S}">
    <div class="row" style="flex-wrap:wrap;gap:4px">${PRESETS.map(([t], i) => `<button data-p="${i}" style="padding:4px 7px">${t}</button>`).join('')}<button id="d08-play" style="padding:4px 7px">Play 1847–2026</button></div>
    <canvas id="d08-chart" width="300" height="74" style="width:300px;max-width:100%;height:74px;cursor:pointer;margin-top:4px"></canvas>
    <div class="row" style="justify-content:space-between"><span><b id="d08-area"></b><br><span id="d08-area-km" style="opacity:.7"></span></span><span style="text-align:right"><b id="d08-vol"></b><br><span id="d08-vol-km" style="opacity:.7"></span></span></div>
    <div id="d08-delta" style="color:#ffc79a"></div>
    <div style="font-size:11px;opacity:.65">Modeled area and volume from the 20 m flood, interpolated between half-foot steps.</div>
    <div class="row"><span class="sw" style="background:#af91b7"></span>North Arm today <span class="sw" style="background:#729cb5;margin-left:8px"></span>South Arm today</div>
    <div class="row"><span class="sw" style="background:#75b3d8"></span>Water back <span class="sw" style="background:#a4abb7;margin-left:8px"></span>Ground up to 4,205 ft
      <button id="d08-wash" style="padding:2px 6px;margin-left:auto">${common.wash.value ? 'Hide' : 'Show'}</button></div>
    <div class="hint">Levels are in NGVD 29 ft. The North Arm stays 0.3 ft below the South Arm (today’s gap), as on the card. Water floods each arm and bay at 20 m in half-foot steps. Causeways, rail, and dikes act as walls, and diked ponds stay dry. The shoreline shows the step at or below the chosen level. The posted 10 m map gives +474 sq mi and +5.7 million acre-ft at 4,198 ft. Terrain uses 3x vertical exaggeration. This view shows a shoreline at a stated level, not a forecast.</div>
    <div class="credit">USGS topobathymetric model and area–volume tables (Root, 2023); USGS gauges 10010000 and 10010100; © OpenStreetMap contributors (walls); Great Salt Lake Strike Team (healthy range).</div>`;
  world.bind = () => {
    $('d08-slider').oninput = (e) => { stopPlay(); setLevel(+e.target.value, 'Chosen level'); };
    document.querySelectorAll('#panel [data-p]').forEach((b) => { b.onclick = () => { stopPlay(); const p = PRESETS[+b.dataset.p]; setLevel(p[1], p[2]); }; });
    $('d08-play').onclick = () => { if (playing >= 0) stopPlay(); else startPlay(); };
    $('d08-play').textContent = playing >= 0 ? 'Stop' : 'Play 1847–2026';
    $('d08-wash').onclick = () => { common.wash.value = common.wash.value ? 0 : 1; $('d08-wash').textContent = common.wash.value ? 'Hide' : 'Show'; };
    $('d08-chart').onclick = (e) => {
      const r = e.target.getBoundingClientRect(), t = 1847 + (e.clientX - r.left - 4) / (r.width - 8) * (2027 - 1847);
      let k = rec.findIndex((q) => q.t >= t); if (k < 0) k = rec.length - 1;
      stopPlay(); setLevel(rec[k].v, rec[k].label);
    };
    readout();
  };
  // Picking: march the ray over the patch's height grid in steps that shrink as it nears the ground, then bisect
  // (no raycast against the patch's 640k triangles).
  const demU16 = demTex.image.data;
  function hitPatch(ray) {
    const o = ray.ray.origin, d = ray.ray.direction;
    // the ray's span over the patch's box (x, z) and below a ceiling well above the basin
    let t0 = 0, t1 = 1e5;
    for (const [oo, dd, lo2, hi2] of [[o.x, d.x, X0, X0 + W], [o.z, d.z, -(Y0 + H), -Y0], [o.y, d.y, -1, 20]]) {
      if (Math.abs(dd) < 1e-12) { if (oo < lo2 || oo > hi2) return null; continue; }
      let a = (lo2 - oo) / dd, b = (hi2 - oo) / dd; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (t0 > t1) return null;
    const above = (t) => o.y + d.y * t - patchY(o.x + d.x * t, -(o.z + d.z * t));
    let t = t0, prev = t;
    if (above(t) <= 0) return t;
    while (t < t1) {
      const gap = above(t);
      if (gap <= 0) break;
      prev = t; t += Math.max(0.05, gap * 0.45);
    }
    if (t >= t1 && above(Math.min(t, t1)) > 0) return null;
    let a = prev, b = Math.min(t, t1);
    for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (above(m) > 0) a = m; else b = m; }
    return b;
  }
  world.hitPatch = hitPatch;
  world.pick = (ray) => {
    const th = hitPatch(ray);
    if (th === null) return null;
    const o = ray.ray.origin, dr = ray.ray.direction;
    const x = o.x + dr.x * th, y = -(o.z + dr.z * th);
    const i = Math.floor((x - X0) / G.res), j = Math.floor((y - Y0) / G.res);
    if (i < 0 || j < 0 || i >= G.w || j >= G.h) return null;
    const k = j * G.w + i;
    if (!f3[3 * k + 2]) return null;
    const e = (THREE.DataUtils.fromHalfFloat(demU16[k]) + DATUM) / FT;      // ft NAVD 88, 40 m cell mean
    const first = f3[3 * k], reg = f3[3 * k + 1];
    const wetAt = first < M.steps.length ? M.steps[first] : null;
    const navd = (s, r) => (r === 1 ? s - M.gap + M.offsets.north : s + M.offsets.south);
    const wet = wetAt !== null && wetAt <= stepAt(S);                       // the shader's membership rule
    const deep = wet ? Math.max(0, navd(S, reg) - e) : null;
    return `Ground ${fmt(Math.round(e - (reg === 1 ? M.offsets.north : M.offsets.south)))} ft (NGVD 29, 40 m mean)<br>` +
      (wetAt === null ? 'Never floods in 4,186–4,212 ft' : `Joins the ${M.regions[reg]} lake at the ${wetAt.toFixed(1)} ft step` +
        (wet ? `<br>Under about ${deep.toFixed(1)} ft of water now` : ''));
  };
  setLevel(S, when);
  return world;
}
