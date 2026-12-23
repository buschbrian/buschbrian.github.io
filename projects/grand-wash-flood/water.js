// The flood water in both canyon views: the surface, what floats on it, and spray.
// Level, depth and current come from the flood model. Every wave, streak and drop is drawn in, and waves only move about
// the model's level. The model decides where they go: fast shallow water stands up in waves, slow water stays slick.
import * as THREE from "three";
import { rnd } from "./twigs.js";
const { min, max, hypot, floor, ceil, sin, cos, sqrt, abs, exp, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  fr = (v) => v - floor(v);
// the color of the mud, in linear light: the dark streaks, the bright coral body, wet foam and dry foam
export const MUD = {
  deep: [0.4, 0.152, 0.098],
  coral: [0.83, 0.375, 0.255],
  froth: [0.86, 0.5, 0.375],
  foam: [0.95, 0.72, 0.58],
};
const rgb = (c) => "vec3(" + c.map((v) => v.toFixed(3)).join() + ")";

// repeating pictures of water: slope across, slope along, height, and foam whose values are spread evenly, so a threshold
// of 0.8 always covers a fifth of the water. The rough one has creases, ripples and a net of foam. The smooth one has only
// rounded swellings, and its foam gathers in lines.
const tiles = {};
export function roughWater(aniso, smooth = false) {
  if (tiles[smooth]) return tiles[smooth];
  const n = smooth ? 256 : 512,
    N = n * n,
    h = new Float32Array(N),
    net = new Float32Array(N),
    out = new Uint8Array(N * 4);
  const lattice = (f, seed) => {
    const g = new Float32Array(f * f * 2);
    for (let i = 0; i < f * f; i++) {
      const a = 2 * PI * rnd(i, seed, 7);
      g[2 * i] = cos(a);
      g[2 * i + 1] = sin(a);
    }
    return (x, y) => {
      x = fr(x) * f;
      y = fr(y) * f;
      const i = min(f - 1, x | 0),
        j = min(f - 1, y | 0),
        u = x - i,
        v = y - j,
        i1 = (i + 1) % f,
        j1 = (j + 1) % f,
        p = u * u * u * (u * (u * 6 - 15) + 10),
        q = v * v * v * (v * (v * 6 - 15) + 10),
        d = (a, b, s, t) => g[2 * (b * f + a)] * s + g[2 * (b * f + a) + 1] * t,
        a = d(i, j, u, v),
        b = d(i, j1, u, v - 1);
      return (a + (d(i1, j, u - 1, v) - a) * p) * (1 - q) + (b + (d(i1, j1, u - 1, v - 1) - b) * p) * q;
    };
  };
  const cells = (f, seed) => {
    const c = new Float32Array(f * f * 2);
    for (let i = 0; i < c.length; i++) c[i] = rnd(i, seed, 9);
    return (x, y) => {
      x = fr(x) * f;
      y = fr(y) * f;
      const i = x | 0,
        j = y | 0;
      let a = 9,
        b = 9;
      for (let q = -1; q < 2; q++)
        for (let p = -1; p < 2; p++) {
          const k = 2 * (((j + q + f) % f) * f + ((i + p + f) % f)),
            e = hypot(i + p + c[k] - x, j + q + c[k + 1] - y);
          if (e < a) {
            b = a;
            a = e;
          } else if (e < b) b = e;
        }
      return b - a;
    };
  };
  const [w1, w2, a4, a8, b8, b16, a32, a64] = [3, 3, 4, 8, 8, 16, 32, 64].map((f, i) => lattice(f, i + 1)),
    c6 = cells(6, 20),
    c15 = cells(15, 21);
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const x = i / n,
        y = j / n,
        u = x + 0.05 * w1(x, y),
        v = y + 0.05 * w2(x, y);
      if (smooth) {
        h[k] = 0.6 * a4(u, v) + 0.42 * a8(u, v) + 0.16 * b16(u, v);
        net[k] = -abs(a4(v, u) + 0.35 * b8(v, u)) + 0.07 * a32(u, v);
        continue;
      }
      // rounded swellings that meet in creases, as in fast muddy water, with finer ripples over them
      h[k] =
        0.5 * a4(u, v) +
        0.3 * a8(u, v) +
        0.42 * abs(b8(v, u)) +
        0.26 * abs(b16(u, v)) +
        0.1 * a32(u, v) +
        0.05 * a64(u, v);
      net[k] =
        max(0, 1 - c6(u, v) * 3.2) * 0.5 +
        max(0, 1 - c15(v, u) * 2.6) * 0.32 +
        0.55 * a4(v, u) +
        0.5 * b8(u, v) +
        0.3 * a32(v, u);
    }
  let m = 0;
  for (const v of h) m += v / N;
  let e = 0,
    g = 0;
  const at = (i, j) => h[((j + n) % n) * n + ((i + n) % n)];
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      e += (h[k] - m) ** 2 / N;
      g += (at(i + 1, j) - at(i - 1, j)) ** 2 / N;
    }
  e = 40 / sqrt(e);
  g = 40 / sqrt(g);
  const order = net.slice().sort(),
    rank = (v) => {
      let a = 0,
        b = N;
      while (a < b) {
        const c = (a + b) >> 1;
        order[c] < v ? (a = c + 1) : (b = c);
      }
      return a / N;
    },
    byte = (v) => cl(Math.round(v), 0, 255);
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      out[4 * k] = byte(127.5 + g * (at(i + 1, j) - at(i - 1, j)));
      out[4 * k + 1] = byte(127.5 + g * (at(i, j + 1) - at(i, j - 1)));
      out[4 * k + 2] = byte(127.5 + e * (h[k] - m));
      out[4 * k + 3] = byte(255 * rank(net[k]));
    }
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = min(4, aniso);
  t.needsUpdate = true;
  return (tiles[smooth] = t);
}

