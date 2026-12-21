import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

const $ = sel => document.querySelector(sel);
const canvas = $("#scene-canvas");
const statusEl = $("#status");
const hoverTip = $("#hover-tip");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const SCALE = 0.001; // 1 scene unit = 1 km
const BASE_ELEV_M = 1440;
const FLOOR_ELEV_M = 1050;
const EXAG_STEPS = [1, 1.5, 2];

// Palettes matching CSS legend swatches
const HW_COLORS = {
  "SR-210": "#e84fa3",
  "SR-190": "#3ba6ff",
  backcountry: "#837ce3"
};

const SLOPE_BANDS = [
  { max: 30, color: "#63b3ed", label: "<30°" },
  { max: 35, color: "#6d79e6", label: "30–35°" },
  { max: 40, color: "#9b59e6", label: "35–40°" },
  { max: 45, color: "#e0489e", label: "40–45°" },
  { max: 999, color: "#ff7b54", label: "45°+" }
];

const ASPECT_COLORS = {
  N: "#3ec6f0",
  NE: "#49a4f5",
  E: "#6482f2",
  SE: "#c06de0",
  S: "#f26ca7",
  SW: "#ff8c66",
  W: "#f5c156",
  NW: "#746be3"
};

// Camera presets in scene coordinates (km, X=east, Z=south, Y=up at 1.5x relief)
const PRESETS = {
  overview: {
    title: "Central Wasatch",
    sub: "22.8 × 22.8 km · UTM 12N",
    pos: [-16.6, 16.4, 22.8],
    target: [0.3, 0.7, 1.5],
    ortho: false
  },
  lcc: {
    title: "Little Cottonwood / SR-210",
    sub: "White Pine, Superior, Snowbird & Alta",
    pos: [-12.2, 5.9, 7.8],
    target: [1.0, 1.25, 3.2],
    ortho: false
  },
  superior: {
    title: "Mount Superior & Hellgate",
    sub: "South-facing paths above SR-210",
    pos: [1.8, 3.8, 7.6],
    target: [0.2, 1.55, 2.3],
    ortho: false
  },
  bcc: {
    title: "Big Cottonwood / SR-190",
    sub: "Storm Mountain, Kessler, Solitude & Brighton",
    pos: [-13.4, 7.8, -6.8],
    target: [2.2, 1.1, -1.6],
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
  showZones: true,
  showLabels: true,
  exagIndex: 1, // starts at 1.5x
  preset: "overview",
  canyon: "all",
  hwOnly: false,
  search: "",
  selectedId: null,
  hoveredId: null,
  ortho: false,
  meta: null,
  paths: [],
  byId: new Map(),
  searchOrder: [], // smallest area first for click hit testing
  filtered: [],
  elevations: null,
  context: null
};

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
let skirtMesh;
let rimLine;
let roadsGroup;
let zonesGroup;
let resortsGroup;
let allOutlines;
let selectedGroup;
let hoveredLine;
let pulseDot;
let crownDot;
let runoutDot;
let paletteData;
let paletteTexture;
let labelEntries = [];
let cameraAnim = null;
let pulseRaf = null;
let pulsePhase = 0;
let activeCenterlinePts = [];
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
    if (xm < b[0] || xm > b[2] || ym < b[1] || ym > b[3]) continue;
    for (const ring of p.rings) {
      if (pointInRing(xm, ym, ring)) return p.id;
    }
  }
  return null;
}

function colorForPath(p) {
  if (state.mode === "highway") {
    return p.highway ? HW_COLORS[p.highway] : HW_COLORS.backcountry;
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
    data[idx + 3] = 255;
  }
  paletteTexture.needsUpdate = true;
}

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

