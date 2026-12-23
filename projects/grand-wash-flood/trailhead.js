// The Grand Wash trailhead during the flood: the lot on its bank, the road in the wash with three parked trucks, and Bear
// Canyon pouring off the cliff. Meters: x east, y up, z south, from 481000 E 4235000 N 1600 m. The ground and the plants are USGS lidar,
// the water is the 1 m flood model. Rock color comes from photos by bobistraveling (CC BY 2.0). Cars, ripples, spray and
// the finest ledges are drawn in. Soil, stones, the road and the slope by the camera are in slope.js.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { shrub, bunch, juniper, plantMaterial, portraits, portraitMesh } from "./plants.js";
import { rnd } from "./twigs.js";
import { makeCar } from "./cars.js";
import { DATA as D, buffer, unzip } from "./data.js";
import { DIRT, STAND, boulder, fallenLog, ledge, rockSkin, slab, standGround, strew, tint, wear } from "./slope.js";
const { min, max, hypot, floor, sin, cos, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  lerp = (a, b, t) => a + (b - a) * t;
export async function makeTrailhead(K) {
  const { R, Q, U: U0, STACK, ROCK, NOISE, DIRT_T, sheet, skyM, rainM, rainG, meta, wind, AN } = K,
    G = meta.lot;
  const img = (f) => new THREE.TextureLoader().loadAsync(D + f);
  const [mb, wb, zb, fz, fa, walls, plan, aerial] = await Promise.all([
    unzip("lot_mesh.bin.gz"),
    unzip("lot_water.bin.gz"),
    unzip("lot_z.bin.gz"),
    buffer("lotfar_z.bin").then((b) => new Float32Array(b)),
    buffer("lotfar_ao.bin").then((b) => new Uint8Array(b)),
    img("lot_walls.webp"),
    img("lot_plan.png"),
    img("lotfar.webp"),
  ]);
  const S = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(20, 1, 1, 9000),
    ctl = new OrbitControls(cam, R.domElement);
  ctl.enableDamping = true;
  ctl.maxPolarAngle = 1.75;
  ctl.enabled = false;
  S.fog = new THREE.FogExp2(0xb8bcc4, 0.0002);
  // heights
  const [rx0, rx1, ry0, ry1] = G.plan,
    gx = rx1 - rx0,
    gy = ry1 - ry0,
    H = new Float32Array(gx * gy);
  {
    const a = new Int32Array(zb, 0, gy),
      d = new Int16Array(zb, gy * 4);
    for (let j = 0, k = 0; j < gy; j++) {
      let v = a[j];
      H[j * gx] = v / 100;
      for (let i = 1; i < gx; i++) {
        v += d[k++];
        H[j * gx + i] = v / 100;
      }
    }
  }
  const hAt = (x, y) => {
      const u = cl(x - rx0 - 0.5, 0, gx - 1.001),
        v = cl(ry1 - y - 0.5, 0, gy - 1.001),
        i = u | 0,
        j = v | 0,
        a = u - i,
        b = v - j,
        k = j * gx + i;
      return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + gx] * (1 - a) + H[k + gx + 1] * a) * b;
    },
    slope = (x, y, e = 1) => hypot(hAt(x + e, y) - hAt(x - e, y), hAt(x, y + e) - hAt(x, y - e)) / (2 * e);
  const hT = new THREE.DataTexture(H, gx, gy, THREE.RedFormat, THREE.FloatType);
  hT.minFilter = hT.magFilter = THREE.LinearFilter;
  hT.needsUpdate = true;
  const PLACE = "vec2 uvG(vec2 p){return vec2((p.x-(" + rx0 + ".))/" + gx + ".,(" + ry1 + ".-p.y)/" + gy + ".);}\n";
  // water frames: level, and the current east and north
  const W = G.water,
    wn = W.nx * W.ny,
    wd = new Uint8Array(wb, 0, wn * 3 * W.n),
    bed = new Float32Array(wb.slice(wn * 3 * W.n, wn * 3 * W.n + wn * 4)),
    near = new Uint8Array(wb, wn * 3 * W.n + wn * 4, wn);
  for (let i = wn * 3; i < wd.length; i++) wd[i] = (wd[i] + wd[i - wn * 3]) & 255;
  const wt = () => {
      const t = new THREE.DataTexture(new Float32Array(wn * 4), W.nx, W.ny, THREE.RGBAFormat, THREE.FloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      return t;
    },
    tA = wt(),
    tB = wt();
  let shown = -1;
  const fill = (t, f) => {
    const d = t.image.data,
      o = f * wn * 3;
    for (let i = 0; i < wn; i++) {
      d[4 * i] = bed[i] - 1 + wd[o + i] / 50;
      d[4 * i + 1] = (wd[o + wn + i] - 128) / 16;
      d[4 * i + 2] = (wd[o + 2 * wn + i] - 128) / 16;
      d[4 * i + 3] = near[i];
    }
    t.needsUpdate = true;
  };
  const U = {
    time: U0.time,
    wet: U0.wet,
    storm: U0.storm,
    A: { value: tA },
    B: { value: tB },
    k: { value: 0 },
    hT: { value: hT },
    fall: { value: 0 },
    tele: { value: 1 },
    skyC: { value: new THREE.Color() },
    sunC: { value: new THREE.Color() },
    sunD: { value: new THREE.Vector3(0, 1, 0) },
    fogC: { value: S.fog.color },
    fogD: { value: 0 },
  };
  const LEVEL =
    PLACE +
    "uniform sampler2D wA,wB,hT;uniform float wK;vec4 flow(vec2 p){vec2 u=vec2((p.x-(" +
    W.x0 +
    ".))/" +
    W.nx +
    ".,(" +
    W.y1 +
    ".-p.y)/" +
    W.ny +
    ".);if(min(min(u.x,u.y),min(1.-u.x,1.-u.y))<.002)return vec4(-99.,0.,0.,0.);return mix(texture2D(wA,u),texture2D(wB,u),wK);}float ground(vec2 p){return texture2D(hT,uvG(p)).r;}\n";
  const lv = { wA: U.A, wB: U.B, wK: U.k, hT: U.hT };
  // rock walls: five pieces in one stack
  const RW = (() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 2560;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.translate(0, 2560);
    x.scale(1, -1);
    x.drawImage(walls.image, 0, 0);
    const a = x.getImageData(0, 0, 1024, 2560).data,
      d = new Uint8Array(a.length),
      n = 1024 * 512 * 4;
    for (let i = 0; i < 5; i++) d.set(a.subarray((4 - i) * n, (5 - i) * n), i * n);
    const t = new THREE.DataArrayTexture(d, 1024, 512, 5);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = AN;
    t.needsUpdate = true;
    return { value: t };
  })();
  aerial.colorSpace = THREE.SRGBColorSpace;
  for (const t of [aerial, plan]) t.anisotropy = AN;
  const UNDER = { value: null },
    F = G.far,
    GROUND =
      NOISE +
      LEVEL +
      ROCK +
      DIRT +
      `uniform highp sampler2DArray rw;uniform sampler2D plan,under;uniform float uWet,tele;varying vec3 vW,vNo;varying float vAo;float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
    // g holds the screen steps of u, so a piece of rock that adds nothing here can be skipped
    vec3 wl(float i,vec2 u,vec4 g){u+=(vec2(gn(u*2.7+i*3.),gn(u*3.1+9.+i))-.5)*vec2(.07,.03);float k=smoothstep(.40,.60,gn(u*2.3+i*7.)*.75+gn(u*9.+i)*.25);vec2 s=vec2(.79,.87);vec3 c=vec3(0.);if(k<.99)c+=(1.-k)*textureGrad(rw,vec3(u,i),g.xy,g.zw).rgb;if(k>.01)c+=k*textureGrad(rw,vec3(u*s+vec2(.41,.27),i),g.xy*s,g.zw*s).rgb;return c;}
    // a cliff face: a along the wall, z up, b into it
    vec3 face(float a,float z,float b,vec4 g){float w=gn(vec2(a*.017,b*.017+3.))*9.+gn(vec2(a*.06,z*.05))*1.6;vec2 p=vec2(a+gn(vec2(z*.05,1.))*2.,z+w);
      float n1=gn(vec2(a*.021+5.,z*.034)),n2=gn(vec2(a*.05+1.,z*.018+8.)),ks=smoothstep(.46,.66,n2)*.85,kd=smoothstep(.55,.72,n1)*.75,kp=smoothstep(.66,.80,gn(vec2(a*.03+17.,z*.06)))*.7,hi=smoothstep(88.,104.,z+w*.6),kl=hi*.9+.55*smoothstep(.60,.74,gn(vec2(a*.012+2.,z*.055+b*.01)))*(1.-hi),top=smoothstep(150.,205.,z)*.8;
      vec3 c=wl(3.,p/vec2(56.,20.),g/vec4(56.,20.,56.,20.));if(ks>.01)c=mix(c,wl(0.,p/vec2(12.,-7.),g/vec4(12.,-7.,12.,-7.))*1.06,ks);if(kd>.01)c=mix(c,wl(2.,p/vec2(21.,14.),g/vec4(21.,14.,21.,14.)),kd);if(kp>.01)c=mix(c,wl(4.,p/vec2(12.,13.),g/vec4(12.,13.,12.,13.)),kp);
      if(max(kl,top)>.01){vec3 led=wl(1.,p/vec2(41.,20.)+.3,g/vec4(41.,20.,41.,20.));c=mix(c,led,kl);c=mix(c,led*vec3(1.16,1.14,1.08)+.02,top);}return c;}
    vec3 bend=vec3(0.);float pud=0.;
`;
  // stand: the finer sheet by the camera, which the distant ground leaves room for
  const skin = (far, stand = false) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, lv, {
        stack: STACK,
        dirtT: DIRT_T,
        rw: RW,
        plan: { value: plan },
        under: UNDER,
        aerial: { value: aerial },
        uWet: U.wet,
        tele: U.tele,
      });
      s.vertexShader =
        "attribute float ao;varying float vAo;varying vec3 vW,vNo;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvAo=ao;vW=vec3(position.x,-position.z,position.y);vNo=vec3(normal.x,-normal.z,normal.y);",
        );
      s.fragmentShader =
        GROUND +
        "uniform sampler2D aerial;\n" +
        s.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
      vec3 nn=normalize(vNo);float dist=length(vViewPosition);vec2 gp=vW.xy;${far ? `if(gp.x>${rx0 + 3}.&&gp.x<${rx1 - 3}.&&gp.y>${ry0 + 3}.&&gp.y<${ry1 - 3}.)discard;` : ""}${far && !stand ? `if(gp.x>${STAND.x0}.&&gp.x<${STAND.x1}.&&gp.y>${STAND.y0}.&&gp.y<${STAND.y1}.)discard;` : ""}
      vec3 aw=pow(abs(nn),vec3(4.));aw/=aw.x+aw.y+aw.z;vec2 pw=pow(abs(nn.yx)+.001,vec2(6.));pw/=pw.x+pw.y;vec3 wx=dFdx(vW),wy=dFdy(vW),wall=vec3(0.);if(nn.z<.93){if(pw.x>.02)wall+=face(vW.x,vW.z,vW.y,vec4(wx.xz,wy.xz))*pw.x;if(pw.y>.02)wall+=face(vW.y+31.,vW.z,vW.x,vec4(wx.yz,wy.yz))*pw.y;}
      vec3 fine=tri(0.,vW/3.1,aw),fine2=tri(2.,vW/.83,aw);wall*=mix(1.,lum(fine)/.115,.38)*mix(1.,lum(fine2)/.38,.35*smoothstep(80.,10.,dist));
      float steep=1.-smoothstep(.52,.76,nn.z+.12*(gn(gp*.7)-.5));
      vec4 pl=${far ? "vec4(0.,1.,0.,0.)" : "texture2D(plan,vec2((gp.x-(" + rx0 + ".))/" + gx + ".,1.-(" + ry1 + ".-gp.y)/" + gy + ".))"};float up=pl.g*8.,path=pl.b;
