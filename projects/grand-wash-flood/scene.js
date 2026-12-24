// Grand Wash, Capitol Reef, June 23, 2022. Meters: x east, y up, z south, from 482000 E 4235800 N 1600 m.
// The ground is USGS lidar. The rock on the walls comes from two public-domain photos, laid back on the lidar from where
// they were taken, and from rock.js where they do not reach. Stones, plant shapes and the sky are drawn in. The water level comes from the flood model.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { plantWash } from "./ground.js";
import { seal, twigSheet } from "./plants.js";
import { rnd } from "./twigs.js";
import { DIRT, cobble, boulder, groundSheets, rockSkin, tint, washSheet } from "./slope.js";
import { BASE, HOME, get, layers, packed, swap } from "./data.js";
import { makeStorm } from "./storm.js";
import { makeTrail } from "./trail.js";
import { clockText, deep } from "./trail-map.js";
import { makeTrailhead } from "./trailhead.js";
import { makeRunoff } from "./waterfall.js";
import { makeWeather } from "./weather.js";
import { rockScans, rockShader, carve, SOAK, soakFrom } from "./rock.js";
import { makeWater } from "./water.js";
const Q = new URLSearchParams(location.search),
  { min, max, hypot, floor, sin, cos, PI } = Math;
if (Q.has("shot")) document.body.classList.add("shot");
const cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  lerp = (a, b, t) => a + (b - a) * t;
const $ = (id) => document.getElementById(id);
const loader = new THREE.TextureLoader(),
  // small pictures from the site first, then the sharp ones from the bucket (sharpen, at the end)
  small = (f) => loader.loadAsync(HOME + f.replace(/.*\/|\.\w+$/g, "") + ".webp"),
  large = (f) => loader.loadAsync(BASE + f),
  PHOTOS = ["data/photo_NP01.webp", "data/photo_NP11.webp", "data/naip.jpg"],
  scans = (load) =>
    Promise.all(
      ["rock_face_03", "worn_rock_natural_01", "rocky_trail", "gravelly_sand"]
        .flatMap((n) => [n + "_diff", n + "_nor_gl"])
        .map((n) => load("tex/" + n + ".jpg")),
    );
const meta = await fetch(HOME + "canyon.json").then((r) => {
    if (!r.ok) throw new Error("canyon.json did not load");
    return r.json();
  }),
  N = meta.near,
  F = meta.far,
  W = meta.water;
const [nz, na, fz, fa, lev, flow, d0, d1, p0, p1, naip, sheet, DIRT_T, ROCKS, STACK] = await Promise.all([
  packed("near_z", N.nx),
  packed("near_ao", N.nx, Uint8Array),
  packed("far_z", F.nx).then((a) => Float32Array.from(a, (v) => v / 100 + F.low)),
  packed("far_ao", F.nx, Uint8Array),
  packed("level", W.nx * W.ny),
  packed("flow", W.nx).then((a) => Float32Array.from(a, (v) => v / 30000 - 1)),
  ...["NP01", "NP11"].map((n) =>
    packed("depth_" + n, meta.photos[n].w).then((a) => Float32Array.from(a, (v) => Math.exp(v / 7000))),
  ),
  ...PHOTOS.map(small),
  twigSheet(),
  groundSheets(small),
  rockScans(small),
  // the eight scanned rock pictures go into one stack, because a shader can only hold 16 separate pictures
  scans(small).then(layers),
]);
const R = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
  preserveDrawingBuffer: Q.has("shot"),
});
R.setPixelRatio(min(devicePixelRatio, 1.75));
R.shadowMap.enabled = true;
R.shadowMap.type = THREE.PCFShadowMap;
R.shadowMap.autoUpdate = false;
R.domElement.setAttribute("aria-hidden", "true");
$("experience").prepend(R.domElement);
const S = new THREE.Scene(),
  cam = new THREE.PerspectiveCamera(40, 1, 0.15, 9000),
  ctl = new OrbitControls(cam, R.domElement);
S.fog = new THREE.FogExp2(0xb8bcc4, 0.0002);
const AN = R.capabilities.getMaxAnisotropy();
for (const t of [p0, p1, naip]) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = AN;
}
ROCKS.value.anisotropy = min(8, AN);
STACK.value.anisotropy = AN;
const HERE = [1000, 800]; // from this view's frame to the trailhead's, for the height in the rock beds
const ROCK =
  "uniform highp sampler2DArray stack;vec3 scan(float i,vec2 u){vec3 c=texture(stack,vec3(u,i)).rgb;return mod(i,2.)<.5?pow(c,vec3(2.2)):c;}vec3 tri(float i,vec3 p,vec3 w){return scan(i,p.yz)*w.x+scan(i,p.xz)*w.y+scan(i,p.xy)*w.z;}\n";
const PH = [meta.photos.NP01, meta.photos.NP11],
  U = {
    time: { value: 0 },
    wet: { value: 0 },
    storm: { value: 0 },
    mixT: { value: 0 },
    A: { value: null },
    B: { value: null },
  };
const camU = (i) => {
  const [x, y, e, yaw, pit, rol, f] = PH[i].cam;
  return { pos: { value: new THREE.Vector3(x, y, e) }, ang: { value: new THREE.Vector4(yaw, pit, rol, f) } };
};
const C0 = camU(0),
  C1 = camU(1);
const LEVEL = `uniform sampler2D lvA,lvB;uniform float lvK;float level(vec2 p){vec2 u=vec2((p.x-(${W.x0.toFixed(2)}))/${(W.nx * W.s).toFixed(2)},((${W.y1.toFixed(2)})-p.y)/${(W.ny * W.s).toFixed(2)});return mix(texture2D(lvA,u).r,texture2D(lvB,u).r,lvK);}`;
const NOISE =
  "float gh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y);}\n";
