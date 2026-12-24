// A printed sheet of paper that opens. scripts/map-challenge-explorer/fold_paper.mjs simulated the movement once; this
// plays it, so it can run backward, stop or follow a finger. The land printed on the sheet can rise from its panels while
// they are still folding.
// Two ideas come from Day 1 of Codevember 2026, "Fold": land that rises away from every crease, so that the panels still
// meet, from Adam Chernick (github.com/acher249/codevember-2026), and creases that are small bends instead of sharp edges,
// from Ulyanique (github.com/Ulyanique/codevember-2026-3). The code here is new.
import * as THREE from "three";

const N = 6, M = 7, CELLS = 8, COLS = N * CELLS + 1, ROWS = M * CELLS + 1, POINTS = COLS * ROWS;
const LEAN = 0.3;                 // as in fold_paper.mjs
export const READ = 0.46;         // open and upright, facing the viewer
export const LAID = 0.8;          // flat on the table

let frames = null;
export function readPaper(data) {
  const [cols, rows, count, scale] = new Uint32Array(data, 0, 4), bytes = new Uint8Array(data, 16), n = bytes.length / 2;
  if (cols !== COLS || rows !== ROWS) throw new Error("paper.bin does not fit this page");
  frames = Array.from({ length: count }, () => new Float32Array(POINTS * 4));
  const last = new Int32Array(POINTS * 3);
  for (let f = 0, k = 0; f < count; f++) for (let e = 0; e < 3; e++) for (let i = 0; i < POINTS; i++, k++) {
    const u = bytes[k] | bytes[n + k] << 8;
    last[i * 3 + e] += u & 1 ? -(u + 1) / 2 : u / 2;
    frames[f][i * 4 + e] = last[i * 3 + e] / scale;
  }
}

