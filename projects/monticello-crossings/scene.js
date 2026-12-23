// Two crossings under US 191 south of Monticello, Utah, and what cameras saw there each week. Units: km; x east, z south,
// y up (3x). The weekly counts are real. The deer on the map and their paths are drawn in along the mapped corridor.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { closeUp, growParts } from "../mule-deer-migration/close.js";
import { makeHerd } from "../mule-deer-migration/herd.js";
import { SUN } from "../mule-deer-migration/land.js";
import { makeSky } from "../mule-deer-migration/sky.js";
const EX = 3,
  EACH = 50, // one small deer stands for this many counted passes
  PACE = 0.62, // weeks a second
  SPEED = 3.1, // km a week, chosen so a figure can be followed by eye
  GOLD = "#ffb05c",
  BLUE = "#79cdf5",
  $ = (s) => document.querySelector(s),
  Q = new URLSearchParams(location.search),
  url = (n) => "/projects/monticello-crossings/data/" + n,
  kin = (n) => "/projects/mule-deer-migration/data/" + n;
const { min, max, floor, hypot, sin, cos, atan2, exp, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  ease = (u) => u * u * (3 - 2 * u),
  sm = (a, b, v) => ease(cl((v - a) / (b - a))),
  mix = (a, b, u) => a + (b - a) * u,
  turnTo = (a, b, u) => a + atan2(sin(b - a), cos(b - a)) * u,
  num = (v) => Math.round(v).toLocaleString("en-US"),
  V3 = THREE.Vector3,
  HAZE = new THREE.Color("#84748a"),
  calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const get = async (n, k) => {
  const r = await fetch(url(n));
  if (!r.ok) throw new Error("The map data did not load.");
  return r[k]();
};

export async function start(say = () => {}, show = () => {}) {
  say("Loading the map and building the animals");
  const small = innerWidth < 760,
    load = (u) =>
      new THREE.TextureLoader().loadAsync(u).catch(() => {
        throw new Error("The map data did not load.");
      }),
    parts = growParts(load, kin, { elk: true, oak: true }),
    [S, CL, CT, hb, tex, bandT] = await Promise.all([
      get("scene.json", "json"),
      get("close.json", "json"),
      get("counts.json", "json"),
      get("heights.bin", "arrayBuffer"),
      load(url(small ? "ground-lite.webp" : "ground.webp")),
      load(url("corridors.webp")),
    ]);
  say("Placing the plants");
  await new Promise((r) => setTimeout(r, 30));
  const HV = Float32Array.from(new Uint16Array(hb), (v) => (v / 10000) * EX),
    { gw, gh, step, w: WK, h: HK } = S;
  const surf = (x, z) => {
    const u = cl((x + WK / 2) / step, 0, gw - 1.001),
      v = cl((z + HK / 2) / step, 0, gh - 1.001),
      i = u | 0,
      j = v | 0,
      fx = u - i,
      fz = v - j,
      k = j * gw + i,
      [a, d, b, c] = [HV[k], HV[k + 1], HV[k + gw], HV[k + gw + 1]];
    return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
  };

  const R = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: Q.has("still") });
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFShadowMap;
  R.setPixelRatio(min(devicePixelRatio, 1.75));
  $("#experience").prepend(R.domElement);
  R.domElement.id = "view";
  R.domElement.setAttribute("role", "img");
  R.domElement.setAttribute("aria-label", "3D view of US 191 and the wildlife crossings south of Monticello, Utah, below the Abajo Mountains");
  const scene = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(38, 1, 0.05, 900),
    world = new THREE.Group(),
    ctl = new OrbitControls(cam, R.domElement),
    sky = makeSky();
  scene.fog = new THREE.FogExp2(HAZE, 0.0055);
  Object.assign(ctl, { enableDamping: true, maxPolarAngle: 1.5, minDistance: 1.2, maxDistance: 90 });
  scene.add(sky.mesh, world);

  // ground
  const BAND = { value: 0 },
    bands = { value: bandT };
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = bandT.anisotropy = R.capabilities.getMaxAnisotropy();
  let coarse, under;
  {
    const P = new Float32Array(gw * gh * 3),
      U = new Float32Array(gw * gh * 2),
      grid = (n) => {
        const I = [];
        for (let j = 0; j + n < gh; j += n)
          for (let i = 0; i + n < gw; i += n) {
            const a = j * gw + i,
              b = a + n * gw;
            I.push(a, b, a + n, b, b + n, a + n);
          }
        return new THREE.BufferAttribute(new Uint32Array(I), 1);
      };
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const k = j * gw + i;
        P.set([i * step - WK / 2, HV[k], j * step - HK / 2], 3 * k);
        U.set([i / (gw - 1), 1 - j / (gh - 1)], 2 * k);
      }
    const g = new THREE.BufferGeometry(),
      full = grid(1),
      half = grid(2);
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(U, 2));
    g.setIndex(full);
    const m = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.5, 0.46, 0.58), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { bands, band: BAND });
      s.fragmentShader =
        "uniform sampler2D bands;uniform float band;\n" +
        s.fragmentShader.replace(
          "#include <fog_fragment>",
          `if(band>.001){vec3 k=smoothstep(.35,.65,texture2D(bands,vMapUv).rgb);
            float l=dot(gl_FragColor.rgb,vec3(.3,.59,.11));vec3 c=mix(mix(vec3(.98,.86,.42),vec3(1.,.62,.13),k.g),vec3(.93,.30,.05),k.b);
            gl_FragColor.rgb=mix(gl_FragColor.rgb,c*(.42+1.25*l),k.r*band*.72);}
          vec2 q=min(vMapUv,1.-vMapUv);gl_FragColor.rgb=mix(fogAir(),gl_FragColor.rgb,smoothstep(0.,.1,min(q.x,q.y)));
          #include <fog_fragment>`,
        );
    };
    coarse = (v) => g.index !== (v ? half : full) && g.setIndex(v ? half : full);
    world.add(new THREE.Mesh(g, m));
    under = new THREE.Mesh(new THREE.CircleGeometry(4000, 64).rotateX(-PI / 2), sky.floor());
    scene.add(under);
  }

  // lines that hold their width on screen
  const FADE = { value: 1 },
    RES = { value: new THREE.Vector2() },
    soft_ = [];
  const drape = (p, lift, gap = 0.12) => {
    const o = [];
    for (let i = 0; i < p.length - 1; i++) {
      const [a, b] = [p[i], p[i + 1]],
        n = max(1, Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / gap));
      for (let k = 0; k < n; k++) {
        const x = mix(a[0], b[0], k / n),
          z = mix(a[1], b[1], k / n);
        o.push([x, surf(x, z) + lift, z, i + k / n]);
      }
    }
    const e = p.at(-1);
    o.push([e[0], surf(...e) + lift, e[1], p.length - 1]);
    return o;
  };
  const ribbon = (lines, width, frag, uni = {}) => {
    const A = [],
      B = [],
      T = [];
    for (const l of lines)
      for (let i = 0; i < l.length - 1; i++) {
        A.push(...l[i].slice(0, 3));
        B.push(...l[i + 1].slice(0, 3));
        T.push(l[i][3], l[i + 1][3]);
      }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    g.instanceCount = A.length / 3;
    for (const [k, v, n] of [
      ["a", A, 3],
      ["b", B, 3],
      ["dt", T, 2],
    ])
      g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(v), n));
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { fade: FADE, res: RES, wide: { value: width }, haze: { value: HAZE }, ...uni },
        vertexShader:
          "attribute vec3 a,b;attribute vec2 dt;uniform vec2 res;uniform float wide;varying float T,S,V;void main(){vec4 p=projectionMatrix*modelViewMatrix*vec4(a,1.),q=projectionMatrix*modelViewMatrix*vec4(b,1.);if(p.w<.1&&q.w<.1){gl_Position=vec4(2.,2.,2.,1.);return;}if(p.w<.1)p=mix(q,p,(q.w-.1)/(q.w-p.w));if(q.w<.1)q=mix(p,q,(p.w-.1)/(p.w-q.w));vec2 d=(q.xy/q.w-p.xy/p.w)*res;d=length(d)>1e-4?normalize(d):vec2(1.,0.);vec4 c=position.x<.5?p:q;c.xy+=(vec2(-d.y,d.x)*position.y+d*(position.x*2.-1.)*.3)*wide/res*c.w;c.z-=.0006*c.w;gl_Position=c;T=mix(dt.x,dt.y,position.x);S=position.y;V=c.w;}",
        fragmentShader:
          "uniform float fade;uniform vec3 haze;varying float T,S,V;void main(){vec3 c;float o;" +
          frag +
          "o*=(1.-smoothstep(.55,1.,abs(S)));c=mix(haze,c,exp(-V*V*.00003));gl_FragColor=vec4(c,o*fade);\n#include <colorspace_fragment>\n}",
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 3;
    world.add(m);
    return m;
  };
  ribbon([S.road, ...S.side].map((p) => drape(p, 0.04)), 3, "c=vec3(.93,.80,.68);o=.95;");
  const wall = (p, h, col, op) => {
    const d = drape(p, 0, 0.08),
      v = [],
      ix = [];
    d.forEach((q, i) => {
      v.push(q[0], q[1] - 0.1, q[2], q[0], q[1] + h, q[2]);
      if (i) ix.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(ix);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false }));
    m.renderOrder = 2;
    soft_.push([m.material, op]);
    world.add(m);
  };
  // the fence north of mile 66 stood while the cameras ran. The rest came with the 2019 crossings, so it is drawn faintly
  const cutAt = S.fence.reduce((b, p, i) => (hypot(p[0] - S.miles[66][0], p[1] - S.miles[66][1]) < hypot(S.fence[b][0] - S.miles[66][0], S.fence[b][1] - S.miles[66][1]) ? i : b), 0);
  for (const [part, o] of [
    [S.fence.slice(0, cutAt + 1), 0.4],
    [S.fence.slice(cutAt), 1],
  ]) {
    wall(part, 0.26, "#e0402a", 0.5 * o);
    ribbon([drape(part, 0.26, 0.08)], 1 + 2.4 * o, `c=vec3(.86,.10,.05);o=${(0.3 + 0.7 * o).toFixed(2)};`);
  }
  wall(S.wanted, 0.26, "#ffd56b", 0.12);
  ribbon([drape(S.wanted, 0.26, 0.08)], 3, "c=vec3(1.,.72,.20);o=fract(T*.16)<.55?1.:0.;");
  // a small arch over the road at each crossing, smaller where there is no stop or count
  for (const [i, { xz: [x, z], box }] of S.under.entries()) {
    const k = S.road.map((p, i) => [hypot(p[0] - x, p[1] - z), i]).sort((a, b) => a[0] - b[0])[0][1],
      [a, b] = [S.road[max(0, k - 2)], S.road[min(S.road.length - 1, k + 2)]];
    for (const [g, color] of [
      [new THREE.TorusGeometry(0.17, 0.042, 10, 28, PI), "#fff7ea"],
      [new THREE.CircleGeometry(0.16, 28, 0, PI), "#2a1c26"],
    ]) {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true }));
      m.scale.setScalar(i < 2 || box ? 1 : 0.6);
      m.position.set(x, surf(x, z) + 0.03, z);
      m.rotation.y = -atan2(b[1] - a[1], b[0] - a[0]);
      soft_.push([m.material, 1]);
      world.add(m);
    }
  }
  scene.add(new THREE.HemisphereLight("#ffe9d2", "#6b5a78", 1.9));
  const sun = new THREE.DirectionalLight("#ffd2a0", 2.6);
  sun.position.copy(SUN).multiplyScalar(100);
  scene.add(sun);

  // the counts: weeks from February 2018 to July 2019
  const WEEKS = CT.weeks.length,
    SITE = ["arch", "culvert"].map((k, i) => {
      const { seen, through } = CT[k],
        [x, z] = S.under[i].xz,
        run = (list) => list.reduce((o, v) => (o.push(o.at(-1) + v), o), [0]);
      return { k, x, z, seen, through, sumIn: run(through), sumOut: run(seen.map((v, w) => v - through[w])) };
    }),
    upTo = (sum, t) => mix(sum[floor(t)], sum[min(WEEKS, floor(t) + 1)], t - floor(t)),
    TALL = 3.4 / CT.arch.passed;
  for (const s of SITE)
    s.bars = [GOLD, BLUE].map((color) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1, 24).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.25, transparent: true }));
      b.position.set(s.x, surf(s.x, s.z), s.z);
      soft_.push([b.material, 0.92]);
      world.add(b);
      return b;
    });

  // one figure for every 50 passes: it meets the crossing in the week it was counted, and the way it comes is drawn in
  const rand = (() => {
    let s = 191;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const walkers = [];
  SITE.forEach((s) => {
    const ways = S.ways[s.k].map((p) => {
      const len = [0];
      for (let i = 1; i < p.length; i++) len.push(len[i - 1] + hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
      const door = p.reduce((b, q, i) => (hypot(q[0] - s.x, q[1] - s.z) < hypot(p[b][0] - s.x, p[b][1] - s.z) ? i : b), 0);
      return { p, len, door: len[door], end: len.at(-1) };
    });
    let owe = [0, 0];
    s.seen.forEach((n, w) =>
      [s.through[w], n - s.through[w]].forEach((v, back) => {
        for (owe[back] += v / EACH; owe[back] >= 0.5; owe[back]--) {
          const way = ways[floor(rand() * ways.length)],
            to = rand() < 0.5 ? 1 : -1,
            t = w + rand(),
            before = to > 0 ? way.door : way.end - way.door,
            after = back ? before : way.end - before;
          walkers.push({ way, to, t, back, a: t - before / SPEED, b: t + after / SPEED, gait: rand() });
        }
      }),
    );
  });
  walkers.sort((a, b) => a.a - b.a);
  const lines = Object.values(S.ways).flat();
  ribbon(lines.map((p) => drape(p, 0.05, 0.25)), 1.6, "c=vec3(.95,.55,.20);o=.13;");
  const spot = ({ p, len }, d) => {
    let lo = 0,
      hi = len.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      len[m] <= d ? (lo = m) : (hi = m);
    }
    const f = cl((d - len[lo]) / (len[hi] - len[lo] || 1));
    return [mix(p[lo][0], p[hi][0], f), mix(p[lo][1], p[hi][1], f)];
  };
  const N = 340,
    herd = makeHerd(N, { sun: SUN, haze: HAZE }),
    LP = new Float32Array(N * 4),
    lg = new THREE.BufferGeometry(),
    LU = { px: { value: 1 }, fade: { value: 1 }, ca: { value: new THREE.Color(GOLD) }, cb: { value: new THREE.Color(BLUE) } },
    glow = new THREE.Points(
      lg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: LU,
        vertexShader:
          "attribute vec4 at;uniform float px;varying float B,K;void main(){B=step(1.,at.w);K=fract(at.w)*1.02;vec4 v=modelViewMatrix*vec4(at.xyz,1.),p=projectionMatrix*v,e=projectionMatrix*vec4(v.xyz*max(.5,1.-.1*pow(length(v.xyz),-.25)),1.);p.z=e.z/e.w*p.w;gl_Position=p;gl_PointSize=px*44.*K;}",
        fragmentShader:
          "uniform vec3 ca,cb;uniform float fade;varying float B,K;void main(){vec2 q=(gl_PointCoord*2.-1.)*vec2(1.,2.2);float h=pow(max(0.,1.-length(q)),1.5);gl_FragColor=vec4(mix(ca,cb,B)*h*.75*fade,1.);\n#include <colorspace_fragment>\n}",
      }),
    );
  lg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  lg.setAttribute("at", new THREE.BufferAttribute(LP, 4));
  glow.frustumCulled = false;
  glow.renderOrder = 6;
  world.add(glow);
  scene.add(herd.mesh);
  let steps = 0;
  const figures = (T, ys, fade) => {
    let n = 0;
    for (const q of walkers) {
      if (q.a > T) break;
      if (q.b < T || n >= N) continue;
      const u = T - q.t,
        d = q.way.door + q.to * SPEED * (q.back ? -Math.abs(u) : u),
        [x, z] = spot(q.way, d),
        [xa, za] = spot(q.way, d - 0.12),
        [xb, zb] = spot(q.way, d + 0.12),
        here = min(1, (T - q.a) * 2.5, (q.b - T) * 2.5),
        y = surf(x, z) + 0.03;
      // one that does not go through swings round at the mouth
      const face = atan2(zb - za, xb - xa) + (q.to < 0 ? PI : 0) + (q.back ? PI * sm(-0.12, 0.12, u) : 0);
      LP.set([x, y, z, (q.back ? 1 : 0) + min(0.98, here)], 4 * n);
      herd.put(n, x, y * ys, z, here * 0.05 * hypot(x - cam.position.x, y * ys - cam.position.y, z - cam.position.z) ** 0.75, face, q.gait + steps * (0.95 + 0.1 * q.gait), 1);
      n++;
    }
    lg.setDrawRange(0, n);
    lg.attributes.at.needsUpdate = true;
    LU.px.value = (R.getPixelRatio() * innerHeight) / Math.tan((cam.fov * PI) / 360) / 2500;
    LU.fade.value = herd.uni.fade.value = fade;
    herd.uni.glow.value.set(GOLD);
    herd.show(fade > 0.01 ? n : 0);
    glow.visible = fade > 0.01;
    return n;
  };

  const near = await closeUp({ renderer: R, data: CL, url, load, surf, fence: S.road, haze: HAZE, parts: await parts });

  // names
  const LB = [],
    lab = (text, x, z, up, cls = "", when = () => true) => {
      const e = document.createElement("div");
      e.className = "lab " + cls;
      e.textContent = text;
      $("#labels").append(e);
      const o = { e, when, up, p: new V3(x, surf(x, z), z) };
      LB.push(o);
      return o;
    };
  SITE.forEach((s, i) => (s.label = lab("", s.x, s.z, 1, i ? "low" : "high", () => view !== "north")));
  {
    const e = S.under.find((u) => u.box);
    lab("Elk crossing and fence, 2019", ...e.xz, 0.55, "", () => view !== "north");
    // where two names would touch, the first one here stays
    const mid = S.wanted[S.wanted.length >> 1];
    lab("Crossings and fence wanted, miles 72 to 89", ...mid, 0.6, "gap", () => view === "north");
    for (const [n, p] of Object.entries(S.places)) lab(n, ...p, 0.45, /Peak/.test(n) ? "big" : "");
  }

  // views
  const VIEW = {
      herd: [
        [21.5, 14.5, 22.5],
        [6.2, 6.1, 5.2],
      ],
      north: [
        [21, 15.5, 5],
        [5.4, 6.2, -11],
      ],
    },
    STOPS = ["arch", "culvert", "elk"],
    LONG = [47, 36, 46],
    SAY = {
      herd: "Two ways under US 191, watched by cameras from February 2018 to July 2019. Each small deer stands for 50 passes. Gold went through. Blue did not.",
      north: "This is the herd's corridor, mapped from collared deer. It meets US 191 again north of town, where the state lists more crossings and fence as a top need.",
      arch: "The 2016 steel arch: 10 feet high and 15 feet wide. Of 22,947 passes on camera, 22,528 went through.",
      culvert: "The old culvert, 7 feet high. Of 5,900 passes, 2,830 went through. The others turned back or walked on by.",
      elk: "In 17 months, the cameras saw no elk go through the arch. This concrete box, 26 feet wide, was built in 2019, and cameras placed the next spring saw cow elk use it.",
    };
  let view = "",
    T = Q.has("w") ? +Q.get("w") : 0,
    playing = !Q.has("still") && !calm,
    fly = null,
    held = false,
    orb = [0, 0, 1],
    ys = 1;
  // the trip down to one crossing, the walk there and the way back up. c is 0 on the map and 1 on the ground
  const st = { i: 0, c: 0, ph: "", w: 0, d: 0, u: 1, next: null, p0: new V3(), q0: new V3(), hd: 0 };
  const onGround = () => STOPS.includes(view),
    press = (v) => document.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === v));
  function go(v, cut) {
    cut ||= calm;
    press(v);
    if (onGround() && st.c > 0.02 && !cut) {
      if (v === view && st.ph !== "up") Object.assign(st, { w: 0, d: 0, ph: st.c < 1 ? "down" : "walk" });
      else Object.assign(st, { ph: "up", next: v });
      return;
    }
    view = v;
    orb = [0, 0, 1];
    held = false;
    ys = world.scale.y = 1;
    ctl.enabled = !onGround();
    if (onGround()) {
      Object.assign(st, { i: STOPS.indexOf(v), c: cut ? 1 : 0, ph: cut ? "walk" : "down", w: 0, d: 0, u: cut ? 1 : 0, next: null, fresh: true });
      st.p0.copy(cam.position);
      st.q0.copy(ctl.target);
      fly = null;
      return;
    }
    const [p, q] = VIEW[v].map((a) => new V3(...a));
    if (innerWidth < innerHeight) p.lerp(q, -0.35);
    if (cut || !cam.position.lengthSq()) {
      cam.position.copy(p);
      ctl.target.copy(q);
      fly = null;
    } else fly = { u: 0, p0: cam.position.clone(), q0: ctl.target.clone(), p1: p, q1: q };
  }

  // the camera beside and behind the animals, in km
  function tour(g, w, d) {
    const km = (x, y, z) => new V3(g.x + x / 1000, (g.e0 + y) / 1000, g.z + z / 1000),
      from = (g.start ?? 19) + g.gone(d),
      [ax, az] = g.bed.at(from),
      a = g.arch;
    if (g.name === "culvert") {
      // from behind the ones that hang back, with the mouth of the culvert ahead
      const on = (u, v) => [a.x + a.ax * u - a.az * v, a.z + a.az * u + a.ax * v],
        q = sm(0, 13, w),
        [mx, mz] = on(-14, 0.4),
        k = 0.5 * q,
        [lx, lz] = [mix(ax, mx, k), mix(az, mz, k)],
        [ex, ez] = on(mix(-39, -29.6, q), mix(-5.5, 0.7, q)),
        // a drag stops before the camera reaches the road fill or the wing fence
        turn = (orb[0] = cl(orb[0], -1, 1.2)),
        [dx, dz] = [ex - lx, ez - lz];
      let x = lx + (dx * cos(turn) - dz * sin(turn)) * orb[2],
        z = lz + (dx * sin(turn) + dz * cos(turn)) * orb[2];
      const over = max(0, g.inArch(x, z)[0] + 16);
      x -= over * a.ax;
      z -= over * a.az;
      return { eye: km(x, g.gy(x, z) + 1.4 + cl(orb[1], -0.4, 3), z), look: km(lx, g.gy(lx, lz) + 0.9, lz) };
    }
    const big = g.big,
      back = sm(7, 17, w),
      [hx, hz] = g.bed.at(from - 2.4 * back * big),
      [bx, bz] = g.bed.at(from - (g.name === "elk" ? 15 : 10.6)),
      [fx, fz] = g.bed.at(from + 0.6),
      [cx, cz] = g.bed.at(from - 0.6),
      turn = atan2(fz - cz, fx - cx) + (g.side ?? 2.15) + orb[0],
      r = 6.2 * big * orb[2];
    let x = mix(hx + cos(turn) * r, bx, back),
      z = mix(hz + sin(turn) * r, bz, back);
    const [u, v] = g.inArch(x, z),
      room = a.span / 2 - 0.85;
    if (Math.abs(u) < a.length / 2 + 3 && Math.abs(v) > room) {
      if (back > 0.3) {
        const k = v - Math.sign(v) * room;
        x += k * a.az;
        z -= k * a.ax;
      } else {
        // a drag brings the camera nearer before it reaches the road fill
        const [u0, v0] = g.inArch(hx, hz),
          edge = Math.sign(u0) * (a.length / 2 + 3),
          k = max((Math.sign(v) * room - v0) / (v - v0), Math.abs(u0) > Math.abs(edge) ? (edge - u0) / (u - u0) : 0);
        x = mix(hx, x, k);
        z = mix(hz, z, k);
      }
    }
    const y = g.gy(x, z) + (1.35 - 0.1 * back) * mix(1, big, 0.6) + cl(orb[1], 0, 2) * (1 - back);
    return { eye: km(x, y, z), look: km(hx, g.gy(hx, hz) + 0.85 * big, hz) };
  }
  function follow(dt) {
    const g = near.stops[st.i],
      go_ = playing ? dt : 0;
    st.u = min(1, st.u + dt / 1.6);
    if (st.ph === "down") {
      st.c = min(1, st.c + (st.hold ? 0 : dt) / 6.5);
      if (st.c >= 1) st.ph = "walk";
    } else if (st.ph === "walk") {
      st.w += go_;
      st.d += go_ * (g.pace ?? 1.02);
      if (st.w > LONG[st.i] && !st.hold) Object.assign(st, { ph: "up", next: "herd" });
    } else {
      st.c = max(0, st.c - dt / 3.4);
      if (st.c <= 0) {
        const v = st.next;
        view = "";
        go(v);
        return;
      }
    }
    const { c } = st,
      e = ease(c),
      [mx, mz] = g.loc(st.d / 1000),
      [nx, nz] = g.loc(st.d / 1000 + 0.0004),
      x = g.x + mx / 1000,
      z = g.z + mz / 1000;
    world.scale.y = ys = 1 - (2 / 3) * sm(0.05, 0.5, c);
    const wide = surf(x, z) * ys,
      y = mix(wide, ((g.e0 + g.gy(mx, mz)) / 1000) * 3 * ys, sm(0.3, 0.8, c)),
      raw = atan2(nz - mz, nx - mx);
    st.hd = st.fresh ? raw : hypot(nx - mx, nz - mz) > 1e-3 ? turnTo(st.hd, raw, 1 - exp(-dt * 3)) : st.hd;
    st.fresh = false;
    const az = turnTo(PI / 2.6, st.hd + 2.15 + orb[0], sm(0.1, 0.95, c)),
      el = 0.72 * (1 - sm(0.35, 1, c)) + 0.1,
      r = exp(mix(Math.log(26), Math.log(0.0062 * g.big), e));
    ctl.target.set(x, y + 0.00072 * sm(0.5, 1, c), z);
    cam.position.set(x + cos(az) * cos(el) * r, y + sin(el) * r + 0.0004 * c, z + sin(az) * cos(el) * r);
    if (c > 0.5) cam.position.y = max(cam.position.y, ((g.e0 + g.gy((cam.position.x - g.x) * 1000, (cam.position.z - g.z) * 1000)) / 1000) * 3 * ys + 0.0007);
    else cam.position.y = max(cam.position.y, surf(cam.position.x, cam.position.z) * ys + 0.05);
    if (c > 0.78) {
      const s = tour(g, st.w, st.d),
        u = sm(0.78, 1, c);
      cam.position.lerp(s.eye, u);
      ctl.target.lerp(s.look, u);
    }
    if (st.u < 1) {
      const u = ease(st.u);
      ctl.target.lerpVectors(st.q0, ctl.target.clone(), u);
      cam.position.lerpVectors(st.p0, cam.position.clone(), u);
    }
    scene.fog.density = 0.0055 + 0.02 * c;
    cam.near = max(0.02, min(0.05, r * 0.5));
    cam.updateProjectionMatrix();
    cam.lookAt(ctl.target);
  }

  const cv = $("#tl canvas"),
    cx = cv.getContext("2d");
  function chart() {
    const w = cv.clientWidth,
      h = cv.clientHeight,
      r = min(2, devicePixelRatio);
    if (!w) return;
    cv.width = w * r;
    cv.height = h * r;
    cx.setTransform(r, 0, 0, r, 0, 0);
    // both crossings share one scale: the arch goes up from the line, the culvert down
    const W = w / WEEKS,
      low = max(...CT.culvert.seen),
      k = (h - 23) / (max(...CT.arch.seen) + low),
      base = max(...CT.arch.seen) * k + 2;
    for (let i = 0; i < WEEKS; i++) {
      const x = i * W,
        b = max(1, W - 1.5);
      cx.globalAlpha = i <= T ? 0.96 : 0.36;
      for (const [s, up] of [
        [CT.arch, -1],
        [CT.culvert, 1],
      ]) {
        const a = s.through[i] * k,
          c = (s.seen[i] - s.through[i]) * k;
        cx.fillStyle = GOLD;
        cx.fillRect(x, base + (up > 0 ? 1.5 : -a), b, a);
        cx.fillStyle = BLUE;
        cx.fillRect(x, base + (up > 0 ? 1.5 + a : -a - c), b, c);
      }
    }
    cx.globalAlpha = 0.5;
    cx.fillStyle = "#f6efe3";
    cx.fillRect(0, base, w, 1);
    cx.globalAlpha = 0.85;
    cx.font = "600 11.5px Bahn";
    let last = -99;
    for (const [i, s] of [
      [0, "Feb 2018"],
      [13, "May"],
      [26, "Aug"],
      [39, "Nov"],
      [48, "Jan 2019"],
      [61, "Apr"],
      [74, "Jul"],
    ])
      if (i * W > last && i * W + cx.measureText(s).width < w + 14) {
        const x = min(i * W, w - cx.measureText(s).width);
        cx.fillText(s, x, h - 4);
        last = x + cx.measureText(s).width + 8;
      }
  }
  const lens = () => (innerWidth / innerHeight < 1 ? 56 : 38);
  function size() {
    R.setSize(innerWidth, innerHeight);
    cam.aspect = innerWidth / innerHeight;
    cam.fov = lens();
    cam.updateProjectionMatrix();
    RES.value.set(innerWidth, innerHeight);
    clearOf();
    chart();
  }
  // the Monday of each week, near enough for a month name
  const month = (i) => new Date(Date.UTC(CT.weeks[i][0], 0, 4 + 7 * (CT.weeks[i][1] - 1))).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const P3 = new V3();
  let was = -1,
    told = "",
    boxes = [];
  // the parts of the screen a name on the map must not cover
  const clearOf = () => {
    boxes = ["#back", "#date", "#nav", "#say", "#row", "#use", "#key", "#tl"].map((q) => $(q).getBoundingClientRect()).filter((b) => b.width);
    for (const l of LB) l.half = l.e.offsetWidth / 2;
  };
  function draw(dt) {
    if (onGround()) follow(dt);
    const low = onGround() && st.c > 0.02,
      c = onGround() ? st.c : 0;
    if (playing) {
      sky.now.value += dt;
      steps += dt * 1.15;
    }
    if (!onGround()) {
      ys = world.scale.y = 1;
      scene.fog.density = 0.0055;
      cam.near = 0.05;
      cam.updateProjectionMatrix();
      if (fly) {
        fly.u = min(1, fly.u + dt / 2.6);
        const e = ease(fly.u);
        cam.position.lerpVectors(fly.p0, fly.p1, e);
        cam.position.y += sin(PI * e) * 2.5;
        ctl.target.lerpVectors(fly.q0, fly.q1, e);
        if (fly.u >= 1) fly = null;
      }
      ctl.autoRotate = view === "herd" && !fly && playing && !held;
      ctl.autoRotateSpeed = -0.16;
      ctl.update();
      cam.position.y = max(cam.position.y, surf(cam.position.x, cam.position.z) + 0.5);
    }
    BAND.value = cl(BAND.value + ((view === "north" ? 1 : 0) - BAND.value) * (1 - exp(-dt * 2.4)));
    cam.updateMatrixWorld();
    // the flat ground past the edge of the map stays below the land while its height settles to true scale
    under.position.y = 4.2 * ys;
    document.body.classList.toggle("near", c > 0.5);
    document.body.classList.toggle("north", view === "north");
    FADE.value = low ? 1 - sm(0.2, 0.55, c) : 1;
    const t = min(T, WEEKS - 0.001),
      wk = floor(t);
    figures(t, ys, (low ? 1 - sm(0.2, 0.34, c) : 1) * (1 - 0.75 * BAND.value));
    for (const s of SITE) {
      const a = max(0.001, upTo(s.sumIn, t) * TALL),
        b = max(0.001, upTo(s.sumOut, t) * TALL);
      s.bars[0].scale.y = a;
      s.bars[1].scale.y = b;
      s.bars[1].position.y = s.bars[0].position.y + a;
      s.label.up = a + b + 0.15;
      s.label.e.textContent = (s.k === "arch" ? "The arch: " : "Old culvert: ") + num(upTo(s.sumIn, t)) + " through" + (s.k === "arch" ? "" : ", " + num(upTo(s.sumOut, t)) + " not");
    }
    for (const [m, o] of soft_) m.opacity = o * FADE.value;
    if (wk !== was) {
      was = wk;
      const off = CT.off.arch.some(([y, w]) => y === CT.weeks[wk][0] && w === CT.weeks[wk][1]);
      $("#day").textContent = month(wk);
      const none = !off && wk < 74 && !CT.arch.seen[wk] && !CT.culvert.seen[wk];
      $("#n").textContent = none ? "No deer on camera this week" : off || wk > 73 ? "No cameras at the arch this week" : num(CT.arch.through[wk]) + " passes through the arch this week";
      $("#m").textContent = none ? "" : num(CT.culvert.through[wk]) + " of " + num(CT.culvert.seen[wk]) + " through the old culvert";
      $("#scrub").setAttribute("aria-valuetext", month(wk) + ", " + $("#n").textContent + ". " + $("#m").textContent);
      clearOf();
      chart();
    }
    $("#scrub").value = T / WEEKS;
    const key = onGround() && st.ph === "up" ? "herd" : view;
    if (key !== told && SAY[key]) ($("#say").textContent = SAY[(told = key)]), clearOf();
    const seen = [];
    for (const l of LB) {
      P3.copy(l.p);
      P3.y = (P3.y + l.up) * ys;
      P3.project(cam);
      const px = max(l.half + 6, min(innerWidth - l.half - 6, ((P3.x + 1) / 2) * innerWidth)),
        py = ((1 - P3.y) / 2) * innerHeight,
        off =
          !l.when() ||
          c > 0.3 ||
          P3.z > 1 ||
          Math.abs(P3.x) > 1.02 ||
          P3.y < -0.6 ||
          P3.y > 0.95 ||
          boxes.some((b) => px + l.half > b.left - 6 && px - l.half < b.right + 6 && py > b.top - 4 && py - 20 < b.bottom + 4) ||
          seen.some(([x, y]) => Math.abs(x - px) < 190 && Math.abs(y - py) < 26);
      if (!off) seen.push([px, py]);
      l.e.style.opacity = off ? 0 : 1;
      if (!off) l.e.style.transform = `translate(-50%,-100%) translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`;
    }
    for (const o of world.children) if (o.material?.map !== tex) o.visible = !(low && c > 0.6) && (o !== glow || glow.visible);
    coarse(low && c > 0.62);
    R.autoClear = true;
    R.render(scene, cam);
    if (low) {
      near.frame(st.i, st.d / 1000, dt, cam.position, ctl.target, ys, playing && st.ph === "walk", innerHeight, R.getPixelRatio());
      near.cam.quaternion.copy(cam.quaternion);
      Object.assign(near.cam, { fov: cam.fov, aspect: cam.aspect });
      near.cam.updateProjectionMatrix();
      R.autoClear = false;
      R.clearDepth();
      R.toneMapping = THREE.NeutralToneMapping;
      R.render(near.scene, near.cam);
      R.toneMapping = THREE.NoToneMapping;
      R.autoClear = true;
    }
  }

  let grab = null;
  const el = R.domElement;
  el.addEventListener("pointerdown", (e) => {
    if (!onGround()) return;
    grab = [e.clientX, e.clientY];
    el.setPointerCapture(e.pointerId);
  });
  addEventListener("pointerup", () => (grab = null));
  el.addEventListener("pointermove", (e) => {
    if (!grab || !onGround()) return;
    orb[0] += (e.clientX - grab[0]) * 0.006;
    orb[1] = cl(orb[1] + (e.clientY - grab[1]) * 0.006, -0.5, 2.4);
    grab = [e.clientX, e.clientY];
  });
  el.addEventListener(
    "wheel",
    (e) => {
      if (!onGround()) return;
      e.preventDefault();
      orb[2] = cl(orb[2] * exp(e.deltaY * 0.001), 0.55, 3);
    },
    { passive: false },
  );
  ctl.addEventListener("start", () => {
    fly = null;
    held = true;
  });
  const setPlay = (v) => {
    playing = v;
    $("#play").textContent = v ? "Pause" : "Play";
  };
  $("#play").onclick = () => setPlay(!playing);
  document.querySelectorAll("[data-v]").forEach((b) => (b.onclick = () => go(b.dataset.v)));
  $("#scrub").oninput = (e) => (T = min(WEEKS - 0.001, +e.target.value * WEEKS));
  addEventListener("resize", size);

  const advance = (dt) => {
    if (playing && !onGround()) {
      T += dt * PACE;
      if (T >= WEEKS) T = 0;
    }
    draw(dt);
  };
  // drop resolution a little if a machine cannot keep up
  let last = 0,
    load_ = 16,
    res = 1,
    wait = 0,
    frozen = false;
  function tick(ms) {
    const dt = min(0.1, (ms - last) / 1000);
    if (document.visibilityState === "visible" && ms - last < 400) load_ += (ms - last - load_) * 0.05;
    last = ms;
    if (!frozen && ++wait > 90) {
      wait = 0;
      const r = load_ > 23.5 && res > 0.65 ? res - 0.12 : load_ < 18 && res < 1 ? min(1, res + 0.06) : res;
      if (r !== res) {
        res = r;
        R.setPixelRatio(min(devicePixelRatio, 1.75) * res);
        size();
      }
    }
    if (!frozen) advance(dt);
    requestAnimationFrame(tick);
  }
  await document.fonts.load("600 12px Bahn");
  show();
  size();
  go(Q.get("view") || "herd", true);
  setPlay(playing);
  draw(0);
  if (Q.has("still") || Q.has("test"))
    globalThis.__deer = {
      draw,
      go,
      setPlay,
      st,
      near,
      cam,
      ctl,
      walkers,
      step: advance,
      freeze(ratio = 1) {
        frozen = true;
        R.setPixelRatio(ratio);
        size();
      },
      map(v, t, p, q) {
        go(v, true);
        T = t;
        setPlay(false);
        if (p) cam.position.set(...p);
        if (q) ctl.target.set(...q);
        BAND.value = v === "north" ? 1 : 0;
        draw(0);
      },
      close(i, c = 1, w = 0, o) {
        go(STOPS[i], true);
        BAND.value = 0;
        Object.assign(st, { hold: true, c, ph: c < 1 ? "down" : "walk" });
        setPlay(true);
        for (let k = 0; k < w * 30; k++) {
          follow(1 / 30);
          near.frame(st.i, st.d / 1000, 1 / 30, cam.position, ctl.target, ys, true);
        }
        setPlay(false);
        if (o) orb = o;
        draw(0);
      },
      info: () => R.info.render,
      res: () => [res, load_],
    };
  requestAnimationFrame((ms) => {
    last = ms;
    tick(ms);
  });
}
