// The flood along the whole trail, as it runs down the canyon, over Highway 24 and into the Fremont River.
// Level, current and the minute water arrives come from the flood model. The shape of the waves, streaks, foam, sticks and spray, the color
// of the river and the place of the water's edge between two of the model's half-minute steps are drawn in, and follow the model's current.
import * as THREE from "three";
import { unzip } from "./data.js";
import { rnd } from "./twigs.js";
import { MUD, WAVES, roughWater, wood } from "./water.js";
const { min, max, hypot, floor, ceil, sqrt, sin, abs, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  rgb = (c) => "vec3(" + c.map((v) => v.toFixed(3)).join() + ")",
  N = 33, // water nodes across a tile
  H = 9, // skyline nodes across a tile
  P = 16, // meters across a patch of water
  // squares across a patch, and how far from the camera each size is used, in meters
  CELLS = [48, 24, 12, 6],
  REACH = [20, 46, 105, 1e9];

// what pipeline/pack_trail_stream.py worked out for each node: distances along and across the current, its usual direction, the minute the
// edge arrives and how fast it moves, the minute the river turns brown, and the skyline
async function streamSheets(T) {
  const b = await unzip("trail_stream.bin.gz"),
    long = new Uint32Array(b, 0, 1)[0],
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, long))),
    W = T.J.water,
    n = W.tiles.length,
    n2 = N * N;
  if (head.tiles !== n || head.run !== W.run) throw new Error("trail_stream.bin.gz is for another flood. Run pack_trail_stream.py again.");
  const cols = ceil(sqrt(n)),
    rows = ceil(n / cols),
    flow = new Float32Array(cols * N * rows * N * 4),
    way = new Uint8Array(cols * N * rows * N * 4),
    sky = [0, 1].map(() => new Uint8Array(cols * H * rows * H * 4));
  let o = 4 + long;
  const take = (A, k) => {
      const a = new A(b.slice(o, o + k * A.BYTES_PER_ELEMENT));
      o += k * A.BYTES_PER_ELEMENT;
      return a;
    },
    step = take(Int16Array, 2 * n * n2),
    come = take(Uint16Array, n * n2),
    mud = take(Uint16Array, n * n2),
    dir = take(Int8Array, 4 * n * n2),
    hz = take(Uint8Array, n * 8 * H * H);
  // Beside the highway, water on ground the river does not climb to while it is still clear came down the wash: brown from the start
  const wash = (x, y) => hypot(x - 1160, y - 922) < 60 && T.hAt(x, y) > -14.4;
  for (let t = 0; t < n; t++) {
    const [tx, ty] = W.tiles[t];
    const at = (r, c, m) => (floor(t / cols) * m + r) * cols * m + (t % cols) * m + c;
    for (let c = 0; c < 2; c++) {
      let left = head.base[t][c],
        k = (2 * t + c) * n2;
      for (let r = 0; r < N; r++) {
        let v = (left += step[k]);
        for (let i = 0; i < N; i++, k++) {
          if (i) v += step[k];
          flow[4 * at(r, i, N) + c] = v * head.unit;
        }
      }
    }
    for (let r = 0, k = 0; r < N; r++)
      for (let i = 0; i < N; i++, k++) {
        const q = 4 * at(r, i, N),
          d = 4 * t * n2 + k;
        flow[q + 2] = 600 + come[t * n2 + k] / 100; // counted from 10 a.m.
        flow[q + 3] = new Uint8Array(dir.buffer)[d + 2 * n2] * 2;
        way[q] = dir[d] + 128;
        way[q + 1] = dir[d + n2] + 128;
        way[q + 2] = wash(T.X0 + tx * T.T + 2 * i, T.Y1 - ty * T.T - 2 * r) ? 0 : cl(Math.round((mud[t * n2 + k] / 100 - 115) * 1.7), 0, 255);
        way[q + 3] = dir[d + 3 * n2] ? 128 + dir[d + 3 * n2] : 0;
      }
    for (let s = 0; s < 8; s++)
      for (let r = 0, k = (8 * t + s) * H * H; r < H; r++)
        for (let i = 0; i < H; i++, k++) sky[s >> 2][4 * at(r, i, H) + (s & 3)] = hz[k];
  }
  const tex = (d, m, type) => {
    const t = new THREE.DataTexture(d, cols * m, rows * m, THREE.RGBAFormat, type);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  return {
    cols,
    rows,
    flow,
    way,
    patches: head.patches,
    U: {
      flT: { value: tex(flow, N, THREE.FloatType) },
      wyT: { value: tex(way, N, THREE.UnsignedByteType) },
      hz0: { value: tex(sky[0], H, THREE.UnsignedByteType) },
      hz1: { value: tex(sky[1], H, THREE.UnsignedByteType) },
    },
  };
}