const GROUND =
  NOISE +
  LEVEL +
  ROCK +
  rockShader(HERE) +
  DIRT +
  `
uniform sampler2D ph0,ph1,dp0,dp1;uniform vec3 pos0,pos1;uniform vec4 ang0,ang1;uniform float uWet;uniform sampler2D washT;varying vec3 vW,vNo;varying float vAo;
vec4 fromPhoto(sampler2D ph,sampler2D dp,vec3 c,vec4 g,vec2 size,vec3 p){vec3 q=p-c;float cw=cos(g.x),sw=sin(g.x),cp=cos(g.y),sp=sin(g.y),cr=cos(g.z),sr=sin(g.z);
  float fw=q.x*sw+q.y*cw,rt=q.x*cw-q.y*sw,dd=fw*cp+q.z*sp,up=-fw*sp+q.z*cp;if(dd<3.)return vec4(0.);float u=rt/dd,v=up/dd;vec2 k=vec2(.5+(u*cr-v*sr)*g.w*size.y/size.x,.5+(u*sr+v*cr)*g.w);
  vec2 e=min(k,1.-k);if(min(e.x,e.y)<0.)return vec4(0.);vec2 d=texture2D(dp,vec2(k.x,1.-k.y)).rg;float l=length(q);if(d.g<.01)return vec4(0.);vec4 o=texture2D(ph,k);o.a*=d.g*smoothstep(0.,.12,min(e.x,e.y))*(1.-smoothstep(2.,5.,abs(l-d.r)-l*.03));
  // the photos were taken in sun: lift the black shadows, and lean on the drawn rock where they hold nothing
  float L=dot(o.rgb,vec3(.3,.59,.11));o.rgb=mix(vec3(1.40,.92,.66)*L,o.rgb,smoothstep(.04,.20,L)*.8)*vec3(.98,.91,.86)*(L+.062)/(L+.016);o.a*=mix(.40,1.,smoothstep(.015,.10,L));return o;}
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
vec3 bend=vec3(0.);float claim=0.;
`;
const WASH = { value: null }; // what lies where on the canyon floor, filled in below
function skin(kind) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, map: kind === "far" ? naip : null });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      ph0: { value: p0 },
      ph1: { value: p1 },
      dp0: { value: DP[0] },
      dp1: { value: DP[1] },
      rocks: ROCKS,
      stack: STACK,
      dirtT: DIRT_T,
      washT: WASH,
      pos0: C0.pos,
      ang0: C0.ang,
      pos1: C1.pos,
      ang1: C1.ang,
      uWet: U.wet,
      soak: SOAK,
      lvA: U.A,
      lvB: U.B,
      lvK: U.mixT,
    });
    s.vertexShader =
      "attribute float ao;varying float vAo;varying vec3 vW,vNo;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvAo=ao;vW=vec3(position.x,-position.z,position.y);vNo=vec3(normal.x,-normal.z,normal.y);",
      );
    s.fragmentShader =
      GROUND +
      s.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
      vec3 nn=normalize(vNo);float dist=length(vViewPosition);
      ${kind === "far" ? `if(vW.x>${(N.x0 + 3).toFixed(1)}&&vW.x<${(N.x0 + (N.nx - 1) * N.s - 3).toFixed(1)}&&vW.y>${(N.y0 + 3).toFixed(1)}&&vW.y<${(N.y0 + (N.ny - 1) * N.s - 3).toFixed(1)})discard;` : ""}
      // steep rock, from rock.js
      float steep=1.-smoothstep(.70,.84,nn.z+.08*(gn(vW.xy*.7)-.5));${kind === "far" ? "steep=max(steep,slick(vW,nn));" : ""}vec3 wall=vec3(0.);if(steep>.004)wall=rockFace(vW,nn,dist);
      // the wash floor and the slopes of loose stone
      vec2 gp=vW.xy,f2=vec2(0.);vec3 floor_=vec3(.5,.33,.25);vec4 gg=vec4(dFdx(gp),dFdy(gp));
      if(steep<.99){vec2 fa=vec2(0.),fb=fa;${kind === "far" ? "vec4 lay=vec4(0.,.3,0.,1.);" : `vec4 lay=texture2D(washT,((gp-vec2(${N.x0}.,${N.y0}.))/${(2 * N.s).toFixed(1)}+.5)/vec2(${(N.nx + 1) >> 1}.,${(N.ny + 1) >> 1}.));`}float out_=smoothstep(.22,.55,lay.a+.12*(gn(gp*.5)-.5));
        if(out_<.99)floor_=washBed(gp,lay.g,lay.b,gg,fa)*(1.-.22*lay.r);if(out_>.01)floor_=mix(floor_,slopeSoil(vW,nn,lay.r,.9,gg,fb)*vec3(1.20,1.52,1.68),out_);f2=mix(fa,fb,out_)*(1.-steep)*1.1;}
      ${kind === "far" ? `vec3 aer=texture2D(map,vMapUv).rgb;floor_=aer*vec3(1.12,.98,.86)*1.15;wall=mix(wall,aer*vec3(1.2,1.02,.9),.35);` : ""}
      vec3 col=mix(floor_,wall,steep);
      vec4 b=fromPhoto(ph1,dp1,pos1,ang1,vec2(${PH[1].w}.,${PH[1].h}.),vW),a=fromPhoto(ph0,dp0,pos0,ang0,vec2(${PH[0].w}.,${PH[0].h}.),vW);
      float okb=b.a*smoothstep(.34,.60,dot(normalize(pos1-vW),nn)),oka=a.a*smoothstep(.08,.26,dot(normalize(pos0-vW),nn));
      float grain=mix(1.,rkL,.45*steep*smoothstep(90.,15.,dist));
      col=mix(col,b.rgb*grain*1.05,okb);col=mix(col,a.rgb*grain*1.05,oka);claim=max(oka,okb);
      // damp ground: everything under rain, and a dark band just above the water
      float over=vW.z-level(vW.xy)-.35*gn(gp*1.3)-.15;float damp=max(uWet*mix(.75,1.,smoothstep(.2,.9,nn.z)),1.-smoothstep(0.,.35,over));col*=mix(vec3(1.),mix(vec3(.78,.72,.69),vec3(.80,.77,.76),steep),damp);
      diffuseColor.rgb=mix(col,rockSoak(col),steep);
      bend=rkN*steep*(1.-.5*claim)+vec3(f2,0.);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          "normal=normalize(normal+mat3(viewMatrix)*vec3(bend.x,bend.z,-bend.y));",
        )
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(.96,.46,damp);roughnessFactor=mix(roughnessFactor,.40,rkWet*steep);")
        .replace(
          "#include <aomap_fragment>",
          "{float o=mix(mix(clamp(pow(vAo*1.12,1.15),0.,1.),1.,.30*steep)*mix(1.,rkO,steep),1.,claim*.72);reflectedLight.indirectDiffuse*=o;reflectedLight.indirectSpecular*=o;reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.,.66,.46)*.30*(1.-o)*(1.-uWet*.35);reflectedLight.indirectSpecular+=rockSheen(normal,geometryViewDir,(viewMatrix*vec4(0.,1.,0.,0.)).xyz,hemisphereLights[0].skyColor*RECIPROCAL_PI)*steep;}",
        );
  };
  m.customProgramCacheKey = () => "ground" + kind;
  return m;
}
// how far each part of a photo reached, and how much to trust it: nothing near an outline, where one step across the photo jumps meters in depth
const DP = [d0, d1].map((a, i) => {
  const { w, h } = PH[i],
    q = new Float32Array(w * h).fill(9),
    o = new Float32Array(w * h * 2);
  for (let y = 0, k = 0; y < h; y++)
    for (let x = 0; x < w; x++, k++) {
      const j = a[k],
        r = x < w - 1 ? a[k + 1] : j,
        b = y < h - 1 ? a[k + w] : j;
      if (max(j, r, b) - min(j, r, b) > 2.5 + 0.03 * j) q[k] = 0;
    }
  for (let y = 1, k = w; y < h; y++) for (let x = 0; x < w; x++, k++) q[k] = min(q[k], q[k - 1] + 1, q[k - w] + 1);
  for (let k = w * h - w - 1; k > 0; k--) q[k] = min(q[k], q[k + 1] + 1, q[k + w] + 1);
  for (let k = 0; k < w * h; k++) {
    o[2 * k] = a[k];
    o[2 * k + 1] = sm(2, 9, q[k]);
  }
  const t = new THREE.DataTexture(o, w, h, THREE.RGFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
});
const hN = (x, y) => {
  const u = cl((x - N.x0) / N.s, 0, N.nx - 1.001),
    v = cl((y - N.y0) / N.s, 0, N.ny - 1.001),
    i = u | 0,
    j = v | 0,
    a = u - i,
    b = v - j,
    k = j * N.nx + i;
  return ((nz[k] * (1 - a) + nz[k + 1] * a) * (1 - b) + (nz[k + N.nx] * (1 - a) + nz[k + N.nx + 1] * a) * b) / 100;
};
// the near ground in square tiles, so what is out of view is not drawn
function wallTiles(m, mat) {
  const at = new Map(),
    p = m.position,
    v = new THREE.Vector3();
  for (let t = 0; t < m.index.length; t += 3) {
    const a = m.index[t],
      k = floor(p[3 * a] / 38) * 1000 + floor(p[3 * a + 2] / 38);
    (at.get(k) || at.set(k, []).get(k)).push(a, m.index[t + 1], m.index[t + 2]);
  }
  const pos = new THREE.BufferAttribute(p, 3),
    nor = new THREE.BufferAttribute(m.normal, 3),
    ao = new THREE.BufferAttribute(m.ao, 1);
  for (const l of at.values()) {
    const q = new THREE.BufferGeometry(),
      box = new THREE.Box3();
    q.setAttribute("position", pos);
    q.setAttribute("normal", nor);
    q.setAttribute("ao", ao);
    q.setIndex(new THREE.BufferAttribute(Uint32Array.from(l), 1));
    for (const i of l) box.expandByPoint(v.fromArray(p, 3 * i));
    q.boundingBox = box;
    q.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const o = new THREE.Mesh(q, mat);
    o.castShadow = o.receiveShadow = true;
    S.add(o);
  }
}
function sheetMesh(nx, ny, X, Y, Z, A, kind) {
  const n = nx * ny,
    P = new Float32Array(n * 3),
    a = new Float32Array(n),
    uv = new Float32Array(n * 2),
    I = new Uint32Array((nx - 1) * (ny - 1) * 6),
    up = Y(1) > Y(0);
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      P[3 * k] = X(i);
      P[3 * k + 1] = Z(k);
      P[3 * k + 2] = -Y(j);
      a[k] = A[k] / 255;
      uv[2 * k] = (i + 0.5) / nx;
      uv[2 * k + 1] = 1 - (j + 0.5) / ny;
    }
  for (let j = 0, t = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i,
        q = up ? [k, k + 1, k + nx, k + 1, k + nx + 1, k + nx] : [k, k + nx, k + 1, k + 1, k + nx, k + nx + 1];
      for (const v of q) I[t++] = v;
    }
  const g = new THREE.BufferGeometry(),
    mat = skin(kind);
  if (kind === "near") {
    const [ex, ey] = PH[0].cam;
    return wallTiles(
      carve(P, a, I, HERE, (x, y) => 1.3 + 0.02 * hypot(x - ex, y - ey)),
      mat,
    );
  }
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("ao", new THREE.BufferAttribute(a, 1));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  g.computeVertexNormals();
  const tn = 12,
    v = new THREE.Vector3();
  for (let b = 0; b < tn; b++)
    for (let a_ = 0; a_ < tn; a_++) {
      const i0 = floor((a_ * (nx - 1)) / tn),
        i1 = floor(((a_ + 1) * (nx - 1)) / tn),
        j0 = floor((b * (ny - 1)) / tn),
        j1 = floor(((b + 1) * (ny - 1)) / tn),
        J = new Uint32Array((i1 - i0) * (j1 - j0) * 6),
        box = new THREE.Box3();
      let t = 0;
      for (let j = j0; j < j1; j++) {
        const s = 6 * (j * (nx - 1) + i0);
        J.set(I.subarray(s, s + 6 * (i1 - i0)), t);
        t += 6 * (i1 - i0);
      }
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) box.expandByPoint(v.fromArray(P, 3 * (j * nx + i)));
      const q = new THREE.BufferGeometry();
      for (const k in g.attributes) q.setAttribute(k, g.attributes[k]);
      q.setIndex(new THREE.BufferAttribute(J, 1));
      q.boundingBox = box;
      q.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const o = new THREE.Mesh(q, mat);
      o.castShadow = o.receiveShadow = true;
      S.add(o);
    }
}
sheetMesh(
  N.nx,
  N.ny,
  (i) => N.x0 + i * N.s,
  (j) => N.y0 + j * N.s,
  (k) => nz[k] / 100,
  na,
  "near",
);
sheetMesh(
  F.nx,
  F.ny,
  (i) => F.x0 + (i + 0.5) * F.s,
  (j) => F.y1 - (j + 0.5) * F.s,
  (k) => fz[k] - 0.4,
  fa,
  "far",
);

