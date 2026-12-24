import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { createDrive } from "./drive.mjs";

const $ = sel => document.querySelector(sel);
const canvas = $("#scene-canvas");
const statusEl = $("#status");
const hoverTip = $("#hover-tip");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const SCALE = 0.001; // 1 scene unit = 1 km
const BASE_ELEV_M = 1440;
const FLOOR_ELEV_M = 1050;
const EXAG_STEPS = [1, 1.5, 2];

// Each canyon has a strong color for highway crossings and a softer one for its other paths
const HW_COLORS = {
  "SR-210": "#d6336c",
  "SR-190": "#1f78d1"
};
const CANYONS = {
  "Little Cottonwood": { color: "#e08fae", preset: "lcc" },
  "Big Cottonwood": { color: "#86b4e3", preset: "bcc" },
  "Mill Creek": { color: "#2f9e77", preset: "millcreek" },
  "Neffs Canyon": { color: "#9a93b8", preset: "millcreek", other: true },
  "Parleys Canyon": { color: "#9a93b8", preset: "millcreek", other: true }
};
const MILL_CREEK_ROAD = "Mill Creek Canyon Road";
const ASPECT_WORDS = {
  N: "north", NE: "northeast", E: "east", SE: "southeast",
  S: "south", SW: "southwest", W: "west", NW: "northwest"
};

// Texture names; phones, and GPUs that cannot hold a 7600 px texture, get the half-size "-lite" set
let liteTextures = false;
const GROUND_PHOTOS = {
  summer: { file: "photo-summer.webp", credit: "Air photo, July and August 2024 · USDA NAIP" },
  winter: { file: "photo-winter.webp", credit: "Satellite, March 2, 2025, 11:11 AM · Copernicus Sentinel-2" }
};
const texName = name => (liteTextures ? name.replace(".", "-lite.") : name);

