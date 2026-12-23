// The ground, rock and plants along the whole trail. The heights are USGS lidar. trail-carve.js turns them into the shapes drawn here,
// in 64 m pieces: fine ones near the camera and coarse ones farther off. Rock color, joints, beds and stains come from rock.js and soil, gravel
// and stones from slope.js; they are drawn in. The rock changes along the trail as USGS Professional Paper 363, plate 1, maps it: red
// Wingate Sandstone by the upper trailhead, ledges of the Kayenta Formation from the first bends, and pale Navajo Sandstone over them. The
// layers dip northeast, so from the Narrows to the Fremont River the walls are Navajo Sandstone down to the floor.
import * as THREE from "three";
import { DATA as D } from "./data.js";
import { rockShader, SOAK } from "./rock.js";
import { DIRT } from "./slope.js";
import { begin, piece } from "./trail-carve.js";
import { CUTS, OUTSIDE, trailLand } from "./trail-land.js";
const { min, max, floor, hypot, ceil } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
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
      `attribute vec4 lit,lay;varying vec3 vW,vNo,vS;varying vec4 vLay;varying float vE,vOver;
void main(){vec4 w=modelMatrix*vec4(position,1.);vW=vec3(w.x,-w.z,w.y);vNo=vec3(normal.x,-normal.z,normal.y);vS=vec3(lit.x,-lit.z,lit.y);vE=max(lit.w,0.);vLay=lay;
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
          `uniform sampler2D aerial;uniform float uWet,fogD;uniform vec3 skyL,sunL,sunD,fogC;varying vec3 vW,vNo,vS;varying vec4 vLay;varying float vE,vOver;
void main(){vec3 nn=normalize(vNo),eye=cameraPosition-vec3(vW.x,vW.z,-vW.y);float dist=length(eye);vec2 gp=vW.xy;float up=vLay.a*12.75,rill=vLay.r;
  float nav=smoothstep(212.,226.,bedOf(vW)),steep=1.-smoothstep(mix(.66,.76,nav),mix(.82,.90,nav),nn.z+.10*(gn(gp*.7)-.5));steep=max(steep,slick(vW,nn)*${far ? "1." : "smoothstep(1.5,4.,up)"});
  vec3 wx=dFdx(vW),wy=dFdy(vW),wall=vec3(0.),flo=vec3(.5,.33,.25);vec2 f2=vec2(0.);vec4 gg=vec4(wx.xy,wy.xy);
  if(steep>.004)wall=rockFace(vW,nn,dist);
  ${
    far
      ? `vec3 aer=texture2D(aerial,vec2((gp.x-(${X0}.))/${NX * TS}.,1.-(${Y1}.-gp.y)/${NY * TS}.)).rgb*vec3(1.12,.95,.82)*1.12;
  float in_=step(max(abs(gp.x-${X0 + (NX * TS) / 2}.)-${(NX * TS) / 2 - 2}.,abs(gp.y-${Y1 - (NY * TS) / 2}.)-${(NY * TS) / 2 - 2}.),0.);
  vec3 bare=mix(vec3(.52,.37,.27),vec3(.42,.22,.15),smoothstep(.35,.65,gn(gp*.004)*.6+gn(gp*.017)*.4));aer=mix(bare,aer,in_);
  flo=aer;wall=mix(wall,aer*1.15,.35);`
      : `if(steep<.99){vec2 fa=vec2(0.),fb=fa;float out_=smoothstep(.30,.85,up+.35*(gn(gp*.5)-.5)+.25*(gn(gp*.13+4.)-.5));
    if(out_<.99)flo=washBed(gp,vLay.g,vLay.b,gg,fa)*mix(vec3(1.04,.94,.84),vec3(1.10,1.02,.90),nav)*(1.-.22*rill);
    if(out_>.01)flo=mix(flo,slopeSoil(vW,nn,rill,.9-.35*nav,gg,fb)*mix(vec3(1.08,1.14,1.08),vec3(1.24,1.60,1.52),nav),out_);f2=mix(fa,fb,out_)*(1.-steep)*1.1;}`
  }
  vec3 col=mix(flo,wall,steep);
  // damp ground: everything under rain, and a dark band just above the water
  float over=vOver-.3*gn(gp*1.3)-.12,damp=max(uWet*mix(.75,1.,smoothstep(.2,.9,nn.z)),1.-smoothstep(0.,.4,over));
  col*=mix(vec3(1.),mix(vec3(.76,.69,.66),vec3(.80,.77,.76),steep),damp);col=mix(col,rockSoak(col),steep);
  // light: the open sky this place sees, the glow between the walls, and what little sun comes through
  vec3 bend=rkN*steep+vec3(f2,0.),n2=normalize(nn+bend);float o=mix(1.,rkO,steep),E=vE*clamp(1.+(dot(n2,vS)-dot(nn,vS))/max(dot(nn,vS),.40),.35,1.6)*o;
  vec3 sky=skyL+sunL*max(dot(n2,sunD),0.)*smoothstep(.1,.5,vE);
  vec3 light=sky*E*vec3(1.42,1.36,1.27)+skyL*vec3(.62,.41,.27)*(.24*(1.-vE)+.03)*(.35+.65*o)*(1.-.35*uWet);
  vec3 c=col*light*.31831;
  vec3 V=normalize(vec3(eye.x,-eye.z,eye.y));c+=rockSheen(n2,V,vec3(0.,0.,1.),skyL*.31831*min(1.,vE*1.6))*steep;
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
    mesh = (o, mat) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(o.P, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(o.Q, 4, true));
      g.setAttribute("lit", new THREE.BufferAttribute(o.S, 4, true));
      g.setAttribute("lay", new THREE.BufferAttribute(o.A, 4, true));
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
      q.d = hypot(max(0, Math.abs(q.x - x) - 32), max(0, Math.abs(q.y - y) - 32));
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

  return {
    land: L,
    tiles,
    look,
    set(m, e) {
      U.sunD.value.set(e.sunD.x, -e.sunD.z, e.sunD.y);
      U.fogD.value = e.fogD;
    },
    step() {
      look();
      // the storm view of the light: brighter for a moment in lightning
      U.skyL.value.copy(hemi.color).multiplyScalar(hemi.intensity);
      U.sunL.value.copy(sun.color).multiplyScalar(sun.intensity);
    },
  };
}