// light: the sun where it stood that day at Capitol Reef, and open sky
const sun = new THREE.DirectionalLight(0xfff1dc, 3),
  hemi = new THREE.HemisphereLight(0xdfe6f2, 0xa98a74, 2);
S.add(sun, sun.target, hemi);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.35;
{
  const c = sun.shadow.camera;
  c.left = c.bottom = -150;
  c.right = c.top = 150;
  c.near = 10;
  c.far = 1500;
}
function sunAt(m) {
  const lat = (38.26 * PI) / 180,
    dec = (23.42 * PI) / 180,
    ha = (((m - 807) / 4) * PI) / 180,
    s = Math.asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(ha)),
    az = Math.atan2(sin(ha), cos(ha) * sin(lat) - Math.tan(dec) * cos(lat)) + PI;
  return new THREE.Vector3(sin(az) * cos(s), sin(s), -cos(az) * cos(s));
}

// stones, drawn in
const stoneSkin = rockSkin({
  NOISE,
  LEVEL,
  ROCK,
  uniforms: { stack: STACK, uWet: U.wet, lvA: U.A, lvB: U.B, lvK: U.mixT },
  over: "vW.z-level(vW.xy)",
  soil: "vec3(.46,.29,.215)",
});
const M = new THREE.Matrix4(),
  qt = new THREE.Quaternion(),
  E = new THREE.Euler(),
  V = new THREE.Vector3(),
  Z = new THREE.Vector3();
