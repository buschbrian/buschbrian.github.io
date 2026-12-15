// The Grosvenor Arch 3D viewer. story.js imports this module only after the
// reader selects "Open the 3D model". startScene() returns { ready, dispose }.
// All listeners use one AbortSignal, so dispose() removes them, stops the
// render loop and releases the WebGL context.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { SparkRenderer, SplatMesh, dyno } from "@sparkjsdev/spark";
import { SKY_PRESETS, buildDesertSkyDome, buildStarfield, fetchChunks, loadSurfaceMesh, loadTerrain3dep } from "./scene-builders.js";
import { CAMERA_LIMITS, PHOTO_FOV, STOP_VIEWS, STORY_STOPS, applySceneOverrides, fovForAspect, resolveStopView } from "./lib/scene-presets.mjs";
import { compassLabel, headingDegrees } from "./lib/camera.mjs";
import { STUDY_DAYS, clockHourFromSolar, formatClock, skyForAltitude, solarPosition, sunVector } from "./lib/solar.mjs";
import { clampOffset, meshBounds, profileLayout, sectionRange, sectionSegments, tickStep } from "./lib/section.mjs";
import { M_TO_FT, describeMeasurement, formatElevation, formatLength, planProjector, thin, verifyEndpoints } from "./lib/measure.mjs";
import { SCENE_BOX, SLICE_MAX, TARGET_BOX, buildUrl, isSliced } from "./lib/view-state.mjs";
import { cancelPointRestore, createPointRestore, pointRestoreDecision } from "./lib/restore.mjs";
import { openArea } from "./lib/layout.mjs";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeInOut = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const MODE_NAMES = ["Photoreal", "Contours", "Depth", "Normals"];
const SKY_NAMES = { morning: "Morning", golden: "Golden", blue: "Twilight", night: "Starlight" };
const SVG_NS = "http://www.w3.org/2000/svg";
const asset = (path) => new URL(path, import.meta.url).href;
const resolveUrl = (relOrAbs) => (/^https?:\/\//i.test(relOrAbs) ? relOrAbs : asset(`./${relOrAbs}`));
const TARGET_MIN = new THREE.Vector3(TARGET_BOX.minX, TARGET_BOX.minY, TARGET_BOX.minZ);
const TARGET_MAX = new THREE.Vector3(TARGET_BOX.maxX, TARGET_BOX.maxY, TARGET_BOX.maxZ);
const SURFACE_LABELS = { arch: "arch surface model", terrain: "USGS terrain" };
// A signed length, with a true minus sign for values below zero.
const signedLength = (meters, units) => formatLength(meters, units).replace(/^-/, "−");

function abortError() {
  return new DOMException("The 3D view was closed.", "AbortError");
}

function stageError(message, cause) {
  if (cause?.name === "AbortError") return cause;
  return new Error(message, { cause });
}

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function inSceneBox(p) {
  return p.x >= SCENE_BOX.minX && p.x <= SCENE_BOX.maxX && p.y >= SCENE_BOX.minY && p.y <= SCENE_BOX.maxY && p.z >= SCENE_BOX.minZ && p.z <= SCENE_BOX.maxZ;
}

// GPU modifier for the splat. The shader text is unchanged from the first viewer.
function createArchModifier(u) {
  return dyno.dynoBlock(
    { gsplat: dyno.Gsplat },
    { gsplat: dyno.Gsplat },
    ({ gsplat }) => {
      const normal = dyno.gsplatNormal(gsplat);
      const mod = dyno.dyno({
        inTypes: {
          gsplat: dyno.Gsplat,
          normal: "vec3",
          mode: "int",
          sliceY: "float",
          camPos: "vec3",
          sunDir: "vec3",
          tint: "vec3",
          relightAmt: "float",
          hazeColor: "vec3",
          hazeStrength: "float",
          exposure: "float",
        },
        outTypes: { gsplat: dyno.Gsplat },
        inputs: {
          gsplat,
          normal,
          mode: u.mode,
          sliceY: u.sliceY,
          camPos: u.camPos,
          sunDir: u.sunDir,
          tint: u.tint,
          relightAmt: u.relightAmt,
          hazeColor: u.hazeColor,
          hazeStrength: u.hazeStrength,
          exposure: u.exposure,
        },
        statements: ({ inputs, outputs }) => dyno.unindentLines(`
          ${outputs.gsplat} = ${inputs.gsplat};
          vec3 p = ${inputs.gsplat}.center;
          vec3 col = ${inputs.gsplat}.rgba.rgb;
          float a = ${inputs.gsplat}.rgba.a;

          if (p.y > ${inputs.sliceY}) {
            a = 0.0;
          } else if (p.y > ${inputs.sliceY} - 0.35 && ${inputs.sliceY} < 74.0) {
            col = mix(col, vec3(1.0, 0.78, 0.48), 0.84);
          }

          float rHoriz = length(p.xz);
          float edgeFade = 1.0 - smoothstep(188.0, 238.0, rHoriz);
          a *= edgeFade;

          if (${inputs.mode} == 0) {
            vec3 n = normalize(${inputs.normal} + vec3(1e-4));
            float ndl = clamp(dot(n, normalize(${inputs.sunDir})) * 0.5 + 0.5, 0.0, 1.0);
            float shade = mix(1.0, mix(0.76, 1.18, ndl), ${inputs.relightAmt});
            col = col * ${inputs.tint} * shade * ${inputs.exposure};
            if (${inputs.hazeStrength} > 0.00001) {
              float dCam = max(0.0, length(p - ${inputs.camPos}) - 45.0);
              float fog = 1.0 - exp(-pow(dCam * ${inputs.hazeStrength}, 1.25));
              col = mix(col, ${inputs.hazeColor}, clamp(fog, 0.0, 0.65));
            }
          } else if (${inputs.mode} == 1) {
            float hNorm = clamp((p.y + 40.0) / 220.0, 0.0, 1.0);
            vec3 c0 = vec3(0.16, 0.24, 0.34);
            vec3 c1 = vec3(0.36, 0.50, 0.43);
            vec3 c2 = vec3(0.77, 0.63, 0.39);
            vec3 c3 = vec3(0.87, 0.45, 0.25);
            vec3 c4 = vec3(0.98, 0.91, 0.79);
            vec3 ramp = hNorm < 0.25 ? mix(c0, c1, hNorm * 4.0)
                      : hNorm < 0.50 ? mix(c1, c2, (hNorm - 0.25) * 4.0)
                      : hNorm < 0.75 ? mix(c2, c3, (hNorm - 0.50) * 4.0)
                      : mix(c3, c4, (hNorm - 0.75) * 4.0);
            float luma = dot(col, vec3(0.299, 0.587, 0.114));
            vec3 shaded = ramp * mix(0.58, 1.24, luma);
            float minorBand = abs(fract(p.y * 0.5) - 0.5) * 2.0;
            float majorBand = abs(fract(p.y * 0.1) - 0.5) * 2.0;
            float minorLine = 1.0 - smoothstep(0.0, 0.085, minorBand);
            float majorLine = 1.0 - smoothstep(0.0, 0.048, majorBand);
            col = mix(shaded, vec3(0.11, 0.09, 0.08), minorLine * 0.38);
            col = mix(col, vec3(0.98, 0.92, 0.78), majorLine * 0.85);
          } else if (${inputs.mode} == 2) {
            float dCam = length(p - ${inputs.camPos});
            float t = clamp((dCam - 12.0) / 165.0, 0.0, 1.0);
            vec3 nearC = vec3(1.00, 0.85, 0.54);
            vec3 midC = vec3(0.84, 0.33, 0.36);
            vec3 farC = vec3(0.14, 0.20, 0.44);
            col = t < 0.45 ? mix(nearC, midC, t / 0.45) : mix(midC, farC, (t - 0.45) / 0.55);
          } else if (${inputs.mode} == 3) {
            vec3 n = normalize(${inputs.normal} + vec3(1e-4));
            col = n * 0.5 + 0.5;
          }
          ${outputs.gsplat}.rgba = vec4(col, a);
        `),
      });
      return { gsplat: mod.outputs.gsplat };
    }
  );
}

export function startScene({ layer, stop = "below", view = null, onExit = () => {} }) {
  const $ = (id) => document.getElementById(id);
  const ac = new AbortController();
  const { signal } = ac;
  const on = (target, type, fn, options = {}) => target.addEventListener(type, fn, { ...options, signal });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let disposed = false;

  const el = {
    viewport: $("viewport"),
    overlay: $("loading-overlay"),
    loadingStatus: $("loading-status"),
    loadingBar: $("loading-bar"),
    cancel: $("btn-cancel"),
    sceneStatus: $("scene-status"),
    exit: $("btn-exit"),
    measure: $("btn-measure"),
    section: $("btn-section"),
    share: $("btn-share"),
    drawerToggle: $("btn-drawer"),
    drawer: $("controls-drawer"),
    drawerClose: $("btn-drawer-close"),
    presetBar: $("preset-bar"),
    viewpointList: $("viewpoint-list"),
    topBar: $("top-bar"),
    bottomBar: $("bottom-bar"),
    captionTitle: $("caption-title"),
    captionNote: $("caption-note"),
    modeBadge: $("mode-badge"),
    measureStrip: $("measure-strip"),
    measureText: $("measure-text"),
    measureCenter: $("btn-measure-center"),
    measureUndo: $("btn-measure-undo"),
    measureClear: $("btn-measure-clear"),
    measureUnits: $("btn-measure-units"),
    measureExit: $("btn-measure-exit"),
    reticle: $("reticle"),
    sectionPanel: $("section-panel"),
    sectionClose: $("btn-section-close"),
    sectionRemove: $("btn-section-remove"),
    sectionOffset: $("section-offset"),
    sectionOffsetVal: $("section-offset-val"),
    sectionSvg: $("section-svg"),
    sectionSummary: $("section-summary"),
    sectionPhoto: $("btn-section-photo"),
    studyOn: $("study-on"),
    studyDay: $("study-day"),
    studyHour: $("study-hour"),
    studyHourVal: $("study-hour-val"),
    studyReadout: $("study-readout"),
    slice: $("slice-range"),
    sliceVal: $("slice-val"),
    dof: $("dof-range"),
    dofVal: $("dof-val"),
    toggleTerrain: $("toggle-terrain"),
    toggleFlights: $("toggle-flights"),
    togglePhotos: $("toggle-photos"),
    toggleMesh: $("toggle-mesh"),
    toggleUnits: $("toggle-units"),
    toggleOrbit: $("toggle-orbit"),
    hud: $("btn-hud"),
    restoreHud: $("btn-restore-hud"),
    locatorSvg: $("locator-svg"),
    locatorList: $("locator-list"),
    photoStrip: $("photo-strip"),
    statQuality: $("stat-quality"),
    loadHero: $("btn-load-hero"),
    statCamAlt: $("stat-cam-alt"),
    statProbe: $("stat-probe"),
    compassNeedle: $("compass-needle"),
    compassDeg: $("compass-deg"),
    hoverTip: $("hover-tip"),
    measureLabel: $("measure-label"),
  };
  const axisInputs = [...layer.querySelectorAll('input[name="section-axis"]')];
  const modeButtons = [...layer.querySelectorAll("[data-mode]")];
  const skyButtons = [...layer.querySelectorAll("[data-sky]")];

  const state = {
    stop,
    units: view?.units === "m" ? "m" : "ft",
    mode: 0,
    slice: SLICE_MAX,
    baseFov: 50,
    measuring: false,
    points: [],
    orbit: false,
    orbitTime: 0,
    flyAnim: null,
    dof: 0,
    keys: new Set(),
    sun: { source: "preset", key: "morning" },
    previewReady: false,
    // "loading", "ready", "failed" or "none" (no terrain in the scene file).
    surfaceStatus: "loading",
    terrainStatus: "loading",
    message: "",
    cleanReturn: null,
    section: { open: false, axis: "ew", offset: null },
  };
  const pending = { section: view?.section || null };
  // Shared points wait for the layers they need. Any measurement action by the
  // reader cancels them, so a late download cannot replace newer points.
  let pointRestore = createPointRestore(view?.points);
  const cancelRestore = () => {
    pointRestore = cancelPointRestore();
  };
  // Every interactive part of the layer except the loading overlay. These
  // stay inert until the preview mounts.
  const hudParts = [el.viewport, el.topBar, el.bottomBar, el.drawer, el.sectionPanel, el.restoreHud];
  let layoutObserver = null;
  const reticleNdc = new THREE.Vector2(0, 0);

  let renderer = null;
  let canvas = null;
  let scene = null;
  let camera = null;
  let controls = null;
  let spark = null;
  let activeSplat = null;
  let terrainMesh = null;
  let terrainUniforms = null;
  let raycastMesh = null;
  let wireMesh = null;
  let sectionData = null;
  let sectionObjs = null;
  let sectionScheduled = false;
  let locator = null;
  let measureMid = null;
  let tourPositions = null;
  let tourTargets = null;
  let meta = null;
  let tf = null;
  let sceneDefs = null;
  let u = null;
  let skyUniforms = null;
  let stars = null;
  let sunLight = null;
  let flightGroup = null;
  let photoGroup = null;
  const lineMats = [];
  const photoPickables = [];
  const viewButtons = new Map();
  const measureGroup = new THREE.Group();
  const pinGeo = new THREE.SphereGeometry(0.45, 16, 16);
  const pinMat = new THREE.MeshBasicMaterial({ color: 0xffcea5, depthTest: false });
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  function checkAborted() {
    if (disposed || signal.aborted) throw abortError();
  }

  function setProgress(pct, text) {
    el.loadingBar.style.width = `${clamp(pct, 4, 100)}%`;
    if (text) el.loadingStatus.textContent = text;
  }

  // The status line keeps the latest message and any lasting problem with a
  // layer, so a later message cannot hide a failure.
  function renderStatus() {
    const notes = [];
    if (state.surfaceStatus === "failed") notes.push("The surface model is not available, so measurement and the section are off.");
    if (state.terrainStatus === "failed") notes.push("The USGS terrain is not available, so the arch shows without the land around it.");
    el.sceneStatus.textContent = [state.message, ...notes].filter(Boolean).join(" ");
  }

  function announce(text) {
    state.message = text;
    renderStatus();
  }

  // Terrain and surface controls follow the load state of their layer.
  function syncLayerControls() {
    const terrainReady = state.terrainStatus === "ready" && Boolean(terrainMesh);
    el.toggleTerrain.disabled = !terrainReady;
    setPressed(el.toggleTerrain, terrainReady && terrainMesh.visible);
    el.toggleTerrain.textContent = {
      loading: "USGS 3DEP terrain (loading)",
      ready: "USGS 3DEP terrain",
      failed: "USGS 3DEP terrain (not available)",
      none: "USGS 3DEP terrain (not in this scene)",
    }[state.terrainStatus];
    const surfaceReady = state.surfaceStatus === "ready" && Boolean(wireMesh);
    el.toggleMesh.disabled = !surfaceReady;
    setPressed(el.toggleMesh, surfaceReady && wireMesh.visible);
    el.toggleMesh.textContent = {
      loading: "Surface wireframe (loading)",
      ready: "Surface wireframe",
      failed: "Surface wireframe (not available)",
    }[state.surfaceStatus] || "Surface wireframe";
  }

  function setHudInert(inert) {
    for (const part of hudParts) part.inert = inert;
  }

  // Keeps the panels clear of the top and bottom bars, and puts the center
  // ring, and the point it marks, in the middle of the open part of the view.
  function updateLayout() {
    if (disposed) return;
    const box = layer.getBoundingClientRect();
    const clean = layer.classList.contains("is-clean");
    const topH = el.topBar.getBoundingClientRect().bottom - box.top;
    const barTop = el.bottomBar.getBoundingClientRect().top - box.top;
    layer.style.setProperty("--ga-top-h", `${Math.max(0, Math.round(topH))}px`);
    layer.style.setProperty("--ga-bottom-h", `${Math.max(0, Math.round(box.height - barTop))}px`);
    // On small screens the bottom bar is hidden while a panel is open. In
    // clean view the CSS hides every panel, so none of them takes space.
    const shown = (node) => !node.hidden && getComputedStyle(node).visibility !== "hidden";
    const panels = [el.drawer, el.sectionPanel].map((panel) => {
      const r = panel.getBoundingClientRect();
      return { left: r.left - box.left, top: r.top - box.top, visible: shown(panel) };
    });
    const { x, y } = openArea({
      width: box.width,
      height: box.height,
      topBottom: topH,
      barTop,
      barHidden: !shown(el.bottomBar),
      clean,
      panels,
    });
    el.reticle.style.left = `${x}px`;
    el.reticle.style.top = `${y}px`;
    reticleNdc.set((x / box.width) * 2 - 1, -((y / box.height) * 2 - 1));
  }

  function setPressed(button, on) {
    button.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function resetUi() {
    el.overlay.hidden = false;
    setHudInert(true);
    setProgress(4, "Starting the 3D view.");
    state.message = "";
    el.sceneStatus.textContent = "";
    el.drawerToggle.setAttribute("aria-expanded", "false");
    setPressed(el.section, false);
    el.section.setAttribute("aria-expanded", "false");
    el.viewpointList.replaceChildren();
    layer.style.removeProperty("--ga-top-h");
    layer.style.removeProperty("--ga-bottom-h");
    el.drawer.hidden = true;
    el.drawerToggle.setAttribute("aria-expanded", "false");
    el.measureStrip.hidden = true;
    setPressed(el.measure, false);
    el.measure.disabled = true;
    setPressed(el.section, false);
    el.section.disabled = true;
    el.sectionPanel.hidden = true;
    el.reticle.hidden = true;
    el.hoverTip.hidden = true;
    el.measureLabel.hidden = true;
    el.toggleTerrain.disabled = true;
    setPressed(el.toggleTerrain, false);
    el.toggleTerrain.textContent = "USGS 3DEP terrain (loading)";
    el.toggleMesh.disabled = true;
    setPressed(el.toggleMesh, false);
    el.toggleMesh.textContent = "Surface wireframe (loading)";
    setPressed(el.toggleFlights, false);
    setPressed(el.togglePhotos, false);
    setPressed(el.toggleOrbit, false);
    el.toggleOrbit.disabled = false;
    setPressed(el.hud, false);
    el.restoreHud.hidden = true;
    layer.classList.remove("is-clean", "is-measuring", "has-panel");
    el.reticle.style.removeProperty("left");
    el.reticle.style.removeProperty("top");
    el.studyOn.checked = false;
    el.slice.value = String(SLICE_MAX);
    el.sliceVal.textContent = "Full height";
    el.dof.value = "0";
    el.dofVal.textContent = "Off";
    el.loadHero.hidden = true;
    el.loadHero.disabled = false;
    el.statQuality.textContent = "Loading";
    el.statCamAlt.textContent = "--";
    el.statProbe.textContent = "--";
    el.captionTitle.textContent = "";
    el.captionNote.textContent = "";
    el.modeBadge.textContent = "Mode: Photoreal";
    el.presetBar.replaceChildren();
    el.photoStrip.replaceChildren();
    el.locatorList.replaceChildren();
    el.locatorSvg.replaceChildren();
    el.sectionSvg.replaceChildren();
    el.sectionSummary.textContent = "The section appears when the surface model loads.";
    for (const b of modeButtons) setPressed(b, b.dataset.mode === "0");
    for (const b of skyButtons) setPressed(b, b.dataset.sky === "morning");
  }

  function markSplatDirty() {
    if (activeSplat && typeof activeSplat.updateVersion === "function") activeSplat.updateVersion();
  }

  function setCaption(title, note) {
    el.captionTitle.textContent = title || "";
    el.captionNote.textContent = note || "";
  }

  function elevation(localY) {
    return formatElevation(localY, tf.floor_asl_m, state.units);
  }

  // --- Sun and sky: one owner at a time, a preset or the solar study ---
  function presetSun(p) {
    const elRad = THREE.MathUtils.degToRad(p.elevation);
    const azRad = THREE.MathUtils.degToRad(p.azimuth);
    const c = Math.cos(elRad);
    return new THREE.Vector3(c * Math.sin(azRad), Math.sin(elRad), -c * Math.cos(azRad)).normalize();
  }

  function applySky(key, sunVec) {
    const p = SKY_PRESETS[key] || SKY_PRESETS.morning;
    const vec = sunVec || presetSun(p);
    skyUniforms.uZenith.value.copy(p.zenith);
    skyUniforms.uMidSky.value.copy(p.midSky);
    skyUniforms.uHorizon.value.copy(p.horizon);
    skyUniforms.uGround.value.copy(p.ground);
    skyUniforms.uSunDir.value.copy(vec);
    skyUniforms.uSunColor.value.copy(p.sunColor);
    skyUniforms.uCloudAlpha.value = p.cloudAlpha;
    sunLight.position.copy(vec).multiplyScalar(300);
    u.sunDir.value.copy(vec);
    u.tint.value.copy(p.tint);
    u.relightAmt.value = p.relightAmt;
    u.hazeColor.value.copy(p.hazeColor);
    u.hazeStrength.value = p.hazeStrength;
    u.exposure.value = p.exposure;
    stars.material.opacity = p.starsOpacity;
    stars.visible = p.starsOpacity > 0.01;
    if (terrainUniforms) {
      terrainUniforms.uSunDir.value.copy(vec);
      terrainUniforms.uTint.value.copy(p.tint);
      terrainUniforms.uRelightAmt.value = p.relightAmt;
      terrainUniforms.uExposure.value = p.exposure;
      terrainUniforms.uHorizon.value.copy(p.horizon);
    }
    markSplatDirty();
  }

  function setSkyPreset(key) {
    state.sun = { source: "preset", key };
    state.lastSky = key;
    el.studyOn.checked = false;
    applySky(key, null);
    for (const b of skyButtons) setPressed(b, b.dataset.sky === key);
    el.studyReadout.textContent = `The solar study is off. The ${SKY_NAMES[key] || "Morning"} sky preset controls the sun.`;
  }

  function applyStudy() {
    const day = STUDY_DAYS.find((d) => d.id === el.studyDay.value) || STUDY_DAYS[0];
    const hour = Number(el.studyHour.value);
    el.studyHourVal.textContent = formatClock(hour);
    if (!el.studyOn.checked) return;
    const pos = solarPosition({ dayOfYear: day.dayOfYear, solarHour: hour, latitudeDeg: tf.lat0 });
    const key = skyForAltitude(pos.altitudeDeg);
    state.sun = { source: "study", key };
    applySky(key, new THREE.Vector3(...sunVector(pos.altitudeDeg, pos.azimuthDeg)));
    for (const b of skyButtons) setPressed(b, false);
    const clock = formatClock(clockHourFromSolar(hour, day.dayOfYear, tf.lon0, day.utcOffsetHours));
    const direction = `Sun direction ${Math.round(pos.azimuthDeg)}° (${compassLabel(pos.azimuthDeg)}).`;
    const height = pos.belowHorizon
      ? `The sun is ${Math.abs(pos.altitudeDeg).toFixed(1)}° below the horizon. No direct sun reaches the terrain.`
      : `Altitude ${pos.altitudeDeg.toFixed(1)}° above the horizon.`;
    el.studyReadout.textContent = `${direction} ${height} This solar time is about ${clock} ${day.zone} on a clock.`;
  }

  function reapplySun() {
    if (state.sun.source === "study") applyStudy();
    else applySky(state.sun.key, null);
  }

  // --- Mode, slice, units ---
  function sliceUniform(v) {
    return v >= SLICE_MAX ? 600.0 : v;
  }

  function setMode(m) {
    state.mode = m;
    u.mode.value = m;
    if (terrainUniforms) terrainUniforms.uMode.value = m;
    markSplatDirty();
    for (const b of modeButtons) setPressed(b, Number(b.dataset.mode) === m);
    el.modeBadge.textContent = `Mode: ${MODE_NAMES[m]}`;
  }

  function setSlice(v) {
    state.slice = clamp(v, 2, SLICE_MAX);
    el.slice.value = String(state.slice);
    u.sliceY.value = sliceUniform(state.slice);
    if (terrainUniforms) terrainUniforms.uSliceY.value = sliceUniform(state.slice);
    markSplatDirty();
    el.sliceVal.textContent = isSliced(state.slice) ? elevation(state.slice) : "Full height";
    // A slice suspends measurement, so shared points still waiting are dropped.
    if (isSliced(state.slice)) cancelRestore();
    if (isSliced(state.slice) && (state.measuring || state.points.length > 0)) {
      stopMeasure();
      announce("Measurement is off while the slice hides rock. The points are cleared.");
    }
    updateGates();
  }

  function setUnits(units) {
    state.units = units === "m" ? "m" : "ft";
    const label = state.units === "m" ? "Units: meters" : "Units: feet";
    el.toggleUnits.textContent = label;
    setPressed(el.toggleUnits, state.units === "m");
    el.measureUnits.textContent = state.units === "m" ? "Units: m" : "Units: ft";
    el.measureUnits.setAttribute("aria-label", label);
    if (tf) el.sliceVal.textContent = isSliced(state.slice) ? elevation(state.slice) : "Full height";
    if (tf) renderMeasure();
    if (state.section.open) scheduleSection();
  }

  function updateGates() {
    const surface = state.previewReady && state.surfaceStatus === "ready";
    el.measure.disabled = !surface || isSliced(state.slice);
    el.section.disabled = !surface || !sectionData || !(sectionData.ranges.ew || sectionData.ranges.ns);
  }

  // --- Camera movement ---
  function stopOrbit() {
    if (!state.orbit) return;
    state.orbit = false;
    setPressed(el.toggleOrbit, false);
  }

  function flyTo(pos, target, fov, title, note) {
    stopOrbit();
    if (reduceMotion.matches) {
      state.flyAnim = null;
      camera.position.set(...pos);
      controls.target.set(...target);
      state.baseFov = fov;
      controls.update();
    } else {
      state.flyAnim = {
        t0: performance.now(),
        duration: 1450,
        p0: camera.position.clone(),
        p1: new THREE.Vector3(...pos),
        q0: controls.target.clone(),
        q1: new THREE.Vector3(...target),
        f0: state.baseFov,
        f1: fov,
      };
    }
    if (title) setCaption(title, note);
  }

  function setActiveView(id) {
    for (const [key, button] of viewButtons) setPressed(button, key === id);
  }

  function goToStop(s) {
    const v = resolveStopView(sceneDefs, s);
    if (!v) return;
    state.stop = v.stop;
    setActiveView(`stop-${v.stop}`);
    flyTo(v.pos, v.target, v.fov, v.title, v.note);
  }

  function goToPreset(preset) {
    setActiveView(`preset-${preset.id}`);
    flyTo(preset.pos, preset.target, preset.fov, preset.title, preset.note);
  }

  function goToPhoto(photo) {
    setActiveView(null);
    flyTo(photo.pos, photo.target, PHOTO_FOV, photo.title, photo.desc);
  }

  // --- Resize ---
  function resize() {
    if (!renderer || disposed) return;
    const w = Math.max(1, layer.clientWidth);
    const h = Math.max(1, layer.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w <= 900 ? 1.5 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = fovForAspect(state.baseFov, camera.aspect);
    camera.updateProjectionMatrix();
    for (const m of lineMats) m.resolution.set(w, h);
    updateLayout();
    // The profile is drawn at the panel's real width, so it is redrawn here.
    if (state.section.open && !el.sectionPanel.hidden) scheduleSection();
  }

  // --- Picking ---
  function setNdcFromEvent(ev) {
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  }

  // Ignores surfaces that the slice hides and terrain inside the inner cut.
  function pickSurface() {
    const targets = [];
    if (raycastMesh) targets.push(raycastMesh);
    if (terrainMesh && terrainMesh.visible) targets.push(terrainMesh);
    if (targets.length === 0) return null;
    const hits = raycaster.intersectObjects(targets, false);
    const cut = terrainUniforms ? terrainUniforms.uInnerCut.value : 212.0;
    const top = isSliced(state.slice) ? state.slice : Infinity;
    for (const h of hits) {
      if (h.point.y > top) continue;
      if (h.object === terrainMesh && Math.hypot(h.point.x, h.point.z) < cut) continue;
      return { hit: h, surface: h.object === terrainMesh ? "terrain" : "arch" };
    }
    return null;
  }

  // --- Measurement ---
  function clearMeasureObjects() {
    while (measureGroup.children.length) {
      const c = measureGroup.children.pop();
      if (c.geometry && c.geometry !== pinGeo) c.geometry.dispose();
      if (c.material && c.material !== pinMat) c.material.dispose();
    }
  }

  function renderMeasure() {
    clearMeasureObjects();
    measureMid = null;
    el.measureLabel.hidden = true;
    for (const pt of state.points) {
      const m = new THREE.Mesh(pinGeo, pinMat);
      m.position.copy(pt.p);
      m.renderOrder = 10;
      measureGroup.add(m);
    }
    let text = "Tap two points, or aim the ring and select Mark (Enter in the 3D view).";
    if (state.points.length === 1) {
      const a = state.points[0];
      text = `Point A is on the ${SURFACE_LABELS[a.surface]} at ${elevation(a.p.y)}. Mark point B.`;
    } else if (state.points.length === 2) {
      const [a, b] = state.points;
      const direct = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([a.p, b.p]),
        new THREE.LineBasicMaterial({ color: 0xffcea5, depthTest: false })
      );
      direct.renderOrder = 9;
      measureGroup.add(direct);
      const corner = new THREE.Vector3(b.p.x, a.p.y, b.p.z);
      const legs = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([a.p, corner, b.p]),
        new THREE.LineBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.78, depthTest: false })
      );
      legs.renderOrder = 8;
      measureGroup.add(legs);
      const surfaces = [SURFACE_LABELS[a.surface], SURFACE_LABELS[b.surface]];
      const d = describeMeasurement(a.p.toArray(), b.p.toArray(), state.units, surfaces);
      text = d.text;
      measureMid = a.p.clone().add(b.p).multiplyScalar(0.5);
      el.measureLabel.textContent = `${formatLength(d.direct, state.units)} (rise ${formatLength(d.rise, state.units)})`;
    }
    el.measureText.textContent = text;
    el.measureUndo.disabled = state.points.length === 0;
    el.measureClear.disabled = state.points.length === 0;
  }

  function addPoint(point, surface) {
    if (!inSceneBox(point)) {
      el.measureText.textContent = "That point is too far from the arch. Select a point closer to the arch.";
      return;
    }
    cancelRestore();
    if (state.points.length >= 2) state.points = [];
    state.points.push({ p: point.clone(), surface });
    renderMeasure();
  }

  // Only the restore of a shared link passes restoring: true. Every other
  // start comes from the reader and cancels a restore that is still waiting.
  function startMeasure({ restoring = false } = {}) {
    if (el.measure.disabled) return;
    if (!restoring) cancelRestore();
    state.measuring = true;
    stopOrbit();
    el.toggleOrbit.disabled = true;
    setPressed(el.measure, true);
    el.measureStrip.hidden = false;
    el.reticle.hidden = false;
    layer.classList.add("is-measuring");
    renderMeasure();
    updateLayout();
  }

  function stopMeasure() {
    cancelRestore();
    state.measuring = false;
    state.points = [];
    setPressed(el.measure, false);
    el.measureStrip.hidden = true;
    el.reticle.hidden = true;
    layer.classList.remove("is-measuring");
    el.toggleOrbit.disabled = false;
    if (tf) renderMeasure();
    updateLayout();
  }

  // Picks the surface under the visible ring, which sits in the middle of the
  // open part of the view.
  function markCenter() {
    if (!state.measuring) return;
    updateLayout();
    raycaster.setFromCamera(reticleNdc, camera);
    const pick = pickSurface();
    if (!pick) {
      el.measureText.textContent = "No surface is under the center ring. Move the view and try again.";
      return;
    }
    addPoint(pick.hit.point, pick.surface);
  }

  // --- Vertical section ---
  function sectionRangeFor(axis) {
    return sectionData?.ranges[axis] || null;
  }

  // The section has two parts: the cut in the 3D view (state.section.open)
  // and the panel. Hiding the panel keeps the cut, so the reader can see it
  // with the whole model. The Section button is pressed while a cut exists and
  // expanded while its panel is shown.
  function syncPanels() {
    layer.classList.toggle("has-panel", !el.drawer.hidden || !el.sectionPanel.hidden);
    el.section.setAttribute("aria-expanded", el.sectionPanel.hidden ? "false" : "true");
    setPressed(el.section, state.section.open);
  }

  function hideSectionPanel({ focus = false } = {}) {
    el.sectionPanel.hidden = true;
    syncPanels();
    updateLayout();
    if (focus) el.section.focus();
  }

  // The settings drawer and the section panel can overlap, so only one is
  // open at a time. focus moves to the panel that opens.
  function openSection(axis = state.section.axis, offset = state.section.offset, { focus = false } = {}) {
    if (!sectionData) return;
    let useAxis = axis;
    if (!sectionRangeFor(useAxis)) useAxis = useAxis === "ew" ? "ns" : "ew";
    const range = sectionRangeFor(useAxis);
    if (!range) return;
    if (!el.drawer.hidden) setDrawer(false);
    state.section.open = true;
    state.section.axis = useAxis;
    state.section.offset = clampOffset(range, offset);
    for (const r of axisInputs) r.checked = r.value === useAxis;
    el.sectionOffset.min = range.min.toFixed(2);
    el.sectionOffset.max = range.max.toFixed(2);
    el.sectionOffset.value = String(state.section.offset);
    el.sectionPanel.hidden = false;
    syncPanels();
    if (!sectionObjs) {
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ color: 0xffcea5, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false })
      );
      plane.renderOrder = 998;
      // The cut is drawn last and over everything, as a dark outline under a
      // bright line, so it stays visible over the splat, sky and terrain.
      const geometry = new LineSegmentsGeometry();
      const w = Math.max(1, layer.clientWidth);
      const h = Math.max(1, layer.clientHeight);
      const outlineMat = new LineMaterial({ color: 0x0b1622, linewidth: 5, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, resolution: new THREE.Vector2(w, h) });
      const lineMat = new LineMaterial({ color: 0xffcea5, linewidth: 2.5, transparent: true, depthTest: false, depthWrite: false, resolution: new THREE.Vector2(w, h) });
      const outline = new LineSegments2(geometry, outlineMat);
      const lines = new LineSegments2(geometry, lineMat);
      outline.renderOrder = 999;
      lines.renderOrder = 1000;
      outline.visible = false;
      lines.visible = false;
      lineMats.push(outlineMat, lineMat);
      scene.add(plane, outline, lines);
      sectionObjs = { plane, outline, lines, geometry };
    }
    updateLayout();
    if (focus) el.sectionClose.focus();
    scheduleSection();
  }

  // Removes the cut from the 3D view and hides the panel.
  function closeSection({ focus = false } = {}) {
    state.section.open = false;
    el.sectionPanel.hidden = true;
    syncPanels();
    if (sectionObjs) {
      scene.remove(sectionObjs.plane, sectionObjs.outline, sectionObjs.lines);
      sectionObjs.plane.geometry.dispose();
      sectionObjs.plane.material.dispose();
      sectionObjs.geometry.dispose();
      for (const m of [sectionObjs.outline.material, sectionObjs.lines.material]) {
        const i = lineMats.indexOf(m);
        if (i >= 0) lineMats.splice(i, 1);
        m.dispose();
      }
      sectionObjs = null;
    }
    updateLayout();
    if (focus) el.section.focus();
  }

  function scheduleSection() {
    if (sectionScheduled) return;
    sectionScheduled = true;
    requestAnimationFrame(() => {
      sectionScheduled = false;
      if (!disposed && state.section.open && sectionObjs) updateSection();
    });
  }

  function describeOffset(axis, offset) {
    const center = axis === "ns" ? tf.arch_span_three[0] : tf.arch_span_three[2];
    const d = offset - center;
    if (Math.abs(d) < 0.25) return "through the span center";
    const dir = axis === "ns" ? (d > 0 ? "east" : "west") : (d > 0 ? "south" : "north");
    return `${formatLength(Math.abs(d), state.units)} ${dir} of the span center`;
  }

  function updateSection() {
    const { axis, offset } = state.section;
    const { positions, indices, bounds } = sectionData;
    const segs = sectionSegments(positions, indices, axis, offset);
    // A new geometry for each update. The replaced one is disposed.
    const geo = new LineSegmentsGeometry();
    if (segs.length > 0) {
      const arr = new Float32Array(segs.length * 6);
      segs.forEach((s, i) => arr.set([s[4], s[1], s[5], s[6], s[3], s[7]], i * 6));
      geo.setPositions(arr);
    }
    sectionObjs.geometry.dispose();
    sectionObjs.geometry = geo;
    sectionObjs.outline.geometry = geo;
    sectionObjs.lines.geometry = geo;
    sectionObjs.outline.visible = segs.length > 0;
    sectionObjs.lines.visible = segs.length > 0;
    const plane = sectionObjs.plane;
    const width = axis === "ns" ? bounds.maxZ - bounds.minZ : bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    plane.scale.set(width + 4, height + 4, 1);
    plane.rotation.set(0, axis === "ns" ? Math.PI / 2 : 0, 0);
    plane.position.set(
      axis === "ns" ? offset : (bounds.minX + bounds.maxX) / 2,
      (bounds.minY + bounds.maxY) / 2,
      axis === "ns" ? (bounds.minZ + bounds.maxZ) / 2 : offset
    );
    el.sectionOffsetVal.textContent = describeOffset(axis, offset);
    drawProfile(segs, axis);
  }

  // The SVG uses its rendered width as its coordinate width, so text and
  // lines draw at their true pixel size in a narrow panel. The plot keeps one
  // scale for both axes, inside gutters for the tick labels and the titles.
  function drawProfile(segs, axis) {
    const svg = el.sectionSvg;
    const rendered = Math.round(svg.getBoundingClientRect().width);
    const W = rendered >= 200 ? rendered : 480;
    const H = Math.round(clamp(W * 0.55, 180, 270));
    const padL = 62;
    const padR = 12;
    const padT = 12;
    const padB = 46;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren(svgNode("rect", { x: 0, y: 0, width: W, height: H, rx: 6, fill: "#0d1b2c" }));
    const planeName = axis === "ns" ? "North to south plane" : "East to west plane";
    const where = describeOffset(axis, state.section.offset);
    const fit = profileLayout(segs, plotW, plotH, 0);
    if (!fit) {
      const t = svgNode("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: "#faf9f5", "font-size": 13 });
      t.textContent = "No surface on the plane here.";
      svg.append(t);
      el.sectionSummary.textContent = `${planeName}, ${where}. The plane misses the surface model at this position.`;
      return;
    }
    const sx = (u) => padL + fit.sx(u);
    const sy = (y) => padT + fit.sy(y);
    const k = state.units === "m" ? 1 : M_TO_FT;
    const unit = state.units === "m" ? "m" : "ft";
    const uCenter = axis === "ns" ? -tf.arch_span_three[2] : tf.arch_span_three[0];
    const { extent } = fit;
    const signed = (v) => String(Math.round(v)).replace(/^-/, "−");
    const grid = { stroke: "#faf9f5", "stroke-opacity": 0.16, "stroke-width": 1 };
    const label = { fill: "#faf9f5", "fill-opacity": 0.9, "font-size": 12 };
    const yStep = tickStep((extent.yMax - extent.yMin) * k, Math.max(2, Math.floor(plotH / 40)));
    for (let v = Math.ceil((extent.yMin * k) / yStep) * yStep; v <= extent.yMax * k + 1e-9; v += yStep) {
      const y = sy(v / k);
      svg.append(svgNode("line", { x1: padL - 4, x2: W - padR, y1: y, y2: y, ...grid }));
      const t = svgNode("text", { x: padL - 8, y: y + 4, "text-anchor": "end", ...label });
      t.textContent = signed(v);
      svg.append(t);
    }
    if (extent.yMin < 0 && extent.yMax > 0) {
      svg.append(svgNode("line", { x1: padL - 4, x2: W - padR, y1: sy(0), y2: sy(0), stroke: "#faf9f5", "stroke-opacity": 0.5, "stroke-width": 1, "stroke-dasharray": "3 3" }));
    }
    const uMinRel = (extent.uMin - uCenter) * k;
    const uMaxRel = (extent.uMax - uCenter) * k;
    const uStep = tickStep(uMaxRel - uMinRel, Math.max(2, Math.floor(plotW / 72)));
    for (let v = Math.ceil(uMinRel / uStep) * uStep; v <= uMaxRel + 1e-9; v += uStep) {
      const x = sx(v / k + uCenter);
      svg.append(svgNode("line", { x1: x, x2: x, y1: padT, y2: H - padB + 4, ...grid }));
      const t = svgNode("text", { x, y: H - padB + 18, "text-anchor": "middle", ...label });
      t.textContent = signed(v);
      svg.append(t);
    }
    const path = { d: fit.path, fill: "none", "stroke-linecap": "round", transform: `translate(${padL} ${padT})` };
    svg.append(svgNode("path", { ...path, stroke: "#0b1622", "stroke-width": 4 }));
    svg.append(svgNode("path", { ...path, stroke: "#ffcea5", "stroke-width": 1.8 }));
    const xTitle = svgNode("text", { x: padL + plotW / 2, y: H - 7, "text-anchor": "middle", ...label });
    xTitle.textContent = `${axis === "ns" ? "South − / north +" : "West − / east +"} of span center (${unit})`;
    svg.append(xTitle);
    const yMid = padT + plotH / 2;
    const yTitle = svgNode("text", { x: 14, y: yMid, "text-anchor": "middle", transform: `rotate(-90 14 ${yMid})`, ...label });
    yTitle.textContent = `Height (${unit})`;
    svg.append(yTitle);
    const along = (v) => {
      const d = (v - uCenter) * k;
      const dir = axis === "ns" ? (d >= 0 ? "north" : "south") : (d >= 0 ? "east" : "west");
      return `${Math.abs(Math.round(d)).toLocaleString("en-US")} ${unit} ${dir}`;
    };
    el.sectionSummary.textContent =
      `${planeName}, ${where}. It cuts ${segs.length.toLocaleString("en-US")} surface triangles, ` +
      `from ${along(extent.uMin)} to ${along(extent.uMax)} of the span center. ` +
      `Heights run from ${signedLength(extent.yMin, state.units)} to ${signedLength(extent.yMax, state.units)} from the model’s zero height. ` +
      "Both axes use one scale.";
  }

  // --- Locator ---
  function buildLocator(photos) {
    const flights = Object.values(meta.flights);
    const all = [...flights.flatMap((f) => f.points), ...photos.map((p) => p.pos), tf.arch_span_three];
    const project = planProjector(all, 280, 280, 18);
    const svg = el.locatorSvg;
    svg.append(svgNode("rect", { x: 0, y: 0, width: 280, height: 280, rx: 8, fill: "#0d1b2c" }));
    for (const f of flights) {
      const pts = thin(f.points, 2).map((p) => project(p).map((v) => v.toFixed(1)).join(",")).join(" ");
      svg.append(svgNode("polyline", { points: pts, fill: "none", stroke: f.color, "stroke-width": 1.5, "stroke-opacity": 0.85 }));
    }
    const [ax, ay] = project(tf.arch_span_three);
    svg.append(svgNode("rect", { x: ax - 4, y: ay - 4, width: 8, height: 8, fill: "#ffcea5" }));
    for (const ph of photos) {
      const [x, y] = project(ph.pos);
      svg.append(svgNode("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: 3.5, fill: "#faf9f5", stroke: "#142a42", "stroke-width": 1 }));
    }
    svg.append(svgNode("path", { d: "M262 30 L268 14 L274 30 Z", fill: "#faf9f5" }));
    const n = svgNode("text", { x: 268, y: 44, "text-anchor": "middle", fill: "#faf9f5", "font-size": 11 });
    n.textContent = "N";
    svg.append(n);
    const wedge = svgNode("path", { d: "", fill: "#974421", "fill-opacity": 0.6, stroke: "#ffcea5", "stroke-width": 1 });
    const dot = svgNode("circle", { cx: 0, cy: 0, r: 4, fill: "#ffcea5" });
    svg.append(wedge, dot);
    locator = { project, wedge, dot };

    const addStopButton = (label, handler) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      on(b, "click", handler);
      el.locatorList.append(b);
    };
    for (const s of STORY_STOPS) addStopButton(`Story stop: ${STOP_VIEWS[s].label}`, () => goToStop(s));
    for (const ph of photos) addStopButton(`Raw still: ${ph.title}`, () => goToPhoto(ph));
  }

  const lookDir = new THREE.Vector3();
  function updateLocator() {
    if (!locator) return;
    const [rx, ry] = locator.project([camera.position.x, camera.position.y, camera.position.z]);
    const x = clamp(rx, 6, 274);
    const y = clamp(ry, 6, 274);
    camera.getWorldDirection(lookDir);
    const h = THREE.MathUtils.degToRad(headingDegrees([lookDir.x, lookDir.y, lookDir.z]));
    const len = 36;
    const spread = THREE.MathUtils.degToRad(22);
    const p1 = [x + len * Math.sin(h - spread), y - len * Math.cos(h - spread)];
    const p2 = [x + len * Math.sin(h + spread), y - len * Math.cos(h + spread)];
    locator.wedge.setAttribute("d", `M${x.toFixed(1)} ${y.toFixed(1)}L${p1[0].toFixed(1)} ${p1[1].toFixed(1)}L${p2[0].toFixed(1)} ${p2[1].toFixed(1)}Z`);
    locator.dot.setAttribute("cx", x.toFixed(1));
    locator.dot.setAttribute("cy", y.toFixed(1));
  }

  // --- Drawer and clean view ---
  function setDrawer(open, { focus = false } = {}) {
    if (open && !el.sectionPanel.hidden) hideSectionPanel();
    el.drawer.hidden = !open;
    el.drawerToggle.setAttribute("aria-expanded", open ? "true" : "false");
    syncPanels();
    updateLayout();
    if (focus) (open ? el.drawerClose : el.drawerToggle).focus();
  }

  const isShown = (node) => Boolean(node && node.isConnected && !node.closest("[hidden]") && node.getClientRects().length > 0);

  // Clean view hides the controls. Focus goes to the restore button, and
  // back to the control that was in use, or to the 3D view, on return.
  function setCleanView(onState) {
    if (onState === layer.classList.contains("is-clean")) return;
    if (onState) {
      const active = document.activeElement;
      state.cleanReturn = active && layer.contains(active) && active !== el.restoreHud ? active : canvas;
    }
    layer.classList.toggle("is-clean", onState);
    setPressed(el.hud, onState);
    el.restoreHud.hidden = !onState;
    updateLayout();
    if (onState) {
      el.restoreHud.focus();
    } else {
      const back = isShown(state.cleanReturn) ? state.cleanReturn : canvas;
      state.cleanReturn = null;
      back?.focus({ preventScroll: true });
    }
  }

  // --- Share ---
  function currentViewState() {
    const r = (v) => Math.round(v * 100) / 100;
    const s = {
      camera: { pos: camera.position.toArray().map(r), target: controls.target.toArray().map(r) },
      fov: clamp(Math.round(state.baseFov * 10) / 10, CAMERA_LIMITS.minFov, CAMERA_LIMITS.maxFov),
      mode: state.mode,
      slice: state.slice,
      units: state.units,
    };
    if (state.section.open && Number.isFinite(state.section.offset)) {
      s.section = { axis: state.section.axis, offset: r(state.section.offset) };
    }
    if (state.points.length > 0 && !isSliced(state.slice)) {
      s.points = state.points.map((pt) => ({ surface: pt.surface, pos: pt.p.toArray().map(r) }));
    }
    return s;
  }

  async function shareView() {
    const url = buildUrl(window.location.href, { stop: state.stop, view: currentViewState() });
    window.history.replaceState(window.history.state, "", url);
    try {
      await navigator.clipboard.writeText(url);
      announce("The link to this view is copied.");
    } catch {
      announce("The link to this view is now in the address bar. Copy it from there.");
    }
  }

  // --- Shared view: elevation first, then section and points ---
  function meshFor(name) {
    if (name === "arch") {
      return state.surfaceStatus === "ready" && sectionData ? { positions: sectionData.positions, indices: sectionData.indices } : null;
    }
    if (state.terrainStatus !== "ready" || !terrainMesh || !terrainMesh.visible) return null;
    const g = terrainMesh.geometry;
    return { positions: g.attributes.position.array, indices: g.index.array, innerCut: terrainUniforms.uInnerCut.value };
  }

  function restorePending() {
    if (!state.previewReady) return;
    if (pending.section && state.surfaceStatus === "ready") {
      const s = pending.section;
      pending.section = null;
      openSection(s.axis, s.offset);
    }
    // Points wait for the preview, the arch mesh that measurement needs, and
    // the surface each point names (lib/restore.mjs).
    const decision = pointRestoreDecision(pointRestore, {
      previewReady: state.previewReady,
      surfaceStatus: state.surfaceStatus,
      terrainStatus: state.terrainStatus,
      sliced: isSliced(state.slice),
    });
    if (decision === "none" || decision === "wait") return;
    const pts = pointRestore.points;
    cancelRestore();
    if (decision === "discard") return;
    const { kept, dropped } = verifyEndpoints(pts, { arch: meshFor("arch"), terrain: meshFor("terrain") });
    if (kept.length > 0 && !el.measure.disabled) {
      startMeasure({ restoring: true });
      state.points = kept.map((p) => ({ p: new THREE.Vector3(...p.pos), surface: p.surface }));
      renderMeasure();
    }
    if (dropped.length > 0) {
      const unavailable = dropped.some((d) => d.reason === "unavailable");
      const one = dropped.length === 1;
      const what = one ? "One shared measurement point is removed." : "Both shared measurement points are removed.";
      const why = unavailable
        ? `The surface for ${one ? "it" : "them"} is not available, so the viewer cannot check ${one ? "it" : "them"}.`
        : `The loaded surface does not hold ${one ? "it" : "them"}. The link may be changed or out of date.`;
      announce(`${what} ${why}`);
    } else if (kept.length > 0 && el.measure.disabled) {
      announce("The shared measurement points need the surface model, which is not available.");
    }
  }

  // --- Surface and terrain arrive on their own ---
  function onSurface(geo) {
    if (disposed) {
      geo.dispose();
      return;
    }
    raycastMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
    scene.add(raycastMesh);
    wireMesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0xffc79a, wireframe: true, transparent: true, opacity: 0.24, depthWrite: false })
    );
    wireMesh.visible = false;
    scene.add(wireMesh);
    const positions = geo.attributes.position.array;
    const bounds = meshBounds(positions);
    sectionData = {
      positions,
      indices: geo.index.array,
      bounds,
      ranges: {
        ew: sectionRange(bounds, "ew", tf.arch_span_three, 60),
        ns: sectionRange(bounds, "ns", tf.arch_span_three, 60),
      },
    };
    state.surfaceStatus = "ready";
    syncLayerControls();
    updateGates();
    if (state.previewReady) announce("The surface model is ready. You can measure and draw a section.");
    restorePending();
  }

  function onSurfaceFailed(error) {
    if (disposed || error?.name === "AbortError") return;
    console.error(error);
    state.surfaceStatus = "failed";
    syncLayerControls();
    updateGates();
    if (pending.section) {
      pending.section = null;
      announce("The shared section needs the surface model, so it is not shown.");
    } else {
      renderStatus();
    }
    restorePending();
  }

  function onTerrain(t) {
    if (!t) {
      if (disposed) return;
      state.terrainStatus = "none";
      syncLayerControls();
      restorePending();
      return;
    }
    if (disposed) {
      t.mesh.geometry.dispose();
      t.uniforms.uMap.value.dispose();
      t.mesh.material.dispose();
      return;
    }
    terrainMesh = t.mesh;
    terrainUniforms = t.uniforms;
    if (typeof meta.terrain_3dep?.terrain_inner_cut_m === "number") {
      terrainUniforms.uInnerCut.value = meta.terrain_3dep.terrain_inner_cut_m;
    }
    terrainUniforms.uMode.value = state.mode;
    terrainUniforms.uSliceY.value = sliceUniform(state.slice);
    scene.add(terrainMesh);
    reapplySun();
    state.terrainStatus = "ready";
    syncLayerControls();
    restorePending();
  }

  // The failure stays in the status line through later messages.
  function onTerrainFailed(error) {
    if (disposed || error?.name === "AbortError") return;
    console.error(error);
    state.terrainStatus = "failed";
    syncLayerControls();
    renderStatus();
    restorePending();
  }

  async function mountSplat(fileBytes, labelText, useLod) {
    const next = new SplatMesh({ fileBytes, fileType: "spz", lod: useLod, raycastable: false });
    next.rotation.x = -Math.PI / 2;
    next.worldModifier = createArchModifier(u);
    next.updateGenerator();
    await next.initialized;
    if (disposed) {
      next.dispose();
      throw abortError();
    }
    if (activeSplat) {
      scene.remove(activeSplat);
      activeSplat.dispose();
    }
    activeSplat = next;
    scene.add(activeSplat);
    el.statQuality.textContent = labelText;
  }

  // --- Frame loop ---
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const move = new THREE.Vector3();
  const projVec = new THREE.Vector3();
  let lastTs = performance.now();
  let frameCount = 0;

  function frame(now) {
    if (disposed) return;
    const dt = Math.min((now - lastTs) / 1000, 0.1);
    lastTs = now;
    frameCount += 1;

    if (state.flyAnim) {
      const a = state.flyAnim;
      const t = clamp((now - a.t0) / a.duration, 0, 1);
      const e = easeInOut(t);
      camera.position.lerpVectors(a.p0, a.p1, e);
      controls.target.lerpVectors(a.q0, a.q1, e);
      state.baseFov = THREE.MathUtils.lerp(a.f0, a.f1, e);
      if (t >= 1) state.flyAnim = null;
    } else if (state.orbit && tourPositions) {
      state.orbitTime = (state.orbitTime + dt / 42) % 1;
      camera.position.copy(tourPositions.getPointAt(state.orbitTime));
      controls.target.copy(tourTargets.getPointAt(state.orbitTime));
    } else if (state.keys.size > 0) {
      const speed = 28 * dt;
      camera.getWorldDirection(fwd);
      right.crossVectors(fwd, camera.up).normalize();
      move.set(0, 0, 0);
      if (state.keys.has("w")) move.addScaledVector(fwd, speed);
      if (state.keys.has("s")) move.addScaledVector(fwd, -speed);
      if (state.keys.has("d")) move.addScaledVector(right, speed);
      if (state.keys.has("a")) move.addScaledVector(right, -speed);
      if (state.keys.has("e")) move.y += speed * 0.7;
      if (state.keys.has("q")) move.y -= speed * 0.7;
      if (move.lengthSq() > 0) {
        camera.position.add(move);
        controls.target.add(move);
      }
    }

    // Same order as lib/camera.mjs: the floor, then the control limits.
    if (camera.position.y < CAMERA_LIMITS.floorY) camera.position.y = CAMERA_LIMITS.floorY;
    controls.target.clamp(TARGET_MIN, TARGET_MAX);
    controls.update();

    const fov = fovForAspect(state.baseFov, camera.aspect);
    if (Math.abs(fov - camera.fov) > 1e-4) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    u.camPos.value.copy(camera.position);
    if (terrainUniforms) terrainUniforms.uCamPos.value.copy(camera.position);
    if (state.dof > 0 && !spark.focalDistance) spark.focalDistance = camera.position.distanceTo(controls.target);

    if (frameCount % 4 === 0) {
      camera.getWorldDirection(fwd);
      const heading = Math.round(headingDegrees([fwd.x, fwd.y, fwd.z])) % 360;
      el.compassNeedle.setAttribute("transform", `rotate(${-heading} 20 20)`);
      el.compassDeg.textContent = `${compassLabel(heading)} ${String(heading).padStart(3, "0")}°`;
      el.statCamAlt.textContent = elevation(camera.position.y);
      updateLocator();
    }

    if (measureMid) {
      projVec.copy(measureMid).project(camera);
      if (projVec.z < 1 && Math.abs(projVec.x) <= 1 && Math.abs(projVec.y) <= 1) {
        el.measureLabel.style.left = `${(projVec.x * 0.5 + 0.5) * layer.clientWidth + 10}px`;
        el.measureLabel.style.top = `${(-projVec.y * 0.5 + 0.5) * layer.clientHeight - 16}px`;
        el.measureLabel.hidden = false;
      } else {
        el.measureLabel.hidden = true;
      }
    }

    renderer.render(scene, camera);
  }

  // --- Events ---
  function wireEvents(presets, photos) {
    on(window, "resize", resize);
    on(window, "orientationchange", resize);
    on(window, "blur", () => state.keys.clear());
    on(document, "visibilitychange", () => {
      if (document.hidden) state.keys.clear();
    });
    on(window, "keyup", (ev) => state.keys.delete(ev.key.toLowerCase()));

    on(layer, "keydown", (ev) => {
      if (!state.previewReady || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const target = ev.target;
      if (target instanceof Element && target.closest("input, select, textarea, [contenteditable]")) return;
      const k = ev.key.toLowerCase();
      if (k === "escape") {
        if (layer.classList.contains("is-clean")) setCleanView(false);
        else if (!el.drawer.hidden) setDrawer(false, { focus: true });
        else if (!el.sectionPanel.hidden) hideSectionPanel({ focus: true });
        else if (state.measuring) {
          stopMeasure();
          el.measure.focus();
        }
        return;
      }
      if (k === "h") {
        setCleanView(!layer.classList.contains("is-clean"));
        return;
      }
      if (target !== canvas) return;
      if (k >= "1" && k <= "6") {
        const pr = presets[Number(k) - 1];
        if (pr) goToPreset(pr);
      } else if ("wasdqe".includes(k) && k.length === 1) {
        state.keys.add(k);
        state.flyAnim = null;
        stopOrbit();
      } else if (k === "enter" && state.measuring) {
        ev.preventDefault();
        markCenter();
      } else if (k === "m") {
        if (state.measuring) stopMeasure();
        else startMeasure();
      } else if (k === "u") {
        setUnits(state.units === "m" ? "ft" : "m");
      } else if (k === "f") {
        el.toggleFlights.click();
      } else if (k === "t") {
        if (!state.measuring && !el.toggleOrbit.disabled) el.toggleOrbit.click();
      } else if (k === "r") {
        goToStop(state.stop);
      }
    });
    on(canvas, "blur", () => state.keys.clear());

    on(el.drawerToggle, "click", () => setDrawer(el.drawer.hidden, { focus: el.drawer.hidden }));
    on(el.drawerClose, "click", () => setDrawer(false, { focus: true }));
    on(el.share, "click", shareView);

    on(el.measure, "click", () => (state.measuring ? stopMeasure() : startMeasure()));
    on(el.measureCenter, "click", markCenter);
    on(el.measureUndo, "click", () => {
      cancelRestore();
      state.points.pop();
      renderMeasure();
    });
    on(el.measureClear, "click", () => {
      cancelRestore();
      state.points = [];
      renderMeasure();
    });
    on(el.measureUnits, "click", () => setUnits(state.units === "m" ? "ft" : "m"));
    on(el.measureExit, "click", () => {
      stopMeasure();
      el.measure.focus();
    });

    on(el.section, "click", () => {
      if (!el.sectionPanel.hidden) hideSectionPanel();
      else openSection(state.section.axis, state.section.offset, { focus: true });
    });
    on(el.sectionClose, "click", () => hideSectionPanel({ focus: true }));
    on(el.sectionRemove, "click", () => closeSection({ focus: true }));
    for (const r of axisInputs) {
      on(r, "change", () => {
        if (r.checked) openSection(r.value, state.section.axis === r.value ? state.section.offset : null);
      });
    }
    on(el.sectionOffset, "input", () => {
      state.section.offset = Number(el.sectionOffset.value);
      scheduleSection();
    });
    on(el.sectionPhoto, "click", () => goToStop("below"));

    for (const b of modeButtons) on(b, "click", () => setMode(Number(b.dataset.mode)));
    for (const b of skyButtons) on(b, "click", () => setSkyPreset(b.dataset.sky));
    on(el.studyOn, "change", () => {
      if (el.studyOn.checked) applyStudy();
      else setSkyPreset(state.lastSky || "morning");
    });
    on(el.studyDay, "change", applyStudy);
    on(el.studyHour, "input", applyStudy);

    on(el.slice, "input", () => setSlice(Number(el.slice.value)));
    on(el.dof, "input", () => {
      const pct = Number(el.dof.value);
      state.dof = pct / 100;
      spark.apertureAngle = state.dof * 0.018;
      el.dofVal.textContent = pct === 0 ? "Off" : `${pct}%`;
    });

    on(el.toggleTerrain, "click", () => {
      if (!terrainMesh) return;
      terrainMesh.visible = !terrainMesh.visible;
      syncLayerControls();
      if (!terrainMesh.visible && state.points.some((pt) => pt.surface === "terrain")) {
        state.points = state.points.filter((pt) => pt.surface !== "terrain");
        renderMeasure();
        announce("Points on the hidden terrain are removed.");
      }
    });
    on(el.toggleFlights, "click", () => {
      flightGroup.visible = !flightGroup.visible;
      setPressed(el.toggleFlights, flightGroup.visible);
    });
    on(el.togglePhotos, "click", () => {
      photoGroup.visible = !photoGroup.visible;
      setPressed(el.togglePhotos, photoGroup.visible);
    });
    on(el.toggleMesh, "click", () => {
      if (!wireMesh) return;
      wireMesh.visible = !wireMesh.visible;
      syncLayerControls();
    });
    on(el.toggleUnits, "click", () => setUnits(state.units === "m" ? "ft" : "m"));
    on(el.toggleOrbit, "click", () => {
      if (state.measuring) return;
      state.orbit = !state.orbit;
      state.flyAnim = null;
      setPressed(el.toggleOrbit, state.orbit);
      if (state.orbit) setCaption("Slow orbit", "Drag the view to stop the orbit.");
    });
    on(el.hud, "click", () => setCleanView(!layer.classList.contains("is-clean")));
    on(el.restoreHud, "click", () => setCleanView(false));

    on(controls, "start", () => {
      stopOrbit();
      state.flyAnim = null;
    });

    // A tap picks only when one pointer took part in the whole gesture. Once
    // a second pointer joins (a pinch), nothing in that gesture picks.
    const activePointers = new Set();
    let tap = null;
    on(canvas, "pointermove", (ev) => {
      if (ev.pointerType !== "mouse") return;
      setNdcFromEvent(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      if (photoGroup.visible) {
        const pHits = raycaster.intersectObjects(photoPickables, false);
        if (pHits.length > 0) {
          const ph = pHits[0].object.userData.photo;
          el.hoverTip.textContent = `${ph.title} (select to go there)`;
          el.hoverTip.style.left = `${ev.clientX + 14}px`;
          el.hoverTip.style.top = `${ev.clientY - 12}px`;
          el.hoverTip.hidden = false;
          return;
        }
      }
      el.hoverTip.hidden = true;
      const pick = pickSurface();
      if (pick) {
        const pt = pick.hit.point;
        const lat = tf.lat0 - pt.z / tf.m_per_deg_lat;
        const lon = tf.lon0 + pt.x / tf.m_per_deg_lon;
        el.statProbe.textContent = `${elevation(pt.y)}, ${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
      } else {
        el.statProbe.textContent = "Sky";
      }
    });
    on(canvas, "pointerleave", () => {
      el.hoverTip.hidden = true;
    });
    on(canvas, "pointerdown", (ev) => {
      activePointers.add(ev.pointerId);
      if (activePointers.size === 1 && ev.isPrimary) {
        tap = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, multi: false };
      } else if (tap) {
        tap.multi = true;
      }
    });
    const endPointer = (ev) => {
      activePointers.delete(ev.pointerId);
      if (ev.type === "pointercancel" && tap) tap.multi = true;
    };
    on(canvas, "pointercancel", (ev) => {
      endPointer(ev);
      if (activePointers.size === 0) tap = null;
    });
    on(canvas, "pointerup", (ev) => {
      endPointer(ev);
      const gesture = tap;
      if (activePointers.size === 0) tap = null;
      if (!gesture || gesture.multi || ev.pointerId !== gesture.id) return;
      tap = null;
      const moved = Math.hypot(ev.clientX - gesture.x, ev.clientY - gesture.y);
      if (moved > 6) return;
      setNdcFromEvent(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      if (photoGroup.visible && !state.measuring) {
        const pHits = raycaster.intersectObjects(photoPickables, false);
        if (pHits.length > 0) {
          goToPhoto(pHits[0].object.userData.photo);
          return;
        }
      }
      const pick = pickSurface();
      if (!pick) return;
      if (ev.shiftKey && !state.measuring) {
        spark.focalDistance = pick.hit.distance;
        if (state.dof === 0) {
          state.dof = 0.45;
          spark.apertureAngle = state.dof * 0.018;
          el.dof.value = "45";
          el.dofVal.textContent = "45%";
        }
        setCaption("Lens focus set", `The lens focuses at ${formatLength(pick.hit.distance, state.units)}.`);
        return;
      }
      if (state.measuring) addPoint(pick.hit.point, pick.surface);
    });
  }

  // --- Start ---
  async function run() {
    resetUi();
    on(el.cancel, "click", () => onExit());
    on(el.exit, "click", () => onExit());
    el.cancel.focus();

    let manifest;
    try {
      setProgress(10, "Loading the scene description.");
      const [metaRes, manifestRes] = await Promise.all([
        fetch(asset("./assets/scene-meta.json"), { signal }),
        fetch(asset("./assets/splats/manifest.json"), { signal }),
      ]);
      if (!metaRes.ok || !manifestRes.ok) throw new Error(`HTTP ${metaRes.status} and ${manifestRes.status}`);
      meta = await metaRes.json();
      manifest = await manifestRes.json();
    } catch (error) {
      throw stageError("The scene description did not load.", error);
    }
    checkAborted();
    tf = meta.transform;
    sceneDefs = applySceneOverrides(meta);
    const { presets, photos } = sceneDefs;
    const isConstrained =
      window.matchMedia("(pointer: coarse)").matches ||
      layer.clientWidth <= 900 ||
      Boolean(navigator.connection && navigator.connection.saveData);

    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, layer.clientWidth <= 900 ? 1.5 : 2));
      renderer.setSize(Math.max(1, layer.clientWidth), Math.max(1, layer.clientHeight), false);
      spark = new SparkRenderer({
        renderer,
        enableLod: isConstrained,
        lodSplatCount: isConstrained ? 900_000 : 2_000_000,
        sortRadial: true,
        blurAmount: 0.3,
        preBlurAmount: 0.0,
        maxStdDev: Math.sqrt(8),
      });
    } catch (error) {
      throw stageError("WebGL did not start in this browser.", error);
    }
    canvas = renderer.domElement;
    canvas.tabIndex = 0;
    canvas.className = "ga-canvas";
    canvas.setAttribute("role", "application");
    canvas.setAttribute("aria-label", "3D view of Grosvenor Arch. Keys 1 to 6 change the viewpoint. W, A, S and D move. Press Escape to leave a tool.");
    el.viewport.replaceChildren(canvas);
    on(canvas, "webglcontextlost", (ev) => {
      ev.preventDefault();
      announce("The browser stopped the 3D view. Go back to the story and open the model again.");
    });

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0f1c);
    scene.add(spark);
    camera = new THREE.PerspectiveCamera(50, 1, 0.4, 7200);
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !reduceMotion.matches;
    controls.dampingFactor = 0.065;
    controls.minDistance = CAMERA_LIMITS.minDistance;
    controls.maxDistance = CAMERA_LIMITS.maxDistance;
    controls.minPolarAngle = CAMERA_LIMITS.minPolar;
    controls.maxPolarAngle = CAMERA_LIMITS.maxPolar;

    const stopView = resolveStopView(sceneDefs, stop);
    state.stop = stopView ? stopView.stop : "below";
    const startCam = view?.camera || stopView || presets[0];
    state.baseFov = Number.isFinite(view?.fov) ? view.fov : (stopView?.fov ?? presets[0].fov);
    camera.position.set(...startCam.pos);
    controls.target.set(...startCam.target);
    controls.update();
    if (view?.camera) setCaption("Shared view", "This view comes from a link.");
    else if (stopView) setCaption(stopView.title, stopView.note);

    const sky = buildDesertSkyDome();
    skyUniforms = sky.uniforms;
    scene.add(sky.dome);
    stars = buildStarfield(4800);
    scene.add(stars);
    scene.add(new THREE.HemisphereLight(0xdce8f8, 0x6b5a49, 0.9));
    sunLight = new THREE.DirectionalLight(0xfff1dc, 1.3);
    scene.add(sunLight);
    scene.add(measureGroup);

    u = {
      mode: dyno.dynoInt(0),
      sliceY: dyno.dynoFloat(600.0),
      camPos: dyno.dynoVec3(new THREE.Vector3()),
      sunDir: dyno.dynoVec3(new THREE.Vector3(0.5, 0.4, 0.6)),
      tint: dyno.dynoVec3(new THREE.Vector3(1.0, 1.0, 1.0)),
      relightAmt: dyno.dynoFloat(0.0),
      hazeColor: dyno.dynoVec3(new THREE.Vector3(0.80, 0.86, 0.92)),
      hazeStrength: dyno.dynoFloat(0.0),
      exposure: dyno.dynoFloat(1.0),
    };
    setSkyPreset("morning");

    flightGroup = new THREE.Group();
    flightGroup.visible = false;
    for (const fl of Object.values(meta.flights)) {
      const flat = [];
      for (const pt of fl.points) flat.push(pt[0], pt[1], pt[2]);
      const g = new LineGeometry();
      g.setPositions(flat);
      const m = new LineMaterial({
        color: new THREE.Color(fl.color).getHex(),
        linewidth: 2.2,
        transparent: true,
        opacity: 0.88,
        resolution: new THREE.Vector2(layer.clientWidth || 1, layer.clientHeight || 1),
      });
      lineMats.push(m);
      flightGroup.add(new Line2(g, m));
    }
    scene.add(flightGroup);

    photoGroup = new THREE.Group();
    photoGroup.visible = false;
    const frustumGeo = new THREE.ConeGeometry(1.6, 3.0, 4);
    frustumGeo.rotateX(Math.PI / 2);
    for (const ph of photos) {
      const marker = new THREE.Mesh(
        frustumGeo,
        new THREE.MeshStandardMaterial({ color: 0xffc79a, emissive: 0x5c3618, roughness: 0.35, metalness: 0.2 })
      );
      marker.position.set(...ph.pos);
      marker.lookAt(...ph.target);
      marker.userData = { photo: ph };
      photoGroup.add(marker);
      photoPickables.push(marker);
    }
    scene.add(photoGroup);

    tourPositions = new THREE.CatmullRomCurve3(presets.map((p) => new THREE.Vector3(...p.pos)), true, "centripetal");
    tourTargets = new THREE.CatmullRomCurve3(presets.map((p) => new THREE.Vector3(...p.target)), true, "centripetal");

    // The three story stops stay in the bottom bar. The six other viewpoints
    // are in the settings drawer, and keys 1 to 6 still select them.
    const addViewButton = (id, label, keyText, handler, parent) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ga-preset";
      setPressed(btn, false);
      if (keyText) {
        const k = document.createElement("span");
        k.className = "ga-preset-key";
        k.setAttribute("aria-hidden", "true");
        k.textContent = keyText;
        btn.append(k);
      }
      btn.append(document.createTextNode(label));
      on(btn, "click", handler);
      parent.append(btn);
      viewButtons.set(id, btn);
    };
    for (const s of STORY_STOPS) addViewButton(`stop-${s}`, STOP_VIEWS[s].label, "", () => goToStop(s), el.presetBar);
    for (const pr of presets) addViewButton(`preset-${pr.id}`, pr.label, pr.key, () => goToPreset(pr), el.viewpointList);
    if (!view?.camera) setActiveView(`stop-${state.stop}`);

    for (const ph of photos) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ga-photo-chip";
      const img = document.createElement("img");
      img.src = resolveUrl(ph.thumb);
      img.alt = `Go to raw still: ${ph.title}`;
      img.loading = "lazy";
      btn.append(img);
      on(btn, "click", () => goToPhoto(ph));
      el.photoStrip.append(btn);
    }
    buildLocator(photos);
    wireEvents(presets, photos);

    if (view) {
      if (Number.isInteger(view.mode)) setMode(view.mode);
      if (Number.isFinite(view.slice)) setSlice(view.slice);
    }
    setUnits(state.units);
    if (!meta.terrain_3dep) state.terrainStatus = "none";
    syncLayerControls();
    if (typeof ResizeObserver === "function") {
      layoutObserver = new ResizeObserver(() => updateLayout());
      for (const part of [el.topBar, el.bottomBar, el.drawer, el.sectionPanel]) layoutObserver.observe(part);
    }
    resize();
    renderer.setAnimationLoop(frame);

    const surfacePromise = loadSurfaceMesh(resolveUrl(meta.surface_mesh || "assets/arch-surface.bin"), signal);
    const terrainPromise = meta.terrain_3dep
      ? loadTerrain3dep(resolveUrl(meta.terrain_3dep.mesh), resolveUrl(meta.terrain_3dep.texture), signal)
      : Promise.resolve(null);
    surfacePromise.then(onSurface, onSurfaceFailed);
    terrainPromise.then(onTerrain, onTerrainFailed);

    let previewBytes;
    try {
      setProgress(30, `Downloading the 3D preview (${Math.round(manifest.preview.totalBytes / 1e6)} MB).`);
      previewBytes = await fetchChunks(manifest.preview.chunks, null, signal);
    } catch (error) {
      throw stageError("The 3D preview did not download. Check the connection.", error);
    }
    checkAborted();
    try {
      setProgress(78, "Preparing the 3D preview.");
      await mountSplat(previewBytes, `${manifest.preview.splats.toLocaleString("en-US")} splats (preview)`, false);
    } catch (error) {
      throw stageError("The 3D preview could not be drawn in this browser.", error);
    }
    checkAborted();

    state.previewReady = true;
    setProgress(100, "Ready.");
    el.overlay.hidden = true;
    setHudInert(false);
    updateLayout();
    canvas.focus({ preventScroll: true });
    updateGates();
    announce(state.surfaceStatus === "ready"
      ? "The preview is ready. You can measure and draw a section."
      : state.surfaceStatus === "failed"
        ? "The preview is ready."
        : "The preview is ready. Measurement and the section start when the surface model loads.");
    restorePending();

    const heroMb = Math.round(manifest.hero.totalBytes / 1e6);
    let heroRequest = null;
    let heroDone = false;
    el.loadHero.textContent = `Load full detail (${heroMb} MB)`;
    el.loadHero.hidden = false;
    const loadHero = async () => {
      el.loadHero.disabled = true;
      el.statQuality.textContent = "Downloading full detail.";
      try {
        const bytes = await fetchChunks(manifest.hero.chunks, (done, total) => {
          el.statQuality.textContent = `Downloading full detail (${done} of ${total}).`;
        }, signal);
        if (disposed) return;
        await mountSplat(bytes, `${manifest.hero.splats.toLocaleString("en-US")} splats (full detail)`, isConstrained);
        heroDone = true;
        el.loadHero.hidden = true;
        announce("Full detail is ready.");
      } catch (error) {
        if (disposed || error?.name === "AbortError") return;
        console.error(error);
        el.statQuality.textContent = `${manifest.preview.splats.toLocaleString("en-US")} splats (preview)`;
        el.loadHero.textContent = `Try full detail again (${heroMb} MB)`;
        el.loadHero.disabled = false;
        announce("Full detail did not load. The preview stays in place.");
      }
    };
    on(el.loadHero, "click", () => {
      if (heroRequest || heroDone) return;
      heroRequest = loadHero().finally(() => {
        heroRequest = null;
      });
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    ac.abort();
    layoutObserver?.disconnect();
    layoutObserver = null;
    state.keys.clear();
    try {
      if (renderer) renderer.setAnimationLoop(null);
      if (sectionObjs) closeSection();
      clearMeasureObjects();
      if (activeSplat) {
        scene?.remove(activeSplat);
        activeSplat.dispose();
        activeSplat = null;
      }
      scene?.traverse((obj) => {
        obj.geometry?.dispose?.();
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        for (const m of mats) {
          for (const uniform of Object.values(m.uniforms || {})) {
            if (uniform?.value?.isTexture) uniform.value.dispose();
          }
          m.dispose?.();
        }
      });
      pinGeo.dispose();
      pinMat.dispose();
      if (typeof spark?.dispose === "function") spark.dispose();
      controls?.dispose();
      renderer?.dispose();
      renderer?.forceContextLoss?.();
    } catch (error) {
      console.warn("The 3D view did not close cleanly.", error);
    }
    canvas?.remove();
    resetUi();
  }

  const ready = run().catch((error) => {
    if (disposed || signal.aborted) throw abortError();
    throw error;
  });
  return { ready, dispose, getStop: () => state.stop };
}