function buildTerrain(reliefTex, slopeTex, idTex) {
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

  reliefTex.colorSpace = T.SRGBColorSpace;
  reliefTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  slopeTex.colorSpace = T.NoColorSpace;
  slopeTex.minFilter = T.NearestFilter;
  slopeTex.magFilter = T.NearestFilter;
  slopeTex.generateMipmaps = false;

  idTex.colorSpace = T.NoColorSpace;
  idTex.minFilter = T.NearestFilter;
  idTex.magFilter = T.NearestFilter;
  idTex.generateMipmaps = false;

  paletteData = new Uint8Array(277 * 4);
  paletteTexture = new T.DataTexture(paletteData, 277, 1, T.RGBAFormat);
  paletteTexture.colorSpace = T.SRGBColorSpace;
  paletteTexture.minFilter = T.NearestFilter;
  paletteTexture.magFilter = T.NearestFilter;
  paletteTexture.generateMipmaps = false;
  updatePaletteTexture();

  terrainUniforms = {
    uRelief: { value: reliefTex },
    uSlope: { value: slopeTex },
    uPathId: { value: idTex },
    uPalette: { value: paletteTexture },
    uShowPaths: { value: state.showPaths ? 1 : 0 },
    uShowSlope: { value: state.showSlope ? 1 : 0 },
    uSelectedId: { value: -1 },
    uHoveredId: { value: -1 },
    uIsOrtho: { value: 0 },
    uFogColor: { value: new T.Color("#0d141b") }
  };

  const mat = new T.ShaderMaterial({
    uniforms: terrainUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uRelief;
      uniform sampler2D uSlope;
      uniform sampler2D uPathId;
      uniform sampler2D uPalette;
      uniform float uShowPaths;
      uniform float uShowSlope;
      uniform float uSelectedId;
      uniform float uHoveredId;
      uniform float uIsOrtho;
      uniform vec3 uFogColor;
      varying vec2 vUv;
      varying float vDist;

      vec3 slopeTint(float deg) {
        if (deg < 27.0) return vec3(0.0);
        if (deg < 30.0) return vec3(0.95, 0.79, 0.30);
        if (deg < 35.0) return vec3(0.95, 0.60, 0.29);
        if (deg < 45.0) return vec3(0.88, 0.27, 0.35);
        if (deg < 50.0) return vec3(0.56, 0.27, 0.68);
        return vec3(0.30, 0.34, 0.54);
      }

      float slopeAlpha(float deg) {
        if (deg < 27.0) return 0.0;
        if (deg < 30.0) return 0.36;
        if (deg < 35.0) return 0.50;
        if (deg < 45.0) return 0.64;
        if (deg < 50.0) return 0.68;
        return 0.62;
      }

      void main() {
        vec3 relief = texture2D(uRelief, vUv).rgb;
        float luma = dot(relief, vec3(0.299, 0.587, 0.114));
        vec3 color = relief;

        if (uShowSlope > 0.5) {
          float deg = texture2D(uSlope, vUv).r * 255.0;
          float sa = slopeAlpha(deg);
          if (sa > 0.0) {
            vec3 st = slopeTint(deg);
            vec3 stLin = pow(st, vec3(2.2));
            color = mix(color, stLin * clamp(0.24 + 1.18 * luma, 0.0, 1.25), sa * 1.1);
          }
        }

        if (uShowPaths > 0.5) {
          vec3 idTex = texture2D(uPathId, vUv).rgb;
          float pid = floor(idTex.r * 255.0 + 0.5) + floor(idTex.g * 255.0 + 0.5) * 256.0;
          float overlap = idTex.b;
          if (pid > 0.5) {
            vec3 pal = texture2D(uPalette, vec2((pid + 0.5) / 277.0, 0.5)).rgb;
            vec3 richPal = pow(pal, vec3(1.18));
            float baseA = uShowSlope > 0.5 ? 0.48 : 0.86;
            // Subtle richness bump where slide polygons overlap
            baseA = min(0.94, baseA + overlap * 0.06);
            if (uSelectedId > 0.5) {
              if (abs(pid - uSelectedId) < 0.4) {
                baseA = 0.94;
                richPal = mix(richPal, vec3(1.0), 0.14);
              } else {
                baseA *= 0.56;
              }
            }
            if (uHoveredId > 0.5 && abs(pid - uHoveredId) < 0.4) {
              baseA = max(baseA, 0.90);
              richPal = mix(richPal, vec3(1.0), 0.22);
            }
            // Multiply pigment directly into the shaded relief so chutes carve cleanly through color
            vec3 shade = clamp(vec3(0.14) + 1.12 * relief, 0.0, 1.08);
            vec3 draped = richPal * shade;
            color = mix(color, draped, baseA);
          }
        }

        // Gentle atmospheric depth on distant ridges (disabled in orthographic Map view)
        float fog = (1.0 - uIsOrtho) * smoothstep(32.0, 62.0, vDist) * 0.28;
        color = mix(color, uFogColor, fog);

        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `
  });

  terrainMesh = new T.Mesh(geo, mat);
  terrainMesh.scale.y = exag();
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
        float t = clamp((vElev - 1050.0) / 2450.0, 0.0, 1.0);
        vec3 base = mix(vec3(0.055, 0.082, 0.112), vec3(0.14, 0.19, 0.25), t);
        // Subtle 500 m elevation strata bands on the plinth walls
        float band = abs(fract(vElev / 500.0 + 0.5) - 0.5) / max(0.001, fwidth(vElev / 500.0));
        float line = smoothstep(0.0, 1.2, band);
        vec3 col = base * mix(1.38, 1.0, line) * mix(0.88, 1.04, vNormX);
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
  rimLine = new T.LineSegments(rimGeo, new T.LineBasicMaterial({ color: 0x3b536b, transparent: true, opacity: 0.7 }));
  rimLine.scale.y = exag();
  scene.add(rimLine);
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
  if (allOutlines) {
    allOutlines.geometry.dispose();
    allOutlines.material.dispose();
    scene.remove(allOutlines);
  }

  const f = exag();

  // Subtle boundary lines for all 276 paths so overlapping chutes stay legible
  const outlineVerts = [];
  for (const p of state.paths) {
    outlineVerts.push(...buildDrapedPositions(p.rings, 0.012, 95, f));
  }
  const outGeo = new T.BufferGeometry();
  outGeo.setAttribute("position", new T.Float32BufferAttribute(outlineVerts, 3));
  allOutlines = new T.LineSegments(
    outGeo,
    new T.LineBasicMaterial({ color: 0xe6f2ff, transparent: true, opacity: 0.22, depthWrite: false })
  );
  allOutlines.visible = state.showPaths;
  allOutlines.renderOrder = 2;
  scene.add(allOutlines);

  // SR-210 and SR-190 highways with dark casing for contrast across snow & paths
  roadsGroup = new T.Group();
  const roadLines = [...state.context.roads["SR-210"], ...state.context.roads["SR-190"]];
  const casingVerts = buildDrapedPositions(roadLines, 0.022, 45, f);
  const topVerts = buildDrapedPositions(roadLines, 0.030, 45, f);
  roadsGroup.add(makeLineSegments2(casingVerts, 0x091017, 4.6, 0.95, 3));
  roadsGroup.add(makeLineSegments2(topVerts, 0xffd166, 2.3, 1.0, 4));
  scene.add(roadsGroup);

  // UDOT official No Parking Zones
  zonesGroup = new T.Group();
  const zoneLines = state.context.noParking.flatMap(z => z.lines);
  const zoneVerts = buildDrapedPositions(zoneLines, 0.038, 35, f);
  zonesGroup.add(makeLineSegments2(zoneVerts, 0x1e0808, 6.2, 0.85, 5));
  zonesGroup.add(makeLineSegments2(zoneVerts, 0xff6b6b, 3.6, 0.98, 6));
  zonesGroup.visible = state.showZones;
  scene.add(zonesGroup);

  // Subtle ski resort boundaries
  resortsGroup = new T.Group();
  const resortVerts = buildDrapedPositions(state.context.resorts.flatMap(r => r.rings), 0.018, 70, f);
  const rGeo = new T.BufferGeometry();
  rGeo.setAttribute("position", new T.Float32BufferAttribute(resortVerts, 3));
  const rLine = new T.LineSegments(
    rGeo,
    new T.LineBasicMaterial({ color: 0x9ce3ff, transparent: true, opacity: 0.45, depthWrite: false })
  );
  rLine.renderOrder = 2;
  resortsGroup.add(rLine);
  scene.add(resortsGroup);

  rebuildHoveredHighlight();
  rebuildSelectedHighlight();
  buildLabels();
}

function rebuildHoveredHighlight() {
  if (hoveredLine) {
    disposeLineSegments2(hoveredLine);
    scene.remove(hoveredLine);
    hoveredLine = null;
  }
  if (!state.hoveredId || state.hoveredId === state.selectedId) return;
  const p = state.byId.get(state.hoveredId);
  if (!p) return;
  const verts = buildDrapedPositions(p.rings, 0.042, 45, exag());
  hoveredLine = makeLineSegments2(verts, 0xd8f3ff, 2.2, 0.9, 8);
  scene.add(hoveredLine);
}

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

  if (!state.selectedId) return;
  const p = state.byId.get(state.selectedId);
  if (!p) return;

  const f = exag();
  selectedGroup = new T.Group();

  // Outer dark halo + crisp luminous ring outline (visible even for overlapped paths)
  const vertsHalo = buildDrapedPositions(p.rings, 0.044, 40, f);
  const vertsCore = buildDrapedPositions(p.rings, 0.050, 40, f);
  selectedGroup.add(makeLineSegments2(vertsHalo, 0x091119, 5.2, 0.9, 9));
  selectedGroup.add(makeLineSegments2(vertsCore, 0xffffff, 2.6, 1.0, 10));

  // Steepest-descent centerline ribbon
  const cl = p.centerline;
  if (cl.length >= 2) {
    activeCenterlinePts = cl.map(pt => worldPoint(pt[0], pt[1], 0.062, f));
    const clVerts = buildDrapedPositions([cl.map(pt => [pt[0], pt[1]])], 0.060, 35, f);
    selectedGroup.add(makeLineSegments2(clVerts, 0x091119, 4.4, 0.78, 10));
    selectedGroup.add(makeLineSegments2(clVerts, 0x8be2ff, 2.2, 0.96, 11));

    // Crown (top) & runout (bottom) markers
    crownDot = new T.Mesh(
      new T.SphereGeometry(0.085, 16, 12),
      new T.MeshBasicMaterial({ color: 0xffd166 })
    );
    crownDot.position.copy(activeCenterlinePts[0]);
    crownDot.renderOrder = 12;

    runoutDot = new T.Mesh(
      new T.SphereGeometry(0.075, 16, 12),
      new T.MeshBasicMaterial({ color: p.highway ? 0xff6b6b : 0x7fd4ff })
    );
    runoutDot.position.copy(activeCenterlinePts.at(-1));
    runoutDot.renderOrder = 12;

    pulseDot = new T.Mesh(
      new T.SphereGeometry(0.11, 16, 12),
      new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
    );
    pulseDot.position.copy(activeCenterlinePts[0]);
    pulseDot.renderOrder = 13;
    pulseDot.visible = !reducedMotion.matches;

    selectedGroup.add(crownDot, runoutDot, pulseDot);
  }

  scene.add(selectedGroup);
  pulsePhase = 0;
  updatePulseVisibility();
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
    labelEntries.push({ el, line, point: worldPoint(xm, ym, lift, f), cls, priority });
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

  labelEntries.sort((a, b) => a.priority - b.priority);
  positionLabels();
}

function isOccluded(targetPoint) {
  if (state.ortho) return false;
  const start = camera.position;
  const half = state.meta.spanM / 2;
  const f = exag();
  const steps = 18;
  for (let i = 2; i < steps - 1; i++) {
    const t = i / steps;
    const x = start.x + (targetPoint.x - start.x) * t;
    const y = start.y + (targetPoint.y - start.y) * t;
    const z = start.z + (targetPoint.z - start.z) * t;
    const xm = x / SCALE + half;
    const ym = half - z / SCALE;
    if (xm < 0 || xm > state.meta.spanM || ym < 0 || ym > state.meta.spanM) continue;
    const terrainY = elevToY(sampleElevationM(xm, ym), f);
    if (terrainY > y + 0.18) return true;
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

  const topSafe = w < 600 ? 90 : 62;
  const botSafe = w < 600 ? 142 : 122;
  const placed = [];
  const tmp = new T.Vector3();

  for (const item of labelEntries) {
    tmp.copy(item.point).project(camera);
    const sx = (tmp.x + 1) * 0.5 * w;
    const sy = (1 - tmp.y) * 0.5 * h;
    item.el.hidden = true;
    item.line.setAttribute("d", "");

    if (tmp.z < -1 || tmp.z > 1 || sx < 24 || sx > w - 24 || sy < topSafe || sy > h - botSafe) {
      continue;
    }
    if (isOccluded(item.point)) continue;
    const halfW = Math.max(26, item.el.textContent.length * 3.4 + 10);
    const offsets = item.cls === "highway" ? [0, -18, 18] : item.cls === "resort" ? [-22, 22, -38] : [-24, -42, 24, 42];
    let hit = null;
    for (const dy of offsets) {
      const lx = T.MathUtils.clamp(sx, halfW + 8, w - halfW - 8);
      const ly = sy + dy;
      if (ly < topSafe || ly > h - botSafe) continue;
      if (placed.some(([px, py, pw]) => Math.abs(px - lx) < pw + halfW + 4 && Math.abs(py - ly) < 20)) continue;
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
  const worldSpan = (orthoCam.right - orthoCam.left) / orthoCam.zoom;
  const pxPerKm = canvas.clientWidth / worldSpan;
  const targetPx = Math.min(130, canvas.clientWidth * 0.22);
  const candidates = [0.5, 1, 2, 5, 10];
  let km = 5;
  for (const c of candidates) {
    if (c * pxPerKm <= targetPx) km = c;
  }
  scaleBar.hidden = false;
  $("#scale-label").textContent = km < 1 ? `${km * 1000} m` : `${km} km (${(km * 0.62137).toFixed(1)} mi)`;
  $("#scale-rule").style.width = `${Math.max(24, Math.round(km * pxPerKm))}px`;
}

function render() {
  if (!renderer || !camera) return;
  positionLabels();
  updateCompassAndScale();
  renderer.render(scene, camera);
}

function setExaggeration(index) {
  state.exagIndex = index;
  const f = exag();
  $("#relief-btn").textContent = `Relief ${f}×`;
  terrainMesh.scale.y = f;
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
    const u = Math.min(1, (now - t0) / duration);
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
  const span = Math.max(25.2 / w, 29.8 / h) / 2;
  orthoCam.left = -w * span;
  orthoCam.right = w * span;
  orthoCam.top = h * span;
  orthoCam.bottom = -h * span;
  orthoCam.updateProjectionMatrix();
}

function applyPreset(key, instant = false) {
  const preset = PRESETS[key];
  if (!preset) return;
  state.preset = key;
  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.preset === key));
  });
  $("#view-title").textContent = preset.title;
  $("#view-sub").textContent = preset.sub;

  switchCamera(preset.ortho);
  if (preset.ortho) {
    orthoCam.zoom = 1;
    orthoCam.updateProjectionMatrix();
  }
  animateCamera(preset.pos, preset.target, instant ? 0 : 700);
}

function framePath(p) {
  if (!p) return;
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

  // Approach from the path's own downslope side so you look straight up the slide path!
  const az = ((p.aspect_deg ?? 180) * Math.PI) / 180;
  const dist = T.MathUtils.clamp(spanM * SCALE * 2.8, 2.5, 11.5);
  const camX = target.x + Math.sin(az) * dist;
  const camZ = target.z - Math.cos(az) * dist; // north is -Z
  const camY = Math.max(target.y + dist * 0.56, 2.8);
  animateCamera([camX, camY, camZ], [target.x, target.y, target.z], 700);
}

function updateLegend() {
  const legend = $("#legend");
  if (!state.showPaths) {
    legend.hidden = true;
  } else {
    legend.hidden = false;
    let html = "";
    if (state.mode === "highway") {
      html =
        `<span style="--sw:${HW_COLORS["SR-210"]}">Hits SR-210</span>` +
        `<span style="--sw:${HW_COLORS["SR-190"]}">Hits SR-190</span>` +
        `<span style="--sw:${HW_COLORS.backcountry}">Off-highway</span>` +
        `<span class="road-swatch" style="--sw:#ffd166">SR-210 / SR-190</span>`;
      if (state.showZones) {
        html += `<span class="road-swatch" style="--sw:#ff6b6b">UDOT no-parking</span>`;
      }
    } else if (state.mode === "slope") {
      html = `<span class="legend-tag">Start slope</span>` +
        SLOPE_BANDS.map(b => `<span style="--sw:${b.color}">${b.label}</span>`).join("");
    } else {
      html = `<span class="legend-tag">Aspect</span>` +
        Object.entries(ASPECT_COLORS).map(([dir, col]) => `<span style="--sw:${col}">${dir}</span>`).join("");
    }
    legend.innerHTML = html;
  }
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

  if (!p || !p.centerline || p.centerline.length < 2) {
    add("text", { x: 160, y: 62, "text-anchor": "middle", fill: "#6f869c", "font-size": 11 }).textContent =
      "Click a mapped path to inspect its elevation profile.";
    cap.textContent = "Steepest-descent centerline sampled on the 10 m DEM.";
    return;
  }

  const pts = [];
  let dist = 0;
  for (let i = 0; i < p.centerline.length; i++) {
    if (i > 0) {
      dist += Math.hypot(p.centerline[i][0] - p.centerline[i - 1][0], p.centerline[i][1] - p.centerline[i - 1][1]);
    }
    pts.push({ d: dist, ft: p.centerline[i][2] * 3.28084 });
  }

  const padL = 42, padR = 10, padT = 10, padB = 22;
  const plotW = 320 - padL - padR;
  const plotH = 118 - padT - padB;
  const maxD = Math.max(dist, 50);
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
  const drop30Ft = maxD * Math.tan(Math.PI / 6) * 3.28084;
  const endRefFt = pts[0].ft - drop30Ft;
  add("line", {
    x1: sx(0), y1: sy(pts[0].ft),
    x2: sx(maxD), y2: sy(endRefFt),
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
  const szPt = pts.find(q => q.ft <= szFt) || pts[0];
  add("circle", { cx: sx(pts[0].d), cy: sy(pts[0].ft), r: 3, fill: "#ffd166" });
  add("circle", { cx: sx(szPt.d), cy: sy(szPt.ft), r: 2.6, fill: "#ffffff", stroke: "#0d151e", "stroke-width": 1 });

  // Distance axis labels
  add("text", { x: padL, y: 113, fill: "#7d95ab", "font-size": 9 }).textContent = "0 ft";
  add("text", { x: 320 - padR, y: 113, "text-anchor": "end", fill: "#7d95ab", "font-size": 9 }).textContent =
    `${Math.round(maxD * 3.28084).toLocaleString("en-US")} ft run`;

  cap.textContent = `Dashed line: 30° reference slope. Dot marks the lower edge of the upper-third starting zone.`;
}

function updateInspector() {
  const p = state.selectedId ? state.byId.get(state.selectedId) : null;
  const badges = $("#path-badges");
  badges.replaceChildren();
  const labels = [...document.querySelectorAll("#path-metrics dt")];

  if (!p) {
    const sr210 = state.paths.filter(q => q.highway === "SR-210").length;
    const sr190 = state.paths.filter(q => q.highway === "SR-190").length;
    const lcc = state.paths.filter(q => q.canyon === "Little Cottonwood").length;
    const bcc = state.paths.length - lcc;
    const named = state.paths.filter(q => q.named).length;
    const summaryLabels = ["Mapped paths", "Named in source", "SR-210 crossings", "SR-190 crossings", "By canyon", "Off-highway"];
    labels.forEach((dt, i) => { dt.textContent = summaryLabels[i]; });
    $("#path-title").textContent = "All mapped paths";
    $("#m-top").textContent = `${state.paths.length} total`;
    $("#m-bottom").textContent = `${named} named`;
    $("#m-drop").textContent = `${sr210} hit SR-210`;
    $("#m-slope").textContent = `${sr190} hit SR-190`;
    $("#m-aspect").textContent = `${lcc} LCC · ${bcc} BCC`;
    $("#m-length").textContent = `${state.paths.length - sr210 - sr190} off-highway`;
    $("#source-attrs").textContent = "Click any path in the scene or list to inspect metrics and its descent profile.";
    $("#frame-path").disabled = true;
    $("#clear-path").hidden = true;
    renderProfileSvg(null);
    return;
  }

  const pathLabels = ["Starting top", "Runout bottom", "Vertical drop", "Start slope (avg / p90)", "Primary aspect", "Slope length / alpha"];
  labels.forEach((dt, i) => { dt.textContent = pathLabels[i]; });

  const bCanyon = document.createElement("span");
  bCanyon.className = "badge";
  bCanyon.textContent = p.canyon === "Little Cottonwood" ? "LCC" : "BCC";
  badges.append(bCanyon);

  const bHw = document.createElement("span");
  bHw.className = "badge " + (p.highway === "SR-210" ? "sr210" : p.highway === "SR-190" ? "sr190" : "backcountry");
  bHw.textContent = p.highway ? `Hits ${p.highway}` : "Off-highway";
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
  $("#clear-path").hidden = false;
  renderProfileSvg(p);
}

function selectPath(id, shouldFrame = false) {
  state.selectedId = id;
  if (terrainUniforms) terrainUniforms.uSelectedId.value = id ?? -1;
  rebuildHoveredHighlight();
  rebuildSelectedHighlight();
  updateInspector();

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

  if (shouldFrame && id) framePath(state.byId.get(id));
  render();
}

function cyclePath(dir) {
  const list = state.filtered.length ? state.filtered : state.paths;
  if (!list.length) return;
  const idx = list.findIndex(p => p.id === state.selectedId);
  const next = idx < 0 ? 0 : (idx + dir + list.length) % list.length;
  selectPath(list[next].id, false);
}

function rebuildPathList() {
  const q = state.search.trim().toLowerCase();
  state.filtered = state.paths.filter(p => {
    if (state.canyon !== "all" && p.canyon !== state.canyon) return false;
    if (state.hwOnly && !p.highway) return false;
    if (q) {
      const hay = `${p.name} ${p.canyon} ${p.id} ${p.highway || ""} ${p.udot_zone || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  $("#list-count").textContent = `${state.filtered.length} shown`;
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
    sub.textContent = `${p.canyon === "Little Cottonwood" ? "LCC" : "BCC"} · ${p.aspect} · ${p.start_slope_mean.toFixed(0)}°${p.highway ? " · " + p.highway : ""}`;
    main.append(nm, sub);

    const drop = document.createElement("span");
    drop.className = "row-drop";
    drop.textContent = `${fmtNum(p.drop_ft)}′`;

    btn.append(dot, main, drop);
    btn.onclick = () => selectPath(p.id, true);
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
  let last = performance.now();
  function tick(now) {
    const dt = Math.min(0.08, (now - last) / 1000);
    last = now;
    if (!pulseDot || !selectedGroup || activeCenterlinePts.length < 2) return;
    pulsePhase = (pulsePhase + dt * 0.34) % 1;
    const segCount = activeCenterlinePts.length - 1;
    const scaled = pulsePhase * segCount;
    const idx = Math.min(segCount - 1, Math.floor(scaled));
    const frac = scaled - idx;
    pulseDot.position.lerpVectors(activeCenterlinePts[idx], activeCenterlinePts[idx + 1], frac);
    pulseDot.scale.setScalar(0.85 + Math.sin(pulsePhase * Math.PI) * 0.4);
    renderer.render(scene, camera);
    pulseRaf = requestAnimationFrame(tick);
  }
  pulseRaf = requestAnimationFrame(tick);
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
  const hits = ray.intersectObject(terrainMesh, false);
  if (!hits.length) return null;
  const { x, z } = hits[0].point;
  const half = state.meta.spanM / 2;
  const xm = x / SCALE + half;
  const ym = half - z / SCALE;
  return { id: pickPathAt(xm, ym), sx: clientX - rect.left, sy: clientY - rect.top };
}

function resize() {
  if (!renderer) return;
  const w = canvas.clientWidth || 1;
  const h = canvas.clientHeight || 1;
  renderer.setSize(w, h, false);
  perspCam.aspect = w / h;
  perspCam.updateProjectionMatrix();
  updateOrthoFrustum();
  for (const mat of lineMaterials) mat.resolution.set(w, h);
  render();
}

function bindEvents() {
  let downPos = null;
  canvas.addEventListener("pointerdown", e => {
    stopCameraAnim();
    downPos = [e.clientX, e.clientY];
  });

  // Coalesce pointer hover raycasts to one per animation frame
  let pendingPointer = null;
  let hoverRaf = null;
  canvas.addEventListener("pointermove", e => {
    if (!state.showPaths || (downPos && e.buttons)) {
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
      if (id !== state.hoveredId) {
        state.hoveredId = id;
        terrainUniforms.uHoveredId.value = id ?? -1;
        rebuildHoveredHighlight();
        canvas.style.cursor = id ? "pointer" : "grab";
        render();
      }
      if (id) {
        const p = state.byId.get(id);
        hoverTip.innerHTML = "";
        const st = document.createElement("strong");
        st.textContent = p.name;
        const sp = document.createElement("span");
        sp.textContent = `${fmtNum(p.drop_ft)}′ · ${p.start_slope_mean.toFixed(0)}° ${p.aspect}`;
        hoverTip.append(st, sp);
        hoverTip.style.left = `${Math.min(canvas.clientWidth - 210, Math.max(8, hit.sx))}px`;
        hoverTip.style.top = `${Math.max(24, hit.sy - 14)}px`;
        hoverTip.hidden = false;
      } else {
        hoverTip.hidden = true;
      }
    });
  });

  canvas.addEventListener("pointerleave", () => {
    hoverTip.hidden = true;
    if (state.hoveredId !== null) {
      state.hoveredId = null;
      terrainUniforms.uHoveredId.value = -1;
      rebuildHoveredHighlight();
      render();
    }
  });

  canvas.addEventListener("click", e => {
    if (!downPos || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 5) return;
    if (!state.showPaths) return;
    const hit = hitTestCanvas(e.clientX, e.clientY);
    if (hit?.id) selectPath(hit.id, false);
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
    stopCameraAnim();
    if (!state.ortho) {
      offset.setFromSpherical(sph);
      camera.position.copy(activeControls.target).add(offset);
    } else {
      camera.position.set(activeControls.target.x, 38, activeControls.target.z + 0.001);
    }
    activeControls.update();
    render();
  });

  // Camera presets
  document.querySelectorAll("[data-preset]").forEach(btn => {
    btn.onclick = () => applyPreset(btn.dataset.preset);
  });

  $("#relief-btn").onclick = () => setExaggeration((state.exagIndex + 1) % EXAG_STEPS.length);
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
      document.querySelectorAll("[data-mode]").forEach(b => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      updatePaletteTexture();
      updateLegend();
      rebuildPathList();
      if (state.selectedId) renderProfileSvg(state.byId.get(state.selectedId));
      render();
    };
  });

  // Layer toggles
  $("#toggle-paths").onclick = () => {
    state.showPaths = !state.showPaths;
    $("#toggle-paths").setAttribute("aria-pressed", String(state.showPaths));
    terrainUniforms.uShowPaths.value = state.showPaths ? 1 : 0;
    allOutlines.visible = state.showPaths;
    if (!state.showPaths) hoverTip.hidden = true;
    updateLegend();
    render();
  };

  $("#toggle-slope").onclick = () => {
    state.showSlope = !state.showSlope;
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

  // Path inspector & list controls
  $("#prev-path").onclick = () => cyclePath(-1);
  $("#next-path").onclick = () => cyclePath(1);
  $("#frame-path").onclick = () => { if (state.selectedId) framePath(state.byId.get(state.selectedId)); };
  $("#clear-path").onclick = () => selectPath(null, false);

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
    };
  });

  $("#hw-only").onclick = () => {
    state.hwOnly = !state.hwOnly;
    $("#hw-only").setAttribute("aria-pressed", String(state.hwOnly));
    rebuildPathList();
  };

  $("#open-notes").onclick = () => $("#notes-dialog").showModal();

  perspControls.addEventListener("change", render);
  orthoControls.addEventListener("change", render);
  new ResizeObserver(resize).observe(canvas);
  reducedMotion.addEventListener("change", updatePulseVisibility);
}