const snags = []; // what stands up out of the flood, for the broken water around it
function scatter(forms, mat, list, cast) {
  for (const { x, y, s, sy } of list)
    if (s > 0.35) {
      const rock = mat === stoneSkin;
      snags.push({ x, y, r: rock ? s * 0.5 : 0.12 + 0.07 * s, top: hN(x, y) + (rock ? s * 0.3 : (sy ?? s) * 0.7) });
    }
  const cells = new Map();
  list.forEach((v, i) => {
    const k = [i % forms.length, floor(v.x / 26), floor(v.y / 26)].join();
    (cells.get(k) || cells.set(k, []).get(k)).push(v);
  });
  cells.forEach((l, key) => {
    const g = forms[+key.split(",")[0]];
    const o = new THREE.InstancedMesh(g, mat, l.length);
    l.forEach((v, i) => {
      o.setMatrixAt(
        i,
        M.compose(
          V.set(v.x, v.h ?? hN(v.x, v.y) - (v.dip || 0), -v.y),
          qt.setFromEuler(E.set(v.tx || 0, v.r, v.tz || 0)),
          Z.set(v.s, v.sy ?? v.s, v.s),
        ),
      );
      o.setColorAt(i, v.c);
    });
    o.castShadow = cast;
    o.receiveShadow = true;
    o.computeBoundingSphere();
    o.boundingSphere.radius += 2;
    S.add(o);
  });
}
const eye0 = PH[0].cam,
  slope = (x, y) => hypot(hN(x + 0.7, y) - hN(x - 0.7, y), hN(x, y + 0.7) - hN(x, y - 0.7)) / 1.4,
  gn = (x, y) => {
    const f = (a, b) => rnd(a, b, 3),
      i = floor(x),
      j = floor(y),
      u = x - i,
      v = y - j,
      s = u * u * (3 - 2 * u),
      t = v * v * (3 - 2 * v);
    return lerp(lerp(f(i, j), f(i + 1, j), s), lerp(f(i, j + 1), f(i + 1, j + 1), s), t);
  };
