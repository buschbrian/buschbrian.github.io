import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { SparkRenderer, SplatMesh, dyno } from "@sparkjsdev/spark";

const M_TO_FT = 3.28084;
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const easeInOut = (t) => t * t * t * (t * (t * 6 - 15) + 10);

const SKY_PRESETS = {
  morning: {
    elevation: 24,
    azimuth: 142,
    zenith: new THREE.Color(0x2d5fa3),
    midSky: new THREE.Color(0x6c9dd1),
    horizon: new THREE.Color(0xd2dfec),
    ground: new THREE.Color(0x52483e),
    sunColor: new THREE.Color(0xfff4e0),
    cloudAlpha: 0.24,
    exposure: 1.0,
    relightAmt: 0.0,
    tint: new THREE.Vector3(1.0, 1.0, 1.0),
    hazeColor: new THREE.Vector3(0.80, 0.86, 0.92),
    hazeStrength: 0.0,
    starsOpacity: 0.0,
  },
  golden: {
    elevation: 7.5,
    azimuth: 246,
    zenith: new THREE.Color(0x1f3664),
    midSky: new THREE.Color(0x7c5a6c),
    horizon: new THREE.Color(0xe99d66),
    ground: new THREE.Color(0x433228),
    sunColor: new THREE.Color(0xffbd72),
    cloudAlpha: 0.30,
    exposure: 1.04,
    relightAmt: 0.24,
    tint: new THREE.Vector3(1.13, 0.94, 0.78),
    hazeColor: new THREE.Vector3(0.87, 0.59, 0.40),
    hazeStrength: 0.0014,
    starsOpacity: 0.0,
  },
  blue: {
    elevation: -2.0,
    azimuth: 262,
    zenith: new THREE.Color(0x0b142c),
    midSky: new THREE.Color(0x1d315c),
    horizon: new THREE.Color(0x6e5c78),
    ground: new THREE.Color(0x181c28),
    sunColor: new THREE.Color(0xe69878),
    cloudAlpha: 0.14,
    exposure: 0.82,
    relightAmt: 0.22,
    tint: new THREE.Vector3(0.74, 0.84, 1.12),
    hazeColor: new THREE.Vector3(0.20, 0.27, 0.43),
    hazeStrength: 0.0018,
    starsOpacity: 0.48,
  },
  night: {
    elevation: -18,
    azimuth: 280,
    zenith: new THREE.Color(0x050812),
    midSky: new THREE.Color(0x0a1122),
    horizon: new THREE.Color(0x141e33),
    ground: new THREE.Color(0x0b0e16),
    sunColor: new THREE.Color(0x9bb7e8),
    cloudAlpha: 0.04,
    exposure: 0.56,
    relightAmt: 0.28,
    tint: new THREE.Vector3(0.58, 0.72, 1.04),
    hazeColor: new THREE.Vector3(0.06, 0.09, 0.16),
    hazeStrength: 0.0020,
    starsOpacity: 1.0,
  },
};

function setProgress(pct, text) {
  const bar = $("loading-bar");
  const status = $("loading-status");
  if (bar) bar.style.width = `${clamp(pct, 4, 100)}%`;
  if (status && text) status.textContent = text;
}

async function fetchChunks(chunks, onChunkDone) {
  let done = 0;
  const buffers = await Promise.all(
    chunks.map(async (entry) => {
      const url = typeof entry === "string" ? entry : entry.file;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
      const buf = new Uint8Array(await res.arrayBuffer());
      done += 1;
      if (onChunkDone) onChunkDone(done, chunks.length);
      return buf;
    })
  );
  if (buffers.length === 1) return buffers[0];
  const total = buffers.reduce((sum, b) => sum + b.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < buffers.length; i += 1) {
    merged.set(buffers[i], offset);
    offset += buffers[i].byteLength;
    buffers[i] = null;
  }
  return merged;
}