// Single-channel textures upload as R8 (or RG8) instead of RGBA, a quarter of the memory
function dataTexture(tex, format = T.RedFormat, { mipmaps = true, nearest = false } = {}) {
  tex.colorSpace = T.NoColorSpace;
  tex.format = format;
  tex.generateMipmaps = mipmaps;
  tex.minFilter = nearest ? T.NearestFilter : mipmaps ? T.LinearMipmapLinearFilter : T.LinearFilter;
  tex.magFilter = nearest ? T.NearestFilter : T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// One slope ramp for path colors, the slope layer and both legends
const SLOPE_BANDS = [
  { max: 30, color: "#e8c547", label: "<30°" },
  { max: 35, color: "#f08c3a", label: "30–35°" },
  { max: 40, color: "#e0503c", label: "35–40°" },
  { max: 45, color: "#b3243c", label: "40–45°" },
  { max: 999, color: "#7d3fb3", label: "45°+" }
];

// A hue wheel: cold blues face north, warm golds face south
const ASPECT_COLORS = {
  N: "#2c6fd1",
  NE: "#1f9eb3",
  E: "#33a35c",
  SE: "#93b83a",
  S: "#e3ad2f",
  SW: "#e2763a",
  W: "#cf4a6b",
  NW: "#8656c4"
};

// Sun on the winter solstice over Little Cottonwood Canyon, Mountain Standard Time
const SUN_LAT = 40.58 * Math.PI / 180;
const SUN_LON = -111.7;
const SUN_DAY_OF_YEAR = 355;
const SUN_DEFAULT_MIN = 690;
const SUN_LOW = new T.Color("#ffb27a");
const SUN_HIGH = new T.Color("#fff3e4");

// NOAA general solar position equations; azimuth is clockwise from north
function sunPosition(minutes) {
  const g = (2 * Math.PI / 365) * (SUN_DAY_OF_YEAR - 1 + (minutes / 60 - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
    - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const solarMinutes = minutes + eqt + 4 * SUN_LON + 420;
  const ha = (solarMinutes / 4 - 180) * Math.PI / 180;
  const sinAlt = Math.sin(SUN_LAT) * Math.sin(decl) + Math.cos(SUN_LAT) * Math.cos(decl) * Math.cos(ha);
  const alt = Math.asin(T.MathUtils.clamp(sinAlt, -1, 1));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(SUN_LAT) - Math.tan(decl) * Math.cos(SUN_LAT)) + Math.PI;
  return { az, alt };
}

function clockLabel(minutes) {
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, "0");
  return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? "AM" : "PM"}`;
}

// Camera presets in scene coordinates (km, X=east, Z=south, Y=up at 1.5x relief)
const PRESETS = {
  overview: {
    title: "Central Wasatch",
    sub: "22.8 × 22.8 km · UTM 12N",
    pos: [-14.2, 20.4, 25.8],
    target: [0.2, 0.85, 3.1],
    ortho: false
  },
  lcc: {
    title: "Little Cottonwood / SR-210",
    sub: "White Pine, Superior, Snowbird & Alta",
    pos: [-11.8, 5.7, 7.6],
    target: [1.2, 1.35, 3.2],
    ortho: false
  },
  superior: {
    title: "Mount Superior & Hellgate",
    sub: "South-facing paths above SR-210 & Snowbird",
    pos: [0.95, 3.9, 6.25],
    target: [0.55, 2.0, 2.35],
    ortho: false
  },
  bcc: {
    title: "Big Cottonwood / SR-190",
    sub: "Storm Mountain, Kessler, Solitude & Brighton",
    pos: [-13.4, 7.8, -6.8],
    target: [2.2, 1.1, -1.6],
    ortho: false
  },
  millcreek: {
    title: "Mill Creek Canyon",
    sub: "Gobblers Knob, Alexander Basin & Wilson Glades, looking south",
    pos: [-3.0, 12.2, -17.6],
    target: [-1.4, 1.1, -7.6],
    ortho: false
  },
  map: {
    title: "Map view (North up)",
    sub: "Orthographic · UTM 12N",
    pos: [0, 38, 1.6],
    target: [0, 0.8, 1.6],
    ortho: true
  }
};

const state = {
  mode: "highway",
  showPaths: true,
  showSlope: false,
  showZones: false,
  showBuildings: true,
  showLifts: true,
  showLabels: true,
  exagIndex: 1, // starts at 1.5x
  sunMinutes: SUN_DEFAULT_MIN,
  sunMode: false,
  ground: "relief",
  preset: "overview",
  canyon: "all",
  hwOnly: false,
  search: "",
  selectedId: null,
  driveLit: null, // path IDs the canyon drive has reached, or null when it is off
  popup: null, // { xm, ym }: the ground point the open card is attached to
  hoveredId: null,
  ortho: false,
  meta: null,
  paths: [],
  byId: new Map(),
  searchOrder: [], // smallest area first for click hit testing
  filtered: [],
  matches: new Set(),
  elevations: null,
  context: null,
  buildings: null,
  namedBuildings: []
};

const COMPASS_16 = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const fmtNum = n => Math.round(n).toLocaleString("en-US");
const exag = () => EXAG_STEPS[state.exagIndex];

let renderer;
let scene;
let perspCam;
let orthoCam;
let camera;
let perspControls;
let orthoControls;
let activeControls;
let terrainMesh;
let terrainUniforms;
let sunLight;
let hemiLight;
let slopeRequested = false;
let skirtMesh;
let rimLine;
let roadsGroup;
let zonesGroup;
let resortsGroup;
let buildingsMesh;
let liftsGroup;
let lakesGroup;
let selectedGroup;
let pulseDot;
let crownDot;
let runoutDot;
let paletteData;
let paletteTexture;
const overviewLabels = new Set(["Mount Superior", "Lone Peak", "Mount Olympus", "Gobblers Knob", "Alta", "Brighton", "SR-210", "SR-190", "Mill Creek Canyon"]);
let labelEntries = [];
let cameraAnim = null;
let dampRaf = null;
let pulseRaf = null;
let pulsePhase = 0;
let activeCenterlinePts = [];
let drive = null;
let driveGroup = null;
let driveLine = null;
let driveDot = null;
const lineMaterials = [];

// Convert local UTM meters [0..SPAN_M] to Three.js world coordinates (km)
function toXZ(xm, ym) {
  const half = state.meta.spanM / 2;
  return [(xm - half) * SCALE, (half - ym) * SCALE];
}

function sampleElevationM(xm, ym) {
  const { spanM, meshSize, meshResM } = state.meta;
  const col = T.MathUtils.clamp(xm / meshResM, 0, meshSize - 1.0001);
  // Row 0 is north (ym = spanM)
  const row = T.MathUtils.clamp((spanM - ym) / meshResM, 0, meshSize - 1.0001);
  const c0 = Math.floor(col);
  const r0 = Math.floor(row);
  const dc = col - c0;
  const dr = row - r0;
  const k = r0 * meshSize + c0;
  const e = state.elevations;
  // Match PlaneGeometry diagonal interpolation
  if (dc + dr <= 1) {
    return e[k] * (1 - dc - dr) + e[k + 1] * dc + e[k + meshSize] * dr;
  }
  return e[k + meshSize + 1] * (dc + dr - 1) + e[k + 1] * (1 - dr) + e[k + meshSize] * (1 - dc);
}

function elevToY(elevM, factor = exag()) {
  return (elevM - BASE_ELEV_M) * SCALE * factor;
}

function worldPoint(xm, ym, lift = 0.02, factor = exag()) {
  const [x, z] = toXZ(xm, ym);
  return new T.Vector3(x, elevToY(sampleElevationM(xm, ym), factor) + lift, z);
}

// Ray-casting point-in-polygon in local UTM meters
function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const hit = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function pickPathAt(xm, ym) {
  for (const p of state.searchOrder) {
    const b = p._bbox;
    if (!state.matches.has(p.id) || xm < b[0] || xm > b[2] || ym < b[1] || ym > b[3]) continue;
    for (const ring of p.rings) {
      if (pointInRing(xm, ym, ring)) return p.id;
    }
  }
  return null;
}

function crossingText(p) {
  if (p.intersects_highway) return `Crosses ${p.highway}`;
  return p.highway ? `Within 30 m of ${p.highway}` : "No highway crossing";
}

function colorForPath(p) {
  if (state.mode === "highway") {
    return p.intersects_highway ? HW_COLORS[p.highway] : CANYONS[p.canyon].color;
  }
  if (state.mode === "slope") {
    const band = SLOPE_BANDS.find(b => p.start_slope_mean < b.max) || SLOPE_BANDS.at(-1);
    return band.color;
  }
  return ASPECT_COLORS[p.aspect] || "#837ce3";
}

function updatePaletteTexture() {
  const data = paletteData;
  data.fill(0);
  for (const p of state.paths) {
    const hex = colorForPath(p);
    const idx = p.id * 4;
    data[idx] = parseInt(hex.slice(1, 3), 16);
    data[idx + 1] = parseInt(hex.slice(3, 5), 16);
    data[idx + 2] = parseInt(hex.slice(5, 7), 16);
    // During the drive, paths wait as faint outlines until the road reaches them
    data[idx + 3] = !state.matches.has(p.id) ? 0 : !state.driveLit || state.driveLit.has(p.id) ? 255 : 56;
  }
  paletteTexture.needsUpdate = true;
}

// Draped lines sit 10 m above the mesh, split into 15 m pieces (half a mesh cell)
// so chords across terrain creases stay above the surface
const DRAPE_LIFT = 0.010;
const DRAPE_SEG_M = 15;

// Subdivide a polyline so draped segments hug terrain curvature without dipping
function buildDrapedPositions(lines, lift = 0.025, maxSegM = 60, factor = exag()) {
  const verts = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(dist / maxSegM));
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const p0 = worldPoint(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, lift, factor);
        const p1 = worldPoint(a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, lift, factor);
        verts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
    }
  }
  return verts;
}

function makeLineSegments2(verts, color, linewidth, opacity = 1, order = 2) {
  const geom = new LineSegmentsGeometry();
  geom.setPositions(verts);
  // Keep all thick lines in the transparent pass so Three.js honors renderOrder strictly
  const mat = new LineMaterial({
    color,
    toneMapped: false,
    linewidth,
    transparent: true,
    opacity,
    depthTest: true,
    depthWrite: false
  });
  mat.resolution.set(canvas.clientWidth || 1, canvas.clientHeight || 1);
  lineMaterials.push(mat);
  const obj = new LineSegments2(geom, mat);
  obj.renderOrder = order;
  return obj;
}

function disposeLineSegments2(obj) {
  if (!obj) return;
  const idx = lineMaterials.indexOf(obj.material);
  if (idx >= 0) lineMaterials.splice(idx, 1);
  obj.geometry.dispose();
  obj.material.dispose();
}

function buildTerrain(albedoTex, reliefTex, idTex, edgeTex) {
  const { spanM, meshSize } = state.meta;
  const spanKm = spanM * SCALE;
  const segs = meshSize - 1;
  const geo = new T.PlaneGeometry(spanKm, spanKm, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    // Store 1x elevation so mesh.scale.y drives exaggeration cleanly
    pos.setY(i, (state.elevations[i] - BASE_ELEV_M) * SCALE);
  }
  geo.computeVertexNormals();

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  albedoTex.colorSpace = T.SRGBColorSpace;
  albedoTex.anisotropy = aniso;
  dataTexture(reliefTex).anisotropy = aniso;
  dataTexture(idTex, T.RGFormat, { mipmaps: false, nearest: true });
  dataTexture(edgeTex, T.RedFormat, { mipmaps: false });
  const texelM = state.meta.surfaceResM * (liteTextures ? state.meta.liteFactor : 1);

  // Slope, normal and sky-view textures load on first use; flat stand-ins until then
  const stub = rgba => {
    const tex = new T.DataTexture(new Uint8Array(rgba), 1, 1, T.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  };
  const slopeStub = stub([0, 0, 0, 255]);
  const normalStub = stub([128, 128, 128, 255]);
  const normalStubZ = stub([128, 128, 128, 255]);
  const aoStub = stub([255, 255, 255, 255]);

  const paletteSize = state.paths.length + 1;
  paletteData = new Uint8Array(paletteSize * 4);
  paletteTexture = new T.DataTexture(paletteData, paletteSize, 1, T.RGBAFormat);
  paletteTexture.colorSpace = T.SRGBColorSpace;
  paletteTexture.minFilter = T.NearestFilter;
  paletteTexture.magFilter = T.NearestFilter;
  paletteTexture.generateMipmaps = false;
  updatePaletteTexture();

  terrainUniforms = {
    uNx: { value: normalStub },
    uNz: { value: normalStubZ },
    uTexelM: { value: texelM },
    uTexDim: { value: state.meta.texSize / (liteTextures ? state.meta.liteFactor : 1) },
    uRelief: { value: reliefTex },
    uSunMode: { value: state.sunMode ? 1 : 0 },
    uSlope: { value: slopeStub },
    uPathId: { value: idTex },
    uPathEdge: { value: edgeTex },
    uPalette: { value: paletteTexture },
    uShowPaths: { value: state.showPaths ? 1 : 0 },
    uShowSlope: { value: state.showSlope ? 1 : 0 },
    uPhoto: { value: stub([255, 255, 255, 255]) },
    uShowPhoto: { value: 0 },
    uSelectedId: { value: -1 },
    uHoveredId: { value: -1 },
    uIsOrtho: { value: 0 },
    uExag: { value: exag() },
    // Applied after sRGB conversion: subtle alpine slate horizon depth matching the dark stage
    uFogColor: { value: new T.Vector3(0.11, 0.17, 0.24) }
  };

  const mat = new T.MeshStandardMaterial({
    map: albedoTex,
    aoMap: aoStub,
    aoMapIntensity: 1,
    roughness: 0.92,
    metalness: 0
  });
  mat.customProgramCacheKey = () => "wasatch-terrain";
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, terrainUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
      uniform sampler2D uNx;
      uniform sampler2D uNz;
      uniform float uTexelM;
      uniform float uTexDim;
      uniform sampler2D uRelief;
      uniform float uSunMode;
      uniform sampler2D uSlope;
      uniform sampler2D uPathId;
      uniform sampler2D uPathEdge;
      uniform sampler2D uPalette;
      uniform float uShowPaths;
      uniform float uShowSlope;
      uniform sampler2D uPhoto;
      uniform float uShowPhoto;
      uniform float uSelectedId;
      uniform float uHoveredId;
      uniform float uIsOrtho;
      uniform float uExag;
      uniform vec3 uFogColor;
      vec3 pathGlow = vec3(0.0);

      // Slope bands in sRGB with their overlay strength; edges blend across one pixel
      vec4 slopeBand(float deg, float fw) {
        vec4 c = vec4(1.0, 1.0, 1.0, 0.0);
        c = mix(c, vec4(0.910, 0.773, 0.278, 0.55), smoothstep(27.0 - fw, 27.0 + fw, deg));
        c = mix(c, vec4(0.941, 0.549, 0.227, 0.62), smoothstep(30.0 - fw, 30.0 + fw, deg));
        c = mix(c, vec4(0.878, 0.314, 0.235, 0.68), smoothstep(35.0 - fw, 35.0 + fw, deg));
        c = mix(c, vec4(0.702, 0.141, 0.235, 0.72), smoothstep(40.0 - fw, 40.0 + fw, deg));
        c = mix(c, vec4(0.490, 0.247, 0.702, 0.72), smoothstep(45.0 - fw, 45.0 + fw, deg));
        return c;
      }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
      // Gently lift spruce canopy chroma so conifer cover separates cleanly from snow
      float baseLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      diffuseColor.rgb = mix(vec3(baseLum), diffuseColor.rgb, 1.28);
      bool photoOn = uShowPhoto > 0.5;
      if (photoOn) diffuseColor.rgb = texture2D(uPhoto, vMapUv).rgb;

      // Overlays tint the terrain like transparent ink, so relief, snow and forest show through
      if (uShowSlope > 0.5) {
        float deg = texture2D(uSlope, vMapUv).r * 90.0;
        vec4 band = slopeBand(deg, max(fwidth(deg) * 0.75, 0.05));
        float lum = mix(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 1.0, 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, pow(band.rgb, vec3(2.2)) * lum, band.a);
      }
      if (uShowPaths > 0.5) {
        vec3 idTexel = texture2D(uPathId, vMapUv).rgb;
        float pid = floor(idTexel.r * 255.0 + 0.5) + floor(idTexel.g * 255.0 + 0.5) * 256.0;
        // Signed distance to nearest path outline in texture pixels (inside > 0)
        float edgeSigned = (texture2D(uPathEdge, vMapUv).r * 255.0 - 128.0) / ${state.meta.edgePxScale}.0;
        // Analytical screen-space texels per pixel avoids V-cusp stippling from fwidth(abs(edge))
        float du = length(vec2(dFdx(vMapUv.x), dFdy(vMapUv.x)));
        float dv = length(vec2(dFdx(vMapUv.y), dFdy(vMapUv.y)));
        float pxPerScreen = max(max(du, dv) * uTexDim, 1e-4);
        // Compensate for the 0.6 px Gaussian blur on the unsigned distance field in prepare.py
        float edgePx = max(0.0, abs(edgeSigned) - 0.42);
        float edgeScreen = edgePx / pxPerScreen;
        if (pid > 0.5) {
          float inside = smoothstep(-0.35 * pxPerScreen, 0.35 * pxPerScreen, edgeSigned);
          vec4 pal = texture2D(uPalette, vec2((pid + 0.5) / ${paletteSize}.0, 0.5));
          vec3 ink = pal.rgb;
          bool isSel = uSelectedId > 0.5 && abs(pid - uSelectedId) < 0.4;
          bool isHov = uHoveredId > 0.5 && abs(pid - uHoveredId) < 0.4;
          // Watercolor ink wash: crisp edges, light translucent center so Eduard chutes read through
          float rim = 1.0 - smoothstep(0.0, 32.0, edgePx * uTexelM);
          bool slopeOn = uShowSlope > 0.5;
          float fill = slopeOn ? 0.0 : 0.48 + 0.28 * rim;
          // Cap outline width in texture pixels so wide views never flood narrow chutes dark
          float lineTex = min((slopeOn ? 0.85 : 0.95) * pxPerScreen, slopeOn ? 3.2 : 5.5);
          float aaTex = max(0.85 * pxPerScreen, 0.35);
          float line = 1.0 - smoothstep(lineTex, lineTex + aaTex, edgePx);
          if (uSelectedId > 0.5 && !isSel) { fill *= 0.45; line *= 0.5; }
          if (isSel && !slopeOn) { fill = 0.76 + 0.18 * rim; }
          if (isHov) {
            if (!slopeOn) fill = max(fill, 0.68);
            line = max(line, 1.0 - smoothstep(1.6, 2.5, edgeScreen));
          }
          fill *= pal.a * inside;
          line *= pal.a;
          if (photoOn) {
            // Dark forest would swallow a multiplied tint, so the photo takes a lighter wash instead
            float photoLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            diffuseColor.rgb = mix(diffuseColor.rgb, ink * (0.30 + photoLum), fill * 0.62);
          } else {
            diffuseColor.rgb *= mix(vec3(1.0), ink, fill);
          }
          vec3 lineCol = slopeOn ? vec3(0.05, 0.07, 0.10) : ink * (photoOn ? 0.95 : 0.48);
          if (slopeOn) {
            float caseTex = min(1.8 * pxPerScreen, 5.2);
            float casing = (1.0 - smoothstep(caseTex, caseTex + aaTex, edgePx)) * pal.a;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.96, 0.98), casing * 0.45);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, lineCol, line * (slopeOn ? 0.72 : 0.88));
          if (isSel) {
            float halo = (1.0 - inside) * (1.0 - smoothstep(2.4, 3.3, edgeScreen));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), halo * (1.0 - line) * 0.9);
          }
          pathGlow = ink * fill * 0.10;
        }
      }`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n      totalEmissiveRadiance += pathGlow;")
      .replace("#include <normal_fragment_maps>", `{
        // 3 m lidar normals: east and south components in their own textures
        float nx = texture2D(uNx, vMapUv).r * 2.0 - 1.0;
        float nz = texture2D(uNz, vMapUv).r * 2.0 - 1.0;
        float ny = sqrt(max(0.0, 1.0 - nx * nx - nz * nz));
        vec3 nObj = normalize(vec3(nx, ny / uExag, nz));
        normal = normalize((viewMatrix * vec4(nObj, 0.0)).xyz);
      }`)
      .replace("#include <opaque_fragment>", `
      // Default look: Imhof-toned 3 m Eduard relief (cool alpine blue shadows, crisp warm ivory highlights)
      if (uSunMode < 0.5) {
        float rel = texture2D(uRelief, vMapUv).r;
        float shade = clamp(pow(rel, 1.38) * 1.12, 0.0, 1.06);
        vec3 shadowTint = vec3(0.74, 0.85, 0.99);
        vec3 sunTint = vec3(1.03, 1.01, 0.97);
        vec3 tint = mix(shadowTint, sunTint, smoothstep(0.30, 0.92, rel));
        // A photo already holds its own light, so the relief only adds a little shape
        if (photoOn) { shade = mix(1.06, shade, 0.30); tint = vec3(1.0); }
        outgoingLight = diffuseColor.rgb * shade * tint;
      }
      #include <opaque_fragment>`)
      .replace("#include <fog_fragment>", `
      // Subtle alpine depth matching the dark horizon (disabled in orthographic Map view)
      float fogT = (1.0 - uIsOrtho) * smoothstep(32.0, 74.0, length(vViewPosition)) * 0.24;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, fogT);`);
  };

  terrainMesh = new T.Mesh(geo, mat);
  terrainMesh.scale.y = exag();
  terrainMesh.castShadow = true;
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Museum plinth skirt descending from the terrain edges
  const floorY = (FLOOR_ELEV_M - BASE_ELEV_M) * SCALE;
  const sideVerts = [];
  const rimVerts = [];
  function addWallQuad(i0, i1) {
    const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
    const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
    sideVerts.push(
      x0, y0, z0, x1, y1, z1, x1, floorY, z1,
      x0, y0, z0, x1, floorY, z1, x0, floorY, z0
    );
    rimVerts.push(x0, y0, z0, x1, y1, z1);
  }
  const bottomStart = segs * meshSize;
  for (let i = 0; i < segs; i++) {
    addWallQuad(i, i + 1); // north
    addWallQuad(bottomStart + i + 1, bottomStart + i); // south
  }
  for (let r = 0; r < segs; r++) {
    addWallQuad((r + 1) * meshSize, r * meshSize); // west
    addWallQuad(r * meshSize + segs, (r + 1) * meshSize + segs); // east
  }

  const skirtGeo = new T.BufferGeometry();
  skirtGeo.setAttribute("position", new T.Float32BufferAttribute(sideVerts, 3));
  const skirtMat = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader: `
      varying float vElev;
      varying float vNormX;
      void main() {
        vElev = position.y / 0.001 + 1440.0;
        vNormX = abs(position.x) > abs(position.z) ? 1.0 : 0.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying float vElev;
      varying float vNormX;
      void main() {
        float elevFt = vElev * 3.28084;
        float t = clamp((vElev - 1050.0) / 2450.0, 0.0, 1.0);
        vec3 base = mix(vec3(0.045, 0.072, 0.105), vec3(0.115, 0.165, 0.225), t);
        // Subtle 1,000 ft strata lines on the plinth walls matching the map's elevation scale
        float band = abs(fract(elevFt / 1000.0 + 0.5) - 0.5) / max(0.001, fwidth(elevFt / 1000.0));
        float line = smoothstep(0.0, 1.15, band);
        vec3 col = base * mix(1.42, 1.0, line) * mix(0.84, 1.06, vNormX);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `
  });
  skirtMesh = new T.Mesh(skirtGeo, skirtMat);
  skirtMesh.scale.y = exag();
  scene.add(skirtMesh);

  const rimGeo = new T.BufferGeometry();
  rimGeo.setAttribute("position", new T.Float32BufferAttribute(rimVerts, 3));
  rimLine = new T.LineSegments(rimGeo, new T.LineBasicMaterial({ toneMapped: false, color: 0x3b536b, transparent: true, opacity: 0.7 }));
  rimLine.scale.y = exag();
  scene.add(rimLine);
}