// the low line of the wash, for keeping its middle clear
const low = (() => {
  const o = [];
  for (let x = N.x0; x < N.x0 + (N.nx - 1) * N.s; x += 2) {
    let b = 1e9,
      at = 160;
    for (let y = 125; y < 200; y += 1) {
      const h = hN(x, y) + 0.02 * Math.abs(y - (o.length ? o.at(-1)[1] : 160));
      if (h < b) {
        b = h;
        at = y;
      }
    }
    o.push([x, at, hN(x, at)]);
  }
  return o;
})();
const floorAt = (x) => low[cl(Math.round((x - N.x0) / 2), 0, low.length - 1)];
// a flood sorts what it carries: cobbles at the head of a bar, gravel along it, sand in the channel and mud where water stood
const about = (x, y, z = hN(x, y)) => {
  const up = z - floorAt(x)[2],
    bar = gn(x * 0.11 + 3, y * 0.16) * 0.6 + gn(x * 0.4, y * 0.4 + 7) * 0.4,
    coarse = 0.08 + 0.92 * sm(0.4, 0.66, bar) * sm(0.02, 0.45, up) * (0.45 + 0.75 * gn(x * 0.06 + 11, y * 0.1 + 2));
  return { up, coarse, mud: sm(0.45, 0.6, gn(x * 0.09 + 30, y * 0.22 + 9)) * (1 - sm(0.2, 0.6, up)) * (1 - coarse) };
};
WASH.value = washSheet(nz, N, about);
{
  const big = [],
    mid = [],
    small = [],
    fallen = [],
    // most of the stone here is buff and pink, with some red
    hue = (k, s) => tint(k, s, 0.74);
  for (let k = 0; k < 110000; k++) {
    const a = rnd(k, 1, 21),
      b = rnd(k, 2, 21),
      rr = 1.2 + 74 * a ** 1.55,
      th = eye0[3] + (b - 0.5) * 2.7,
      x = eye0[0] + sin(th) * rr,
      y = eye0[1] + cos(th) * rr;
    if (x < N.x0 + 2 || x > 160 || y < 60 || y > 320) continue;
    if (slope(x, y) > 0.85) continue;
    const { up, coarse } = about(x, y);
    if (rnd(k, 3, 21) > 0.06 + 1.0 * coarse + 0.4 * sm(1.2, 3, up)) continue;
    const u = rnd(k, 4, 21),
      s = (0.04 + 0.14 * coarse ** 1.5) * (0.6 + 1.0 * u ** 3) + 0.4 * u ** 18 + (up > 1.4 ? 0.5 * u ** 10 : 0) + 0.002 * rr;
    (s > 0.42 ? big : s > 0.17 ? mid : small).push({
      x,
      y,
      r: 6.28 * rnd(k, 7, 21),
      tx: 0.5 * (rnd(k, 8, 21) - 0.5),
      tz: 0.5 * (rnd(k, 9, 21) - 0.5),
      s,
      dip: s * 0.06,
      c: hue(k, 22),
    });
  }
  // fallen blocks at the foot of the slopes
  for (let k = 0; k < 900; k++) {
    const x = -120 + 260 * rnd(k, 1, 31),
      y = 70 + 180 * rnd(k, 2, 31),
      up = hN(x, y) - floorAt(x)[2],
      sl = slope(x, y);
    if (up < 1 || up > 16 || sl > 1 || sl < 0.12 || hypot(x - eye0[0], y - eye0[1]) < 7) continue;
    const u = rnd(k, 3, 31),
      s = 0.7 + 2.6 * u ** 4;
    fallen.push({
      x,
      y,
      r: 6.28 * rnd(k, 4, 31),
      tx: 0.7 * (rnd(k, 5, 31) - 0.5),
      tz: 0.7 * (rnd(k, 6, 31) - 0.5),
      s,
      dip: s * 0.04,
      c: hue(k, 32),
    });
  }
  const split = (l, k, cap = 1e9) => {
      const far = (q) => hypot(q.x - eye0[0], q.y - eye0[1]) / q.s > k || hypot(q.x - eye0[0], q.y - eye0[1]) > cap;
      return [l.filter((q) => !far(q)), l.filter(far)];
    },
    [b0, b1] = split(big, 15),
    [m0, m1] = split(mid, 26),
    [m2, m3] = split(m1, 90),
    [k0, k1] = split(small, 60),
    [b2, b3] = split(b1, 60),
    [f0, f1] = split(fallen, 24),
    worn = (ids, d) => ids.map((i) => cobble(i, d)),
    sharp = (ids, l) => ids.map((i) => boulder(i, l));
  scatter(worn([1, 2, 3, 5], 5), stoneSkin, b0, true);
  scatter(worn([1, 2, 3, 5], 2), stoneSkin, b2, true);
  scatter(worn([1, 2, 3], 1), stoneSkin, b3, true);
  scatter(worn([7, 8, 11], 2), stoneSkin, m0, true);
  scatter(worn([7, 8, 11], 1), stoneSkin, m2, false);
  scatter(worn([7, 8, 11], 0), stoneSkin, m3, false);
  scatter(worn([13, 14, 15], 1), stoneSkin, k0, false);
  scatter(worn([13, 14], 0), stoneSkin, k1, false);
  scatter(sharp([1, 2, 3, 5], 2), stoneSkin, f0, true);
  scatter(sharp([1, 4, 7, 9], 1), stoneSkin, f1, true);
}
// plants stand where the lidar hit something above the ground; west of the tile edge they are placed by chance
const leaves = [],
  wind = { value: 0 };
S.add(seal());

// sky
const sky_ = await get("storm.json").then((r) => r.json()),
  weather = await makeWeather(NOISE, U, sky_.times),
  skyM = weather.dome,
  // light from the brighter side of the sky, so the walls keep some shape under full cloud
  gap = new THREE.DirectionalLight(0xe6edf5, 0);
S.add(gap);
const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 32), skyM);
dome.frustumCulled = false;
S.add(dome);

// water level, one picture a minute
const lt = () => {
  const t = new THREE.DataTexture(new Float32Array(W.nx * W.ny), W.nx, W.ny, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  return t;
};
R.getContext().getExtension("OES_texture_float_linear");
const tA = lt(),
  tB = lt();
U.A.value = tA;
U.B.value = tB;
let shown = -1;
const fill = (t, f) => {
  const d = t.image.data,
    o = f * W.nx * W.ny;
  for (let i = 0; i < d.length; i++) d[i] = lev[o + i] / 100;
  t.needsUpdate = true;
};
const levelAt = (x, y) => {
  const u = cl((x - W.x0) / W.s - 0.5, 0, W.nx - 1.001),
    v = cl((W.y1 - y) / W.s - 0.5, 0, W.ny - 1.001),
    i = u | 0,
    j = v | 0,
    a = u - i,
    b = v - j,
    k = j * W.nx + i,
    f = (t) => {
      const d = t.image.data;
      return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + W.nx] * (1 - a) + d[k + W.nx + 1] * a) * b;
    };
  return lerp(f(tA), f(tB), U.mixT.value);
};

// the flood: level from the model, everything finer drawn in (water.js)
const hT = new THREE.DataTexture(
  Float32Array.from(nz, (v) => v / 100),
  N.nx,
  N.ny,
  THREE.RedFormat,
  THREE.FloatType,
);
hT.minFilter = hT.magFilter = THREE.LinearFilter;
hT.needsUpdate = true;
const wide_ = (x, y) => {
    if (x > N.x0 && x < N.x0 + (N.nx - 1) * N.s && y > N.y0 && y < N.y0 + (N.ny - 1) * N.s) return hN(x, y);
    const i = cl(floor((x - F.x0) / F.s), 0, F.nx - 1),
      j = cl(floor((F.y1 - y) / F.s), 0, F.ny - 1);
    return fz[j * F.nx + i];
  },
  top_ = new Float32Array(W.nx * W.ny).map((_, i) => {
    let t = 0;
    for (let f = 0; f < W.n; f++) t = max(t, lev[f * W.nx * W.ny + i]);
    return t / 100;
  }),
  highest = (x, y) =>
    top_[cl(floor((W.y1 - y) / W.s), 0, W.ny - 1) * W.nx + cl(floor((x - W.x0) / W.s), 0, W.nx - 1)];
