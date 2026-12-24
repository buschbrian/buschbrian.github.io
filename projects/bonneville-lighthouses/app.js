import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { U, EARTH, NOISE, SKY, LAKE, GROUND, patch, lampGLSL, waveTile, dressStone, stoneKind } from "./shade.js";
import { makeSites, makePlants } from "./site.js";

const $ = (s) => document.querySelector(s),
  V3 = THREE.Vector3,
  C3 = THREE.Color,
  { lerp, clamp, smoothstep: sstep } = THREE.MathUtils,
  rad = Math.PI / 180;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches,
  ask = new URLSearchParams(location.search);
const KIND = {
  "Antelope Island": ["salt_lake", "Salt Lake"],
  "Junction Hills": ["logan", "Logan"],
  "Sand Mountain": ["manti", "Manti"],
  Cricket: ["st_george", "St. George"],
  "Long Ridge": ["provo", "Provo"],
  Promontory: ["box_elder", "Brigham City"],
  "Stone Hills": ["pine_valley", "Pine Valley"],
  "Lead Mine Hills": ["pine_valley", "Pine Valley"],
  "Tule Valley": ["pine_valley", "Pine Valley"],
  Newfoundland: ["ward"],
  Dugway: ["ward"],
  "Dead Cow Point": ["ward"],
};
const MAP = 5; // vertical exaggeration of the whole-lake view; it eases to 1 on the way down
const fail = (m) => {
  const e = $("#err");
  e.hidden = !m;
  e.textContent = m;
  e.style.top = $("header").getBoundingClientRect().bottom + 10 + "px";
};

// ---- data ----
const get = async (u, k) => {
  const r = await fetch("data/" + u);
  if (!r.ok) throw new Error(u + " " + r.status);
  return r[k]();
};
const tex = (u, o = {}) =>
  new THREE.TextureLoader().loadAsync("data/" + u).then((t) => Object.assign(t, { flipY: false, anisotropy: 8 }, o));
let S, info, now, hgt, dep, srf, tA, tN, tV;
try {
  [S, info, now, hgt, dep, srf, tA, tN, tV] = await Promise.all([
    get("scene.json", "json"),
    get("sites.json", "json"),
    get("places.json", "json"),
    get("height.u16", "arrayBuffer"),
    get("depth.f16", "arrayBuffer"),
    get("surface.u16", "arrayBuffer"),
    tex("albedo.jpg", { colorSpace: THREE.SRGBColorSpace }),
    tex("normal.webp"),
    tex("views.png", { wrapS: THREE.RepeatWrapping, generateMipmaps: false, minFilter: THREE.LinearFilter }),
  ]);
} catch (e) {
  fail("The lake data did not load. Open this page through a local web server.");
  throw e;
}
hgt = new Uint16Array(hgt);
dep = new Uint16Array(dep);
srf = new Uint16Array(srf);

const N = S.lights.length,
  W = (S.cols - 1) * S.cell,
  H = (S.rows - 1) * S.cell,
  x0 = S.x0,
  zN = -S.y0,
  up = (e) => (e - S.ref) / 1000; // km above the model's reference level
function sampler(a, step) {
  // bilinear, from km east and north
  const c = (S.cols - 1) / step + 1,
    r = (S.rows - 1) / step + 1;
  return (x, y) => {
    const u = clamp((x - x0) / S.cell / step, 0, c - 1.001),
      v = clamp((S.y0 - y) / S.cell / step, 0, r - 1.001),
      i = u | 0,
      j = v | 0,
      f = u - i,
      g = v - j,
      o = j * c + i;
    return ((a[o] * (1 - f) + a[o + 1] * f) * (1 - g) + (a[o + c] * (1 - f) + a[o + c + 1] * f) * g) / 10;
  };
}
const surface = sampler(srf, 8);

// ---- renderer ----
let gl;
try {
  gl = new THREE.WebGLRenderer({ canvas: $("#c"), antialias: true, powerPreference: "high-performance", logarithmicDepthBuffer: true });
} catch (e) {
  fail("This page needs WebGL, which is not available here.");
  throw e;
}
gl.setPixelRatio(Math.min(devicePixelRatio, 2));
gl.shadowMap.enabled = true;
gl.shadowMap.autoUpdate = false;
gl.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(),
  cam = new THREE.PerspectiveCamera(26, 1, 0.0004, 4000),
  ctl = new OrbitControls(cam, gl.domElement);
ctl.enableDamping = !calm;
ctl.dampingFactor = 0.08;
ctl.maxDistance = 2600;
Object.assign(U, {
  uLamp: { value: S.lights.map(() => new THREE.Vector4()) },
  uAim: { value: new Float32Array(N) },
  uView: { value: tV },
  uOrigin: { value: new THREE.Vector2() },
  uLit: { value: 1 },
});
U.uWaves.value = waveTile();
const LAMP = lampGLSL(N, S.reach);

// ---- the relief model: land, water, sides and table ----
function grid(step, f) {
  const c = (S.cols - 1) / step + 1,
    r = f.length / c,
    p = new Float32Array(c * r * 3),
    n = new Float32Array(c * r * 3),
    ix = new Uint32Array((c - 1) * (r - 1) * 6);
  let q = 0;
  for (let j = 0, k = 0; j < r; j++)
    for (let i = 0; i < c; i++, k++) {
      p[3 * k] = x0 + i * step * S.cell;
      p[3 * k + 1] = up(f[k] / 10);
      p[3 * k + 2] = zN + j * step * S.cell;
      n[3 * k + 1] = 1;
    }
  for (let j = 0; j < r - 1; j++)
    for (let i = 0; i < c - 1; i++) {
      const a = j * c + i;
      ix[q++] = a;
      ix[q++] = a + c;
      ix[q++] = a + 1;
      ix[q++] = a + 1;
      ix[q++] = a + c;
      ix[q++] = a + c + 1;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  g.userData = { c, r };
  return g;
}
const HOLE = "if (vW.x > uHole.x && vW.x < uHole.z && vW.z > uHole.y && vW.z < uHole.w) discard;",
  mapUV = (p, rows = S.rows + ".") =>
    `((${p}.xz - vec2(${x0.toFixed(4)}, ${zN.toFixed(4)})) / ${S.cell.toFixed(3)} + .5) / vec2(${S.cols}., ${rows})`;
const mapLook = {
  uniforms: { tMap: { value: tA }, uN: { value: tN }, uRows: { value: S.rows }, tToday: { value: tA } }, // uRows grows when the model is carried south
  glsl:
    LAMP +
    `uniform sampler2D tMap, tToday; uniform float uRows, uToday, uNow; vec3 todayColor(vec3 p) { return texture2D(tToday, ${mapUV("p", now.rows + ".")}).rgb; }
    vec3 mapColor(vec3 p) { vec3 c = texture2D(tMap, ${mapUV("p", "uRows")}).rgb; if (uToday > 0.) c = mix(c, pow(todayColor(p), vec3(.9)) * 1.32, uToday); return c; }\n`,
};
const land = new THREE.Mesh(
  grid(2, hgt),
  patch(new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.35 }), "land", {
    edit: (s) => {
      Object.assign(s.uniforms, mapLook.uniforms);
      s.fragmentShader = s.fragmentShader
        .replace(
          "void main() {",
          mapLook.glsl + GROUND + "uniform sampler2D uN; uniform vec2 uOrigin; vec3 gN; float gAO, gB;\nvoid main() {\n" + HOLE,
        )
        .replace(
          "#include <map_fragment>",
          `vec3 nq = texture2D(uN, ${mapUV("vW", "uRows")}).xyz; vec2 nh = nq.xy * 2. - 1.; nh /= sqrt(max(.02, 1. - dot(nh, nh))); vec2 tilt = nh / ${MAP.toFixed(1)}; gN = normalize(vec3(nh.x * uVE / ${MAP.toFixed(1)}, 1., nh.y * uVE / ${MAP.toFixed(1)})); gAO = nq.z;
      vec2 m = (vW.xz - uOrigin) * 1000.; float st = length(tilt) * 1.5; diffuseColor.rgb = mapColor(vW); if (uReal > 0.) diffuseColor.rgb = mix(diffuseColor.rgb, groundCol(m, vW.y / uVE * 1000. + ${S.ref.toFixed(1)}, 9., st, smoothstep(.45, 1., st), length(fwidth(m)) * .7, gB), uReal);
      if (uReal > 0. && uNow > 0.) diffuseColor.rgb = mix(diffuseColor.rgb, todayColor(vW) * (.86 + .28 * nsf(m / 38., smoothstep(60., 14., length(fwidth(m))))), uReal * uNow);`,
        )
        .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);")
        .replace(
          "#include <aomap_fragment>",
          "reflectedLight.indirectDiffuse *= gAO; reflectedLight.directDiffuse *= mix(1., gAO, .25);\ntotalEmissiveRadiance += diffuseColor.rgb * lampLight(vW, gN, 1.);",
        );
    },
  }),
);
land.receiveShadow = true;
land.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), "land-depth");
scene.add(land);