// two distances for each spot, along the current and across it, so waves and streaks follow every bend. They are the
// smooth fields whose slopes best match the direction of flow. Rows run south from y1.
function streamField({ nx, ny, s, x0, y1, dx, dy, w }) {
  const n = nx * ny,
    solve = (right, down) => {
      const r = new Float64Array(n),
        x = new Float64Array(n),
        dg = new Float64Array(n),
        er = new Float32Array(n),
        ed = new Float32Array(n);
      for (let j = 0, k = 0; j < ny; j++)
        for (let i = 0; i < nx; i++, k++)
          for (const [e, o, on, step] of [
            [er, 1, i < nx - 1, right],
            [ed, nx, j < ny - 1, down],
          ]) {
            if (!on || !(e[k] = min(w[k], w[k + o]))) continue;
            const v = e[k] * step(k, k + o);
            r[k] -= v;
            r[k + o] += v;
            dg[k] += e[k];
            dg[k + o] += e[k];
          }
      const z = new Float64Array(n),
        p = new Float64Array(n),
        q = new Float64Array(n),
        on = [];
      let rz = 0;
      for (let k = 0; k < n; k++)
        if (dg[k]) {
          on.push(k);
          p[k] = z[k] = r[k] / dg[k];
          rz += r[k] * z[k];
        }
      const stop = rz * 1e-7;
      for (let it = 0; it < 700 && rz > stop; it++) {
        let pq = 0;
        for (const k of on) {
          let v = (dg[k] + 1e-6) * p[k];
          if (er[k]) v -= er[k] * p[k + 1];
          if (ed[k]) v -= ed[k] * p[k + nx];
          if (k % nx && er[k - 1]) v -= er[k - 1] * p[k - 1];
          if (k >= nx && ed[k - nx]) v -= ed[k - nx] * p[k - nx];
          q[k] = v;
          pq += v * p[k];
        }
        const a = rz / pq;
        let r2 = 0;
        for (const k of on) {
          x[k] += a * p[k];
          r[k] -= a * q[k];
          z[k] = r[k] / dg[k];
          r2 += r[k] * z[k];
        }
        const be = r2 / rz;
        rz = r2;
        for (const k of on) p[k] = z[k] + be * p[k];
      }
      return x;
    },
    half = s / 2,
    S = solve(
      (a, b) => half * (dx[a] + dx[b]),
      (a, b) => -half * (dy[a] + dy[b]),
    ),
    T = solve(
      (a, b) => -half * (dy[a] + dy[b]),
      (a, b) => -half * (dx[a] + dx[b]),
    ),
    d = new Float32Array(n * 4);
  for (let k = 0; k < n; k++) d.set([S[k], T[k], dx[k], dy[k]], 4 * k);
  const t = new THREE.DataTexture(d, nx, ny, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return { tex: t, box: new THREE.Vector4(x0, y1, nx * s, ny * s), d, nx, ny, s, x0, y1 };
}

// how high the ground stands on the skyline in eight directions, so reflections and sunlight know rock from sky
function skyline(h, base, x0, y1, wide, tall, s = 8) {
  const nx = ceil(wide / s),
    ny = ceil(tall / s),
    a = [new Uint8Array(nx * ny * 4), new Uint8Array(nx * ny * 4)];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * s,
        y = y1 - (j + 0.5) * s,
        z = base(x, y);
      for (let k = 0; k < 8; k++) {
        const u = cos((k * PI) / 4),
          v = sin((k * PI) / 4);
        let top = 0;
        for (let r = 4; r < 420; r *= 1.28) top = max(top, (h(x + u * r, y + v * r) - z) / r);
        a[k >> 2][4 * (j * nx + i) + (k & 3)] = 255 * (top / hypot(1, top));
      }
    }
  return a.map((d) => {
    const t = new THREE.DataTexture(d, nx, ny, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  });
}

// broken water around trees and blocks that stand in the current
function snagWakes(list, f, x0, y1, wide, tall, res = 2) {
  const nx = wide * res,
    ny = tall * res,
    d = new Uint8Array(nx * ny);
  for (const { x, y, r } of list) {
    const i0 = floor(cl((x - f.x0) / f.s, 0, f.nx - 1)),
      k = 4 * (floor(cl((f.y1 - y) / f.s, 0, f.ny - 1)) * f.nx + i0),
      l = hypot(f.d[k + 2], f.d[k + 3]) || 1,
      u = f.d[k + 2] / l,
      v = f.d[k + 3] / l,
      far = r * 9 + 2;
    for (let j = max(0, floor((y1 - y - far) * res)); j < min(ny, (y1 - y + far) * res); j++)
      for (let i = max(0, floor((x - x0 - far) * res)); i < min(nx, (x - x0 + far) * res); i++) {
        const X = x0 + (i + 0.5) / res - x,
          Y = y1 - (j + 0.5) / res - y,
          a = X * u + Y * v,
          b = abs(Y * u - X * v);
        if (a < -2 * r - 1 || a > far) continue;
        const t = max(0, a + r),
          bow = exp(-(((a + r * 1.15) / (r * 0.5 + 0.2)) ** 2) - (b / (r * 1.1)) ** 2),
          arm = a > -r ? exp(-(((b - r - 0.3 * t) / (0.22 + 0.1 * t)) ** 2) - t / (r * 4 + 0.6)) : 0,
          tail = a > 0 ? exp(-((b / (r * 0.8 + 0.08 * a)) ** 2) - a / (r * 5 + 0.6)) : 0,
          o = j * nx + i;
        d[o] = max(d[o], 255 * min(1, bow + 0.7 * arm + 0.5 * tail));
      }
  }
  const t = new THREE.DataTexture(d, nx, ny, THREE.RedFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

// Shared by the surface, the driftwood and the spray. Each view puts four functions in front of it: lev(p), the model's
// level; bedz(p), the ground; speed(p, st, depth), the current along the stream in meters a second; outside(p).
export const WAVES = `
uniform float time;
#ifdef TRUCKS
uniform vec4 TK[3];uniform vec3 TV[3];
// water parting around the parked trucks: height, broken water
vec2 parted(vec2 p){vec2 o=vec2(0.);for(int i=0;i<3;i++){vec2 q=p-TK[i].xy,f=TV[i].xy;float v=TV[i].z;if(v<.2||dot(q,q)>900.)continue;float l=dot(q,f),c=dot(q,vec2(-f.y,f.x)),a=abs(c),x=max(l+3.1,0.),b=l-2.9,bb=max(b,0.),up=min(v*v/19.62,.45)*(i==0?1.:.65);
  float bow=exp(-pow((l+3.35)/.62,2.))*exp(-pow(a/1.2,4.)),arm=smoothstep(-3.6,-2.9,l)*exp(-pow((a-1.16-.30*x)/(.26+.085*x),2.))*exp(-x*.17),dip=smoothstep(-3.,-1.8,l)*smoothstep(4.6,2.6,l)*exp(-pow((a-1.25)/.45,2.)),tail=smoothstep(-.1,.5,b)*exp(-pow(a/(.95+.10*bb),2.))*exp(-bb*.13);
  vec2 e=abs(vec2(dot(q,TK[i].zw),dot(q,vec2(-TK[i].w,TK[i].z))))-vec2(2.85,.97);float line=exp(-pow(max(max(e.x,e.y),0.)/.13,2.));
  o.x+=up*(.85*bow+.50*arm-.38*dip+.55*tail*sin(clamp(b*1.25,0.,18.)-1.2)*exp(-bb*.12));o.y=max(o.y,smoothstep(.6,2.2,v)*max(max(bow*.62,arm*.60),max(tail*.50,line*.55)));}return o;}
#endif
#ifndef TRAIL
uniform sampler2D wT,stT;uniform vec4 stB;
vec4 stream(vec2 p){vec4 a=texture2D(stT,vec2((p.x-stB.x)/stB.z,(stB.y-p.y)/stB.w));a.zw=normalize(a.zw+1e-5);return a;}
#endif
float lowN(vec2 u){return textureLod(wT,u,5.).b*2.-1.;}
float wh(float n){return fract(sin(n*12.9898)*43758.5453);}
// height about the model's level. brk is where the water breaks, from 0 to 1
float waves(vec2 q,float d,float V,out float brk){float A=abs(V),F=A/sqrt(9.81*max(d,.08)),n1=lowN(q/83.),n2=lowN(q.yx/61.+.37),L0=.6405*A*A,h=0.;brk=0.;vec3 Ls=vec3(3.6,6.1,10.3);
  // trains of standing waves: crests hold their place while the water runs through, and peak in rows of points. Their
  // length is the one that keeps still against this current
  for(int i=0;i<3;i++){float L=Ls[i],m=log(max(L0,.3)/L)/.52,k=exp(-m*m)*smoothstep(-.18,.42,lowN(vec2(q.x/(19.*L)-time*.0011,q.y/(8.*L))+float(i)*.31)),bent=n1+n2*.6,a=.55+.45*cos(q.y*3.9/L+bent*2.+L),c=cos(6.2831853*q.x/L+bent*3.4+.35*sin(time*.9+q.y*.4+L)),top=.5+.5*a*c;
    h+=2.*rise*min(.40*d,.062*L)*smoothstep(.55,1.0,F)*k*(top*top-.25-.125*a*a);brk=max(brk,smoothstep(.62,.93,top)*smoothstep(.72,1.05,F)*k);}
  // surges: low steps of water that run down the wash faster than the current
  float r=(q.x-time*4.4)/41.+n2*.35+n1*.2,i=floor(r),f=r-i,on=wh(i)*smoothstep(.6,.95,F);h+=.24*on*((f<.955?pow(f/.955,3.):1.-smoothstep(.955,1.,f))-.2612)*min(1.,d);brk=max(brk,on*smoothstep(.93,.965,f)*(1.-smoothstep(.985,1.,f))*.9);
  // swells that ride along
  float T=4.2,ph=time/T+n1*.6,a=fract(ph),b=fract(ph+.5),w=1.-abs(2.*a-1.);vec2 S=vec2(27.,21.);h+=(w*textureLod(wT,(q-vec2(V*(a-.5)*T,0.))/S+floor(ph)*.31,3.).b+(1.-w)*textureLod(wT,(q-vec2(V*(b-.5)*T,0.))/S+floor(ph+.5)*.43+.2,3.).b-.5)*.60*smoothstep(.4,3.2,A);
  float deep=smoothstep(.05,.60,d);h*=deep;brk*=deep;return max(h,-.6*d);}
`;

const SURFACE_V = `
varying vec3 vP;varying vec4 vS,vM,vK;
void main(){vec2 p=vec2(position.x,-position.z);float L=lev(p),d=L-bedz(p);vec4 st=stream(p);vS=st;vM=vec4(0.);vK=vec4(0.);float y=L;
  if(d>-.35){float dd=max(d,0.),V=speed(p,st,dd),b0,b1,h=waves(st.xy,dd,V,b0),e=.6;
    vec2 g=vec2(waves(st.xy+vec2(e,0.),dd,V,b1)-h,waves(st.xy+vec2(0.,e),dd,V,b1)-h)/e;
    // the current runs up against rock ahead of it and slops back
    float wall=smoothstep(-.1,1.1,bedz(p+st.zw*1.7)-L)*smoothstep(1.,3.2,V)*smoothstep(.15,.6,dd);h+=wall*.13*sin(time*2.1+st.x*.55+st.y*.3);
    #ifdef TRUCKS
    float k=parted(p).x;g+=(vec2(parted(p+st.zw*.35).x,parted(p+vec2(-st.w,st.z)*.35).x)-k)/.35;h+=k;
    #endif
    vM=vec4(h,g,V);vK=vec4(b0,wall,V/sqrt(9.81*max(dd,.08)),lowN(st.xy/29.)*.9);y+=h;}
  vP=vec3(position.x,y,position.z);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;

const SURFACE_F = `
uniform sampler2D hz0,hz1,wake,smT;uniform vec4 hzB;uniform float fogD,foamy,tele,pool;uniform vec3 sunD,sunC,skyC,fogC,rockC;
varying vec3 vP;varying vec4 vS,vM,vK;
float skyl(vec2 p,vec2 r){vec2 u=vec2((p.x-hzB.x)/hzB.z,(hzB.y-p.y)/hzB.w);vec4 a=texture2D(hz0,u),b=texture2D(hz1,u);float h[8]=float[8](a.x,a.y,a.z,a.w,b.x,b.y,b.z,b.w);float k=mod(atan(r.y,r.x)*1.2732395+8.,8.);int i=min(int(k),7);return mix(h[i],h[(i+1)&7],k-float(i));}
void main(){vec2 p=vec2(vP.x,-vP.z);float d=lev(p)-bedz(p);vec2 q=vS.xy,f=normalize(vS.zw);float V=vM.w,A=abs(V);
  // the waterline laps up and down the bank
  float edge=d+min(vM.x,d+.1)*.6+.035*sin(time*1.3+q.x*1.1+2.*sin(q.y*.7));if(outside(p)||d<-.10||edge<0.)discard;
  #ifdef TRUCKS
  // no water in a truck's bed until the flood is over its floor
  if(d<1.24)for(int i=0;i<3;i++){vec2 e=p-TK[i].xy;if(abs(dot(e,TK[i].zw))<2.8&&abs(dot(e,vec2(-TK[i].w,TK[i].z)))<.9)discard;}
  #endif
  vec3 v=cameraPosition-vP;float dist=length(v);v/=dist;float z=dist/tele;
  // two copies of the pattern ride the current by turns; each starts again somewhere else while it is faded out
  float T=2.3,ph=time/T+vK.w,a=fract(ph),b=fract(ph+.5),wa=1.-abs(2.*a-1.),wb=1.-wa,even=1./sqrt(wa*wa+wb*wb);vec2 oa=q-vec2(V*(a-.5)*T,0.),ob=q-vec2(V*(b-.5)*T,0.),ja=fract(floor(ph)*vec2(.618,.414)),jb=fract(floor(ph+.5)*vec2(.732,.236)+.5);
  #define RIDE_(X,S,O) ((texture2D(X,oa/(S)+ja+O)*wa+texture2D(X,ob/(S)+jb+O)*wb)*2.-1.)
  #define RIDE(S,O) RIDE_(wT,S,O)
  #ifdef CANYON
  // seen from just above the water, so the shape comes from rounded swellings. The fine pattern only breaks up the foam
  vec4 big=RIDE_(smT,vec2(11.,7.7),0.),mid=RIDE_(smT,vec2(4.7,3.4),.3),line=RIDE_(smT,vec2(31.,5.3),.13),held=texture2D(smT,(q-vec2(time*.5+.25*sin(time*.8+q.y*.6),0.))/vec2(7.9,12.)+.61)*2.-1.,tiny=RIDE(vec2(2.3,1.3),.7);
  #else
  vec4 big=RIDE(vec2(7.3,5.1),0.),mid=RIDE(vec2(2.9,1.9),.3),line=RIDE(vec2(29.,2.8),.13),held=texture2D(wT,(q-vec2(time*.5+.25*sin(time*.8+q.y*.6),0.))/vec2(6.3,11.)+.61)*2.-1.,tiny=z<45.?RIDE(vec2(.83,.61),.7)*smoothstep(45.,12.,z):vec4(0.);
  #endif
  // boils: slick domes that well up, spread and drift off
  float slick=0.,rim=0.;vec2 heave=vec2(0.);{vec2 c=(q-vec2(time*2.6,0.))/vec2(8.3,6.7),i=floor(c);c-=i;float n=wh(dot(i,vec2(1.,57.))),life=fract(time/7.+n*9.),r=mix(.07,.36,sqrt(life));vec2 e=c-.5-.16*(vec2(wh(n*7.1),wh(n*3.7))-.5);float l=length(e)+.05*big.b+.02*mid.b,on=step(.42,n)*sin(3.14159*life)*smoothstep(.45,.9,d)*smoothstep(.8,2.,A);slick=on*smoothstep(r,r*.72,l);rim=on*exp(-pow((l-r)/.028,2.));heave=normalize(e+1e-4)*(-.16*slick*l/r-.20*rim);}
  float wk=texture2D(wake,WK(p)).r*smoothstep(.8,2.4,A)*smoothstep(.05,.3,d);vec2 pt=vec2(0.);
  #ifdef TRUCKS
  pt=parted(p);
  #endif
  float busy=smoothstep(.25,3.4,A)*(.55+.6*smoothstep(.6,1.1,abs(vK.z)))*(1.-.75*slick)*rough,riffle=smoothstep(.65,1.05,abs(vK.z))*(1.-smoothstep(.35,.95,d))*smoothstep(.04,.18,d);
  #ifdef CANYON
  vec2 g=vM.yz*1.15+heave*.8+((big.rg*.20+mid.rg*.11)*even+held.rg*.09)*(busy+.12)+held.rg*vec2(.22,.10)*riffle+tiny.rg*(.10*(wk+vK.x)+.045*even*busy*smoothstep(40.,8.,z))
  #else
  vec2 g=vM.yz+heave+((big.rg*.17+mid.rg*.24+tiny.rg*.20)*even+held.rg*.11)*(busy+.10)+held.rg*vec2(.42,.20)*riffle+(mid.rg*.30+tiny.rg*.22)*(wk+pt.y+.8*vK.x)
  #endif
  ,wg=f*g.x+vec2(-f.y,f.x)*g.y;vec3 n=normalize(vec3(-wg.x,1.,wg.y));
  // coral mud, darker in streaks along the current and in the troughs
  float h=vM.x+.05*big.b*busy;vec3 mud=mix(${rgb(MUD.deep)},${rgb(MUD.coral)},smoothstep(-.16,.72,.5+streak*line.b*even+.14*big.b+.10*mid.b+h*crest));mud=mix(mud,${rgb(MUD.coral)}*.9,.35*slick)*tone;
  float open=1.-shade*(skyl(p,vec2(-f.y,f.x))+skyl(p,vec2(f.y,-f.x))),sunny=smoothstep(-.03,.05,sunD.y-skyl(p,vec2(sunD.x,-sunD.z)+1e-4)),key=max(dot(n,normalize(
  #ifdef CANYON
  vec3(f.x*.62,.78,-f.y*.62)
  #else
  vec3(-.42,.80,.42)
  #endif
  )),0.);vec3 light=skyC*(.30+.92*key*key)*mix(.72,1.,open)+sunC*max(dot(n,sunD),0.)*sunny*1.25,c=mud*light*1.16;
  #ifdef CANYON
  // the gray light between the walls would turn the mud mauve
  c*=vec3(1.12,.96,.88);
  // foam: soft on breaking crests, and gathered in broken lines that trail down the current
  float lace=.5+.5*(tiny.a*.80+mid.b*.30)*even,lines=smoothstep(.45,1.,line.a*even)*smoothstep(-.35,.5,mid.b+big.b)*smoothstep(.8,2.4,A)*.50,shore=exp(-pow((d-.07)/.06,2.))*smoothstep(.2,1.2,A)*.6,amount=clamp(vK.x*.66*smoothstep(-.02,.22,vM.x+.08)+vK.y*.45+lines+rim*.25+wk*.7+riffle*.5*smoothstep(0.,.8,held.b)+shore,0.,1.),foam=smoothstep(.98-amount,1.50-amount,lace+.10)*smoothstep(0.,.3,amount);
  c=mix(c,mix(${rgb(MUD.froth)},${rgb(MUD.foam)},foam*.7)*vec3(1.08,.98,.90)*light*1.5,foam*.75);
  // reflections: the pale sky from faces that tilt up or away, and from the rest the wet walls, near black with pale strips.
  // The strips stand upright, and the waves break them into short streaks of light.
  // Rough water blurs the sky it mirrors, so no patch of it may go white or have a hard edge
  float nv=max(dot(n,v),.02),fr=.03+.42*pow(1.-nv,3.4);vec3 r=reflect(-v,n);r.y=abs(r.y);vec2 to=normalize(r.xz*vec2(1.,-1.)+1e-4);float sk=skyl(p,to),up=smoothstep(-.18,.20,r.y-.60*sk),strip=texture2D(smT,vec2(dot(p+to*16.,vec2(f.x,f.y))/19.,r.y*.10+.2)).b*2.-1.,strip2=texture2D(smT,vec2(dot(p+to*16.,vec2(f.x,f.y))/7.3,r.y*.14+.7)).b*2.-1.;
  vec3 wall=mix(vec3(.050,.040,.036),vec3(.46,.32,.24),smoothstep(.02,.62,strip+.5*strip2))*(.55+1.1*r.y),sky=skyC*mix(1.10,1.02,r.y);c=mix(c,mix(wall*skyC,sky,up),fr*(1.-foam*.7));
  // the tight wet shine of the gap in the walls downstream
  c+=skyC*(1.-foam)*(.42*pow(max(dot(r,normalize(vec3(f.x*.80,.60,-f.y*.80))),0.),70.)+.16*pow(max(dot(r,normalize(vec3(-f.x*.45,.89,f.y*.45))),0.),30.));
  c*=mix(.52,1.,smoothstep(.02,.24,edge));
  #else
  // foam: on breaking crests, around what stands in the way, along the banks, and drawn out in lines
  // the line along the banks, a meter or so wide and never under about three pixels, is what tells the flood from soil of
  // nearly the same color through the haze
  float lace=.5+(mid.a*.22+big.a*.13+line.a*.15+tiny.a*.15)*even,shore=exp(-max(d,0.)/.40-max(d,0.)*length(fwidth(p))/max(fwidth(d),.0004)/(1.2+3.*length(fwidth(p))))*smoothstep(.2,1.,A)*1.2,lines=smoothstep(.34,.80,line.a*.6+line.b*.55)*smoothstep(1.,3.,A)*.34,amount=(vK.x*.60*smoothstep(-.05,.18,vM.x+.10)+vK.y*.5+lines+rim*.35+wk*.72+riffle*.62*smoothstep(-.1,.75,held.b+.5*held.r))*foamy+pt.y+shore;
  #ifdef TRUCKS
  // the pool under the waterfall boils white
  amount=max(amount,(1.-smoothstep(.35,1.25,length((p-vec2(246.3,101.5))/vec2(7.,8.))+.25*big.b))*min(pool*1.3,.95));
  #endif
  amount=clamp(amount,0.,1.);float soft=.10+.30*smoothstep(30.,240.,z),foam=smoothstep(1.-amount-soft,1.-amount+soft,lace)*smoothstep(0.,.10,amount)*(.55+.45*smoothstep(-.6,.5,tiny.a+mid.b));
  c=mix(c,mix(${rgb(MUD.froth)},${rgb(MUD.foam)},clamp(foam*.8+.3*mid.b,0.,1.))*light*1.4,foam*.88);
  // reflections: rock below the skyline, storm sky above it
  vec3 nr=normalize(mix(n,vec3(0.,1.,0.),.18)),r=reflect(-v,nr);r.y=abs(r.y);float nv=max(dot(nr,v),0.)+.05+.05*smoothstep(20.,120.,z),fr=.045+.80*pow(1.-min(nv,1.),4.2),up=smoothstep(-.16,.22,r.y-skyl(p,r.xz*vec2(1.,-1.))+.04*mid.b);c=mix(c,mix(rockC*skyC*mix(.40,1.55,smoothstep(.02,.58,r.y+.05*mid.b)),skyC*mix(1.15,1.7,r.y),up),fr*(1.-foam*.6));
  // wet glints of the brightest cloud
  c+=skyC*(1.-foam*.8)*mix(.55,1.,up)*(.42*pow(max(dot(r,normalize(vec3(-.30,.86,.42))),0.),26.)+.20*pow(r.y,6.));
  #endif
  c+=sunC*sunny*pow(max(dot(reflect(-v,n),sunD),0.),120.)*1.3;
  c=mix(c*mix(.70,1.,smoothstep(0.,.16,edge)),fogC,1.-exp(-fogD*fogD*dist*dist));gl_FragColor=vec4(c,smoothstep(0.,.07,edge));
  #include <colorspace_fragment>
}`;

const tube = (P, N, C, pts, rad, sides, tone, end) => {
  const V3 = THREE.Vector3,
    ring = pts.map((p, i) => {
      const t = pts[min(pts.length - 1, i + 1)]
          .clone()
          .sub(pts[max(0, i - 1)])
          .normalize(),
        u = new V3(0.31, 1, 0.17).cross(t).normalize(),
        w = t.clone().cross(u);
      return Array.from({ length: sides + 1 }, (_, k) => {
        const g = (k / sides) * 2 * PI,
          n = u.clone().multiplyScalar(cos(g)).addScaledVector(w, sin(g));
        return [p.clone().addScaledVector(n, rad[i] * (0.86 + 0.28 * rnd(k % sides, i, 3))), n];
      });
    });
  const put = ([p, n], c) => {
    P.push(p.x, p.y, p.z);
    N.push(n.x, n.y, n.z);
    C.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < ring.length - 1; i++)
    for (let k = 0; k < sides; k++) {
      const [a, b] = [ring[i], ring[i + 1]];
      for (const v of [a[k], a[k + 1], b[k], a[k + 1], b[k + 1], b[k]]) put(v, tone);
    }
  if (end)
    for (const [i, s] of [
      [0, -1],
      [ring.length - 1, 1],
    ])
      for (let k = 0; k < sides; k++) {
        const n = pts[max(0, i)]
            .clone()
            .sub(pts[s < 0 ? 1 : i - 1])
            .normalize(),
          tri = [pts[i], ring[i][k][0], ring[i][k + 1][0]];
        if (s < 0) tri.reverse();
        for (const v of tri) put([v, n], end);
      }
};
// torn wood: a trunk or branch with broken limbs, about one meter to each side of its middle, or a raft of juniper litter
export function wood(seed, kind) {
  const P = [],
    N = [],
    C = [],
    V3 = THREE.Vector3,
    bark = new THREE.Color("#6a5140"),
    torn = new THREE.Color("#b08a66"),
    leaf = new THREE.Color("#55532f"),
    k = (a, b) => rnd(a, seed, b) - 0.5;
  let made = 0;
  const limb = (from, dir, len, r, n, sides, tone, end) => {
    const pts = [from.clone()],
      rad = [r],
      d = dir.clone().normalize(),
      m = made++ * 11;
    for (let i = 1; i <= n; i++) {
      d.add(new V3(k(i + m, 1), k(i + m, 2) * 0.6, k(i + m, 3)).multiplyScalar(0.4)).normalize();
      pts.push(
        pts
          .at(-1)
          .clone()
          .addScaledVector(d, len / n),
      );
      rad.push(r * (1 - (0.7 * i) / n));
    }
    tube(P, N, C, pts, rad, sides, tone, end);
    return pts;
  };
  if (kind === "log") {
    const t = limb(new V3(-1, 0, 0), new V3(1, 0, 0), 2, 0.085, 7, 8, bark, torn);
    for (let i = 0; i < 4; i++) {
      const out = new V3(0.5, 0.1 + 0.5 * rnd(i, seed, 5), i % 2 ? 1 : -1);
      limb(t[1 + i], out, 0.2 + 0.4 * rnd(i, seed, 6), 0.03, 3, 5, bark, torn);
    }
    for (let i = 0; i < 5; i++)
      limb(t[0], new V3(-0.7, cos(i * 1.3), sin(i * 1.3)), 0.09 + 0.1 * rnd(i, seed, 7), 0.035, 3, 4, bark);
  } else if (kind === "branch") {
    const t = limb(new V3(-1, 0, 0), new V3(1, 0.05, 0.1), 1.7, 0.034, 6, 5, bark, torn);
    for (let i = 0; i < 7; i++) {
      const out = new V3(0.9, 0.5 * k(i, 8), i % 2 ? 0.8 : -0.8),
        u = limb(t[1 + (i % 5)], out, 0.35 + 0.5 * rnd(i, seed, 9), 0.015, 3, 3, bark);
      for (let j = 0; j < 2; j++)
        limb(u[1 + j], new V3(0.8, 0.4 * k(i + j, 12), j ? 0.7 : -0.7), 0.22, 0.007, 2, 3, bark);
    }
  } else
    for (let i = 0; i < 46; i++) {
      const a = 6.28 * rnd(i, seed, 10),
        r = 0.55 * rnd(i, seed, 11),
        g = 6.28 * rnd(i, seed, 12),
        from = new V3(cos(a) * r, 0.03 * k(i, 13), sin(a) * r * 0.6),
        out = new V3(cos(g), 0.12 * k(i, 14), sin(g));
      limb(from, out, 0.05 + 0.2 * rnd(i, seed, 15) ** 2, i % 3 ? 0.013 : 0.006, 2, 3, i % 3 ? leaf : bark);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
  return g;
}

// front: the four functions named above WAVES. uniforms: what they need, plus the light. depth(x, y), level(x, y) and
// current(x, y, depth) are the same model on the processor, for the driftwood. wet: places [x, y] deep enough to float wood.
export function makeWater({
  S,
  aniso,
  front,
  uniforms,
  field,
  ground,
  base,
  box,
  snags,
  shape,
  depth,
  level,
  current,
  wet,
  trucks,
  bits: many = [14, 40, 60],
  drops = 900,
  foamy = 1,
  rough = 1,
  streak = 0.2,
  crest = 0.75,
  tone = 1,
  shade = 0.28,
  rise = 1,
  canyon = false,
  rock = [0.56, 0.43, 0.34],
}) {
  const st = streamField(field),
    [x0, y1, wide, tall] = box,
    [hz0, hz1] = skyline(ground, base, x0, y1, wide, tall),
    fl = (v) => v.toFixed(2);
  const U = {
    pool: { value: 0 },
    tele: { value: 1 },
    ...uniforms,
    wT: { value: roughWater(aniso) },
    smT: { value: canyon ? roughWater(aniso, true) : null },
    stT: { value: st.tex },
    stB: { value: st.box },
    hz0: { value: hz0 },
    hz1: { value: hz1 },
    hzB: { value: new THREE.Vector4(x0, y1, ceil(wide / 8) * 8, ceil(tall / 8) * 8) },
    wake: { value: snagWakes(snags, st, x0, y1, wide, tall) },
    foamy: { value: foamy },
    rockC: { value: new THREE.Vector3(...rock) },
  };
  if (trucks) {
    const a = (deg) => (deg * PI) / 180;
    U.TK = { value: trucks.map(([x, y, deg]) => new THREE.Vector4(x, y, cos(a(deg)), sin(a(deg)))) };
    U.TV = { value: trucks.map(() => new THREE.Vector3(1, 0, 0)) };
  }
  const defines = { ...(trucks && { TRUCKS: 1 }), ...(canyon && { CANYON: 1 }) },
    head =
      `const float rough=${fl(rough)},streak=${fl(streak)},crest=${fl(crest)},tone=${fl(tone)},shade=${fl(shade)},rise=${fl(rise)};vec2 WK(vec2 p){return vec2((p.x-(${fl(x0)}))/${fl(wide)},((${fl(y1)})-p.y)/${fl(tall)});}\n` +
      front +
      WAVES,
    mat = new THREE.ShaderMaterial({
      transparent: true,
      fog: false,
      defines,
      uniforms: U,
      vertexShader: head + SURFACE_V,
      fragmentShader: head + SURFACE_F,
    });
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(shape.P, 3));
    g.setIndex(shape.I);
    const o = new THREE.Mesh(g, mat);
    o.frustumCulled = false;
    o.renderOrder = 2;
    S.add(o);
  }

  // driftwood: each piece rides the model's current, turns, and lies low in the water
  const M = new THREE.Matrix4(),
    Qt = new THREE.Quaternion(),
    E = new THREE.Euler(),
    V = new THREE.Vector3(),
    Z = new THREE.Vector3(),
    woodM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  woodM.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader =
      (trucks ? "#define TRUCKS\n" : "") +
      head +
      "varying float vUp;\n" +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `vec4 mvPosition=instanceMatrix*vec4(transformed,1.);{vec2 o=vec2(instanceMatrix[3].x,-instanceMatrix[3].z);float d=max(lev(o)-bedz(o),0.),b;vec4 s=stream(o);float V=speed(o,s,d),h=waves(s.xy,d,V,b);vec2 e=vec2(mvPosition.x,-mvPosition.z)-o,g=vec2(waves(s.xy+vec2(.6,0.),d,V,b)-h,waves(s.xy+vec2(0.,.6),d,V,b)-h)/.6;vUp=mvPosition.y-instanceMatrix[3].y;mvPosition.y+=h+dot(e,s.zw*g.x+vec2(-s.w,s.z)*g.y)*.8;}mvPosition=viewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`,
      );
    // mud clings to the part that rolls under
    s.fragmentShader =
      "varying float vUp;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,${rgb(MUD.deep)},.6*smoothstep(.05,-.02,vUp));`,
      );
  };
  const bits = [];
  ["log", "branch", "litter"].forEach((kind, j) => {
    for (let f = 0; f < 2; f++) {
      const n = ceil(many[j] / 2),
        o = new THREE.InstancedMesh(wood(3 + f * 7 + j, kind), woodM, n);
      o.frustumCulled = false;
      S.add(o);
      for (let i = 0; i < n; i++) {
        const u = rnd(i, f + 2 * j, 71);
        bits.push({
          o,
          i,
          j,
          x: 0,
          y: 0,
          age: -1,
          turn: 6.28 * rnd(i, f, 72),
          spin: (rnd(i, f, 73) - 0.5) * 0.9,
          size: j === 0 ? 0.7 + 1.5 * u * u : j === 1 ? 0.5 + 0.9 * u : 0.45 + 0.9 * u,
          lag: 0.78 + 0.2 * rnd(i, f, 74),
          side: rnd(i, f, 75) - 0.5,
        });
      }
    }
  });
  // new pieces come in at the upstream end
  const down = ([x, y]) => {
      const i = floor(cl((x - st.x0) / st.s, 0, st.nx - 1));
      return st.d[4 * (floor(cl((st.y1 - y) / st.s, 0, st.ny - 1)) * st.nx + i)];
    },
    order = wet.map(down).sort((a, b) => a - b),
    start = wet.filter((c) => down(c) <= order[floor(wet.length * 0.1)]);
  let clock = 0,
    begun = false;
  const step = (dt) => {
    clock += dt;
    for (const b of bits) {
      if (b.age < 0) {
        const from = begun ? start : wet,
          c = from[floor(Math.random() * from.length)];
        b.x = c[0];
        b.y = c[1];
        b.age = 0;
      }
      const d = depth(b.x, b.y);
      let k = 0;
      if (d > 0.2) {
        const [u, v] = current(b.x, b.y, d),
          l = hypot(u, v) || 1,
          gx = depth(b.x + 1.2, b.y) - depth(b.x - 1.2, b.y),
          gy = depth(b.x, b.y + 1.2) - depth(b.x, b.y - 1.2),
          pull = 0.5 * cl(1.1 - d),
          sway = 0.35 * sin(clock * 0.4 + b.turn) + b.side * 0.3;
        b.x += (u * b.lag + gx * pull - (v / l) * sway) * dt;
        b.y += (v * b.lag + gy * pull + (u / l) * sway) * dt;
        // wood swings round to lie along the current, but never quite settles
        const swing = 0.55 * sin(2 * (Math.atan2(v, u) - b.turn)) * min(1, l / 2) * (b.j === 2 ? 0.2 : 1);
        b.turn += (b.spin + swing) * dt;
        b.age += dt;
        k = min(1, b.age / 1.2);
        if (l < 0.12 && b.age > 6) b.age = -1;
      } else if (b.age > 0 || Math.random() < dt) b.age = -1;
      const roll = b.j === 2 ? 0 : 0.5 * sin(clock * 0.7 + b.size * 9);
      b.o.setMatrixAt(
        b.i,
        M.compose(
          V.set(b.x, k ? level(b.x, b.y) + (b.j ? 0 : -0.02) * b.size : -60, -b.y),
          Qt.setFromEuler(E.set(roll, b.turn, 0.05 * sin(clock * 1.3 + b.size * 5))),
          Z.setScalar(max(k, 1e-3) * b.size),
        ),
      );
      b.o.instanceMatrix.needsUpdate = true;
    }
    begun = true;
  };

  // spray from breaking crests and bumpers. Each group of drops looks for broken water, and stays hidden without it
  {
    const g = new THREE.InstancedBufferGeometry(),
      at = new Float32Array(drops * 3),
      k = Float32Array.from({ length: drops * 4 }, (_, i) => rnd(i, 4, 95));
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    for (let i = 0; i < drops; i++) {
      const c = floor(i / 9),
        w = wet[floor(rnd(c, 5, 95) * wet.length)];
      at.set([w[0], w[1], trucks && c % 4 === 0 ? 1 + ((c / 4) % 3) : 0], 3 * i);
      k[4 * i + 3] = c * 0.137;
    }
    g.setAttribute("at", new THREE.InstancedBufferAttribute(at, 3));
    g.setAttribute("k", new THREE.InstancedBufferAttribute(k, 4));
    g.instanceCount = drops;
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      defines,
      uniforms: U,
      vertexShader:
        head +
        `attribute vec3 at;attribute vec4 k;uniform float tele;varying vec2 u;varying float o_;void main(){float c=time/1.15+k.w,id=floor(c),t=fract(c)*1.15,r1=wh(id*3.1+k.w*17.),r2=wh(id*5.3+k.w*29.),go=0.;vec2 p=at.xy+(vec2(r1,r2)-.5)*9.;gl_Position=vec4(2.);u=position.xy;o_=0.;
        #ifdef TRUCKS
        if(at.z>.5){int i=int(at.z)-1;vec2 f=TV[i].xy;p=TK[i].xy-f*3.05+vec2(-f.y,f.x)*(r1*2.-1.)*1.05;go=smoothstep(1.4,2.8,TV[i].z)*.55;}
        #endif
        float L=lev(p),d=L-bedz(p);if(d<.15||outside(p))return;vec4 st=stream(p);float V=speed(p,st,d),b,h=waves(st.xy,d,V,b);if(at.z<.5)go=smoothstep(.45,.9,b);if(go<.05)return;vec2 s=vec2(-st.w,st.z);p+=(st.zw*(V*.45+k.y-.4)+s*(k.z-.5)*1.5)*t+s*(k.y-.5)*.8;float up=(.7+1.7*k.x)*(.5+.7*go),y=L+h+up*t-4.9*t*t;vec4 m=viewMatrix*vec4(p.x,y,-p.y,1.);float sz=max((.011+.032*k.z*k.z)*(1.+1.6*t),-m.z/tele*.0007);m.xy+=position.xy*sz*vec2(1.,1.25);o_=go*(1.-smoothstep(.5,1.1,t))*step(L+h-.1,y);gl_Position=projectionMatrix*m;}`,
      fragmentShader: `uniform vec3 skyC,sunC;varying vec2 u;varying float o_;void main(){float l=length(u);gl_FragColor=vec4(${rgb(MUD.froth)}*(skyC+sunC*.5),o_*smoothstep(1.,.35,l)*.75);\n#include <colorspace_fragment>\n}`,
    });
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = 3;
    S.add(o);
  }
  return {
    mat,
    step,
    // the current at each truck, read on both sides of it
    aim() {
      trucks.forEach(([x, y], i) => {
        const c = [current(x + 3, y + 2), current(x - 3, y - 2), current(x, y)],
          u = (c[0][0] + c[1][0] + c[2][0]) / 3,
          v = (c[0][1] + c[1][1] + c[2][1]) / 3,
          l = hypot(u, v);
        U.TV.value[i].set(l > 0.05 ? u / l : 1, l > 0.05 ? v / l : 0, l);
      });
    },
  };
}