${stand ? "steep=0.;" : far ? `vec3 aer=texture2D(aerial,vec2((gp.x-(${F.x0}.))/${F.nx * F.s}.,1.-(${F.y1}.-gp.y)/${F.ny * F.s}.)).rgb*vec3(1.10,.90,.77)*1.15;wall=mix(wall,aer*1.09,.35);steep=1.-smoothstep(.62,.88,nn.z);` : ""}
      vec4 gg=vec4(wx.xy,wy.xy),un=${far ? "vec4(0.)" : "texture2D(under,vec2((gp.x-(" + rx0 + ".))/" + gx + ".,1.-(" + ry1 + ".-gp.y)/" + gy + ".))"};vec2 f2=vec2(0.);vec3 flo=vec3(0.);
      if(steep<.99){float grow=smoothstep(.5,1.6,up)*(1.-path)*(1.-smoothstep(.45,.8,1.-nn.z));vec2 fa,fb;
        flo=slopeSoil(vW,nn,un.b,1.,gg,f2);flo=mix(flo,flo*vec3(.80,.90,.86),grow*.45*smoothstep(.45,.75,gn(gp*.07+3.)));
        float low=(1.-smoothstep(.25,1.1,up+.5*(gn(gp*.21)-.5)));if(low>.01){float co=smoothstep(.35,.75,gn(gp*.10+5.)*.6+gn(gp*.37)*.4);flo=mix(flo,washBed(gp,co,smoothstep(.55,.35,co)*smoothstep(.5,.6,gn(gp*.16+20.)),gg,fa)*vec3(.97,.84,.76),low);f2=mix(f2,fa,low);}
        // the road and the parking area: their edges are kicked out into the soil, not drawn with a line
        float worn_=pl.r+.42*(gn(gp*.33+1.)-.5)+.34*(gn(gp*1.7)-.5),road=smoothstep(.44,.60,worn_);road=max(road,smoothstep(.30,.75,path)*.75);
        if(road>.01){vec3 rd=graded(gp,un.g,un.b*step(.35,pl.r),1.-smoothstep(.55,.85,worn_),uWet,gg,fb,pud);flo=mix(flo,rd,road);f2=mix(f2,fb,road);pud*=road;}
        ${far && !stand ? `float away=smoothstep(60.,260.,dist);flo=mix(flo,aer*mix(1.,lum(flo)/.24,.6),away*.85);flo=mix(flo,vec3(.13,.135,.07),smoothstep(.60,.68,gn(gp*.17)*.55+gn(gp*.43)*.45)*.7*smoothstep(260.,420.,dist));` : ""}}
      vec3 col=mix(flo,wall,steep);float over=vW.z-flow(gp).x-.3*gn(gp*1.3)-.12;float damp=max(uWet*mix(.7,1.,smoothstep(.2,.9,nn.z)),1.-smoothstep(0.,.4,over));col*=mix(vec3(1.),mix(vec3(.72,.64,.61),vec3(.80,.76,.75),steep),damp);if(pud>.01){float fr=pow(1.-abs(dot(normalize(vViewPosition),normalize(mat3(viewMatrix)*vec3(0.,1.,0.)))),3.);col=mix(col,mix(vec3(.42,.255,.190),vec3(.52,.50,.50),.10+.70*fr),pud);}col*=1.-.62*un.r*(1.-steep);diffuseColor.rgb=col;
      {vec3 rn=tri(1.,vW/3.1,aw)*2.-1.,w2=tri(3.,vW/.83,aw)*2.-1.;float nk=smoothstep(200.,15.,dist);vec2 r2=(rn.xy*.8+w2.xy*.5*nk)*steep;f2*=(1.-steep)*1.15;vec3 e1=normalize(vec3(nn.y,-nn.x,.0001)),e2=cross(nn,e1);bend=e1*r2.x+e2*r2.y+vec3(f2,0.);}`,
          )
          .replace(
            "#include <normal_fragment_maps>",
            "normal=normalize(normal+mat3(viewMatrix)*vec3(bend.x,bend.z,-bend.y));",
          )
          .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(mix(.96,.50,damp),.12,pud);")
          .replace(
            "#include <aomap_fragment>",
            "{float o=clamp(pow(vAo*1.15,1.2),0.,1.);reflectedLight.indirectDiffuse*=o;reflectedLight.indirectSpecular*=o;reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.,.66,.48)*.26*(1.-o)*(1.-uWet*.3);}",
          );
    };
    m.customProgramCacheKey = () => "lot" + far + stand;
    return m;
  };
  {
    const n = G.mesh.nv,
      nf = G.mesh.nf,
      q = new Uint16Array(mb, 0, n * 3),
      nr = new Int8Array(mb, n * 6, n * 3),
      a = new Uint8Array(mb, n * 9, n),
      o0 = Math.ceil((n * 10) / 4) * 4,
      dl = new Int32Array(mb, o0, nf * 3),
      I = new Uint32Array(nf * 3),
      P = new Float32Array(n * 3),
      N = new Int8Array(n * 3),
      b = G.mesh.box;
    for (let i = 0, v = 0; i < I.length; i++) I[i] = v += dl[i];
    for (let i = 0; i < n; i++) {
      P[3 * i] = b[0] + (q[i] / 65535) * (b[1] - b[0]);
      P[3 * i + 1] = b[4] + (q[2 * n + i] / 65535) * (b[5] - b[4]);
      P[3 * i + 2] = -(b[2] + (q[n + i] / 65535) * (b[3] - b[2]));
      N[3 * i] = nr[i];
      N[3 * i + 1] = nr[2 * n + i];
      N[3 * i + 2] = -nr[n + i];
    }
    const pa = new THREE.BufferAttribute(P, 3),
      na = new THREE.BufferAttribute(N, 3, true),
      aa = new THREE.BufferAttribute(a, 1, true),
      mat = skin(false),
      v = new THREE.Vector3(),
      first = new THREE.MeshBasicMaterial({
        colorWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }); // depth alone first, so rock behind rock is never shaded
    for (const [s0, c] of G.mesh.parts) {
      const g = new THREE.BufferGeometry(),
        ix = I.subarray(s0 * 3, (s0 + c) * 3),
        box = new THREE.Box3();
      g.setAttribute("position", pa);
      g.setAttribute("normal", na);
      g.setAttribute("ao", aa);
      g.setIndex(new THREE.BufferAttribute(ix, 1));
      for (let i = 0; i < ix.length; i += 3) box.expandByPoint(v.fromArray(P, 3 * ix[i]));
      box.expandByScalar(4);
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const o = new THREE.Mesh(g, mat);
      o.castShadow = o.receiveShadow = true;
      S.add(o);
      const p = new THREE.Mesh(g, first);
      p.renderOrder = -1;
      S.add(p);
    }
  }
  {
    const { nx, ny, s } = F,
      P = new Float32Array(nx * ny * 3),
      I = [],
      a = new THREE.BufferAttribute(fa, 1, true);
    for (let j = 0, k = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, k++) {
        const x = F.x0 + i * s,
          y = F.y1 - j * s,
          inn = x > rx0 + 4 && x < rx1 - 4 && y > ry0 + 4 && y < ry1 - 4;
        P[3 * k] = x;
        P[3 * k + 1] = fz[k] - (inn ? 2 : 0);
        P[3 * k + 2] = -y;
        if (i < nx - 1 && j < ny - 1 && !(x > rx0 + 12 && x < rx1 - 20 && y > ry0 + 20 && y < ry1 - 12))
          I.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("ao", a);
    g.setIndex(I);
    g.computeVertexNormals();
    const o = new THREE.Mesh(g, skin(true));
    o.receiveShadow = true;
    o.frustumCulled = false;
    S.add(o);
  }
  const stand = standGround(F, fz, fa);
  {
    const m = skin(true, true);
    for (const g of stand.parts) {
      const o = new THREE.Mesh(g, m);
      o.receiveShadow = true;
      S.add(o);
      stand.meshes.push(o);
    }
  }
  // light
  const sun = new THREE.DirectionalLight(0xfff1dc, 3),
    hemi = new THREE.HemisphereLight(0xdfe6f2, 0xa98a74, 2);
  const fill_ = new THREE.DirectionalLight(0xe8eef6, 1);
  fill_.position.set(-60, 110, 80);
  S.add(sun, sun.target, hemi, fill_);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.6;
  {
    const c = sun.shadow.camera;
    c.left = c.bottom = -260;
    c.right = c.top = 260;
    c.near = 10;
    c.far = 1600;
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 32), skyM);
  dome.frustumCulled = false;
  S.add(dome);
  // places to stand. The first two are where the video was filmed from, solved from its angles (pipeline/find_camera.py).
  // x, y, height above the ground (or above 1600 m when over 30), look at x, y, z, field of view
  const SEE = {
      lot: [-344, 114, 194, 105, 124, 64, 15],
      trucks: [-344, 114, 194, 37, 160, 64, 6.5],
      fall: [156, 132, 1.9, 240, 105, 58, 31],
    },
    // the wide end of the same video: the ground at the camera's feet, with the far cliffs above
    WIDE = [...STAND.at, stand.height(...STAND.at) + 1.75, 37, 142, 98, 46],
    eyes = Object.values(SEE).map((v) => [v[0], v[1], v[6] / 40]),
    reach = (x, y) => min(...eyes.map((e) => hypot(x - e[0], y - e[1]) * e[2]));
  // instances, in cells so what is out of view is not drawn
  const M = new THREE.Matrix4(),
    qt = new THREE.Quaternion(),
    E = new THREE.Euler(),
    V = new THREE.Vector3(),
    Z = new THREE.Vector3();
  const scatter = (forms, mat, list, cast, size = 60) => {
    const made = [];
    const cells = new Map();
    list.forEach((v, i) => {
      const k = [i % forms.length, floor(v.x / size), floor(v.y / size)].join();
      (cells.get(k) || cells.set(k, []).get(k)).push(v);
    });
    cells.forEach((l, key) => {
      const o = new THREE.InstancedMesh(forms[+key.split(",")[0]], mat, l.length);
      l.forEach((v, i) => {
        o.setMatrixAt(
          i,
          M.compose(
            V.set(v.x, v.h ?? hAt(v.x, v.y) - (v.dip || 0), -v.y),
            v.q || qt.setFromEuler(E.set(v.tx || 0, v.r, v.tz || 0)),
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
      made.push(o);
    });
    return made;
  };
  const tone = (i, k, a, b) =>
    new THREE.Color(a).lerp(new THREE.Color(b), rnd(i, k, 41)).multiplyScalar(0.8 + 0.3 * rnd(i, k + 1, 41));
  const low = [];
  {
    const leaf = plantMaterial(sheet, { near: "1.2, 2.4", sway: 0.1, wind }),
      tree = plantMaterial(sheet, { bark: 1, sway: 0.02, wind }),
      blade = plantMaterial(sheet, { near: "0.5, 1.3", sway: 0.4, wind });
    K.leaves.push(leaf, tree, blade);
    const j = [[], [], []],
      b = [[], [], []],
      g = [[], []];
    G.plants.forEach(([x, y, h], i) => {
      const d = reach(x, y);
      if (
        hypot(x - 249, y - 90) < 9 ||
        hypot(x - 251, y - 107) < 8 ||
        (hypot(x - 246, y - 120) < 7 && h > 1) ||
        d < 1.2 ||
        (h < 1 && d > 175) ||
        (h < 1.6 && d > 260)
      )
        return;
      const r = 6.28 * rnd(i, 4, 51);
      if (h > 1.7)
        j[d < 6 ? 0 : d < 15 ? 1 : 2].push({
          x,
          y,
          r,
          s: h * 1.15,
          sy: h * 1.05,
          dip: 0.1,
          c: tone(i, 5, "#b3b596", "#e2dcbc"),
        });
      else
        b[d < 9 ? 0 : d < 15 ? 1 : 2].push({
          x,
          y,
          r,
          s: h * 1.7 + 0.3,
          sy: h * 1.5 + 0.2,
          dip: 0.03,
          c: tone(i, 8, "#b7b795", "#e6dcbc"),
        });
    });
    for (let k = 0; k < 60000; k++) {
      const e = eyes[2],
        rr = 2 + 75 * rnd(k, 1, 61) ** 1.4,
        th = 6.2832 * rnd(k, 2, 61),
        x = e[0] + sin(th) * rr,
        y = e[1] + cos(th) * rr;
      if (slope(x, y) > 0.7 || worn(x, y) > 0.1 || rnd(k, 6, 61) > 0.3) continue;
      const v = rnd(k, 3, 61);
      g[rr < 9 ? 0 : 1].push({
        x,
        y,
        r: 6.28 * rnd(k, 4, 61),
        s: 0.5 + 0.7 * v,
        sy: 0.4 + 0.7 * v,
        c: tone(k, 5, "#cfd0a0", "#fff0d4"),
      });
    }
    scatter([juniper(0, 1)], tree, j[0], true);
    scatter([juniper(1, 1), juniper(1, 2)], tree, j[1], true);
    {
      const pic = (forms, bark, list) => {
        let half = 0,
          top = 0;
        for (const f of forms) {
          const p = f.attributes.position;
          for (let i = 0; i < p.count; i++) {
            half = max(half, hypot(p.getX(i), p.getZ(i)));
            top = max(top, p.getY(i));
          }
        }
        const o = portraitMesh(
          portraits(R, forms, sheet, { bark, half: half * 1.02, slim: 1 }),
          list.map((v) => ({ ...v, z: -v.y })),
          (x, z) => hAt(x, -z),
          { value: 1 },
        );
        o.receiveShadow = false;
        o.renderOrder = 1;
        S.add(o);
      };
      pic([juniper(0, 1), juniper(0, 2)], 1, j[2]);
      {
        const px_ = plan.image,
          c = document.createElement("canvas");
        c.width = gx;
        c.height = gy;
        const q = c.getContext("2d", { willReadFrequently: true });
        q.drawImage(px_, 0, 0);
        const D_ = q.getImageData(0, 0, gx, gy).data;
        for (let k = 0, m = 0; k < 160000 && m < 52000; k++) {
          const x = -215 + 560 * rnd(k, 1, 71),
            y = -60 + 380 * rnd(k, 2, 71),
            i = 4 * (floor(ry1 - y) * gx + floor(x - rx0)),
            up = D_[i + 1] / 32;
          if (up < 0.9 || D_[i] > 40 || D_[i + 2] > 40 || reach(x, y) < 3) continue;
          const th = 0.5 + 0.28 * sin(x * 0.11 + 2 * sin(y * 0.07)) + 0.28 * sin(y * 0.13 + 2 * sin(x * 0.05));
          if (rnd(k, 3, 71) > th * sm(0.7, 2.2, up) || slope(x, y) > 0.75) continue;
          m++;
          const s = 0.35 + 0.75 * rnd(k, 4, 71) ** 2;
          b[2].push({
            x,
            y,
            r: 6.28 * rnd(k, 5, 71),
            s: s * 1.5,
            sy: s * (0.8 + 0.5 * rnd(k, 6, 71)),
            dip: 0.03,
            c: tone(k, 8, "#c9b98e", "#f2dcb8"),
          });
          low.push([x, y, s]);
        }
      }
      pic([shrub("rabbit", 0, 1), shrub("sage", 0, 2), shrub("sage", 0, 3)], 0, b[2]);
    }
    scatter([shrub("rabbit", 0, 1), shrub("sage", 0, 2)], leaf, b[0], true);
    scatter([shrub("rabbit", 1, 1), shrub("sage", 1, 2), shrub("rabbit", 1, 3)], leaf, b[1], false);
    scatter([bunch(0, 1)], blade, g[0], false);
    scatter([bunch(1, 1), bunch(1, 2)], blade, g[1], false);
  }
  function worn(x, y) {
    const i = (worn.d ??= (() => {
        const c = document.createElement("canvas");
        c.width = gx;
        c.height = gy;
        const q = c.getContext("2d", { willReadFrequently: true });
        q.drawImage(plan.image, 0, 0);
        return q.getImageData(0, 0, gx, gy).data;
      })()),
      k = 4 * (floor(cl(ry1 - y, 0, gy - 1)) * gx + floor(cl(x - rx0, 0, gx - 1)));
    return max(i[k] / 255, i[k + 2] / 255, i[k + 1] < 14 ? 1 : 0);
  }
  function shadeUnder() {
    const n = 3,
      c = document.createElement("canvas");
    c.width = gx * n;
    c.height = gy * n;
    const q = c.getContext("2d");
    q.fillStyle = "#000";
    q.fillRect(0, 0, c.width, c.height);
    const dot = (x, y, r, a) => {
      const X = (x - rx0) * n,
        Y = (ry1 - y) * n,
        g = q.createRadialGradient(X, Y, 0, X, Y, r * n);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(0.55, `rgba(255,255,255,${a * 0.7})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      q.fillStyle = g;
      q.fillRect(X - r * n, Y - r * n, 2 * r * n, 2 * r * n);
    };
    for (const [x, y, h] of G.plants) dot(x, y, h > 1.7 ? h * 0.72 : h * 0.85 + 0.25, h > 1.7 ? 0.72 : 0.5);
    q.fillStyle = "rgba(255,255,255,.34)";
    for (const [x, y, s] of low) {
      q.beginPath();
      q.ellipse((x - rx0) * n, (ry1 - y) * n, s * 0.75 * n, s * 0.75 * n, 0, 0, 7);
      q.fill();
    }
    for (const c of cars)
      for (const k of [-1.7, -0.6, 0.6, 1.7])
        dot(c.position.x + cos(c.rotation.y) * k, -c.position.z + sin(c.rotation.y) * k, 1.9, 0.55);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = AN;
    return t;
  }
  // blocks fallen from the walls
  const loose = { NOISE, LEVEL, ROCK, uniforms: { ...lv, stack: STACK, uWet: U.wet }, over: "vW.z-flow(vW.xy).x" },
    block = rockSkin(loose);
  {
    const big = [],
      small = [];
    for (let k = 0; k < 60000; k++) {
      const x = -190 + 560 * rnd(k, 1, 31),
        y = -150 + 480 * rnd(k, 2, 31),
        sl = slope(x, y, 2);
      if (sl < 0.16 || sl > 1.05 || worn(x, y) > 0.1) continue;
      const gxn = (hAt(x + 2, y) - hAt(x - 2, y)) / 4 / sl,
        gyn = (hAt(x, y + 2) - hAt(x, y - 2)) / 4 / sl,
        wallUp = hAt(x + gxn * 14, y + gyn * 14) - hAt(x, y);
      if (wallUp < 13) continue;
      const u = rnd(k, 3, 31),
        s = 0.5 + 3.4 * u ** 6;
      (s > 1.3 ? big : small).push({
        x,
        y,
        r: 6.28 * rnd(k, 4, 31),
        tx: 0.9 * (rnd(k, 5, 31) - 0.5),
        tz: 0.9 * (rnd(k, 6, 31) - 0.5),
        s,
        dip: s * 0.05,
        c: tint(k, 32, 0.35),
      });
    }
    for (let k = 0; k < 5000; k++) {
      const e = eyes[2],
        rr = 2 + 60 * rnd(k, 1, 33) ** 1.5,
        th = 6.2832 * rnd(k, 2, 33),
        x = e[0] + sin(th) * rr,
        y = e[1] + cos(th) * rr;
      if (slope(x, y) > 0.9 || rnd(k, 9, 33) > 0.5) continue;
      const s = 0.07 + 0.2 * rnd(k, 3, 33) ** 3;
      small.push({ x, y, r: 6.28 * rnd(k, 4, 33), s, dip: s * 0.03, c: tint(k, 34, 0.4) });
    }
    // the apron of fallen blocks under the wall behind the trucks, seen in the video. Large ones first, and each is drawn in
    for (let k = 0; k < 620; k++) {
      const a = 44 * (rnd(k, 1, 35) - 0.5),
        b = 7.5 + 25 * rnd(k, 2, 35),
        x = 38 + 0.72 * a + 0.7 * b,
        y = 160 - 0.7 * a + 0.72 * b;
      if (slope(x, y, 2) > 1.5) continue;
      const s = k < 24 ? 3.6 + 3.8 * rnd(k, 3, 35) ** 1.6 : 0.5 + 2.9 * rnd(k, 3, 35) ** 2.6;
      if (b < 7 + s * 0.6) continue;
      (s > 1.1 ? big : small).push({
        x,
        y,
        r: 6.28 * rnd(k, 4, 35),
        tx: 1.1 * (rnd(k, 5, 35) - 0.5),
        tz: 1.1 * (rnd(k, 6, 35) - 0.5),
        s,
        dip: s * 0.02,
        c: tint(k, 36, 0.62),
      });
    }
    scatter(
      [1, 2, 5, 6].map((i) => boulder(i, 2)),
      block,
      big.filter((v) => v.s > 2.6),
      true,
      120,
    );
    scatter(
      [3, 4, 7].map((i) => boulder(i, 1)),
      block,
      big.filter((v) => v.s <= 2.6),
      true,
      90,
    );
    scatter(
      [7, 9, 11].map((i) => boulder(i, 0)),
      block,
      small,
      false,
      90,
    );
    const at = strew(stand, hAt);
    for (const [list, mat, near_, far_ = near_] of [
      [at.ledge, block, [1, 2, 3].map((i) => ledge(i, 2)), [1, 2, 3].map((i) => ledge(i, 1))],
      [at.slab, block, [1, 3, 6].map((i) => slab(i, 0.12 + 0.03 * i))],
      [at.chip, block, [11, 13].map((i) => slab(i, 0.24))],
      [at.log, rockSkin({ ...loose, wood: 1 }), [fallenLog(1)]],
    ]) {
      const by = (d) => list.filter((v) => (hypot(v.x - STAND.at[0], v.y - STAND.at[1]) < 28 ? 0 : stand.inside(v.x, v.y) ? 1 : 2) === d);
      stand.meshes.push(...scatter(near_, mat, by(0), false, 30), ...scatter(far_, mat, by(1), false, 40));
      scatter(far_, mat, by(2), false, 90);
    }
  }
  // cars: the trucks stood on the road in the wash, the rest up in the lot. The stretch of road is the one with the video's wall and boulder slope behind it (pipeline/find_trucks.py); which cars, and the exact spots, are by eye.
  const env = (() => {
    const s = new THREE.Scene();
    s.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(10, 24, 16),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          vertexShader:
            "varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
          fragmentShader:
            "varying vec3 v;void main(){vec3 c=mix(vec3(.30,.17,.12),vec3(.36,.19,.13),smoothstep(-.3,.1,v.y));c=mix(c,vec3(.95,.98,1.02),smoothstep(.34,.48,v.y+.06*sin(atan(v.z,v.x)*5.)));gl_FragColor=vec4(c,1.);}",
        }),
      ),
    );
    const p = new THREE.PMREMGenerator(R),
      t = p.fromScene(s, 0.02).texture;
    p.dispose();
    return t;
  })();
  const cars = [];
  const park = (kind, color, x, y, deg) => {
    const c = makeCar(kind, color, env),
      a = (deg * PI) / 180,
      f = (dx, dy) => hAt(x + dx, y + dy),
      l = 1.6,
      w = 0.8,
      fx = cos(a),
      fy = sin(a),
      pitch = Math.atan2(f(fx * l, fy * l) - f(-fx * l, -fy * l), 2 * l),
      roll = Math.atan2(f(-fy * w, fx * w) - f(fy * w, -fx * w), 2 * w),
      h = (f(fx * l, fy * l) + f(-fx * l, -fy * l)) / 2;
    c.position.set(x, h - 0.03, -y);
    c.rotation.set(0, a, 0, "YXZ");
    c.rotateZ(pitch);
    c.rotateX(-roll);
    S.add(c);
    cars.push(c);
  };
  const T = G.trucks;
  park("pickup", "#a8a5a0", T[0][0], T[0][1], T[0][2]);
  park("pickup", "#aaa7a2", T[1][0], T[1][1], T[1][2]);
  park("suv", "#a6a39e", T[2][0], T[2][1], T[2][2]);
  [
    ["pickup", "#a5a29d", 104, 95.5, 97],
    ["car", "#8f979d", 108, 94.6, 94],
    ["suv", "#4f7690", 112.4, 93.8, 96],
    ["car", "#3a434b", 116, 93.2, 92],
    ["suv", "#23282c", 124.5, 97, 118],
    ["van", "#a7a5a1", 98.5, 109.5, -64],
    ["car", "#6f221b", 103.4, 112, -70],
    ["pickup", "#a6a39e", 113, 110.6, -84],
  ].forEach((c) => park(...c));
  UNDER.value = wear(shadeUnder(), { gx, gy, rx0, ry1, H, worn: (worn(0, 0), worn.d), cars });
  // the flood
  const WAVE = `uniform float time;vec2 g2(vec2 p){float a=gh(p)*6.2831853;return vec2(cos(a),sin(a));}float pn(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(dot(g2(i),f),dot(g2(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(g2(i+vec2(0,1)),f-vec2(0,1)),dot(g2(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y);}
    float ridge(vec2 p){float n=pn(p);return .30-sqrt(n*n+.012);}
    float bumps(vec2 q,vec2 d){vec2 s=vec2(dot(q,d),dot(q,vec2(-d.y,d.x)));return pn(q*.16)*.45+pn(q*.33)*.55+ridge(q*.72+4.)*.42+ridge(q*1.7+vec2(3.,8.))*.22+pn(q*3.9)*.10+pn(q*8.5)*.045;}
    // the pattern rides the current: two copies, each fading out before it stretches too far
    const vec2 TK[3]=vec2[3](vec2(${G.trucks[0][0].toFixed(1)},${G.trucks[0][1].toFixed(1)}),vec2(${G.trucks[1][0].toFixed(1)},${G.trucks[1][1].toFixed(1)}),vec2(${G.trucks[2][0].toFixed(1)},${G.trucks[2][1].toFixed(1)}));float ride(vec2 p,vec2 v,float amp){float T=2.4,a=fract(time/T),b=fract(time/T+.5);vec2 d=normalize(v+1e-4);return amp*mix(bumps(p-v*(a-.5)*T,d),bumps(p-v*(b-.5)*T+37.,d),abs(a*2.-1.));}
    float lace(vec2 p,vec2 v){float T=2.4,a=fract(time/T),b=fract(time/T+.5),s=0.;vec2 d=normalize(v+1e-4);for(int i=-2;i<=2;i++){vec2 o=d*float(i)*.55;vec2 x=p+o-v*(a-.5)*T,y=p+o-v*(b-.5)*T+37.;s+=mix(gn(x*.55)*.35+gn(x*1.5)*.4+gn(x*4.3)*.25,gn(y*.55)*.35+gn(y*1.5)*.4+gn(y*4.3)*.25,abs(a*2.-1.));}return s/5.;}\n`;
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    fog: false,
    uniforms: {
      ...lv,
      time: U.time,
      storm: U.storm,
      sunD: U.sunD,
      sunC: U.sunC,
      skyC: U.skyC,
      fogC: U.fogC,
      fogD: U.fogD,
      tele: U.tele,
      fallNow: U.fall,
    },
    vertexShader:
      NOISE +
      LEVEL +
      WAVE +
      "varying vec3 vP;void main(){vec2 p=vec2(position.x,-position.z);vec4 f=flow(p);float d=max(f.x-ground(p),0.),sp=length(f.yz);vP=vec3(position.x,f.x+ride(p,f.yz,.42*smoothstep(.1,.9,d)*smoothstep(.3,3.5,sp)),position.z);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}",
    fragmentShader:
      NOISE +
      LEVEL +
      WAVE +
      `uniform float storm,fogD,tele,fallNow;uniform vec3 sunD,sunC,skyC,fogC;varying vec3 vP;void main(){vec2 p=vec2(vP.x,-vP.z);vec4 f=flow(p);float d=f.x-ground(p);if(d<-.06||f.w<.3)discard;float dd=max(d,0.),sp=length(f.yz),amp=.42*smoothstep(.05,.7,dd)*smoothstep(.2,3.2,sp)+.03;vec3 v=cameraPosition-vP;float dist=length(v);v/=dist;float e=.05+dist*.0011*min(1.,1./tele*1.6);
      float h=ride(p,f.yz,amp),hx=(ride(p+vec2(e,0.),f.yz,amp)-h)/e,hy=(ride(p+vec2(0.,e),f.yz,amp)-h)/e;vec3 n=normalize(vec3(-hx*1.7,1.,hy*1.7));vec2 dir=normalize(f.yz+1e-4);
      // salmon mud: the color of the water in the videos
      float silt=gn(p*.22-f.yz*0.)*.5+gn(p*.9)*.5;vec3 mud=mix(vec3(.47,.185,.118),vec3(.84,.46,.345),clamp(silt*.6+h/max(amp,.05)*.55+.15,0.,1.));
      float lit=.10+.30*n.y+.80*dot(n,normalize(vec3(-.55,.80,.40)));vec3 lightC=skyC*1.02+sunC*max(dot(n,sunD),0.);vec3 c=mud*lightC*lit;
      float lc=lace(p,f.yz),slopeDown=-(hx*dir.x+hy*dir.y),fast=smoothstep(1.6,4.6,sp),bank=1.-smoothstep(.03,.30,dd);float foam=smoothstep(.47,.66,lc+.27*fast+.22*bank*smoothstep(.4,2.,sp)+.35*clamp(slopeDown,0.,.6)-.16)*(.30+.70*fast);for(int i=0;i<3;i++){vec2 q=p-TK[i];float l=dot(q,dir),a=abs(dot(q,vec2(-dir.y,dir.x)));float bow=exp(-pow((l+3.0)/.75,2.))*exp(-a*a/2.6),side=smoothstep(-3.2,-2.,l)*exp(-max(l,0.)*.11)*exp(-pow((a-1.15-.16*max(l,0.))/(.38+.07*max(l,0.)),2.)),tail=smoothstep(2.6,3.4,l)*exp(-(l-3.)*.22)*exp(-a*a/1.4);foam=max(foam,(bow+side*.8+tail*.75)*smoothstep(.36,.60,lc+.06*gn(p*6.))*smoothstep(.5,1.8,sp)*1.2);}{vec2 sd=vec2(-dir.y,dir.x);float st=0.,Ts=3.,fa=fract(time/Ts),fb=fract(time/Ts+.5);for(int i=-3;i<=3;i++){vec2 o=p+dir*float(i)*1.5;vec2 xa=o-f.yz*(fa-.5)*Ts,xb=o-f.yz*(fb-.5)*Ts+19.;st+=mix(gn(xa*1.5)*.6+gn(xa*3.7)*.4,gn(xb*1.5)*.6+gn(xb*3.7)*.4,abs(fa*2.-1.));}st/=7.;foam=max(foam,smoothstep(.50,.62,st+.16*(lc-.5))*smoothstep(1.2,3.0,sp)*.70);float be=length((p-vec2(247.,109.))/vec2(11.,17.));foam=max(foam,smoothstep(1.15,.35,be+(lc-.5)*.9)*fallNow);}foam*=smoothstep(.02,.12,dd);c=mix(c,vec3(.92,.73,.62)*lightC*1.04,foam*.78);
      float nv=max(dot(normalize(mix(n,vec3(0.,1.,0.),.3)),v),.03),fr=.025+.62*pow(1.-nv,4.);vec3 r=reflect(-v,n);float open=smoothstep(.15,.75,r.y);c=mix(c,mix(vec3(.34,.20,.15)*skyC,skyC*.95,open),fr*(1.-foam*.8));c+=sunC*pow(max(dot(r,sunD),0.),80.)*.6;
      c=mix(c,fogC,1.-exp(-fogD*fogD*dist*dist));gl_FragColor=vec4(c,smoothstep(-.05,.05,d));\n#include <colorspace_fragment>\n}`,
  });
  {
    const P = [],
      I = [],
      id = new Int32Array(wn).fill(-1);
    for (let j = 0; j < W.ny; j++)
      for (let i = 0; i < W.nx; i++)
        if (near[j * W.nx + i]) {
          id[j * W.nx + i] = P.length / 3;
          P.push(W.x0 + i + 0.5, 0, -(W.y1 - j - 0.5));
        }
    for (let j = 0; j < W.ny - 1; j++)
      for (let i = 0; i < W.nx - 1; i++) {
        const k = j * W.nx + i,
          a = id[k],
          b = id[k + 1],
          c = id[k + W.nx],
          d = id[k + W.nx + 1];
        if (min(a, b, c, d) < 0) continue;
        I.push(a, c, b, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    const o = new THREE.Mesh(g, waterMat);
    o.frustumCulled = false;
    o.renderOrder = 2;
    S.add(o);
  }
  // Bear Canyon coming off the cliff: sheets of water thrown clear of the lip. A pattern set at the lip falls with the water and stretches as it speeds up
  const LIP = [249.2, 94.2, 73.1],
    FOOT = 48.9,
    fallM = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { time: U.time, much: U.fall, skyC: U.skyC, sunC: U.sunC, fogC: U.fogC, fogD: U.fogD },
      vertexShader:
        NOISE +
        `attribute vec3 q;uniform float time,much;varying vec3 vq;varying float vT,vA;varying vec3 vP;void main(){float T=2.22,t=q.y*T,s=time-t,w=(1.3+2.6*sqrt(much))*(1.+.30*q.y);float gust=gn(vec2(s*1.7,q.z*7.))-.5;float v0=(.4+7.2*q.z)*(.55+.5*sqrt(much))+gust*1.2;vec2 out_=vec2(-.10,.995),side=vec2(.995,.10);float lat=q.x*w+(gn(vec2(q.x*2.+q.z*5.,s*1.3))-.5)*1.5*q.y-.6*q.y*q.y;vec2 p=vec2(${LIP[0]},${LIP[1]})+out_*(v0*t)+side*lat;float z=${LIP[2]}+.35*(1.-q.x*q.x)-.5*9.81*t*t*.98-.25*t;vq=q;vT=t;vP=vec3(p.x,z,-p.y);vec4 m=viewMatrix*vec4(vP,1.);gl_Position=projectionMatrix*m;}`,
      fragmentShader:
        NOISE +
        `uniform float time,much,fogD;uniform vec3 skyC,sunC,fogC;varying vec3 vq,vP;varying float vT;void main(){float s=(time-vT);vec2 a=vec2(vq.x*3.4+vq.z*13.,s*2.6);float n=gn(a)*.42+gn(a*vec2(3.1,2.7)+5.)*.33+gn(a*vec2(8.3,5.9)+9.)*.25;float edge=1.-smoothstep(.55,1.,abs(vq.x)+(gn(vec2(s*2.4,vq.x*2.+vq.z*3.))-.5)*.7);float thick=mix(1.25,.70,vq.y)*(.55+.6*min(much,1.2));float al=smoothstep(.30,.56,n*thick+edge*.42-.12)*edge*smoothstep(0.,.015,vq.y)*(1.-smoothstep(.93,1.,vq.y)*.6)*smoothstep(.02,.12,much);
      vec3 c=mix(vec3(.19,.118,.074),vec3(.62,.455,.33),smoothstep(.30,.72,n))*mix(1.,1.18,vq.y)*(skyC*.95+sunC*.5)*(.80+.28*vq.z);float dist=length(cameraPosition-vP);c=mix(c,fogC,1.-exp(-fogD*fogD*dist*dist));gl_FragColor=vec4(c,al*.62);\n#include <colorspace_fragment>\n}`,
    });
  for (let l = 0; l < 9; l++) {
    const nx = 26,
      ny = 44,
      q = [],
      I = [];
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        q.push((i / nx) * 2 - 1, j / ny, l / 8);
        if (i < nx && j < ny) {
          const k = j * (nx + 1) + i;
          I.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("q", new THREE.Float32BufferAttribute(q, 3));
    g.setAttribute("position", new THREE.Float32BufferAttribute(q, 3));
    g.setIndex(I);
    const o = new THREE.Mesh(g, fallM);
    o.frustumCulled = false;
    o.renderOrder = 3 + l * 0.1;
    S.add(o);
  }
  {
    const n = 4200,
      g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.setAttribute(
      "k",
      new THREE.InstancedBufferAttribute(
        Float32Array.from({ length: n * 4 }, (_, i) => rnd(i, 2, 93)),
        4,
      ),
    );
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: fallM.uniforms,
      vertexShader:
        NOISE +
        `attribute vec4 k;uniform float time,much;varying vec2 u;varying float tq,r,tn,k_;varying vec3 vP;void main(){float T=2.22,t=fract(time/T*(.96+.08*k.w)+k.x)*T,q=t/T,x=0.;float id=floor(k.y*44.),jx=fract(k.y*44.)-.5,h1=gh(vec2(id,3.)),h2=gh(vec2(id,8.)),h3=gh(vec2(id,15.));x=(h1*2.-1.);float pulse=gn(vec2((time-t)*1.1+h3*40.,id));float w=(1.3+2.6*sqrt(much))*(1.+.30*q),v0=(.3+7.4*pow(h2,1.25)+(k.z-.5)*(.5+.5*h2))*(.55+.5*sqrt(much))+(pulse-.5)*1.3;vec2 p=vec2(${LIP[0]},${LIP[1]})+vec2(-.10,.995)*(v0*t)+vec2(.995,.10)*(x*w*.9+jx*(.35+1.1*q)-.6*q*q);float z=${LIP[2]}+.25*(1.-x*x)-.5*9.81*t*t*.98-.25*t,sz=(.20+.42*q)*(.5+1.1*k.w*k.w)*min(1.,.4+much);vP=vec3(p.x,z,-p.y);u=position.xy;r=k.y*9.+k.x*5.;tq=q;tn=k.w;k_=h2;tn=mix(k.w,h3,.65)+(pulse-.5)*.5;vec4 e=viewMatrix*vec4(vP,1.);e.xy+=position.xy*vec2(sz,sz*(1.2+.17*9.81*t));gl_Position=projectionMatrix*e;if(k.x*.6+k.w*.4>.25+much)gl_Position=vec4(2.);}`,
      fragmentShader:
        NOISE +
        `uniform float fogD;uniform vec3 skyC,sunC,fogC;varying vec2 u;varying float tq,r,tn,k_;varying vec3 vP;void main(){float d=length(u),n=gn(u*vec2(3.2,1.7)+r*7.)*.6+gn(u*vec2(7.,3.6)+r*3.)*.4,o=smoothstep(.95,.35,d+(n-.5)*1.1)*smoothstep(0.,.03,tq);vec3 c=mix(vec3(.20,.125,.078),vec3(.66,.49,.355),clamp(n*1.0+u.y*.18-u.x*.14+(tn-.5)*.7,0.,1.))*mix(1.,1.15,tq)*(skyC*.95+sunC*.5);float dist=length(cameraPosition-vP);c=mix(c,fogC,1.-exp(-fogD*fogD*dist*dist));gl_FragColor=vec4(c,o*mix(.90,.50,tq)*mix(1.,.6,k_));\n#include <colorspace_fragment>\n}`,
    });
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = 3.95;
    S.add(o);
  }
  const mistM = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: U.time, much: U.fall, skyC: U.skyC, fogC: U.fogC },
    vertexShader: `attribute vec4 k;uniform float time,much;varying vec2 u;varying float a;varying float r;void main(){float L=3.+3.*k.x,t=fract(time/L+k.y),big=(1.6+8.*t)*(.7+.6*k.z);vec3 c=vec3(${LIP[0] - 0.9}+(k.z-.5)*7.-t*(5.+7.*k.w),${FOOT}+.6+t*(2.+5.5*k.x)*(.5+k.w),-(${LIP[1] + 11}+(k.w-.5)*12.+t*4.*(k.x-.3)));u=position.xy;r=k.y*6.28;a=smoothstep(0.,.12,t)*(1.-t)*(1.-t)*min(much,1.1);vec4 m=viewMatrix*vec4(c,1.);m.xy+=position.xy*big;gl_Position=projectionMatrix*m;}`,
    fragmentShader:
      NOISE +
      "uniform vec3 skyC;varying vec2 u;varying float a,r;void main(){float d=length(u),n=gn(u*2.3+r*9.)*.6+gn(u*5.1+r*5.)*.4;float o=a*smoothstep(1.,.15,d+(n-.5)*1.5)*.34;gl_FragColor=vec4(vec3(.60,.545,.525)*skyC,o*.5);\n#include <colorspace_fragment>\n}",
  });
  {
    const n = 170,
      g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.setAttribute(
      "k",
      new THREE.InstancedBufferAttribute(
        Float32Array.from({ length: n * 4 }, (_, i) => rnd(i, 1, 91)),
        4,
      ),
    );
    g.instanceCount = n;
    const o = new THREE.Mesh(g, mistM);
    o.frustumCulled = false;
    o.renderOrder = 4;
    S.add(o);
  }
  const rain2 = rainM.clone();
  rain2.uniforms.time = U.time;
  rain2.uniforms.much = rainM.uniforms.much;
  rain2.uniforms.tone = rainM.uniforms.tone;
  rain2.uniforms.zoom = U.tele;
  {
    let v = rain2.vertexShader;
    for (const [a, b] of [
      ["uniform float time,much;", "uniform float time,much,zoom;"],
      ["B=z*2.2;", "B=z*2.2*zoom;"],
      ["p.y-=time*(9.5/B)", "p.y-=time*(9.5/B)"],
      ["float d=-m.z;", "float d=-m.z/zoom;"],
      ["max(.0007*d,.0014)", "max(.0007*d,.0014)"],
    ]) {
      if (!v.includes(a)) throw new Error(a);
      v = v.replace(a, b);
    }
    rain2.vertexShader = v;
  }
  {
    const o = new THREE.Mesh(rainG, rain2);
    o.frustumCulled = false;
    o.renderOrder = 5;
    S.add(o);
  }
  // moving between places
  let go = null,
    at = "lot";
  const spot = (n) => {
      const v = SEE[n] || WIDE;
      return {
        p: new THREE.Vector3(v[0], v[2] > 30 ? v[2] : hAt(v[0], v[1]) + v[2], -v[1]),
        t: new THREE.Vector3(v[3], v[5], -v[4]),
        f: v[6],
      };
    },
    put = (s) => {
      cam.position.copy(s.p);
      ctl.target.copy(s.t);
      cam.fov = fit(s.f);
      cam.updateProjectionMatrix();
      ctl.update();
    },
    fit = (f) =>
      cam.aspect >= 1.5 ? f : (2 * Math.atan(Math.tan((f * PI) / 360) * min(1.9, 1.5 / cam.aspect)) * 180) / PI;
  put(spot(at));
  if (Q.has("lcam")) {
    const c = Q.get("lcam").split(",").map(Number);
    cam.position.set(c[0], c[2] > 0 && c[2] < 30 ? hAt(c[0], c[1]) + c[2] : c[2], -c[1]);
    ctl.target.set(c[3], c[5], -c[4]);
    cam.fov = c[6] || 40;
    cam.updateProjectionMatrix();
    ctl.update();
  }
  const base = (n) => {
    const w = G.fall;
    let i = 0;
    while (i < w.length - 2 && w[i + 1][0] <= n) i++;
    const k = cl((n - w[i][0]) / (w[i + 1][0] - w[i][0]));
    return [lerp(w[i][1], w[i + 1][1], k), lerp(w[i][2], w[i + 1][2], k)];
  };
  const api = {
    S,
    cam,
    ctl,
    sun,
    hemi,
    see(n) {
      at = n;
      const a = { p: cam.position.clone(), t: ctl.target.clone(), f: cam.fov },
        b = spot(n);
      if (Q.has("shot")) return put(b);
      go = { a, b, k: 0 };
    },
    at: () => at,
    size(w, h) {
      cam.aspect = w / h;
      cam.fov = fit(spot(at).f);
      cam.updateProjectionMatrix();
    },
    set(m, e) {
      const T = W.times;
      let f = 0;
      while (f < T.length - 2 && T[f + 1] <= m) f++;
      if (f !== shown) {
        fill(tA, f);
        fill(tB, f + 1);
        shown = f;
      }
      U.k.value = cl((m - T[f]) / (T[f + 1] - T[f]));
      const [q, b] = base(m);
      U.fall.value = b / 5.5;
      api.flow = q;
      sun.intensity = e.direct;
      hemi.intensity = api.sky = e.hemi * 1.16;
      fill_.intensity = e.hemi * 0.42;
      for (const c of cars) for (const m of c.userData.mats) m.envMapIntensity = e.hemi * 0.17;
      hemi.color.copy(e.hemiC);
      sun.target.position.set(60, 50, -60);
      sun.position.copy(sun.target.position).addScaledVector(e.sunD, 700);
      U.sunD.value.copy(e.sunD);
      U.sunC.value.set(0xfff1dc).multiplyScalar(e.direct * 0.22);
      U.skyC.value.copy(e.skyC).multiplyScalar(1.38);
      S.fog.color.copy(e.fogC);
      S.fog.density = e.fogD * 0.36;
      U.fogD.value = e.fogD * 0.36;
    },
    depth(x, y) {
      const i = floor(x - W.x0),
        j = floor(W.y1 - y),
        k = 4 * (j * W.nx + i),
        f = (t) => t.image.data[k];
      return lerp(f(tA), f(tB), U.k.value) - hAt(x, y);
    },
    trucks: T,
    draw(d) {
      if (go) {
        go.k = min(1, go.k + d / 2.6);
        const k = go.k * go.k * (3 - 2 * go.k);
        cam.position.lerpVectors(go.a.p, go.b.p, k);
        cam.position.y += sin(k * PI) * hypot(go.a.p.x - go.b.p.x, go.a.p.z - go.b.p.z) * 0.1;
        ctl.target.lerpVectors(go.a.t, go.b.t, k);
        cam.fov = lerp(go.a.f, fit(go.b.f), k);
        cam.updateProjectionMatrix();
        if (go.k === 1) go = null;
      }
      ctl.update();
      U.tele.value = Math.tan((20 * PI) / 180) / Math.tan((cam.fov * PI) / 360);
      const near_ = stand.inside(cam.position.x, -cam.position.z),
        lo = (near_ ? stand.height : hAt)(cam.position.x, -cam.position.z) + 1.2;
      if (!go && (near_ || cam.position.x > rx0) && -cam.position.z < ry1 && cam.position.y < lo) cam.position.y = lo;
      stand.show(cam);
      R.render(S, cam);
    },
  };
  return api;
}