function buildBuildings(f) {
  if (buildingsMesh) {
    buildingsMesh.geometry.dispose();
    buildingsMesh.material.dispose();
    scene.remove(buildingsMesh);
    buildingsMesh = null;
  }
  if (!state.buildings?.length) return;

  const pos = [];
  const norm = [];
  const col = [];
  const hScale = Math.max(1, 0.5 + 0.5 * f);

  // Architectural winter palette (linear RGB via T.Color)
  const wallTop = new T.Color("#f3e9da");
  const wallBot = new T.Color("#b3a797");
  const roofStd = new T.Color("#6f8296");
  const roofPath = new T.Color("#e06d34");
  const wallPathTop = new T.Color("#ebd6c4");

  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, ca, cb, cc) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  };

  // Lidar roof: each face is a flat polygon with its height above the uphill corner in meters.
  // Every edge drops a wall to the foundation; walls under a neighboring roof stay hidden.
  const pushRoof = (faces, topE, yBot, rCol, wTop) => {
    for (const rings of faces) {
      const pts = rings.map(ring => ring.map(([xm, ym, h]) => {
        const [x, z] = toXZ(xm, ym);
        return new T.Vector3(x, elevToY(topE, f) + h * SCALE * hScale, z);
      }));
      const flat = pts.map(ring => ring.map(p => new T.Vector2(p.x, -p.z)));
      const [first, ...holes] = flat;
      // The triangulator wants the outside counterclockwise and the holes clockwise
      const outer = T.ShapeUtils.isClockWise(first) ? (pts[0].reverse(), first.reverse()) : first;
      holes.forEach((hole, i) => { if (!T.ShapeUtils.isClockWise(hole)) { hole.reverse(); pts[i + 1].reverse(); } });
      const ordered = pts.flat();
      for (const [i0, i1, i2] of T.ShapeUtils.triangulateShape(outer, holes)) {
        const a = ordered[i0], p1 = ordered[i1], p2 = ordered[i2];
        const nrm = p1.clone().sub(a).cross(p2.clone().sub(a)).normalize();
        if (nrm.y <= 0) continue;
        pushTri(a.x, a.y, a.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, nrm.x, nrm.y, nrm.z, rCol, rCol, rCol);
      }
      for (const ring of pts) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], c = ring[(i + 1) % ring.length];
          const len = Math.hypot(c.x - a.x, c.z - a.z);
          if (len < 1e-6) continue;
          const nx = -(c.z - a.z) / len, nz = (c.x - a.x) / len;
          pushTri(a.x, yBot, a.z, c.x, yBot, c.z, c.x, c.y, c.z, nx, 0, nz, wallBot, wallBot, wTop);
          pushTri(a.x, yBot, a.z, c.x, c.y, c.z, a.x, a.y, a.z, nx, 0, nz, wallBot, wTop, wTop);
        }
      }
    }
  };

  for (const b of state.buildings) {
    const ring = b.r;
    // e marks a county outline where the lidar shows bare ground
    if (!ring || ring.length < 3 || b.e) continue;
    let minE = Infinity;
    let maxE = -Infinity;
    const pts2 = [];
    const xz = [];
    for (const [xm, ym] of ring) {
      const e = sampleElevationM(xm, ym);
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
      const [x, z] = toXZ(xm, ym);
      xz.push([x, z]);
      pts2.push(new T.Vector2(x, -z));
    }

    // Ensure CCW in (x, -z) for consistent outward wall normals and upward roofs
    let area2 = 0;
    for (let i = 0; i < pts2.length; i++) {
      const a = pts2[i], c = pts2[(i + 1) % pts2.length];
      area2 += a.x * c.y - c.x * a.y;
    }
    if (area2 < 0) {
      pts2.reverse();
      xz.reverse();
    }

    // Sink foundation 4 m below lowest corner so steep-slope buildings never float
    const yBot = elevToY(minE - 4, f);
    const yTop = elevToY(maxE, f) + b.h * SCALE * hScale;
    const rCol = b.in ? roofPath : roofStd;
    const wTop = b.in ? wallPathTop : wallTop;

    if (b.f) {
      pushRoof(b.f, maxE, yBot, rCol, wTop);
      continue;
    }

    // No lidar roof: a flat box with an estimated height
    const tris = T.ShapeUtils.triangulateShape(pts2, []);
    for (const [i0, i1, i2] of tris) {
      const a = xz[i0], p1 = xz[i1], p2 = xz[i2];
      pushTri(a[0], yTop, a[1], p1[0], yTop, p1[1], p2[0], yTop, p2[1], 0, 1, 0, rCol, rCol, rCol);
    }

    // Extrude vertical facades with outward normals
    const n = xz.length;
    for (let i = 0; i < n; i++) {
      const [x0, z0] = xz[i];
      const [x1, z1] = xz[(i + 1) % n];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      // For CCW in (x, -z), outward normal in (x, z) is (-dz/len, dx/len)
      const nx = -dz / len;
      const nz = dx / len;
      pushTri(x0, yBot, z0, x1, yBot, z1, x1, yTop, z1, nx, 0, nz, wallBot, wallBot, wTop);
      pushTri(x0, yBot, z0, x1, yTop, z1, x0, yTop, z0, nx, 0, nz, wallBot, wTop, wTop);
    }
  }

  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(norm, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.74,
    metalness: 0.05
  });
  buildingsMesh = new T.Mesh(geo, mat);
  buildingsMesh.castShadow = true;
  buildingsMesh.receiveShadow = true;
  buildingsMesh.visible = state.showBuildings;
  buildingsMesh.renderOrder = 3;
  scene.add(buildingsMesh);
}

function buildLifts(f) {
  if (liftsGroup) {
    liftsGroup.traverse(o => {
      if (o.isLineSegments2) disposeLineSegments2(o);
      else if (o.geometry) { o.geometry.dispose(); o.material.dispose(); }
    });
    scene.remove(liftsGroup);
    liftsGroup = null;
  }
  const lifts = state.context.lifts;
  if (!lifts?.length) return;

  liftsGroup = new T.Group();
  const chairVerts = [];
  const tramVerts = [];
  const towerVerts = [];

  for (const lift of lifts) {
    const isTram = /tram/i.test(lift.type || lift.name || "");
    const clearY = isTram ? 0.024 : 0.015;
    for (const line of lift.lines) {
      const target = isTram ? tramVerts : chairVerts;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(dist / 35));
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const t1 = (s + 1) / steps;
          const p0 = worldPoint(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, clearY, f);
          const p1 = worldPoint(a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, clearY, f);
          target.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
        }
        // Subtle tower verticals along chairlift spans
        const towers = isTram ? 2 : Math.max(1, Math.floor(dist / 190));
        for (let t = 0; t <= towers; t++) {
          const u = t / Math.max(1, towers);
          const xm = a[0] + (b[0] - a[0]) * u;
          const ym = a[1] + (b[1] - a[1]) * u;
          const g = worldPoint(xm, ym, 0.001, f);
          towerVerts.push(g.x, g.y, g.z, g.x, g.y + clearY, g.z);
        }
      }
    }
  }

  if (chairVerts.length) {
    liftsGroup.add(makeLineSegments2(chairVerts, 0x20384f, 1.35, 0.78, 3));
  }
  if (tramVerts.length) {
    liftsGroup.add(makeLineSegments2(tramVerts, 0x0f2030, 2.8, 0.9, 4));
    liftsGroup.add(makeLineSegments2(tramVerts, 0xbde0ff, 1.4, 0.95, 4));
  }
  if (towerVerts.length) {
    const tGeo = new T.BufferGeometry();
    tGeo.setAttribute("position", new T.Float32BufferAttribute(towerVerts, 3));
    const tObj = new T.LineSegments(
      tGeo,
      new T.LineBasicMaterial({ toneMapped: false, color: 0x1d3145, transparent: true, opacity: 0.75 })
    );
    tObj.renderOrder = 3;
    liftsGroup.add(tObj);
  }
  liftsGroup.visible = state.showLifts;
  scene.add(liftsGroup);
}

function buildLakes(f) {
  if (lakesGroup) {
    lakesGroup.traverse(o => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } });
    scene.remove(lakesGroup);
    lakesGroup = null;
  }
  const lakes = state.context.lakes;
  if (!lakes?.length) return;

  const pos = [];
  const norm = [];
  const rimVerts = [];
  for (const lake of lakes) {
    for (const ring of lake.rings) {
      if (ring.length < 4) continue;
      const pts2 = [];
      const xz = [];
      let sumE = 0;
      const m = ring.length - 1;
      for (let i = 0; i < m; i++) {
        const [xm, ym] = ring[i];
        sumE += sampleElevationM(xm, ym);
        const [x, z] = toXZ(xm, ym);
        xz.push([x, z]);
        pts2.push(new T.Vector2(x, -z));
      }
      let area2 = 0;
      for (let i = 0; i < pts2.length; i++) {
        const a = pts2[i], c = pts2[(i + 1) % pts2.length];
        area2 += a.x * c.y - c.x * a.y;
      }
      if (area2 < 0) {
        pts2.reverse();
        xz.reverse();
      }
      // Lift lake plane slightly above averaged rim so the frozen basin never clips the mesh
      const y = elevToY(Math.max(lake.elev_m, sumE / m) + 3.5, f);
      const tris = T.ShapeUtils.triangulateShape(pts2, []);
      for (const [i0, i1, i2] of tris) {
        const a = xz[i0], b = xz[i1], c = xz[i2];
        pos.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1]);
        norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      }
      for (let i = 0; i < xz.length; i++) {
        const a = xz[i], b = xz[(i + 1) % xz.length];
        rimVerts.push(a[0], y + 0.002, a[1], b[0], y + 0.002, b[1]);
      }
    }
  }
  if (!pos.length) return;

  lakesGroup = new T.Group();
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new T.Float32BufferAttribute(norm, 3));
  const mesh = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({
      color: 0x89bad2,
      roughness: 0.34,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1
    })
  );
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  lakesGroup.add(mesh);

  const rimGeo = new T.BufferGeometry();
  rimGeo.setAttribute("position", new T.Float32BufferAttribute(rimVerts, 3));
  const rim = new T.LineSegments(
    rimGeo,
    new T.LineBasicMaterial({ toneMapped: false, color: 0x3b6782, transparent: true, opacity: 0.72 })
  );
  rim.renderOrder = 2;
  lakesGroup.add(rim);
  scene.add(lakesGroup);
}

function buildOverlays() {
  if (roadsGroup) {
    roadsGroup.traverse(o => { if (o.isLineSegments2) disposeLineSegments2(o); });
    scene.remove(roadsGroup);
  }
  if (zonesGroup) {
    zonesGroup.traverse(o => { if (o.isLineSegments2) disposeLineSegments2(o); });
    scene.remove(zonesGroup);
  }
  if (resortsGroup) {
    resortsGroup.traverse(o => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } });
    scene.remove(resortsGroup);
  }

  const f = exag();

  buildLakes(f);
  buildBuildings(f);
  buildLifts(f);

  // SR-210 and SR-190 highways with dark casing for contrast across snow & paths
  roadsGroup = new T.Group();
  const roadLines = [...state.context.roads["SR-210"], ...state.context.roads["SR-190"]];
  // Casing and centerline share one drape, so they cannot separate at low angles
  const roadVerts = buildDrapedPositions(roadLines, DRAPE_LIFT, DRAPE_SEG_M, f);
  roadsGroup.add(makeLineSegments2(roadVerts, 0x091017, 4.6, 0.95, 3));
  roadsGroup.add(makeLineSegments2(roadVerts, 0xffd166, 2.3, 1.0, 4));
  // Mill Creek Canyon Road is a thinner white line, since it is not a state highway
  const localVerts = buildDrapedPositions(state.context.roads[MILL_CREEK_ROAD], DRAPE_LIFT, DRAPE_SEG_M, f);
  roadsGroup.add(makeLineSegments2(localVerts, 0x091017, 3.6, 0.9, 3));
  roadsGroup.add(makeLineSegments2(localVerts, 0xf4f1e8, 1.6, 1.0, 4));
  scene.add(roadsGroup);

  // UDOT official No Parking Zones
  zonesGroup = new T.Group();
  const zoneLines = state.context.noParking.flatMap(z => z.lines);
  const zoneVerts = buildDrapedPositions(zoneLines, DRAPE_LIFT * 1.2, DRAPE_SEG_M, f);
  zonesGroup.add(makeLineSegments2(zoneVerts, 0x1e0808, 6.2, 0.85, 5));
  zonesGroup.add(makeLineSegments2(zoneVerts, 0xff6b6b, 3.6, 0.98, 6));
  zonesGroup.visible = state.showZones;
  scene.add(zonesGroup);

  // Subtle ski resort boundaries
  resortsGroup = new T.Group();
  const resortVerts = buildDrapedPositions(state.context.resorts.flatMap(r => r.rings), DRAPE_LIFT * 0.8, DRAPE_SEG_M * 2, f);
  const rGeo = new T.BufferGeometry();
  rGeo.setAttribute("position", new T.Float32BufferAttribute(resortVerts, 3));
  // Dashed slate boundaries read on white snow without competing with the paths
  const rLine = new T.LineSegments(
    rGeo,
    new T.LineDashedMaterial({ toneMapped: false, color: 0x2b4560, dashSize: 0.09, gapSize: 0.06, transparent: true, opacity: 0.75, depthWrite: false })
  );
  rLine.computeLineDistances();
  rLine.renderOrder = 2;
  resortsGroup.add(rLine);
  scene.add(resortsGroup);

  rebuildHoveredHighlight();
  rebuildSelectedHighlight();
  buildLabels();
  buildDriveOverlay();
  drive?.rebuild();
}

