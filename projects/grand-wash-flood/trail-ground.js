// The ground, rock and plants along the whole trail. The heights are USGS lidar. trail-carve.js turns them into the shapes drawn here,
// in 64 m pieces: fine ones near the camera and coarse ones farther off. Rock color, joints, beds and stains come from rock.js and soil, gravel
// and stones from slope.js; they are drawn in. The rock changes along the trail as USGS Professional Paper 363, plate 1, maps it: red
// Wingate Sandstone by the upper trailhead, ledges of the Kayenta Formation from the first bends, and pale Navajo Sandstone over them. The
// layers dip northeast, so from the Narrows to the Fremont River the walls are Navajo Sandstone down to the floor.
import * as THREE from "three";
import { DATA as D } from "./data.js";
import { rockShader, SOAK } from "./rock.js";
import { plantTrail } from "./ground.js";
import { seal } from "./plants.js";
import { DIRT, boulder, cobble, fallenLog, rockSkin, tint } from "./slope.js";
import { gn as gnj } from "./rock-shape.js";
import { begin, piece } from "./trail-carve.js";
import { CUTS, outside, trailLand } from "./trail-land.js";
import { rnd } from "./twigs.js";
const { min, max, floor, hypot, abs, sin, cos } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  V3 = THREE.Vector3,
  HERE = [1000, 800]; // from this frame to the one rock.js keeps its bed heights in

