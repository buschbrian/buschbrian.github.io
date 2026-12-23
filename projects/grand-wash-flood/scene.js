// Grand Wash, Capitol Reef, June 23, 2022. Meters: x east, y up, z south, from 482000 E 4235800 N 1600 m.
// The ground is USGS lidar. The rock on the walls comes from two public-domain photos, laid back on the lidar from where
// they were taken, and from rock.js where they do not reach. Stones, plant shapes and the sky are drawn in. The water level comes from the flood model.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { shrub, bunch, juniper, plantMaterial, twigSheet } from "./plants.js";
import { rnd } from "./twigs.js";
import { DATA as D, BASE, buffer, get } from "./data.js";
import { makeStorm } from "./storm.js";
import { makeTrailhead } from "./trailhead.js";
import { rockScans, rockShader, carve } from "./rock.js";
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
const bin = (f, T) => buffer(f).then((b) => new T(b)),
  loader = new THREE.TextureLoader(),
  load = (u) => loader.loadAsync(u);
const meta = await get("meta.json").then((r) => r.json());
const [nz, na, fz, fa, lev, flow, d0, d1, p0, p1, naip, sheet, ...scans] = await Promise.all([
  bin("near_z.bin", Uint16Array),
  bin("near_ao.bin", Uint8Array),
  bin("far_z.bin", Float32Array),
  bin("far_ao.bin", Uint8Array),
  bin("level.bin", Uint16Array),
  bin("flow.bin", Float32Array),
  bin("depth_NP01.bin", Float32Array),
  bin("depth_NP11.bin", Float32Array),
  load(D + "photo_NP01.webp"),
  load(D + "photo_NP11.webp"),
  load(D + "naip.jpg"),
  twigSheet(),
  ...["rock_face_03", "worn_rock_natural_01", "rocky_trail", "gravelly_sand"].flatMap((n) => [
    load(BASE + "tex/" + n + "_diff.jpg"),
    load(BASE + "tex/" + n + "_nor_gl.jpg"),
  ]),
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
const N = meta.near,
  F = meta.far,
  W = meta.water,
  AN = R.capabilities.getMaxAnisotropy();
for (const t of [p0, p1, naip]) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = AN;
}
const ROCKS = await rockScans(BASE, AN),
  HERE = [1000, 800]; // from this view's frame to the trailhead's, for the height in the rock beds
// the eight scanned rock pictures go into one stack, because a shader can only hold 16 separate pictures
const STACK = (() => {
  const n = 1024,
    c = document.createElement("canvas");
  c.width = c.height = n;
  const x = c.getContext("2d", { willReadFrequently: true }),
    d = new Uint8Array(n * n * 4 * scans.length);
  scans.forEach((t, i) => {
    x.save();
    x.translate(0, n);
    x.scale(1, -1);
    x.drawImage(t.image, 0, 0, n, n);
    x.restore();
    d.set(x.getImageData(0, 0, n, n).data, i * n * n * 4);
  });
  const t = new THREE.DataArrayTexture(d, n, n, scans.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = AN;
  t.needsUpdate = true;
  return { value: t };
})();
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
  `
uniform sampler2D ph0,ph1,dp0,dp1;uniform vec3 pos0,pos1;uniform vec4 ang0,ang1;uniform float uWet;varying vec3 vW,vNo;varying float vAo;
vec4 fromPhoto(sampler2D ph,sampler2D dp,vec3 c,vec4 g,vec2 size,vec3 p){vec3 q=p-c;float cw=cos(g.x),sw=sin(g.x),cp=cos(g.y),sp=sin(g.y),cr=cos(g.z),sr=sin(g.z);
  float fw=q.x*sw+q.y*cw,rt=q.x*cw-q.y*sw,dd=fw*cp+q.z*sp,up=-fw*sp+q.z*cp;if(dd<3.)return vec4(0.);float u=rt/dd,v=up/dd;vec2 k=vec2(.5+(u*cr-v*sr)*g.w*size.y/size.x,.5+(u*sr+v*cr)*g.w);
  vec2 e=min(k,1.-k);if(min(e.x,e.y)<0.)return vec4(0.);vec2 d=texture2D(dp,vec2(k.x,1.-k.y)).rg;float l=length(q);if(d.g<.01)return vec4(0.);vec4 o=texture2D(ph,k);o.a*=d.g*smoothstep(0.,.12,min(e.x,e.y))*(1.-smoothstep(2.,5.,abs(l-d.r)-l*.03));
  // the photos were taken in sun: lift the black shadows, and lean on the drawn rock where they hold nothing
  float L=dot(o.rgb,vec3(.3,.59,.11));o.rgb=mix(vec3(1.40,.92,.66)*L,o.rgb,smoothstep(.04,.20,L)*.8)*vec3(.98,.91,.86)*(L+.062)/(L+.016);o.a*=mix(.40,1.,smoothstep(.015,.10,L));return o;}
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
vec3 bend=vec3(0.);float claim=0.;
`;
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
      pos0: C0.pos,
      ang0: C0.ang,
      pos1: C1.pos,
      ang1: C1.ang,
      uWet: U.wet,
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
      float steep=1.-smoothstep(.70,.84,nn.z+.08*(gn(vW.xy*.7)-.5));${kind === "far" ? "steep=max(steep,slick(vW,nn));" : ""}vec3 wall=vec3(0.);if(steep>.004)wall=rockFace(vW,nn,dist,uWet);
      // the wash floor and the slopes of loose stone
      vec2 gp=vW.xy;float big=gn(gp*.13)*.6+gn(gp*.41+4.)*.4;vec3 t1=scan(4.,gp/2.3),t2=scan(6.,mat2(.8,.6,-.6,.8)*gp/1.7),t3=scan(6.,mat2(.6,-.8,.8,.6)*gp/7.9);
      float stony=smoothstep(.40,.62,big+.12*smoothstep(.2,1.2,vW.z-20.));float g1=lum(t1)/.16,g2=lum(t2)/.20,g3=lum(t3)/.20;
      vec3 floor_=mix(vec3(.60,.405,.315)*g2,vec3(.60,.45,.36)*g1,stony*.8)*mix(1.,g3,.6)*(.80+.4*big);
      ${kind === "far" ? `vec3 aer=texture2D(map,vMapUv).rgb;floor_=aer*vec3(1.12,.98,.86)*1.15;wall=mix(wall,aer*vec3(1.2,1.02,.9),.35);` : ""}
      vec3 col=mix(floor_,wall,steep);
      vec4 b=fromPhoto(ph1,dp1,pos1,ang1,vec2(${PH[1].w}.,${PH[1].h}.),vW),a=fromPhoto(ph0,dp0,pos0,ang0,vec2(${PH[0].w}.,${PH[0].h}.),vW);
      float okb=b.a*smoothstep(.34,.60,dot(normalize(pos1-vW),nn)),oka=a.a*smoothstep(.08,.26,dot(normalize(pos0-vW),nn));
      float grain=mix(1.,rkL,.45*steep*smoothstep(90.,15.,dist));
      col=mix(col,b.rgb*grain*1.05,okb);col=mix(col,a.rgb*grain*1.05,oka);claim=max(oka,okb);
      // damp ground: everything under rain, and a dark band just above the water
      float over=vW.z-level(vW.xy)-.35*gn(gp*1.3)-.15;float damp=max(uWet*mix(.75,1.,smoothstep(.2,.9,nn.z)),1.-smoothstep(0.,.35,over));col*=mix(vec3(1.),mix(vec3(.70,.66,.64),vec3(.80,.77,.76),steep),damp);
      diffuseColor.rgb=col;
      {vec3 tn=scan(5.,gp/2.3)*2.-1.,sn=scan(7.,mat2(.8,.6,-.6,.8)*gp/1.7)*2.-1.;float nearK=smoothstep(140.,10.,dist);
       vec2 f2=mix(sn.xy*.8,tn.xy*1.1,stony)*(1.-steep)*nearK;bend=rkN*steep*(1.-.5*claim)+vec3(f2,0.);}`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          "normal=normalize(normal+mat3(viewMatrix)*vec3(bend.x,bend.z,-bend.y));",
        )
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(.96,.46,damp)-.2*rkWet*steep;")
        .replace(
          "#include <aomap_fragment>",
          "{float o=mix(mix(clamp(pow(vAo*1.12,1.15),0.,1.),1.,.30*steep)*mix(1.,rkO,steep),1.,claim*.72);reflectedLight.indirectDiffuse*=o;reflectedLight.indirectSpecular*=o;reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.,.66,.46)*.30*(1.-o)*(1.-uWet*.35);}",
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

// stones: worn blocks of the pale and red sandstone upstream
function stone(seed, detail) {
  const g = new THREE.IcosahedronGeometry(1, detail),
    p = g.attributes.position,
    v = new THREE.Vector3(),
    cut = Array.from({ length: 13 }, (_, i) => [
      new THREE.Vector3(rnd(i, seed, 1) - 0.5, rnd(i, seed, 2) - 0.5, rnd(i, seed, 3) - 0.5).normalize(),
      0.52 + 0.34 * rnd(i, seed, 4),
    ]);
  const sx = 0.8 + 0.5 * rnd(1, seed, 9),
    sy = 0.42 + 0.3 * rnd(2, seed, 9),
    sz = 0.6 + 0.35 * rnd(3, seed, 9);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of cut) {
      const e = v.dot(n) - d;
      if (e > 0) v.addScaledVector(n, -e * 0.93);
    }
    const b = 1 + 0.05 * sin(v.x * 7 + seed) * sin(v.y * 9 + seed * 2) * sin(v.z * 8);
    p.setXYZ(i, v.x * sx * b * 0.62, v.y * sy * b * 0.62, v.z * sz * b * 0.62);
  }
  // smooth the normals, then mix some of the hard faces back
  const soft = new Map(),
    key = (i) => p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const k = key(i),
      q = soft.get(k) || soft.set(k, new THREE.Vector3()).get(k);
    q.x += n.getX(i);
    q.y += n.getY(i);
    q.z += n.getZ(i);
  }
  for (let i = 0; i < p.count; i++) {
    const q = soft.get(key(i)).clone().normalize();
    v.fromBufferAttribute(n, i).lerp(q, 0.72).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
const stoneSkin = new THREE.MeshStandardMaterial({ roughness: 0.93 });
stoneSkin.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, { stack: STACK, uWet: U.wet, lvA: U.A, lvB: U.B, lvK: U.mixT });
  s.vertexShader =
    "varying vec3 vL,vM,vW;\n" +
    s.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nvec3 big=vec3(length(instanceMatrix[0].xyz));vL=position*big+instanceMatrix[3].xyz*.37;vM=normal;vec4 wp=instanceMatrix*vec4(position,1.);vW=vec3(wp.x,-wp.z,wp.y);",
    );
  s.fragmentShader =
    LEVEL +
    ROCK +
    "uniform float uWet;varying vec3 vL,vM,vW;vec3 bend=vec3(0.);\n" +
    s.fragmentShader
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
    vec3 aw=pow(abs(normalize(vM)),vec3(4.));aw/=aw.x+aw.y+aw.z;vec3 r=tri(0.,vL/1.3,aw),w=tri(2.,vL/.5,aw);
    diffuseColor.rgb*=mix(1.,dot(r,vec3(.33))/.115,.6)*mix(1.,dot(w,vec3(.33))/.38,.6);vec3 rn=tri(1.,vL/1.3,aw);bend=(rn*2.-1.)*vec3(1.,1.,0.);
    float damp=max(uWet,1.-smoothstep(.05,.3,vW.z-level(vW.xy)));diffuseColor.rgb*=mix(vec3(1.),vec3(.66,.62,.61),damp);`,
      )
      .replace("#include <normal_fragment_maps>", "normal=normalize(normal+bend*.6);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(.95,.40,damp);");
};
const M = new THREE.Matrix4(),
  qt = new THREE.Quaternion(),
  E = new THREE.Euler(),
  V = new THREE.Vector3(),
  Z = new THREE.Vector3();