// The part of the road already driven, and a marker at the current point
function buildDriveOverlay() {
  if (driveGroup) {
    driveGroup.traverse(o => {
      if (o.isLineSegments2) disposeLineSegments2(o);
      else if (o.geometry) { o.geometry.dispose(); o.material.dispose(); }
    });
    scene.remove(driveGroup);
    driveGroup = null;
  }
  if (!drive?.active) return;
  driveGroup = new T.Group();
  // One segment per route sample, so the instance count is the distance driven
  const verts = buildDrapedPositions([drive.samples], DRAPE_LIFT * 1.6, Infinity);
  driveLine = makeLineSegments2(verts, 0xffffff, 5, 1, 7);
  driveLine.geometry.instanceCount = 0;
  const dot = (radius, color, order) => {
    const mesh = new T.Mesh(
      new T.SphereGeometry(radius, 20, 14),
      new T.MeshBasicMaterial({ toneMapped: false, color, transparent: true, depthTest: false })
    );
    mesh.renderOrder = order;
    return mesh;
  };
  driveDot = new T.Group();
  driveDot.add(dot(0.042, 0x0a121b, 14), dot(0.029, 0xffd166, 15));
  driveGroup.add(driveLine, driveDot);
  scene.add(driveGroup);
}

function setupDrive() {
  drive = createDrive(state.context.drive, state.byId, {
    reducedMotion,
    worldPoint: (xm, ym) => worldPoint(xm, ym, 0.02),
    elevationM: sampleElevationM,
    terrainY: (x, z) => terrainHeightAt(x, z, exag()),
    aspectWord: aspect => ASPECT_WORDS[aspect],
    markerAngle() {
      const h = canvas.clientHeight || 1;
      const open = (h - $(".hud-bottom").offsetHeight - 16) / h;
      return Math.atan((2 * 0.86 * open - 1) * Math.tan(T.MathUtils.degToRad(perspCam.fov / 2)) / perspCam.zoom);
    },
    getCamera: () => ({ eye: camera.position.clone(), target: activeControls.target.clone() }),
    moveCamera(eye, target, ground, driven) {
      camera.position.copy(eye);
      activeControls.target.copy(target);
      driveDot.position.copy(ground);
      driveLine.geometry.instanceCount = driven;
      // OrbitControls renders through its change event when the view moved
      if (!activeControls.update()) render();
    },
    setLit(lit, now) {
      state.driveLit = lit;
      terrainUniforms.uHoveredId.value = now ?? -1;
      updatePaletteTexture();
    },
    // Moving along the road takes the camera back from any path the reader opened
    onMove() {
      stopCameraAnim();
      if (state.selectedId) selectPath(null);
    },
    onStart() {
      stopCameraAnim();
      switchCamera(false);
      clearFilters();
      if (!state.showPaths) $("#toggle-paths").click();
      $("[data-mode=highway]").click();
      markView("custom");
      $("#view-title").textContent = "Driving up Little Cottonwood on SR-210";
      $("#layers").open = false;
      $("#stage").classList.add("driving");
      buildDriveOverlay();
      if (matchMedia("(max-width: 960px)").matches) $("#stage").scrollIntoView({ block: "start" });
    },
    onStop() {
      $("#stage").classList.remove("driving");
      buildDriveOverlay();
      render();
    }
  });
  $("#start-drive").onclick = () => {
    drive.stop();
    selectPath(null);
    drive.start();
    (reducedMotion.matches ? $("#drive-next") : $("#drive-play")).focus({ preventScroll: true });
  };
  $("#drive-exit").onclick = () => {
    applyPreset("lcc");
    $("#start-drive").focus({ preventScroll: true });
  };
}

// Hover is drawn in the terrain shader from the edge texture; nothing to rebuild here
function rebuildHoveredHighlight() {}

function rebuildSelectedHighlight() {
  if (selectedGroup) {
    selectedGroup.traverse(o => {
      if (o.isLineSegments2) disposeLineSegments2(o);
      else if (o.geometry) { o.geometry.dispose(); o.material.dispose(); }
    });
    scene.remove(selectedGroup);
    selectedGroup = null;
  }
  activeCenterlinePts = [];
  pulseDot = null;
  crownDot = null;
  runoutDot = null;

  if (!state.showPaths || !state.selectedId) {
    syncSelectedLabel();
    return;
  }
  const p = state.byId.get(state.selectedId);
  if (!p) return;

  const f = exag();
  selectedGroup = new T.Group();

  // Outer dark halo + crisp luminous ring outline (visible even for overlapped paths)
  const vertsRing = buildDrapedPositions(p.rings, DRAPE_LIFT * 1.3, DRAPE_SEG_M, f);
  selectedGroup.add(makeLineSegments2(vertsRing, 0x091119, 5.2, 0.9, 9));
  selectedGroup.add(makeLineSegments2(vertsRing, 0xffffff, 2.6, 1.0, 10));

  // Steepest-descent centerline ribbon
  const cl = p.centerline;
  if (cl.length >= 2) {
    activeCenterlinePts = cl.map(pt => worldPoint(pt[0], pt[1], DRAPE_LIFT * 2, f));
    const clVerts = buildDrapedPositions([cl.map(pt => [pt[0], pt[1]])], DRAPE_LIFT * 1.6, DRAPE_SEG_M, f);
    selectedGroup.add(makeLineSegments2(clVerts, 0x091119, 4.4, 0.78, 10));
    selectedGroup.add(makeLineSegments2(clVerts, 0x8be2ff, 2.2, 0.96, 11));

    // Crown (top) & runout (bottom) markers
    crownDot = new T.Mesh(
      new T.SphereGeometry(0.031, 16, 12),
      new T.MeshBasicMaterial({ toneMapped: false, color: 0xffd166 })
    );
    crownDot.position.copy(activeCenterlinePts[0]);
    crownDot.renderOrder = 12;

    runoutDot = new T.Mesh(
      new T.SphereGeometry(0.029, 16, 12),
      new T.MeshBasicMaterial({ toneMapped: false, color: p.intersects_highway ? 0xff6b6b : 0x7fd4ff })
    );
    runoutDot.position.copy(activeCenterlinePts.at(-1));
    runoutDot.renderOrder = 12;

    pulseDot = new T.Mesh(
      new T.SphereGeometry(0.023, 16, 12),
      new T.MeshBasicMaterial({ toneMapped: false, color: 0xffffff, transparent: true, opacity: 0.95 })
    );
    pulseDot.position.copy(activeCenterlinePts[0]);
    pulseDot.renderOrder = 13;
    pulseDot.visible = !reducedMotion.matches;

    selectedGroup.add(crownDot, runoutDot, pulseDot);
  }

  scene.add(selectedGroup);
  pulsePhase = 0;
  updatePulseVisibility();
  syncSelectedLabel();
}

// Clicking the map opens this card beside the clicked point; it follows the ground as the view moves
function updatePopup() {
  const card = $("#path-popup");
  const p = state.popup && state.showPaths ? state.byId.get(state.selectedId) : null;
  if (!p) {
    card.hidden = true;
    $("#popup-anchor").hidden = true;
    return;
  }
  card.style.setProperty("--sw", colorForPath(p));
  $("#popup-title").textContent = p.name;
  $("#popup-where").textContent = `${p.canyon} · ${crossingText(p)}`;
  $("#popup-drop").textContent = `${fmtNum(p.drop_ft)} ft`;
  $("#popup-slope").textContent = `${p.start_slope_mean.toFixed(0)}°`;
  const aspect = ASPECT_WORDS[p.aspect];
  $("#popup-aspect").textContent = aspect[0].toUpperCase() + aspect.slice(1);

  const source = [];
  if (p.size_class) source.push(`Size: ${p.size_class.toLowerCase()}`);
  if (p.return_interval) source.push(`Slides: ${p.return_interval.toLowerCase()}`);
  $("#popup-source").textContent = source.join(" · ");

  card.hidden = false;
  positionPopup();
}

function closePopup() {
  if (!state.popup) return;
  const hadFocus = $("#path-popup").contains(document.activeElement);
  state.popup = null;
  updatePopup();
  syncSelectedLabel();
  if (hadFocus) canvas.focus({ preventScroll: true });
}

