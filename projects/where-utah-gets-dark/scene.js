import * as THREE from "three";
import { createNavControls } from "/assets/js/nav-controls.mjs";

const HERE = "/projects/where-utah-gets-dark/data/";
const RELIEF = 5; // times true height in the state view
const COLUMNS = 4096;
const RAD = Math.PI / 180;

const picture = (url) => new Promise((done, fail) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = () => fail(new Error("A scene file did not load. Check the connection and try again."));
  img.src = url;
});

async function get(url, type) {
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) throw new Error("A scene file did not load. Check the connection and try again.");
  return r[type]();
}

function pixels(img) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, c.width, c.height);
}

function texture(img, srgb, options = {}) {
  const t = new THREE.Texture(img);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  Object.assign(t, options);
  t.needsUpdate = true;
  return t;
}

export async function loadScene(onStep = () => {}, base = HERE) {
  let done = 0;
  const step = (p) => p.then((v) => { onStep(++done / 7); return v; });
  const [info, on, off, height, lights, stars, milky] = await Promise.all([
    step(get(HERE + "places.json", "json")), step(picture(base + (base === HERE ? "land-on.webp" : "land-on.png"))),
    step(picture(base + (base === HERE ? "land-off.webp" : "land-off.png"))), step(picture(base + "height.webp")),
    step(picture(HERE + "lights.webp")), step(get(HERE + "stars.bin", "arrayBuffer")), step(picture(base + "milkyway.webp")),
  ]);
  return { info, on, off, height, lights, stars: new Uint16Array(stars), milky };
}

export async function loadPlace(id, base = HERE) {
  const [img, bin] = await Promise.all([picture(base + id + ".webp"), get(base + id + ".bin", "arrayBuffer")]);
  const columns = (bin.byteLength - 360 * 48) / 2;
  return { img, line: Float32Array.from(new Int16Array(bin, 0, columns), (v) => v / 100), glow: new Uint8Array(bin, columns * 2) };
}