function scatter(forms, mat, list, cast) {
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
const PALE = ["#efe6d8", "#e4d3bf", "#f4eee4", "#d9b79c", "#d2a189", "#c08b74", "#dfc3a8", "#b87a63"].map(
  (c) => new THREE.Color(c),
);
{
  const big = [],
    mid = [],
    small = [];
  let i = 0;
  for (let k = 0; k < 90000; k++) {
    const a = rnd(k, 1, 21),
      b = rnd(k, 2, 21),
      rr = 1.2 + 74 * a ** 1.55,
      th = eye0[3] + (b - 0.5) * 2.7,
      x = eye0[0] + sin(th) * rr,
      y = eye0[1] + cos(th) * rr;
    if (x < N.x0 + 2 || x > 160 || y < 60 || y > 320) continue;
    const sl = slope(x, y);
    if (sl > 0.85) continue;
    const lw = floorAt(x),
      up = hN(x, y) - lw[2],
      bar = gn(x * 0.11 + 3, y * 0.16) * 0.6 + gn(x * 0.4, y * 0.4 + 7) * 0.4,
      want = 0.1 + 0.95 * sm(0.42, 0.66, bar) * sm(0.02, 0.5, up) + 0.5 * sm(1.2, 3, up);
    if (rnd(k, 3, 21) > want) continue;
    const u = rnd(k, 4, 21),
      s = 0.045 + 0.11 * u ** 2 + 0.42 * u ** 16 + (up > 1.4 ? 0.5 * u ** 10 : 0) + 0.002 * rr,
      c = PALE[floor(rnd(k, 5, 21) ** 1.15 * 8)].clone().multiplyScalar(0.62 + 0.32 * rnd(k, 6, 21));
    const o = {
      x,
      y,
      r: 6.28 * rnd(k, 7, 21),
      tx: 0.5 * (rnd(k, 8, 21) - 0.5),
      tz: 0.5 * (rnd(k, 9, 21) - 0.5),
      s,
      dip: s * 0.1,
      c,
    };
    (s > 0.42 ? big : s > 0.17 ? mid : small).push(o);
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
    big.push({
      x,
      y,
      r: 6.28 * rnd(k, 4, 31),
      tx: 0.7 * (rnd(k, 5, 31) - 0.5),
      tz: 0.7 * (rnd(k, 6, 31) - 0.5),
      s,
      dip: s * 0.12,
      c: PALE[3 + floor(5 * rnd(k, 7, 31))].clone().multiplyScalar(0.6 + 0.3 * rnd(k, 8, 31)),
    });
  }
  const split = (l, k, cap = 1e9) => {
      const far = (q) => hypot(q.x - eye0[0], q.y - eye0[1]) / q.s > k || hypot(q.x - eye0[0], q.y - eye0[1]) > cap;
      return [l.filter((q) => !far(q)), l.filter(far)];
    },
    [b0, b1] = split(big, 15),
    [m0, m1] = split(mid, 26),
    [k0, k1] = split(small, 60),
    forms = (ids, d) => ids.map((i) => stone(i, d));
  const [b2, b3] = split(b1, 60),
    [m2, m3] = split(m1, 90);
  scatter(forms([1, 2, 3, 5], 5), stoneSkin, b0, true);
  scatter(forms([1, 2, 3, 5], 2), stoneSkin, b2, true);
  scatter(forms([1, 2, 3, 5], 1), stoneSkin, b3, true);
  scatter(forms([7, 8, 11], 2), stoneSkin, m0, true);
  scatter(forms([7, 8, 11], 1), stoneSkin, m2, false);
  scatter(forms([7, 8, 11], 0), stoneSkin, m3, false);
  scatter(forms([13, 14], 1), stoneSkin, k0, false);
  scatter(forms([13, 14], 0), stoneSkin, k1, false);
}
// plants stand where the lidar hit something above the ground; west of the tile edge they are placed by chance
const leaves = [],
  wind = { value: 0 },
  green = (i, k, a, b) =>
    new THREE.Color(a).lerp(new THREE.Color(b), rnd(i, k, 41)).multiplyScalar(0.85 + 0.3 * rnd(i, k + 1, 41));
{
  const leaf = plantMaterial(sheet, { near: "1.2, 2.4", sway: 0.12, wind }),
    blade = plantMaterial(sheet, { near: "0.5, 1.3", sway: 0.45, wind }),
    tree = plantMaterial(sheet, { bark: 1, sway: 0.02, wind });
  leaves.push(leaf, blade, tree);
  const sage = [],
    rab = [],
    jun = [],
    gr = [];
  const list = meta.plants.map((p) => p);
  list.forEach(([x, y, h], i) => {
    const lw = floorAt(x),
      up = hN(x, y) - lw[2],
      d = hypot(x - eye0[0], y - eye0[1]);
    if (up < 0.45 || d < 3.2 || slope(x, y) > 0.9) return;
    if (h > 1.9)
      jun.push({
        x,
        y,
        r: 6.28 * rnd(i, 4, 51),
        s: h * 1.15,
        sy: h * 1.05,
        dip: 0.05,
        c: green(i, 5, "#cfe0b0", "#ffffff"),
      });
    else
      (rnd(i, 6, 51) < 0.62 ? rab : sage).push({
        x,
        y,
        r: 6.28 * rnd(i, 7, 51),
        s: h * 2.2 + 0.35,
        sy: h * 2.0 + 0.3,
        dip: 0.02,
        c: green(i, 8, "#c6d88a", "#fbf6cf"),
      });
  });
  for (let k = 0; k < 26000; k++) {
    const rr = 2 + 60 * rnd(k, 1, 61) ** 1.3,
      th = eye0[3] + (rnd(k, 2, 61) - 0.5) * 2.7,
      x = eye0[0] + sin(th) * rr,
      y = eye0[1] + cos(th) * rr,
      up = hN(x, y) - floorAt(x)[2];
    if (up < 0.5 || slope(x, y) > 0.8 || gn(x * 0.19 + 9, y * 0.19) < 0.6) continue;
    const v = rnd(k, 3, 61);
    gr.push({
      x,
      y,
      r: 6.28 * rnd(k, 4, 61),
      s: 0.7 + 1.0 * v,
      sy: 0.7 + 1.1 * v,
      c: green(k, 5, "#cfd8a0", "#fff6dc"),
    });
  }
  const by = (l, d) => [
    l.filter((q) => hypot(q.x - eye0[0], q.y - eye0[1]) < d),
    l.filter((q) => hypot(q.x - eye0[0], q.y - eye0[1]) >= d),
  ];
  const [r0, r1] = by(rab, 26),
    [s0, s1] = by(sage, 26),
    [g0, g1] = by(gr, 11),
    [j0, j1] = by(
      jun.filter((q, i) => hypot(q.x - eye0[0], q.y - eye0[1]) < 130 || i % 2),
      24,
    );
  scatter([shrub("rabbit", 0, 1), shrub("rabbit", 0, 2)], leaf, r0, true);
  scatter([shrub("rabbit", 1, 1), shrub("rabbit", 1, 2)], leaf, r1, true);
  scatter([shrub("sage", 0, 1), shrub("sage", 0, 2)], leaf, s0, true);
  scatter([shrub("sage", 1, 1)], leaf, s1, true);
  scatter([bunch(0, 1), bunch(0, 2)], blade, g0, false);
  scatter([bunch(1, 1), bunch(1, 2)], blade, g1, false);
  scatter([juniper(0, 1), juniper(0, 2)], tree, j0, true);
  scatter([juniper(1, 1), juniper(1, 2)], tree, j1, true);
}

// sky
const skyM = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    storm: U.storm,
    time: U.time,
    sunD: { value: new THREE.Vector3(0, 1, 0) },
    bolt: { value: 0 },
    cover: { value: 0 },
    glow: { value: 1 },
  },
  vertexShader:
    "varying vec3 d;void main(){d=normalize(position);vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}",
  fragmentShader:
    NOISE +
    "uniform float storm,time,bolt,cover,glow;uniform vec3 sunD;varying vec3 d;float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*gn(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}void main(){vec3 v=normalize(d);float e=max(v.y,.02);vec3 blue=mix(vec3(.50,.66,.84),vec3(.13,.31,.60),smoothstep(0.,.75,e));vec2 q=v.xz/(e+.18);float c=fb(q*1.3+vec2(time*.003,2.));float cu=smoothstep(.50,.72,c);vec3 a=mix(blue,mix(vec3(.93,.93,.94),vec3(.62,.65,.70),smoothstep(.58,.85,c)),cu*.85);{float h=fb(q*.55+vec2(time*.002,5.)),h2=fb(q*1.9+h*1.7+vec2(0.,time*.003));vec3 pall=mix(vec3(.40,.43,.48),vec3(.80,.82,.84),smoothstep(.25,.72,h*.6+h2*.4))*glow;a=mix(a,pall,cover);}vec2 w=q*.8+.7*vec2(fb(q*.9+3.),fb(q*.9+9.));float k=fb(w+vec2(time*.006,0.)),k2=fb(w*2.7+k*2.);vec3 s=mix(vec3(.115,.135,.165),vec3(.36,.385,.42),smoothstep(.28,.72,k*.7+k2*.3));s=mix(s,vec3(.42,.44,.46),smoothstep(.22,.0,e)*.55);vec3 o=mix(a,s,smoothstep(.0,.8,storm+.5*(k-.5)*(1.-abs(storm*2.-1.))));o+=vec3(.30,.33,.42)*bolt*(.4+k);gl_FragColor=vec4(o,1.);\n#include <colorspace_fragment>\n}",
});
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