export async function makeTrailWater({ R, S, T, U: G, weather, AN }) {
  const F = await streamSheets(T),
    W = T.J.water,
    { X0, Y1 } = T,
    U = {
      ...T.U,
      ...F.U,
      time: G.time,
      wT: { value: roughWater(AN) },
      smT: { value: roughWater(AN, true) },
      span: { value: new THREE.Vector2(715, 717.5) },
      sunD: { value: new THREE.Vector3(0, 1, 0) },
      sunC: { value: new THREE.Color() },
      skyC: { value: new THREE.Color() },
      fogC: { value: new THREE.Color() },
      fogD: { value: 0 },
      px: { value: 0.001 },
    };
  weather?.sky(S);
  weather?.rain(S, { depth: [13, 42, 120], lean: 0.14, foot: 1.7 });

  const HEAD = `#define TRAIL
const float rise=1.25;
${T.GLSL}
uniform sampler2D flT,wyT,wT;uniform vec2 span;
// L level, bed, d depth, V the current along the stream and Vc across it, back: meters behind the tip of the flood, mud: minutes since brown water came
struct Flood{float L,bed,d,V,Vc,back,mud;vec4 st;};
Flood flood(vec2 p){Flood w;vec2 f;vec2 s=trSlot(p,f)-1.;w.L=-99.;w.bed=0.;w.d=-99.;w.V=w.Vc=0.;w.back=1e3;w.mud=1.;w.st=vec4(0.,0.,1.,0.);if(s.y<-.5||s.x<-.5)return w;
  vec2 u=(vec2(mod(s.y,${F.cols}.),floor(s.y/${F.cols}.))*${N}.+.5+f*${N - 1}.)/vec2(${F.cols * N}.,${F.rows * N}.);
  w.bed=texture2D(trZ,trZuv(s.x,f)).r;vec4 a=texture2D(trA,u),b=texture2D(trB,u),g=texture2D(flT,u),y=texture2D(wyT,u);
  // arrival between nodes leans to the earlier ones, so a first trickle one node wide is not cut up by banks that flood much later
  {vec2 e=(vec2(mod(s.y,${F.cols}.),floor(s.y/${F.cols}.)))*${N}.+f*${N - 1}.,r=fract(e);ivec2 i=ivec2(e);vec4 A=vec4((1.-r.x)*(1.-r.y),r.x*(1.-r.y),(1.-r.x)*r.y,r.x*r.y);vec2 q0=texelFetch(flT,i,0).zw,q1=texelFetch(flT,i+ivec2(1,0),0).zw,q2=texelFetch(flT,i+ivec2(0,1),0).zw,q3=texelFetch(flT,i+ivec2(1,1),0).zw;vec4 C=vec4(q0.x,q1.x,q2.x,q3.x),K=C+1e4*step(A,vec4(1e-4));A*=exp(-max(C-min(min(K.x,K.y),min(K.z,K.w)),0.)/.7);g.zw=vec2(dot(A,C),dot(A,vec4(q0.y,q1.y,q2.y,q3.y)))/dot(A,vec4(1.));}
  w.st=vec4(g.xy,normalize(y.rg*2.-1.004+1e-4));float since=trM-g.z+.03*(texture2D(wT,g.xy/vec2(17.,11.)).b*2.-1.)*step(g.z,trM+.2),db=b.x-w.bed;vec2 c=mix(a.yz,b.yz,trK);w.L=mix(a.x,b.x,trK);w.back=since*g.w;
  // the first water comes as a tongue: nothing before it arrives, then as deep as the model's next saved state allows. Its tip is steep, but
  // never deeper than that
  float tongue=clamp(y.a*2.-1.02,0.,1.);w.back=mix(60.,w.back,step(.3,tongue));
  if(g.z>span.x-.4&&tongue>.02){float up=w.bed+(db<0.?db:max(db*clamp(since/max(span.y-g.z,.05),0.,1.),min(db,.11)*(1.-exp(-max(w.back,0.)/.55))));if(since<0.)up=w.bed-.02-.3*min(-since*4.,1.);w.L=mix(w.L,since<0.?min(w.L,up):max(w.L,up),smoothstep(.02,.35,tongue));c=mix(b.yz,c,smoothstep(-.4,.4,span.x-g.z));}
  // the first water is a hand deep and the model's levels are 2 m apart: a film up to 3 cm carries it over bumps between them
  w.L=max(w.L,w.bed+.03*smoothstep(0.,.8,w.back)*smoothstep(.3,.5,tongue)*smoothstep(-.14,-.02,w.L-w.bed)*step(g.z,trM));
  w.d=y.a<.49?-9.:w.L-w.bed;w.V=dot(c,w.st.zw);w.Vc=dot(c,vec2(-w.st.w,w.st.z));w.mud=trM-(y.b*150.+715.);return w;}
`.replace(
    "Flood flood(",
    `vec2 trZuv(float s,vec2 f){return (vec2(mod(s,${ceil(sqrt(T.J.tiles.length))}.),floor(s/${ceil(sqrt(T.J.tiles.length))}.))*${T.G}.+.5+f*${T.G - 1}.)/vec2(${ceil(sqrt(T.J.tiles.length)) * T.G}.,${ceil(T.J.tiles.length / ceil(sqrt(T.J.tiles.length))) * T.G}.);}\nFlood flood(`,
  );
  // the churning roll at the tip: froth and sticks pushed ahead, a hand high
  // short chop that rides the current, over the long waves of water.js
  const CHOP = `uniform sampler2D smT;float chop(vec2 q,vec2 vel,float d){float T=2.2,ph=time/T+lowN(q/41.)*.35,a=fract(ph),b=fract(ph+.5),w=1.-abs(2.*a-1.),A=length(vel);vec2 S=vec2(9.1,6.1),o=q-vel*(a-.5)*T,k=q-vel*(b-.5)*T;return (w*textureLod(smT,o/S+floor(ph)*.31,1.).b+(1.-w)*textureLod(smT,k/S+floor(ph+.5)*.43+.2,1.).b-.5)*min(.10*A,.5)*smoothstep(.05,.5,d);}\n`;
  // the two culvert boxes under Highway 24: where each comes out, and the way it points
  const JETS = `float jets(vec2 p){vec2 a=p-vec2(1163.5,926.2);if(dot(a,a)>400.)return 0.;const vec2 o=vec2(.74,.67);float j=0.;for(int i=0;i<2;i++){vec2 e=p-(i==0?vec2(1161.,929.4):vec2(1166.,923.1));float x=dot(e,o),y=dot(e,vec2(-o.y,o.x))/(.8+.16*max(x,0.));j=max(j,smoothstep(-1.2,.4,x)*exp(-max(x,0.)/5.5)*exp(-y*y));}return j*smoothstep(728.,742.,trM);}\n`;
  const ROLL = `float roll(Flood w,float t){if(w.back<0.||w.back>14.)return 0.;float n=lowN(vec2(w.st.x/9.-t*.21,w.st.y/5.))*.5+lowN(vec2(w.st.y/3.1,w.st.x/7.+t*.13))*.5;return min(.10,.7*max(w.d,0.))*exp(-pow((w.back-1.3)/1.5,2.))*(1.+1.4*n);}\n`;
  const m = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: U,
    vertexShader:
      HEAD +
      WAVES +
      ROLL +
      CHOP +
      JETS +
      `attribute vec3 at;varying vec3 vP;varying vec4 vS,vM,vK;
void main(){
  // the corners of the finer squares slide onto the coarser ones before the patch changes size, so no step or gap shows
  float n=position.z,reach=n>40.?${REACH[0]}.:n>20.?${REACH[1]}.:n>10.?${REACH[2]}.:1e8;vec2 g=position.xy;float far=distance(at.xy+g/n*${P}.,vec2(cameraPosition.x,-cameraPosition.z));
  g-=mod(g,2.)*smoothstep(reach*.72,reach*.98,far);vec2 p=at.xy+g/n*${P}.;
  Flood w=flood(p);vS=w.st;vM=vec4(0.,0.,0.,w.V);vK=vec4(0.);float y=w.L;
  // a corner of the mesh that stands on a wall takes the lowest level around it, or the water beside it would be drawn up the rock
  // Not near Highway 24, where a thin sheet really does stand above the pools on both sides of the road
  bool rock=distance(p,vec2(1160.,922.))>80.;if(rock&&w.d<-.05)for(int i=0;i<8;i++){vec2 o=vec2(cos(float(i)*.7854),sin(float(i)*.7854))*(n>10.?1.5:2.8);float l=trWater(p+o).x;if(l>-90.)y=min(y,l);}
  // on steep rock only: thin water the model leaves high on a wall does not pull the surface up after it: across the current it climbs no more than about 1 in 7
  if(rock&&y>-90.)for(int i=0;i<4;i++){float o=(i<2?1.6:3.3)*(i%2==0?1.:-1.);vec2 e=vec2(-w.st.w,w.st.z)*o;float l=trWater(p+e).x,b=trGround(p+e);if(l-b>.3&&max(w.bed,trGround(p-e*.6))-b>1.1*abs(o))y=min(y,l+.04+.15*abs(o));}
  if(w.d>-.35){float d=max(w.d,0.),V=w.V,b0,b1,h=waves(w.st.xy,d,V,b0),e=.4,fade=smoothstep(130.,50.,far);vec2 vel=vec2(V,w.Vc);vec2 s=vec2(-w.st.w,w.st.z);
    vec2 q=vec2(waves(w.st.xy+vec2(e,0.),d,V,b1)-h,waves(w.st.xy+vec2(0.,e),d,V,b1)-h)/e;
    float c0=chop(w.st.xy,vel,d);q+=vec2(chop(w.st.xy+vec2(e,0.),vel,d)-c0,chop(w.st.xy+vec2(0.,e),vel,d)-c0)/e;h+=c0;
    // rock close by on either side, where the current shears and foam gathers, and the bed falling away ahead
    float ls=trGround(p+s*1.7)-w.L,rs=trGround(p-s*1.7)-w.L,by=smoothstep(-.25,.9,max(ls,rs))*smoothstep(.1,.4,d),on=trGround(p+w.st.zw*1.4),up=trGround(p-w.st.zw*1.4),wall=smoothstep(-.1,1.1,on-w.L)*smoothstep(1.,3.2,V)*smoothstep(.15,.6,d),drop=smoothstep(.22,.55,(up-on)/2.8)*smoothstep(.6,2.,V)*smoothstep(1.4,.5,d);
    h+=wall*.13*sin(time*2.1+w.st.x*.55+w.st.y*.3)+by*.05*sin(time*2.7+w.st.x*1.1+4.*lowN(w.st.xy/23.));h*=1.-.8*drop;q*=1.-.8*drop;
    float jet=jets(p);h+=jet*(.16+.14*sin(time*3.1+w.st.x*.9)+.10*sin(time*4.7+w.st.y*1.3))*smoothstep(.1,.6,d);drop=max(drop,jet*.85*smoothstep(.05,.3,d));
    float r=roll(w,time);h+=r;Flood v=w;v.back+=.4;q.x-=(roll(v,time)-r)/.4*.7;
    h*=fade;vM=vec4(h,q*mix(.5,1.,fade),V);vK=vec4(b0,max(wall,by),V/sqrt(9.81*max(d,.08)),drop);y+=h;}
  vP=vec3(p.x,y,-p.y);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    fragmentShader:
      HEAD +
      WAVES +
      `
uniform sampler2D smT,hz0,hz1;uniform float fogD;uniform vec3 sunD,sunC,skyC,fogC;varying vec3 vP;varying vec4 vS,vM,vK;
float hz[8];
void skyline(vec2 p){vec2 f;float s=trSlot(p,f).g-1.;vec2 u=(vec2(mod(s,${F.cols}.),floor(s/${F.cols}.))*${H}.+.5+f*${H - 1}.)/vec2(${F.cols * H}.,${F.rows * H}.);vec4 a=texture2D(hz0,u),b=texture2D(hz1,u);hz=float[8](a.x,a.y,a.z,a.w,b.x,b.y,b.z,b.w);}
// how fast the minute brown water comes changes across the ground, in minutes a meter. Taken from the nodes, because differences between
// neighboring pixels are too coarse up close and drew dots
float browning(vec2 p){vec2 f;vec2 s=trSlot(p,f)-1.;vec2 e=vec2(mod(s.y,${F.cols}.),floor(s.y/${F.cols}.))*${N}.+f*${N - 1}.,r=fract(e);ivec2 i=ivec2(e);float a=texelFetch(wyT,i,0).b,b=texelFetch(wyT,i+ivec2(1,0),0).b,c=texelFetch(wyT,i+ivec2(0,1),0).b,d=texelFetch(wyT,i+ivec2(1,1),0).b;return 75.*length(vec2(mix(b-a,d-c,r.y),mix(c-a,d-b,r.x)));}
float skyl(vec2 r){float k=mod(atan(r.y,r.x)*1.2732395+8.,8.);int i=min(int(k),7);return mix(hz[i],hz[(i+1)&7],k-float(i));}
void main(){vec2 p=vec2(vP.x,-vP.z);Flood w=flood(p);float d=w.d,V=w.V,A=abs(V);vec2 q=vS.xy,f=normalize(vS.zw),c2=vec2(-f.y,f.x);
  float lap=d+min(vM.x,d+.1)*.6+.02*sin(time*1.3+q.x*1.1+2.*sin(q.y*.7));if(d<.012||lap<0.||d<.05&&A<.12)discard;
  vec3 v=cameraPosition-vP;float z=length(v);v/=z;
  // two copies of each pattern ride the current by turns; each starts again somewhere else while it is faded out
  float T=2.2,ph=time/T+lowN(q/41.)*.35,a=fract(ph),b=fract(ph+.5),wa=1.-abs(2.*a-1.),wb=1.-wa,even=1./sqrt(wa*wa+wb*wb);vec2 vel=vec2(V,w.Vc),oa=q-vel*(a-.5)*T,ob=q-vel*(b-.5)*T,ja=fract(floor(ph)*vec2(.618,.414)),jb=fract(floor(ph+.5)*vec2(.732,.236)+.5);
  #define RIDE(X,S,O) ((texture2D(X,oa/(S)+ja+O)*wa+texture2D(X,ob/(S)+jb+O)*wb)*2.-1.)
  vec4 big=RIDE(smT,vec2(11.,7.7),0.),mid=RIDE(smT,vec2(4.7,3.4),.3),line=RIDE(smT,vec2(31.,4.6),.13),fine=RIDE(wT,vec2(2.3,1.3),.7),held=texture2D(smT,(q-vec2(time*.5+.25*sin(time*.8+q.y*.6),0.))/vec2(7.9,12.)+.61)*2.-1.,small=RIDE(smT,vec2(1.9,1.5),.45);
  vec4 lace=RIDE(wT,vec2(3.7,1.15),.21);
  // within a few steps: hand-sized ripples, and the bubbles and holes in the foam. They ride the current too, but are laid out on the ground
  // itself, because the distances along the stream are stretched where it bends or narrows
  float near=smoothstep(18.,3.,z);vec2 go=f*V+c2*w.Vc;oa=p-go*(a-.5)*T;ob=p-go*(b-.5)*T;vec4 web=RIDE(wT,1.1,.37)*even,rip=RIDE(wT,1.7,.83)*even;
  // brown water folds into the river's own along a ragged line
  w.mud=smoothstep(-1.5,2.5,w.mud+(mid.b*.7+big.b*1.1)*even*min(browning(p),40.));
  float close=smoothstep(34.,7.,z),F=abs(vK.z);
  // boils: slick domes that well up where the water is deep, spread and drift off
  float slick=0.,rim=0.;vec2 heave=vec2(0.);{vec2 c=(q-vec2(time*V*.0+time*2.2,0.))/vec2(7.3,5.7),i=floor(c);c-=i;float n=wh(dot(i,vec2(1.,57.))),life=fract(time/6.+n*9.),r=mix(.07,.38,sqrt(life));vec2 e=c-.5-.16*(vec2(wh(n*7.1),wh(n*3.7))-.5);float l=length(e)+.05*big.b+.02*mid.b,on=step(.38,n)*sin(3.14159*life)*smoothstep(.5,1.1,d)*smoothstep(.8,2.,A);slick=on*smoothstep(r,r*.72,l);rim=on*exp(-pow((l-r)/.03,2.));heave=normalize(e+1e-4)*(-.16*slick*l/r-.20*rim);}
  float tip=smoothstep(11.,1.,w.back)*step(0.,w.back),lip=exp(-max(w.back,0.)/1.5)*step(0.,w.back),drop=vK.w,shoal=1.-smoothstep(.30,.95,d),busy=smoothstep(.2,3.2,A)*(.50+.65*smoothstep(.55,1.1,F))*(1.-.75*slick),riffle=smoothstep(.55,1.,F)*shoal*smoothstep(.03,.15,d);
  vec2 g=vM.yz*1.1+heave*.8+((big.rg*.22+mid.rg*.25+small.rg*.34*close)*even+held.rg*.09)*(busy+.16)+held.rg*vec2(.22,.10)*riffle+fine.rg*even*(.05+.10*busy+.12*(riffle+vK.x+vK.y*.5)+.30*tip)*close;
  vec2 wg=f*g.x+c2*g.y+rip.rg*near*(.05+.17*busy);vec3 n=normalize(vec3(-wg.x,1.,wg.y));
  // light: the open sky above, less of it between high walls, and red light off the walls
  skyline(p);float open=0.;for(int i=0;i<8;i++)open+=1.-hz[i]*hz[i];open=clamp(open*.125,.05,1.);
  float key=max(dot(n,normalize(vec3(f.x*.55,.80,-f.y*.55))),0.),lit=clamp(.16+1.02*key*key*key+vM.x*.30,0.,1.25);
  vec3 light=skyC*(open*mix(.42,1.18,lit)+(1.-open)*vec3(.20,.125,.095)*mix(.7,1.2,lit)),sun=sunC*max(dot(n,sunD),0.)*smoothstep(-.03,.05,sunD.y-skyl(vec2(sunD.x,-sunD.z)+1e-4));light+=sun*1.2;
  // thick coral mud, darker in long streaks and in the troughs. The river's own water is thinner, darker and greener
  float tone=.56+.20*line.b*even+.07*big.b+.10*mid.b*busy+.06*fine.b*close+.13*rip.b*near*(.3+busy)+vM.x*.55;
  vec3 mud=mix(${rgb(MUD.deep)},${rgb(MUD.coral)},smoothstep(-.12,.95,tone))*vec3(1.06,.98,.92);mud=mix(mud,${rgb(MUD.coral)}*.86,.35*slick);
  vec3 own=mix(vec3(.105,.092,.058),vec3(.21,.17,.105),smoothstep(-.1,1.,tone));mud=mix(own,mud,w.mud);
  vec3 c=mud*light;
  // foam: on breaking crests, along the walls and shallows, in long lines down the current, over drops, and thick at the tip of the flood
  float net=.5+(mid.b*.30+small.b*.26+line.b*.16+lace.a*.10)*even,lines=smoothstep(.35,1.,line.a*even)*smoothstep(-.4,.5,mid.b+big.b)*smoothstep(.7,2.4,A),shore=exp(-pow((d-.10)/.09,2.))*smoothstep(.2,1.4,A);
  float amount=clamp(vK.x*.62*smoothstep(-.02,.20,vM.x+.08)+lines*.62+vK.y*(.40+.25*held.b)+shore*.5+rim*.22+riffle*.46*smoothstep(-.2,.8,held.b)+tip*(.62+.25*big.b)+lip*.6+drop*(.72+.35*line.b),0.,1.)*mix(.35,1.,w.mud);
  float foam=smoothstep(.98-amount,1.32-amount,net)*smoothstep(0.,.25,amount);foam*=mix(1.,smoothstep(-.75,.25,fine.a*even+foam-.3),.75*mix(.4,1.,close));foam*=mix(1.,smoothstep(-.35,.55,web.a+foam*1.3-.55),.85*near);float bub=mix(.76,.70,tip)+mix(.24,.42,tip)*smoothstep(-.6,.7,fine.b*1.2+.5*small.b);bub*=1.+near*(.16*web.b+.10*web.a);
  c=mix(c,mix(${rgb(MUD.froth)},${rgb(MUD.foam)},foam*(.7-.5*tip))*vec3(1.08,.93,.88)*bub*light*1.06,foam*mix(.82,.94,tip));
  // the sky lies on the water in soft patches, never as hard glints: rough water blurs what it mirrors
  float nv=max(dot(n,v),.02),fr=(.03+.30*pow(1.-nv,3.2))*(1.-foam*.75);vec3 r=reflect(-v,normalize(mix(n,vec3(0.,1.,0.),.40)));r.y=max(r.y,.02+.15*r.y*r.y);vec2 to=normalize(r.xz*vec2(1.,-1.)+1e-4);float sk=skyl(to),blur=.20+.10*smoothstep(4.,40.,z),up=smoothstep(-blur,blur*1.3,r.y-sk*.8);
  // wet walls in the water: near black with pale upright strips, which the waves break into short streaks
  // set by the bearing, not by the current: where the current turns, that drew rings on slow water
  float az=atan(to.y,to.x),pw=dot(p,vec2(.7)),strip=textureLod(smT,vec2(az*.7958+pw/19.,r.y*.10+.2),1.).b*2.-1.+.5*(textureLod(smT,vec2(az*2.069+pw/7.3,r.y*.14+.7),1.).b*2.-1.);
  vec3 rock=mix(vec3(.060,.040,.034),vec3(.50,.31,.215),smoothstep(-.15,.75,strip))*(.5+1.1*r.y)*(.35+.65*open);c=mix(c,mix(rock*skyC,skyC*vec3(.97,.90,.86),up),fr);
  c+=sunC*pow(max(dot(reflect(-v,n),sunD),0.),60.)*.8*(1.-foam)*smoothstep(-.03,.05,sunD.y-skyl(vec2(sunD.x,-sunD.z)+1e-4));
  // wet ground shows through the thinnest water, and through the river until it turns brown
  float thick=mix(1.-exp(-max(d,0.)*3.2),smoothstep(0.,.022,lap),w.mud);thick=max(thick,foam*.9);
  c*=mix(.72,1.,smoothstep(0.,.14,lap));c=mix(c,fogC,1.-exp(-fogD*fogD*z*z));gl_FragColor=vec4(c,thick);
  #include <colorspace_fragment>
}`,
  });

  // patches of water that ever get wet
  const patches = F.patches.map(([x, y, first, lo, hi]) => ({ x, y, first, lo: lo - 0.6, hi: hi + 0.8 }));
  const grids = CELLS.map((n) => {
    const g = new THREE.InstancedBufferGeometry(),
      p = [],
      I = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        p.push(i, j, n);
        if (i < n && j < n) {
          const k = j * (n + 1) + i;
          I.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1);
        }
      }
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(I);
    const at = new THREE.InstancedBufferAttribute(new Float32Array(patches.length * 3), 3);
    at.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("at", at);
    g.instanceCount = 0;
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = 2;
    S.add(o);
    return { g, at };
  });
  const view = new THREE.Frustum(),
    M = new THREE.Matrix4(),
    box = new THREE.Box3();
  let now = 715;
  function cull(cam) {
    cam.updateMatrixWorld();
    view.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const count = CELLS.map(() => 0),
      cx = cam.position.x,
      cy = -cam.position.z;
    for (const b of patches) {
      if (b.first > now) continue;
      const far = hypot(max(b.x - cx, 0, cx - b.x - P), max(b.y - cy, 0, cy - b.y - P));
      if (far > 1400) continue;
      box.min.set(b.x, b.lo, -b.y - P);
      box.max.set(b.x + P, b.hi, -b.y);
      if (!view.intersectsBox(box)) continue;
      const l = REACH.findIndex((r) => far < r);
      grids[l].at.setXYZ(count[l]++, b.x, b.y, 0);
    }
    grids.forEach(({ g, at }, l) => {
      g.instanceCount = count[l];
      at.clearUpdateRanges();
      at.addUpdateRange(0, count[l] * 3);
      at.needsUpdate = true;
    });
  }
  // sticks, branches and mats of juniper litter: most of it rides at the tip of the flood, the rest drifts with the current near the camera
  const woodM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
    bits = [];
  woodM.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader =
      HEAD +
      WAVES +
      ROLL +
      CHOP +
      "varying float vUp;\n" +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `vec4 mvPosition=instanceMatrix*vec4(transformed,1.);{vec2 o=vec2(instanceMatrix[3].x,-instanceMatrix[3].z);Flood w=flood(o);float d=max(w.d,0.),b,h=waves(w.st.xy,d,w.V,b);vec2 vel=vec2(w.V,w.Vc),e=vec2(mvPosition.x,-mvPosition.z)-o,g=vec2(waves(w.st.xy+vec2(.6,0.),d,w.V,b)-h,waves(w.st.xy+vec2(0.,.6),d,w.V,b)-h)/.6;h+=chop(w.st.xy,vel,d)+roll(w,time);vUp=mvPosition.y-instanceMatrix[3].y;mvPosition.y+=max(w.L,w.bed+.02)+h+dot(e,w.st.zw*g.x+vec2(-w.st.w,w.st.z)*g.y)*.8;}mvPosition=viewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`,
      );
    s.fragmentShader =
      "varying float vUp;\n" +
      s.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb*.8,${rgb(MUD.deep)},.6*smoothstep(.05,-.02,vUp));`);
  };
  ["log", "branch", "litter"].forEach((kind, j) => {
    for (let f = 0; f < 2; f++) {
      const n = [9, 34, 44][j],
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
          at: 0.2 + 7 * rnd(i, f, 76) ** 2, // meters behind the tip where it settles
          turn: 6.28 * rnd(i, f, 72),
          spin: (rnd(i, f, 73) - 0.5) * 0.9,
          size: j === 0 ? 0.6 + 1.1 * u * u : j === 1 ? 0.35 + 0.75 * u : 0.35 + 0.7 * u,
          lag: 0.8 + 0.2 * rnd(i, f, 74),
          side: rnd(i, f, 75) - 0.5,
        });
      }
    }
  });
  const node = (x, y) => {
    // the nearest node of the packed sheets: arrival, pace and direction
    const i = floor((x - X0) / T.T),
      j = floor((Y1 - y) / T.T),
      s = i < 0 || j < 0 || i >= T.NX || j >= T.NY ? -1 : T.wslot[j * T.NX + i];
    if (s < 0) return null;
    const c = Math.round(((x - X0) % T.T) / 2),
      r = Math.round(((Y1 - y) % T.T) / 2),
      k = 4 * ((floor(s / F.cols) * N + r) * F.cols * N + (s % F.cols) * N + c);
    return F.way[k + 3] < 126 ? null : { come: F.flow[k + 2], pace: F.flow[k + 3], u: (F.way[k] - 128) / 127, v: (F.way[k + 1] - 128) / 127, tongue: (F.way[k + 3] - 129) / 126 };
  };
  const mat = new THREE.Matrix4(),
    qt = new THREE.Quaternion(),
    eu = new THREE.Euler(),
    v3 = new THREE.Vector3(),
    z3 = new THREE.Vector3();
  let clock = 0,
    tips = [],
    wet = [],
    room = 0,
    seen = [1e9, 0, 0];
  // where wood can start: along the tip if it is within 90 m, and on open water all round
  function survey(x, y) {
    tips = [];
    wet = [];
    for (const b of patches) {
      if (b.first > now || hypot(b.x + 8 - x, b.y + 8 - y) > 95) continue;
      for (let c = 1; c < P; c += 2)
        for (let a = 1; a < P; a += 2) {
          const n = node(b.x + a, b.y + c);
          if (!n || n.come > now) continue;
          const back = (now - n.come) * n.pace;
          if (n.tongue > 0.3 && back < 12 && n.pace < 400) T.depthAt(b.x + a, b.y + c) > 0.03 && tips.push([b.x + a, b.y + c]);
          else if ((a + c) % 4 === 0 && T.depthAt(b.x + a, b.y + c) > 0.3) wet.push([b.x + a, b.y + c]);
        }
    }
    // a wide, deep edge carries a raft of it, a trickle only a few sticks
    room = tips.reduce((q, [a, c]) => q + min(T.depthAt(a, c), 0.4) * 16, 0) + wet.length;
    seen = [x, y, now];
  }
  function drift(dt, cam) {
    clock += dt;
    const cx = cam.position.x,
      cy = -cam.position.z;
    if (hypot(cx - seen[0], cy - seen[1]) > 12 || abs(now - seen[2]) > 0.04) {
      const jump = hypot(cx - seen[0], cy - seen[1]) > 60 || abs(now - seen[2]) > 1;
      survey(cx, cy);
      if (jump) for (const b of bits) b.age = -1;
    }
    for (const b of bits) {
      if (b.age < 0) {
        const from = tips.length && (b.i % 4 || !wet.length) ? tips : wet;
        if (!from.length || (rnd(b.i, b.j, 77) * bits.length) / 2 > room) {
          b.o.setMatrixAt(b.i, mat.makeScale(0, 0, 0));
          b.o.instanceMatrix.needsUpdate = true;
          continue;
        }
        [b.x, b.y] = from[floor(Math.random() * from.length)];
        b.x += Math.random() - 0.5;
        b.y += Math.random() - 0.5;
        b.age = 0;
      }
      const n = node(b.x, b.y),
        w = n && T.waterAt(b.x, b.y),
        back = n ? (now - n.come) * n.pace : -9;
      let k = 0;
      if (!w || back < -0.5 || hypot(b.x - cx, b.y - cy) > 110) b.age = -1;
      else {
        const front = n.tongue > 0.3 && back < 14 && n.pace < 400;
        let { u, v } = w,
          l = hypot(u, v);
        if (front) {
          // at the tip the wood is shoved along at the tip's own pace, and jostles in place
          const push = cl(back - b.at, -1, 1) * 0.9;
          u = n.u * push;
          v = n.v * push;
          l = 0.6;
        }
        const sway = (front ? 0.12 : 0.35) * sin(clock * (front ? 1.7 : 0.4) + b.turn * 3) + (front ? 0 : b.side * 0.3);
        b.x += (u * b.lag - n.v * sway) * dt;
        b.y += (v * b.lag + n.u * sway) * dt;
        b.turn += (b.spin * (front ? 1.6 * sin(clock * 1.3 + b.i) : 1) + 0.55 * sin(2 * (Math.atan2(n.v, n.u) - b.turn)) * min(1, l / 2) * (b.j === 2 ? 0.2 : 1)) * dt;
        b.age += dt;
        k = min(1, b.age / 0.8) * cl(T.depthAt(b.x, b.y) / 0.05 + (b.j === 2 ? 0.6 : 0.2));
        if (!front && (T.depthAt(b.x, b.y) < 0.12 || (l < 0.12 && b.age > 6))) b.age = -1;
      }
      b.o.setMatrixAt(
        b.i,
        mat.compose(
          v3.set(b.x, (b.j ? 0.015 : -0.02) * b.size, -b.y),
          qt.setFromEuler(eu.set(b.j === 2 ? 0 : 0.5 * sin(clock * 0.7 + b.size * 9), b.turn, 0.06 * sin(clock * 1.3 + b.size * 5))),
          z3.setScalar(max(k, 1e-3) * b.size),
        ),
      );
      b.o.instanceMatrix.needsUpdate = true;
    }
  }
  return {
    uniforms: U,
    patches,
    node,
    tips: () => tips,
    set(mins, e) {
      now = mins;
      const t = W.times;
      let f = 0;
      while (f < t.length - 2 && t[f + 1] <= mins) f++;
      U.span.value.set(t[f], t[f + 1]);
      U.sunD.value.copy(e.sunD);
      U.sunC.value.set(0xfff1dc).multiplyScalar(e.direct * 0.22);
      U.skyC.value.copy(e.skyC);
      U.fogC.value.copy(e.fogC);
      U.fogD.value = e.fogD;
    },
    step(dt, cam) {
      cull(cam);
      drift(dt, cam);
    },
  };
}
