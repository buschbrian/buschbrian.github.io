// Flat and gently sloping ground for the trailhead and the canyon: soil, gravel, the dirt road, stones, ledges and a fallen log.
// Heights stay as the lidar has them. Everything finer is drawn in. The four ground scans are from Poly Haven (CC0).
// Grand Wash Road is drawn as dirt because the National Park Service called it a "dirt spur road" on its Scenic Drive page, last
// updated January 2, 2022 (web.archive.org/web/20220607172926/https://www.nps.gov/care/planyourvisit/scenicdrive.htm).
// The gravel in the parking area, the wheel paths and the puddles are drawn in. No source shows them.
import * as THREE from "three";
import { rnd } from "./twigs.js";
const { min, max, hypot, floor, round, sin, cos, sqrt, log2, abs, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  sm = (a, b, v) => {
    const t = cl((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  mix = (a, b, t) => a + (b - a) * t,
  fract = (v) => v - floor(v),
  V3 = THREE.Vector3,
  UP = new V3(0, 1, 0);

// the shader's noise again, so that stones and ledges land where the shader draws them
const gh = (x, y) => {
    let a = fract(x * 0.1031),
      b = fract(y * 0.1031),
      c = a;
    const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
    a += d;
    b += d;
    c += d;
    return fract((a + b) * c);
  },
  gn = (x, y) => {
    const i = floor(x),
      j = floor(y);
    let u = x - i,
      v = y - j;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    return mix(mix(gh(i, j), gh(i + 1, j), u), mix(gh(i, j + 1), gh(i + 1, j + 1), u), v);
  };

// four scans in one stack. Red and green hold the way the surface faces, blue its tone, alpha its height
export async function groundSheets(load) {
  const names = ["chips", "cobbles", "mud", "shards"],
    pics = await Promise.all(names.map((k) => load("tex/ground_" + k + ".webp"))),
    n = pics[0].image.width / 2,
    c = document.createElement("canvas"),
    d = new Uint8Array(n * n * 4 * names.length);
  c.width = c.height = 2 * n;
  const x = c.getContext("2d", { willReadFrequently: true });
  pics.forEach((p, l) => {
    x.drawImage(p.image, 0, 0);
    const a = x.getImageData(0, 0, 2 * n, 2 * n).data;
    for (let k = 0; k < 4; k++)
      for (let j = 0, o = l * n * n * 4 + k; j < n; j++)
        for (let i = 0, s = 4 * ((j + (k >> 1) * n) * 2 * n + (k & 1) * n); i < n; i++, o += 4, s += 4) d[o] = a[s];
  });
  const t = new THREE.DataArrayTexture(d, n, n, names.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return { value: t };
}

// needs NOISE first. g holds the screen steps of p, so the scans can be read inside a branch
export const DIRT = `uniform highp sampler2DArray dirtT;float dtH=.5; // how high the last bed of gravel stands here, for shade between the stones
vec4 one(float i,vec2 p,float size,vec4 g){g/=size;vec4 a=textureGrad(dirtT,vec3(p/size,i),g.xy,g.zw);a.xy=a.xy*2.-1.;return a;}
// the same scan twice, turned, so its repeat does not show
vec4 bed(float i,vec2 p,float size,vec4 g){mat2 m=mat2(.8,.6,-.6,.8);vec4 a=one(i,p,size,g),b=one(i,m*p*.83+size*.37,size,vec4(m*g.xy,m*g.zw)*.83);b.xy=b.xy*m;return mix(a,b,smoothstep(.3,.7,gn(p*1.3/size+i*7.)+(b.w-a.w)*.5));}
// x: height within one bed of rock, from 0 at its foot. y: how much of the bed stands clear of the soil here
vec2 shelf(vec3 w){vec2 p=w.xy;float q=(w.z+(gn(p*.05+3.)-.5)*2.6+(gn(p*.31)-.5)*.55)/1.9;return vec2(fract(q),smoothstep(.50,.62,gn(p*.11+floor(q)*13.7)));}
// red soil with flat broken stones, thin ledges along the slope, and small channels where rain runs
vec3 slopeSoil(vec3 w,vec3 n,float rill,float bare,vec4 g,out vec2 f){vec2 p=w.xy;float st=1.-n.z,a=gn(p*.045+9.),b=gn(p*.23+4.),c=gn(p*1.1+2.);
  float many=clamp(smoothstep(.36,.68,b*.6+a*.4)*.8+.45*smoothstep(.03,.25,st)+.25*rill,0.,1.)*bare;
  vec4 s=bed(0.,p,1.7,g),q=bed(3.,p,2.9,g),r=one(3.,mat2(.6,-.8,.8,.6)*p,15.,vec4(mat2(.6,-.8,.8,.6)*g.xy,mat2(.6,-.8,.8,.6)*g.zw));
  vec3 soil=mix(vec3(.385,.168,.110),vec3(.55,.320,.235),clamp(smoothstep(.3,.7,a*.45+b*.35+c*.2)*.75+.40*smoothstep(.05,.0,st),0.,1.))*(.38+1.95*s.z);
  float hue=smoothstep(.30,.75,q.z*.9+(c-.5)*.35),k=smoothstep(.66-.30*many,.76-.26*many,q.w)*smoothstep(.02,.3,many);
  vec3 col=mix(soil,mix(vec3(.42,.215,.150),vec3(.60,.43,.345),hue)*(.42+1.6*q.z),k*.92);
  float k2=smoothstep(.70-.22*many,.80-.20*many,r.w)*many;col=mix(col,mix(vec3(.45,.24,.17),vec3(.62,.455,.365),smoothstep(.25,.6,r.z))*(.40+1.7*r.z),k2*.8);col*=mix(1.,.50+1.05*r.w,.55*many);
  f=mix(s.xy*.9,q.xy*1.3,k)+r.xy*.7*k2;
  vec2 h=shelf(w);float on=h.y*smoothstep(.02,.07,st)*(1.-smoothstep(.30,.45,st))*bare;if(on>.01){float id=gn(vec2(floor((w.z+(gn(p*.05+3.)-.5)*2.6)/1.9)*3.1,7.));float edge=h.x+.09*(q.w-.5)+.08*(c-.5)+.05*(r.w-.5);on*=smoothstep(.25,.5,c*.5+r.w*.7);
    float face=smoothstep(.0,.03,edge)*(1.-smoothstep(.20,.25,edge)),top=smoothstep(.20,.26,edge)*(1.-smoothstep(.42,.62,edge+.25*(b-.5))),under=smoothstep(.90,.985,h.x);
    float beds=gn(vec2(w.z*17.+b*3.,gn(p*.6)*2.));vec3 pale=mix(vec3(.50,.29,.215),vec3(.66,.50,.42),smoothstep(.25,.6,id));
    col=mix(col,pale*vec3(.80,.70,.66)*(.55+.55*beds)*(.6+1.1*r.z),face*on);col=mix(col,pale*(.55+1.25*q.z),top*on*.85);col*=1.-.45*under*on;f=mix(f,vec2(beds-.5,r.x)*.5,max(face,top)*on*.6);}
  col*=1.-.13*smoothstep(.2,.7,rill);return col;}
// what the wash leaves: sand, then gravel, then cobbles as coarse goes from 0 to 1, and mud that cracks where water stood
vec3 washBed(vec2 p,float coarse,float mud,vec4 g,out vec2 f){float b=gn(p*.33+4.),c=gn(p*1.7+2.);vec4 s=bed(0.,p,1.5,g),q=bed(1.,p,1.9,g);
  vec3 col=mix(vec3(.57,.365,.270),vec3(.66,.475,.375),b)*(.45+1.6*s.z);f=s.xy*.7;
  float k=smoothstep(.95-.95*coarse,1.10-.90*coarse,q.w+.25*(c-.5)+.12);vec3 stone=mix(vec3(.50,.33,.255),mix(vec3(.68,.57,.48),vec3(.57,.50,.45),c),smoothstep(.18,.5,q.z+.3*(gn(p*7.)-.5)));
  col=mix(col,stone*(.30+1.35*q.z),k);f=mix(f,q.xy*1.4,k);dtH=mix(s.w,q.w,k);
  if(coarse>.35){vec4 r=one(1.,p.yx*vec2(1.,-1.),3.7,vec4(g.yx,g.wz)*vec4(1.,-1.,1.,-1.));float k2=smoothstep(1.02-.55*coarse,1.08-.52*coarse,r.w+.2*(b-.5));col=mix(col,mix(vec3(.54,.37,.29),vec3(.70,.585,.50),smoothstep(.2,.5,r.z))*(.30+1.15*r.z)*(.75+.5*s.z),k2);f=mix(f,vec2(-r.y,r.x)*1.2,k2);}
  if(mud>.01){vec4 m=bed(2.,p,1.8,g);float o=mud*(1.-k*.8);col=mix(col,mix(vec3(.52,.33,.245),vec3(.62,.42,.325),b)*(.25+1.0*smoothstep(.15,.8,m.w)*(.6+1.1*m.z)),o);f=mix(f,m.xy*.9,o);}return col;}
// a dirt road, graded and driven on: loose gravel, two packed wheel paths, and puddles while it is wet
vec3 graded(vec2 p,float wheel,float pool,float rim,float wet,vec4 g,out vec2 f,out float water){float a=gn(p*.13+2.),b=gn(p*.9+7.);vec4 s=bed(0.,p,1.3,g),q=bed(1.,p,.95,g);
  float pack=smoothstep(.16,.50,wheel+.16*(b-.5)+.14*(gn(p*5.3)-.5)+.12*(s.w-.45)),loose=smoothstep(.62,.80,q.w+.30*(1.-pack)+.25*(b-.5)-.22*pack);
  vec3 col=mix(vec3(.53,.335,.245),vec3(.61,.425,.325),clamp(a*.7+pack*.5,0.,1.))*(.50+1.45*mix(s.z,.345,pack*.55));col=mix(col,mix(vec3(.50,.33,.25),vec3(.64,.50,.41),smoothstep(.2,.6,q.z))*(.36+1.6*q.z),loose*.85);
  col*=mix(1.,.84,rim)*mix(.96,mix(1.10,.74,wet),pack);f=mix(s.xy*.6*(1.-.6*pack),q.xy*1.1,loose);
  float edge=pool+.42*(gn(p*.8+11.)-.5)+.24*(b-.5);water=smoothstep(.40,.50,edge+.10*(.4-s.w)-.2*loose)*smoothstep(.15,.5,wet);col=mix(col,col*.80,smoothstep(.05,.40,edge)*wet);f*=1.-water;return col;}
`;

// where rain runs. Each cell passes its water to a lower neighbor, picked partly by chance so channels do not run in straight lines
export function runoff(z, nx, ny) {
  const n = nx * ny,
    lo = z.reduce((a, b) => min(a, b), 1e9),
    q = new Int32Array(n);
  let hi = 0;
  for (let i = 0; i < n; i++) hi = max(hi, (q[i] = round((z[i] - lo) * 100)));
  const at = new Uint32Array(hi + 2),
    order = new Uint32Array(n),
    acc = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) at[q[i] + 1]++;
  for (let i = 0; i <= hi; i++) at[i + 1] += at[i];
  for (let i = 0; i < n; i++) order[at[q[i]]++] = i;
  const near = [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1];
  let seed = 7;
  for (let o = n - 1; o >= 0; o--) {
    const k = order[o],
      i = k % nx;
    if (!i || i === nx - 1 || k < nx || k >= n - nx) continue;
    let best = 0,
      to = -1;
    for (let e = 0; e < 8; e++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const v = (z[k] - z[k + near[e]]) * (e > 3 ? 0.707 : 1) * (0.25 + (1.5 * seed) / 0x7fffffff);
      if (v > best) {
        best = v;
        to = k + near[e];
      }
    }
    if (to >= 0) acc[to] += acc[k];
  }
  return acc;
}

// Grand Wash Road's center line, from OpenStreetMap, ending in the parking area
const ROAD = [
  [-256, -134], [-224, -131.5], [-192, -128.5], [-177, -124], [-159, -108], [-129, -81.6], [-110, -66], [-101, -52.7], [-95.4, -37.7],
  [-86.4, -7], [-78, 24], [-69.4, 54.7], [-60.7, 85.5], [-51.3, 116], [-46.6, 139.6], [-40.6, 163], [-33.3, 177.2], [-19, 184.9],
  [-2.8, 183], [11.3, 175.1], [30.5, 160.5], [42.4, 149.8], [51.7, 136.7], [59.4, 122.6], [71.5, 112], [84, 106.5],
]; // prettier-ignore
// adds to the picture of shade under plants: green for packed wheel paths, blue for channels and, on the road, puddles
export function wear(t, { gx, gy, rx0, ry1, H, worn, cars }) {
  const c = t.image,
    q = c.getContext("2d"),
    n = c.width / gx,
    X = (x) => (x - rx0) * n,
    Y = (y) => (ry1 - y) * n;
  q.globalCompositeOperation = "multiply";
  q.fillStyle = "#f00";
  q.fillRect(0, 0, c.width, c.height);
  q.globalCompositeOperation = "lighter";
  const small = document.createElement("canvas");
  small.width = gx;
  small.height = gy;
  const s = small.getContext("2d"),
    pic = s.createImageData(gx, gy),
    acc = runoff(H, gx, gy);
  for (let k = 0; k < acc.length; k++) {
    pic.data[4 * k + 2] = 255 * cl((log2(acc[k]) - 4.5) / 6) * (worn[4 * k] > 60 ? 0 : 1);
    pic.data[4 * k + 3] = 255;
  }
  s.putImageData(pic, 0, 0);
  q.drawImage(small, 0, 0, c.width, c.height);
  q.lineCap = q.lineJoin = "round";
  const line = (P, side, width, a) => {
    q.strokeStyle = `rgba(0,255,0,${a})`;
    q.lineWidth = width * n;
    q.beginPath();
    P.forEach(([x, y], i) => {
      const [ax, ay] = P[max(0, i - 1)],
        [bx, by] = P[min(P.length - 1, i + 1)],
        l = hypot(bx - ax, by - ay);
      x -= ((by - ay) / l) * side;
      y += ((bx - ax) / l) * side;
      if (!i) q.moveTo(X(x), Y(y));
      else q.lineTo(X(x), Y(y));
    });
    q.stroke();
  };
  const curve = new THREE.CatmullRomCurve3(ROAD.map(([x, y]) => new V3(x, y, 0))),
    long = curve.getSpacedPoints(420).map((p) => [p.x, p.y]);
  for (const [lane, a] of [
    [-1.3, 0.42],
    [1.2, 0.42],
    [0, 0.2],
  ])
    for (let k = 0; k < 2; k++) {
      const P = long.map(([x, y], i) => [x + 0.35 * (gn(i * 0.09, k * 9 + lane) - 0.5), y + 0.5 * (gn(i * 0.07, k * 7 + 40 + lane) - 0.5)]);
      for (const w of [-0.8, 0.8]) line(P, lane + w, 0.36, a);
    }
  // each parked car's way in, and a few that have left
  const turns = cars
    .filter((v) => hypot(v.position.x - 106, v.position.z + 103) < 34)
    .map((v) => [v.position.x, -v.position.z, v.rotation.y]);
  for (let k = 0; k < 14; k++) turns.push([88 + 38 * rnd(k, 1, 83), 97 + 15 * rnd(k, 2, 83), (rnd(k, 3, 83) - 0.5) * 1.2 + (k % 2 ? 1.6 : -1.6)]);
  turns.forEach(([x, y, r], k) => {
    const dx = cos(r) * (k % 3 ? 1 : -1),
      dy = sin(r) * (k % 3 ? 1 : -1),
      P = new THREE.CubicBezierCurve3(
        new V3(64, 117.5, 0),
        new V3(80 + 8 * rnd(k, 4, 83), 109 - 3 * rnd(k, 5, 83), 0),
        new V3(x - dx * 11, y - dy * 9, 0),
        new V3(x, y, 0),
      )
        .getSpacedPoints(40)
        .map((p) => [p.x, p.y]);
    for (const w of [-0.75, 0.75]) line(P, w, 0.3, 0.36);
  });
  // puddles stand in the wheel paths and the low middle of the parking area
  const pool = (x, y, a, b, turn, k) => {
    q.save();
    q.translate(X(x), Y(y));
    q.rotate(-turn);
    q.scale(a * n, b * n);
    const g = q.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(0,0,255,${k})`);
    g.addColorStop(0.5, `rgba(0,0,255,${k * 0.72})`);
    g.addColorStop(1, "rgba(0,0,255,0)");
    q.fillStyle = g;
    q.fillRect(-1, -1, 2, 2);
    q.restore();
  };
  for (let k = 0; k < 90; k++) {
    const i = 2 + floor(416 * rnd(k, 1, 85)),
      [x, y] = long[i],
      [u, v] = long[i + 1],
      r = Math.atan2(v - y, u - x),
      o = (k % 2 ? 1 : -1) * (0.6 + 1.5 * rnd(k, 2, 85));
    pool(x - sin(r) * o, y + cos(r) * o, 0.9 + 2.6 * rnd(k, 3, 85), 0.35 + 0.5 * rnd(k, 4, 85), r, 0.9);
  }
  for (let k = 0; k < 26; k++)
    pool(84 + 44 * rnd(k, 5, 85), 95 + 19 * rnd(k, 6, 85), 0.8 + 2.4 * rnd(k, 7, 85) ** 2, 0.5 + 1.1 * rnd(k, 8, 85) ** 2, 3 * rnd(k, 9, 85), 0.85);
  t.needsUpdate = true;
  return t;
}

// the canyon floor, one point a meter: red for channels, green for how coarse the gravel is, blue for mud, and alpha for the
// height above the lowest line, 6 m at most
export function washSheet(z, N, about) {
  const nx = (N.nx + 1) >> 1,
    ny = (N.ny + 1) >> 1,
    h = new Float32Array(nx * ny),
    d = new Uint8Array(nx * ny * 4);
  for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) h[k] = z[2 * j * N.nx + 2 * i] / 100;
  const acc = runoff(h, nx, ny);
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      const q = about(N.x0 + 2 * i * N.s, N.y0 + 2 * j * N.s, h[k]);
      d[4 * k] = 255 * cl((log2(acc[k]) - 4.5) / 6);
      d[4 * k + 1] = 255 * cl(q.coarse);
      d[4 * k + 2] = 255 * cl(q.mud);
      d[4 * k + 3] = 255 * cl(q.up / 6);
    }
  const t = new THREE.DataTexture(d, nx, ny, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// ---- stones. A block cut by planes, the way rock splits: few faces and hard edges
function carve(planes, { level = 0, rough = 0, seed = 1, worn = 0 } = {}) {
  const h = 1,
    keep = worn ? (p) => p.multiplyScalar(1 - (worn * max(0, p.length() - 0.36)) / p.length()) : (p) => p;
  let F = [
    [[h, -h, -h], [h, h, -h], [h, h, h], [h, -h, h]],
    [[-h, -h, h], [-h, h, h], [-h, h, -h], [-h, -h, -h]],
    [[-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h]],
    [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]],
    [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]],
    [[h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h]],
  ].map((f) => f.map((p) => new V3(...p))); // prettier-ignore
  for (const [n, d] of planes) {
    const cap = [],
      G = [];
    for (const f of F) {
      const o = [];
      f.forEach((a, i) => {
        const b = f[(i + 1) % f.length],
          p = a.dot(n) - d,
          q = b.dot(n) - d;
        if (p <= 0) o.push(a);
        if (p < 0 !== q < 0 && abs(p - q) > 1e-9) {
          const c = a.clone().lerp(b, p / (p - q));
          o.push(c);
          cap.push(c);
        }
      });
      if (o.length > 2) G.push(o);
    }
    const only = cap.filter((p, i) => cap.findIndex((q) => q.distanceToSquared(p) < 1e-10) === i);
    if (only.length > 2) {
      const m = only.reduce((s, p) => s.add(p), new V3()).divideScalar(only.length),
        u = only[0].clone().sub(m).normalize(),
        v = n.clone().cross(u);
      G.push(only.map((p) => [Math.atan2(p.clone().sub(m).dot(v), p.clone().sub(m).dot(u)), p]).sort((a, b) => a[0] - b[0]).map((e) => e[1]));
    }
    F = G;
  }
  const P = [],
    a = new V3(),
    b = new V3(),
    grit = (p) =>
      rough
        ? p
            .clone()
            .multiplyScalar(
              1 +
                rough *
                  (gn(p.x * 5 + seed, p.y * 9 + p.z * 5) +
                    0.7 * gn(p.z * 13 + 7, p.y * 29 + p.x * 11) +
                    0.9 * (gn(floor(p.y * 13 + 0.7 * gn(p.x * 3, p.z * 3)), seed) - 0.5) -
                    0.85),
            )
        : p,
    tri = (p, q, r, l) => {
      if (l) {
        const s = p.clone().lerp(q, 0.5),
          t = q.clone().lerp(r, 0.5),
          u = r.clone().lerp(p, 0.5);
        tri(p, s, u, l - 1);
        tri(s, q, t, l - 1);
        tri(u, t, r, l - 1);
        tri(s, t, u, l - 1);
      } else for (const v of [p, q, r]) P.push(...keep(grit(v).clone()).toArray());
    };
  for (const f of F) {
    const n = a.subVectors(f[1], f[0]).cross(b.subVectors(f[2], f[0]));
    if (n.y < -0.85 * n.length()) continue; // the side it lies on
    for (let i = 1; i < f.length - 1; i++) tri(f[0], f[i], f[i + 1], level);
  }
  return P;
}
const shape = (P) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
};
// turn each corner's direction part of the way to the mean of the faces that meet there
const soften = (g, k) => {
  const p = g.attributes.position,
    n = g.attributes.normal,
    v = new V3(),
    at = new Map(),
    key = (i) => [p.getX(i).toFixed(3), p.getY(i).toFixed(3), p.getZ(i).toFixed(3)].join();
  for (let i = 0; i < p.count; i++) (at.get(key(i)) || at.set(key(i), new V3()).get(key(i))).add(v.fromBufferAttribute(n, i));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(n, i).lerp(at.get(key(i)).clone().normalize(), k).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
};
// a flat angular stone about 1 m across. thick is its height
function slabPlanes(seed, thick, long = 1) {
  const m = 5 + floor(3 * rnd(1, seed, 5)),
    a0 = 6.28 * rnd(2, seed, 5),
    o = [
      [new V3(0.1 * (rnd(3, seed, 5) - 0.5), 1, 0.1 * (rnd(4, seed, 5) - 0.5)).normalize(), thick * 0.75],
      [new V3(0, -1, 0), thick * 0.35],
    ];
  for (let i = 0; i < m; i++) {
    const a = a0 + ((i + 0.7 * (rnd(i, seed, 6) - 0.5)) / m) * 2 * PI,
      n = new V3(cos(a) / long, 0.35 * (rnd(i, seed, 7) - 0.35), sin(a)),
      l = n.length();
    o.push([n.divideScalar(l), (0.34 + 0.16 * rnd(i, seed, 8)) / l]);
    if (rnd(i, seed, 9) < 0.55) o.push([new V3(cos(a) * 0.7, 1, sin(a) * 0.7).normalize(), thick * 0.55 + 0.22 * long]);
  }
  return o;
}
export const slab = (seed, thick = 0.2) => shape(carve(slabPlanes(seed, thick), { seed }));
// three thin beds, one set back on the next, broken along a front that faces +x
export function ledge(seed, level = 2) {
  const P = [];
  let y = -0.1;
  for (let k = 0; k < 3; k++) {
    const t = 0.1 + 0.13 * rnd(k, seed, 11),
      q = carve(slabPlanes(seed * 7 + k, t, 1.9), { level, rough: 0.09, seed: seed + k, worn: 0.12 }),
      dx = -0.1 * k + 0.1 * (rnd(k, seed, 12) - 0.5),
      dz = 0.5 * (rnd(k, seed, 13) - 0.5),
      s = 1 - 0.12 * k;
    // the long way runs along z
    for (let i = 0; i < q.length; i += 3) P.push(-q[i + 2] * s * 0.8 + dx, q[i + 1] + y, q[i] * s + dz);
    y += t * 0.92;
  }
  return soften(shape(P), 0.4);
}
export function boulder(seed, level = 1) {
  const o = [],
    tall = 0.3 + 0.2 * rnd(0, seed, 15);
  o.push([new V3(0.3 * (rnd(1, seed, 15) - 0.5), 1, 0.3 * (rnd(2, seed, 15) - 0.5)).normalize(), tall], [new V3(0, -1, 0), 0.24]);
  const a0 = 6.28 * rnd(3, seed, 15);
  for (let i = 0; i < 4; i++) {
    const a = a0 + ((i + 0.5 * (rnd(i, seed, 16) - 0.5)) / 4) * 2 * PI;
    o.push([new V3(cos(a), 0.35 * (rnd(i, seed, 17) - 0.4), sin(a)).normalize(), i % 2 ? 0.44 : 0.3 + 0.08 * rnd(i, seed, 18)]);
  }
  for (let i = 0; i < (level ? 12 : 6); i++)
    o.push([
      new V3(rnd(i, seed, 19) - 0.5, 0.7 * (rnd(i, seed, 20) - 0.25), rnd(i, seed, 21) - 0.5).normalize(),
      0.36 + 0.13 * rnd(i, seed, 22),
    ]);
  return level ? soften(shape(carve(o, { level, rough: 0.1, seed, worn: 0.13 })), 0.3) : shape(carve(o, { seed }));
}
// a stone the wash has carried: its corners are worn, but it keeps a few flat sides
export function cobble(seed, detail) {
  const g = new THREE.IcosahedronGeometry(1, detail),
    p = g.attributes.position,
    v = new V3(),
    size = [0.52, 0.17 + 0.13 * rnd(1, seed, 25), 0.32 + 0.15 * rnd(2, seed, 25)],
    cut = Array.from({ length: 13 }, (_, i) => [
      new V3(rnd(i, seed, 26) - 0.5, rnd(i, seed, 27) - 0.5, rnd(i, seed, 28) - 0.5).normalize(),
      0.56 + 0.26 * rnd(i, seed, 29),
    ]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of cut) {
      const e = v.dot(n) - d;
      if (e > 0) v.addScaledVector(n, -e * 0.96);
    }
    p.setXYZ(i, v.x * size[0], v.y * size[1] + size[1] * 0.35, v.z * size[2]);
  }
  g.computeVertexNormals();
  return soften(g, 0.5);
}
// a gray, split log about 1 m long, with the stubs of its branches. To use another log, change this one function
export function fallenLog(seed = 1) {
  const P = [],
    tube = (A, B, r0, r1, bow, sides, rings) => {
      const d = B.clone().sub(A),
        u = new V3().crossVectors(d, UP).normalize(),
        w = u.clone().cross(d).normalize(),
        at = (i, k) => {
          const t = i / rings,
            a = ((k % sides) / sides) * 2 * PI + t * 0.7,
            deep = 1 - 0.16 * (rnd(k % sides, seed, 31) > 0.62) - 0.08 * rnd(k % sides, i, 32),
            r = mix(r0, r1, t) * deep,
            jag = i === rings ? 0.05 * rnd(k % sides, seed, 33) : i ? 0 : -0.05 * rnd(k % sides, seed, 34);
          return A.clone()
            .addScaledVector(d, t + jag)
            .addScaledVector(u, cos(a) * r + bow * sin(t * PI))
            .addScaledVector(w, sin(a) * r);
        };
      for (let i = 0; i < rings; i++)
        for (let k = 0; k < sides; k++) {
          const [a, b, c, e] = [at(i, k), at(i, k + 1), at(i + 1, k), at(i + 1, k + 1)];
          for (const v of [a, c, b, c, e, b]) P.push(...v.toArray());
        }
      for (const [i, s] of [
        [0, 1],
        [rings, 0],
      ])
        for (let k = 0; k < sides; k++) for (const v of s ? [A, at(i, k), at(i, k + 1)] : [B, at(i, k + 1), at(i, k)]) P.push(...v.toArray());
    };
  tube(new V3(-0.5, 0.04, 0), new V3(0.5, 0.05, 0.03), 0.062, 0.036, 0.05, 15, 12);
  for (const [x, y, z, r, s] of [
    [0.1, 0.16, 0.15, 0.022, 0.16],
    [-0.16, 0.13, -0.12, 0.018, -0.1],
    [0.34, 0.12, -0.16, 0.016, 0.4],
    [0.42, 0.18, 0.12, 0.014, 0.52],
  ])
    tube(new V3(s - 0.04, 0.045, 0.03), new V3(x + 0.08, y, z), r, r * 0.45, 0.01, 6, 3);
  return shape(P);
}

// one skin for every loose rock. over: a shader line for the height above the water
export function rockSkin({ NOISE, LEVEL, ROCK, uniforms, over, wood = 0, soil = "vec3(.33,.155,.105)" }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.93 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      "varying vec3 vL,vM,vW,vG;varying float vF;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvec3 big=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));vL=position*big+fract(instanceMatrix[3].xzx*.137)*9.;vM=normal;vF=position.y*max(1.,big.y);vec4 wp=instanceMatrix*vec4(position,1.);vW=vec3(wp.x,-wp.z,wp.y);vG=mat3(instanceMatrix)*(normal/big);",
      );
    s.fragmentShader =
      NOISE +
      LEVEL +
      ROCK +
      "uniform float uWet;varying vec3 vL,vM,vW,vG;varying float vF;vec3 bend=vec3(0.);\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
      vec3 aw=pow(abs(normalize(vM)),vec3(4.));aw/=aw.x+aw.y+aw.z;float up=smoothstep(.30,.85,normalize(vG).y);
      ${
        wood
          ? "float gr=gn(vec2(vL.x*3.,atan(vL.z,vL.y)*9.+vL.z*60.))*.6+gn(vec2(vL.x*9.,vL.y*90.))*.4;diffuseColor.rgb*=.62+.75*gr;"
          : `float t=mix(1.,dot(tri(2.,vL/.9,aw),vec3(.333))/.38,.75)*mix(1.,dot(tri(0.,vL/3.1,aw),vec3(.333))/.115,.55),stain=gn(vL.xz*1.7+vL.y)*.6+gn(vL.xy*4.3)*.4,beds=gn(vec2(vL.y*21.+gn(vL.xz*1.3)*2.5,3.))*.6+gn(vec2(vL.y*6.5+vL.x*.5,vL.z*.4))*.4;
      // weathered tops are pale, and the beds show on the sides
      vec3 c=diffuseColor.rgb;c=mix(c*vec3(.92,.80,.74)*mix(.62,1.12,beds),c*1.06+vec3(.035,.028,.024),up);c=mix(c,vec3(dot(c,vec3(.33)))*vec3(1.12,.98,.90),.35*stain);diffuseColor.rgb=c*t*(.80+.40*stain);bend=(tri(3.,vL/.9,aw)*2.-1.)*vec3(1.,1.,0.);`
      }
      float foot=1.-smoothstep(-.02,.13,vF+.08*(gn(vL.xz*5.)-.5));diffuseColor.rgb=mix(diffuseColor.rgb,${soil},foot*.6);
      float damp=max(uWet,1.-smoothstep(.05,.4,${over}));diffuseColor.rgb*=mix(vec3(1.),vec3(.70,.63,.61),damp);`,
        )
        .replace("#include <normal_fragment_maps>", "normal=normalize(normal+bend*.5);")
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(.95,.45,damp);");
  };
  m.customProgramCacheKey = () => "loose" + wood + over;
  return m;
}
const lin = (c) => new THREE.Color(c),
  RED = ["#ad7259", "#a06650", "#b98468", "#98604d", "#bb8f76", "#a8745e"].map(lin),
  PALE = ["#c2a287", "#b8967b", "#cbb39b", "#ae8a72", "#bf9e88"].map(lin);
export const tint = (k, s, pale) => {
  const l = rnd(k, 1, s) < pale ? PALE : RED;
  return l[floor(l.length * rnd(k, 2, s))].clone().multiplyScalar(0.78 + 0.34 * rnd(k, 3, s));
};
const lie = (n, yaw, tip = 0, k = 0) =>
  new THREE.Quaternion()
    .setFromUnitVectors(UP, n)
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(tip * (rnd(k, 1, 44) - 0.5), yaw, tip * (rnd(k, 2, 44) - 0.5))));

// ---- the slope where the video was filmed. The lidar there is 8 m apart in this scene, so a finer sheet takes its place: it
// passes through the same heights, and adds steps, lumps and channels of 0.3 m or less
export const STAND = { x0: -384, x1: -264, y0: 52, y1: 172, at: [-344, 114] };
export function standGround(F, fz, fa) {
  const { x0, x1, y0, y1, at } = STAND,
    raw = (i, j) => fz[cl(j, 0, F.ny - 1) * F.nx + cl(i, 0, F.nx - 1)],
    cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))),
    cell = (x, y) => {
      const u = (x - F.x0) / F.s,
        v = (F.y1 - y) / F.s,
        i = floor(u),
        j = floor(v);
      return [i, j, u - i, v - j];
    },
    smooth = (x, y) => {
      const [i, j, u, v] = cell(x, y),
        r = [-1, 0, 1, 2].map((k) => cr(raw(i - 1, j + k), raw(i, j + k), raw(i + 1, j + k), raw(i + 2, j + k), u));
      return cr(...r, v);
    },
    // the two flat triangles the distant ground has here
    flat = (x, y) => {
      const [i, j, u, v] = cell(x, y),
        a = raw(i, j),
        b = raw(i + 1, j),
        c = raw(i, j + 1),
        d = raw(i + 1, j + 1);
      return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    },
    shelf = (x, y, z) => {
      const q = (z + (gn(x * 0.05 + 3, y * 0.05 + 3) - 0.5) * 2.6 + (gn(x * 0.31, y * 0.31) - 0.5) * 0.55) / 1.9,
        id = floor(q);
      return [q - id, sm(0.5, 0.62, gn(x * 0.11 + id * 13.7, y * 0.11 + id * 13.7)), id];
    },
    edge = (x, y) => sm(0, 9, min(x - x0, x1 - x, y - y0, y1 - y)),
    base = (x, y) => {
      const k = edge(x, y);
      return k < 1 ? mix(flat(x, y), smooth(x, y), k) : smooth(x, y);
    },
    height = (x, y) => {
      const z = base(x, y),
        [r, on] = shelf(x, y, z),
        step = ((r < 0.12 ? r / 0.12 : 1) - r) * 1.9 * 0.16 * on;
      return z + edge(x, y) * (step + 0.16 * (gn(x * 0.45, y * 0.45 + 9) - 0.5) + 0.06 * (gn(x * 1.7 + 5, y * 1.7) - 0.5));
    };
  // closer together near the camera
  const axis = (a, b, m, n) => {
      const k = 0.045,
        f = (v) => Math.asinh((v - m) * k * 4) / 1,
        A = f(a),
        B = f(b);
      return Float64Array.from({ length: n + 1 }, (_, i) => (i === 0 ? a : i === n ? b : m + Math.sinh(mix(A, B, i / n)) / (k * 4)));
    },
    n = 224,
    xs = axis(x0, x1, at[0], n),
    ys = axis(y0, y1, at[1], n),
    w = n + 1,
    Z = new Float32Array(w * w);
  for (let j = 0, k = 0; j < w; j++) for (let i = 0; i < w; i++, k++) Z[k] = height(xs[i], ys[j]);
  const acc = runoff(Z, w, w),
    P = new Float32Array(w * w * 3),
    A = new Float32Array(w * w),
    run = new Float32Array(w * w);
  for (let j = 1; j < n; j++)
    for (let i = 1; i < n; i++) {
      let v = 0;
      for (const o of [0, 0, -1, 1, -w, w]) v += log2(acc[j * w + i + o]) / 6;
      run[j * w + i] = v + log2((xs[i + 1] - xs[i - 1]) * (ys[j + 1] - ys[j - 1]) * 0.25);
    }
  for (let j = 0, k = 0; j < w; j++)
    for (let i = 0; i < w; i++, k++) {
      const rill = sm(3, 7.5, run[k]) * edge(xs[i], ys[j]),
        [r, on] = shelf(xs[i], ys[j], Z[k]),
        [ci, cj] = cell(xs[i], ys[j]);
      Z[k] -= 0.11 * rill;
      P[3 * k] = xs[i];
      P[3 * k + 1] = Z[k];
      P[3 * k + 2] = -ys[j];
      A[k] = (fa[cj * F.nx + ci] / 255) * (1 - 0.35 * rill) * (1 - 0.35 * on * sm(0.86, 0.99, r));
    }
  const pa = new THREE.BufferAttribute(P, 3),
    I = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * w + i;
      I.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
  const all = new THREE.BufferGeometry();
  all.setAttribute("position", pa);
  all.setAttribute("ao", new THREE.BufferAttribute(A, 1));
  all.setIndex(I);
  all.computeVertexNormals();
  // in 16 pieces, so what is out of view is not drawn
  const parts = [],
    q = n / 4;
  for (let b = 0; b < 4; b++)
    for (let a = 0; a < 4; a++) {
      const J = [],
        g = new THREE.BufferGeometry(),
        box = new THREE.Box3(),
        v = new V3();
      for (let j = b * q; j < (b + 1) * q; j++)
        for (let i = a * q; i < (a + 1) * q; i++) {
          const o = 6 * (j * n + i);
          for (let e = 0; e < 6; e++) {
            J.push(I[o + e]);
            box.expandByPoint(v.fromArray(P, 3 * I[o + e]));
          }
        }
      for (const k in all.attributes) g.setAttribute(k, all.attributes[k]);
      g.setIndex(J);
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      parts.push(g);
    }
  const inside = (x, y, m = 0) => x > x0 + m && x < x1 - m && y > y0 + m && y < y1 - m;
  // a tele view passes over this ground, but close to it. Round bounds would let thousands of stones through, so test boxes
  const meshes = [],
    see = new THREE.Frustum(),
    m = new THREE.Matrix4(),
    show = (cam) => {
      cam.updateMatrixWorld();
      see.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      for (const o of meshes) {
        if (!o.userData.box) {
          if (o.isInstancedMesh) o.computeBoundingBox();
          o.userData.box = o.boundingBox || o.geometry.boundingBox;
          o.frustumCulled = false;
        }
        o.visible = see.intersectsBox(o.userData.box);
      }
    };
  return { parts, height, base, shelf, inside, meshes, show };
}
const facing = (h, x, y, e = 0.6) => new V3(h(x - e, y) - h(x + e, y), 2 * e, h(x, y + e) - h(x, y - e)).normalize();