// the flood: level from the model, waves and foam drawn in. s runs down the wash, t across it
const mid = [];
{
  let y = 0,
    s0 = 0;
  for (let i = 0; i < low.length; i++) {
    let a = 0,
      n = 0;
    for (let k = -9; k <= 9; k++) {
      const q = low[i + k];
      if (q) {
        a += q[1];
        n++;
      }
    }
    y = a / n;
    if (i) s0 += hypot(2, y - mid[i - 1][1]);
    mid.push([low[i][0], y, s0]);
  }
}
const along = (x, y) => {
  const f = cl((x - mid[0][0]) / 2, 0, mid.length - 1.001),
    i = f | 0,
    a = f - i,
    p = mid[i],
    q = mid[i + 1],
    my = lerp(p[1], q[1], a),
    dx = q[0] - p[0],
    dy = q[1] - p[1],
    l = hypot(dx, dy);
  return [lerp(p[2], q[2], a) + ((y - my) * dy) / l, ((y - my) * dx) / l, dx / l, dy / l];
};
const wx0 = -150,
  wy0 = 100,
  ws_ = 0.8,
  wnx = 440,
  wny = 180,
  hT = new THREE.DataTexture(
    Float32Array.from(nz, (v) => v / 100),
    N.nx,
    N.ny,
    THREE.RedFormat,
    THREE.FloatType,
  );