async function loadSurfaceMesh(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  const nVerts = dv.getUint32(4, true);
  const nFaces = dv.getUint32(8, true);
  const verts = new Float32Array(buf, 12, nVerts * 3);
  const indices = new Uint32Array(buf, 12 + nVerts * 12, nFaces * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

async function loadTerrain3dep(binUrl, texUrl) {
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin("anonymous");
  const [res, tex] = await Promise.all([
    fetch(binUrl),
    texLoader.loadAsync(texUrl),
  ]);
  if (!res.ok) throw new Error(`Failed to load ${binUrl} (${res.status})`);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  const nVerts = dv.getUint32(4, true);
  const nTris = dv.getUint32(8, true);
  let off = 12;
  const pos = new Float32Array(buf, off, nVerts * 3); off += nVerts * 12;
  const nrm = new Float32Array(buf, off, nVerts * 3); off += nVerts * 12;
  const uv = new Float32Array(buf, off, nVerts * 2); off += nVerts * 8;
  const idx = new Uint32Array(buf, off, nTris * 3);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();

  tex.anisotropy = 8;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const uniforms = {
    uMap: { value: tex },
    uMode: { value: 0 },
    uSliceY: { value: 600.0 },
    uCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0.5, 0.4, 0.6) },
    uTint: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uRelightAmt: { value: 0.0 },
    uExposure: { value: 1.0 },
    uHorizon: { value: new THREE.Color(0xd2dfec) },
    uInnerCut: { value: 212.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.FrontSide,
    depthWrite: true,
    depthTest: true,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform int uMode;
      uniform float uSliceY, uRelightAmt, uExposure, uInnerCut;
      uniform vec3 uCamPos, uSunDir, uTint, uHorizon;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormal;

      void main() {
        float rHoriz = length(vWorldPos.xz);
        if (rHoriz < uInnerCut) discard;
        if (vWorldPos.y > uSliceY) discard;

        vec3 n = normalize(vNormal);
        vec3 sun = normalize(uSunDir);
        vec3 base = texture2D(uMap, vUv).rgb;
        vec3 col = base;

        if (uMode == 0) {
          float hill = clamp(dot(n, sun) * 0.55 + 0.58, 0.45, 1.25);
          float moodShade = mix(mix(0.84, 1.14, clamp(dot(n, sun) * 0.5 + 0.5, 0.0, 1.0)), hill, 0.65);
          col = base * uTint * mix(moodShade, hill, uRelightAmt) * uExposure;
          // Natural desert aerial perspective dissolving distant mesas into the sky horizon
          float dCam = max(0.0, length(vWorldPos - uCamPos) - 220.0);
          float aerial = 1.0 - exp(-pow(dCam * 0.00034, 1.2));
          float rimFade = smoothstep(2300.0, 3880.0, rHoriz);
          float haze = clamp(max(aerial * 0.72, rimFade), 0.0, 1.0);
          col = mix(col, uHorizon, haze);
        } else if (uMode == 1) {
          float hNorm = clamp((vWorldPos.y + 40.0) / 220.0, 0.0, 1.0);
          vec3 c0 = vec3(0.16, 0.24, 0.34);
          vec3 c1 = vec3(0.36, 0.50, 0.43);
          vec3 c2 = vec3(0.77, 0.63, 0.39);
          vec3 c3 = vec3(0.87, 0.45, 0.25);
          vec3 c4 = vec3(0.98, 0.91, 0.79);
          vec3 ramp = hNorm < 0.25 ? mix(c0, c1, hNorm * 4.0)
                    : hNorm < 0.50 ? mix(c1, c2, (hNorm - 0.25) * 4.0)
                    : hNorm < 0.75 ? mix(c2, c3, (hNorm - 0.50) * 4.0)
                    : mix(c3, c4, (hNorm - 0.75) * 4.0);
          float hill = clamp(dot(n, sun) * 0.5 + 0.62, 0.45, 1.2);
          vec3 shaded = ramp * hill;
          float majorBand = abs(fract(vWorldPos.y * 0.1) - 0.5) * 2.0;  // 10m contours matching splat
          float fiftyBand = abs(fract(vWorldPos.y * 0.02) - 0.5) * 2.0; // 50m index contours
          float majorLine = 1.0 - smoothstep(0.0, 0.048, majorBand);
          float fiftyLine = 1.0 - smoothstep(0.0, 0.032, fiftyBand);
          col = mix(shaded, vec3(0.95, 0.88, 0.74), majorLine * 0.65);
          col = mix(col, vec3(1.0, 0.96, 0.84), fiftyLine * 0.92);
          float rimFade = smoothstep(2600.0, 3900.0, rHoriz);
          col = mix(col, uHorizon, rimFade * 0.85);
        } else if (uMode == 2) {
          float dCam = length(vWorldPos - uCamPos);
          float t = clamp((dCam - 12.0) / 1400.0, 0.0, 1.0);
          vec3 nearC = vec3(1.00, 0.85, 0.54);
          vec3 midC = vec3(0.84, 0.33, 0.36);
          vec3 farC = vec3(0.10, 0.14, 0.32);
          col = t < 0.35 ? mix(nearC, midC, t / 0.35) : mix(midC, farC, (t - 0.35) / 0.65);
        } else if (uMode == 3) {
          col = n * 0.5 + 0.5;
        }

        if (vWorldPos.y > uSliceY - 0.6 && uSliceY < 74.0) {
          col = mix(col, vec3(1.0, 0.78, 0.48), 0.85);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -5;
  return { mesh, uniforms };
}

function buildDesertSkyDome() {
  const uniforms = {
    uZenith: { value: new THREE.Color(0x2d5fa3) },
    uMidSky: { value: new THREE.Color(0x6c9dd1) },
    uHorizon: { value: new THREE.Color(0xd2dfec) },
    uGround: { value: new THREE.Color(0x52483e) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.4, 0.6) },
    uSunColor: { value: new THREE.Color(0xfff4e0) },
    uCloudAlpha: { value: 0.24 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith, uMidSky, uHorizon, uGround, uSunDir, uSunColor;
      uniform float uCloudAlpha;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.04 + vec2(11.3, 5.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 sky;
        if (y >= 0.0) {
          float t1 = smoothstep(0.0, 0.22, y);
          float t2 = smoothstep(0.16, 0.78, y);
          sky = mix(uHorizon, uMidSky, t1);
          sky = mix(sky, uZenith, t2);
        } else {
          sky = mix(uHorizon, uGround, smoothstep(0.0, -0.24, y));
        }

        // Subtle desert cirrus streaks above horizon
        if (y > 0.03 && uCloudAlpha > 0.001) {
          vec2 uv = d.xz / (y + 0.18) * vec2(1.4, 0.65);
          float c = fbm(uv + vec2(2.3, -1.1));
          float wisps = smoothstep(0.50, 0.80, c) * smoothstep(0.03, 0.22, y) * (1.0 - smoothstep(0.55, 0.92, y));
          vec3 cloudCol = mix(uHorizon, vec3(1.0), 0.55);
          sky = mix(sky, cloudCol, wisps * uCloudAlpha);
        }

        // Soft Mie sun glow and crisp solar disc when above horizon
        vec3 sunDir = normalize(uSunDir);
        float sunAmt = max(dot(d, sunDir), 0.0);
        float sunVis = smoothstep(-0.06, 0.06, sunDir.y);
        sky += uSunColor * pow(sunAmt, 14.0) * 0.22 * sunVis;
        sky += uSunColor * pow(sunAmt, 380.0) * 0.85 * sunVis;

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(5200, 48, 32), mat);
  dome.renderOrder = -10;
  return { dome, uniforms };
}

function buildStarfield(radius = 4800) {
  const count = 2600;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let seed = 12122026;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i += 1) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(clamp(v * 0.96 + 0.04, 0, 1));
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    const bright = 0.45 + Math.pow(rand(), 2.2) * 0.55;
    const warm = rand();
    colors[i * 3] = bright * (warm > 0.7 ? 1.0 : 0.88);
    colors[i * 3 + 1] = bright * 0.92;
    colors[i * 3 + 2] = bright * (warm < 0.35 ? 1.0 : 0.84);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 2.0,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.renderOrder = -9;
  return pts;
}

async function init() {
  const container = $("viewport");
  const isCompact = window.innerWidth <= 900;
  const isConstrained =
    window.matchMedia("(pointer: coarse)").matches ||
    isCompact ||
    Boolean(navigator.connection && navigator.connection.saveData);
  if (isCompact) {
    const drawer = $("controls-drawer");
    const btnDrawer = $("btn-drawer");
    if (drawer) drawer.hidden = true;
    if (btnDrawer) btnDrawer.setAttribute("aria-expanded", "false");
  }

  setProgress(10, "Loading scene metadata and metric coordinates...");
  const [metaRes, manifestRes] = await Promise.all([
    fetch("./assets/scene-meta.json"),
    fetch("./assets/splats/manifest.json"),
  ]);
  if (!metaRes.ok || !manifestRes.ok) {
    throw new Error("Scene asset manifests are not ready yet.");
  }
  const meta = await metaRes.json();
  const manifest = await manifestRes.json();
  const tf = meta.transform;

  // Tune curated camera framings for hero visual impact
  const byId = Object.fromEntries(meta.presets.map((p) => [p.id, p]));
  if (byId.overview) {
    byId.overview.pos = [-96, 68, 114];
    byId.overview.target = [0, 26, 0];
    byId.overview.fov = 46;
  }
  if (byId.face) {
    byId.face.pos = [-38, 49, 46];
    byId.face.target = [0, 35, 0];
    byId.face.fov = 44;
  }
  if (byId.boardwalk) {
    byId.boardwalk.pos = [-48, 16, 86];
    byId.boardwalk.target = [0, 32, 0];
    byId.boardwalk.fov = 50;
  }

  // Three.js core setup: NoToneMapping preserves SparkJS's exact photographic sRGB calibration
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompact ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0f1c);

  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.4, 7200);
  const firstPreset = meta.presets[0];
  camera.position.set(...firstPreset.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.maxDistance = 540;
  controls.minDistance = 8;
  controls.maxPolarAngle = Math.PI * 0.58;
  controls.target.set(...firstPreset.target);
  controls.update();

  // SparkJS 2.4 renderer with anti-aliased splat kernel regularization (blurAmount: 0.3)
  const spark = new SparkRenderer({
    renderer,
    enableLod: isConstrained,
    lodSplatCount: isConstrained ? 900_000 : 2_000_000,
    sortRadial: true,
    blurAmount: 0.3,
    preBlurAmount: 0.0,
    maxStdDev: Math.sqrt(8),
  });
  scene.add(spark);

  // Custom sRGB desert sky dome + starfield + lights for 3D overlays
  const { dome: skyDome, uniforms: skyUniforms } = buildDesertSkyDome();
  scene.add(skyDome);

  const stars = buildStarfield(4800);
  scene.add(stars);

  let terrainUniforms = null;
  let terrainMesh = null;
  let activeSplat = null;

  function markSplatDirty() {
    if (activeSplat && typeof activeSplat.updateVersion === "function") {
      activeSplat.updateVersion();
    }
  }

  const hemiLight = new THREE.HemisphereLight(0xdce8f8, 0x6b5a49, 0.9);
  scene.add(hemiLight);
  const sunLight = new THREE.DirectionalLight(0xfff1dc, 1.3);
  scene.add(sunLight);

  // Live GPU Dyno uniforms for SparkJS worldModifier (uSliceY starts at 600m for full height)
  const uMode = dyno.dynoInt(0);
  const uSliceY = dyno.dynoFloat(600.0);
  const uCamPos = dyno.dynoVec3(new THREE.Vector3());
  const uSunDir = dyno.dynoVec3(new THREE.Vector3(0.5, 0.4, 0.6));
  const uTint = dyno.dynoVec3(new THREE.Vector3(1.0, 1.0, 1.0));
  const uRelightAmt = dyno.dynoFloat(0.0);
  const uHazeColor = dyno.dynoVec3(new THREE.Vector3(0.80, 0.86, 0.92));
  const uHazeStrength = dyno.dynoFloat(0.0);
  const uExposure = dyno.dynoFloat(1.0);

  function createArchModifier() {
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
            mode: uMode,
            sliceY: uSliceY,
            camPos: uCamPos,
            sunDir: uSunDir,
            tint: uTint,
            relightAmt: uRelightAmt,
            hazeColor: uHazeColor,
            hazeStrength: uHazeStrength,
            exposure: uExposure,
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

  function applySkyPreset(key) {
    const p = SKY_PRESETS[key] || SKY_PRESETS.morning;
    // Compass azimuth clockwise from True North (-Z): +X = East, +Y = Up, -Z = North
    const elRad = THREE.MathUtils.degToRad(p.elevation);
    const azRad = THREE.MathUtils.degToRad(p.azimuth);
    const cosEl = Math.cos(elRad);
    const sunVec = new THREE.Vector3(
      cosEl * Math.sin(azRad),
      Math.sin(elRad),
      -cosEl * Math.cos(azRad)
    ).normalize();
    skyUniforms.uZenith.value.copy(p.zenith);
    skyUniforms.uMidSky.value.copy(p.midSky);
    skyUniforms.uHorizon.value.copy(p.horizon);
    skyUniforms.uGround.value.copy(p.ground);
    skyUniforms.uSunDir.value.copy(sunVec);
    skyUniforms.uSunColor.value.copy(p.sunColor);
    skyUniforms.uCloudAlpha.value = p.cloudAlpha;

    sunLight.position.copy(sunVec).multiplyScalar(300);
    uSunDir.value.copy(sunVec);
    uTint.value.copy(p.tint);
    uRelightAmt.value = p.relightAmt;
    uHazeColor.value.copy(p.hazeColor);
    uHazeStrength.value = p.hazeStrength;
    uExposure.value = p.exposure;
    stars.material.opacity = p.starsOpacity;
    stars.visible = p.starsOpacity > 0.01;

    if (terrainUniforms) {
      terrainUniforms.uSunDir.value.copy(sunVec);
      terrainUniforms.uTint.value.copy(p.tint);
      terrainUniforms.uRelightAmt.value = p.relightAmt;
      terrainUniforms.uExposure.value = p.exposure;
      terrainUniforms.uHorizon.value.copy(p.horizon);
    }
    markSplatDirty();
  }

  applySkyPreset("morning");

  const resolveUrl = (relOrAbs) =>
    /^https?:\/\//i.test(relOrAbs) ? relOrAbs : `./${relOrAbs}`;

  // Load metric surface mesh and 8km USGS 3DEP surrounding terrain skirt in parallel
  setProgress(24, "Loading aligned photogrammetry mesh and USGS 3DEP terrain...");
  const [surfaceGeo, terrain3dep] = await Promise.all([
    loadSurfaceMesh(resolveUrl(meta.surface_mesh || "assets/arch-surface.bin")),
    meta.terrain_3dep
      ? loadTerrain3dep(resolveUrl(meta.terrain_3dep.mesh), resolveUrl(meta.terrain_3dep.texture))
      : Promise.resolve(null),
  ]);
  const raycastMesh = new THREE.Mesh(
    surfaceGeo,
    new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
  );
  scene.add(raycastMesh);

  const pickTargets = [raycastMesh];
  if (terrain3dep) {
    terrainMesh = terrain3dep.mesh;
    terrainUniforms = terrain3dep.uniforms;
    if (typeof meta.terrain_3dep?.terrain_inner_cut_m === "number") {
      terrainUniforms.uInnerCut.value = meta.terrain_3dep.terrain_inner_cut_m;
    }
    scene.add(terrainMesh);
    pickTargets.push(terrainMesh);
    applySkyPreset("morning");
  }

  const wireMesh = new THREE.Mesh(
    surfaceGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffc79a,
      wireframe: true,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    })
  );
  wireMesh.visible = false;
  scene.add(wireMesh);

  // Build toggleable 3D drone flight ribbons
  const flightGroup = new THREE.Group();
  flightGroup.visible = false;
  const lineMats = [];
  for (const [, fl] of Object.entries(meta.flights)) {
    const flat = [];
    for (const pt of fl.points) flat.push(pt[0], pt[1], pt[2]);
    const g = new LineGeometry();
    g.setPositions(flat);
    const m = new LineMaterial({
      color: new THREE.Color(fl.color).getHex(),
      linewidth: 2.2,
      transparent: true,
      opacity: 0.88,
      resolution: new THREE.Vector2(window.innerWidth, window.innerHeight),
    });
    lineMats.push(m);
    flightGroup.add(new Line2(g, m));
  }
  scene.add(flightGroup);

  // Build clickable 3D raw-still camera markers
  const photoGroup = new THREE.Group();
  photoGroup.visible = false;
  const photoPickables = [];
  const frustumGeo = new THREE.ConeGeometry(1.6, 3.0, 4);
  frustumGeo.rotateX(Math.PI / 2);
  const photoMatDefault = new THREE.MeshStandardMaterial({
    color: 0xffc79a,
    emissive: 0x5c3618,
    roughness: 0.35,
    metalness: 0.2,
  });

  for (const ph of meta.photos) {
    const marker = new THREE.Mesh(frustumGeo, photoMatDefault.clone());
    marker.position.set(...ph.pos);
    marker.lookAt(...ph.target);
    marker.userData = { photo: ph };
    photoGroup.add(marker);
    photoPickables.push(marker);
  }
  scene.add(photoGroup);

  // Load Preview Splat first, then seamlessly upgrade to full Hero splat
  setProgress(48, "Loading 3D Gaussian splat preview...");

  function mountSplat(fileBytes, labelText, useLod) {
    const next = new SplatMesh({
      fileBytes,
      fileType: "spz",
      lod: useLod,
      raycastable: false,
    });
    next.rotation.x = -Math.PI / 2;
    next.worldModifier = createArchModifier();
    next.updateGenerator();
    return next.initialized.then(() => {
      if (activeSplat) {
        scene.remove(activeSplat);
        activeSplat.dispose();
      }
      activeSplat = next;
      scene.add(activeSplat);
      $("stat-quality").textContent = labelText;
    });
  }

  const prevBytes = await fetchChunks(manifest.preview.chunks);
  setProgress(78, "Initializing WebGL2 Gaussian splat renderer...");
  await mountSplat(
    prevBytes,
    `${manifest.preview.splats.toLocaleString("en-US")} splats (preview)`,
    false
  );
  setProgress(100, "Ready");
  const overlay = $("loading-overlay");
  if (overlay) {
    overlay.classList.add("done");
    window.setTimeout(() => { overlay.hidden = true; }, 500);
  }

  // Load full hero splat automatically on desktop, or on user request on mobile/cellular
  const heroMb = Math.round(manifest.hero.totalBytes / 1e6);
  const btnLoadHero = $("btn-load-hero");
  async function loadHeroSplat() {
    if (btnLoadHero) btnLoadHero.hidden = true;
    try {
      $("stat-quality").textContent = "Streaming full detail...";
      const heroBytes = await fetchChunks(manifest.hero.chunks, (done, total) => {
        $("stat-quality").textContent = `Streaming full detail (${done}/${total})...`;
      });
      await mountSplat(
        heroBytes,
        `${manifest.hero.splats.toLocaleString("en-US")} splats (SH${manifest.hero.maxSh})`,
        isConstrained
      );
    } catch (err) {
      console.error("Hero upgrade failed:", err);
      $("stat-quality").textContent = `${manifest.preview.splats.toLocaleString("en-US")} splats`;
      if (btnLoadHero) btnLoadHero.hidden = false;
    }
  }

  if (isConstrained) {
    if (btnLoadHero) {
      btnLoadHero.textContent = `Load full detail (${heroMb} MB)`;
      btnLoadHero.hidden = false;
      btnLoadHero.addEventListener("click", loadHeroSplat, { once: true });
    }
  } else {
    loadHeroSplat();
  }

  // State and unit formatting (rounded to match underlying mesh resolution)
  const state = {
    useMeters: false,
    measureMode: false,
    measurePoints: [],
    tourActive: false,
    tourTime: 0,
    flyAnim: null,
    activePresetId: meta.presets[0].id,
    dofStrength: 0,
    keysDown: new Set(),
  };

  function fmtLen(meters) {
    if (state.useMeters) return `${(Math.round(meters * 2) / 2).toFixed(1)} m`;
    return `${Math.round(meters * M_TO_FT).toLocaleString("en-US")} ft`;
  }

  function fmtAsl(localY) {
    const aslM = tf.floor_asl_m + localY;
    if (state.useMeters) return `${Math.round(aslM).toLocaleString("en-US")} m ASL`;
    return `${Math.round(aslM * M_TO_FT).toLocaleString("en-US")} ft ASL`;
  }

  function setCaption(title, note) {
    $("caption-title").textContent = title;
    $("caption-note").textContent = note;
  }

  function flyTo(posArr, tgtArr, fov = 46, title = "", note = "", duration = 1.45) {
    state.tourActive = false;
    $("btn-tour").setAttribute("aria-pressed", "false");
    state.flyAnim = {
      t0: performance.now(),
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 10 : duration * 1000,
      p0: camera.position.clone(),
      p1: new THREE.Vector3(...posArr),
      t0v: controls.target.clone(),
      t1v: new THREE.Vector3(...tgtArr),
      f0: camera.fov,
      f1: fov,
    };
    if (title) setCaption(title, note);
  }

  // Populate preset buttons & photo thumbnails
  const presetBar = $("preset-bar");
  const presetButtons = new Map();
  for (const pr of meta.presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    btn.setAttribute("aria-pressed", pr.id === state.activePresetId ? "true" : "false");
    const k = document.createElement("span");
    k.className = "preset-key";
    k.textContent = pr.key;
    btn.appendChild(k);
    btn.appendChild(document.createTextNode(pr.label));
    btn.addEventListener("click", () => {
      state.activePresetId = pr.id;
      for (const [id, b] of presetButtons) b.setAttribute("aria-pressed", id === pr.id ? "true" : "false");
      flyTo(pr.pos, pr.target, pr.fov, pr.title, pr.note);
    });
    presetBar.appendChild(btn);
    presetButtons.set(pr.id, btn);
  }
  setCaption(firstPreset.title, firstPreset.note);

  const photoStrip = $("photo-strip");
  for (const ph of meta.photos) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "photo-chip";
    btn.title = `${ph.title} (${fmtAsl(ph.pos[1])})`;
    btn.setAttribute("aria-label", `Jump to raw still: ${ph.title}`);
    const img = document.createElement("img");
    img.src = ph.thumb;
    img.alt = ph.title;
    img.loading = "lazy";
    btn.appendChild(img);
    btn.addEventListener("click", () => {
      flyTo(ph.pos, ph.target, 50, ph.title, ph.desc, 1.5);
    });
    photoStrip.appendChild(btn);
  }

  // Guided tour spline through curated viewpoints
  const tourPositions = new THREE.CatmullRomCurve3(
    meta.presets.map((p) => new THREE.Vector3(...p.pos)),
    true,
    "centripetal"
  );
  const tourTargets = new THREE.CatmullRomCurve3(
    meta.presets.map((p) => new THREE.Vector3(...p.target)),
    true,
    "centripetal"
  );
  const TOUR_DURATION_SEC = 42;

  // 3D Tape-Measure visuals
  const measureGroup = new THREE.Group();
  scene.add(measureGroup);
  const pinGeo = new THREE.SphereGeometry(0.45, 16, 16);
  const pinMat = new THREE.MeshBasicMaterial({ color: 0xffc79a, depthTest: false });
  let measureMidWorld = null;

  function clearMeasure() {
    state.measurePoints = [];
    measureMidWorld = null;
    while (measureGroup.children.length) {
      const c = measureGroup.children.pop();
      if (c.geometry && c.geometry !== pinGeo) c.geometry.dispose();
    }
    $("measure-text").textContent = "Click two points on the arch to measure.";
    $("measure-label").hidden = true;
  }

  function updateMeasureVisuals() {
    while (measureGroup.children.length) {
      const c = measureGroup.children.pop();
      if (c.geometry && c.geometry !== pinGeo) c.geometry.dispose();
    }
    for (const pt of state.measurePoints) {
      const m = new THREE.Mesh(pinGeo, pinMat);
      m.position.copy(pt);
      m.renderOrder = 10;
      measureGroup.add(m);
    }
    if (state.measurePoints.length === 1) {
      $("measure-text").textContent = `Point A at ${fmtAsl(state.measurePoints[0].y)}. Click point B.`;
      $("measure-label").hidden = true;
      measureMidWorld = null;
      return;
    }
    if (state.measurePoints.length === 2) {
      const [a, b] = state.measurePoints;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const slope = Math.hypot(dx, dy, dz);
      const horiz = Math.hypot(dx, dz);
      const vert = Math.abs(dy);

      const directGeo = new THREE.BufferGeometry().setFromPoints([a, b]);
      const directLine = new THREE.Line(
        directGeo,
        new THREE.LineBasicMaterial({ color: 0xffc79a, depthTest: false })
      );
      directLine.renderOrder = 9;
      measureGroup.add(directLine);

      const corner = new THREE.Vector3(b.x, a.y, b.z);
      const legGeo = new THREE.BufferGeometry().setFromPoints([a, corner, b]);
      const legLine = new THREE.Line(
        legGeo,
        new THREE.LineBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.78, depthTest: false })
      );
      legLine.renderOrder = 8;
      measureGroup.add(legLine);

      measureMidWorld = a.clone().add(b).multiplyScalar(0.5);
      $("measure-text").textContent = `3D span: ${fmtLen(slope)} | Horiz: ${fmtLen(horiz)} | Rise: ${fmtLen(vert)}`;
      const lbl = $("measure-label");
      lbl.textContent = `${fmtLen(slope)} (ΔZ ${fmtLen(vert)})`;
      lbl.hidden = false;
    }
  }

  // UI Event Wiring
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = Number(btn.dataset.mode);
      uMode.value = m;
      if (terrainUniforms) terrainUniforms.uMode.value = m;
      markSplatDirty();
      document.querySelectorAll("[data-mode]").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    });
  });

  document.querySelectorAll("[data-sky]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applySkyPreset(btn.dataset.sky);
      document.querySelectorAll("[data-sky]").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    });
  });

  $("slice-range").addEventListener("input", (e) => {
    const v = Number(e.target.value);
    const sliceVal = v >= 74.5 ? 600.0 : v;
    uSliceY.value = sliceVal;
    if (terrainUniforms) terrainUniforms.uSliceY.value = sliceVal;
    markSplatDirty();
    $("slice-val").textContent = v >= 74.5 ? "Full height" : fmtAsl(v);
  });

  $("dof-range").addEventListener("input", (e) => {
    const pct = Number(e.target.value);
    state.dofStrength = pct / 100;
    spark.apertureAngle = state.dofStrength * 0.018;
    $("dof-val").textContent = pct === 0 ? "Off" : `${pct}%`;
  });

  $("toggle-terrain").addEventListener("click", (e) => {
    if (!terrainMesh) return;
    terrainMesh.visible = !terrainMesh.visible;
    e.currentTarget.setAttribute("aria-pressed", terrainMesh.visible ? "true" : "false");
  });

  $("toggle-flights").addEventListener("click", (e) => {
    flightGroup.visible = !flightGroup.visible;
    e.currentTarget.setAttribute("aria-pressed", flightGroup.visible ? "true" : "false");
  });

  $("toggle-photos").addEventListener("click", (e) => {
    photoGroup.visible = !photoGroup.visible;
    e.currentTarget.setAttribute("aria-pressed", photoGroup.visible ? "true" : "false");
  });

  $("toggle-mesh").addEventListener("click", (e) => {
    wireMesh.visible = !wireMesh.visible;
    e.currentTarget.setAttribute("aria-pressed", wireMesh.visible ? "true" : "false");
  });

  $("toggle-units").addEventListener("click", (e) => {
    state.useMeters = !state.useMeters;
    e.currentTarget.setAttribute("aria-pressed", state.useMeters ? "true" : "false");
    e.currentTarget.textContent = state.useMeters ? "Units: Meters (m)" : "Units: Feet (ft)";
    if (state.measurePoints.length > 0) updateMeasureVisuals();
  });

  $("btn-tour").addEventListener("click", (e) => {
    state.tourActive = !state.tourActive;
    state.flyAnim = null;
    e.currentTarget.setAttribute("aria-pressed", state.tourActive ? "true" : "false");
    if (state.tourActive) {
      setCaption("Guided orbit tour", "Drag anywhere to pause the tour and explore freely.");
    }
  });

  $("btn-measure").addEventListener("click", (e) => {
    state.measureMode = !state.measureMode;
    e.currentTarget.setAttribute("aria-pressed", state.measureMode ? "true" : "false");
    container.classList.toggle("measure-mode", state.measureMode);
    $("measure-readout").hidden = !state.measureMode;
    if (!state.measureMode) clearMeasure();
  });

  $("btn-measure-clear").addEventListener("click", clearMeasure);

  function setCleanView(on) {
    document.body.classList.toggle("clean-view", on);
    $("btn-hud").setAttribute("aria-pressed", on ? "true" : "false");
    $("btn-restore-hud").hidden = !on;
  }

  $("btn-hud").addEventListener("click", () => setCleanView(!document.body.classList.contains("clean-view")));
  $("btn-restore-hud").addEventListener("click", () => setCleanView(false));

  $("btn-drawer").addEventListener("click", (e) => {
    const drawer = $("controls-drawer");
    drawer.hidden = !drawer.hidden;
    e.currentTarget.setAttribute("aria-expanded", drawer.hidden ? "false" : "true");
  });

  controls.addEventListener("start", () => {
    if (state.tourActive) {
      state.tourActive = false;
      $("btn-tour").setAttribute("aria-pressed", "false");
    }
    state.flyAnim = null;
  });

  // Pointer hover raycasting
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let pointerDownPos = null;

  function setNdc(ev) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  }

  function pickSurface() {
    const activeTargets = terrainMesh && terrainMesh.visible ? pickTargets : [raycastMesh];
    const hits = raycaster.intersectObjects(activeTargets, false);
    const cut = terrainUniforms ? terrainUniforms.uInnerCut.value : 212.0;
    for (const h of hits) {
      if (h.object === terrainMesh && Math.hypot(h.point.x, h.point.z) < cut) continue;
      return h;
    }
    return null;
  }

  renderer.domElement.addEventListener("pointermove", (ev) => {
    setNdc(ev);
    raycaster.setFromCamera(pointerNdc, camera);
    const tip = $("hover-tip");

    if (photoGroup.visible) {
      const pHits = raycaster.intersectObjects(photoPickables, false);
      if (pHits.length > 0) {
        const ph = pHits[0].object.userData.photo;
        tip.textContent = `${ph.title} (click to view)`;
        tip.style.left = `${ev.clientX + 14}px`;
        tip.style.top = `${ev.clientY - 12}px`;
        tip.hidden = false;
        return;
      }
    }
    tip.hidden = true;

    const hit = pickSurface();
    if (hit) {
      const pt = hit.point;
      const lat = tf.lat0 - pt.z / tf.m_per_deg_lat;
      const lon = tf.lon0 + pt.x / tf.m_per_deg_lon;
      $("stat-probe").textContent = `${fmtAsl(pt.y)} · ${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
    } else {
      $("stat-probe").textContent = "Sky";
    }
  });

  renderer.domElement.addEventListener("pointerdown", (ev) => {
    pointerDownPos = { x: ev.clientX, y: ev.clientY };
  });

  renderer.domElement.addEventListener("pointerup", (ev) => {
    if (!pointerDownPos) return;
    const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
    pointerDownPos = null;
    if (moved > 5) return;

    setNdc(ev);
    raycaster.setFromCamera(pointerNdc, camera);

    if (photoGroup.visible) {
      const pHits = raycaster.intersectObjects(photoPickables, false);
      if (pHits.length > 0) {
        const ph = pHits[0].object.userData.photo;
        flyTo(ph.pos, ph.target, 50, ph.title, ph.desc, 1.4);
        return;
      }
    }

    const hit = pickSurface();
    if (!hit) return;

    if (ev.shiftKey) {
      spark.focalDistance = hit.distance;
      if (state.dofStrength === 0) {
        state.dofStrength = 0.45;
        spark.apertureAngle = state.dofStrength * 0.018;
        $("dof-range").value = "45";
        $("dof-val").textContent = "45%";
      }
      setCaption("Focus locked", `Lens focused at ${fmtLen(hit.distance)} (${fmtAsl(hit.point.y)}).`);
      return;
    }

    if (state.measureMode) {
      if (state.measurePoints.length >= 2) state.measurePoints = [];
      state.measurePoints.push(hit.point.clone());
      updateMeasureVisuals();
    }
  });

  // Keyboard shortcuts
  window.addEventListener("keydown", (ev) => {
    if (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA") return;
    const k = ev.key.toLowerCase();
    state.keysDown.add(k);
    if (k >= "1" && k <= "6") {
      const pr = meta.presets[Number(k) - 1];
      if (pr) {
        state.activePresetId = pr.id;
        for (const [id, b] of presetButtons) b.setAttribute("aria-pressed", id === pr.id ? "true" : "false");
        flyTo(pr.pos, pr.target, pr.fov, pr.title, pr.note);
      }
    } else if (k === "t") {
      $("btn-tour").click();
    } else if (k === "m") {
      $("btn-measure").click();
    } else if (k === "f") {
      $("toggle-flights").click();
    } else if (k === "u") {
      $("toggle-units").click();
    } else if (k === "h") {
      setCleanView(!document.body.classList.contains("clean-view"));
    } else if (k === "r") {
      flyTo(firstPreset.pos, firstPreset.target, firstPreset.fov, firstPreset.title, firstPreset.note);
    } else if (k === "escape" && state.measureMode) {
      $("btn-measure").click();
    }
  });

  window.addEventListener("keyup", (ev) => {
    state.keysDown.delete(ev.key.toLowerCase());
  });

  window.addEventListener("resize", () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    for (const lm of lineMats) lm.resolution.set(w, h);
  });

  // Main render loop
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const projVec = new THREE.Vector3();
  let lastTs = performance.now();

  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - lastTs) / 1000, 0.1);
    lastTs = now;

    if (state.flyAnim) {
      const u = clamp((now - state.flyAnim.t0) / state.flyAnim.duration, 0, 1);
      const e = easeInOut(u);
      camera.position.lerpVectors(state.flyAnim.p0, state.flyAnim.p1, e);
      controls.target.lerpVectors(state.flyAnim.t0v, state.flyAnim.t1v, e);
      camera.fov = THREE.MathUtils.lerp(state.flyAnim.f0, state.flyAnim.f1, e);
      camera.updateProjectionMatrix();
      if (u >= 1) state.flyAnim = null;
    } else if (state.tourActive) {
      state.tourTime = (state.tourTime + dt / TOUR_DURATION_SEC) % 1;
      camera.position.copy(tourPositions.getPointAt(state.tourTime));
      controls.target.copy(tourTargets.getPointAt(state.tourTime));
    } else if (state.keysDown.size > 0) {
      const speed = 28 * dt;
      camera.getWorldDirection(fwd);
      right.crossVectors(fwd, camera.up).normalize();
      const move = new THREE.Vector3();
      if (state.keysDown.has("w")) move.addScaledVector(fwd, speed);
      if (state.keysDown.has("s")) move.addScaledVector(fwd, -speed);
      if (state.keysDown.has("d")) move.addScaledVector(right, speed);
      if (state.keysDown.has("a")) move.addScaledVector(right, -speed);
      if (state.keysDown.has("e")) move.y += speed * 0.7;
      if (state.keysDown.has("q")) move.y -= speed * 0.7;
      if (move.lengthSq() > 0) {
        camera.position.add(move);
        controls.target.add(move);
      }
    }

    if (camera.position.y < 3.5) camera.position.y = 3.5;
    controls.update();

    uCamPos.value.copy(camera.position);
    if (terrainUniforms) terrainUniforms.uCamPos.value.copy(camera.position);
    if (state.dofStrength > 0 && !spark.focalDistance) {
      spark.focalDistance = camera.position.distanceTo(controls.target);
    }

    camera.getWorldDirection(fwd);
    const headingDeg = (Math.round(THREE.MathUtils.radToDeg(Math.atan2(fwd.x, -fwd.z))) + 360) % 360;
    const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const card = dirs[Math.round(headingDeg / 45) % 8];
    const needle = $("compass-needle");
    if (needle) needle.setAttribute("transform", `rotate(${-headingDeg} 20 20)`);
    const cDeg = $("compass-deg");
    if (cDeg) cDeg.textContent = `${card} ${String(headingDeg).padStart(3, "0")}°`;
    $("stat-cam-alt").textContent = fmtAsl(camera.position.y);

    if (measureMidWorld) {
      projVec.copy(measureMidWorld).project(camera);
      const lbl = $("measure-label");
      if (projVec.z < 1) {
        lbl.style.left = `${(projVec.x * 0.5 + 0.5) * window.innerWidth + 10}px`;
        lbl.style.top = `${(-projVec.y * 0.5 + 0.5) * window.innerHeight - 16}px`;
        lbl.hidden = false;
      } else {
        lbl.hidden = true;
      }
    }

    renderer.render(scene, camera);
  });
}

init().catch((err) => {
  console.error(err);
  setProgress(100, `Could not start 3D scene: ${err.message}`);
});