export async function makeTrailGround(C) {
  const { S, T, Q, U: U0, STACK, ROCK, ROCKS, NOISE, DIRT_T, AN, cam, hemi, sun } = C,
    [L, aerial] = await Promise.all([trailLand(T), new THREE.TextureLoader().loadAsync(D + "trail_aerial.webp")]),
    { J, X0, Y1, NX, NY, T: TS } = T,
    count = J.tiles.length;
  aerial.colorSpace = THREE.SRGBColorSpace;
  aerial.anisotropy = AN;

  // ---- how the ground is drawn
  const U = {
      ...T.U,
      stack: STACK,
      rocks: ROCKS,
      dirtT: DIRT_T,
      soak: SOAK,
      uWet: U0.wet,
      aerial: { value: aerial },
      skyL: { value: new THREE.Color() },
      sunL: { value: new THREE.Color() },
      sunD: { value: new THREE.Vector3(0, 1, 0) },
      fogC: { value: S.fog.color },
      fogD: { value: 0 },
    },
    vertexShader =
      T.GLSL +
      `attribute vec4 lit,lay;attribute vec2 mark;varying vec3 vW,vNo,vS;varying vec4 vLay;varying float vE,vOver;varying vec2 vMark;
void main(){vec4 w=modelMatrix*vec4(position,1.);vW=vec3(w.x,-w.z,w.y);vNo=vec3(normal.x,-normal.z,normal.y);vS=vec3(lit.x,-lit.z,lit.y);vE=max(lit.w,0.);vLay=lay;vMark=vec2(mark.x*5.-2.,trM-700.-mark.y*200.);
float l=trWater(vW.xy).x;vOver=l<-90.?30.:min(vW.z-l,30.);gl_Position=projectionMatrix*viewMatrix*w;}`,
    skin = (far) =>
      new THREE.ShaderMaterial({
        uniforms: U,
        vertexShader,
        fragmentShader:
          NOISE +
          ROCK +
          rockShader(HERE, { loose: [211, 221], trail: 1 }) +
          DIRT +
          `uniform sampler2D aerial;uniform float uWet,fogD;uniform vec3 skyL,sunL,sunD,fogC;varying vec3 vW,vNo,vS;varying vec4 vLay;varying float vE,vOver;varying vec2 vMark;
void main(){vec3 nn=normalize(vNo),eye=cameraPosition-vec3(vW.x,vW.z,-vW.y);float dist=length(eye);vec2 gp=vW.xy;float up=vLay.a*12.75,rill=vLay.r;
  float nav=smoothstep(212.,226.,bedOf(vW)),steep=1.-smoothstep(mix(.66,.76,nav),mix(.82,.90,nav),nn.z+.10*(gn(gp*.7)-.5));steep=max(steep,slick(vW,nn)*${far ? "1." : "smoothstep(1.5,4.,up)"});
  vec3 wx=dFdx(vW),wy=dFdy(vW),wall=vec3(0.),flo=vec3(.5,.33,.25);vec2 f2=vec2(0.);vec4 gg=vec4(wx.xy,wy.xy);
  if(steep>.004)wall=rockFace(vW,nn,dist);
  ${
    far
      ? `vec3 aer=texture2D(aerial,vec2((gp.x-(${X0}.))/${NX * TS}.,1.-(${Y1}.-gp.y)/${NY * TS}.)).rgb*vec3(1.12,.95,.82)*1.12;
  float in_=step(max(abs(gp.x-${X0 + (NX * TS) / 2}.)-${(NX * TS) / 2 - 2}.,abs(gp.y-${Y1 - (NY * TS) / 2}.)-${(NY * TS) / 2 - 2}.),0.);
  vec3 bare=mix(vec3(.52,.38,.29),vec3(.43,.27,.20),smoothstep(.35,.65,gn(gp*.004)*.6+gn(gp*.017)*.4));aer=mix(bare,aer,in_);
  flo=aer;wall=mix(wall,aer*1.15,.35);`
      : `if(steep<.99){vec2 fa=vec2(0.),fb=fa;float out_=smoothstep(.30,.85,up+.35*(gn(gp*.5)-.5)+.25*(gn(gp*.13+4.)-.5));
    if(out_<.99){flo=washBed(gp,.06+.94*vLay.g*vLay.g,vLay.b*.28,gg,fa)*mix(vec3(.96,.87,.78),vec3(.95,.90,.82),nav)*(1.-.22*rill)*mix(1.,.56+.84*dtH,.75*smoothstep(40.,8.,dist));}
    if(out_>.01)flo=mix(flo,slopeSoil(vW,nn,rill,.9-.35*nav,gg,fb)*mix(vec3(1.08,1.14,1.08),vec3(1.24,1.60,1.52),nav),out_);f2=mix(fa,fb,out_)*(1.-steep)*1.35;
    // banks cut by earlier floods show their layers of sand and gravel
    float bank=smoothstep(.05,.20,1.-nn.z)*smoothstep(.12,.4,up)*smoothstep(3.4,2.,up);if(bank>.01){float k=vW.z*6.5+gn(gp*.35)*2.2;flo*=mix(vec3(1.),mix(vec3(.60,.54,.50),vec3(1.16,1.10,1.04),smoothstep(.25,.7,gn(vec2(k,gn(gp*.12)*4.))*.7+gn(vec2(k*3.3,gn(gp*.9)*2.))*.3)),bank);}}`
  }
  vec3 col=mix(flo,wall,steep);
  // once the water has been at its highest and drops, it leaves the ground and the foot of the walls wet and coated with silt
  float was=smoothstep(-.06,.10,vMark.x+.22*(gn(gp*1.7)-.5))*smoothstep(0.,3.,vMark.y);
  col=mix(col,mix(vec3(.40,.245,.175),vec3(.50,.325,.235),gn(gp*.8))*(.75+.5*dtH),was*mix(.25+.55*smoothstep(.25,.6,gn(gp*.45)*.6+gn(gp*2.3)*.4),.38,steep));
  // damp ground: everything under rain, and a dark band just above the water
  float over=vOver-.3*gn(gp*1.3)-.12,damp=max(uWet*mix(.75,1.,smoothstep(.2,.9,nn.z)),max(1.-smoothstep(0.,.4,over),was*.85));
  col*=mix(vec3(1.),mix(vec3(.76,.69,.66),vec3(.80,.77,.76),steep),damp);col=mix(col,rockSoak(col),steep);
  // light: the open sky this place sees, the glow between the walls, and what little sun comes through
  vec3 bend=rkN*steep+vec3(f2,0.),n2=normalize(nn+bend);float o=mix(1.,rkO,steep),E=vE*clamp(1.+(dot(n2,vS)-dot(nn,vS))/max(dot(nn,vS),.40),.35,1.6)*o;
  vec3 sky=skyL+sunL*max(dot(n2,sunD),0.)*smoothstep(.1,.5,vE);
  vec3 light=sky*E*(1.-.14*vE*vE)*vec3(1.42,1.36,1.27)+skyL*vec3(.62,.41,.27)*(.24*(1.-vE)+.03)*(.35+.65*o)*(1.-.35*uWet);
  vec3 c=col*light*.31831;
  vec3 V=normalize(vec3(eye.x,-eye.z,eye.y));rkGlint*=smoothstep(.34,.10,nn.z)*.5;c+=rockSheen(n2,V,vec3(0.,0.,1.),skyL*.31831*min(1.,vE*1.6))*steep;
  float fl=damp*(1.-steep);c+=skyL*.31831*fl*.10*pow(1.-clamp(dot(n2,V),0.,1.),4.)*vE;
  float d=dist*fogD;gl_FragColor=vec4(mix(fogC,c,exp(-d*d)),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      });
  const near = skin(false),
    far = skin(true);

  // ---- pieces of ground, made by two workers
  const land = {
      X0,
      Y1,
      NX,
      NY,
      T: TS,
      G: T.G,
      Z: T.Z,
      slot: T.slot,
      wide: T.wide,
      wx: J.wide[0],
      ws: J.wide[2],
      walls: L.walls,
      off: L.off,
      lay: L.lay,
      count,
      line: J.line,
      cuts: CUTS,
      hills: L.hills,
    },
    waits = new Map(),
    crew = [];
  let turn = 0,
    key = 0;
  try {
    for (let i = 0; i < 2; i++) {
      const w = new Worker(new URL("./trail-carve.js", import.meta.url), { type: "module" });
      w.busy = 0;
      w.onmessage = ({ data }) => {
        w.busy--;
        waits.get(data.key)?.(data.o);
        waits.delete(data.key);
      };
      w.onerror = (e) => {
        // no worker here: do the work on the page instead
        e.preventDefault();
        crew.length = 0;
        begin(land);
        for (const [k, f] of waits) f(piece(f.ask)), waits.delete(k);
      };
      w.postMessage({ begin: land });
      crew.push(w);
    }
  } catch {
    begin(land);
  }
  const make = (ask) =>
      new Promise((done) => {
        if (!crew.length) return done(piece(ask));
        const w = crew[turn++ % crew.length];
        done.ask = ask;
        waits.set(++key, done);
        w.busy++;
        w.postMessage({ key, ask });
      }),
    // how far each point is under the highest water, and the minute that comes, from the flood model
    marks = ({ P, A }) => {
      const m = new Uint8Array((P.length / 3) * 2);
      if (T.peakAt)
        for (let i = 0; i < m.length / 2; i++) {
          if (A[4 * i + 3] > 190) continue;
          const w = T.peakAt(P[3 * i], -P[3 * i + 2]);
          if (!w || w.depth < 0.03) continue;
          m[2 * i] = 255 * cl((w.level - P[3 * i + 1] + 2) / 5);
          m[2 * i + 1] = 255 * cl((w.time - 700) / 200);
        }
      return m;
    },
    mesh = (o, mat) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(o.P, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(o.Q, 4, true));
      g.setAttribute("lit", new THREE.BufferAttribute(o.S, 4, true));
      g.setAttribute("lay", new THREE.BufferAttribute(o.A, 4, true));
      g.setAttribute("mark", new THREE.BufferAttribute(marks(o), 2, true));
      g.setIndex(new THREE.BufferAttribute(o.I, 1));
      const b = (g.boundingBox = new THREE.Box3(new THREE.Vector3(...o.box.slice(0, 3)), new THREE.Vector3(...o.box.slice(3)))).expandByScalar(2);
      g.boundingSphere = b.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, mat);
      m.matrixAutoUpdate = false;
      S.add(m);
      return m;
    };
  const tiles = J.tiles.map(([i, j], t) => ({ t, x: X0 + (i + 0.5) * TS, y: Y1 - (j + 0.5) * TS, i0: i * TS, j0: j * TS, coarse: null, fine: null, wait: 0, seen: 1 }));
  const coarse = (p) => (p.wait = 1) && make({ i0: p.i0, j0: p.j0, n: 32, step: 2, lev: 4, mode: 0 }).then((o) => ((p.coarse = mesh(o, near)), (p.wait = 0), pick(p))),
    fine = (p) => (p.wait = 1) && make({ i0: p.i0, j0: p.j0, n: 64, step: 1, lev: 1.25, mode: 0 }).then((o) => ((p.fine = mesh(o, near)), (p.wait = 0), pick(p))),
    drop = (p) => {
      S.remove(p.fine);
      p.fine.geometry.dispose();
      p.fine = null;
    },
    pick = (p) => {
      if (p.fine) p.fine.visible = !!p.seen;
      if (p.coarse) p.coarse.visible = !!p.seen && !p.fine;
    };
  const outer = [];
  for (let j = 0; j < NY; j += 8)
    for (let i = 0; i < NX; i += 8) outer.push(make({ i0: i * TS, j0: j * TS, n: 64, step: 8, lev: 10, mode: 1 }).then((o) => o.I.length && mesh(o, far)));
  outer.push(make({ i0: L.hills.x - X0, j0: Y1 - L.hills.y, n: L.hills.w - 1, step: L.hills.s, lev: 1e9, mode: 2 }).then((o) => mesh(o, far)));

  // what to draw and at which detail, looked at again after each few steps
  const REACH = 260;
  let lx = 1e9,
    ly = 0,
    lz = 0;
  function look(force) {
    const x = cam.position.x,
      y = -cam.position.z,
      z = cam.position.y;
    if (!force && hypot(x - lx, y - ly, z - lz) < 4) return;
    lx = x;
    ly = y;
    lz = z;
    const at = T.line.near(x, y),
      p = T.line.at(at.s),
      // from the trail, the bends hide most of the canyon. The list of what shows was worked out ahead of time
      on = at.off < 11 && z - p.z < 9 ? [0, -10, 10].map((d) => L.seenFrom(at.s + d)) : null;
    for (const q of tiles) {
      q.d = hypot(max(0, abs(q.x - x) - 32), max(0, abs(q.y - y) - 32));
      q.seen = !on || q.d < 45 || on.some((f) => f(q.t));
      pick(q);
      if (q.fine && q.d > REACH + 160) drop(q), pick(q);
    }
    want();
  }
  function want() {
    if (waits.size > 5) return;
    const l = tiles.filter((q) => !q.wait && (!q.coarse || (!q.fine && q.d < REACH && q.seen))).sort((a, b) => (a.coarse ? 60 : 0) + a.d + (a.seen ? 0 : 900) - (b.coarse ? 60 : 0) - b.d - (b.seen ? 0 : 900));
    for (const q of l.slice(0, 8)) (q.coarse ? fine(q) : coarse(q)).then(() => waits.size < 3 && want());
  }
  // wait for what shows from the first place, and let the rest come in
  {
    const p = T.line.at(+(Q.get("s") || 0)),
      f = L.seenFrom(+(Q.get("s") || 0));
    cam.position.set(p.x, p.z + 1.7, -p.y);
    for (const q of tiles) {
      q.d = hypot(q.x - p.x, q.y - p.y);
      q.seen = f(q.t) || q.d < 90;
    }
    const first = tiles.filter((q) => q.seen).sort((a, b) => a.d - b.d);
    await Promise.all([...first.map(coarse), ...first.slice(0, 12).map((q) => fine(q))]);
  }

  // ---- loose rock. Its places are drawn in: cobbles on the bars, blocks at the feet of the walls
  const gray = new THREE.Color(),
    dim = (x, y) => 0.36 + 1.15 * L.skyAt(x, y) ** 0.8,
    stoneMat = (wood) =>
      rockSkin({
        NOISE,
        LEVEL: T.GLSL,
        ROCK,
        uniforms: { ...T.U, stack: STACK, uWet: U0.wet },
        over: "vW.z-trWater(vW.xy).x",
        soil: "vec3(.60,.435,.325)*dot(vColor.rgb,vec3(.92))",
        wood,
      }),
    stone = stoneMat(0),
    wood = stoneMat(1),
    M = new THREE.Matrix4(),
    qt = new THREE.Quaternion(),
    E = new THREE.Euler(),
    P = new V3(),
    Z = new V3(),
    spot = (v) => M.compose(P.set(v.x, (v.h ?? T.hAt(v.x, v.y)) - v.s * (v.dip ?? (v.s > 0.9 ? 0.13 : 0.05)), -v.y), qt.setFromEuler(E.set(v.tx || 0, v.r, v.tz || 0)), Z.set(v.s, v.sy ?? v.s, v.s)),
    // pale stone from the Navajo, redder where only the older beds stand over the wash
    hue = (k, s, x, y) => {
      const c = tint(k, s, 0.45 + 0.5 * sm(-700, -100, x)).multiplyScalar(dim(x, y));
      return c.lerp(gray.setRGB(c.g * 1.5, c.g * 1.18, c.g * 0.92), 0.65 * sm(-400, 100, x));
    },
    bar = (x, y) => gnj(x * 0.11 + 3, y * 0.13) * 0.6 + gnj(x * 0.4, y * 0.4 + 7) * 0.4,
    groups = [];
  const strewn = []; // the big ones, so the water can part around them
  {
    const block = [],
      logs = [],
      line = J.line;
    for (let k = 0; k < 26000; k++) {
      const q = line[floor(rnd(k, 1, 31) * line.length)],
        r = 4 + 66 * rnd(k, 2, 31),
        a = 6.2832 * rnd(k, 3, 31),
        x = q[0] + cos(a) * r,
        y = q[1] + sin(a) * r;
      if (outside(x, y) < 1) continue;
      const sl = T.slopeAt(x, y, 2),
        up = L.upAt(x, y);
      if (sl < 0.1 || sl > 0.95 || up > 11) continue;
      const gx = (T.hAt(x + 2, y) - T.hAt(x - 2, y)) / 4 / sl,
        gy = (T.hAt(x, y + 2) - T.hAt(x, y - 2)) / 4 / sl;
      if (T.hAt(x + gx * 15, y + gy * 15) - T.hAt(x, y) < 11 || T.line.near(x, y).off < 2.6) continue;
      const u = rnd(k, 4, 31),
        s = 0.45 + 3.3 * u ** 5;
      if (rnd(k, 9, 31) > (s > 1.4 ? 0.9 : 0.55)) continue;
      block.push({ x, y, s, r: 6.28 * rnd(k, 5, 31), tx: 0.8 * (rnd(k, 6, 31) - 0.5), tz: 0.8 * (rnd(k, 7, 31) - 0.5), c: hue(k, 32, x, y) });
    }
    // driftwood left by earlier floods lies along the banks
    for (let k = 0; k < 4000 && logs.length < 170; k++) {
      const q = T.line.at(rnd(k, 1, 35) * T.line.length),
        o = (rnd(k, 2, 35) - 0.5) * 34,
        x = q.x - q.dy * o,
        y = q.y + q.dx * o,
        up = L.upAt(x, y);
      if (outside(x, y) < 1 || up < 0.3 || up > 1.7 || abs(o) < 2.5 || T.slopeAt(x, y) > 0.4) continue;
      const s = 0.7 + 3.4 * rnd(k, 3, 35) ** 2.5;
      logs.push({ x, y, s, dip: -0.01, r: Math.atan2(q.dy, q.dx) + 1.1 * (rnd(k, 4, 35) - 0.5), c: new THREE.Color("#94897e").multiplyScalar(dim(x, y) * (0.75 + 0.4 * rnd(k, 5, 35))) });
    }
    for (const v of block) if (v.s > 0.9) strewn.push({ x: v.x, y: v.y, r: v.s * 0.5, top: T.hAt(v.x, v.y) + v.s * 0.36 });
    for (const [list, mat, forms] of [
      [block.filter((v) => v.s > 1.5), stone, [1, 5].map((i) => boulder(i, 2))],
      [block.filter((v) => v.s <= 1.5), stone, [3, 7].map((i) => boulder(i, 1))],
      [logs, wood, [fallenLog(1)]],
    ]) {
      const cells = new Map();
      list.forEach((v, i) => {
        const k = [i % forms.length, floor((v.x - X0) / 192), floor((Y1 - v.y) / 192)].join();
        (cells.get(k) || cells.set(k, []).get(k)).push(v);
      });
      cells.forEach((l, k) => {
        const o = new THREE.InstancedMesh(forms[+k.split(",")[0]], mat, l.length);
        l.forEach((v, i) => (o.setMatrixAt(i, spot(v)), o.setColorAt(i, v.c)));
        o.computeBoundingSphere();
        o.boundingSphere.radius += 2;
        o.at = l[0];
        o.tiles = [...new Set(l.map((v) => T.slot[floor((Y1 - v.y) / TS) * NX + floor((v.x - X0) / TS)]))];
        S.add(o);
        groups.push(o);
      });
    }
  }
  // small stones only near the camera. Each 4 m square of ground always holds the same ones
  const squares = new Map(),
    AROUND = 34,
    stock = [
      [cobble(1, 3), 260],
      [cobble(7, 2), 260],
      [cobble(2, 1), 2200],
      [cobble(8, 1), 2200],
      [cobble(13, 0), 7600],
    ].map(([g, n]) => {
      const o = new THREE.InstancedMesh(g, stone, n);
      o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      o.room = n;
      o.count = 0;
      o.frustumCulled = false;
      S.add(o);
      return o;
    }),
    square = (i, j) => {
      const id = i * 4096 + j;
      let l = squares.get(id);
      if (l) return l;
      l = [];
      const x0 = X0 + i * 4,
        y0 = Y1 - j * 4;
      if (outside(x0 + 2, y0 - 2) === 1 && T.slopeAt(x0 + 2, y0 - 2, 2) < 1.1)
        for (let k = 0; k < 64; k++) {
          const n = id * 67 + k,
            x = x0 + 4 * rnd(n % 9973, k, 61 + (id % 7)),
            y = y0 - 4 * rnd(n % 9967, k + 70, 62 + (id % 5)),
            up = L.upAt(x, y),
            coarse = 0.1 + 0.9 * sm(0.4, 0.66, bar(x, y)) * sm(0.02, 0.4, up) * (0.5 + 0.7 * gnj(x * 0.05 + 11, y * 0.06 + 2)),
            many = up < 2 ? 0.2 + 0.8 * coarse : 0.16 + 0.3 * sm(0.5, 0.7, gnj(x * 0.3, y * 0.3));
          if (up > 14 || rnd(n % 9941, k + 140, 63) > many || T.slopeAt(x, y, 0.7) > 0.9) continue;
          const u = rnd(n % 9929, k, 64),
            s = (0.055 + 0.17 * coarse ** 1.3) * (0.6 + 0.9 * u ** 3) + 0.4 * u ** 16;
          l.push({ s, x, y, h: T.hAt(x, y), k: k & 1, m: spot({ x, y, s, r: 6.28 * rnd(n % 9923, k, 65), tx: 0.5 * (rnd(k, id % 97, 66) - 0.5), tz: 0.5 * (rnd(k, id % 89, 67) - 0.5) }).toArray(), c: hue(n % 9907, 68, x, y).toArray() });
        }
      if (squares.size > 6000) squares.clear();
      squares.set(id, l);
      return l;
    };
  let px = 1e9,
    py = 0,
    pz = 0;
  const pebbles = () => {
    const x = cam.position.x,
      y = -cam.position.z,
      z = cam.position.y;
    if (hypot(x - px, y - py, z - pz) < 1.6) return;
    px = x;
    py = y;
    pz = z;
    for (const o of stock) o.count = 0;
    const n = Math.ceil(AROUND / 4),
      i0 = floor((x - X0) / 4),
      j0 = floor((Y1 - y) / 4);
    if (z - T.hAt(x, y) < 40)
      for (let j = j0 - n; j <= j0 + n; j++)
        for (let i = i0 - n; i <= i0 + n; i++)
          for (const v of square(i, j)) {
            const d = hypot(v.x - x, v.y - y, v.h - z);
            if (d > AROUND + 60 * (v.s - 0.1)) continue;
            const o = stock[d / v.s < 28 ? v.k : d / v.s < 95 ? 2 + v.k : 4];
            if (o.count >= o.room) continue;
            o.instanceMatrix.array.set(v.m, 16 * o.count);
            o.instanceColor.array.set(v.c, 3 * o.count++);
          }
    for (const o of stock) o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true;
  };

  // ---- plants, which lean in the water
  S.add(seal());
  const plants = plantTrail({ S, R: C.R, T, land: L, sheet: C.sheet, leaves: C.leaves, wind: C.wind, flood: { GLSL: T.GLSL, uniforms: T.U }, outside }),
    shows = (t) => t >= 0 && !!tiles[t].seen;

  return {
    land: L,
    strewn,
    plants,
    tiles,
    look,
    set(m, e) {
      U.sunD.value.set(e.sunD.x, -e.sunD.z, e.sunD.y);
      U.fogD.value = e.fogD;
    },
    step() {
      look();
      pebbles();
      plants.step(cam, shows);
      for (const o of groups) o.visible = hypot(o.at.x - cam.position.x, o.at.y + cam.position.z) < 480 && o.tiles.some(shows);
      // the storm view of the light: brighter for a moment in lightning
      U.skyL.value.copy(hemi.color).multiplyScalar(hemi.intensity);
      U.sunL.value.copy(sun.color).multiplyScalar(sun.intensity);
    },
  };
}