hT.minFilter = hT.magFilter = THREE.LinearFilter;
hT.needsUpdate = true;
const WAVE =
  NOISE +
  `uniform float time,power;
vec2 g2(vec2 p){float a=gh(p)*6.2831853;return vec2(cos(a),sin(a));}float pn(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(dot(g2(i),f),dot(g2(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(g2(i+vec2(0,1)),f-vec2(0,1)),dot(g2(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y);}
float ridge(vec2 p){float n=pn(p);return .30-sqrt(n*n+.012);}
float fb(vec2 p){float s=0.,a=.6;for(int i=0;i<3;i++){s+=a*pn(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
// swells that ride the current, and trains of waves that stand still while the water runs through them
float swell(vec2 q,float dep){float k=smoothstep(.15,1.6,dep)*power,T=time;float ride=fb(vec2((q.x-T*4.6)*.13,q.y*.24))*.46+fb(vec2((q.x-T*5.4)*.36+7.,q.y*.5))*.30;
 float env=smoothstep(.46,.74,gn(vec2(q.x*.045-T*.02,q.y*.11+3.)));float ph=q.x*.92+2.2*gn(vec2(q.x*.07,q.y*.16))+.7*sin(T*.7+q.y*.3)-abs(q.y)*.10;float w=sin(ph);float stand=env*(w*.5+.5)*(w*.5+.5)*.62;return (ride+stand)*k;}
float chop(vec2 q,float dep){float T=time;vec2 b=vec2(q.x+.9*pn(vec2(q.x*.17-T*.8,q.y*.3)),q.y+1.1*pn(vec2(q.x*.12-T*.6+5.,q.y*.25)));return ridge(vec2((b.x-T*4.7)*.62,b.y*.85))*.19+ridge(vec2((b.x-T*5.3)*1.35+3.,b.y*1.7))*.13+ridge(vec2((b.x-T*5.8)*3.1,b.y*3.6+9.))*.055+pn(vec2((b.x-T*6.2)*7.5,b.y*8.5))*.030+pn(vec2((b.x-T*6.4)*17.,b.y*19.))*.008;}`;
const waterMat = new THREE.ShaderMaterial({
  transparent: true,
  fog: false,
  uniforms: {
    lvA: U.A,
    lvB: U.B,
    lvK: U.mixT,
    hT: { value: hT },
    time: U.time,
    storm: U.storm,
    power: { value: 1 },
    sunD: { value: new THREE.Vector3() },
    sunC: { value: new THREE.Color() },
    skyC: { value: new THREE.Color() },
    fogC: { value: S.fog.color },
    fogD: { value: 0 },
  },
  vertexShader:
    WAVE +
    LEVEL +
    `attribute vec4 st;uniform sampler2D hT;varying vec3 vP;varying vec4 vS;varying float vD;void main(){vec2 p=vec2(position.x,-position.z);float l=level(p);float g=texture2D(hT,(p-vec2(${N.x0}.,${N.y0}.))/vec2(${((N.nx - 1) * N.s).toFixed(1)},${((N.ny - 1) * N.s).toFixed(1)})).r;float d=l-g;vD=d;vS=st;vec3 w=vec3(position.x,l+swell(st.xy,max(d,0.)),position.z);vP=w;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
  fragmentShader:
    WAVE +
    LEVEL +
    `uniform sampler2D hT;uniform float storm,fogD;uniform vec3 sunD,sunC,skyC,fogC;varying vec3 vP;varying vec4 vS;varying float vD;
  float ground(vec2 p){return texture2D(hT,(p-vec2(${N.x0}.,${N.y0}.))/vec2(${((N.nx - 1) * N.s).toFixed(1)},${((N.ny - 1) * N.s).toFixed(1)})).r;}
  float all_(vec2 q,float d){return swell(q,d)+chop(q,d)*(.35+.65*smoothstep(.1,.9,d));}
  void main(){vec2 p=vec2(vP.x,-vP.z);float d=level(p)-ground(p);if(d<-.25)discard;float dd=max(d,0.);vec2 q=vS.xy;vec3 v=cameraPosition-vP;float dist=length(v);v/=dist;float e=.035+dist*.0045;
   float far_=smoothstep(8.,60.,dist);e*=1.+far_*1.6;float h=all_(q,dd),hx=(all_(q+vec2(e,0.),dd)-h)/e,hy=(all_(q+vec2(0.,e),dd)-h)/e;vec2 f=vS.zw;vec2 g=f*hx+vec2(-f.y,f.x)*hy;vec3 n=normalize(vec3(-g.x,1.,g.y));
   vec3 calm=normalize(mix(n,vec3(0.,1.,0.),.22));float nv=max(dot(calm,v),.04);float fr=.03+.74*pow(1.-nv,3.2)*mix(1.,.60,smoothstep(20.,120.,dist));vec3 r=reflect(-v,normalize(mix(n,vec3(0.,1.,0.),.3)));r.y=abs(r.y);
   // the canyon walls fill most of the sky, so low reflections show rock and high ones show sky
   float open=smoothstep(.30,1.25,r.y/max(.10,abs(r.z))*.55)*(1.-.15*far_);vec3 rock=mix(vec3(.30,.19,.13),vec3(.13,.115,.11),storm*.7);vec3 env=mix(rock,skyC*vec3(.90,.86,.84),open*mix(.8,.6,far_));
   float silt=.5+.5*fb(vec2((q.x-time*4.8)*.22,q.y*.5))+.35*fb(vec2((q.x-time*5.)*.8,q.y*2.4));vec3 mud=mix(vec3(.42,.170,.108),vec3(.80,.430,.320),smoothstep(.2,.9,silt))*(.50+1.0*smoothstep(-.35,.42,h));
   float lit=.05+.42*n.y+.62*dot(normalize(vec3(-g.x,.6,g.y)),normalize(vec3(sunD.x,.8,sunD.z)));vec3 c=mud*(skyC*1.05+sunC*max(dot(n,sunD),0.))*lit;
   // foam gathers on breaking crests, along the banks and in long streaks
   float lace=gn(vec2((q.x-time*4.9)*1.7,q.y*3.6))*.55+gn(vec2((q.x-time*5.2)*4.9,q.y*8.7+4.))*.30+gn(vec2((q.x-time*5.3)*13.,q.y*21.))*.15;float crest=smoothstep(.16,.46,-hx)*.75+smoothstep(.22,.52,h)*.45;float bank=1.-smoothstep(.06,.55,dd);float streak=smoothstep(.60,.80,gn(vec2((q.x-time*4.8)*.09,q.y*.75)))*.45;
   float fizz=gn(vec2((q.x-time*5.2)*23.,q.y*31.))*.5+gn(vec2((q.x-time*5.2)*51.,q.y*67.))*.5;float foam=smoothstep(.66,.84,lace*.80+(crest*.8+bank*.55+streak)*.40)*mix(1.,smoothstep(.30,.62,fizz),smoothstep(40.,6.,dist))*smoothstep(260.,20.,dist);c=mix(c,vec3(.80,.66,.56)*(skyC*1.05+sunC*.6),foam*.60);
   c=mix(c,env,fr*(1.-foam*.7));c+=sunC*pow(max(dot(r,sunD),0.),90.)*.9*(1.-storm);
   c=mix(c,fogC,1.-exp(-fogD*fogD*dist*dist));gl_FragColor=vec4(c,smoothstep(-.25,.05,d));
   #include <colorspace_fragment>
  }`,
});
{
  const P = new Float32Array(wnx * wny * 3),
    T = new Float32Array(wnx * wny * 4),
    I = [];
  for (let j = 0, k = 0; j < wny; j++)
    for (let i = 0; i < wnx; i++, k++) {
      const x = wx0 + i * ws_,
        y = wy0 + j * ws_;
      P.set([x, 0, -y], 3 * k);
      T.set(along(x, y), 4 * k);
      if (i < wnx - 1 && j < wny - 1) I.push(k, k + 1, k + wnx, k + 1, k + wnx + 1, k + wnx);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("st", new THREE.BufferAttribute(T, 4));
  g.setIndex(I);
  const o = new THREE.Mesh(g, waterMat);
  o.frustumCulled = false;
  o.renderOrder = 2;
  S.add(o);
}
// driftwood, drawn in: branches and logs carried down the wash
const drift = Array.from({ length: 46 }, (_, i) => ({
    s: 330 * rnd(i, 1, 71),
    t: (rnd(i, 2, 71) - 0.5) * 11,
    v: 3.7 + 1.1 * rnd(i, 3, 71),
    r: 6.28 * rnd(i, 4, 71),
    l: 0.5 + 2.6 * rnd(i, 5, 71) ** 3,
    w: 0.025 + 0.1 * rnd(i, 5, 71) ** 3,
  })),
  driftM = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.7, 1, 1, 7, 6).rotateZ(PI / 2),
    new THREE.MeshStandardMaterial({ color: "#6a5140", roughness: 0.8 }),
    drift.length,
  );
{
  const p = driftM.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    p.setY(i, p.getY(i) + 0.9 * sin(x * 5) + 0.5 * sin(x * 11 + 2));
    p.setZ(i, p.getZ(i) + 0.8 * sin(x * 4 + 1));
  }
  driftM.geometry.computeVertexNormals();
}
driftM.frustumCulled = false;
driftM.castShadow = false;
S.add(driftM);
function float_() {
  const T = U.time.value;
  drift.forEach((q, i) => {
    const s = (q.s + T * q.v) % 330,
      k = mid.findIndex((m) => m[2] >= s),
      a = mid[max(1, k)],
      b = mid[max(1, k) - 1],
      u = (s - b[2]) / (a[2] - b[2]),
      dx = a[0] - b[0],
      dy = a[1] - b[1],
      l = hypot(dx, dy),
      x = lerp(b[0], a[0], u) - (dy / l) * q.t,
      y = lerp(b[1], a[1], u) + (dx / l) * q.t,
      L = levelAt(x, y),
      deep = L - hN(x, y) > 0.3;
    const turn = Math.atan2(dy, dx) + 0.5 * sin(T * 0.5 + q.r);
    driftM.setMatrixAt(
      i,
      M.compose(
        V.set(x, deep ? L + 0.04 + 0.12 * sin(T * 1.7 + q.r * 5) : -50, -y),
        qt.setFromEuler(E.set(0, turn, 0.1 * sin(T * 1.3 + q.r))),
        Z.set(q.l, q.w, q.w),
      ),
    );
  });
  driftM.instanceMatrix.needsUpdate = true;
}

let rainG;
const RN = 22000,
  rainM = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { time: U.time, much: { value: 0 }, px: { value: 1 }, tone: { value: new THREE.Color() } },
    vertexShader:
      "attribute vec3 at;attribute float k;uniform float time,much;varying float a,u;void main(){float z=pow(fract(at.x*37.7+at.y*11.3),.7)*34.+2.,B=z*2.2;vec3 p=at;p.y-=time*(9.5/B)*(.85+.3*fract(k*91.));p.x+=time*.9/B;p=(fract(p-cameraPosition/B)-.5)*B;vec4 m=viewMatrix*vec4(p+cameraPosition,1.),n=viewMatrix*vec4(p+cameraPosition+vec3(.045,-.62,.0),1.);float d=-m.z;vec2 dir=normalize(n.xy/-n.z-m.xy/-m.z+1e-6);vec2 side=vec2(-dir.y,dir.x)*max(.0007*d,.0014);vec4 q=mix(m,n,position.y);q.xy+=side*position.x;u=position.x;a=smoothstep(.9,2.5,d)*smoothstep(48.,12.,d)*step(k,much)*step(.5,d)*(.35+.65*position.y);gl_Position=projectionMatrix*q;}",
    fragmentShader:
      "uniform vec3 tone;varying float a,u;void main(){gl_FragColor=vec4(tone,a*(1.-abs(u))*.50);\n#include <colorspace_fragment>\n}",
  });
{
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  const a = new Float32Array(RN * 3),
    k = new Float32Array(RN);
  for (let i = 0; i < RN; i++) {
    a.set([Math.random(), Math.random(), Math.random()], 3 * i);
    k[i] = Math.random();
  }
  g.setAttribute("at", new THREE.InstancedBufferAttribute(a, 3));
  g.setAttribute("k", new THREE.InstancedBufferAttribute(k, 1));
  g.instanceCount = RN;
  rainG = g;
  const o = new THREE.Mesh(g, rainM);
  o.frustumCulled = false;
  o.renderOrder = 5;
  S.add(o);
}

const rainAt = (m) => {
  const r = meta.rain;
  for (let i = 0; i < r.length - 1; i++)
    if (m >= r[i][0] && m < r[i + 1][0]) return lerp(r[i][1], r[i + 1][1], (m - r[i][0]) / 2);
  return 0;
};
const dry = (m) => {
  for (let k = 0; k < 90; k++) if (rainAt(m - k) > 1) return "Rain here stopped " + k + " minutes ago";
  return "No rain here yet";
};
let now = +(Q.get("t") || 715),
  playing = false;
const sky_ = await get("storm.json").then((r) => r.json()),
  strikes = sky_.flashes.filter((f) => hypot(f[1], f[2]) < 12);
let bolt = 0,
  boltAt = 0,
  before = now;
function lightning(wall, d) {
  if (now > before && now - before < 1 && wall - boltAt > 2.5)
    for (const f of strikes)
      if (f[0] > before && f[0] <= now) {
        bolt = 0.5 + 0.5 * (1 - hypot(f[1], f[2]) / 12);
        boltAt = wall;
        break;
      }
  before = now;
  bolt *= Math.exp(-d * 6);
  hemi.intensity = calmHemi * (1 + bolt * 0.8);
  skyM.uniforms.bolt.value = bolt;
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
  askedLot = null;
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
  const missing = (v === "storm" && !storm) || (v === "lot" && !lot);
  $("loading").hidden = !missing;
  if (missing) $("loading").textContent = v === "storm" ? "Loading the storm" : "Loading the trailhead";
  try {
    await load_(v);
  } catch (err) {
    console.error(err);
    if (v === "storm") asked = null;
    else askedLot = null;
    if (wanted === v) $("loading").textContent = "This view did not load. Select it again to retry.";
    return;
  }
  if (wanted !== v) return;
  $("loading").hidden = true;
  mode = v;
  ctl.enabled = v === "wash";
  if (lot) lot.ctl.enabled = v === "lot";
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
    if (Q.has("xray")) xb.click();
    if (Q.has("shot")) {
      storm.set(now);
      if (Q.has("flash")) storm.still(now);
    }
  }
  if (v === "lot" && !lot) {
    askedLot ??= makeTrailhead({
      R,
      Q,
      U,
      STACK,
      ROCK,
      ROCKS,
      NOISE,
      stone,
      sheet,
      skyM,
      rainM,
      rainG,
      meta,
      wind,
      AN,
      leaves,
    });
    lot = await askedLot;
    lot.size(innerWidth, innerHeight);
    if (Q.has("spot")) lot.see(Q.get("spot"));
    dbg.lot = lot;
  }
}
const atTrucks = () => {
  const [x, y] = lot.trucks[1],
    f = max(0, lot.depth(x, y)) * 3.281;
  return f < 0.3
    ? "The road is dry"
    : "Water at the parked trucks: about " +
        (f < 1 ? "6 inches" : Math.round(f * 2) / 2 + (f < 1.25 ? " foot" : " feet")) +
        " deep";
};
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
  for (const q of leaves) q.color.setScalar(1 - 0.42 * st);
  U.storm.value = st;
  const thru = sunThrough(m),
    cover = 1 - sm(0.35, 0.8, thru),
    glow = lerp(0.8, 1.08, sm(0.06, 0.35, thru));
  skyM.uniforms.cover.value = cover;
  skyM.uniforms.glow.value = glow;
  const direct = 3.4 * (1 - sm(0.1, 0.6, st)) * lerp(1, 0.1, cover);
  U.wet.value = w;
  const d = sunAt(m),
    c = new THREE.Vector3(20, 30, -165);
  sun.target.position.copy(c);
  sun.position.copy(c).addScaledVector(d, 600);
  sun.intensity = direct;
  calmHemi = lerp(lerp(2.7, 4.7 * glow, cover), 4.9, st);
  hemi.intensity = calmHemi;
  hemi.color.set(0xdfe8f6).lerp(new THREE.Color(0xc3ccd8), st);
  skyM.uniforms.sunD.value.copy(d);
  waterMat.uniforms.sunD.value.copy(d);
  waterMat.uniforms.sunC.value.set(0xfff1dc).multiplyScalar(direct * 0.22);
  waterMat.uniforms.skyC.value
    .set(0xe4ecf6)
    .lerp(new THREE.Color(0xa9b0ba), st)
    .multiplyScalar(lerp(1, 0.8, st));
  if (Math.abs(m - shadeAt) > (direct > 0.5 ? 1 : 12)) {
    R.shadowMap.needsUpdate = true;
    shadeAt = m;
  }
  S.fog.color.set(0xb9c6d6).lerp(new THREE.Color(0x78818b), st);
  S.fog.density = lerp(0.00016, 0.0026, st * sm(2, 20, r));
  waterMat.uniforms.fogD.value = S.fog.density;
  rainM.uniforms.much.value = min(1, rainAt(m) / 22);
  rainM.uniforms.tone.value.set(0xcfd6de);
  lift();
  const h = floor(m / 60);
  const clock = ((h + 11) % 12) + 1 + ":" + String(floor(m % 60)).padStart(2, "0") + (h < 12 ? " a.m." : " p.m.");
  $("clock").textContent = clock;
  $("s").setAttribute("aria-valuetext", clock);
  if (storm) storm.set(m);
  lot?.set(m, {
    direct,
    hemi: calmHemi,
    hemiC: hemi.color,
    sunD: d,
    skyC: waterMat.uniforms.skyC.value,
    fogC: S.fog.color,
    fogD: S.fog.density,
  });
  const mm = rainAt(m);
  $("sub").textContent =
    mode === "storm"
      ? "June 23, 2022, over Capitol Reef. Looking " + storm.facing()
      : mode === "lot"
        ? "Grand Wash trailhead. " + atTrucks()
        : "Grand Wash, Capitol Reef. " +
          (mm > 2
            ? "Rain here: about " + (mm / 25.4).toFixed(1) + " inches an hour"
            : mm > 0.2
              ? "Light rain here"
              : dry(m));
  $("s").value = m;
}
$("s").oninput = (e) => setTime(+e.target.value);
$("play").onclick = (e) => {
  playing = !playing;
  e.target.textContent = playing ? "Pause" : "Play";
};
const size = () => {
  R.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
  storm?.size(innerWidth, innerHeight, R.getPixelRatio());
  lot?.size(innerWidth, innerHeight);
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
  float_();
  if (playing) setTime(now + d * 1.5 > 859 ? 715 : now + d * 1.5);
  if (mode === "storm") {
    storm.flash(now, t / 1000);
    storm.render(d, Q.has("shot"));
    const [x, y, on] = storm.label(innerWidth, innerHeight);
    pin.style.transform = "translate(" + (x + 8).toFixed(1) + "px," + (y - 12).toFixed(1) + "px)";
    pin.style.opacity = on ? 1 : 0;
  } else if (mode === "lot") {
    lightning(t / 1000, d);
    lot.hemi.intensity = lot.sky * (1 + bolt * 0.8);
    lot.draw(d);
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
if (["storm", "lot"].includes(Q.get("view"))) show(Q.get("view"));