// One material makes the lake everywhere. Near a lighthouse the depth comes from the fine ground instead of the 270 m cells.
function waterLook(id, { u, pars, depth, start = "" }) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.34, transparent: true, envMapIntensity: 0.8 }), "water-" + id, {
    edit: (s) => {
      Object.assign(s.uniforms, u);
      const local = id === "site";
      if (local)
        s.vertexShader = s.vertexShader
          .replace("varying vec3 vW;", "varying vec3 vW; varying vec2 vM;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvM = position.xz * 1000.;");
      s.fragmentShader = s.fragmentShader
        .replace(
          "void main() {",
          LAMP + LAKE + pars + (local ? "varying vec2 vM;" : "uniform vec2 uOrigin;") + " vec3 gN;\nvoid main() {\n" + start,
        )
        .replace(
          "#include <map_fragment>",
          (local ? "" : "vec2 vM = (vW.xz - uOrigin) * 1000.;\n") +
            depth +
            ` dp -= uDrop;\nfloat cov = mix(smoothstep(-1.2, 1.2, dp), step(-.05, dp), ${local ? "uReal" : "0."}); if (cov < .01) discard; float q = clamp(dp / 320., 0., 1.); q = q < .12 ? q * 3.5 : .42 + (q - .12) * .66;
        vec3 wc = mix(vec3(.262, .539, .838), vec3(.080, .246, .644), smoothstep(0., .45, q)); wc = mix(wc, vec3(.028, .125, .468), smoothstep(.45, 1., q)); diffuseColor.rgb = mix(wc, wc * vec3(.75, .68, .48), uNight); diffuseColor.a = cov;`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          "float px = length(fwidth(vW.xz)); vec2 wv = vec2(0.); float am = .055; for (int k = 0; k < 4; k++) { float fq = .22 * pow(2.3, float(k)); vec2 a = vW.xz * fq + uTime * vec2(.10, .05) * (1. + float(k)); float fade = smoothstep(1.2, .25, px * fq); wv += am * fade * vec2(ns(a + 7.) - .5, ns(a.yx + 31.) - .5); am *= .9; } gN = normalize(vec3(wv.x, 1., wv.y)); normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);",
        )
        .replace(
          "#include <aomap_fragment>",
          "if (uReal < 1.) totalEmissiveRadiance += (diffuseColor.rgb * .5 + vec3(.10, .085, .06)) * lampLight(vW, gN, 0.);",
        )
        .replace(
          "{ vec3 e_ = cameraPosition",
          "if (uReal > 0.) { vec4 lk = lakeReal(vW, vM, dp); outgoingLight = mix(outgoingLight, lk.rgb, uReal); diffuseColor.a = mix(diffuseColor.a, cov * lk.a, uReal); }\n{ vec3 e_ = cameraPosition",
        );
    },
  });
}
const tD = new THREE.DataTexture(dep, S.cols, S.rows, THREE.RedFormat, THREE.HalfFloatType);
tD.minFilter = tD.magFilter = THREE.LinearFilter;
tD.needsUpdate = true;
const water = new THREE.Mesh(
  grid(8, srf),
  waterLook("map", {
    u: { uD: { value: tD } },
    pars: "uniform sampler2D uD;",
    depth: `float dp = texture2D(uD, ${mapUV("vW")}).r;`,
    start: HOLE,
  }),
);
water.receiveShadow = true;
water.renderOrder = 1;
scene.add(water);

function skirt(top) {
  const { c, r } = top.userData,
    P = top.attributes.position,
    ring = [];
  for (let i = 0; i < c; i++) ring.push(i);
  for (let j = 1; j < r; j++) ring.push(j * c + c - 1);
  for (let i = c - 2; i >= 0; i--) ring.push((r - 1) * c + i);
  for (let j = r - 2; j >= 0; j--) ring.push(j * c);
  const v = [],
    ix = [];
  ring.forEach((k, i) => {
    v.push(P.getX(k), P.getY(k), P.getZ(k), P.getX(k), -9 / MAP, P.getZ(k));
    if (i) {
      const a = 2 * (i - 1);
      ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}
const side = new THREE.Mesh(
  skirt(land.geometry),
  patch(new THREE.MeshStandardMaterial({ color: "#8d9096", roughness: 0.9, side: THREE.DoubleSide }), "side"),
);
side.customDepthMaterial = land.customDepthMaterial;
scene.add(side);
const table = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.3 }));
table.position.set(x0 + W / 2, -9.05, zN + H / 2);
table.receiveShadow = true;
scene.add(table);

// ---- sky: plain paper behind the model, a real sky once you are down in it ----
const paper = { a: { value: new C3() }, b: { value: new C3() }, tall: { value: 1 } };
const dome = new THREE.Mesh(
  new THREE.SphereGeometry(1, 48, 32),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: { ...U, pa: paper.a, pb: paper.b, tall: paper.tall },
    vertexShader: "varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader:
      "varying vec3 vD; uniform vec3 pa, pb; uniform float tall, uNight;" +
      NOISE +
      SKY +
      /* glsl */ `
  float star(vec3 d) { vec3 a = abs(d); vec2 q = a.y > a.x && a.y > a.z ? d.xz / a.y : a.x > a.z ? d.yz / a.x + 7. : d.xy / a.z + 19.; q *= 150.; vec2 i = floor(q), f = fract(q) - .5; float h = hs(i); if (h < .986) return 0.; vec2 o = vec2(hs(i + 3.1), hs(i + 8.7)) - .5; return smoothstep(.16, .0, length(f - o * .6)) * pow((h - .986) / .014, 3.); }
  void main() { vec3 d = normalize(vD); vec3 c = skyCol(d); float dusk = smoothstep(.4, 1., uNight);
    if (uUnder < .5) { c += uSunCol * 5. * smoothstep(.99995, .99999, dot(d, uSun)); c += vec3(.95, 1., .88) * 1.4 * (1. - uDay) * dusk * smoothstep(.99994, .99997, dot(d, uMoon)) * (.8 + .3 * ns(d.xy * 260.));
    c += vec3(.8, .88, 1.) * star(d) * dusk * smoothstep(.02, .30, d.y) * 1.3; }
    vec4 real = linearToOutputTexel(vec4(toneMapping(c), 1.)), flat_ = linearToOutputTexel(vec4(mix(pb, pa, gl_FragCoord.y / tall), 1.));
    gl_FragColor = mix(flat_, real, smoothstep(0., .6, uReal)); gl_FragColor.rgb += (hs(gl_FragCoord.xy) - .5) / 255.; }`,
  }),
);
dome.renderOrder = -10;
dome.frustumCulled = false;
scene.add(dome);

// ---- buildings, in their own metres ----
const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath("./three/draco/")),
  mats = {},
  lib = {};
function dress(m) {
  // one shared material per name: weathered walls, floodlight from below, windows that come on one by one
  if (mats[m.name]) return mats[m.name];
  const n = m.name,
    lamp = /lens|flame/.test(n);
  if (n === "glass")
    m = new THREE.MeshStandardMaterial({ color: "#dfe9ee", roughness: 0.08, transparent: true, opacity: 0.14, depthWrite: false });
  if (n === "lens")
    m = new THREE.MeshStandardMaterial({
      color: "#dcebea",
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.62,
      emissive: "#ffcf8a",
      emissiveIntensity: 0,
      side: THREE.DoubleSide,
    });
  if (n === "flame") m = new THREE.MeshStandardMaterial({ color: "#fff0d0", emissive: "#ffc777", emissiveIntensity: 0 });
  m.name = n;
  if (n === "pane") {
    m.roughness = 0.14;
    m.envMapIntensity = 1.3;
  } else if (!lamp && n !== "glass") m.envMapIntensity = 0.75;
  const wall = !lamp && n !== "pane" && n !== "glass";
  return (mats[n] = patch(m, "part-" + (wall ? "wall" + stoneKind(n) : lamp ? "lamp" : n), {
    ve: false,
    edit: (s) => {
      if (wall) dressStone(s, n);
      else
        s.vertexShader = s.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vO;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvO = position;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uWin, uFlood, uLit;" + (wall ? "" : " varying vec3 vO;"))
        .replace(
          "#include <aomap_fragment>",
          "reflectedLight.directDiffuse *= uLit; reflectedLight.directSpecular *= uLit;\n" +
            (n === "pane"
              ? "float wv_ = .5 + .5 * sin(vO.x * .9 + vO.z * 1.3 + vO.y * .7); float on = smoothstep(.1 + .5 * wv_, .25 + .5 * wv_, uWin) * step(.62, vColor.r); totalEmissiveRadiance += vec3(1., .44, .12) * on * (.55 + .4 * wv_);"
              : wall
                ? // floodlit from the ground, again from the foot of the lantern, and lit from within around the lamp
                  "vec3 lo_ = normalize(vON); float sd = 1. - abs(lo_.y) * .75, foot_ = uSize.w - .11 * uSize.z; vec3 fl_ = vec3(1., .74, .46) * (.12 + .95 * exp(-max(vO.y, 0.) / (.30 * uSize.z))) * sd; float dl = length(vO - vec3(0., uSize.w, 0.)); fl_ += uWarm * 1.6 * exp(-dl * dl / 9.); fl_ += vec3(1., .86, .66) * .7 * smoothstep(foot_ - .8, foot_ + .6, vO.y) * exp(-max(vO.y - foot_, 0.) / (.13 * uSize.z)) * sd * smoothstep(.28 * uSize.z, .12 * uSize.z, length(vO.xz)); if (PAVED) fl_ = vec3(1., .72, .42) * .9; totalEmissiveRadiance += diffuseColor.rgb * fl_ * uFlood;"
                : ""),
        );
    },
  }));
}
const part = (n) =>
  mats[n] ??
  dress(
    new THREE.MeshStandardMaterial({
      name: n,
      vertexColors: true,
      ...{
        footing: { color: "#94908a", roughness: 0.92 },
        paving: { color: "#a8a196", roughness: 0.9 },
        trimstone: { color: "#cbbd9f", roughness: 0.8 },
      }[n],
    }),
  );
const building = (k) =>
  // fetched the first time someone goes to one like it
  (lib[k] ??= loader
    .loadAsync("models/" + k + ".glb")
    .then(({ scene: g }) => {
      g.updateMatrixWorld(true);
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.material = dress(o.material);
        const t = !/glass|lens|flame/.test(o.material.name);
        o.castShadow = o.receiveShadow = t;
        if (!t) o.renderOrder = o.material.name === "glass" ? 4 : 3;
      });
      return { model: g, solid: solid(g) };
    })
    .catch((e) => {
      delete lib[k];
      throw e;
    }));