// One mesh for every sheet: a point knows its place on the simulated grid and on the flat print.
const geometries = new Map();
function geometry(fine) {
  if (geometries.has(fine)) return geometries.get(fine);
  const across = (COLS - 1) * fine, down = (ROWS - 1) * fine, grid = [], flat = [], index = [];
  for (let r = 0; r <= down; r++) for (let c = 0; c <= across; c++) {
    const gc = c / fine, gr = r / fine, x = gc / CELLS, y = gr / CELLS / M, i = Math.min(N - 1, Math.floor(x)), z = i % 2 ? 1 - (x - i) : x - i;
    grid.push(gc, gr, 0);
    flat.push(x / N, y + LEAN * 0.8 / N * (z - 0.5) * Math.min(1, Math.min(y, 1 - y) * 2 * M));
    if (r < down && c < across) { const a = r * (across + 1) + c, b = a + across + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(grid, 3));
  g.setAttribute("aFlat", new THREE.Float32BufferAttribute(flat, 2));
  g.setIndex(index);
  geometries.set(fine, g);
  return g;
}

const VERTEX = `
attribute vec2 aFlat;
uniform sampler2D uPaper, uHeights;
uniform vec3 uSize;        // width against the simulated sheet, share of the sheet with land, height of a unit of uHeights
uniform float uGrow, uPinch, uFlatten, uBase, uRow;
varying vec2 vFlat, vGrid;
varying vec3 vUpward, vPlace;
vec4 bend(float t) { float s = 1. - t; return vec4(s * s * s, 3. * t * t * t - 6. * t * t + 4., 3. * s * s * s - 6. * s * s + 4., t * t * t) / 6.; }
vec4 slant(float t) { float s = 1. - t; return vec4(-s * s, 3. * t * t - 4. * t, -3. * s * s + 4. * s, t * t) * .5; }
// A smooth surface through the simulated points, with its two slopes, so that a crease is a small bend and not an edge.
void sheet(vec2 g, out vec3 p, out vec3 du, out vec3 dv) {
  ivec2 top = ivec2(${COLS - 1}, ${ROWS - 1}), i = min(ivec2(g), top - 1);
  vec2 f = g - vec2(i);
  vec4 a = bend(f.x), b = bend(f.y), da = slant(f.x), db = slant(f.y);
  p = du = dv = vec3(0.);
  for (int r = 0; r < 4; r++) for (int c = 0; c < 4; c++) {
    vec3 v = texelFetch(uPaper, clamp(i + ivec2(c - 1, r - 1), ivec2(0), top), 0).xyz;
    p += v * a[c] * b[r]; du += v * da[c] * b[r]; dv += v * a[c] * db[r];
  }
}
float creaseAway(vec2 g) {
  float c = abs(g.x - 8. * clamp(floor(g.x / 8. + .5), 1., ${N - 1}.)), r = abs(g.y - 4. - 8. * clamp(floor((g.y - 4.) / 8. + .5), 0., ${M - 1}.));
  return min(c, r);
}
float landAt(vec2 at, vec2 g) {
  if (uGrow <= 0.) return 0.;
  float edge = min(min(at.x, 1. - at.x), min(at.y, uSize.y - at.y));
  float rise = mix(1., smoothstep(0., 3., creaseAway(g)) * smoothstep(0., .02, edge), uPinch);
  return edge < 0. ? 0. : (textureLod(uHeights, vec2(at.x, at.y / uSize.y), 0.).r + uBase) * uSize.z * uGrow * rise;
}
void unfold(out vec3 at, out vec3 up) {
  vec3 du, dv;
  // as the sheet flattens, the row nearest the edge of the land moves onto it, so that the land ends in a straight line
  vec2 flatAt = aFlat;
  if (uGrow > 0. && abs(flatAt.y - uSize.y) < uRow * .5) flatAt.y = mix(flatAt.y, uSize.y, uFlatten);
  sheet(position.xy, at, du, dv);
  at.x *= uSize.x; du.x *= uSize.x; dv.x *= uSize.x;
  at = mix(at, vec3((flatAt.x - .5) * .8 * uSize.x, 0., flatAt.y - .5), uFlatten);
  du = mix(du, vec3(.1 / 6. * uSize.x, 0., 0.), uFlatten); dv = mix(dv, vec3(0., 0., 1. / 56.), uFlatten);
  up = normalize(cross(dv, du));
  float h = landAt(flatAt, position.xy);
  if (uGrow > 0.) {
    float e = .35;
    vec2 ax = vec2(e / 48., 0.), ay = vec2(0., e / 56.);
    float hx = (landAt(flatAt + ax, position.xy + vec2(e, 0.)) - h) / e, hy = (landAt(flatAt + ay, position.xy + vec2(0., e)) - h) / e;
    vec3 rough = normalize(cross(dv + up * hy, du + up * hx));
    at += up * h;
    up = normalize(mix(up, rough, .8));
  }
  vFlat = flatAt; vGrid = position.xy;
}
`;

const FRAGMENT = `
uniform sampler2D uPrint;
uniform float uShut, uTone, uMark, uReveal, uEven, uFlatten;
varying vec2 vFlat, vGrid;
varying vec3 vUpward, vPlace;
float grit(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float mottle(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f); return mix(mix(grit(i), grit(i + vec2(1, 0)), u.x), mix(grit(i + vec2(0, 1)), grit(i + vec2(1, 1)), u.x), u.y); }
vec3 printed() {
  const vec3 PAPER = vec3(.89, .85, .77);
  vec3 ink = texture2D(uPrint, vec2(vFlat.x, 1. - vFlat.y)).rgb;
  if (uTone > 0.) ink = paperTone(ink);
  float c = abs(vGrid.x - 8. * clamp(floor(vGrid.x / 8. + .5), 1., ${N - 1}.)), r = abs(vGrid.y - 4. - 8. * clamp(floor((vGrid.y - 4.) / 8. + .5), 0., ${M - 1}.));
  float away = min(c, r), px = max(fwidth(vGrid.x), fwidth(vGrid.y));
  float rub = mottle(vGrid * 9.) * .6 + mottle(vGrid * 31.) * .4;
  // ink rubs off along a fold, in patches, and a deep fold is darker
  float worn = (1. - smoothstep(0., max(.13, px * 1.2), away)) * smoothstep(.35, .75, rub) * min(1., .16 / px);
  if (!gl_FrontFacing) ink = mix(PAPER, ink, .07);
  ink = mix(ink, PAPER, worn * .5 * (1. - uFlatten));
  if (gl_FrontFacing) ink = mix(ink, vec3(.62, .13, .03), uMark * uShut * step(vFlat.y, .06));   // a red edge: this map opens into its land
  ink *= 1. - .34 * uShut * exp(-away * .55);
  return ink * (1. + .05 * (mottle(vGrid * vec2(40., 12.)) - .5) * clamp(1.6 - 40. * px, 0., 1.) * (1. - uFlatten));
}
// How much of the sheet is left. Its panels give way one after another, from the middle outward.
float left() {
  vec2 panel = vec2(floor(vGrid.x / 8.), floor((vGrid.y + 4.) / 8.));
  float wait = .4 * length((panel - vec2(2.5, 3.5)) / vec2(2.5, 3.5)) / 1.42 + .25 * grit(panel + 3.);
  return 1. - mix(smoothstep(wait, wait + .35, uReveal), uReveal, uEven);
}
// The light of the West, for a sheet that stands in a scene without lights.
vec3 lamp() {
  vec3 n = normalize(vUpward) * (gl_FrontFacing ? 1. : -1.), eye = normalize((cameraPosition - vPlace) * vec3(1., 0., 1.));
  return vec3(1., .97, .92) * .75 * max(dot(n, normalize(vec3(-.52, .72, .46))), 0.) + mix(vec3(.2, .18, .15), vec3(.34, .35, .37), n.y * .5 + .5) + .34 * max(dot(n, eye), 0.);
}
`;
// The relief was baked for dusk. This turns it into ink on warm paper, and keeps the water blue.
export const PAPER_TONE = `
vec3 paperTone(vec3 c) {
  float light = dot(c, vec3(.2126, .7152, .0722)), blue = smoothstep(.02, .12, c.b - max(c.r, c.g) * 1.02) * smoothstep(.10, .24, light);
  float shade = clamp(.52 + 1.5 * light + .10 * log(light * 8. + .05), .42, 1.1);
  return mix(mix(vec3(.60, .50, .39), vec3(.93, .90, .83), smoothstep(.2, .82, shade)), vec3(.46, .65, .73), blue);
}
`;

export class Sheet {
  constructor({ aspect, print = null, tone = 0, mark = 0, lit = true }) {
    this.points = new Float32Array(POINTS * 4);
    this.texture = new THREE.DataTexture(this.points, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType);
    const u = this.uniforms = {
      uPaper: { value: this.texture }, uPrint: { value: print }, uHeights: { value: null }, uSize: { value: new THREE.Vector3(aspect / 0.8, 1, 0) },
      uGrow: { value: 0 }, uPinch: { value: 1 }, uFlatten: { value: 0 }, uBase: { value: 0 }, uShut: { value: 1 }, uTone: { value: tone }, uRow: { value: 1 / (ROWS - 1) },
      uMark: { value: mark }, uReveal: { value: 0 }, uEven: { value: 0 },
    };
    const vertex = (shader) => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = VERTEX + shader.vertexShader
        .replace("void main() {", "void main() {\n vec3 paperAt, paperUp; unfold(paperAt, paperUp); vUpward = mat3(modelMatrix) * paperUp; vPlace = (modelMatrix * vec4(paperAt, 1.)).xyz;")
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = paperUp;")
        .replace("#include <begin_vertex>", "vec3 transformed = paperAt;");
    };
    // The alpha is not blended here. It tells the explorer how much of the paper is left in front of the next world.
    const material = new (lit ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial)({ side: THREE.DoubleSide, blending: THREE.NoBlending, transparent: !lit });
    material.onBeforeCompile = (shader) => {
      vertex(shader);
      shader.fragmentShader = PAPER_TONE + FRAGMENT + shader.fragmentShader
        .replace("#include <map_fragment>", `diffuseColor = vec4(printed()${lit ? "" : " * lamp()"}, 1.);`)
        .replace("#include <opaque_fragment>", "#include <opaque_fragment>\n gl_FragColor.a = left();");
    };
    material.customProgramCacheKey = () => "sheet" + lit;
    this.mesh = new THREE.Mesh(geometry(1), material);
    this.mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    this.mesh.customDepthMaterial.onBeforeCompile = vertex;
    this.mesh.customDepthMaterial.customProgramCacheKey = () => "sheet-depth";
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.time = -1;
    this.pose(0);
  }
  detail(fine) { this.mesh.geometry = geometry(fine); this.uniforms.uRow.value = 1 / (ROWS - 1) / fine; }
  // p runs from 0, folded, to 1. It is a time, so the paper keeps the pace it was simulated at.
  pose(p) {
    p = Math.min(1, Math.max(0, p));
    if (p === this.time) return;
    this.time = p;
    const f = p * (frames.length - 1), i = Math.min(frames.length - 2, Math.floor(f)), t = f - i, a = frames[i], b = frames[i + 1], out = this.points;
    let foot = 9;   // the lowest point stays on the table
    for (let k = 0; k < out.length; k++) { out[k] = a[k] + (b[k] - a[k]) * t; if (k % 4 === 1 && out[k] < foot) foot = out[k]; }
    for (let k = 1; k < out.length; k += 4) out[k] -= foot;
    this.texture.needsUpdate = true;
    this.uniforms.uShut.value = 1 - Math.min(1, Math.max(0, (p - 0.05) / 0.36));
  }
}