// Blur the night lights at three widths. The state view uses them as glow at three heights.
function glowMap(img) {
  const src = pixels(img);
  const [w, h] = [Math.floor(src.width / 4), Math.floor(src.height / 4)];
  const a = new Float32Array(w * h);
  for (let y = 0; y < h * 4; y++) {
    for (let x = 0; x < w * 4; x++) {
      const v = src.data[(y * src.width + x) * 4];
      if (v) a[(y >> 2) * w + (x >> 2)] += 10 ** (v / 255 * 3.2 - 0.5) / 16;
    }
  }
  const blur = (sigma) => {
    const r = Math.ceil(sigma * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
    const sum = k.reduce((p, c) => p + c);
    let from = a;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const to = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let s = 0;
          for (let i = -r; i <= r; i++) {
            const u = x + i * dx, v = y + i * dy;
            if (u >= 0 && v >= 0 && u < w && v < h) s += from[v * w + u] * k[i + r];
          }
          to[y * w + x] = s / sum;
        }
      }
      from = to;
    }
    return from;
  };
  const bands = [1.5, 4.5, 13].map(blur);
  const out = new Uint16Array(w * h * 4);
  for (let i = 0; i < w * h; i++) for (let b = 0; b < 3; b++) out[i * 4 + b] = THREE.DataUtils.toHalfFloat(bands[b][i]);
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createState(renderer, data, options = {}) {
  const { info } = data;
  const [W, H] = [info.width_km, info.height_km];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#070a16");
  const camera = new THREE.PerspectiveCamera(36, 1, 1, 4000);

  const px = pixels(data.height);
  const skip = options.light ? 2 : 1;
  const [nx, nz] = [Math.floor((px.width - 1) / skip) + 1, Math.floor((px.height - 1) / skip) + 1];
  const high = (i, j) => { const k = (Math.min(px.height - 1, j) * px.width + Math.min(px.width - 1, i)) * 4; return (px.data[k] * 256 + px.data[k + 1]) / 1000 * RELIEF; };
  const position = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), index = new Uint32Array((nx - 1) * (nz - 1) * 6);
  for (let j = 0, n = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++, n++) {
      const u = i / (nx - 1), v = j / (nz - 1);
      position.set([(u - 0.5) * W, high(i * skip, j * skip), (v - 0.5) * H], n * 3);
      uv.set([u, 1 - v], n * 2);
    }
  }
  for (let j = 0, n = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++, n += 6) { const a = j * nx + i; index.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], n); }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const shared = { uTowns: { value: 1 } };
  const land = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { ...shared, uOn: { value: texture(data.on, true) }, uOff: { value: texture(data.off, true) } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D uOn, uOff; uniform float uTowns; varying vec2 vUv;
      void main() {
        vec3 c = mix(texture2D(uOff, vUv).rgb, texture2D(uOn, vUv).rgb, uTowns);
        vec2 e = min(vUv, 1.0 - vUv) * vec2(${W.toFixed(1)}, ${H.toFixed(1)});
        gl_FragColor = vec4(mix(vec3(0.0021, 0.003, 0.008), c, smoothstep(0.0, 45.0, min(e.x, e.y))), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  scene.add(land);

  const TOP = 95;
  const glow = new THREE.Mesh(new THREE.BoxGeometry(W, TOP, H).translate(0, TOP / 2, 0), new THREE.ShaderMaterial({
    uniforms: { ...shared, uMap: { value: glowMap(data.lights) }, uSize: { value: new THREE.Vector3(W, TOP, H) }, uGain: { value: 1 } },
    vertexShader: "varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uSize; uniform float uTowns, uGain; varying vec3 vPos;
      void main() {
        vec3 d = normalize(vPos - cameraPosition);
        vec3 lo = (vec3(-uSize.x / 2.0, 1.0, -uSize.z / 2.0) - cameraPosition) / d, hi = (vec3(uSize.x / 2.0, uSize.y, uSize.z / 2.0) - cameraPosition) / d;
        vec3 a = min(lo, hi), b = max(lo, hi);
        float t0 = max(max(max(a.x, a.y), a.z), 0.0), t1 = min(min(b.x, b.y), b.z);
        if (t1 <= t0) discard;
        const int N = 34;
        float s = (t1 - t0) / float(N), jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 sum = vec3(0.0);
        for (int i = 0; i < N; i++) {
          vec3 p = cameraPosition + d * (t0 + s * (float(i) + jitter));
          vec3 m = texture2D(uMap, vec2(p.x / uSize.x + 0.5, p.z / uSize.z + 0.5)).rgb;
          vec2 e = uSize.xz * 0.5 - abs(p.xz);
          vec3 v = pow(m, vec3(0.62)) * exp(-p.y / vec3(5.0, 14.0, 32.0)) * vec3(0.030, 0.034, 0.030) * smoothstep(4.0, 70.0, min(e.x, e.y));
          sum += (v.x * vec3(1.0, 0.86, 0.62) * 1.5 + v.y * vec3(1.0, 0.70, 0.44) * 1.1 + v.z * vec3(0.86, 0.50, 0.44) * 0.45) * s;
        }
        sum = 1.0 - exp(-sum * 0.11 * uTowns * uGain);
        gl_FragColor = vec4(sum, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, depthTest: false, depthWrite: false, transparent: true,
  }));
  scene.add(glow);

  const roses = new THREE.Group();
  const places = info.places.map((p) => {
    const i = Math.round(p.x * (px.width - 1)), j = Math.round(p.y * (px.height - 1));
    let top = 0;
    for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) top = Math.max(top, high(Math.max(0, i + a), Math.max(0, j + b)));
    const at = new THREE.Vector3((p.x - 0.5) * W, top + 1.2, (p.y - 0.5) * H);
    const R = 8.4, tri = [];
    p.rose.forEach((v, k) => {
      if (v < 0.002) return;
      const r = Math.min(R * Math.sqrt(v / 0.25), R * 1.9);
      for (let q = 0; q < 3; q++) {
        const [a, b] = [(k * 10 + 0.6 + q * 2.93) * RAD, (k * 10 + 0.6 + (q + 1) * 2.93) * RAD];
        tri.push(0, 0, 0, Math.sin(b) * r, 0, -Math.cos(b) * r, Math.sin(a) * r, 0, -Math.cos(a) * r);
      }
    });
    const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(tri, 3));
    const petals = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: "#ffe3a6", depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#080c1c", depthTest: false, transparent: true, opacity: 0.6 }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(R - 0.12, R + 0.12, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffffff", depthTest: false, transparent: true, opacity: 0.7 }));
    const group = new THREE.Group();
    [disc, ring, petals].forEach((m, n) => { m.renderOrder = 5 + n; group.add(m); });
    group.position.copy(at);
    roses.add(group);
    return { ...p, at, group };
  });
  scene.add(roses);

  const home = () => {
    // Far enough back to fit the state in the open part of the window, which can be tall or wide.
    const back = Math.max(715, 735 / camera.aspect);
    return { target: new THREE.Vector3(0, 0, -34), position: new THREE.Vector3(0, back * 0.76, back * 0.80 - 34) };
  };
  return { scene, camera, places, roses, home, glow, land, uniforms: shared,
    controls(dom) {
      const h = home();
      camera.position.copy(h.position);
      camera.lookAt(h.target);
      const nav = createNavControls(camera, dom, {
        bounds: new THREE.Box3(new THREE.Vector3(-W / 2, 0, -H / 2), new THREE.Vector3(W / 2, 60, H / 2)), home, minAhead: 24, maxPolar: Math.PI * 0.94, clearance: 8,
        floor: (x, z) => {
          const i = Math.round((x / W + 0.5) * (px.width - 1)), j = Math.round((z / H + 0.5) * (px.height - 1));
          return i < 0 || j < 0 || i >= px.width || j >= px.height ? 0 : high(i, j);
        },
        pick: (ray) => { const y = 8, k = (y - ray.ray.origin.y) / ray.ray.direction.y; return k > 0 && k < 3000 ? ray.ray.at(k, new THREE.Vector3()) : null; },
        label: "A 3D map of Utah at night. Drag to turn the map, scroll to zoom, or use the arrow keys to move.",
      });
      nav.target?.copy(h.target);
      return nav;
    },
    render() { renderer.render(scene, camera); } };
}

const GLOW = `
  uniform sampler2D uGlow; uniform float uTowns;
  float glowRow(float alt) { alt = max(alt, 0.0); return alt < 12.0 ? alt * 2.0 : alt < 32.0 ? 24.0 + (alt - 12.0) / 2.0 : 34.0 + (alt - 32.0) / 4.4615; }
  float townLight(float az, float alt) { return exp2((texture2D(uGlow, vec2(az / 360.0, (glowRow(alt) + 0.5) / 48.0)).r * 4.5 - 2.5) * 3.321928) * uTowns; }
`;

export function createGround(renderer, data) {
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 10);
  const scene = new THREE.Scene();
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  const u = {
    uGlow: { value: blank }, uTowns: { value: 1 }, uLine: { value: blank }, uView: { value: blank }, uMilky: { value: texture(data.milky, true, { wrapS: THREE.RepeatWrapping }) },
    uToStars: { value: new THREE.Matrix3() }, uToSky: { value: new THREE.Matrix3() }, uRay: { value: new THREE.Matrix4() }, uExposure: { value: 1 }, uScale: { value: 1 }, uFade: { value: 1 },
  };
  const back = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false,
    vertexShader: "uniform mat4 uRay; varying vec3 vDir; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); vec4 p = uRay * vec4(position.xy, 1.0, 1.0); vDir = p.xyz / p.w; }",
    fragmentShader: `varying vec3 vDir; uniform sampler2D uLine, uView, uMilky; uniform mat3 uToStars; uniform float uExposure, uFade; ${GLOW}
      const float DEG = 57.29577951;
      vec3 sky(vec3 d, float az, float alt) {
        float h = max(alt, 0.0), air = 1.0 / (sin(h / DEG) + 0.025 + 0.15 * exp(-0.2 * h));
        float dim = exp(-0.13 * (min(air, 30.0) - 1.0));
        vec3 c = vec3(0.0052, 0.0073, 0.0150) * (0.85 + 0.75 * exp(-h / 16.0)) + vec3(0.0010, 0.0036, 0.0018) * exp(-pow((h - 9.0) / 9.0, 2.0));
        vec3 q = uToStars * d;
        float ra = atan(q.y, q.x) / 6.2831853;
        vec2 uv = vec2(fract(0.5 - ra), asin(clamp(q.z, -1.0, 1.0)) / 3.14159265 + 0.5);
        c += pow(textureLod(uMilky, uv, 0.0).rgb, vec3(1.45)) * vec3(0.180, 0.172, 0.184) * dim;
        float t = townLight(az, alt);
        return c + t * mix(vec3(0.0200, 0.0125, 0.0066), vec3(0.0150, 0.0125, 0.0110), smoothstep(4.0, 45.0, h));
      }
      void main() {
        vec3 d = normalize(vDir);
        float alt = asin(d.y) * DEG, az = mod(atan(d.x, -d.z) * DEG, 360.0);
        float line = texture2D(uLine, vec2(az / 360.0, 0.5)).r;
        float soft = fwidth(alt) * 0.75;
        float land = 1.0 - smoothstep(-soft, soft, alt - line);
        vec3 c = land < 1.0 ? sky(d, az, alt) : vec3(0.0);
        if (land > 0.0) {
          float v = clamp((35.0 - min(alt, line - 0.02)) / 75.0, 0.0006, 0.9994) / 3.0, x = az / 360.0;
          float natural = 0.4 + 0.6 * textureLod(uView, vec2(x, 1.0 - v), 0.0).r;
          float town = exp2((textureLod(uView, vec2(x, 0.66667 - v), 0.0).r * 4.5 - 2.5) * 3.321928) * uTowns;
          float km = 0.01 * exp2(textureLod(uView, vec2(x, 0.33333 - v), 0.0).r * 4.31 * 3.321928);
          // The land pictures stop at 35 degrees. Higher cliffs get one plain tone.
          float cliff = smoothstep(20.0, 34.0, alt);
          natural = mix(natural, 0.62, cliff);
          town = mix(town, min(town, 0.8 * uTowns), cliff);
          vec3 ground = vec3(0.0050, 0.0058, 0.0086) * natural * natural * natural * 1.5 + min(town, 40.0) * vec3(0.0046, 0.0031, 0.0019);
          vec3 haze = sky(normalize(vec3(d.x, 0.02, d.z)), az, 1.0) * 0.62;
          ground = mix(ground, haze, 1.0 - exp(-km / 75.0));
          ground *= mix(0.35, 1.0, smoothstep(-42.0, -18.0, alt));
          c = mix(c, ground, land);
        }
        c = 1.0 - exp(-c * 2.3 * uExposure);
        gl_FragColor = vec4(c * uFade, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      }`,
  }));
  back.frustumCulled = false;
  back.renderOrder = 0;
  scene.add(back);

  const n = data.stars.length / 4;
  const dir = new Float32Array(n * 3), look = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const [ra, dec] = [data.stars[i * 4] / 65535 * 2 * Math.PI, (data.stars[i * 4 + 1] / 65535 - 0.5) * Math.PI];
    dir.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], i * 3);
    look.set([data.stars[i * 4 + 2] / 1000 - 2, data.stars[i * 4 + 3] / 1000 - 1], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(dir, 3));
  g.setAttribute("look", new THREE.BufferAttribute(look, 2));
  const stars = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
    // Sky brightness sets the faintest star a person can see (the usual naked-eye limit formula).
    vertexShader: `attribute vec2 look; uniform mat3 uToSky; uniform sampler2D uLine; uniform float uScale, uExposure, uFade; varying vec3 vColor; ${GLOW}
      void main() {
        vec3 d = uToSky * position;
        float alt = asin(clamp(d.y, -1.0, 1.0)) * 57.29577951, az = mod(atan(d.x, -d.z) * 57.29577951, 360.0);
        float line = texture2D(uLine, vec2(az / 360.0, 0.5)).r;
        gl_Position = projectionMatrix * viewMatrix * vec4(d * 5.0, 1.0);
        float mag = look.x + 0.16 * (1.0 / max(sin(max(alt, 1.0) / 57.29577951), 0.03) - 1.0) * 0.8;
        float limit = 7.93 - 5.0 * log2(exp2((4.316 - (22.0 - 2.5 * log2(1.0 + townLight(az, alt)) / 3.321928) / 5.0) * 3.321928) + 1.0) / 3.321928;
        float seen = smoothstep(-0.2, 1.1, limit + 0.25 - mag);
        if (alt < line || seen <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vColor = vec3(0.0); return; }
        float flux = pow(2.512, -mag);
        gl_PointSize = uScale * clamp(2.4 + 3.4 * pow(flux, 0.30), 2.4, 15.0);
        float t = clamp(look.y, -0.3, 1.8);
        vec3 tint = t < 0.5 ? mix(vec3(0.70, 0.80, 1.0), vec3(1.0, 0.98, 0.94), (t + 0.3) / 0.8) : mix(vec3(1.0, 0.98, 0.94), vec3(1.0, 0.72, 0.46), (t - 0.5) / 1.3);
        vColor = tint * clamp(0.16 + 1.15 * pow(flux, 0.42), 0.0, 1.6) * seen * uFade;
      }`,
    fragmentShader: `varying vec3 vColor; void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * exp(-r * r * 4.2) * smoothstep(1.0, 0.7, r), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  stars.frustumCulled = false;
  stars.renderOrder = 1;
  scene.add(stars);

  let line = null, glow = null;
  const view = { heading: 160, pitch: 14, roll: 0 };
  return { camera, view, uniforms: u, stars,
    setPlace(p) {
      line = p.line;
      glow = p.glow;
      [u.uGlow, u.uLine, u.uView].forEach((x) => { if (x.value !== blank) x.value.dispose(); });
      const half = Uint16Array.from(line, (v) => THREE.DataUtils.toHalfFloat(v));
      const l = new THREE.DataTexture(half, line.length, 1, THREE.RedFormat, THREE.HalfFloatType);
      l.wrapS = THREE.RepeatWrapping; l.magFilter = l.minFilter = THREE.LinearFilter; l.needsUpdate = true;
      const q = new THREE.DataTexture(glow, 360, 48, THREE.RedFormat, THREE.UnsignedByteType);
      q.wrapS = THREE.RepeatWrapping; q.magFilter = q.minFilter = THREE.LinearFilter; q.unpackAlignment = 1; q.needsUpdate = true;
      u.uLine.value = l;
      u.uGlow.value = q;
      u.uView.value = texture(p.img, false, { format: THREE.RedFormat, unpackAlignment: 1, wrapS: THREE.RepeatWrapping, generateMipmaps: false, minFilter: THREE.LinearFilter });
    },
    setSky(m) {
      u.uToSky.value.set(...m);
      u.uToStars.value.copy(u.uToSky.value).transpose();
    },
    // Highest land angle within a few degrees of a bearing, for the labels.
    skylineAt(bearing) {
      let best = -90;
      for (let d = -2; d <= 2; d += 0.25) best = Math.max(best, line[Math.floor((((bearing + d) % 360 + 360) % 360) / 360 * line.length)]);
      return best;
    },
    direction(azimuth, altitude, out = new THREE.Vector3()) {
      return out.set(Math.sin(azimuth * RAD) * Math.cos(altitude * RAD), Math.sin(altitude * RAD), -Math.cos(azimuth * RAD) * Math.cos(altitude * RAD));
    },
    aim() {
      camera.rotation.order = "YXZ";
      camera.rotation.set(view.pitch * RAD, -view.heading * RAD, view.roll * RAD);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      u.uRay.value.makeRotationFromEuler(camera.rotation).multiply(camera.projectionMatrixInverse);
    },
    render() { this.aim(); renderer.render(scene, camera); } };
}

export { COLUMNS };