function resetAll() {
  state.showPaths = true;
  state.showZones = true;
  state.showLabels = true;
  $("#toggle-paths").setAttribute("aria-pressed", "true");
  $("#toggle-zones").setAttribute("aria-pressed", "true");
  $("#labels-btn").setAttribute("aria-pressed", "true");
  terrainUniforms.uShowPaths.value = 1;
  allOutlines.visible = true;
  zonesGroup.visible = true;
  setExaggeration(1);
  updateLegend();
  applyPreset("overview", false);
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

  perspCam = new T.PerspectiveCamera(42, 16 / 9, 0.08, 160);
  orthoCam = new T.OrthographicCamera(-12, 12, 12, -12, 0.1, 120);
  camera = perspCam;

  perspControls = new OrbitControls(perspCam, canvas);
  perspControls.enableDamping = false;
  perspControls.maxPolarAngle = Math.PI * 0.485;
  perspControls.minDistance = 2.0;
  perspControls.maxDistance = 48.0;

  orthoControls = new OrbitControls(orthoCam, canvas);
  orthoControls.enableRotate = false;
  orthoControls.enableDamping = false;
  orthoControls.minZoom = 0.75;
  orthoControls.maxZoom = 10;
  orthoControls.enabled = false;
  activeControls = perspControls;

  const loader = new T.TextureLoader();
  const [pathsData, contextData, meshRes, reliefTex, slopeTex, idTex] = await Promise.all([
    fetch("paths.json").then(r => { if (!r.ok) throw Error("paths.json failed"); return r.json(); }),
    fetch("context.json").then(r => { if (!r.ok) throw Error("context.json failed"); return r.json(); }),
    fetch("terrain-mesh.bin").then(r => { if (!r.ok) throw Error("terrain-mesh.bin failed"); return r; }),
    loader.loadAsync("relief-shade.webp"),
    loader.loadAsync("slope-deg.png"),
    loader.loadAsync("paths-id.png")
  ]);

  const rawBuf = await new Response(meshRes.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  state.elevations = new Uint16Array(rawBuf);
  state.meta = pathsData.meta;
  state.paths = pathsData.paths;
  state.context = contextData;
  state.byId = new Map(state.paths.map(p => [p.id, p]));
  if (state.elevations.length !== state.meta.meshSize * state.meta.meshSize) {
    throw Error("Terrain heightfield dimension mismatch");
  }
  computeBBoxes();

  buildTerrain(reliefTex, slopeTex, idTex);
  buildOverlays();
  bindEvents();
  updateLegend();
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