const popupPoint = new T.Vector3();
function positionPopup() {
  if (!state.popup) return;
  const card = $("#path-popup");
  const anchor = $("#popup-anchor");
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const ground = worldPoint(state.popup.xm, state.popup.ym, 0.02);
  popupPoint.copy(ground).project(camera);
  const sx = (popupPoint.x + 1) * w / 2;
  const sy = (1 - popupPoint.y) * h / 2;
  const visible = popupPoint.z > -1 && popupPoint.z < 1 && sx > 0 && sx < w && sy > 0 && sy < h && !isOccluded(ground);
  anchor.hidden = !visible;
  anchor.style.left = `${sx}px`;
  anchor.style.top = `${sy}px`;

  // Narrow maps dock the card above the controls instead of covering the path
  const docked = w < 600;
  card.classList.toggle("docked", docked);
  const botSafe = $(".hud-bottom").offsetHeight + 24;
  card.style.visibility = visible || docked ? "" : "hidden";
  if (docked) {
    card.style.left = "";
    card.style.top = "";
    card.style.bottom = `${botSafe - 8}px`;
    return;
  }
  const cw = card.offsetWidth;
  const ch = card.offsetHeight;
  const gap = 20;
  // Sit beside the whole path when there is room, otherwise beside the clicked point
  let minX = sx;
  let maxX = sx;
  for (const ring of state.byId.get(state.selectedId).rings) {
    for (const [xm, ym] of ring) {
      popupPoint.copy(worldPoint(xm, ym)).project(camera);
      if (Math.abs(popupPoint.z) > 1) continue;
      const x = (popupPoint.x + 1) * w / 2;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
  }
  const fits = x => x >= 12 && x + cw <= w - 12;
  const left = [maxX + gap, minX - gap - cw, sx + gap, sx - gap - cw].find(fits) ?? 12;
  card.style.bottom = "";
  card.style.left = `${left}px`;
  card.style.top = `${T.MathUtils.clamp(sy - ch / 2, 66, Math.max(66, h - botSafe - ch))}px`;
}

// A callout at the top of the selected path, placed with the other labels
function syncSelectedLabel() {
  const old = labelEntries.findIndex(e => e.cls === "selected");
  if (old >= 0) {
    labelEntries[old].el.remove();
    labelEntries[old].line.remove();
    labelEntries.splice(old, 1);
  }
  const p = state.selectedId && state.showPaths && !state.popup ? state.byId.get(state.selectedId) : null;
  if (!p || !activeCenterlinePts.length) {
    positionLabels();
    return;
  }
  const el = document.createElement("span");
  el.className = "selected";
  el.style.setProperty("--sw", colorForPath(p));
  el.textContent = p.name;
  const s = document.createElement("small");
  s.textContent = `${fmtNum(p.drop_ft)} ft · ${p.start_slope_mean.toFixed(0)}° ${p.aspect}`;
  el.append(s);
  $("#labels").append(el);
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.classList.add("selected");
  $("#leaders").append(line);
  labelEntries.unshift({ el, line, text: p.name, point: activeCenterlinePts[0].clone(), cls: "selected", priority: -1 });
  positionLabels();
}

function buildLabels() {
  const wrap = $("#labels");
  const svg = $("#leaders");
  wrap.querySelectorAll("span").forEach(el => el.remove());
  svg.replaceChildren();
  labelEntries = [];

  const f = exag();
  const add = (text, sub, xm, ym, cls, priority, lift = 0.08) => {
    const el = document.createElement("span");
    el.className = cls;
    el.textContent = text;
    if (sub) {
      const s = document.createElement("small");
      s.textContent = sub;
      el.append(s);
    }
    wrap.append(el);
    const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.append(line);
    labelEntries.push({ el, line, text, point: worldPoint(xm, ym, lift, f), cls, priority });
  };

  // Key peaks (priority 1 = always prefer, 2 = show when zoomed/room permits)
  const corePeaks = new Set([
    "Mount Superior", "Twin Peaks (Broad Fork)", "Lone Peak",
    "Mount Raymond", "Kessler Peak", "Gobblers Knob",
    "Mount Olympus", "Clayton Peak", "Storm Mountain", "Mount Baldy"
  ]);
  for (const pk of state.context.peaks) {
    const ft = Math.round(pk.elev_m * 3.28084).toLocaleString("en-US") + "′";
    const short = pk.name === "Twin Peaks (Broad Fork)" ? "Twin Peaks" : pk.name;
    add(short, ft, pk.x, pk.y, "peak", corePeaks.has(pk.name) ? 1 : 3, 0.09);
  }

  // Ski resorts
  for (const r of state.context.resorts) {
    add(r.name, null, r.label[0], r.label[1], "resort", 0, 0.14);
  }

  // Highway shields placed at clean canyon midpoints sampled from actual UGRC road vertices
  const pickRoadPt = (key, targetX) => {
    const segs = state.context.roads[key];
    let best = null;
    let bestD = Infinity;
    for (const seg of segs) {
      for (const pt of seg) {
        const d = Math.abs(pt[0] - targetX);
        if (d < bestD) { bestD = d; best = pt; }
      }
    }
    return best;
  };
  const pt210 = pickRoadPt("SR-210", 6200);
  const pt190 = pickRoadPt("SR-190", 6500);
  if (pt210) add("SR-210", null, pt210[0], pt210[1], "highway", 0, 0.12);
  if (pt190) add("SR-190", null, pt190[0], pt190[1], "highway", 0, 0.12);
  const ptMill = pickRoadPt(MILL_CREEK_ROAD, 5400);
  if (ptMill) add("Mill Creek Canyon", null, ptMill[0], ptMill[1], "road", 0, 0.12);

  labelEntries.sort((a, b) => a.priority - b.priority);
  syncSelectedLabel();
}

function isOccluded(targetPoint) {
  if (state.ortho) return false;
  const start = camera.position;
  const half = state.meta.spanM / 2;
  const f = exag();
  // Fine enough that a narrow ridge just in front of the point still hides it
  const steps = 160;
  for (let i = 4; i < steps - 1; i++) {
    const t = i / steps;
    const x = start.x + (targetPoint.x - start.x) * t;
    const y = start.y + (targetPoint.y - start.y) * t;
    const z = start.z + (targetPoint.z - start.z) * t;
    const xm = x / SCALE + half;
    const ym = half - z / SCALE;
    if (xm < 0 || xm > state.meta.spanM || ym < 0 || ym > state.meta.spanM) continue;
    const terrainY = elevToY(sampleElevationM(xm, ym), f);
    if (terrainY > y + 0.035) return true;
  }
  return false;
}

function positionLabels() {
  const wrap = $("#labels");
  wrap.hidden = !state.showLabels;
  if (!state.showLabels) return;

  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;

  const topSafe = 70;
  const botSafe = $(".hud-bottom").offsetHeight + 28;
  const overview = state.ortho ? camera.zoom < 1.6 : camera.position.distanceTo(activeControls.target) > 22;
  const limit = w < 600 ? 4 : overview ? 9 : 10;
  const placed = [];
  const card = $("#path-popup");
  const cardShown = !card.hidden && card.style.visibility !== "hidden";
  const covered = (cardShown ? [card, $("#north")] : [$("#north")])
    .map(el => [el.offsetLeft, el.offsetTop, el.offsetLeft + el.offsetWidth, el.offsetTop + el.offsetHeight]);
  const isCovered = (x, y, halfW) => covered.some(([left, top, right, bottom]) =>
    x + halfW > left && x - halfW < right && y + 12 > top && y - 12 < bottom);
  const tmp = new T.Vector3();
  const trace = activeCenterlinePts.map(pt => {
    tmp.copy(pt).project(camera);
    return [(tmp.x + 1) * w / 2, (1 - tmp.y) * h / 2];
  });

  // Near the middle of the view, a local peak outranks a distant resort
  const rank = item => item.priority * 4 + Math.hypot(item.point.x - activeControls.target.x, item.point.z - activeControls.target.z);
  const entries = overview ? labelEntries : [...labelEntries].sort((a, b) =>
    (b.cls === "selected") - (a.cls === "selected") || rank(a) - rank(b));
  for (const item of entries) {
    tmp.copy(item.point).project(camera);
    const sx = (tmp.x + 1) * 0.5 * w;
    const sy = (1 - tmp.y) * 0.5 * h;
    item.el.hidden = true;
    item.line.setAttribute("d", "");

    if (placed.length >= limit) continue;
    if (overview && item.cls !== "selected" && !overviewLabels.has(item.text)) continue;
    if (tmp.z < -1 || tmp.z > 1 || sx < 24 || sx > w - 24 || sy < topSafe || sy > h - botSafe) {
      continue;
    }
    if (isOccluded(item.point)) continue;
    const halfW = Math.max(26, item.el.textContent.length * 3.4 + 10);
    const offsets = item.cls === "selected" ? [-34, 34, -56, 56] : item.cls === "highway" || item.cls === "road" ? [0, -18, 18] : item.cls === "resort" ? [-22, 22, -38] : [-24, -42, 24, 42];
    let hit = null;
    for (const dy of offsets) {
      const lx = T.MathUtils.clamp(sx, halfW + 8, w - halfW - 8);
      const ly = sy + dy;
      if (ly < topSafe || ly > h - botSafe || isCovered(lx, ly, halfW)) continue;
      if (item.cls !== "selected" && trace.some(([x, y]) => Math.abs(x - lx) < halfW + 9 && Math.abs(y - ly) < 21)) continue;
      if (placed.some(([px, py, pw]) => Math.abs(px - lx) < pw + halfW + 4 && Math.abs(py - ly) < 30)) continue;
      hit = [lx, ly];
      break;
    }
    if (!hit) continue;
    placed.push([hit[0], hit[1], halfW]);
    item.el.hidden = false;
    item.el.style.left = `${hit[0]}px`;
    item.el.style.top = `${hit[1]}px`;
    if (Math.hypot(hit[0] - sx, hit[1] - sy) > 8) {
      item.line.setAttribute("d", `M${hit[0].toFixed(1)},${hit[1].toFixed(1)} L${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
  }
}

function updateCompassAndScale() {
  // Project grid north (0, 0, -1) into camera screen space
  const northWorld = new T.Vector3(0, 0, -1).transformDirection(camera.matrixWorldInverse);
  const angle = Math.atan2(northWorld.x, northWorld.y);
  $("#north i").style.transform = `rotate(${angle}rad)`;

  const scaleBar = $("#scale-bar");
  if (!state.ortho) {
    scaleBar.hidden = true;
    return;
  }
  scaleBar.style.bottom = `${$(".hud-bottom").offsetHeight + 20}px`;
  const worldSpan = (orthoCam.right - orthoCam.left) / orthoCam.zoom;
  const pxPerKm = canvas.clientWidth / worldSpan;
  const targetPx = Math.min(130, canvas.clientWidth * 0.22);
  const candidates = [0.1, 0.2, 0.5, 1, 2, 5, 10];
  let km = 5;
  for (const c of candidates) {
    if (c * pxPerKm <= targetPx) km = c;
  }
  scaleBar.hidden = false;
  $("#scale-label").textContent = km < 1 ? `${km * 1000} m` : `${km} km (${(km * 0.62137).toFixed(1)} mi)`;
  $("#scale-rule").style.width = `${Math.round(km * pxPerKm)}px`;
}

function render() {
  if (!renderer || !camera) return;
  // Labels and the card project through the camera, which three.js only refreshes on draw
  camera.updateMatrixWorld();
  positionPopup();
  positionLabels();
  updateCompassAndScale();
  renderer.render(scene, camera);
}

// Drive OrbitControls damping on demand so motion feels fluid with zero idle CPU
function startDampingLoop() {
  if (dampRaf || reducedMotion.matches) return;
  const prevPos = camera.position.clone();
  const prevTgt = activeControls.target.clone();
  let stillFrames = 0;
  function step() {
    dampRaf = null;
    if (!activeControls.enableDamping) return;
    activeControls.update();
    const moved = prevPos.distanceToSquared(camera.position) + prevTgt.distanceToSquared(activeControls.target);
    prevPos.copy(camera.position);
    prevTgt.copy(activeControls.target);
    render();
    if (moved > 1e-8) {
      stillFrames = 0;
      dampRaf = requestAnimationFrame(step);
    } else if (++stillFrames < 3) {
      dampRaf = requestAnimationFrame(step);
    }
  }
  dampRaf = requestAnimationFrame(step);
}

function updateSun() {
  if (!state.sunMode) {
    // Match Eduard 3 m northwest lighting (az 315 deg, alt 45 deg) so 3D buildings align with relief
    const az = 315 * Math.PI / 180;
    const alt = 45 * Math.PI / 180;
    sunLight.position.set(
      Math.sin(az) * Math.cos(alt),
      Math.sin(alt),
      -Math.cos(az) * Math.cos(alt)
    ).multiplyScalar(45);
    sunLight.color.set("#fff7ec");
    sunLight.intensity = 2.35;
    if (hemiLight) {
      hemiLight.color.set(0xd8ebff);
      hemiLight.groundColor.set(0x526982);
      hemiLight.intensity = 1.65;
    }
    renderer.shadowMap.needsUpdate = true;
    return;
  }

  const { az, alt } = sunPosition(state.sunMinutes);
  const lit = Math.max(alt, 0.035);
  sunLight.position.set(
    Math.sin(az) * Math.cos(lit),
    Math.sin(lit),
    -Math.cos(az) * Math.cos(lit)
  ).multiplyScalar(45);
  const warmth = T.MathUtils.smoothstep(alt, 0.02, 0.42);
  sunLight.color.lerpColors(SUN_LOW, SUN_HIGH, warmth);
  sunLight.intensity = 1.2 + 2.3 * warmth;
  if (hemiLight) {
    hemiLight.color.set(0xd4e8ff);
    hemiLight.groundColor.set(0x49617d);
    hemiLight.intensity = 1.55;
  }
  renderer.shadowMap.needsUpdate = true;

  const deg = Math.round(T.MathUtils.radToDeg(alt));
  const bearing = COMPASS_16[Math.round(T.MathUtils.radToDeg(az) / 22.5) % 16];
  const time = clockLabel(state.sunMinutes);
  $("#sun-label").textContent = `${time} · ${deg}° ${bearing}`;
  $("#sun-time").value = String(state.sunMinutes);
  $("#sun-time").setAttribute("aria-valuetext", `${time}, sun ${deg} degrees above the horizon to the ${bearing}`);
}

let sunTexturesRequested = false;

function ensureSunTextures() {
  if (sunTexturesRequested) return;
  sunTexturesRequested = true;
  const loader = new T.TextureLoader();
  Promise.all(["terrain-nx.webp", "terrain-nz.webp", "terrain-ao.webp"].map(n => loader.loadAsync(texName(n)))).then(([nxTex, nzTex, aoTex]) => {
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    dataTexture(nxTex).anisotropy = aniso;
    dataTexture(nzTex).anisotropy = aniso;
    // The material's aoMap samples .r, so R8 works here too
    dataTexture(aoTex);
    terrainUniforms.uNx.value.dispose();
    terrainUniforms.uNz.value.dispose();
    terrainUniforms.uNx.value = nxTex;
    terrainUniforms.uNz.value = nzTex;
    terrainMesh.material.aoMap = aoTex;
    render();
  }).catch(err => {
    console.error(err);
    sunTexturesRequested = false;
  });
}

function setSunMode(on) {
  state.sunMode = on;
  if (on) ensureSunTextures();
  terrainUniforms.uSunMode.value = on ? 1 : 0;
  // Tone mapping only helps the lit view; the relief view keeps its whites
  renderer.toneMapping = on ? T.NeutralToneMapping : T.NoToneMapping;
  terrainMesh.material.needsUpdate = true;
  updateSun();
  $("#sun-btn").setAttribute("aria-pressed", String(on));
  $("#sun-control").hidden = !on;
  render();
}

function ensureSlopeTexture() {
  if (slopeRequested) return;
  slopeRequested = true;
  new T.TextureLoader().loadAsync(texName("slope.webp")).then(tex => {
    dataTexture(tex, T.RedFormat, { mipmaps: false });
    terrainUniforms.uSlope.value.dispose();
    terrainUniforms.uSlope.value = tex;
    render();
  }).catch(err => {
    console.error(err);
    slopeRequested = false;
  });
}

// The ground can be the drawn relief or one of two dated photos, loaded on first use
const photoTextures = {};

function setGround(name) {
  state.ground = name;
  for (const button of document.querySelectorAll("[data-ground]")) {
    button.setAttribute("aria-pressed", String(button.dataset.ground === name));
  }
  const credit = $("#photo-credit");
  credit.hidden = name === "relief";
  if (name === "relief") {
    terrainUniforms.uShowPhoto.value = 0;
    render();
    return;
  }
  credit.textContent = GROUND_PHOTOS[name].credit;
  photoTextures[name] ??= new T.TextureLoader().loadAsync(texName(GROUND_PHOTOS[name].file)).then(tex => {
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return tex;
  });
  photoTextures[name].then(tex => {
    // The reader may have picked another ground while this one loaded
    if (state.ground !== name) return;
    terrainUniforms.uPhoto.value = tex;
    terrainUniforms.uShowPhoto.value = 1;
    render();
  }).catch(err => {
    console.error(err);
    delete photoTextures[name];
    if (state.ground === name) {
      setGround("relief");
      credit.textContent = "The photo did not load. Select it again to retry.";
      credit.hidden = false;
    }
  });
}

function setExaggeration(index) {
  state.exagIndex = index;
  const f = exag();
  $("#relief-btn").textContent = `Relief ${f}×`;
  terrainMesh.scale.y = f;
  terrainUniforms.uExag.value = f;
  renderer.shadowMap.needsUpdate = true;
  skirtMesh.scale.y = f;
  rimLine.scale.y = f;
  buildOverlays();
  render();
}

function stopCameraAnim() {
  if (cameraAnim) {
    cancelAnimationFrame(cameraAnim);
    cameraAnim = null;
  }
}

function animateCamera(toPos, toTarget, duration = 650) {
  stopCameraAnim();
  const startPos = camera.position.clone();
  const startTarget = activeControls.target.clone();
  const endPos = new T.Vector3(...toPos);
  const endTarget = new T.Vector3(...toTarget);

  if (reducedMotion.matches || duration <= 0) {
    camera.position.copy(endPos);
    activeControls.target.copy(endTarget);
    activeControls.update();
    render();
    return;
  }

  const t0 = performance.now();
  function step(now) {
    const u = T.MathUtils.clamp((now - t0) / duration, 0, 1);
    const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    camera.position.lerpVectors(startPos, endPos, e);
    activeControls.target.lerpVectors(startTarget, endTarget, e);
    activeControls.update();
    render();
    if (u < 1) cameraAnim = requestAnimationFrame(step);
    else cameraAnim = null;
  }
  cameraAnim = requestAnimationFrame(step);
}

function switchCamera(useOrtho) {
  if (state.ortho === useOrtho) return;
  state.ortho = useOrtho;
  if (terrainUniforms) terrainUniforms.uIsOrtho.value = useOrtho ? 1 : 0;
  perspControls.enabled = !useOrtho;
  orthoControls.enabled = useOrtho;
  camera = useOrtho ? orthoCam : perspCam;
  activeControls = useOrtho ? orthoControls : perspControls;
  updateOrthoFrustum();
}

function updateOrthoFrustum() {
  const w = canvas.clientWidth || 1;
  const h = canvas.clientHeight || 1;
  const span = Math.max(25.2 / w, 22.8 / Math.max(200, h - 212)) / 2;
  orthoCam.left = -w * span;
  orthoCam.right = w * span;
  orthoCam.top = h * span;
  orthoCam.bottom = -h * span;
  orthoCam.updateProjectionMatrix();
}

function markView(key) {
  state.preset = key;
  $("#place").value = key;
  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.preset === key));
  });
}

function applyPreset(key, instant = false) {
  clearHover();
  const preset = PRESETS[key];
  if (!preset) return;
  drive?.stop();
  markView(key);
  $("#view-title").textContent = `${preset.title}. ${preset.sub}`;
  $("#layers").open = false;

  switchCamera(preset.ortho);
  if (preset.ortho) {
    orthoCam.zoom = 1;
    orthoCam.updateProjectionMatrix();
  }
  animateCamera(preset.pos, preset.target, instant || preset.ortho ? 0 : 700);
}

function framePath(p) {
  if (!p) return;
  markView("custom");
  $("#view-title").textContent = p.name;
  const [x0, y0, x1, y1] = p._bbox;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const spanM = Math.max(x1 - x0, y1 - y0, 700);
  const f = exag();
  const target = worldPoint(cx, cy, 0.1, f);

  if (state.ortho) {
    orthoCam.zoom = T.MathUtils.clamp(22800 / (spanM * 2.4), 1, 9);
    orthoCam.updateProjectionMatrix();
    animateCamera([target.x, 38, target.z + 0.001], [target.x, 0.8, target.z], 600);
    return;
  }

  // Approach from the downslope side.
  const az = ((p.aspect_deg ?? 180) * Math.PI) / 180;
  const dist = T.MathUtils.clamp(spanM * SCALE * 2.8, 2.5, 11.5);
  const camX = target.x + Math.sin(az) * dist;
  const camZ = target.z - Math.cos(az) * dist; // north is -Z
  const camY = Math.max(target.y + dist * 0.56, 2.8);
  animateCamera([camX, camY, camZ], [target.x, target.y, target.z], 700);
}

function updateLegend() {
  const legend = $("#legend");
  const items = [];
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.setAttribute("aria-pressed", String(state.showPaths && button.dataset.mode === state.mode));
  }
  if (state.showPaths) {
    if (state.mode === "highway") {
      for (const road of ["SR-210", "SR-190"]) {
        const count = state.filtered.filter(p => p.intersects_highway && p.highway === road).length;
        if (count) items.push([`Crosses ${road} · ${count}`, HW_COLORS[road]]);
      }
      const shown = new Set(state.filtered.filter(p => !p.intersects_highway).map(p => p.canyon));
      for (const [name, c] of Object.entries(CANYONS)) {
        if (shown.has(name) && !c.other) items.push([name, c.color]);
      }
      if ([...shown].some(name => CANYONS[name].other)) items.push(["Neffs & Parleys", CANYONS["Neffs Canyon"].color]);
    } else if (state.mode === "slope") {
      items.push(...SLOPE_BANDS.map(b => [b.label, b.color]));
    } else {
      items.push(...Object.entries(ASPECT_COLORS));
    }
  }
  items.push(["State highway", "#ffd166", true], ["Canyon road", "#f4f1e8", true]);
  if (state.showZones) items.push(["UDOT no-parking", "#ff6b6b", true]);
  if (state.showBuildings) items.push(["Building overlap", "#d96b38"]);
  legend.replaceChildren(...items.map(([label, color, road]) => {
    const item = document.createElement("span");
    item.textContent = label;
    item.style.setProperty("--sw", color);
    if (road) item.className = "road-swatch";
    return item;
  }));
  $("#slope-legend").hidden = !state.showSlope;
}

function renderProfileSvg(p) {
  const svg = $("#profile-svg");
  const cap = $("#profile-caption");
  svg.replaceChildren();
  const ns = "http://www.w3.org/2000/svg";
  const add = (tag, attrs, parent = svg) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    parent.append(el);
    return el;
  };

  const pts = p.centerline.map(([, , elevation, d]) => ({ d, ft: elevation * 3.28084 }));
  const padL = 42, padR = 10, padT = 10, padB = 22;
  const plotW = 320 - padL - padR;
  const plotH = 118 - padT - padB;
  const maxD = pts.at(-1).d;
  const minFt = Math.floor((Math.min(...pts.map(q => q.ft)) - 150) / 500) * 500;
  const maxFt = Math.ceil((Math.max(...pts.map(q => q.ft)) + 150) / 500) * 500;
  const spanFt = Math.max(500, maxFt - minFt);

  const sx = d => padL + (d / maxD) * plotW;
  const sy = ft => padT + (1 - (ft - minFt) / spanFt) * plotH;

  // Grid ticks
  const stepFt = spanFt > 3000 ? 1500 : spanFt > 1600 ? 1000 : 500;
  for (let ft = minFt; ft <= maxFt; ft += stepFt) {
    const y = sy(ft);
    add("line", { x1: padL, y1: y, x2: 320 - padR, y2: y, stroke: "#1f3042", "stroke-width": 1 });
    add("text", { x: padL - 5, y: y + 3, "text-anchor": "end", fill: "#7d95ab", "font-size": 9 }).textContent =
      ft.toLocaleString("en-US");
  }

  // 30° reference angle from starting zone top
  const slope30 = Math.tan(Math.PI / 6) * 3.28084;
  const drop30Ft = Math.min(pts[0].ft - minFt, maxD * slope30);
  const endRefFt = pts[0].ft - drop30Ft;
  add("line", {
    x1: sx(0), y1: sy(pts[0].ft),
    x2: sx(drop30Ft / slope30), y2: sy(endRefFt),
    stroke: "#ffd166", "stroke-width": 1, "stroke-dasharray": "3 3", opacity: 0.7
  });

  // Area & stroke
  const lineD = pts.map((q, i) => `${i === 0 ? "M" : "L"}${sx(q.d).toFixed(1)},${sy(q.ft).toFixed(1)}`).join(" ");
  const areaD = `${lineD} L${sx(maxD).toFixed(1)},${padT + plotH} L${padL},${padT + plotH} Z`;
  const strokeCol = colorForPath(p);
  add("path", { d: areaD, fill: strokeCol, "fill-opacity": 0.24 });
  add("path", { d: lineD, fill: "none", stroke: strokeCol, "stroke-width": 2, "stroke-linejoin": "round" });

  // Upper-third starting zone divider marker
  const szFt = p.bottom_ft + (2 / 3) * p.drop_ft;
  const end = pts.findIndex(q => q.ft <= szFt);
  const a = pts[end - 1], b = pts[end];
  add("circle", { cx: sx(pts[0].d), cy: sy(pts[0].ft), r: 3, fill: "#ffd166" });
  if (a && b) {
    const d = a.d + (b.d - a.d) * (szFt - a.ft) / (b.ft - a.ft);
    add("circle", { cx: sx(d), cy: sy(szFt), r: 2.6, fill: "#ffffff", stroke: "#0d151e", "stroke-width": 1 });
  }

  // Distance axis labels
  add("text", { x: padL, y: 113, fill: "#7d95ab", "font-size": 9 }).textContent = "0 ft";
  add("text", { x: 320 - padR, y: 113, "text-anchor": "end", fill: "#7d95ab", "font-size": 9 }).textContent =
    `${Math.round(maxD * 3.28084).toLocaleString("en-US")} ft run`;

  cap.textContent = "The dashed line shows 30°. The white dot marks the base of the upper third by elevation.";
}

function updateInspector() {
  const p = state.selectedId ? state.byId.get(state.selectedId) : null;
  const badges = $("#path-badges");
  badges.replaceChildren();
  $(".inspector").hidden = !p;
  if (!p) return;

  const bCanyon = document.createElement("span");
  bCanyon.className = "badge";
  bCanyon.textContent = p.canyon;
  badges.append(bCanyon);

  const bHw = document.createElement("span");
  bHw.className = "badge " + (p.highway === "SR-210" ? "sr210" : p.highway === "SR-190" ? "sr190" : "no-crossing");
  bHw.textContent = crossingText(p);
  badges.append(bHw);

  if (p.named) {
    const bId = document.createElement("span");
    bId.className = "badge";
    bId.textContent = `#${p.id}`;
    badges.append(bId);
  }

  $("#path-title").textContent = p.name;
  $("#m-top").textContent = `${fmtNum(p.top_ft)} ft (${fmtNum(p.top_m)} m)`;
  $("#m-bottom").textContent = `${fmtNum(p.bottom_ft)} ft (${fmtNum(p.bottom_m)} m)`;
  $("#m-drop").textContent = `${fmtNum(p.drop_ft)} ft (${fmtNum(p.drop_m)} m)`;
  $("#m-slope").textContent = `${p.start_slope_mean.toFixed(1)}° / ${p.start_slope_p90.toFixed(1)}°`;
  $("#m-aspect").textContent = `${p.aspect} (${Math.round(p.aspect_deg)}°)`;
  $("#m-length").textContent = `${fmtNum(p.slope_len_m)} m · α ${p.alpha_deg.toFixed(1)}°`;

  const notes = [];
  notes.push(`Area ${p.area_ha.toFixed(1)} ha`);
  if (p.size_class) notes.push(`DNR size: ${p.size_class}`);
  if (p.return_interval) notes.push(`Return: ${p.return_interval}`);
  if (p.udot_zone) notes.push(`Near ${p.udot_zone}`);
  if (!p.named) notes.push("Unnamed in DNR source layer");
  $("#source-attrs").textContent = notes.join(" · ");

  $("#frame-path").disabled = false;
  renderProfileSvg(p);
}

// Clears the hover card, any queued hover pick, and the shader hover state together
let pendingPointer = null;
let hoverRaf = null;
function clearHover() {
  if (hoverRaf) cancelAnimationFrame(hoverRaf);
  hoverRaf = null;
  pendingPointer = null;
  hoverTip.hidden = true;
  if (state.hoveredId !== null) {
    state.hoveredId = null;
    if (terrainUniforms) terrainUniforms.uHoveredId.value = -1;
    canvas.style.cursor = "grab";
    render();
  }
}

// at: { xm, ym } for a map click; a path chosen from the list opens its card at the top of the path
function selectPath(id, shouldFrame = false, at = null) {
  clearHover();
  if (id && !state.showPaths) $("#toggle-paths").click();
  state.selectedId = id;
  if (id) {
    drive?.pause();
    const [xm, ym] = state.byId.get(id).centerline[0];
    state.popup = at || { xm, ym };
  } else {
    state.popup = null;
  }
  if (terrainUniforms) terrainUniforms.uSelectedId.value = id ?? -1;
  rebuildHoveredHighlight();
  rebuildSelectedHighlight();
  updateInspector();
  updatePopup();

  const listEl = $("#path-list");
  document.querySelectorAll("#path-list button").forEach(btn => {
    const active = Number(btn.dataset.id) === id;
    btn.setAttribute("aria-pressed", String(active));
    if (active) {
      const top = btn.offsetTop - listEl.offsetTop;
      if (top < listEl.scrollTop || top + btn.offsetHeight > listEl.scrollTop + listEl.clientHeight) {
        listEl.scrollTop = Math.max(0, top - listEl.clientHeight / 2 + btn.offsetHeight / 2);
      }
    }
  });

  if (id) {
    $(".panel").scrollTop = 0;
    if (shouldFrame) framePath(state.byId.get(id));
    if (matchMedia("(max-width: 960px)").matches && Math.abs($("#stage").getBoundingClientRect().top) > 2) {
      $("#stage").scrollIntoView({ block: "start", behavior: reducedMotion.matches ? "instant" : "smooth" });
    }
  }
  render();
}

function cyclePath(dir) {
  const list = state.filtered;
  if (!list.length) return;
  const idx = list.findIndex(p => p.id === state.selectedId);
  const next = idx < 0 ? (dir < 0 ? list.length - 1 : 0) : (idx + dir + list.length) % list.length;
  selectPath(list[next].id, true);
}

function rebuildPathList() {
  const q = state.search.trim().toLowerCase();
  state.filtered = state.byDrop.filter(p => {
    if (state.canyon === "other" ? !CANYONS[p.canyon].other : state.canyon !== "all" && p.canyon !== state.canyon) return false;
    if (state.hwOnly && !p.intersects_highway) return false;
    if (q) {
      if (/^#?\d+$/.test(q)) return Number(q.replace("#", "")) === p.id;
      const hay = `${p.name} ${p.canyon} ${p.id} ${p.highway || ""} ${p.udot_zone || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  state.matches = new Set(state.filtered.map(p => p.id));
  if (state.selectedId && !state.matches.has(state.selectedId)) selectPath(null);
  updatePaletteTexture();
  updateLegend();
  render();
  $("#list-count").textContent = `${state.filtered.length} of ${state.paths.length}`;
  const ul = $("#path-list");
  ul.replaceChildren();

  if (!state.filtered.length) {
    const li = document.createElement("li");
    li.className = "list-empty";
    li.textContent = "No mapped paths match those filters.";
    ul.append(li);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const p of state.filtered) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.id = String(p.id);
    btn.setAttribute("aria-pressed", String(p.id === state.selectedId));

    const dot = document.createElement("i");
    dot.className = "swatch-dot";
    dot.style.background = colorForPath(p);

    const main = document.createElement("span");
    main.className = "row-main";
    const nm = document.createElement("span");
    nm.className = "row-name";
    nm.textContent = p.name;
    const sub = document.createElement("span");
    sub.className = "row-sub";
    const route = p.intersects_highway ? `Crosses ${p.highway}` : p.canyon;
    sub.textContent = `${route} · ${p.aspect} · ${p.start_slope_mean.toFixed(0)}°`;
    main.append(nm, sub);

    const drop = document.createElement("span");
    drop.className = "row-drop";
    drop.textContent = `${fmtNum(p.drop_ft)} ft`;
    drop.style.setProperty("--drop", `${100 * p.drop_m / state.byDrop[0].drop_m}%`);
    drop.style.setProperty("--sw", colorForPath(p));

    btn.append(dot, main, drop);
    btn.onclick = () => {
      selectPath(p.id, true);
      $("#path-title").focus({ preventScroll: true });
    };
    li.append(btn);
    frag.append(li);
  }
  ul.append(frag);
}

function updatePulseVisibility() {
  if (pulseRaf) {
    cancelAnimationFrame(pulseRaf);
    pulseRaf = null;
  }
  if (!pulseDot || reducedMotion.matches || activeCenterlinePts.length < 2) {
    if (pulseDot) pulseDot.visible = false;
    return;
  }
  pulseDot.visible = true;
  let last;
  function tick(now) {
    const dt = Math.min(0.08, (now - (last ?? now)) / 1000);
    last = now;
    if (!pulseDot || !selectedGroup || activeCenterlinePts.length < 2) return;
    pulsePhase += dt * 0.34;
    // Three runs down the path, then the map goes back to drawing only when something changes
    if (pulsePhase >= 3) {
      pulseDot.visible = false;
      renderer.render(scene, camera);
      return;
    }
    const run = pulsePhase % 1;
    const segCount = activeCenterlinePts.length - 1;
    const scaled = run * segCount;
    const idx = Math.min(segCount - 1, Math.floor(scaled));
    const frac = scaled - idx;
    pulseDot.position.lerpVectors(activeCenterlinePts[idx], activeCenterlinePts[idx + 1], frac);
    pulseDot.scale.setScalar(0.85 + Math.sin(run * Math.PI) * 0.4);
    renderer.render(scene, camera);
    pulseRaf = requestAnimationFrame(tick);
  }
  pulseRaf = requestAnimationFrame(tick);
}

// March the ray across the heightfield instead of testing 7 million triangles
const terrainBox = new T.Box3();
const marchEntry = new T.Vector3();
const marchExit = new T.Vector3();
function terrainHeightAt(x, z, f) {
  const half = state.meta.spanM / 2;
  return elevToY(sampleElevationM(x / SCALE + half, half - z / SCALE), f);
}
function marchTerrain(ray) {
  const f = exag();
  const halfKm = (state.meta.spanM / 2) * SCALE;
  terrainBox.min.set(-halfKm, elevToY(state.meta.elevMinM, f) - 0.01, -halfKm);
  terrainBox.max.set(halfKm, elevToY(state.meta.elevMaxM, f) + 0.01, halfKm);
  const inside = terrainBox.containsPoint(ray.origin);
  if (!inside && !ray.intersectBox(terrainBox, marchEntry)) return null;
  if (inside) marchEntry.copy(ray.origin);
  // Exit point: cast back from far beyond the box
  const far = ray.origin.clone().addScaledVector(ray.direction, 1000);
  const back = new T.Ray(far, ray.direction.clone().negate());
  if (!back.intersectBox(terrainBox, marchExit)) return null;
  const lenM = marchEntry.distanceTo(marchExit) / SCALE;
  const steps = Math.min(6000, Math.max(64, Math.ceil(lenM / (state.meta.meshResM * 0.5))));
  const p = new T.Vector3();
  const prev = marchEntry.clone();
  for (let i = 1; i <= steps; i++) {
    p.lerpVectors(marchEntry, marchExit, i / steps);
    if (p.y <= terrainHeightAt(p.x, p.z, f)) {
      // Bisect between the last point above ground and this one
      const lo = prev.clone();
      const hi = p.clone();
      for (let k = 0; k < 14; k++) {
        const mid = lo.clone().lerp(hi, 0.5);
        if (mid.y <= terrainHeightAt(mid.x, mid.z, f)) hi.copy(mid);
        else lo.copy(mid);
      }
      return hi;
    }
    prev.copy(p);
  }
  return null;
}

function pickNamedBuildingAt(xm, ym) {
  if (!state.showBuildings || !state.namedBuildings.length) return null;
  for (const b of state.namedBuildings) {
    if (xm < b.bbox[0] - 25 || xm > b.bbox[2] + 25 || ym < b.bbox[1] - 25 || ym > b.bbox[3] + 25) continue;
    if (pointInRing(xm, ym, b.r)) return b;
  }
  return null;
}

function hitTestCanvas(clientX, clientY) {
  if (!terrainMesh) return null;
  const rect = canvas.getBoundingClientRect();
  const ndc = new T.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    1 - ((clientY - rect.top) / rect.height) * 2
  );
  const ray = new T.Raycaster();
  ray.setFromCamera(ndc, camera);
  const point = marchTerrain(ray.ray);
  if (!point) return null;
  const { x, z } = point;
  const half = state.meta.spanM / 2;
  const xm = x / SCALE + half;
  const ym = half - z / SCALE;
  return {
    id: state.showPaths ? pickPathAt(xm, ym) : null,
    xm,
    ym,
    building: pickNamedBuildingAt(xm, ym),
    sx: clientX - rect.left,
    sy: clientY - rect.top
  };
}

function resize() {
  if (!renderer) return;
  const w = canvas.clientWidth || 1;
  const h = canvas.clientHeight || 1;
  renderer.setSize(w, h, false);
  perspCam.aspect = w / h;
  perspCam.zoom = Math.min(1, w / h * 0.81);
  perspCam.updateProjectionMatrix();
  updateOrthoFrustum();
  for (const mat of lineMaterials) mat.resolution.set(w, h);
  drive?.refresh();
  render();
}

function bindEvents() {
  let downPos = null;
  canvas.addEventListener("wheel", () => {
    drive.pause();
    clearHover();
  }, { passive: true });
  canvas.addEventListener("pointerdown", e => {
    drive.pause();
    clearHover();
    stopCameraAnim();
    downPos = [e.clientX, e.clientY];
  });

  // Coalesce pointer hover raycasts to one per animation frame
  canvas.addEventListener("pointermove", e => {
    if (drive.playing || (!state.showPaths && !state.showBuildings) || e.pointerType === "touch" || (downPos && e.buttons)) {
      hoverTip.hidden = true;
      return;
    }
    pendingPointer = [e.clientX, e.clientY];
    if (hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = null;
      if (!pendingPointer) return;
      const [cx, cy] = pendingPointer;
      pendingPointer = null;
      const hit = hitTestCanvas(cx, cy);
      const id = hit?.id ?? null;
      const bldg = hit?.building ?? null;
      if (id !== state.hoveredId) {
        state.hoveredId = id;
        terrainUniforms.uHoveredId.value = id ?? -1;
        rebuildHoveredHighlight();
        canvas.style.cursor = id ? "pointer" : "grab";
        render();
      }
      if (id && id === state.selectedId && state.popup) {
        hoverTip.hidden = true;
      } else if (id) {
        const p = state.byId.get(id);
        hoverTip.replaceChildren();
        hoverTip.style.setProperty("--sw", colorForPath(p));
        const st = document.createElement("strong");
        st.textContent = p.name;
        const where = document.createElement("span");
        where.className = "tip-where";
        where.textContent = p.highway ? `${p.canyon} · ${crossingText(p)}` : p.canyon;
        const stats = document.createElement("span");
        stats.className = "tip-stats";
        stats.textContent = `${fmtNum(p.drop_ft)} ft drop, ${p.start_slope_mean.toFixed(0)}° start, faces ${ASPECT_WORDS[p.aspect]}`;
        hoverTip.append(st, where, stats);
        if (bldg) {
          const hint = document.createElement("span");
          hint.className = "tip-hint";
          hint.textContent = bldg.n;
          hoverTip.append(hint);
        }
        hoverTip.hidden = false;
      } else if (bldg) {
        hoverTip.replaceChildren();
        hoverTip.style.setProperty("--sw", bldg.in ? "#d96b38" : "#6c8299");
        const st = document.createElement("strong");
        st.textContent = bldg.n;
        const where = document.createElement("span");
        where.className = "tip-where";
        where.textContent = bldg.in ? "Overlaps a mapped avalanche path" : "Canyon building (UGRC / OSM)";
        hoverTip.append(st, where);
        hoverTip.hidden = false;
      } else {
        hoverTip.hidden = true;
      }
      if (!hoverTip.hidden && hit) {
        const tw = hoverTip.offsetWidth;
        const th = hoverTip.offsetHeight;
        const botSafe = ($(".hud-bottom")?.offsetHeight ?? 0) + 24;
        const left = hit.sx + 14 + tw > canvas.clientWidth - 8 ? hit.sx - tw - 14 : hit.sx + 14;
        const top = Math.min(canvas.clientHeight - botSafe - th / 2, Math.max(th / 2 + 8, hit.sy - 14));
        hoverTip.style.left = `${Math.max(8, left)}px`;
        hoverTip.style.top = `${top}px`;
      }
    });
  });

  canvas.addEventListener("pointerleave", clearHover);

  canvas.addEventListener("click", e => {
    if (!downPos || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 5) return;
    if (!state.showPaths) return;
    const hit = hitTestCanvas(e.clientX, e.clientY);
    if (!hit?.id) {
      if (state.selectedId) selectPath(null);
      return;
    }
    selectPath(hit.id, false, { xm: hit.xm, ym: hit.ym });
  });

  canvas.addEventListener("keydown", e => {
    const offset = camera.position.clone().sub(activeControls.target);
    const sph = new T.Spherical().setFromVector3(offset);
    let handled = true;
    switch (e.key) {
      case "ArrowLeft":
        if (!state.ortho) sph.theta -= 0.12;
        else activeControls.target.x -= 1.2 / orthoCam.zoom;
        break;
      case "ArrowRight":
        if (!state.ortho) sph.theta += 0.12;
        else activeControls.target.x += 1.2 / orthoCam.zoom;
        break;
      case "ArrowUp":
        if (!state.ortho) sph.phi = Math.max(0.12, sph.phi - 0.1);
        else activeControls.target.z -= 1.2 / orthoCam.zoom;
        break;
      case "ArrowDown":
        if (!state.ortho) sph.phi = Math.min(Math.PI * 0.48, sph.phi + 0.1);
        else activeControls.target.z += 1.2 / orthoCam.zoom;
        break;
      case "+":
      case "=":
        if (state.ortho) {
          orthoCam.zoom = Math.min(10, orthoCam.zoom * 1.22);
          orthoCam.updateProjectionMatrix();
        } else {
          sph.radius = Math.max(2.2, sph.radius / 1.2);
        }
        break;
      case "-":
        if (state.ortho) {
          orthoCam.zoom = Math.max(0.75, orthoCam.zoom / 1.22);
          orthoCam.updateProjectionMatrix();
        } else {
          sph.radius = Math.min(48, sph.radius * 1.2);
        }
        break;
      case "[":
        cyclePath(-1);
        e.preventDefault();
        return;
      case "]":
        cyclePath(1);
        e.preventDefault();
        return;
      case "r":
      case "R":
        resetAll();
        e.preventDefault();
        return;
      default:
        handled = false;
    }
    if (!handled) return;
    e.preventDefault();
    drive.pause();
    stopCameraAnim();
    if (!state.ortho) {
      markView("custom");
      offset.setFromSpherical(sph);
      camera.position.copy(activeControls.target).add(offset);
    } else {
      camera.position.set(activeControls.target.x, 38, activeControls.target.z + 0.001);
    }
    activeControls.update();
    render();
  });

  perspControls.addEventListener("start", () => markView("custom"));
  $("#place").onchange = e => applyPreset(e.target.value);
  document.addEventListener("pointerdown", e => {
    if (!$("#layers").contains(e.target)) $("#layers").open = false;
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || $("#notes-dialog").open) return;
    if ($("#layers").open) {
      $("#layers").open = false;
      $("#layers summary").focus();
    } else if (state.popup) {
      closePopup();
    } else if (drive.active) {
      $("#drive-exit").click();
    }
  });

  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.onclick = () => applyPreset(btn.dataset.preset);
  });

  $("#relief-btn").onclick = () => setExaggeration((state.exagIndex + 1) % EXAG_STEPS.length);
  $("#sun-btn").onclick = () => setSunMode(!state.sunMode);
  for (const button of document.querySelectorAll("[data-ground]")) {
    button.onclick = () => setGround(button.dataset.ground);
  }
  $("#sun-time").addEventListener("input", e => {
    state.sunMinutes = Number(e.target.value);
    updateSun();
    render();
  });
  $("#labels-btn").onclick = () => {
    state.showLabels = !state.showLabels;
    $("#labels-btn").setAttribute("aria-pressed", String(state.showLabels));
    positionLabels();
  };
  $("#reset-btn").onclick = resetAll;

  // Color modes
  document.querySelectorAll("[data-mode]").forEach(btn => {
    btn.onclick = () => {
      state.mode = btn.dataset.mode;
      clearHover();
      if (!state.showPaths) $("#toggle-paths").click();
      rebuildPathList();
      syncSelectedLabel();
      if (state.selectedId) renderProfileSvg(state.byId.get(state.selectedId));
      updatePopup();
      render();
    };
  });

  // Layer toggles
  $("#toggle-paths").onclick = () => {
    state.showPaths = !state.showPaths;
    $("#toggle-paths").setAttribute("aria-pressed", String(state.showPaths));
    terrainUniforms.uShowPaths.value = state.showPaths ? 1 : 0;
    if (!state.showPaths) clearHover();
    rebuildHoveredHighlight();
    rebuildSelectedHighlight();
    updatePopup();
    updateLegend();
    render();
  };

  $("#toggle-slope").onclick = () => {
    state.showSlope = !state.showSlope;
    clearHover();
    if (state.showSlope) ensureSlopeTexture();
    $("#toggle-slope").setAttribute("aria-pressed", String(state.showSlope));
    terrainUniforms.uShowSlope.value = state.showSlope ? 1 : 0;
    updateLegend();
    render();
  };

  $("#toggle-zones").onclick = () => {
    state.showZones = !state.showZones;
    $("#toggle-zones").setAttribute("aria-pressed", String(state.showZones));
    zonesGroup.visible = state.showZones;
    updateLegend();
    render();
  };

  $("#toggle-buildings").onclick = () => {
    state.showBuildings = !state.showBuildings;
    $("#toggle-buildings").setAttribute("aria-pressed", String(state.showBuildings));
    if (buildingsMesh) buildingsMesh.visible = state.showBuildings;
    renderer.shadowMap.needsUpdate = true;
    updateLegend();
    render();
  };

  $("#toggle-lifts").onclick = () => {
    state.showLifts = !state.showLifts;
    $("#toggle-lifts").setAttribute("aria-pressed", String(state.showLifts));
    if (liftsGroup) liftsGroup.visible = state.showLifts;
    render();
  };

  // Path inspector & list controls
  $("#prev-path").onclick = () => cyclePath(-1);
  $("#next-path").onclick = () => cyclePath(1);
  $("#frame-path").onclick = () => selectPath(state.selectedId, true);
  $("#popup-close").onclick = closePopup;
  $("#popup-zoom").onclick = () => framePath(state.byId.get(state.selectedId));
  $("#popup-profile").onclick = () => {
    $(".inspector").scrollIntoView({ block: "start", behavior: reducedMotion.matches ? "instant" : "smooth" });
    $("#path-title").focus({ preventScroll: true });
  };
  $("#clear-path").onclick = () => {
    const current = $("#path-list [aria-pressed=true]");
    selectPath(null);
    current?.focus({ preventScroll: true });
  };

  $("#path-search").addEventListener("input", e => {
    state.search = e.target.value;
    rebuildPathList();
  });

  document.querySelectorAll("[data-canyon]").forEach(btn => {
    btn.onclick = () => {
      state.canyon = btn.dataset.canyon;
      document.querySelectorAll("[data-canyon]").forEach(b => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      rebuildPathList();
      // Bring the filtered canyon into view; the flat map already shows all of them
      if (!state.ortho) applyPreset(state.canyon === "all" ? "overview" : CANYONS[state.canyon]?.preset ?? "millcreek");
    };
  });

  $("#hw-only").onchange = e => {
    state.hwOnly = e.target.checked;
    rebuildPathList();
  };

  $("#open-notes").onclick = () => $("#notes-dialog").showModal();

  perspControls.addEventListener("change", render);
  orthoControls.addEventListener("change", render);
  perspControls.addEventListener("end", startDampingLoop);
  orthoControls.addEventListener("end", startDampingLoop);
  canvas.addEventListener("wheel", startDampingLoop, { passive: true });
  new ResizeObserver(resize).observe(canvas);
  reducedMotion.addEventListener("change", () => {
    const damp = !reducedMotion.matches;
    perspControls.enableDamping = damp;
    orthoControls.enableDamping = damp;
    updatePulseVisibility();
  });
}

function clearFilters() {
  state.search = "";
  state.canyon = "all";
  state.hwOnly = false;
  $("#path-search").value = "";
  $("#hw-only").checked = false;
  for (const btn of document.querySelectorAll("[data-canyon]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.canyon === "all"));
  }
}

function resetAll() {
  clearHover();
  clearFilters();
  selectPath(null);
  if (state.showSlope) $("#toggle-slope").click();
  if (state.showZones) $("#toggle-zones").click();
  if (!state.showBuildings) $("#toggle-buildings").click();
  if (!state.showLifts) $("#toggle-lifts").click();
  if (!state.showLabels) $("#labels-btn").click();
  if (state.exagIndex !== 1) setExaggeration(1);
  if (state.sunMode) setSunMode(false);
  if (state.ground !== "relief") setGround("relief");
  if (state.sunMinutes !== SUN_DEFAULT_MIN) {
    state.sunMinutes = SUN_DEFAULT_MIN;
    updateSun();
  }
  $("[data-mode=highway]").click();
  $("#path-list").scrollTop = 0;
  $(".panel").scrollTop = 0;
  applyPreset("overview");
}

function computeBBoxes() {
  for (const p of state.paths) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const ring of p.rings) {
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    p._bbox = [minX, minY, maxX, maxY];
  }
  state.searchOrder = [...state.paths].sort((a, b) => a.area_ha - b.area_ha);
}

async function init() {
  scene = new T.Scene();
  renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  // Shadows only change with the sun or relief, so the map renders on demand
  renderer.shadowMap.autoUpdate = false;

  hemiLight = new T.HemisphereLight(0xd8ebff, 0x526982, 1.65);
  scene.add(hemiLight);
  sunLight = new T.DirectionalLight(0xfff7ec, 2.35);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096);
  Object.assign(sunLight.shadow.camera, { left: -16.5, right: 16.5, top: 16.5, bottom: -16.5, near: 1, far: 95 });
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.02;
  sunLight.shadow.radius = 2;
  scene.add(sunLight);

  perspCam = new T.PerspectiveCamera(42, 16 / 9, 0.08, 160);
  orthoCam = new T.OrthographicCamera(-12, 12, 12, -12, 0.1, 120);
  camera = perspCam;

  perspControls = new OrbitControls(perspCam, canvas);
  perspControls.enableDamping = !reducedMotion.matches;
  perspControls.dampingFactor = 0.09;
  perspControls.maxPolarAngle = Math.PI * 0.485;
  perspControls.minDistance = 1.6;
  perspControls.maxDistance = 48.0;

  orthoControls = new OrbitControls(orthoCam, canvas);
  orthoControls.enableRotate = false;
  orthoControls.mouseButtons.LEFT = T.MOUSE.PAN;
  orthoControls.touches.ONE = T.TOUCH.PAN;
  orthoControls.enableDamping = !reducedMotion.matches;
  orthoControls.dampingFactor = 0.1;
  orthoControls.minZoom = 0.75;
  orthoControls.maxZoom = 10;
  orthoControls.enabled = false;
  activeControls = perspControls;

  const maxTex = renderer.capabilities.maxTextureSize;
  const phone = matchMedia("(max-width: 600px), (max-height: 500px)").matches;
  liteTextures = phone || maxTex < 7600 || new URLSearchParams(location.search).has("lite");
  const loader = new T.TextureLoader();
  const [pathsData, contextData, buildingsData, meshRes, albedoTex, reliefTex, idTex, edgeTex] = await Promise.all([
    fetch("paths.json").then(r => { if (!r.ok) throw Error("paths.json failed"); return r.json(); }),
    fetch("context.json").then(r => { if (!r.ok) throw Error("context.json failed"); return r.json(); }),
    fetch("buildings.json").then(r => (r.ok ? r.json() : { buildings: [] })),
    fetch("terrain-mesh.bin").then(r => { if (!r.ok) throw Error("terrain-mesh.bin failed"); return r; }),
    loader.loadAsync("terrain-albedo.webp"),
    loader.loadAsync(texName("terrain-relief.webp")),
    loader.loadAsync(texName("paths-id.png")),
    loader.loadAsync(texName("paths-edge.webp"))
  ]);

  const rawBuf = await new Response(meshRes.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  state.meta = pathsData.meta;
  // Rows hold uint16 differences from the west neighbor, as a low-byte plane then a high-byte
  // plane; summing them back gives (z - offset) * scale, decoded to meters here
  const bytes = new Uint8Array(rawBuf);
  const n = state.meta.meshSize;
  const count = n * n;
  if (bytes.length !== count * 2) throw Error("Terrain heightfield dimension mismatch");
  state.elevations = new Float32Array(count);
  const { meshScale, meshOffsetM } = state.meta;
  for (let r = 0; r < n; r++) {
    let v = 0;
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      v = (v + (bytes[i] | (bytes[count + i] << 8))) & 0xffff;
      state.elevations[i] = v / meshScale + meshOffsetM;
    }
  }
  state.paths = pathsData.paths;
  state.byDrop = [...state.paths].sort((a, b) => b.drop_m - a.drop_m);
  state.context = contextData;
  state.buildings = buildingsData.buildings || [];
  state.namedBuildings = state.buildings.filter(b => b.n).map(b => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of b.r) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return { ...b, bbox: [minX, minY, maxX, maxY] };
  });
  state.byId = new Map(state.paths.map(p => [p.id, p]));
  if (state.elevations.length !== state.meta.meshSize * state.meta.meshSize) {
    throw Error("Terrain heightfield dimension mismatch");
  }
  computeBBoxes();

  buildTerrain(albedoTex, reliefTex, idTex, edgeTex);
  updateSun();
  buildOverlays();
  setupDrive();
  bindEvents();
  updateInspector();
  rebuildPathList();
  resize();
  applyPreset("overview", true);
  statusEl.textContent = "";
}

init().catch(err => {
  console.error(err);
  statusEl.textContent = "Could not load terrain data (WebGL 2 required). Reload to try again.";
});