// flat stones, ledges and the log on the slope by the camera, and on the slopes that open the first two views
export function strew(stand, hAt) {
  const [cx, cy] = STAND.at,
    out = { ledge: [], slab: [], chip: [], log: [] },
    rock = (h, shelf, x, y, k, s, list, pale, dip, tip, flat = 1) => {
      const n = facing(h, x, y, max(0.3, s * 0.5));
      list.push({ x, y, h: h(x, y) - s * dip, q: lie(n.lerp(UP, 1 - flat).normalize(), 6.28 * rnd(k, 5, 45), tip, k), s, c: tint(k, 46, pale) });
    },
    shelves = (h, base, x, y, k, s) => {
      const z = base(x, y),
        [r, on, id] = stand.shelf(x, y, z);
      if (on < 0.45 || r > 0.16 || r < 0.02) return 0;
      const n = facing(h, x, y, 1.2),
        l = hypot(n.x, n.z);
      if (l < 0.16 || l > 0.68) return 0;
      const pale = gn(id * 3.1, 7) > 0.42;
      out.ledge.push({
        x,
        y,
        h: h(x, y) - s * 0.05,
        // +x of the form looks down the slope
        q: lie(n.clone().lerp(UP, 0.55).normalize(), Math.atan2(-n.z, n.x) + 0.7 * (rnd(k, 6, 47) - 0.5), 0.1, k),
        s,
        c: tint(k, 48, pale ? 0.85 : 0.12),
      });
      return 1;
    };
  const logs = [
      [-330, 120.6, 1.0, 3.8],
      [-317, 108.5, 1.9, 2.6],
    ],
    clear = (x, y, s) => logs.every((l) => hypot(x - l[0], y - l[1]) > l[3] * 0.55 + s * 0.7);
  // by the camera
  for (let k = 0, m = 0; k < 60000 && m < 420; k++) {
    const x = STAND.x0 + 4 + 112 * rnd(k, 1, 49),
      y = STAND.y0 + 4 + 112 * rnd(k, 2, 49),
      d = hypot(x - cx, y - cy);
    const s = 0.8 + 1.7 * rnd(k, 3, 49) ** 2;
    if (d < 2.6 || !clear(x, y, s)) continue;
    m += shelves(stand.height, stand.base, x, y, k, s);
  }
  for (let k = 0; k < 34000; k++) {
    const rr = 1.3 + 74 * rnd(k, 1, 51) ** 1.75,
      th = 6.2832 * rnd(k, 2, 51),
      x = cx + sin(th) * rr,
      y = cy + cos(th) * rr;
    if (!stand.inside(x, y, 1) || rr > 62) continue;
    const [r, on] = stand.shelf(x, y, stand.base(x, y)),
      many = sm(0.32, 0.7, gn(x * 0.23 + 4, y * 0.23 + 4) * 0.6 + gn(x * 0.045 + 9, y * 0.045 + 9) * 0.4) + 0.5 * on * sm(0.6, 0.95, r);
    if (rnd(k, 3, 51) > 0.12 + 0.75 * many) continue;
    const s = 0.05 + 0.1 * rnd(k, 4, 51) + (0.42 + 0.3 * on) * rnd(k, 5, 51) ** 7 + 0.0035 * rr;
    if (s > 0.15 && !clear(x, y, s)) continue;
    rock(stand.height, 0, x, y, k, s, s > 0.2 ? out.slab : out.chip, 0.42, 0.02, 0.35);
  }
  // the slopes 110 to 240 m away that fill the bottom of the first view
  const base = (x, y) => hAt(x, y);
  for (let k = 0, m = 0; k < 60000 && m < 420; k++) {
    const x = -256 + 150 * rnd(k, 1, 53),
      y = 40 + 160 * rnd(k, 2, 53);
    m += shelves(hAt, base, x, y, k + 9e4, 1.1 + 2.3 * rnd(k, 3, 53) ** 2);
  }
  for (let k = 0; k < 9000; k++) {
    const x = -257 + 157 * rnd(k, 1, 55),
      y = 30 + 175 * rnd(k, 2, 55),
      n = facing(hAt, x, y, 1);
    if (n.y < 0.72 || rnd(k, 3, 55) > 0.2 + 0.9 * sm(0.35, 0.65, gn(x * 0.23 + 4, y * 0.23 + 4))) continue;
    const s = 0.2 + 0.25 * rnd(k, 4, 55) + 1.0 * rnd(k, 5, 55) ** 8;
    rock(hAt, 0, x, y, k + 5e4, s, out.slab, 0.45, 0.03, 0.4);
  }
  for (const [x, y, yaw, s] of logs) {
    const h = stand.height;
    out.log.push({ x, y, h: h(x, y) + 0.02, q: lie(facing(h, x, y, s * 0.5), yaw), s, c: lin("#8f8880") });
  }
  return out;
}