function solid(g) {
  // the height of the building over each half metre of its plan, so the eye cannot pass through it
  const b = new THREE.Box3().setFromObject(g),
    c = 0.5,
    w = Math.ceil((b.max.x - b.min.x) / c) + 1,
    h = Math.ceil((b.max.z - b.min.z) / c) + 1,
    top = new Float32Array(w * h),
    p = [new V3(), new V3(), new V3()];
  g.traverse((o) => {
    if (!o.isMesh) return;
    const P = o.geometry.attributes.position,
      I = o.geometry.index;
    for (let i = 0; i < I.count; i += 3) {
      for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(P, I.getX(i + k)).applyMatrix4(o.matrixWorld);
      const n = Math.ceil(Math.max(...[0, 1, 2].map((k) => Math.hypot(p[k].x - p[(k + 1) % 3].x, p[k].z - p[(k + 1) % 3].z))) / c) + 1;
      for (let u = 0; u <= n; u++)
        for (let v = 0; v <= n - u; v++) {
          const r = u / n,
            s = v / n,
            t = 1 - r - s,
            q =
              Math.round((p[0].z * t + p[1].z * r + p[2].z * s - b.min.z) / c) * w +
              Math.round((p[0].x * t + p[1].x * r + p[2].x * s - b.min.x) / c),
            y = p[0].y * t + p[1].y * r + p[2].y * s;
          if (y > top[q]) top[q] = y;
        }
    }
  });
  return (x, z) => {
    const i = Math.round((x - b.min.x) / c),
      j = Math.round((z - b.min.z) / c);
    return i < 0 || j < 0 || i >= w || j >= h ? 0 : top[j * w + i];
  };
}

// ---- the twelve lights ----
const foot = (m) => Math.round(m * 3.28084) + " ft";
const feet = (m) => {
  const f = m * 3.28084;
  return (f < 200 ? Math.round(f) : Math.round(f / 10) * 10).toLocaleString("en-US") + " ft";
};
function site(q, i, t, k) {
  const x = t.x + t.tower[0] / 1000,
    y = t.y + t.tower[1] / 1000,
    lamp = t.pad + t.lamp,
    el = document.createElement("button"),
    s = { i, q, t, k, el, x, y, z: -y, lamp, high: lamp - t.lake };
  el.type = "button";
  el.style.visibility = "hidden";
  el.innerHTML = q.name + "<small></small>";
  $("#labels").append(el);
  el.onclick = () => go(s);
  return s;
}
const hills = S.lights.map((q, i) => {
  const [k, after] = KIND[q.name],
    t = Object.assign(info.sites[i], { photo: `photo-${String(i).padStart(2, "0")}.webp` }),
    s = site(q, i, t, k),
    { high } = s;
  const miles = Math.round((Math.sqrt((2 * EARTH * high) / 1000) + Math.sqrt(2 * EARTH * 0.0045)) / 1.609344); // to the horizon and on to a sailor's eye 4.5 m up, over a level lake
  return Object.assign(s, { after, miles, period: 14 + ((i * 5) % 9) });
});
// The seven real buildings, where they stand today. The ward house follows a plan used all over Utah, so it has no one address.
const places = now.sites.map((t, i) => site({ name: t.name }, i, Object.assign(t, { real: true }), t.kind));
let sites = hills;
const spotsOf = (list) => {
  // a mark by day, a light by night; always the same few pixels, because a lighthouse is far too small to see from here
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      list.flatMap((s) => [s.x, up(s.lamp), s.z]),
      3,
    ),
  );
  for (const n of ["aFlash", "aHere", "aGone"]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(list.length), 1));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...U, dpr: { value: 1 }, ink: { value: new C3("#1d2430") } },
    vertexShader: `attribute float aFlash, aHere, aGone; varying float vF, vS, vAir, vH; uniform float uVE, uReal, uNight, dpr;\n#include <common>\n#include <logdepthbuf_pars_vertex>
      void main() { vec3 p = position; p.y *= uVE; vec2 a = p.xz - cameraPosition.xz; p.y -= dot(a, a) / ${(2 * EARTH).toFixed(1)} * uReal; vec3 e = cameraPosition - p; float km = length(e); p += e / km * min(.0036, km * .4) * uReal;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); vF = aFlash; vH = aHere * uReal; vAir = mix(1., exp(-km * .011), uReal);
        float map_ = mix(17., 34. + 26. * aFlash, uNight), far_ = 7. + 20. * aFlash, here = clamp(4.2 / km, 26., 260.) * (.75 + .5 * aFlash); vS = mix(map_, mix(far_, here, aHere), uReal); vS *= 1. - aGone; gl_PointSize = vS * dpr;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `varying float vF, vS, vAir, vH; uniform float uReal, uNight; uniform vec3 uWarm, ink;\n#include <common>\n#include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(gl_PointCoord - .5) * 2., px = r * vS * .5; if (r > 1.) discard; float edge = 1. - smoothstep(.6, 1., r);
        float dayA = smoothstep(.6, .2, uReal) * (1. - uNight), ring = smoothstep(5.6, 4.6, px), core = smoothstep(3.9, 2.9, px); vec3 c = mix(vec3(1.), ink, core) * ring * dayA; float al = ring * dayA;
        float g = exp(-px * px / 3.4) * 1.5 + (.42 * exp(-r * r * 22.) + .14 * exp(-r * 4.6)) * edge; c += mix(uWarm, vec3(1.), exp(-px * px / 2.)) * g * uNight * (.45 + .85 * vF) * vAir * mix(1., .75, vH);
        gl_FragColor = linearToOutputTexel(vec4(c, al)); }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 6;
  scene.add(p);
  return p;
};
const hillSpots = spotsOf(hills),
  placeSpots = spotsOf(places);
placeSpots.visible = false;
const beams = hills.map((s) => {
  // strips that turn to face you, so the beam keeps its width from every side
  const p = [],
    u = [],
    ix = [];
  let k = 0;
  for (const d of [1, -1])
    for (let i = 0; i <= 64; i++) {
      const f = (i / 64) ** 2.2;
      for (const e of [-1, 1]) {
        p.push(d, 0, 0);
        u.push(f, e);
      }
      if (i) ix.push(k - 2, k - 1, k, k, k - 1, k + 1);
      k += 2;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2));
  g.setIndex(ix);
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { ...U, az: { value: 0 }, gain: { value: 1 } },
      vertexShader:
        "#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec2 q; varying float vD; uniform float az, uReal; void main() { q = uv; float L = mix(58., 16., uReal); vD = uv.x * L; vec3 o = modelMatrix[3].xyz, d = vec3(sin(az), 0., -cos(az)) * position.x, p = o + d * vD; vec3 e = cameraPosition - p, sd = cross(d, normalize(e)); sd /= max(length(sd), .02); float w = mix(mix(.35, 4.2, uv.x), .0007 + vD * .0125, uReal); gl_Position = projectionMatrix * viewMatrix * vec4(p + sd * w * uv.y, 1.);\n#include <logdepthbuf_vertex>\n}",
      fragmentShader:
        "#include <common>\n#include <logdepthbuf_pars_fragment>\nvarying vec2 q; varying float vD; uniform float uNight, uReal, gain; uniform vec3 uWarm; void main() {\n#include <logdepthbuf_fragment>\nfloat s = q.y, a = exp(-s * s * 5.) * (1. - s * s); a *= mix(pow(1. - q.x, 1.7) * smoothstep(0., .03, q.x) * .20, .34 / (1. + vD * 9.) * pow(1. - q.x, 1.5), uReal); gl_FragColor = vec4(uWarm * a * uNight * gain, 1.); }",
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 5;
  scene.add(m);
  return m;
});

// ---- sun, moon and light ----
const key = new THREE.DirectionalLight("#fff", 3),
  hemi = new THREE.HemisphereLight("#fff", "#998", 1);
key.castShadow = true;
key.shadow.mapSize.set(4096, 4096);
scene.add(key, key.target, hemi);
const ramp = (a, st) => {
  let i = 1;
  while (i < st.length - 1 && a > st[i][0]) i++;
  const [p, c] = st[i - 1],
    [q, d] = st[i],
    f = clamp((a - p) / (q - p), 0, 1);
  return typeof c === "number" ? lerp(c, d, f) : new C3(c).lerp(new C3(d), f);
};
const PAPER = [
    [-16, "#0d131f"],
    [-9, "#1a2438"],
    [-4, "#46506b"],
    [0, "#a9939a"],
    [4, "#e2c3a4"],
    [12, "#ece4d4"],
    [30, "#edece3"],
  ],
  PAPER_LOW = [
    [-16, "#141b29"],
    [-9, "#28334a"],
    [-4, "#7b7484"],
    [0, "#dba98a"],
    [4, "#eed2ad"],
    [12, "#efe9da"],
    [30, "#efeee6"],
  ];
const ZENITH = [
    [-16, "#111b33"],
    [-9, "#182645"],
    [-4, "#2b4270"],
    [0, "#4a6ea6"],
    [6, "#4a80bd"],
    [15, "#3f78bb"],
    [40, "#386fb3"],
  ],
  HORIZON = [
    [-16, "#24324b"],
    [-9, "#334059"],
    [-4, "#7d6673"],
    [0, "#c99a80"],
    [4, "#dcc3a6"],
    [12, "#c3d0da"],
    [40, "#b4c9dc"],
  ],
  GLOW = [
    [-9, "#000000"],
    [-4, "#8a3a1c"],
    [0, "#e0793a"],
    [5, "#d9985c"],
    [14, "#7d725f"],
    [40, "#4a4a48"],
  ];
const envS = new THREE.Scene(),
  envM = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { a: { value: new C3() }, b: { value: new C3() }, d: { value: new V3() }, s: { value: new C3() } },
    vertexShader: "varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader:
      "varying vec3 p; uniform vec3 a, b, d, s; void main(){ vec3 n = normalize(p); float h = smoothstep(-.05, .6, n.y); vec3 c = mix(b, a, h) * (n.y < 0. ? .45 : 1.); c += s * pow(max(dot(n, d), 0.), 24.); gl_FragColor = vec4(c, 1.); }",
  });
