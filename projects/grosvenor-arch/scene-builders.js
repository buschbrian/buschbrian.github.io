// Shaders, loaders and sky builders for the Grosvenor Arch viewer.
// Moved here from app.js. The loaders accept an AbortSignal so a closed viewer
// stops its downloads. The terrain shader uses world-space normals.
import * as THREE from "three";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const SKY_PRESETS = {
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

export async function fetchChunks(chunks, onChunkDone, signal) {
  let done = 0;
  const buffers = await Promise.all(
    chunks.map(async (entry) => {
      const url = typeof entry === "string" ? entry : entry.file;
      const res = await fetch(url, { signal });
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

export async function loadSurfaceMesh(url, signal) {
  const res = await fetch(url, { signal });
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

export async function loadTerrain3dep(binUrl, texUrl, signal) {
  const texLoader = new THREE.TextureLoader();
  texLoader.setCrossOrigin("anonymous");
  const [res, tex] = await Promise.all([
    fetch(binUrl, { signal }),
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
        // World space, like uSunDir, so the light on a slope does not change
        // when the camera turns. The terrain has no scale, so mat3 is enough.
        vNormal = normalize(mat3(modelMatrix) * normal);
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

export function buildDesertSkyDome() {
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

export function buildStarfield(radius = 4800) {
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