plantWash({
  S,
  points: meta.plants,
  sheet,
  leaves,
  wind,
  eye: eye0,
  hN,
  slope,
  floorAt,
  highest,
  // the current runs down the slope of the water
  flood: {
    GLSL: LEVEL + "vec4 trWater(vec2 p){vec2 g=vec2(level(p-vec2(9.,0.))-level(p+vec2(9.,0.)),level(p-vec2(0.,9.))-level(p+vec2(0.,9.)));return vec4(level(p),g*2.6/max(length(g),.02),0.);}\n",
    uniforms: { lvA: U.A, lvB: U.B, lvK: U.mixT },
  },
});
// how fast the canyon water runs, by Manning's formula from the model's own depth, surface slope and roughness (0.035)
const pace_ = (d, drop) => min(6, (d ** 0.667 * Math.sqrt(cl(drop / 20, 0.002, 0.035))) / 0.035);
const water = (() => {
  const x0 = -150,
    y0 = 100,
    s = 0.65,
    nx = 540,
    ny = 220,
    P = [],
    I = [],
    id = new Int32Array(nx * ny).fill(-1),
    n = W.nx * W.ny,
    wet = [],
    on = (x, y) => highest(x, y) > hN(x, y) - 0.4;
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      const x = x0 + i * s,
        y = y0 + j * s;
      if (!on(x, y) && !on(x + 1.5, y) && !on(x - 1.5, y) && !on(x, y + 1.5) && !on(x, y - 1.5)) continue;
      id[k] = P.length / 3;
      P.push(x, 0, -y);
      if (i % 3 === 0 && j % 3 === 0 && highest(x, y) - hN(x, y) > 0.45) wet.push([x, y]);
      if (!i || !j) continue;
      const q = [k - nx - 1, k - nx, k - 1, k].map((v) => id[v]);
      if (min(...q) >= 0) I.push(q[0], q[1], q[2], q[1], q[3], q[2]);
    }
  const dir = (x, y) => {
    const k = cl(floor((W.y1 - y) / W.s), 0, W.ny - 1) * W.nx + cl(floor((x - W.x0) / W.s), 0, W.nx - 1);
    return [flow[k], flow[n + k]];
  };
  return makeWater({
    S,
    aniso: AN,
    front:
      LEVEL +
      `uniform sampler2D hT;float lev(vec2 p){return level(p);}float bedz(vec2 p){return texture2D(hT,(p-vec2(${N.x0}.,${N.y0}.))/vec2(${((N.nx - 1) * N.s).toFixed(1)},${((N.ny - 1) * N.s).toFixed(1)})).r;}bool outside(vec2 p){return false;}
float speed(vec2 p,vec4 st,float d){return min(6.,pow(d,.667)*sqrt(clamp((level(p-st.zw*10.)-level(p+st.zw*10.))/20.,.002,.035))/.035);}\n`,
    uniforms: {
      lvA: U.A,
      lvB: U.B,
      lvK: U.mixT,
      hT: { value: hT },
      time: U.time,
      sunD: { value: new THREE.Vector3() },
      sunC: { value: new THREE.Color() },
      skyC: { value: new THREE.Color() },
      fogC: { value: S.fog.color },
      fogD: { value: 0 },
    },
    field: {
      ...W,
      dx: flow.subarray(0, n),
      dy: flow.subarray(n),
      w: top_.map((t, k) => {
        const x = W.x0 + ((k % W.nx) + 0.5) * W.s,
          y = W.y1 - (floor(k / W.nx) + 0.5) * W.s;
        return t > wide_(x, y) ? 1 : 0.03;
      }),
    },
    ground: wide_,
    base: (x, y) => max(hN(x, y), highest(x, y)) + 0.5,
    box: [-152, 246, 356, 148],
    snags: snags.filter(({ x, y, top }) => {
      const l = highest(x, y);
      return l - hN(x, y) > 0.15 && top > l - 0.15;
    }),
    shape: { P, I },
    wet,
    level: levelAt,
    depth: (x, y) => levelAt(x, y) - hN(x, y),
    current(x, y, d) {
      const [u, v] = dir(x, y),
        q = pace_(d, levelAt(x - u * 10, y - v * 10) - levelAt(x + u * 10, y + v * 10));
      return [u * q, v * q];
    },
    drops: 1100,
    canyon: true,
    shade: 0.6,
    rise: 1.3,
  });
})();
const waterMat = water.mat;

weather.rain(S, { depth: [13, 42, 120], lean: 0.12 });

const rainAt = (m) => {
  const r = meta.rain;
  for (let i = 0; i < r.length - 1; i++)
    if (m >= r[i][0] && m < r[i + 1][0]) return lerp(r[i][1], r[i + 1][1], (m - r[i][0]) / 2);
  return 0;
};
const soakAt = soakFrom(rainAt);
const dry = (m) => {
  for (let k = 0; k < 90; k++) if (rainAt(m - k) > 1) return "Radar estimate: little or no rain here for " + k + " minutes";
  return "Radar estimate: no rain here yet";
};
// the rain record stops at 1:58 p.m. and the storm's last scan is 1:56. Neither says that the rain stopped
const RAIN_END = meta.rain[meta.rain.length - 1][0],
  LAST_SCAN = RAIN_END - 2;
let now = cl(+Q.get("t") || 715, 715, 859),
  playing = false;
const strikes = sky_.flashes.filter((f) => hypot(f[1], f[2]) < 12);
let bolt = 0,
  boltAt = 0,
  before = now;
function lightning(wall, d) {
  if (now > before && now - before < 1 && wall - boltAt > 2.5)
    for (const f of strikes)
      if (f[0] > before && f[0] <= now) {
        bolt = 0.5 + 0.5 * (1 - hypot(f[1], f[2]) / 12);
        weather.flash(bolt, f[1], f[2]);
        boltAt = wall;
        break;
      }
  before = now;
  bolt *= Math.exp(-d * 6);
  hemi.intensity = calmHemi * (1 + bolt * 0.5);
  weather.flash(bolt);
}
let calmHemi = 2.7;
const sunThrough = (m) => {
  const T = sky_.times;
  let i = 0;
  while (i < T.length - 2 && T[i + 1] <= m) i++;
  return lerp(sky_.shade[i], sky_.shade[i + 1], cl((m - T[i]) / (T[i + 1] - T[i])));
};
const aim = (yaw, pit) => new THREE.Vector3(sin(yaw) * cos(pit), sin(pit), -cos(yaw) * cos(pit));
function place() {
  const [x, y, e, yaw, pit, , f] = eye0;
  cam.position.set(x, e, -y);
  let p = pit,
    fov = (2 * Math.atan(0.5 / f) * 180) / PI,
    w = yaw;
  if (Q.get("view") !== "photo") {
    p = 0.165;
    fov = 40;
    w = yaw - 0.02;
  }
  cam.fov = +(Q.get("fov") || fov);
  ctl.target.copy(cam.position).addScaledVector(aim(w, p), 30);
  if (Q.has("cam")) {
    const c = Q.get("cam").split(",").map(Number);
    cam.position.set(c[0], c[2], -c[1]);
    ctl.target.copy(cam.position).addScaledVector(aim((c[3] * PI) / 180, (c[4] * PI) / 180), 30);
    if (c[5]) cam.fov = c[5];
  }
  cam.updateProjectionMatrix();
  ctl.update();
}
let shadeAt = -99,
  raised = 0;