envS.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), envM));
const pm = new THREE.PMREMGenerator(gl);
let envT,
  envAt = "",
  hour = 18.2,
  sun = new V3(),
  dirty = true,
  here = null;
function sunAt(t, lat = 40.2, dec = -1) {
  const h = (t - 12.2) * 15 * rad,
    p = lat * rad,
    d = dec * rad,
    s = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h),
    e = -Math.cos(d) * Math.sin(h),
    n = Math.cos(p) * Math.sin(d) - Math.sin(p) * Math.cos(d) * Math.cos(h);
  return new V3(e, s, -n).normalize();
}
function setTime(t) {
  hour = ((t % 24) + 24) % 24;
  sun = sunAt(hour);
  const a = Math.asin(sun.y) / rad,
    day = sstep(a, -1, 9),
    moon = sstep(-a, 4, 11),
    real = U.uReal.value;
  U.uHour.value = hour;
  U.uNight.value = sstep(-a, -3.5, 5);
  U.uWin.value = sstep(-a, -4, 9);
  U.uFlood.value = sstep(-a, -1, 7) * 0.62;
  U.uSun.value.copy(sun);
  U.uDay.value = moon > 0 ? 0 : sstep(a, -1, 5);
  U.uZen.value.copy(ramp(a, ZENITH));
  U.uHor.value.copy(ramp(a, HORIZON));
  U.uGlow.value.copy(ramp(a, GLOW));
  if (here)
    U.uLit.value =
      moon > 0 ? 1 : sstep(hour, here.span[0] - 0.07, here.span[0] + 0.12) * (1 - sstep(hour, here.span[1] - 0.12, here.span[1] + 0.07));
  const dir = moon > 0 ? U.uMoon.value.clone() : sun.clone().setY(Math.max(sun.y, 0.035)).normalize();
  key.userData.dir = dir;
  if (moon > 0) {
    key.color.set("#a4bcee");
    key.intensity = lerp(0.55, 0.8, real) * moon;
  } else {
    key.color.copy(
      ramp(a, [
        [-1, "#ff7d45"],
        [3, "#ffa566"],
        [9, "#ffd09a"],
        [22, "#fff0db"],
        [50, "#fff7ec"],
      ]),
    );
    key.intensity = 6.2 * day;
  }
  U.uSunCol.value.copy(key.color).multiplyScalar(moon > 0 ? 0 : 6.2 * Math.max(day, 0.25 * U.uDay.value));
  hemi.color.copy(
    ramp(a, [
      [-14, "#3a4b72"],
      [-5, "#6f7ba6"],
      [0, "#a5a6c6"],
      [8, "#b9cbe8"],
      [30, "#cfe0f5"],
    ]),
  );
  hemi.groundColor.copy(
    ramp(a, [
      [-10, "#1b2130"],
      [0, "#7d6a66"],
      [10, "#b3a68f"],
      [30, "#beb7a2"],
    ]),
  );
  if (real > 0.5) hemi.color.lerp(new C3("#f3ead9"), 0.5);
  hemi.intensity = ramp(a, [
    [-14, 0.3],
    [-7, 0.46],
    [0, 0.72],
    [10, 0.62],
    [30, 0.78],
  ]);
  scene.environmentIntensity = ramp(a, [
    [-12, 0.25],
    [-3, 0.6],
    [6, 0.8],
    [30, 0.85],
  ]);
  gl.toneMappingExposure = lerp(
    ramp(a, [
      [-12, 1.3],
      [-3, 1.25],
      [6, 1.12],
      [30, 0.98],
    ]),
    ramp(a, [
      [-12, 1.5],
      [-3, 1.3],
      [6, 1.02],
      [30, 0.86],
    ]),
    real,
  );
  const B = ramp(a, PAPER_LOW);
  paper.a.value.copy(ramp(a, PAPER));
  paper.b.value.copy(B);
  table.userData.shade = 0.32 * sstep(a, 0, 16);
  const dark = a < (real > 0.5 ? 3.5 : -1.5),
    R = document.documentElement.style;
  R.setProperty("--ink", dark ? "#f1ede2" : "#2b303a");
  R.setProperty("--soft", dark ? "#d3d6de" : real > 0.5 || a < 5 ? "#2f343e" : "#565b63");
  R.setProperty("--panel", dark ? "rgba(28,36,54,.74)" : "rgba(248,247,242,.82)");
  R.setProperty("--halo", dark ? "rgba(10,16,30,.8)" : "rgba(255,255,255,.75)");
  R.setProperty("--line", dark ? "rgba(220,224,235,.28)" : "rgba(60,64,72,.25)");
  if (U.uUnder.value) deep(a);
  const id = Math.round(a / 0.8) + (U.uUnder.value ? "u" : real > 0.5 ? "r" : "m");
  if (id !== envAt) {
    envAt = id;
    envM.uniforms.a.value
      .copy(real > 0.5 ? U.uZen.value.clone().lerp(U.uHor.value, 0.62) : hemi.color)
      .multiplyScalar(real > 0.5 ? 1.25 : 0.9 * hemi.intensity);
    envM.uniforms.b.value.copy(real > 0.5 ? U.uHor.value : B).multiplyScalar(0.25 + 0.75 * sstep(a, -10, 6));
    envM.uniforms.d.value.copy(dir);
    envM.uniforms.s.value.copy(key.color).multiplyScalar(key.intensity * 0.6);
    const n = pm.fromScene(envS, 0, 0.1, 50);
    envT?.dispose();
    envT = n;
    scene.environment = n.texture;
  }
  mats.lens && (mats.lens.emissiveIntensity = 2.6 * U.uNight.value);
  mats.flame && (mats.flame.emissiveIntensity = 1 + 7 * U.uNight.value);
  const hh = Math.floor(hour),
    mm = Math.floor((hour - hh) * 60);
  $("#clock").textContent = ((hh + 11) % 12) + 1 + ":" + String(mm).padStart(2, "0") + (hh < 12 ? " am" : " pm");
  $("#t").value = hour;
  $("#t").setAttribute("aria-valuetext", $("#clock").textContent);
  dirty = true;
}
function deep(a) {
  // Under the lake: dim blue light from straight above, and the lighthouse lit whatever the hour.
  const day = sstep(a, -6, 25);
  U.uSea.value.setRGB(0.006, 0.05, 0.075).multiplyScalar(0.12 + 0.88 * day);
  U.uDay.value = 0;
  U.uNight.value = U.uWin.value = U.uLit.value = 1;
  U.uFlood.value = 0.5;
  key.userData.dir = new V3(0.22, 1, 0.16).normalize();
  key.color.set("#7fd0d8");
  key.intensity = 0.12 + 1.5 * day;
  hemi.color.set("#3f9fb4");
  hemi.groundColor.set("#0b2a36");
  hemi.intensity = 0.12 + 0.75 * day;
  scene.environmentIntensity = 0.35;
  gl.toneMappingExposure = 1.25;
  const R = document.documentElement.style;
  for (const [k, v] of [
    ["ink", "#f1ede2"],
    ["soft", "#d3d6de"],
    ["panel", "rgba(12,40,54,.74)"],
    ["halo", "rgba(4,20,30,.8)"],
    ["line", "rgba(220,224,235,.28)"],
  ])
    R.setProperty("--" + k, v);
}
let last = "";
function fitShadow() {
  // keep shadow detail on whatever the camera is looking at
  const d = cam.position.distanceTo(ctl.target),
    near = here && U.uReal.value > 0.9,
    k = key.userData.dir,
    R = near ? 2 ** (Math.round(Math.log2(clamp(d * 0.8, 0.016, 0.4)) * 4) / 4) : clamp(d * 0.55, 30, 430),
    c = R > 380 ? new V3(x0 + W / 2, 0, zN + depth() / 2) : ctl.target.clone();
  if (near) for (const a of ["x", "y", "z"]) c[a] = Math.round((c[a] / R) * 5) * (R / 5);
  const id = [
    near,
    R.toFixed(near ? 4 : 0),
    ...(near ? c.toArray() : [c.x, c.z]).map((v) => v.toFixed(near ? 4 : 0)),
    k.x.toFixed(4),
    k.y.toFixed(4),
  ].join();
  if (id === last) return;
  last = id;
  const far = near ? 2.4 : 700;
  land.castShadow = side.castShadow = !near;
  key.target.position.copy(c);
  key.position.copy(c).addScaledVector(k, far);
  const s = key.shadow.camera;
  s.left = s.bottom = -R;
  s.right = s.top = R;
  s.near = far * 0.07;
  s.far = far * 2.1;
  s.updateProjectionMatrix();
  key.shadow.normalBias = near ? R / 1500 : R / 260;
  key.shadow.bias = near ? -0.000015 : -0.0004;
  key.target.updateMatrixWorld();
  gl.shadowMap.needsUpdate = true;
  dirty = true;
}

// ---- going to a lighthouse ----
const openSite = makeSites({ S, info, surface, mapLook, waterLook, plants: makePlants(), part });
let real = false, // the buildings stand where they really are
  wet = true, // the lake is there
  shift = null; // marks on their way between the two sets of places
const depth = () => (real ? (now.rows - 1) * S.cell : H);
let at = null,
  fly = null,
  want = 0,
  loading = null,
  next = null,
  touched = false,
  held = false, // over the new place, waiting for its ground
  roam = false, // zoomed out by hand while waiting, so the view is left where it is
  low = 0,
  back = null, // where to return if the next place does not load
  focusLater = null;
const mid = new V3(-2, 0, -38),
  subHome = $("#sub").textContent;
