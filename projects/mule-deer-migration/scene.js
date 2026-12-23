// The Paunsaugunt deer migration over real terrain. Units: km; x east, z south, y up (3x).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { closeUp, growParts } from "./close.js";
import { makeHerd, shared } from "./herd.js";
import { SUN } from "./land.js";
import { makeSky } from "./sky.js";
const EX = 3,
  $ = (s) => document.querySelector(s),
  Q = new URLSearchParams(location.search);
const url = (n) => "/projects/mule-deer-migration/data/" + n,
  get = async (n, k) => {
    const r = await fetch(url(n));
    if (!r.ok) throw new Error("The map data did not load.");
    return r[k]();
  };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)),
  ease = (u) => u * u * (3 - 2 * u);
const HAZE = new THREE.Color("#84748a"),
  calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function start(say = () => {}, show = () => {}) {
  say("Loading the map and building the deer");
  const small = innerWidth < 760,
    load = (u) =>
      new THREE.TextureLoader().loadAsync(u).catch(() => {
        throw new Error("The map data did not load.");
      }),
    parts = growParts(load, url),
    [S, CL, PA, MORE, hb, tex, paperT, bandT] = await Promise.all([
      get("scene.json", "json"),
      get("close.json", "json"),
      get("paper.json", "json"),
      get("crossings.json", "json"),
      get("heights.bin", "arrayBuffer"),
      load(url(small ? "ground-lite.webp" : "ground.webp")),
      load(url("paper.webp")),
      load(url("corridors.webp")),
    ]);
  say("Placing the plants");
  await new Promise((r) => setTimeout(r, 30));
  const HV = Float32Array.from(new Uint16Array(hb), (v) => (v / 10000) * EX),
    { gw, gh, step, w: WK, h: HK } = S;
  const surf = (x, z) => {
    // height on the mesh's own two triangles per cell
    const u = clamp((x + WK / 2) / step, 0, gw - 1.001),
      v = clamp((z + HK / 2) / step, 0, gh - 1.001),
      i = u | 0,
      j = v | 0,
      fx = u - i,
      fz = v - j,
      k = j * gw + i;
    const a = HV[k],
      d = HV[k + 1],
      b = HV[k + gw],
      c = HV[k + gw + 1];
    return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
  };

  const R = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: Q.has("still"),
  });
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFShadowMap;
  R.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  $("#experience").prepend(R.domElement);
  R.domElement.id = "view";
  R.domElement.setAttribute("role", "img");
  R.domElement.setAttribute(
    "aria-label",
    "3D view of the mule deer migration between the Paunsaugunt Plateau and the Arizona line",
  );
  const scene = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(38, 1, 0.08, 900);
  scene.fog = new THREE.FogExp2(HAZE, 0.0042);
  const ctl = new OrbitControls(cam, R.domElement);
  ctl.enableDamping = true;
  ctl.maxPolarAngle = 1.5;
  ctl.minDistance = 1.2;
  ctl.maxDistance = 190;

  // sky
  const sky = makeSky();
  scene.add(sky.mesh);

  // the 2024 map: its picture, the corridor bands it showed, and how much of each is on the ground now
  for (const t of [paperT, bandT]) t.anisotropy = R.capabilities.getMaxAnisotropy();
  const PM = new THREE.Matrix3().set(...PA.m),
    OLD = {
      paper: { value: paperT },
      bands: { value: bandT },
      pm: { value: PM },
      span: { value: new THREE.Vector2(WK, HK) },
      old: { value: 0 },
      band: { value: 0 },
    };
  let coarse, floor_; // ground, dissolving into haze toward its edges
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = R.capabilities.getMaxAnisotropy();
  {
    const P = new Float32Array(gw * gh * 3),
      U = new Float32Array(gw * gh * 2),
      I = new Uint32Array((gw - 1) * (gh - 1) * 6);
    let n = 0;
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const k = j * gw + i;
        P[3 * k] = i * step - WK / 2;
        P[3 * k + 1] = HV[k];
        P[3 * k + 2] = j * step - HK / 2;
        U[2 * k] = i / (gw - 1);
        U[2 * k + 1] = 1 - j / (gh - 1);
      }
    for (let j = 0; j < gh - 1; j++)
      for (let i = 0; i < gw - 1; i++) {
        const a = j * gw + i,
          b = a + gw;
        I[n++] = a;
        I[n++] = b;
        I[n++] = a + 1;
        I[n++] = b;
        I[n++] = b + 1;
        I[n++] = a + 1;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(U, 2));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    const m = new THREE.MeshBasicMaterial({
      map: tex,
      color: new THREE.Color(0.5, 0.46, 0.58),
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 2,
    });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, OLD);
      s.fragmentShader =
        "uniform sampler2D paper,bands;uniform mat3 pm;uniform vec2 span;uniform float old,band;\n" +
        s.fragmentShader.replace(
          "#include <fog_fragment>",
          "vec2 q=min(vMapUv,1.-vMapUv);float ed=smoothstep(0.,.09,min(q.x*1.5,q.y));gl_FragColor.rgb=mix(fogAir(),gl_FragColor.rgb,max(ed,old));if(old>.001){vec3 w=pm*vec3((vMapUv.x-.5)*span.x,(.5-vMapUv.y)*span.y,1.);gl_FragColor.rgb=mix(gl_FragColor.rgb,texture2D(paper,vec2(w.x/w.z,1.-w.y/w.z)).rgb,old);}if(band>.001){vec3 k=smoothstep(.3,.7,texture2D(bands,vMapUv).rgb);gl_FragColor.rgb=mix(gl_FragColor.rgb,mix(mix(vec3(1.,.96,.45),vec3(1.,.67,.05),k.g),vec3(.91,.31,.03),k.b),k.r*band);}\n#include <fog_fragment>",
        );
    };
    const full = g.index,
      C2 = [];
    for (let j = 0; j + 2 < gh; j += 2)
      for (let i = 0; i + 2 < gw; i += 2) {
        const a = j * gw + i,
          b = a + 2 * gw;
        C2.push(a, b, a + 2, b, b + 2, a + 2);
      }
    const half = new THREE.BufferAttribute(new Uint32Array(C2), 1);
    coarse = (v) => {
      const q = v ? half : full;
      if (g.index !== q) g.setIndex(q);
    };
    scene.add(new THREE.Mesh(g, m));
    const f = (floor_ = new THREE.Mesh(
      new THREE.CircleGeometry(4000, 64).rotateX(-Math.PI / 2),
      sky.floor(),
    ));
    f.position.y = 2;
    scene.add(f);
  }

  // ribbons that hold their width on screen
  const FADE = { value: 1 },
    soft_ = [],
    RES = { value: new THREE.Vector2() },
    NOW = { value: 0 },
    FALL = { value: 1 },
    EVERY = { value: 0 };
  const drape = (p, lift, max = 0.15) => {
    const o = [];
    for (let i = 0; i < p.length - 1; i++) {
      const [a, b] = [p[i], p[i + 1]],
        n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / max));
      for (let k = 0; k < n; k++) {
        const u = k / n,
          x = a[0] + (b[0] - a[0]) * u,
          z = a[1] + (b[1] - a[1]) * u;
        o.push([x, surf(x, z) + lift, z, i + u]);
      }
    }
    const e = p.at(-1);
    o.push([e[0], surf(...e) + lift, e[1], p.length - 1]);
    return o;
  };
  function ribbon(lines, width, frag, uni = {}) {
    let n = 0;
    for (const l of lines) n += l.p.length - 1;
    const A = new Float32Array(n * 3),
      B = new Float32Array(n * 3),
      D = new Float32Array(n * 4);
    let k = 0;
    for (const l of lines)
      for (let i = 0; i < l.p.length - 1; i++, k++) {
        A.set(l.p[i].slice(0, 3), 3 * k);
        B.set(l.p[i + 1].slice(0, 3), 3 * k);
        D.set([l.t(l.p[i][3]), l.t(l.p[i + 1][3]), l.f ?? 1, l.use?.(l.p[i]) ?? 1], 4 * k);
      }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    g.instanceCount = n;
    for (const [q, v] of [
      ["a", A],
      ["b", B],
      ["dt", D],
    ])
      g.setAttribute(q, new THREE.InstancedBufferAttribute(v, v === D ? 4 : 3));
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { fade: FADE, res: RES, now: NOW, fall: FALL, wide: { value: width }, taper: { value: 0 }, haze: { value: HAZE }, ...uni },
        vertexShader:
          "attribute vec3 a,b;attribute vec4 dt;uniform vec2 res;uniform float wide,taper;varying float T,S,F,V,U;void main(){vec4 p=projectionMatrix*modelViewMatrix*vec4(a,1.),q=projectionMatrix*modelViewMatrix*vec4(b,1.);if(p.w<.1&&q.w<.1){gl_Position=vec4(2.,2.,2.,1.);return;}if(p.w<.1)p=mix(q,p,(q.w-.1)/(q.w-p.w));if(q.w<.1)q=mix(p,q,(p.w-.1)/(p.w-q.w));vec2 d=(q.xy/q.w-p.xy/p.w)*res;d=length(d)>1e-4?normalize(d):vec2(1.,0.);vec4 c=position.x<.5?p:q;c.xy+=(vec2(-d.y,d.x)*position.y+d*(position.x*2.-1.)*mix(.5,.12,taper))*wide*mix(1.,mix(.8,1.35,dt.w)*clamp(42./c.w,.6,1.5),taper)/res*c.w;c.z-=.0006*c.w;gl_Position=c;T=mix(dt.x,dt.y,position.x);S=position.y;F=dt.z;V=c.w;U=dt.w;}",
        fragmentShader:
          "uniform float now,fall,soft,fade,every;uniform vec3 haze;varying float T,S,F,V,U;void main(){vec3 c;float o;" +
          frag +
          "o*=(1.-smoothstep(.55,1.,abs(S)));c=mix(haze,c,exp(-V*V*.0000176));gl_FragColor=vec4(c,o*fade);\n#include <colorspace_fragment>\n}",
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 3;
    scene.add(m);
    return m;
  }
  const routes = S.routes.map((q) => {
    const p = [];
    for (let i = 0; i < q.p.length; i += 2) p.push([q.p[i], q.p[i + 1]]);
    return { ...q, p, n: p.length - 1 };
  });
  ribbon(
    S.roads.map((p) => ({ p: drape(p, 0.05), t: () => 0 })),
    3.2,
    "c=vec3(.93,.80,.68);o=.95;",
  );
  ribbon([{ p: drape(S.state, 0.05), t: (u) => u * 2.2 }], 1.6, "c=vec3(1.);o=fract(T)<.5?.6:0.;");
  const SOFT = { value: 1 };
  // a walked path stays as a quiet line, brighter where more trips share it; the last few days of each trip shine
  const use = shared(routes);
  ribbon(
    routes.map((q) => ({
      p: drape(q.p, 0.06),
      t: (u) => q.a + ((q.b - q.a) * u) / q.n,
      f: q.f,
      use: ([x, , z]) => use(q.f, x, z),
    })),
    2.6,
    "float g=now-T,on=step(.5,1.-abs(F-fall));if(on+every<.01)discard;" +
      "vec3 k=F>.5?mix(vec3(.40,.105,.035),vec3(.95,.40,.075),U*U):mix(vec3(.075,.22,.10),vec3(.30,.66,.27),U*U);" +
      "float r=step(0.,g),tr=r*exp(-g/1.6);c=mix(k,F>.5?vec3(1.,.80,.42):vec3(.78,1.,.66),tr*.9);" +
      "o=(mix(.04,mix(.42,.30,U),r)+tr*.6)*soft*on;c=mix(c,mix(vec3(.62,.24,.07),vec3(1.,.62,.17),U*U),every*(1.-tr*on));o=max(o,every*mix(.40,.26,U));",
    { soft: SOFT, every: EVERY, taper: { value: 1 } },
  );

  // the fence stands up; the unbuilt part is only its outline
  const wall = (p, h, col, op) => {
    const d = drape(p, 0, 0.1),
      v = [],
      ix = [];
    d.forEach((q, i) => {
      v.push(q[0], q[1] - 0.1, q[2], q[0], q[1] + h, q[2]);
      if (i) {
        const k = 2 * i;
        ix.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(ix);
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false }),
    );
    m.renderOrder = 2;
    soft_.push([m.material, op]);
    scene.add(m);
  };
  wall(S.fence, 0.55, "#e0402a", 0.55);
  ribbon([{ p: drape(S.fence, 0.55, 0.1), t: () => 0 }], 4, "c=vec3(.86,.10,.05);o=1.;");
  wall(S.planned, 0.55, "#ffd56b", 0.1);
  ribbon([{ p: drape(S.planned, 0.55, 0.1), t: (u) => u * 0.9 }], 3, "c=vec3(1.,.72,.20);o=fract(T)<.55?1.:0.;");
  // each open crossing is a small arch over the road
  const arches = [];
  for (const [x, z] of S.under) {
    const near = S.fence.map((p, i) => [Math.hypot(p[0] - x, p[1] - z), i]).sort((a, b) => a[0] - b[0])[0][1],
      [a, b] = [S.fence[Math.max(0, near - 2)], S.fence[Math.min(S.fence.length - 1, near + 2)]],
      turn = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (const [g, color] of [
      [new THREE.TorusGeometry(0.3, 0.075, 10, 28, Math.PI), "#fff7ea"],
      [new THREE.CircleGeometry(0.28, 28, 0, Math.PI), "#2a1c26"],
    ]) {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true }));
      arches.push(m.material);
      m.position.set(x, surf(x, z) + 0.06, z);
      m.rotation.y = turn;
      scene.add(m);
    }
  }

  // a column for each mile of road, one step taller for every crossing so far
  scene.add(new THREE.HemisphereLight("#ffe9d2", "#6b5a78", 1.9));
  const sun = new THREE.DirectionalLight("#ffd2a0", 2.6);
  sun.position.copy(SUN).multiplyScalar(100);
  scene.add(sun);
  const PER = 0.13,
    miles = [...new Set(S.hits.map((h) => Math.floor(h[1])))].sort((a, b) => a - b),
    bars = miles.map((m) => {
      const c = m >= 36 && m < 48.6 ? "#e8523a" : m >= 48 && m < 55.8 ? "#ffc94d" : "#cbb8a6",
        b = new THREE.Mesh(
          new THREE.CylinderGeometry(0.34, 0.34, 1, 28).translate(0, 0.5, 0),
          new THREE.MeshLambertMaterial({ color: c, transparent: true, opacity: 0.9 }),
        );
      const [x, z] = S.miles[m];
      b.position.set(x, surf(x, z), z);
      b.userData = { h: S.hits.filter((h) => Math.floor(h[1]) === m) };
      scene.add(b);
      return b;
    });

  // the places a model picks for more crossings: the taller the marker, the more tracked deer it would serve
  let shownPicks = 0;
  const TALL = 19,
    picks = MORE.sites.map(({ xz: [x, z], adds }) => {
      const m = new THREE.Mesh(
        new THREE.ConeGeometry(0.5, 1, 32).rotateX(Math.PI).translate(0, 0.5, 0),
        new THREE.MeshLambertMaterial({ color: "#5fe0dc", emissive: "#1c5f66" }),
      );
      m.position.set(x, surf(x, z) + 0.05, z);
      m.userData = { h: adds * TALL };
      m.visible = false;
      scene.add(m);
      return m;
    });

  // from above, every deer is a small figure at its place on the trail, with a soft light under it
  const N = 160,
    LP = new Float32Array(N * 3),
    LK = new Float32Array(N),
    lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.BufferAttribute(LP, 3));
  lg.setAttribute("k", new THREE.BufferAttribute(LK, 1));
  const LU = { c: { value: new THREE.Color() }, px: { value: 1 }, fade: { value: 1 } },
    lights = new THREE.Points(
      lg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: LU,
        vertexShader:
          "attribute float k;uniform float px;varying float K;void main(){K=k;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);vec4 v=modelViewMatrix*vec4(position,1.),e=projectionMatrix*vec4(v.xyz*max(.5,1.-.1*pow(length(v.xyz),-.25)),1.);p.z=e.z/e.w*p.w-1e-5*p.w;gl_Position=p;gl_PointSize=px*mix(46.,70.,step(1.5,k))*min(1.,k);}",
        fragmentShader:
          "uniform vec3 c;uniform float fade;varying float K;void main(){vec2 q=(gl_PointCoord*2.-1.)*vec2(1.,2.4);float r=length(q),h=step(1.5,K),halo=pow(max(0.,1.-r),1.6)*.42,ring=h*(1.-smoothstep(.03,.06,abs(r-.8)));vec3 o=c*halo+vec3(1.,.97,.9)*ring;gl_FragColor=vec4(o,clamp(halo*.9+ring,0.,1.))*fade;\n#include <colorspace_fragment>\n}",
      }),
    );
  lights.frustumCulled = false;
  lights.renderOrder = 6;
  scene.add(lights);
  const SMALL = 0.062, // about a thousand times life size from the first view
    herd = makeHerd(N, { sun: SUN, haze: HAZE });
  let steps = 0;
  const at = (q, t) => {
    const u = clamp((t - q.a) / (q.b - q.a)) * q.n,
      i = Math.min(q.n - 1, u | 0),
      f = u - i,
      a = q.p[i],
      b = q.p[i + 1],
      x = a[0] + (b[0] - a[0]) * f,
      z = a[1] + (b[1] - a[1]) * f;
    return [x, z, u];
  };

  // calendar: fall, then the spring return
  const SEG = [
      [1, 257, 321],
      [0, 86, 151],
    ],
    LEN = SEG.map((s) => s[2] - s[1]),
    TOT = LEN[0] + LEN[1],
    when = (d) => (d < LEN[0] ? [1, SEG[0][1] + d] : [0, SEG[1][1] + d - LEN[0]]);
  const live = (f, t) => routes.filter((q) => q.f === f && q.a <= t && q.b > t),
    under = (f, day) => routes.filter((q) => q.f === f && q.a < day + 1 && q.b > day).length;
  const label = (t) =>
    new Date(Date.UTC(2019, 0, 1) + Math.floor(t) * 864e5).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    });
  const hist = Array.from({ length: TOT }, (_, d) => {
    const [f, t] = when(d);
    return under(f, t);
  });

  // everything on the map can be brought down from three times height to true height
  const world = new THREE.Group();
  let ys = 1;
  for (const c of [...scene.children])
    if (
      !c.isLight &&
      !((c.geometry?.type === "SphereGeometry" || c.geometry?.type === "CircleGeometry") && c.geometry.parameters.radius > 1)
    )
      world.add(c);
  scene.add(world, herd.mesh);
  // the 2024 map lies on the ground where it belongs, seen from the camera that drew it
  const sheet = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...OLD, o: { value: 1 } },
      vertexShader: "varying vec2 w;void main(){w=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "uniform sampler2D paper;uniform mat3 pm;uniform float o;varying vec2 w;void main(){vec3 q=pm*vec3(w,1.);gl_FragColor=vec4(texture2D(paper,vec2(q.x/q.z,1.-q.y/q.z)).rgb,o);}",
    }),
  );
  {
    const inv = new THREE.Matrix3().set(...PA.inv),
      c = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map(([u, v]) => {
        const p = new THREE.Vector3(u, v, 1).applyMatrix3(inv);
        return [p.x / p.z, 0, p.y / p.z];
      });
    sheet.geometry.setAttribute("position", new THREE.Float32BufferAttribute(c.flat(), 3));
    sheet.geometry.setIndex([0, 2, 1, 0, 3, 2]);
    sheet.frustumCulled = false;
    sheet.visible = false;
    scene.add(sheet);
  }
  const HERO = CL.route,
    hq = routes[HERO],
    near = await closeUp({
      renderer: R,
      data: CL,
      url,
      load,
      at,
      route: hq,
      surf,
      fence: S.fence,
      haze: HAZE,
      parts: await parts,
    }),
    DAY = (t) => t - SEG[0][1];

  // place names
  const LB = [];
  const lab = (s, x, z, up, cls = "", pick = false) => {
    const e = document.createElement("div");
    e.className = "lab " + cls;
    e.textContent = s;
    $("#labels").append(e);
    LB.push({ e, pick, p: new THREE.Vector3(x, surf(x, z) + up, z) });
  };
  {
    // the second and third places are too close together for a name each
    const [a, ...b] = MORE.sites,
      name = (q) => Math.round(q.mile);
    lab("Mile " + name(a), ...a.xz, a.adds * TALL + 0.35, "more", true);
    lab("Miles " + b.map(name).join(" and "), ...b[0].xz, b[0].adds * TALL + 0.35, "more", true);
  }
  for (const [n, [x, z]] of Object.entries(S.places))
    if (n !== "Johnson Canyon") lab(n, x, z, 0.7, /Plateau|Mountain/.test(n) ? "big" : "");
  const mid = (p) => p[p.length >> 1];
  lab("US 89, fenced", ...S.fence[Math.floor(S.fence.length * 0.16)], 1.5, "road");
  lab("Fence planned", ...mid(S.planned), 1.5, "gap");
  {
    const p = S.state[Math.floor(S.state.length * 0.63)];
    lab("Utah", p[0], p[1] - 1.1, 0.2);
    lab("Arizona", p[0], p[1] + 1.6, 0.2);
  }

  // views
  const F = mid(S.fence),
    G = mid(S.planned),
    Vw = {
      herd: [
        [36, 21, 57],
        [25, 5, -7],
      ],
      road: [
        [F[0] + 13, 14, F[1] + 25],
        [F[0] + 1, 4.6, F[1] - 3],
      ],
      gap: [
        [G[0] - 7, 9.5, G[1] + 19],
        [G[0] + 1.5, 5, G[1] - 4],
      ],
      // a tall screen looks along the road, so all three places fit
      get more() {
        return innerWidth < innerHeight
          ? [
              [8, 16, 48],
              [34, 4, 23],
            ]
          : [
              [31.5, 16.5, 54],
              [37, 4, 22],
            ];
      },
      deer: null,
    };
  const STOP = [
    "One deer leaves the high plateau for the winter.",
    "The same deer on the way down, among the junipers below the cliffs.",
    "The same deer nears US 89 and its fence.",
    "The fence leads to a steel arch under the road. The path through it is drawn in.",
  ];
  const SAY = {
    old: [
      "My 2024 map of mule deer corridors in Utah. Yellow is light use, and the darkest orange is the heaviest.",
      "Under the corridors are single trips. This scene has 280 of them.",
    ],
    herd: [
      "Each fall, many of these deer leave the high plateau and walk to the desert along the Arizona line. More trips share the brighter lines.",
      "In spring, they walk back.",
    ],
    deer: ["", ""],
    road: [
      "Fence steers deer to crossings under US 89. Each column grows with every tracked trip across that mile.",
      "The same road again, going north.",
    ],
    gap: [
      "West of the fence, tracked deer crossed open highway. As of April 2026, 7.2 more miles of fence were planned here.",
      "West of the fence, tracked deer crossed open highway. As of April 2026, 7.2 more miles of fence were planned here.",
    ],
  };
  SAY.more = Array(2).fill(
    "A simple model of these trips picks three places to study for more crossings. Mile 54 comes first, unless deer already use its bridge as well as the one at mile 37.",
  );
  const sq = {
    i: 0,
    c: 0,
    ph: "down",
    w: 0,
    u: 1,
    next: null,
    p0: new THREE.Vector3(),
    q0: new THREE.Vector3(),
    t: CL.stops[0].t,
  };
  let rate = 2.2,
    orb = [0, 0, 1];
  let view = "",
    D_ = Q.has("d") ? +Q.get("d") : 0,
    playing = !Q.has("still") && !calm,
    fly = null;
  function press(v) {
    document.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v));
  }
  function go(v, cut) {
    if (view === "old" && v !== "old" && !cut && !calm) {
      Object.assign(om, { next: v, dir: 1, wait: 0, B: ends(Vw.herd[0], Vw.herd[1]) });
      press(v);
      return;
    }
    if (view === "old" && v !== "old") land();
    if (view === "deer" && v !== "deer" && sq.c > 0.02 && !cut && !calm) {
      // halfway to the crossing, ease out from where the camera is
      if (sq.ph === "hop") Object.assign(sq, { u: 0, turn: 0, p0: cam.position.clone(), q0: ctl.target.clone() });
      sq.next = v;
      sq.ph = "leave";
      document.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v));
      return;
    }
    if (v === "old" && view !== "old") {
      const [p, q] = cut || calm || !view ? Vw.herd : [cam.position.toArray(), ctl.target.toArray()];
      Object.assign(om, { u: cut || calm ? 0 : 1, dir: -1, next: "herd", wait: 0, B: ends(p, q) });
      fly = null;
    }
    view = v;
    if (cut || calm) shownPicks = v === "more" ? 1 : 0;
    orb = [0, 0, 1];
    held = false;
    if (v === "deer") {
      Object.assign(sq, {
        i: 0,
        c: 0,
        ph: cut || calm ? "walk" : "down",
        w: 0,
        still: 0,
        u: cut || calm ? 1 : 0,
        next: null,
        t: CL.stops[0].t,
      });
      if (cut || calm) sq.c = 1;
      sq.p0.copy(cam.position);
      sq.q0.copy(ctl.target);
      D_ = DAY(sq.t);
    }
    document.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v));
    ctl.enabled = v !== "deer" && v !== "old";
    if (Vw[v]) {
      const [p, q] = Vw[v];
      if (cut || calm) {
        cam.position.set(...p);
        ctl.target.set(...q);
        fly = null;
      } else
        fly = {
          u: 0,
          p0: cam.position.clone(),
          q0: ctl.target.clone(),
          p1: new THREE.Vector3(...p),
          q1: new THREE.Vector3(...q),
        };
    }
  }
  const lens = () => (innerWidth / innerHeight < 1 ? 56 : 38);
  function size() {
    const w = innerWidth,
      h = innerHeight;
    R.setSize(w, h);
    cam.aspect = w / h;
    cam.fov = lens();
    cam.updateProjectionMatrix();
    RES.value.set(w, h);
    chart();
  }
  const cv = $("#tl canvas"),
    cx = cv.getContext("2d");
  function chart() {
    const w = cv.clientWidth,
      h = cv.clientHeight,
      r = Math.min(2, devicePixelRatio);
    cv.width = w * r;
    cv.height = h * r;
    cx.setTransform(r, 0, 0, r, 0, 0);
    const mx = Math.max(...hist),
      gap = 14,
      W = (w - gap) / TOT;
    hist.forEach((n, d) => {
      const x = d * W + (d >= LEN[0] ? gap : 0);
      cx.fillStyle = d < LEN[0] ? "#ffb05c" : "#a6e3a1";
      cx.globalAlpha = d <= D_ ? 0.95 : 0.34;
      const b = Math.max(1.5, (n / mx) * (h - 18));
      cx.fillRect(x, h - 16 - b, Math.max(1, W - 1.5), b);
    });
    cx.globalAlpha = 0.85;
    cx.fillStyle = "#f6efe3";
    cx.font = "600 11.5px Bahn";
    for (const [d, s] of [
      [0, "Sep 15"],
      [16, "Oct"],
      [47, "Nov"],
      [LEN[0], "Mar 28"],
      [LEN[0] + 4 + 0, ""],
      [LEN[0] + 34, "May"],
    ])
      if (s !== "Oct" || d * W > cx.measureText("Sep 15").width + 6) cx.fillText(s, d * W + (d >= LEN[0] ? gap : 0), h - 2);
  }
  const P3 = new THREE.Vector3();
  let last = 0,
    cd = -1,
    sayKey = "",
    held = false;
  function draw(dt) {
    if (view === "deer") follow(dt);
    else if (view === "old") turn(dt);
    else {
      ys = 1;
      world.scale.y = 1;
      EVERY.value = Math.max(0, EVERY.value - dt / 2.8);
    }
    if (playing) sky.now.value += dt;
    if (playing) steps += dt * 1.15;
    sky.mesas.value = view === "deer" ? sm(0.6, 1, sq.c) : 0;
    const shown = view === "old" ? sm(0.8, 1, om.u) : 1;
    const [f, t] = when(Math.min(D_, TOT - 0.001));
    NOW.value = t;
    FALL.value = f;
    SOFT.value = (view === "herd" ? 0.8 : 1) * shown;
    document.body.classList.toggle("old", view === "old" && om.u < 0.8);
    document.body.classList.toggle("spring", !f);
    document.body.classList.toggle("walk", view === "deer");
    if (view === "deer")
      document
        .querySelectorAll("[data-s]")
        .forEach((b) => b.setAttribute("aria-pressed", +b.dataset.s === sq.i && sq.ph !== "on"));
    document.body.classList.toggle("near", view === "deer" && sq.c > 0.5);
    if (view === "herd" && !fly && playing && !held && !calm) {
      ctl.autoRotate = true;
      ctl.autoRotateSpeed = -0.22;
    }
    if (view !== "herd" || held || !playing || fly) ctl.autoRotate = false;
    if (view !== "deer" && fly) {
      fly.u = Math.min(1, fly.u + dt / 2.6);
      const e = ease(fly.u);
      cam.position.lerpVectors(fly.p0, fly.p1, e);
      cam.position.y += Math.sin(Math.PI * e) * 5;
      ctl.target.lerpVectors(fly.q0, fly.q1, e);
      if (fly.u >= 1) fly = null;
    }
    if (view === "deer") cam.lookAt(ctl.target);
    else if (view !== "old") {
      ctl.update();
      const m = surf(cam.position.x, cam.position.z) + 0.6;
      if (cam.position.y < m) cam.position.y = m;
    }
    cam.updateMatrixWorld();
    const L = live(f, t);
    let n = 0;
    for (const q of L) {
      if (n >= N) break;
      const [x, z] = at(q, t);
      const here = Math.min(1, (t - q.a) * 4, (q.b - t) * 4),
        y = surf(x, z) + 0.05,
        // it faces along a day of its route, and grazes where it lingers
        [xa, za] = at(q, t - 0.5),
        [xb, zb] = at(q, t + 0.5),
        way = Math.atan2(zb - za, xb - xa),
        speed = sm(1, 3, Math.hypot(xb - xa, zb - za) / (Math.min(q.b, t + 0.5) - Math.max(q.a, t - 0.5)));
      // deer double back often, so a figure turns no faster than an animal would, unless the day jumps
      if (!(Math.abs(t - q.day) < 0.6)) Object.assign(q, { face: way, gait: speed });
      else {
        q.face += clamp(mixA(0, way - q.face, 1 - Math.exp(-5 * dt)), -3.2 * dt, 3.2 * dt);
        q.gait += (speed - q.gait) * (1 - Math.exp(-4 * dt));
      }
      q.day = t;
      LP.set([x, y, z], 3 * n);
      LK[n] = here * (view === "deer" && q === hq ? 2 : 1);
      herd.put(
        n,
        x,
        y * ys,
        z,
        here * SMALL * Math.hypot(x - cam.position.x, y * ys - cam.position.y, z - cam.position.z) ** 0.75,
        q.face,
        q.a * 7 + steps * (0.95 + 0.1 * Math.sin(q.a * 40)),
        q.gait,
      );
      n++;
    }
    lg.setDrawRange(0, n);
    lg.attributes.position.needsUpdate = lg.attributes.k.needsUpdate = true;
    LU.c.value.set(f ? "#ffb05c" : "#a6e3a1");
    LU.px.value = (R.getPixelRatio() * innerHeight) / Math.tan((cam.fov * Math.PI) / 360) / 2500; // the light keeps the size of its deer on any screen
    LU.fade.value = view === "deer" ? 1 - sm(0.24, 0.35, sq.c) : shown;
    for (const m of arches) m.opacity = view === "deer" ? 1 - sm(0.08, 0.24, sq.c) : shown;
    herd.uni.glow.value.copy(LU.c.value);
    herd.uni.fade.value = LU.fade.value;
    herd.show(herd.uni.fade.value > 0.01 ? n : 0);
    for (const b of bars) {
      let c = 0;
      for (const h of b.userData.h) if (f ? h[2] === 1 && h[0] <= t : h[2] === 1 || h[0] <= t) c++;
      b.visible = c > 0 && view !== "more";
      b.scale.y = Math.max(0.001, c * PER);
    }
    shownPicks = clamp(shownPicks + (view === "more" ? dt : -dt) / 0.9);
    for (const m of picks) {
      m.visible = shownPicks > 0;
      m.scale.y = Math.max(0.001, m.userData.h * ease(shownPicks));
    }
    const d0 = Math.floor(D_);
    if (d0 !== cd) {
      cd = d0;
      $("#day").textContent = label(t);
      const c = hist[Math.min(TOT - 1, d0)];
      $("#n").textContent = c + (c === 1 ? " trip" : " trips") + " under way";
      $("#est").hidden = view !== "deer";
      chart();
      $("#scrub").setAttribute("aria-valuetext", label(t));
    }
    $("#scrub").value = D_ / TOT;
    $("#est").hidden = view !== "deer";
    const key = view + f + (view === "deer" ? sq.i : view === "old" ? om.u > 0.5 : "");
    if (key !== sayKey) {
      sayKey = key;
      $("#say").textContent =
        view === "deer" ? STOP[sq.i] : view === "old" ? SAY.old[om.u > 0.5 ? 1 : 0] : (SAY[view] || SAY.herd)[f ? 0 : 1];
    }
    if (view !== "deer") scene.fog.density = 0.0042 * (view === "old" ? sm(0.55, 1, om.u) : 1);
    const seen = [];
    for (const l of LB) {
      P3.copy(l.p);
      P3.y *= ys;
      const d = cam.position.distanceTo(P3);
      P3.project(cam);
      const off =
        (l.pick && shownPicks < 0.7) ||
        (view === "more" && l.e.classList.contains("road")) ||
        P3.z > 1 ||
        Math.abs(P3.x) > 1.05 ||
        P3.y < -0.62 ||
        P3.y > 0.97 ||
        d > 125 ||
        (P3.y > 0.6 && Math.abs(P3.x) > 0.45) ||
        (view === "deer" && sq.c > 0.55) ||
        (view === "old" && om.u < 0.93) ||
        (((P3.x + 1) / 2) * innerWidth < 490 && ((1 - P3.y) / 2) * innerHeight > innerHeight - 280) ||
        seen.some((s) => Math.abs(s[0] - P3.x) * innerWidth < 230 && Math.abs(s[1] - P3.y) * innerHeight < 42);
      if (!off) seen.push([P3.x, P3.y]);
      l.e.style.opacity = off ? 0 : 1;
      if (!off)
        l.e.style.transform =
          "translate(-50%,-100%) translate(" +
          (((P3.x + 1) / 2) * innerWidth).toFixed(1) +
          "px," +
          (((1 - P3.y) / 2) * innerHeight).toFixed(1) +
          "px)";
    }
    const low = view === "deer" && sq.c > 0.02;
    for (const c of world.children)
      if (c.material?.map !== tex) {
        if ((low && sq.c > 0.62) || (view === "old" && shown <= 0 && EVERY.value <= 0)) c.visible = false;
        else if (!bars.includes(c) && !picks.includes(c)) c.visible = true;
      }
    FADE.value = low ? 1 - sm(0.24, 0.6, sq.c) : 1;
    for (const [m, o] of soft_) m.opacity = o * FADE.value * shown;
    for (const b of bars) b.material.opacity = 0.9 * FADE.value * shown;
    coarse(low && sq.c > 0.62);
    R.autoClear = true;
    R.render(scene, cam);
    if (low) {
      near.frame(
        sq.i,
        sq.t,
        dt,
        cam.position,
        ctl.target,
        ys,
        playing && sq.ph === "walk",
        innerHeight,
        R.getPixelRatio(),
        sq.still || 0,
      );
      near.cam.quaternion.copy(cam.quaternion);
      near.cam.fov = cam.fov;
      near.cam.aspect = cam.aspect;
      near.cam.updateProjectionMatrix();
      R.autoClear = false;
      R.clearDepth();
      R.toneMapping = THREE.NeutralToneMapping;
      R.toneMappingExposure = 1.0;
      R.render(near.scene, near.cam);
      R.toneMapping = THREE.NoToneMapping;
      R.autoClear = true;
    }
  }

  // one continuous shot: from the map down to a single deer at life size, a short walk, then up and along its track to the next stop
  // from the 2024 map down to the herd, or back up: the paper sharpens into corridors, the ground rises, and the corridors come apart into trips
  const om = { u: 1, dir: 1, next: "herd", wait: 0, B: null },
    A_ = { p: new THREE.Vector3(...PA.cam.p), q: new THREE.Quaternion(...PA.cam.q) },
    fwd = new THREE.Vector3();
  fwd.set(0, 0, -1).applyQuaternion(A_.q);
  A_.d = -A_.p.y / fwd.y;
  A_.t = A_.p.clone().addScaledVector(fwd, A_.d);
  const ends = (p, q) => {
    const o = { p: new THREE.Vector3(...p), t: new THREE.Vector3(...q) };
    o.d = o.p.distanceTo(o.t);
    o.q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(o.p, o.t, new THREE.Vector3(0, 1, 0)));
    return o;
  };
  function land() {
    ys = 1;
    world.scale.y = 1;
    sheet.visible = false;
    OLD.old.value = OLD.band.value = 0;
    floor_.position.y = 2;
    Object.assign(cam, { near: 0.08, far: 900, fov: lens() });
    cam.updateProjectionMatrix();
    view = "";
  }
  function turn(dt) {
    if (om.wait > 0) {
      om.wait -= dt;
      if (om.wait <= 0) go("herd");
    } else om.u = clamp(om.u + dt * (om.dir > 0 ? 1 / 8.5 : -1 / 4.5));
    const { B, u } = om;
    if (u >= 1 && om.dir > 0) {
      const v = om.next;
      land();
      cam.position.copy(B.p);
      ctl.target.copy(B.t);
      EVERY.value = 1;
      if (v === "herd") go("herd", true);
      else go(v);
      return;
    }
    const e = ease(u),
      d = Math.exp(Math.log(A_.d) + (Math.log(B.d) - Math.log(A_.d)) * e),
      k = (d - B.d) / (A_.d - B.d),
      a = cam.aspect,
      tA = Math.max(PA.cam.tan / (a < 1 ? 0.74 : 0.97), (PA.cam.tan * PA.w) / PA.h / a / 0.96),
      tB = Math.tan((lens() * Math.PI) / 360);
    cam.quaternion.slerpQuaternions(A_.q, B.q, sm(0.34, 1, u));
    ctl.target.lerpVectors(B.t, A_.t, k);
    cam.position.copy(ctl.target).addScaledVector(fwd.set(0, 0, -1).applyQuaternion(cam.quaternion), -d);
    cam.fov = (2 * Math.atan(tA + (tB - tA) * sm(0.05, 0.9, u)) * 180) / Math.PI;
    cam.near = Math.max(0.08, d * 0.02);
    cam.far = Math.max(900, d * 5);
    cam.updateProjectionMatrix();
    ys = 0.02 + 0.98 * sm(0.5, 0.94, u);
    world.scale.y = ys;
    OLD.old.value = 1 - sm(0.46, 0.72, u);
    OLD.band.value = sm(0.26, 0.44, u) * (1 - sm(0.76, 0.97, u));
    EVERY.value = sm(0.66, 0.86, u);
    sheet.material.uniforms.o.value = OLD.old.value;
    sheet.visible = OLD.old.value > 0;
    sheet.position.y = 2.6 * ys - 0.1;
    floor_.position.y = 2 * ys - 0.4 * (1 - ys);
  }
  const mixA = (a, b, u) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u,
    sm = (a, b, v) => ease(clamp((v - a) / (b - a)));
  function follow(dt) {
    const go_ = playing ? dt : 0,
      s = CL.stops[sq.i];
    sq.u = Math.min(1, sq.u + dt / 1.4);
    if (sq.ph === "down") {
      sq.c = Math.min(1, sq.c + (sq.hold ? 0 : dt) / 6.5);
      if (sq.c >= 1) {
        sq.ph = "walk";
        sq.w = 0;
      }
    } else if (sq.ph === "walk") {
      sq.w += go_;
      sq.still = s.name === "highway" ? sm(10, 11.2, sq.w) : 0;
      sq.t += (go_ * (1 - sq.still) * 0.00102) / Math.max(0.05, pace(sq.i, sq.t));
      if (s.name === "highway" && sq.w > 15 && !sq.hold) {
        // on to the crossing, 490 meters down the fence, without going back up to the map
        Object.assign(sq, { ph: "hop", w: 0, p0: cam.position.clone(), q0: ctl.target.clone() });
      } else if (sq.w > (s.bed ? 40 : 15)) sq.ph = "up";
    } else if (sq.ph === "hop") {
      sq.w += go_;
      if (sq.i === 2 && sq.w > 2.1) Object.assign(sq, { i: 3, t: CL.stops[3].t, still: 0 });
      if (sq.w > 4.2) Object.assign(sq, { ph: "walk", w: 0 });
    } else if (sq.ph === "leave") {
      sq.c = Math.max(0, sq.c - dt / 2.4);
      if (sq.c <= 0) {
        const v = sq.next;
        view = "";
        ys = 1;
        go(v);
      }
    } else if (sq.ph === "up") {
      sq.c = Math.max(0, sq.c - go_ / 3.6);
      if (sq.c <= 0) {
        if (sq.i === CL.stops.length - 1) {
          view = "";
          ys = 1;
          go("herd");
          return;
        }
        sq.ph = "on";
        sq.w = 0;
        sq.t0 = sq.t;
      }
    } else if (sq.ph === "on") {
      sq.w += go_;
      const j = sq.i + 1,
        u = clamp(sq.w / 4);
      sq.t = sq.t0 + (CL.stops[j].t - sq.t0) * ease(u);
      if (u >= 1) {
        sq.i = j;
        sq.t = CL.stops[j].t;
        sq.ph = "down";
      }
    }
    if (view === "deer") D_ = DAY(sq.t);
    const c = sq.c,
      e = ease(c);
    ys = 1 - (2 / 3) * sm(0.05, 0.5, c);
    world.scale.y = ys;
    const g = near.stops[sq.i],
      [x, z] = track(sq.i, sq.t, sm(0, 0.3, c)),
      here = c > 0.02,
      km = here ? ((g.e0 + g.gy((x - g.x) * 1000, (z - g.z) * 1000)) / 1000) * 3 * ys : surf(x, z) * ys,
      wide = surf(x, z) * ys,
      y = wide + (km - wide) * sm(0.3, 0.8, c);
    const [x2, z2] = track(sq.i, sq.t + 0.0003, sm(0, 0.3, c)),
      raw = Math.atan2(z2 - z, x2 - x);
    if (sq.at !== sq.i) {
      sq.at = sq.i;
      sq.hd = raw;
      sq.sd = 0;
    }
    sq.hd = mixA(sq.hd, raw, 1 - Math.exp(-dt * 3));
    const hd = sq.hd,
      wide_ = CL.stops[sq.i].name === "highway" ? 2.5 : 1.25,
      lit = (p) => Math.cos(hd + p) * SUN.x + Math.sin(hd + p) * SUN.z,
      sd = sq.sd || (sq.sd = wide_ * (lit(1.25) > lit(-1.25) ? 1 : -1));
    const az = mixA(
        Math.PI / 2,
        hd +
          sd +
          orb[0] -
          (sq.ph === "walk" ? (sq.w - 7.5) * 0.025 * Math.sign(sd) : -7.5 * 0.025 * Math.sign(sd) * (sq.ph === "down" ? 1 : -1)),
        sm(0.1, 0.95, c),
      ),
      el = 0.72 * (1 - sm(0.35, 1, c)) + 0.1 + orb[1] * 0.35 * c,
      r = Math.exp(Math.log(30) + (Math.log(0.0036 * orb[2]) - Math.log(30)) * e);
    ctl.target.set(x, y + 0.00072 * sm(0.5, 1, c), z);
    cam.position.set(x + Math.cos(az) * Math.cos(el) * r, y + Math.sin(el) * r + 0.0004 * c, z + Math.sin(az) * Math.cos(el) * r);
    if (c > 0.5) {
      const m = ((g.e0 + g.gy((cam.position.x - g.x) * 1000, (cam.position.z - g.z) * 1000)) / 1000) * 3 * ys + 0.0007;
      cam.position.y = Math.max(cam.position.y, m);
    } else cam.position.y = Math.max(cam.position.y, surf(cam.position.x, cam.position.z) * ys + 0.05);
    if (g.bed && c > 0.8) {
      const s = tour(g, sq.ph === "walk" ? sq.w : sq.ph === "up" ? 40 : 0),
        u = sm(0.8, 1, c);
      cam.position.lerp(s.eye, u);
      ctl.target.lerp(s.look, u);
    }
    if (sq.ph === "hop") {
      // rise over the fence, look along it, and come down at the mouth of the crossing
      const u = ease(clamp(sq.w / 4.2)),
        s = tour(near.stops[3], 0);
      cam.position.lerpVectors(sq.p0, s.eye, u);
      cam.position.y += 0.034 * Math.sin(Math.PI * u);
      ctl.target.lerpVectors(sq.q0, s.look, sm(0, 0.75, u));
    }
    if (sq.u < 1) {
      const u = ease(sq.u),
        look = ctl.target.clone();
      ctl.target.lerpVectors(sq.q0, look, u);
      if (sq.next) {
        // leaving halfway to the crossing: swing round the deer, as a straight line would pass over it and whip the view
        const [a, b] = [sq.p0.clone().sub(sq.q0), cam.position.clone().sub(look)].map((v) => new THREE.Spherical().setFromVector3(v));
        sq.turn = mixA(sq.turn, b.theta - a.theta, 1); // keeps turning the way it started
        a.set(a.radius * (b.radius / a.radius) ** u, a.phi + (b.phi - a.phi) * u, a.theta + sq.turn * u);
        cam.position.setFromSpherical(a).add(ctl.target);
      } else cam.position.lerpVectors(sq.p0, cam.position.clone(), u);
    }
    scene.fog.density = 0.0042 + 0.026 * c;
    cam.near = Math.max(0.02, Math.min(0.08, r * 0.5));
    cam.updateProjectionMatrix();
  }
  // where the tracked deer is, in km: on its route, or on the drawn path through the crossing
  function track(i, t, share = 1) {
    const g = near.stops[i],
      a = at(hq, t);
    if (!g.bed) return a;
    const [x, z] = g.loc(t);
    return [a[0] + (g.x + x / 1000 - a[0]) * share, a[1] + (g.z + z / 1000 - a[1]) * share];
  }
  // the camera at the crossing: beside the deer on the way in, then behind them under the road
  function tour(g, w) {
    const d = (sq.i === 3 ? sq.t - g.t : 0) * 1000,
      km = (x, y, z) => new THREE.Vector3(g.x + x / 1000, (g.e0 + y) / 1000, g.z + z / 1000),
      back = sm(6, 15, w),
      [hx, hz] = g.bed.at(19 + d - 2.4 * back),
      [bx, bz] = g.bed.at(19 + d - 10.6),
      [ax, az] = g.bed.at(19 + d + 0.6),
      [cx, cz] = g.bed.at(19 + d - 0.6),
      run = Math.atan2(az - cz, ax - cx),
      turn = run + 2.15 + orb[0],
      r = 6.2 * orb[2];
    let x = hx + Math.cos(turn) * r,
      z = hz + Math.sin(turn) * r;
    x += (bx - x) * back;
    z += (bz - z) * back;
    // under the road, keep off the walls
    const [u, v] = g.inArch(x, z);
    if (Math.abs(u) < 11 && Math.abs(v) > 1.5 && back > 0.3) {
      const k = v - Math.sign(v) * 1.5;
      x += k * g.arch.az;
      z -= k * g.arch.ax;
    }
    const y = g.gy(x, z) + 1.35 - 0.1 * back + clamp(orb[1], 0, 2) * (1 - back);
    return { eye: km(x, y, z), look: km(hx, g.gy(hx, hz) + 0.85, hz) };
  }
  const pace = (i, t) => {
    const e = 0.0006,
      a = track(i, t - e),
      b = track(i, t + e);
    return Math.hypot(b[0] - a[0], b[1] - a[1]) / (2 * e);
  }; // km a day
  let grab = null;
  R.domElement.addEventListener("pointerdown", (e) => {
    if (view === "deer") {
      grab = [e.clientX, e.clientY];
      R.domElement.setPointerCapture(e.pointerId);
    }
  });
  addEventListener("pointerup", () => {
    grab = null;
  });
  R.domElement.addEventListener("pointermove", (e) => {
    if (!grab || view !== "deer") return;
    orb[0] += (e.clientX - grab[0]) * 0.006;
    orb[1] = clamp(orb[1] + (e.clientY - grab[1]) * 0.006, -0.5, 2.4);
    grab = [e.clientX, e.clientY];
  });
  R.domElement.addEventListener(
    "wheel",
    (e) => {
      if (view === "deer") {
        e.preventDefault();
        orb[2] = clamp(orb[2] * Math.exp(e.deltaY * 0.001), 0.55, 3);
      }
    },
    { passive: false },
  );
  let load_ = 16,
    res = 1,
    wait = 0; // drop resolution a little if a machine cannot keep up
  function tick(ms) {
    const dt = Math.min(0.1, (ms - last) / 1000);
    if (document.visibilityState === "visible" && ms - last < 400) load_ += (ms - last - load_) * 0.05;
    last = ms;
    if (!frozen && ++wait > 90) {
      wait = 0;
      const r = load_ > 23.5 && res > 0.65 ? res - 0.12 : load_ < 18 && res < 1 ? res + 0.06 : res;
      if (r !== res) {
        res = Math.min(1, r);
        R.setPixelRatio(Math.min(devicePixelRatio, 1.75) * res);
        size();
      }
    }
    if (!frozen) advance(dt);
    requestAnimationFrame(tick);
  }
  let frozen = false;
  function advance(dt) {
    if (playing && view !== "deer" && view !== "old") {
      D_ += dt * rate;
      if (D_ >= TOT) D_ = 0;
    }
    draw(dt);
  }
  const ft = (m) => (Math.round((m * 3.28084) / 10) * 10).toLocaleString("en-US") + " ft",
    NAMES = { plateau: "High plateau", cliffs: "Junipers", highway: "US 89", crossing: "The crossing" };
  near.stops.forEach((s, i) => {
    const [x, z] = s.bed ? track(i, s.t) : at(hq, s.t),
      b = document.createElement("button");
    b.dataset.s = i;
    b.innerHTML = "<b>" + NAMES[s.name] + "</b> " + ft(s.e0 + s.gy((x - s.x) * 1000, (z - s.z) * 1000));
    b.onclick = () => {
      Object.assign(sq, { hold: false, i, at: -1, w: 0, still: 0, next: null, t: s.t, c: 1, ph: "walk" });
      orb = [0, 0, 1];
    };
    $("#stops").append(b);
  });
  const setPlay = (v) => {
    playing = v;
    $("#play").textContent = v ? "Pause" : "Play";
  };
  $("#play").onclick = () => setPlay(!playing);
  document.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => go(b.dataset.v)));
  $("#scrub").oninput = (e) => {
    const d = +e.target.value * TOT;
    if (view === "deer") go("herd", true);
    D_ = d;
  };
  ctl.addEventListener("start", () => {
    fly = null;
    held = true;
  });
  addEventListener("resize", size);
  await document.fonts.load("600 12px Bahn");
  show();
  size();
  const first = Q.get("view") || (calm ? "herd" : "old");
  go(first, true);
  if (first === "old" && !Q.has("still")) om.wait = 2.6;
  setPlay(playing);
  draw(0);
  const g_ = R.getContext(),
    x_ = g_.getExtension("WEBGL_debug_renderer_info");
  if (Q.has("still") || Q.has("test"))
    globalThis.__deer = {
      draw,
      go,
      setPlay,
      day: (d) => {
        D_ = d;
      },
      freeze: (ratio = 1) => {
        frozen = true;
        res = 1;
        R.setPixelRatio(ratio);
        size();
      },
      step: advance,
      set: (d, v) => {
        if (v) go(v, true);
        if (view !== "deer") D_ = d;
        setPlay(false);
        draw(0);
        draw(0);
      },
      close: (i, c = 1, w = 0, o) => {
        if (view !== "deer") go("deer", true);
        setPlay(false);
        Object.assign(sq, { hold: true, at: -1, i, c, ph: c >= 1 ? "walk" : "down", w: 0, u: 1, t: CL.stops[i].t });
        setPlay(true);
        for (let k = 0; k < w * 30; k++) (follow(1 / 30), near.frame(sq.i, sq.t, 1 / 30, cam.position, ctl.target, ys, true));
        setPlay(false);
        if (o) orb = o;
        draw(0);
      },
      sq,
      near,
      under,
      routes: routes.length,
      deer: new Set(routes.map((q) => q.d)).size,
      hits: S.hits.length,
      gpu: x_ && g_.getParameter(x_.UNMASKED_RENDERER_WEBGL),
      info: () => R.info.render,
      res: () => [res, load_],
      cam,
      ctl,
      om,
    };
  requestAnimationFrame((ms) => {
    last = ms;
    tick(ms);
  });
}