const lift = () => {
  if (Q.has("cam")) return;
  const e = max(eye0[2], levelAt(eye0[0], eye0[1]) + 2.1),
    dy = e - eye0[2] - raised;
  raised += dy;
  cam.position.y += dy;
  ctl.target.y += dy;
};
let mode = "wash",
  wanted = "wash",
  storm = null,
  asked = null,
  lot = null,
  askedLot = null,
  trail = null,
  askedTrail = null;
const spots = $("spots"),
  noteLot = $("noteLot");
spots.querySelectorAll("button").forEach(
  (b) =>
    (b.onclick = () => {
      lot?.see(b.dataset.s);
      mark();
    }),
);
const mark = () =>
  spots.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.s === lot?.at()));
const pin = $("pin"),
  xb = $("xray");
xb.onclick = () => {
  const on = xb.getAttribute("aria-pressed") !== "true";
  xb.setAttribute("aria-pressed", on);
  storm.xray(on);
  $("key").hidden = !on;
};
async function show(v) {
  wanted = v;
  // a reload opens the view last chosen
  const url = new URL(location.href);
  url.searchParams.set("view", v);
  history.replaceState(null, "", url);
  const missing = (v === "storm" && !storm) || (v === "lot" && !lot) || (v === "trail" && !trail);
  $("loading").hidden = !missing;
  if (missing) $("loading").textContent = { storm: "Loading the storm", lot: "Loading the trailhead", trail: "Loading the trail" }[v];
  try {
    await load_(v);
  } catch (err) {
    console.error(err);
    if (v === "storm") asked = null;
    else if (v === "lot") askedLot = null;
    else askedTrail = null;
    if (wanted === v) $("loading").textContent = "This view did not load. Select it again to retry.";
    return;
  }
  if (wanted !== v) return;
  $("loading").hidden = true;
  mode = v;
  ctl.enabled = v === "wash";
  if (lot) lot.ctl.enabled = v === "lot";
  if (trail) trail.ctl.enabled = v === "trail";
  $("sub").dataset.view = v;
  spots.hidden = noteLot.hidden = v !== "lot";
  mark();
  shadeAt = -99;
  if (storm) storm.ctl.enabled = v === "storm";
  pin.hidden = xb.hidden = $("note").hidden = v !== "storm";
  $("key").hidden = v !== "storm" || xb.getAttribute("aria-pressed") !== "true";
  document.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v));
  setTime(now);
}
async function load_(v) {
  if (v === "storm" && !storm) {
    asked ??= makeStorm(R, sunAt, Q);
    storm = await asked;
    storm.size(innerWidth, innerHeight, R.getPixelRatio());
    dbg.storm = storm;
    if (Q.has("xray")) xb.click();
    if (Q.has("shot")) {
      storm.set(now);
      if (Q.has("flash")) storm.still(now);
    }
  }
  const shared = { R, Q, U, STACK, ROCK, ROCKS, NOISE, DIRT_T, sheet, weather, meta, wind, AN, leaves, setTime, getTime: () => now };
  if (v === "trail" && !trail) {
    askedTrail ??= makeTrail(shared);
    trail = await askedTrail;
    trail.size(innerWidth, innerHeight);
    trail.walk.open(Q);
    dbg.trail = trail;
  }
  if (v === "lot" && !lot) {
    askedLot ??= makeTrailhead(shared);
    lot = await askedLot;
    lot.size(innerWidth, innerHeight);
    if (Q.has("spot")) lot.see(Q.get("spot"));
    dbg.lot = lot;
  }
}
const atTrucks = () => {
  const [x, y] = lot.trucks[1],
    d = lot.depth(x, y);
  return d < 0.012 ? "In the model, the road is dry" : "Modeled water at the parked trucks: " + deep(d) + " deep";
};
const { skyC, sunC, fogC, fogD } = waterMat.uniforms,
  // storm water off the canyon walls
  shed = await makeRunoff({
    S,
    U: { time: U.time, fall: { value: 0 }, skyC, sunC, fogC, fogD },
    NOISE,
    file: "near_runoff.json.gz",
    off: HERE,
    rain: meta.rain,
  });