const ashore = (s) => Math.round(s.t.shore / 1.609344) + " miles";
function cap(s) {
  if (!s && !real) return wet ? subHome : "The same hilltops today, with the lake gone. Choose a light, or zoom in, to go to it.";
  if (!s)
    return wet
      ? "The buildings where they really stand, with the lake back at its highest. Choose one, or zoom in, to go to it."
      : "The buildings where they really stand, in Utah today. Choose one, or zoom in, to go to it.";
  const { t } = s;
  if (!t.real)
    return `${s.q.name}: ${s.after ? "after " + s.after : "a brick ward house"}. ${foot(t.tall)} tall, its light ${feet(s.high)} above ${wet ? `the lake and seen ${s.miles} miles.` : "where the lake stood."}`;
  const it = `${s.q.name}, ${t.town}`;
  if (!wet) return `${it}: where the real one stands. ${foot(t.tall)} tall with its light.`;
  return t.wet
    ? `${it}: under about ${feet(t.lake - t.pad)} of water. Its light is ${feet(-s.high)} down.`
    : `${it}: dry ground. The nearest shore was about ${ashore(s)} away.`;
}
function tag(s) {
  // the small line under a name
  s.el.lastChild.textContent = !s.t.real
    ? (s.after ? "after " + s.after : "ward house") + (wet ? "  ·  seen " + s.miles + " miles" : "")
    : !wet
      ? s.t.town
      : s.t.wet
        ? feet(s.t.lake - s.t.pad) + " of water"
        : ashore(s) + " from the lake";
  delete s.el.dataset.k;
  delete s.el.dataset.t;
}
function show(s) {
  at = s;
  if (s) aim = s;
  closing = false;
  $("#home").hidden = $("#near").hidden = !s;
  $("#sub").textContent = cap(s);
  title();
  sharpen(sharpest);
}
function leave() {
  show(null);
  want++; // drops whatever is still loading
  loading = next = null;
  roam = false;
}
async function settle(s) {
  // fetch the building and its true ground, then hold them until the old ones can be changed unseen
  if (here?.site === s) {
    want++;
    loading = next = null;
    return;
  }
  if (loading === s) return;
  const n = ++want;
  loading = s;
  next = null;
  try {
    const q = await openSite(s.t, await building(s.k), real || !wet);
    if (n !== want) return q.dispose();
    q.site = s;
    next = q;
    fail("");
    if (calm || !here) swap();
  } catch (e) {
    if (n !== want) return;
    loading = fly = null;
    let again = "Choose it again to retry.";
    if (at === s) {
      if (back && here?.site === back && !!back.t.real !== real) {
        stand(!real, true);
        again = "Flip the switch again to retry.";
      }
      show(back && here?.site === back ? back : null);
      to(at ? siteView(at) : homeView());
    }
    aim = here?.site ?? null;
    pick = true;
    fail("The lighthouse at " + s.q.name + " did not load. " + again);
    console.error(e);
  }
}
function swap() {
  const q = next,
    s = q.site;
  if (here) {
    scene.remove(here.group);
    here.dispose();
  }
  here = q;
  next = loading = null;
  scene.add(q.group);
  U.uHole.value.copy(q.hole);
  U.uOrigin.value.set(q.x, -q.y);
  const c = middle(s);
  U.uPlan.value.set(c.x, c.z, Math.cos(q.turn), Math.sin(q.turn));
  U.uSize.value.set(s.t.long / 2, s.t.wide / 2, s.t.tall, s.t.lamp);
  last = "";
  for (const o of sites) {
    o.far = Math.hypot(o.x - s.x, o.y - s.y);
    o.clear = s.t.sees.includes(o.i);
  }
  setTime(hour);
  if (real || !wet) light();
  if (at === s && !roam && (calm || held)) to(siteView(s));
}
function homeView() {
  const a = innerWidth / innerHeight,
    wide = a > 1.2,
    d = Math.max(880, 760 / Math.max(a, 0.42)),
    o = new V3(wide ? -18 : -20, Math.cos(54 * rad) * d, Math.sin(54 * rad) * d - 34),
    more = real ? clamp(1.08 + (a - 0.5) * 0.6, 1.08, 1.35) : 1; // the longer model is seen from farther back
  o.multiplyScalar(more);
  const v = {
    t: new V3(mid.x + (wide ? -62 : 0) * more, 0, mid.z + 34 + (real ? 72 : 0)),
    d: o.length(),
    az: Math.atan2(o.x, o.z),
    pol: Math.acos(o.y / o.length()),
  };
  return roomFor(v, wide ? 40 : $("#switches").getBoundingClientRect().bottom + 24);
}
const probe = new THREE.PerspectiveCamera(26, 1, 1, 1e5);
function roomFor(v, top) {
  // on a small screen, back off and slide until every mark lies between the title and the controls
  const foot = $("#bar").offsetTop - 16;
  if (foot - top < 80) return v;
  probe.aspect = innerWidth / innerHeight;
  probe.updateProjectionMatrix();
  for (let n = 0; n < 12; n++) {
    probe.position.copy(v.t).addScaledVector(eye(v), v.d);
    probe.lookAt(v.t);
    probe.updateMatrixWorld();
    const at = sites.map((s) =>
        pv
          .set(s.x, up(s.lamp) * MAP, s.z)
          .project(probe)
          .toArray(),
      ),
      x = at.map((p) => (Math.abs(p[0]) * innerWidth) / 2),
      y = at.map((p) => ((1 - p[1]) / 2) * innerHeight),
      [lo, hi] = [Math.min(...y), Math.max(...y)],
      k = Math.max(1, (hi - lo) / (foot - top), Math.max(...x) / (innerWidth / 2 - 14)),
      off = lo < top ? lo - top : hi > foot ? hi - foot : 0;
    if (k < 1.002 && Math.abs(off) < 1) break;
    v.d *= k;
    v.t.z += (off * 2 * v.d * Math.tan(13 * rad)) / innerHeight / Math.cos(v.pol);
  }
  return v;
}
const middle = (s) => {
  // of the building's plan; the lamp is usually at one end of it
  const f = (90 - s.t.front) * rad;
  return new V3(s.x + (Math.cos(f) * s.t.mid) / 1000, 0, s.z - (Math.sin(f) * s.t.mid) / 1000);
};
function siteView(s, kind = "all") {
  const f = s.t.front;
  const h = s.t.view * rad,
    k = innerWidth < innerHeight ? Math.min(2, 1.05 / (innerWidth / innerHeight)) : innerHeight < 500 ? 1.3 : 1,
    { tall, long, wide, lamp, pad } = s.t,
    c = middle(s);
  if (kind === "light") {
    const q = (s.t.front + Math.round((s.t.view - s.t.front) / 90) * 90 + ({ logan: 27, salt_lake: 21 }[s.k] ?? 14)) * rad; // through a pane, not onto a post
    return { t: new V3(s.x, up(pad + lamp), s.z), d: (0.007 + tall * 0.00016) * Math.sqrt(k), az: Math.PI - q, pol: 86 * rad };
  }
  if (kind === "door") {
    // a person's view from in front of the entrance, looking up, far enough back to see the top, on whichever side no bank stands in the way
    const r = Math.sqrt(k),
      d = Math.max(long / 2 + 18 * r, tall * 1.4 * r - s.t.mid),
      side = Math.sin(h - f * rad) > 0 ? 1 : -1,
      t = new V3(lerp(c.x, s.x, 0.7), up(pad + tall * 0.48), lerp(c.z, s.z, 0.7)),
      land = (x, z) => (here?.site === s ? here.lake + here.ground((x - here.x) * 1000, (z + here.y) * 1000) : pad);
    let e,
      least = Infinity;
    // the real places have a bearing picked by eye, clear of trees and neighbors
    for (const a of s.t.door == null ? [24, -24, 12, -12, 36, -36].map((a) => f + a * side) : [s.t.door]) {
      const g = a * rad,
        q = new V3(c.x + (Math.sin(g) * d) / 1000, 0, c.z - (Math.cos(g) * d) / 1000);
      q.y = Math.max(land(q.x, q.z) + 1.75, pad + 2.6);
      let block = q.y - pad - 6;
      for (const w of [-0.45, 0, 0.45]) {
        const x = c.x + (Math.sin(f * rad) * long * 0.5 + Math.cos(f * rad) * wide * w) / 1000,
          z = c.z - (Math.cos(f * rad) * long * 0.5 - Math.sin(f * rad) * wide * w) / 1000;
        for (let n = 1; n < 12; n++) block = Math.max(block, land(lerp(q.x, x, n / 12), lerp(q.z, z, n / 12)) - lerp(q.y, pad + 2, n / 12));
      }
      if (block < least - 0.5) [e, least] = [q, block];
      if (block < 0) break;
    }
    e.y = up(e.y);
    const o = e.sub(t),
      l = o.length();
    return { t, d: l, az: Math.atan2(o.x, o.z), pol: Math.acos(o.y / l) };
  }
  return {
    t: c.setY(up(pad + tall * 0.4)),
    d: (Math.max(tall * 2.15, Math.hypot(long, wide) * 1.35) / 1000) * k,
    az: Math.PI - h,
    pol: 82.5 * rad,
  };
}
const eye = (v) => new V3(Math.sin(v.az) * Math.sin(v.pol), Math.cos(v.pol), Math.cos(v.az) * Math.sin(v.pol)); // from the target toward the camera
const vd = (d) => {
  const r = 1 - sstep(Math.log(d), Math.log(9), Math.log(150));
  return [lerp(1, MAP, sstep(Math.log(d), Math.log(12), Math.log(330))), r];
};
function look(d) {
  // exaggeration, realism and lens all follow how far away the camera is
  const [v, r] = vd(d),
    old = U.uVE.value;
  if (v === old && r === U.uReal.value) return;
  const dy = ctl.target.y * (v / old - 1);
  ctl.target.y += dy;
  cam.position.y += dy;
  U.uVE.value = v;
  const cross_ = r > 0.5 !== U.uReal.value > 0.5 || Math.abs(r - (look.r ?? -1)) > 0.04;
  U.uReal.value = r;
  cam.fov = lerp(26, 40, r);
  cam.updateProjectionMatrix();
  if (cross_) {
    look.r = r;
    setTime(hour);
  }
  dirty = true;
}
function place(v) {
  ctl.minDistance = 0.003;
  look(v.d);
  ctl.target.copy(v.t).setY(v.t.y * U.uVE.value);
  cam.position.copy(ctl.target).addScaledVector(eye(v), v.d);
  ctl.update();
  was = v.d;
  fitShadow();
  dirty = true;
}
function view() {
  const o = cam.position.clone().sub(ctl.target),
    d = o.length();
  return { t: ctl.target.clone().setY(ctl.target.y / U.uVE.value), d, az: Math.atan2(o.x, o.z), pol: Math.acos(clamp(o.y / d, -1, 1)) };
}
function to(v, secs) {
  if (calm) {
    place(v);
    return;
  }
  const a = view(),
    sep = Math.hypot(v.t.x - a.t.x, v.t.z - a.t.z),
    rise = Math.log(Math.max(1, (sep * 1.7) / Math.max(a.d, v.d))),
    n = 80,
    dist = (k) => Math.exp(lerp(Math.log(a.d), Math.log(v.d), k) + rise * Math.sin(Math.PI * k)),
    run = [0];
  for (let i = 1; i <= n; i++) run.push(run[i - 1] + dist((i - 0.5) / n)); // pan in step with height, so the ground slides by at an even pace
  fly = {
    a,
    b: v,
    k: 0,
    dist,
    pan: (k) => {
      const u = k * n,
        i = Math.min(n - 1, u | 0);
      return lerp(run[i], run[i + 1], u - i) / run[n];
    },
    turn: ((((v.az - a.az) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI,
    secs: secs ?? 4.2 + rise * 0.8,
  };
}
function go(s) {
  const key = document.activeElement === s.el;
  fail("");
  if (!at || here?.site === at) back = at;
  roam = false;
  low = 0;
  show(s);
  settle(s);
  to(siteView(s));
  if (key) $("#home").focus();
}
$("#home").onclick = () => {
  const s = at,
    key = document.activeElement !== document.body; // read before the button hides and drops the focus
  touched = false;
  fail("");
  leave();
  to(homeView());
  if (s && key) focusLater = s.el;
};
document.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => at && here?.site === at && to(siteView(at, b.dataset.v))));

// Zooming by hand goes all the way: from the whole lake the view closes on the lighthouse nearest the pointer and levels out as it comes down.
let aim = null,
  pick = true,
  closing = false,
  named = null,
  was = 0;
const tip = { x: innerWidth / 2, y: innerHeight / 2 };
const nearest = () => {
  let best = aim ?? sites[0],
    least = Infinity;
  cam.updateMatrixWorld();
  for (const s of sites) {
    pv.set(s.x, up(s.lamp) * U.uVE.value, s.z).project(cam);
    const l = pv.z < 1 ? Math.hypot(((pv.x + 1) / 2) * innerWidth - tip.x, ((1 - pv.y) / 2) * innerHeight - tip.y) : Infinity;
    if (l < least) [best, least] = [s, l];
  }
  return best;
};
const toward = (a, b, t) => a + (((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * t;
function glide(d) {
  const p = was;
  was = d;
  low = at && here?.site !== at && (!fly || held) ? Math.min(low || d, d) : 0;
  if (low && d > low * 1.1) {
    roam = true;
    fly = null;
  }
  if (fly || !p || Math.abs(d / p - 1) < 1e-6) return;
  const v = view();
  if (d < p && (!at || closing)) {
    if (d > 90) {
      // keep the place under the pointer where it is
      pick = true;
      cam.updateMatrixWorld();
      const e = eye(v),
        o = pv
          .set((tip.x / innerWidth) * 2 - 1, 1 - (tip.y / innerHeight) * 2, 0.5)
          .unproject(cam)
          .sub(cam.position)
          .normalize(),
        y = ctl.target.y + e.y * p;
      if (o.y > -0.05) return;
      ctl.target.lerp(
        o
          .multiplyScalar(-y / o.y)
          .add(ctl.target)
          .addScaledVector(e, p),
        1 - d / p,
      );
      cam.position.copy(ctl.target).addScaledVector(e, d);
      return;
    }
    if (pick && !at) aim = nearest();
    pick = false;
    if (!at && d < 60) settle(aim);
    const g = siteView(aim),
      t = d < 50 ? clamp(Math.log(p / d) / Math.log(p / g.d), 0, 1) : 0;
    v.t.lerp(g.t, d > g.d ? 1 - Math.pow(d / p, 1.8) : 1); // sideways, fast enough that the place never leaves the picture
    v.pol = lerp(v.pol, g.pol, t);
    v.az = toward(v.az, g.az, t);
    if (!at && here?.site === aim && d < 1.5) {
      show(aim);
      closing = true;
    }
    if (d <= g.d) closing = false;
  } else if (d > p && at) {
    if (d > siteView(at).d) closing = true;
    if (d < 0.8) return;
    const g = homeView(),
      t = clamp(Math.log(d / p) / Math.log(200 / p), 0, 1);
    v.pol = lerp(v.pol, g.pol, t);
    v.az = toward(v.az, g.az, t);
  } else if (d > p && d > 90) {
    // and back out to the whole lake, squarely in the picture
    if (loading || next) leave();
    const g = homeView(),
      t = p < g.d ? Math.min(1, Math.log(d / p) / Math.log(g.d / p)) : 1;
    v.t.lerp(g.t, t);
    v.pol = lerp(v.pol, g.pol, t);
    v.az = toward(v.az, g.az, t);
  } else return;
  ctl.target.copy(v.t).setY(v.t.y * U.uVE.value);
  cam.position.copy(ctl.target).addScaledVector(eye(v), d);
  cam.lookAt(ctl.target);
}
gl.domElement.addEventListener(
  "wheel",
  (e) => {
    if (named && Math.hypot(e.clientX - named.x, e.clientY - named.y) > 6) named = null;
    if (!named) return Object.assign(tip, { x: e.clientX, y: e.clientY });
    cam.updateMatrixWorld();
    pv.set(named.s.x, up(named.s.lamp) * U.uVE.value, named.s.z).project(cam);
    Object.assign(tip, { x: ((pv.x + 1) / 2) * innerWidth, y: ((1 - pv.y) / 2) * innerHeight });
  },
  { capture: true, passive: true },
);
for (const s of [...hills, ...places])
  s.el.addEventListener(
    "wheel",
    (e) => {
      // zooming over a name goes to its light, and keeps going there after the name is gone, until the pointer moves
      e.preventDefault();
      if (!at) named = { s, x: e.clientX, y: e.clientY };
      gl.domElement.dispatchEvent(new WheelEvent("wheel", e));
    },
    { passive: false },
  );
gl.domElement.addEventListener(
  "touchmove",
  ({ touches: [a, b] }) => b && Object.assign(tip, { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }),
  { passive: true },
);
gl.domElement.addEventListener("pointerdown", () => {
  pick = true;
  closing = false;
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && at) $("#home").click();
});
let play = false;
const setPlay = (v) => {
  play = v;
  $("#play").setAttribute("aria-pressed", v);
  $("#play").textContent = v ? "Pause" : "Play the day";
};
$("#play").onclick = () => setPlay(!play);
$("#t").oninput = (e) => {
  setPlay(false);
  setTime(+e.target.value);
};
document.querySelectorAll("[data-t]").forEach(
  (b) =>
    (b.onclick = () => {
      setPlay(false);
      setTime(+b.dataset.t);
    }),
);
ctl.addEventListener("change", () => {
  dirty = true;
});
ctl.addEventListener("start", () => {
  touched = true;
  if (fly && (!at || here?.site === at)) fly = null;
});
const sharpest = Math.min(devicePixelRatio, 2);
let head = []; // the title, the caption and the switches, each as a box from the corner of the window; names keep off them
function sharpen(r) {
  took = count = 0;
  if (r !== gl.getPixelRatio()) {
    gl.setPixelRatio(r);
    fit();
  }
}
function fit() {
  gl.setSize(innerWidth, innerHeight, false);
  $("#c").style.width = "100%";
  $("#c").style.height = "100%";
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
  paper.tall.value = innerHeight * gl.getPixelRatio();
  for (const p of [hillSpots, placeSpots]) p.material.uniforms.dpr.value = gl.getPixelRatio();
  title();
  dirty = true;
}
function title() {
  const range = document.createRange();
  head = [".k", "h1", "#sub", "#switches"].map((q) => {
    range.selectNodeContents($(q));
    const b = range.getBoundingClientRect();
    return [0, 0, b.right + 4, b.bottom + 2];
  });
}
function size() {
  fit();
  if (!at && !fly && !touched) place(homeView());
}
addEventListener("resize", size);

// ---- labels and scale ----
const pv = new V3(),
  SIDE = {
    Newfoundland: -1,
    Promontory: -1,
    "Stone Hills": -1,
    "Sand Mountain": -1,
    Dugway: -1,
    "Tule Valley": -1,
    "Dead Cow Point": 0,
    "Lead Mine Hills": -1,
  },
  NARROW = { "Lead Mine Hills": 0, Dugway: 1, "Sand Mountain": 1 },
  NICE = [10, 20, 50, 100, 200, 500, 1000, 2000, 5280, 2 * 5280, 5 * 5280, 10 * 5280, 20 * 5280, 50 * 5280, 100 * 5280];
const boxes = [];
const clash = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
function arrange(names) {
  // each name takes its first free spot; if some are crowded out, try again with those first and keep the fullest result
  let best = null;
  for (let n = 0, order = names; n < 9; n++) {
    const taken = [],
      lost = [];
    for (const q of order) {
      q.at = q.spots.find((a) => !taken.some((b) => clash(a, b)));
      if (q.at) taken.push([q.at[0] - 3, q.at[1] - 2, q.at[2] + 3, q.at[3] + 2]);
      else lost.push(q);
    }
    if (!best || lost.length < best.lost) best = { lost: lost.length, at: names.map((q) => q.at) };
    if (!lost.length) break;
    order = [...lost, ...order.filter((q) => q.at)];
  }
  names.forEach(({ o }, i) => {
    const a = best.at[i];
    o.style.visibility = a ? "visible" : "hidden";
    if (!a) return;
    o.style.textAlign = a[4];
    o.style.transform = `translate(${a[0]}px,${a[1]}px)`;
  });
}
function labels() {
  const close = U.uReal.value,
    d = cam.position.distanceTo(ctl.target),
    map = !at && !fly && !shift && close < 0.5,
    stand = at && !fly && here?.site === at && close > 0.9 && d < 1.5,
    target = !fly && d > 1 ? (at ?? (d < 90 ? aim : null)) : null; // the one being approached keeps its name until it can be seen
  boxes.length = 0;
  if (map) {
    const b = $("#scale");
    boxes.push([b.offsetLeft, b.offsetTop, b.offsetLeft + b.offsetWidth, b.offsetTop + b.offsetHeight]);
    for (const s of sites) {
      pv.set(s.x, up(s.lamp) * U.uVE.value, s.z).project(cam);
      const x = ((pv.x + 1) / 2) * innerWidth,
        y = ((1 - pv.y) / 2) * innerHeight;
      boxes.push([x - 7, y - 7, x + 7, y + 7]); // a name never covers another light
    }
  }
  const names = [];
  for (const s of sites) {
    const o = s.el,
      far = stand && s.clear;
    o.classList.toggle("far", !!far);
    if (!map && !far && s !== target) {
      o.style.visibility = "hidden";
      continue;
    }
    pv.set(s.x, up(s.lamp) * U.uVE.value - (far ? (s.far * s.far) / (2 * EARTH) : 0), s.z).project(cam);
    const x = ((pv.x + 1) / 2) * innerWidth,
      y = ((1 - pv.y) / 2) * innerHeight,
      floor = $("#bar").offsetTop;
    const ok = pv.z < 1 && x > 0 && x < innerWidth && y > 0 && y < floor;
    if (far) {
      const t = Math.round(s.far / 1.609344) + " miles";
      if (o.dataset.t !== t) {
        o.dataset.t = t;
        o.dataset.k ??= o.lastChild.textContent;
      }
      o.lastChild.textContent = t;
      o.style.textAlign = "center";
      o.style.visibility = ok ? "visible" : "hidden";
      o.style.transform = `translate(${clamp(x, 60, innerWidth - 60)}px,${y - 14}px) translate(-50%,-100%)`;
      continue;
    }
    if (o.dataset.k) {
      o.lastChild.textContent = o.dataset.k;
      delete o.dataset.k;
      delete o.dataset.t;
    }
    if (!ok) {
      o.style.visibility = "hidden";
      continue;
    }
    // beside its light, on whichever side is free; left out if every side is taken
    const w = o.offsetWidth,
      h = o.offsetHeight,
      g = 12,
      first = (innerWidth < 700 ? NARROW[s.q.name] : undefined) ?? SIDE[s.q.name] ?? 1,
      right = [x + g, y - h / 2, "left"],
      left = [x - g - w, y - h / 2, "right"],
      below = [x - w / 2, y + g, "center"],
      above = [x - w / 2, y - g - h, "center"],
      sides = first > 0 ? [right, left, below, above] : first < 0 ? [left, right, below, above] : [below, right, above, left],
      corners = [x + 9, x - 9 - w].flatMap((a, k) => [y + 9, y - 9 - h].map((b) => [a, b, k ? "right" : "left"]));
    names.push({
      o,
      spots: [...sides, ...corners]
        .map(([a, b, align]) => [a, b, a + w, b + h, align])
        .filter(
          (a) =>
            a[0] > 2 &&
            a[2] < innerWidth - 2 &&
            a[1] > 4 &&
            a[3] < floor - 4 &&
            !boxes.some((b) => clash(a, b)) &&
            !(s !== target && head.some((b) => clash(a, b))),
        ),
    });
  }
  arrange(names);
  if (focusLater && focusLater.style.visibility === "visible") {
    focusLater.focus();
    focusLater = null;
  }
  const ft = ((2 * cam.position.distanceTo(ctl.target) * Math.tan((cam.fov * rad) / 2)) / innerHeight) * 3280.84,
    n = NICE.filter((v) => v / ft < 150).pop() ?? NICE[0],
    b = $("#scale");
  b.style.width = n / ft + "px";
  b.style.bottom = innerHeight - $("#bar").offsetTop + 10 + "px";
  b.textContent = n < 5280 ? n.toLocaleString("en-US") + " ft" : n / 5280 + (n > 5280 ? " miles" : " mile");
}

// ---- the two switches: where the buildings stand, and whether the lake is there ----
const loads = {};
const once = (k, f) =>
  (loads[k] ??= f().catch((e) => {
    delete loads[k];
    throw e;
  }));
const space = () =>
  once("space", async () => {
    mapLook.uniforms.tToday.value = await tex("today.jpg", { colorSpace: THREE.SRGBColorSpace });
  });
const south = () =>
  // St. George and Pine Valley are south of the lake's model, so it is carried on to reach them
  once("south", async () => {
    const [h, a, n] = await Promise.all([get("south.u16", "arrayBuffer"), tex("south-albedo.jpg"), tex("south-normal.webp")]);
    const join = (p, q, o) => {
      const c = document.createElement("canvas"),
        g = c.getContext("2d");
      c.width = S.cols;
      c.height = now.rows;
      g.drawImage(p.image, 0, 0);
      g.drawImage(q.image, 0, S.rows);
      p.dispose();
      return Object.assign(new THREE.CanvasTexture(c), { flipY: false, anisotropy: 8, ...o });
    };
    const long = new Uint16Array(hgt.length + h.byteLength / 2);
    long.set(hgt);
    long.set(new Uint16Array(h), hgt.length);
    const u = mapLook.uniforms;
    u.tMap.value = join(tA, a, { colorSpace: THREE.SRGBColorSpace });
    u.uN.value = join(tN, n);
    u.uRows.value = now.rows;
    const top = grid(2, long);
    models[1] = [top, skirt(top)];
  });
const models = [[land.geometry, side.geometry]];
const DRY = 420; // metres; more than the deepest water
let ebb = 0, // how far through the draining, 0 to 1
  coming = false, // the real locations were asked for and are still loading
  stage = null, // the levels between which the water passes a drowned building, taken slowly
  fade = null;
const seen = () => Promise.all([space(), here && !!here.real === real && here.photograph()]);
function press() {
  $("#real").setAttribute("aria-checked", real || coming);
  $("#lake").setAttribute("aria-checked", wet);
  $("#home").textContent = wet ? "Whole lake" : "Whole map";
  $("#sub").textContent = cap(at);
  title();
  sites.forEach(tag);
  dirty = true;
}
let lights = 0;
function light() {
  // the ground turns to today's once its picture is here: everywhere without the lake, and close up at the real places
  const v = { uToday: wet ? 0 : 1, uNow: wet && !real ? 0 : 1 },
    n = ++lights; // the switches may have moved again before the picture is here
  if (v.uNow)
    seen().then(
      () => n === lights && (fade = v),
      (e) => {
        if (n !== lights) return;
        fail("The picture of the ground today did not load. Flip the switch again to retry.");
        console.error(e);
      },
    );
  else fade = v;
}
function setLake(on, now_) {
  if (on === wet) return;
  wet = on;
  fail("");
  if (ebb === 0 || ebb === 1) {
    const t = here?.near.visible && here.real && here.wet && here;
    stage = t && [t.lake - t.pad - t.tall * 1.2, t.lake - t.pad + 2];
  }
  if (now_ || calm) ebb = on ? 0 : 1;
  sink();
  press();
  light();
}
function stand(on, now_) {
  real = on;
  for (const o of sites) o.el.style.visibility = "hidden";
  sites = on ? places : hills;
  aim = named = null;
  pick = true;
  [land.geometry, side.geometry] = models[on ? 1 : 0];
  U.uBeams.value = on ? 0 : 1;
  last = "";
  shift = { k: now_ ? 1 : 0 };
  light();
  press();
}
let flips = 0;
async function setPlaces(on, now_) {
  const s = at,
    flip = ++flips; // a later flip replaces one still loading
  coming = false;
  if (on === real) return press();
  fail("");
  if (on) {
    coming = true;
    press();
    try {
      await south();
    } catch (e) {
      if (flip !== flips) return;
      coming = false;
      press();
      fail("The rest of the map did not load. Flip the switch again to retry.");
      console.error(e);
      return;
    }
    if (flip !== flips) return;
    coming = false;
  }
  if (at !== s) return setPlaces(on, now_);
  stand(on, now_ || calm || s);
  // the building being visited goes with the switch; a ward house has nowhere to go
  const twin = s && (s.twin ?? sites.find((o) => o.k === s.k));
  if (twin) {
    twin.twin = s;
    go(twin);
  } else {
    leave();
    if (now_) place(homeView());
    else to(homeView(), s ? undefined : 2);
  }
}
function sink() {
  const k = ebb;
  U.uDrop.value = !stage
    ? DRY * k * k * (3 - 2 * k)
    : k < 0.3
      ? stage[0] * Math.sin((k / 0.3) * (Math.PI / 2))
      : k < 0.9
        ? lerp(...stage, (k - 0.3) / 0.6)
        : lerp(stage[1], DRY, ((k - 0.9) / 0.1) ** 2);
}
const goal = hills.map((h) => places.find((p) => p.k === h.k)); // where each hilltop light belongs
function tide(dt) {
  if (ebb !== (wet ? 0 : 1)) {
    ebb = clamp(ebb + ((wet ? -1 : 1) * dt) / (stage ? 7 : 4.5), 0, 1);
    sink();
    dirty = true;
  }
  if (fade) {
    let done = true;
    for (const k in fade) {
      const u = U[k];
      u.value = calm ? fade[k] : clamp(u.value + Math.sign(fade[k] - u.value) * dt * 0.7, 0, 1);
      if (Math.abs(u.value - fade[k]) < 0.02) u.value = fade[k];
      else done = false;
    }
    if (done) fade = null;
    dirty = true;
  }
  if (shift) {
    shift.k = Math.min(1, shift.k + dt / 1.8);
    const e = sstep(shift.k, 0, 1),
      t = real ? e : 1 - e,
      { position: P, aGone: G } = hillSpots.geometry.attributes;
    hills.forEach((h, i) => {
      const g = goal[i];
      if (g) P.setXYZ(i, lerp(h.x, g.x, t), up(lerp(h.lamp, g.lamp, t)), lerp(h.z, g.z, t));
      else G.array[i] = t;
    });
    P.needsUpdate = G.needsUpdate = true;
    hillSpots.visible = t < 1;
    placeSpots.visible = t === 1;
    if (shift.k === 1) shift = null;
    dirty = true;
  }
  const v = U.uVE.value,
    under =
      !!here?.real &&
      here.wet && // St. George is far below the lake's level, but dry
      here.near.visible &&
      U.uReal.value > 0.9 &&
      cam.position.y < up(here.lake - U.uDrop.value) * v - 0.001 &&
      U.uDrop.value < DRY;
  water.visible = U.uDrop.value < DRY && !under;
  water.position.y = (-U.uDrop.value / 1000) * v;
  if (here) here.water.visible = water.visible;
  if (under !== !!U.uUnder.value) {
    U.uUnder.value = under ? 1 : 0;
    setTime(hour);
  }
}
$("#real").onclick = (e) => setPlaces(e.currentTarget.getAttribute("aria-checked") !== "true");
$("#lake").onclick = () => setLake(!wet);
hills.forEach(tag);

// ---- every frame ----
let took = 0,
  count = 0;
function pace(ms) {
  // trade a little sharpness for smooth motion on machines that need it; each new place starts sharp again
  took += Math.min(ms, 100);
  if (++count < 50) return;
  const mean = took / count;
  took = count = 0;
  if (mean > 19 && gl.getPixelRatio() > 0.75) sharpen(Math.max(0.75, gl.getPixelRatio() * Math.max(0.8, Math.sqrt(16 / mean))));
}
const cd = new V3(),
  free = { ok: false, p: new V3(), t: new V3() };
let busy = false,
  t0 = performance.now(),
  spin = 0,
  frames = 0,
  fps = 0,
  ft = 0;
function tick(stamp) {
  requestAnimationFrame(tick);
  const gap = (stamp - t0) / 1000,
    dt = Math.min(0.05, gap);
  t0 = stamp;
  held = false;
  if (play) setTime(hour + dt * (Math.asin(sun.y) < 0.25 && Math.asin(sun.y) > -0.3 ? 0.35 : 0.9));
  if (fly) {
    const k = Math.min(1, fly.k + Math.min(gap, 0.1) / fly.secs),
      e = k * k * (3 - 2 * k),
      d = fly.dist(e);
    held = at && here?.site !== at && d < 26 && d < fly.dist(fly.k ** 2 * (3 - 2 * fly.k));
    if (!held) {
      fly.k = k;
      const p = fly.pan(e);
      place({
        t: new V3(lerp(fly.a.t.x, fly.b.t.x, p), lerp(fly.a.t.y, fly.b.t.y, p), lerp(fly.a.t.z, fly.b.t.z, p)),
        d,
        az: fly.a.az + fly.turn * e,
        pol: lerp(fly.a.pol, fly.b.pol, e * e),
      });
      if (k === 1) fly = null;
    }
  }
  const there = here?.site === (at ?? aim) && here.near.visible;
  ctl.minDistance = at || fly || there ? 0.003 : Math.min(15, was || 15); // wait above for the ground to arrive
  ctl.zoomToCursor = !!at && !closing;
  ctl.maxPolarAngle = U.uReal.value > 0.9 ? 2.7 : 1.5;
  ctl.zoomSpeed = lerp(1.2, 3, sstep(Math.log(was || 1), Math.log(0.3), Math.log(4)));
  ctl.update();
  let d = cam.position.distanceTo(ctl.target);
  glide(d);
  look(d);
  if (next && (!here || !fly || fly.k > 0.4 || held) && !(at && !fly && here?.site === at)) swap();
  if (at && !fly && d > 170 && (roam || (here?.site === at && !loading))) leave(); // zoomed out by hand
  // keep the eye at least a person's height above the ground
  if (here && U.uReal.value > 0.9 && (fly || !at || here.site === at)) {
    const g = here.ground((cam.position.x - here.x) * 1000, (cam.position.z + here.y) * 1000),
      y = up(here.lake + (here.real ? g : Math.max(-U.uDrop.value, g)) + 1.7) * U.uVE.value;
    if (cam.position.y < y) {
      cam.position.y = y;
      cam.lookAt(ctl.target);
    }
    // and outside the walls: a step that would end inside the building is taken back
    if (!fly && here.near.visible) {
      const q = here.building.model.worldToLocal(pv.copy(cam.position)),
        r = 0.9;
      let top = 0;
      for (const [a, b] of [
        [0, 0],
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ])
        top = Math.max(top, here.building.solid(q.x + a, q.z + b));
      const inside = top > 0 && q.y < top + 0.6;
      if (inside && free.ok) {
        cam.position.copy(free.p);
        ctl.target.copy(free.t);
        cam.lookAt(ctl.target);
        was = cam.position.distanceTo(ctl.target);
      } else if (!inside) {
        free.p.copy(cam.position);
        free.t.copy(ctl.target);
        free.ok = true;
      }
    } else free.ok = false;
  }
  if (here) {
    const v = U.uVE.value;
    here.group.position.y = up(here.lake) * v;
    here.water.position.y = (-U.uDrop.value / 1000) * v;
    here.near.visible = d < 25 && v < 1.6;
    here.group.visible = d < 260;
    if (here.group.visible) U.uHole.value.copy(here.hole);
    else U.uHole.value.setScalar(1e9);
  }
  tide(dt);
  fitShadow();
  const nt = U.uNight.value,
    re = U.uReal.value,
    move = !calm && !document.hidden;
  if (!dirty && !(move && (nt > 0.004 || re > 0.5))) {
    busy = false;
    return;
  }
  if (move) {
    spin += dt;
    U.uTime.value += dt;
  }
  const F = hillSpots.geometry.attributes.aFlash,
    A = hillSpots.geometry.attributes.aHere;
  hills.forEach((s, i) => {
    const a = s.q.aim * rad + (spin * Math.PI) / s.period,
      y = up(s.lamp) * U.uVE.value,
      b = beams[i];
    U.uAim.value[i] = a % Math.PI;
    cd.set(s.x, y, s.z);
    b.position.copy(cd);
    b.updateMatrixWorld();
    b.material.uniforms.az.value = a;
    cd.subVectors(cam.position, cd);
    const f = Math.abs(Math.sin(a) * cd.x - Math.cos(a) * cd.z) / Math.hypot(cd.x, cd.z),
      flash = Math.pow(f, 160);
    F.array[i] = flash;
    A.array[i] = here?.site === s ? 1 : 0;
    U.uLamp.value[i].set(s.x, y, s.z, 0.3 + flash);
    b.visible = !real && !shift && nt > 0.004 && (re < 0.9 || here?.site === s);
    b.material.uniforms.gain.value = here?.site === s ? 1 : 1 - re;
  });
  F.needsUpdate = A.needsUpdate = true;
  const glow = placeSpots.geometry.attributes;
  places.forEach((s, i) => {
    glow.aFlash.array[i] = 0.35;
    glow.aHere.array[i] = here?.site === s ? 1 : 0;
  });
  glow.aFlash.needsUpdate = glow.aHere.needsUpdate = true;
  for (const p of [hillSpots, placeSpots]) p.material.depthTest = re > 0.5;
  side.visible = re < 0.85;
  table.visible = re < 0.6;
  table.material.opacity = table.userData.shade * (1 - re / 0.6);
  dome.position.copy(cam.position);
  if (busy && !fly) pace(gap * 1000);
  busy = true;
  gl.render(scene, cam);
  labels();
  dirty = false;
  frames++;
  if (stamp - ft > 1000) {
    fps = (frames * 1000) / (stamp - ft);
    frames = 0;
    ft = stamp;
  }
}
setTime(Number.isFinite(parseFloat(ask.get("t"))) ? parseFloat(ask.get("t")) : 18.2);
size();
requestAnimationFrame(tick);
const first = [...hills, ...places].find((s) => s.q.name === ask.get("at"));
await Promise.all([setLake(ask.get("lake") !== "off", true), setPlaces(first ? !!first.t.real : ask.get("places") === "real", true)]);
if (first) {
  show(first);
  settle(first).then(() => {
    if (at !== first || roam) return;
    fly = null;
    place(siteView(first));
  });
}
window.lake = {
  snap: () => {
    gl.render(scene, cam);
    return gl.domElement;
  },
  setTime,
  U,
  cam,
  ctl,
  setLake,
  setPlaces,
  sites: () => sites,
  here: () => here,
  go: (n) => go(sites.find((s) => s.q.name === n)),
  home: () => $("#home").click(),
  info: () => ({
    fps: +fps.toFixed(1),
    tris: gl.info.render.triangles,
    calls: gl.info.render.calls,
    hour,
    sunAlt: +(Math.asin(sun.y) / rad).toFixed(1),
    flying: !!fly,
    ve: U.uVE.value,
    real: U.uReal.value,
    d: cam.position.distanceTo(ctl.target),
  }),
};