function setTime(m) {
  now = m;
  const T = W.times;
  let f = 0;
  while (f < T.length - 2 && T[f + 1] <= m) f++;
  if (f !== shown) {
    fill(tA, f);
    fill(tB, f + 1);
    shown = f;
  }
  U.mixT.value = cl((m - T[f]) / (T[f + 1] - T[f]));
  let r = 0,
    w = 0;
  for (let k = 0; k <= 8; k++) r = max(r, rainAt(m - k * 0.5 + 2) * (1 - k * 0.03));
  for (let k = 0; k < 40; k++) w = max(w, rainAt(m - k) > 3 ? 1 - k / 60 : 0);
  const st = max(sm(1, 22, r), w * 0.62);
  for (const q of leaves) q.color.setScalar(1 - 0.12 * st);
  U.storm.value = st;
  const thru = sunThrough(m),
    cover = 1 - sm(0.35, 0.8, thru),
    air = weather.set(m, rainAt(m), w),
    // light from the sky as traced through the storm, near 1 on average
    glow = cl(air.sky / 0.74, 0.84, 1.16);
  const direct = 3.4 * (1 - sm(0.1, 0.6, st)) * lerp(1, 0.1, cover);
  U.wet.value = w;
  soakAt(m);
  const d = sunAt(m),
    c = new THREE.Vector3(20, 30, -165);
  sun.target.position.copy(c);
  sun.position.copy(c).addScaledVector(d, 600);
  sun.intensity = direct;
  calmHemi = lerp(2.7, 4.6 * glow, max(cover, st));
  gap.position.set(air.from[0], 0.32, air.from[1]);
  gap.intensity = 1.5 * max(cover, st) * sm(0, 0.12, hypot(...air.from));
  hemi.intensity = calmHemi;
  hemi.color.set(0xdfe8f6).lerp(new THREE.Color(0xc3ccd8), st);
  waterMat.uniforms.sunD.value.copy(d);
  waterMat.uniforms.sunC.value.set(0xfff1dc).multiplyScalar(direct * 0.22);
  waterMat.uniforms.skyC.value
    .set(0xe4ecf6)
    .lerp(new THREE.Color(0xbcc2c9), st)
    .multiplyScalar(lerp(1, 0.86, st));
  if (Math.abs(m - shadeAt) > (direct > 0.5 ? 1 : 12)) {
    R.shadowMap.needsUpdate = true;
    shadeAt = m;
  }
  // the haze is as pale as the rain near the horizon
  S.fog.color.copy(air.pale);
  S.fog.density = air.haze;
  waterMat.uniforms.fogD.value = S.fog.density;
  shed.set(m);
  lift();
  const clock = clockText(m);
  $("clock").textContent = clock;
  $("s").setAttribute("aria-valuetext", clock);
  if (storm) storm.set(m);
  const light = {
    direct,
    hemi: calmHemi,
    hemiC: hemi.color,
    sunD: d,
    skyC: waterMat.uniforms.skyC.value,
    fogC: S.fog.color,
    fogD: S.fog.density,
    from: air.from,
  };
  lot?.set(m, light);
  trail?.set(m, light);
  const mm = rainAt(m),
    ended = m > RAIN_END,
    gone = " Rain estimate not available after " + clockText(RAIN_END) + " The last storm scan was at " + clockText(LAST_SCAN);
  $("sub").textContent =
    mode === "storm"
      ? "June 23, 2022, over Capitol Reef. Looking " + storm.facing() + (m > LAST_SCAN ? ". Held at the last storm scan, " + clockText(LAST_SCAN) : "")
      : mode === "lot"
        ? "Grand Wash trailhead. " + atTrucks() + (ended ? "." + gone : "")
        : mode === "trail"
          ? ""
          : "Grand Wash, Capitol Reef. " +
            (ended
              ? gone.trim() + " The modeled water goes on."
              : mm > 2
                ? "Rain here: about " + (mm / 25.4).toFixed(1) + " inches an hour (radar estimate)"
                : mm > 0.2
                  ? "Light rain here (radar estimate)"
                  : dry(m));
  $("norain").hidden = !(ended && mode === "trail");
  $("s").value = m;
}
$("s").oninput = (e) => {
  trail?.walk.stopFollow();
  setTime(+e.target.value);
};
$("play").onclick = (e) => {
  trail?.walk.stopFollow();
  playing = !playing;
  e.target.textContent = playing ? "Pause" : "Play";
};
const size = () => {
  R.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
  storm?.size(innerWidth, innerHeight, R.getPixelRatio());
  lot?.size(innerWidth, innerHeight);
  trail?.size(innerWidth, innerHeight);
};
addEventListener("resize", size);
size();
place();
setTime(now);
let last = performance.now();
R.setAnimationLoop((t) => {
  const d = min(0.1, (t - last) / 1000);
  last = t;
  ease(d);
  U.time.value += d;
  wind.value += d;
  if (mode === "wash") water.step(d);
  // minutes of the afternoon each second. On the trail it runs slower, so the water can be seen to rise where you stand
  const rate = mode === "trail" ? 0.5 : 1.5;
  if (playing && !(mode === "trail" && trail.walk.following())) setTime(now + d * rate > 859 ? 715 : now + d * rate);
  if (mode === "storm") {
    storm.flash(now, t / 1000);
    storm.render(d, Q.has("shot"));
    const [x, y, on] = storm.label(innerWidth, innerHeight);
    pin.style.transform = "translate(" + (x + 8).toFixed(1) + "px," + (y - 12).toFixed(1) + "px)";
    pin.style.opacity = on ? 1 : 0;
  } else if (mode === "lot") {
    lightning(t / 1000, d);
    lot.hemi.intensity = lot.sky * (1 + bolt * 0.5);
    lot.draw(d);
  } else if (mode === "trail") {
    lightning(t / 1000, d);
    trail.hemi.intensity = trail.sky * (1 + bolt * 0.5);
    trail.draw(d);
  } else {
    lightning(t / 1000, d);
    ctl.update();
    R.render(S, cam);
  }
  dbg.frames++;
});
let pace = 0.02,
  count = 0,
  pr = R.getPixelRatio();
function ease(d) {
  if (Q.has("shot") || mode === "storm") return;
  pace = pace * 0.94 + d * 0.06;
  if (++count > 50 && pace > 0.04 && pr > (mode === "lot" ? 0.61 : 0.86)) {
    pr = max(mode === "lot" ? 0.6 : 0.85, pr * 0.9);
    count = 0;
    pace = 0.025;
    R.setPixelRatio(pr);
    storm?.size(innerWidth, innerHeight, pr);
  }
}
document.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => show(b.dataset.v)));
// an opened About panel takes the keys, so the arrows scroll it
$("about").addEventListener("toggle", (e) => e.target.open && e.target.querySelector("div").focus({ preventScroll: true }));
const gl = R.getContext(),
  info = gl.getExtension("WEBGL_debug_renderer_info");
// handles for tests in the browser console
const dbg = (window.dbg = {
  R,
  S,
  cam,
  ctl,
  setTime,
  levelAt,
  hN,
  U,
  frames: 0,
  gpu: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
});
const opened = ["storm", "lot", "trail"].includes(Q.get("view")) ? show(Q.get("view")) : new Promise((go) => setTimeout(go, 300));
// the sharp pictures, one set after the other so that each is a short pause. A set that does not load leaves the small one
async function sharpen() {
  for (const [old, next] of [
    [STACK.value, () => scans(large).then(layers)],
    [ROCKS.value, () => rockScans(large)],
    [DIRT_T.value, () => groundSheets(large)],
    ...[p0, p1, naip].map((t, i) => [t, () => large(PHOTOS[i])]),
  ])
    await next().then(
      (t) => swap(old, t.value ?? t),
      (err) => console.warn("A sharp picture did not load", err),
    );
  dbg.sharp = true;
}
if (Q.has("shot")) await sharpen();
else opened.then(sharpen);
