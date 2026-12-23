// Bear Canyon pouring off the cliff at the trailhead. The amount of water is the flood model's. The lip, the wall and the
// ledge about 12 m down are the lidar surface: the water is pushed clear of the real rock everywhere. The ropes, the surges,
// how the water breaks on the ledge, the spray, the wet rock and the stream above the lip are drawn in.
import * as THREE from "three";
import { rnd } from "./twigs.js";
import { unzip } from "./data.js";
import { MUD } from "./water.js";
import { relief } from "./rock.js";
const { min, max, floor, hypot } = Math;
// a frame on the rim: a runs along the cliff (to the northeast), d out from it, z up
const O = [250.5, 94.5],
  OUT = [-0.6, 0.8],
  ALONG = [0.8, 0.6],
  LEDGE = 59.9,
  FOOT = 48.8;
// the bed of Bear Canyon above the lip, traced on the lidar
const BROOK = [
    [271.5, 55],
    [267, 60.5],
    [264.5, 65],
    [261, 69],
    [257, 72],
    [254.6, 76],
    [253.6, 80],
    [252.6, 84],
    [251.8, 88],
    [251.6, 91.5],
    [251.1, 94],
    [250.5, 94.9],
  ];
// the rock surface near the fall, from the drawn terrain: its triangles, and how far out the wall stands at each a and z
function readRock(S, hAt) {
  const na = 41,
    nz = 53,
    w = new Float32Array(na * nz).fill(-9),
    keep = [];
  let pos = null,
    nor = null;
  S.traverse((o) => {
    const g = o.geometry;
    if (!o.isMesh || !g.index || !g.attributes.ao || !g.boundingBox || (pos && g.attributes.position !== pos)) return;
    const b = g.boundingBox;
    if (b.max.x < 225 || b.min.x > 275 || b.max.z < -125 || b.min.z > -75 || g === readRock.last) return;
    readRock.last = g; // each piece is drawn twice, depth first
    pos = g.attributes.position;
    nor = g.attributes.normal;
    const P = pos.array,
      I = g.index.array,
      q = [0, 0, 0];
    for (let i = 0; i < I.length; i += 3) {
      const x = P[3 * I[i]] - O[0],
        y = -P[3 * I[i] + 2] - O[1],
        d = x * OUT[0] + y * OUT[1],
        a = x * ALONG[0] + y * ALONG[1];
      if (d < -7 || d > 17 || Math.abs(a) > 15) continue;
      keep.push(I[i], I[i + 1], I[i + 2]);
      for (let u = 0; u <= 4; u++)
        for (let v = 0; v <= 4 - u; v++) {
          for (let c = 0; c < 3; c++)
            q[c] = (P[3 * I[i] + c] * u + P[3 * I[i + 1] + c] * v + P[3 * I[i + 2] + c] * (4 - u - v)) / 4;
          const ex = q[0] - O[0],
            ey = -q[2] - O[1],
            D = ex * OUT[0] + ey * OUT[1],
            A = Math.round((ex * ALONG[0] + ey * ALONG[1] + 10) * 2),
            Z = Math.round((q[1] - 48) * 2);
          if (A >= 0 && A < na && Z >= 0 && Z < nz) w[Z * na + A] = max(w[Z * na + A], min(D, 6.8));
        }
    }
  });
  const t = new Float32Array(na * nz * 4);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < na; i++) {
      const at = (k) => w[j * na + min(na - 1, max(0, k))],
        a = i / 2 - 10,
        bed = (d) => hAt(O[0] + a * ALONG[0] + d * OUT[0], O[1] + a * ALONG[1] + d * OUT[1]);
      t[4 * (j * na + i)] = at(i - 1) * 0.25 + at(i) * 0.5 + at(i + 1) * 0.25;
      t[4 * (j * na + i) + 1] = bed(-0.9);
    }
  const tex = new THREE.DataTexture(t, na, nz, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, pos, nor, keep };
}
const END = "\n#include <colorspace_fragment>\n}";
const skin = (uniforms, vertexShader, fragmentShader, more) =>
  new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms, vertexShader, fragmentShader, ...more });
function put(S, g, m, order) {
  const o = new THREE.Mesh(g, m);
  o.frustumCulled = false;
  o.renderOrder = order;
  S.add(o);
  return o;
}
const rgb = (c, k = 1) => "vec3(" + c.map((v) => (v * k).toFixed(3)).join() + ")";
const common = (NOISE) =>
  NOISE +
  `uniform float time,much,fogD;uniform vec3 skyC,sunC,fogC;
    const vec2 TAIL=vec2(-.91,-.41); // the way the pool drains
    const vec3 DARK=${rgb(MUD.deep, 0.72)},MID=${rgb(MUD.coral, 0.74)},PALE=${rgb(MUD.froth)},SHADE=vec3(.115,.046,.030),BODY=vec3(.455,.205,.135),CREST=vec3(.80,.465,.335),BLACK=vec3(.030,.013,.010);
    vec2 g2(vec2 p){float a=gh(p)*6.2831853;return vec2(cos(a),sin(a));}
    // smooth noise and its slope
    vec3 nd(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.),ga=g2(i),gb=g2(i+vec2(1,0)),gc=g2(i+vec2(0,1)),gd=g2(i+vec2(1,1));float a=dot(ga,f),b=dot(gb,f-vec2(1,0)),c=dot(gc,f-vec2(0,1)),d=dot(gd,f-vec2(1,1)),k=a-b-c+d;return vec3(a+u.x*(b-a)+u.y*(c-a)+u.x*u.y*k,ga+u.x*(gb-ga)+u.y*(gc-ga)+u.x*u.y*(ga-gb-gc+gd)+du*(u.yx*k+vec2(b,c)-a));}
    // round lobes with sharp creases between them
    vec3 lobe(vec2 p){vec3 n=nd(p);float a=sqrt(n.x*n.x+.006);return vec3(a,n.x/a*n.yz)*2.4;}
    // lobes about w meters across, set at the lip at time b and carried down at v m/s. Falling water stretches what it carries, so the
    // lobes tear into shorter ones as they speed up. Gives height, slope along the cliff, slope upward
    vec3 lobes(float a,float b,float v,float w){float x=log2(max(v,1.)/w*.5),k=floor(x),m=smoothstep(.15,.85,x-k),f=exp2(k);vec3 r=vec3(0.);if(m<.999){vec3 n=lobe(vec2(a/w+k*17.3+w*5.,b*f));r+=(1.-m)*n*vec3(1.,1./w,f/v);}if(m>.001){vec3 n=lobe(vec2(a/w+k*17.3+17.3+w*5.,b*f*2.));r+=m*n*vec3(1.,1./w,2.*f/v);}return r;}
    vec3 haze(vec3 c,vec3 p){float q=fogD*length(cameraPosition-p);return mix(c,fogC,1.-exp(-q*q));}
    vec3 light(float up){return skyC*mix(.42,1.06,up)+sunC*.5*up;}
`;
// a clump of water that tears into drops. vk.y: 0 a clump, .5 blown drops in a thin haze, 1 mist
const TORN =
  `varying vec2 u;varying vec4 vk;varying vec3 vP;void main(){float d=length(u);if(d>1.)discard;vec2 s=vec2(vk.w*61.,vk.w*37.);float n=gn(u*2.1+s),f=gn(u*vec2(5.2,3.6)+s*1.7),up=clamp(.52+(n-gn(u*2.1+s+vec2(0.,.55)))*1.1+u.y*.16,0.,1.);
        float body=1.-d*d+(n-.5)*.9,drops=smoothstep(.50,.72,f+.25*n-.08)*smoothstep(1.,.55,d),o=mix(smoothstep(.30,.85,body+(f-.5)*.7),drops,smoothstep(.25,.95,vk.x)),mist=smoothstep(1.,.0,d+(n-.5)*.8);mist*=mist*.6+.4;
        float grain=smoothstep(.60,.80,gn(u*vec2(9.,6.5)+s*2.3)*.7+gn(u*vec2(19.,13.)+s)*.3)*smoothstep(1.,.25,d);o=vk.y<.25?o*.92:vk.y<.75?mist*.30+grain*.85:mist;
        vec3 c=mix(mix(BODY*.62,BODY,.3+.7*n),CREST,smoothstep(.35,1.,up*.70+f*.15+vk.x*.38)*.72)*light(up);c=mix(c,mix(BODY,CREST,.42+.3*n)*light(.72),step(.25,vk.y));gl_FragColor=vec4(haze(c,vP),o*vk.z);` +
  END;
export async function makeWaterfall({ S, U, NOISE, LEVEL, lv, hAt, rain }) {
  const rock = readRock(S, hAt),
    uniforms = {
      ...lv,
      time: U.time,
      much: U.fall,
      skyC: U.skyC,
      sunC: U.sunC,
      fogC: U.fogC,
      fogD: U.fogD,
      rockT: { value: rock.tex },
    };
  const COMMON = common(NOISE);
  const f2 = (v) => v.toFixed(2);
  const PATH = `uniform sampler2D rockT;
    vec4 rock(float a,float z){return texture2D(rockT,vec2((a*2.+20.5)/41.,(z*2.-95.5)/53.));}
    vec3 place(float a,float d,float z){vec2 p=vec2(${O})+vec2(${ALONG})*a+vec2(${OUT})*d;return vec3(p.x,z,-p.y);}
    float surge(float b,float a){return gn(vec2(b*.62,3.7))*.55+gn(vec2(b*1.9,a*.5+9.))*.45-.5;}
    float lz(float a){return LEDGE+3.4*nd(vec2(a*.62,2.3)).x+1.1*nd(vec2(a*2.1,7.)).x;}
    // where water that left the lip at a0, at time b, is t seconds later. l is 0 for water close to the rock, 1 for water thrown farthest.
    // Gives a, d, z and the speed down; broke is how hard it hit the ledge, after the seconds since
    vec4 path(float a0,float mid,float l,float t,float b,out float broke,out float after){
      float sq=sqrt(much),g=9.81,su=surge(b,a0),v=(.30+2.0*l)*(.30+.72*sq)*(1.+1.1*su),z0=rock(a0,72.).g+(.10+.55*sq)*max(0.,1.-pow(abs(a0-mid)/3.4,2.)),tl=sqrt(2.*max(z0-lz(a0),.1)/g),d=-.8+v*min(t,tl)+.5*min(t,.5);
      float z=z0-.5*g*min(t,tl)*min(t,tl),a=a0+(a0-mid)*.10*min(t,tl),w=g*t;after=max(t-tl,0.);
      broke=(1.-smoothstep(-.3,1.3,d-.2-rock(a0,lz(a0)).r))*step(tl,t);float hit=1.-smoothstep(-.3,1.3,(-.55+v*tl)-.2-rock(a0,lz(a0)).r);
      if(after>0.){float vz=g*tl*mix(1.,.13,hit);z=lz(a0)-vz*after-.5*g*after*after;d=max(d,mix(d,rock(a0,lz(a0)).r+.1,smoothstep(0.,.18,after)))+(v*mix(1.,.45,hit)+hit*(.25+2.1*l)*sq*(1.+1.2*su))*after;a+=(a0-mid)*(.10+.30*hit)*after+hit*(nd(vec2(a0*.8,b*.9)).x*.55)*after;w=vz+g*after;}
      float r=rock(a,z).r+.10+.35*l*sq,k=.35;d=max(d,r)+.25*k*pow(max(k-abs(d-r),0.)/k,2.);return vec4(a,d,z,w);}
    // seconds from the lip to the stream
    float last(float a0,float mid,float l){float sq=sqrt(much),g=9.81,v=(.30+2.0*l)*(.30+.72*sq),tl=sqrt(2.*(rock(a0,72.).g+.4-lz(a0))/g),hit=1.-smoothstep(-.3,1.3,(-.55+v*tl)-.2-rock(a0,lz(a0)).r),vz=g*tl*mix(1.,.13,hit);return tl+(sqrt(vz*vz+2.*g*(lz(a0)-FOOT+.5))-vz)/g;}
`
    .replaceAll("LEDGE", f2(LEDGE))
    .replaceAll("FOOT", f2(FOOT));
  const add = (g, m, order) => put(S, g, m, order);
  const water = (v, f, more) => skin(uniforms, v, f, more);
  // wet rock: the same triangles as the wall, darkened where water runs and splashes
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", rock.pos);
    g.setAttribute("normal", rock.nor);
    g.setIndex(rock.keep);
    add(
      g,
      water(
        "varying vec3 vP,vN;void main(){vP=position;vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
        COMMON +
          `varying vec3 vP,vN;void main(){vec2 p=vec2(vP.x,-vP.z)-vec2(${O});float a=dot(p,vec2(${ALONG})),d=dot(p,vec2(${OUT})),z=vP.y,down=clamp((72.-z)/23.,0.,1.),sq=min(sqrt(much),1.05);
        float n=gn(vec2(a*1.1,z*.35))*.55+gn(vec2(a*3.3+5.,z*.5+9.))*.30+gn(vec2(a*7.,z*2.3))*.15,drip=gn(vec2(a*2.1+3.,z*.09));
        float half_=(.9+2.0*sq)*(1.+.7*down)+.7*sq*smoothstep(60.5,59.,z),m=1.-smoothstep(-1.2,2.4,abs(a-.1-.4*down)-half_+(n-.5)*4.-drip*1.4*down);
        float side=smoothstep(.35,.8,much);m=max(m,side*(1.-smoothstep(-.4,1.,abs(a+6.4)-.7-.7*down+(n-.5)*2.)));
        float foot=1.-smoothstep(3.,6.6,length(vec2(a*.8,d-5.6))+(n-.5)*3.);m=max(m,foot*sq*mix(.45,1.,smoothstep(.9,.6,vN.y)));m*=smoothstep(.004,.05,much)*smoothstep(-4.5,-1.,d+(n-.5)*2.);
        if(m<.01)discard;gl_FragColor=vec4(haze(BLACK,vP),m*mix(.38,.80,smoothstep(.35,.85,m+(n-.5)*.6)*smoothstep(.85,.6,vN.y)));` +
          END,
        {
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
        },
      ),
      1,
    );
  }
  // the stream above the lip
  {
    const P = [],
      Q = [],
      I = [],
      across = 12;
    {
      const wide = 5,
        line = BROOK,
        c = new THREE.CatmullRomCurve3(line.map(([x, y]) => new THREE.Vector3(x, 0, -y))),
        n = Math.ceil(c.getLength() / 0.5),
        first = P.length / 3,
        long = c.getLength();
      let low = 1e9;
      for (let j = 0; j <= n; j++) {
        const p = c.getPointAt(j / n),
          t = c.getTangentAt(j / n);
        low = min(low, hAt(p.x, -p.z)); // the bed only falls
        for (let i = 0; i <= across; i++) {
          const e = (i / across) * 2 - 1;
          P.push(p.x - t.z * e * wide, low, p.z + t.x * e * wide);
          Q.push(e * wide, (j / n) * long, long - (j / n) * long);
          if (i < across && j < n) {
            const k = first + j * (across + 1) + i;
            I.push(k, k + 1, k + across + 1, k + 1, k + across + 2, k + across + 1);
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("q", new THREE.Float32BufferAttribute(Q, 3));
    g.setIndex(I);
    add(
      g,
      water(
        "attribute vec3 q;uniform float much;varying vec3 vq,vP;void main(){vq=q;vP=position+vec3(0.,.06+.50*sqrt(much)-smoothstep(1.2,0.,q.z)*.10,0.);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}",
        COMMON +
          LEVEL +
          `varying vec3 vq,vP;void main(){float d=vP.y-ground(vec2(vP.x,-vP.z)),v=2.6+.9*smoothstep(4.,0.,vq.z);if(d<0.)discard;float b=time-vq.y/3.;vec3 h=lobes(vq.x,b,v,1.5)*.65+lobes(vq.x+9.,b*1.13,v,.55)*.35*(1.-smoothstep(.12,.4,length(fwidth(vP))));float up=clamp(.72-h.z*.20-h.y*.07,0.,1.);vec3 c=mix(DARK*1.9,MID,smoothstep(.0,.4,h.x));c=mix(c,PALE,smoothstep(.45,.85,h.x+.25*smoothstep(3.,0.,vq.z))*.6)*light(up);
        float al=smoothstep(0.,.10,d+(h.x-.4)*.08)*smoothstep(1.,.75,abs(vq.x)/mix(3.1,5.,smoothstep(0.,5.,vq.z)))*(1.-smoothstep(.75,1.2,d))*smoothstep(0.,3.,vq.y)*smoothstep(.004,.06,much);gl_FragColor=vec4(haze(c,vP),al);` +
          END,
        { side: THREE.DoubleSide },
      ),
      2.5,
    );
  }
  // the fall: three skins of water, close to the rock, in the middle and thrown clear. Everything in it is set at the lip and
  // carried down by the falling water, so what starts as a short swell is drawn out into a long rope
  {
    const q = [],
      I = [],
      layer = (l, nx, ny) => {
        const o = q.length / 3;
        for (let j = 0; j <= ny; j++)
          for (let i = 0; i <= nx; i++) {
            q.push((i / nx) * 2 - 1, j / ny, l);
            if (i < nx && j < ny) {
              const k = o + j * (nx + 1) + i;
              I.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
            }
          }
      };
    layer(0.08, 40, 130);
    layer(0.45, 40, 130);
    layer(0.85, 40, 130);
    const g = new THREE.BufferGeometry();
    g.setAttribute("q", new THREE.Float32BufferAttribute(q, 3));
    g.setAttribute("position", g.attributes.q);
    g.setIndex(I);
    const ROPES = `
    // ropes about 1.4 m, .55 m and .2 m wide: height, slope along the cliff, slope upward. l sets each skin's own pattern
    float sway(float a,float b,float t){return nd(vec2(a*.42+3.,b*.9)).x*min(t,2.2)*.75;}
    vec3 rope(float a,float b,float v,float fx,float fb){vec3 n=lobe(vec2(a*fx,b*fb));return n*vec3(1.,fx,fb/v);}
`;
    add(
      g,
      water(
        COMMON +
          PATH +
          ROPES +
          `attribute vec3 q;varying vec4 vq;varying vec4 vf;varying vec3 vP;void main(){float sq=sqrt(much),mid=.25,wide=(1.15+2.3*min(sq,1.1))*smoothstep(0.,.03,much),a0=mid+q.x*wide*mix(1.,.9,q.z),t=q.y*last(a0,mid,q.z),b=time-t,broke,after;vec4 p=path(a0,mid,q.z,t,b,broke,after);float v=max(length(vec2(p.w,1.6)),1.6),thin=1.-smoothstep(.04,.45,much);
        float a=a0*1.1+q.z*31.,s=a+sway(a,b,t),h=rope(s,b,v,.72,.95).x*.45+rope(s+5.,b,v,1.7,2.1).x*.2+lobes(s,b,v,1.6).x*.3,free=smoothstep(.15,.9,t),out_=(h-.35)*free*(1.-.6*thin)*(.3+1.7*q.z)*(.35+.65*sq);
        vP=place(p.x+sway(a,b,t)*.35*free,p.y+out_,p.z);vq=vec4(q.x,t,q.z,b);vf=vec4(a,v,after,1.6/v);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
        COMMON +
          ROPES +
          `varying vec4 vq;varying vec4 vf;varying vec3 vP;void main(){float a=vf.x,v=vf.y,af=vf.z,t=vq.y,b=vq.w,l=vq.z,sq=min(sqrt(much),1.05),fw=length(fwidth(vP)),thin=1.-smoothstep(.04,.45,much),free=smoothstep(.12,.75,t),hit=step(.0001,af),burst=exp(-af*4.)*smoothstep(0.,.10,af),low=smoothstep(.0,.8,af);
        float s=a+sway(a,b,t),fine_=1.-smoothstep(.07,.26,fw),tiny_=1.-smoothstep(.03,.11,fw);
        vec3 A=rope(s,b,v,.72,.95),B=rope(s+5.,b,v,1.7,2.1),D=rope(s+9.,b,v,4.3,4.4),E=rope(s+2.,b,v,9.5,8.),G=lobes(s,b,v,1.5)*free,h=A*.34+B*.24+G*.26+D*.12*fine_*free+E*.07*tiny_*free;h.x+=.42*(.26*(1.-free)+.12*(1.-fine_*free)+.07*(1.-tiny_*free));
        // swells leave the lip in pulses, with a sharp front below and a torn tail above
        float pulse=nd(vec2(a*.55+l*7.,b*1.35)).x+.5*nd(vec2(a*1.3+4.,b*2.9)).x;
        // how much water there is: whole at the lip, torn into curtains as it falls, ropes with rock between them below the ledge
        float e=1.-abs(vq.x),cover=mix(1.28,.94,l)-.11*t*(.5+.9*l)-low*mix(.24,.10,l)*(1.-thin)+pulse*mix(.40,.75,low)+(sq-1.)*.35+1.1*smoothstep(.40,.0,t)*(1.-thin*.55)+.40*burst;
        // little water runs in separate strands that hold their place
        float strand=nd(vec2(a*1.55+1.7,time*.05+t*.10)).x+.35*nd(vec2(a*3.7,time*.11)).x;cover+=thin*(strand*4.8-.72-.20*l+.9*burst*strand);
        // further down the ropes fray into threads, so their edges are soft and rock shows between them
        float wear=smoothstep(.5,1.7,t),th=(nd(vec2(s*5.2,b*2.6)).x*.75+nd(vec2(s*11.+4.,b*4.7)).x*.6*fine_+nd(vec2(s*23.+9.,b*8.)).x*.45*tiny_)*free,al=smoothstep(-.06*wear,mix(.26,.34,l)+.34*wear,cover-.52+th*mix(.55,1.25,wear)+(h.x-.42)*mix(1.15,1.9,free)-(1.-smoothstep(0.,.55,e))*(.70+.35*free));al*=smoothstep(0.,.06,e)*smoothstep(.004,.05,much);if(al<.01)discard;
        // light comes from the open sky to the left and above; the gaps between ropes are deep and dark
        float across=h.y*.34*mix(.35,1.,free),lift=-h.z*1.1,up=clamp(.40+across*.55+lift*.5+pulse*.16,0.,1.),deep=smoothstep(.06,.46,h.x),crest=smoothstep(.50,1.0,h.x*.62+up*.50+.16*pulse);
        vec3 c=mix(SHADE,BODY,deep*mix(.55,1.,l)*mix(.72,1.,up));c=mix(c,CREST,crest*mix(.35,.9,l));float thick=smoothstep(.55,1.05,A.x+.35*pulse)*free;c=mix(c,CREST,thick*.38*l*smoothstep(.15,.6,h.x));c=mix(c,CREST*.92,clamp(burst*(.55+.6*h.x)+low*.10,0.,.8)*mix(.4,1.,l));c*=light(up)*mix(.62,1.06,l);
        // the sheet over the lip is whole and glossy: brown glass with the sky lying in it where it bends
        float glass=smoothstep(.55,.12,t);vec3 sheet=mix(SHADE*1.9,BODY*.86,smoothstep(.15,.8,h.x))*light(.55+.4*vf.w);float bend_=exp(-pow((t-.20-.05*pulse)/.10,2.))+.55*exp(-pow((t-.04)/.05,2.));sheet+=skyC*vec3(.40,.27,.215)*bend_*(.40+.6*smoothstep(.15,.85,A.x*.6+B.x*.4));c=mix(c,sheet,glass);
        // wet glints on the ropes
        c+=skyC*vec3(.30,.26,.24)*smoothstep(.75,1.15,D.x*.5+B.x*.45+across*.5)*l*free*fine_;
        c*=1.+th*.75*wear;c=mix(c,CREST*light(.75),wear*.35*smoothstep(.0,.5,th));
        gl_FragColor=vec4(haze(c,vP),al*mix(.98,.94,l*free)*mix(1.,.80,wear));` +
          END,
        { side: THREE.DoubleSide },
      ),
      3,
    );
  }
  // where it lands: a boil of brown water on the stream, with waves running out from it
  {
    const P = [],
      I = [],
      nr = 22,
      nt = 48;
    for (let j = 0; j <= nr; j++)
      for (let i = 0; i <= nt; i++) {
        P.push((i / nt) * 2 * Math.PI, 0, (j / nr) ** 0.8);
        if (i < nt && j < nr) {
          const k = j * (nt + 1) + i;
          I.push(k, k + 1, k + nt + 1, k + 1, k + nt + 2, k + nt + 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    add(
      g,
      water(
        COMMON +
          LEVEL +
          `varying vec3 vP;varying vec4 vh;varying vec2 vr;void main(){float r=position.z,sq=min(sqrt(much),1.05),R=r*(3.6+3.6*sq);vec2 o=vec2(cos(position.x),sin(position.x)),c=vec2(${O})+vec2(${OUT})*6.7+vec2(${ALONG})*.3,p=c+(vec2(${ALONG})*o.x*1.15+vec2(${OUT})*o.y)*R;p+=TAIL*r*r*max(dot(o,vec2(-.974,.218))*.5+.5,0.)*(2.+9.*sq);float b=time-r*3.2;vec3 h=lobe(p*.62-TAIL*b*1.3)*.7+lobe(p*1.4-TAIL*b*2.3)*.3;float s=(1.-r)*(1.-r)*sq;vr=vec2(r,max(flow(p).x-ground(p),0.));vh=vec4(h,b);vP=vec3(p.x,flow(p).x+.04+h.x*1.15*s+.10*s,-p.y);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
        COMMON +
          `varying vec3 vP;varying vec4 vh;varying vec2 vr;void main(){vec2 p=vec2(vP.x,-vP.z);vec3 n=normalize(cross(dFdx(vP),dFdy(vP)));float up=clamp(abs(n.y)*.95-.12,0.,1.);vec3 h=lobe(p*1.7-TAIL*vh.w*2.1)*.55+lobe(p*3.7-TAIL*vh.w*3.1)*.45;
        // boiling where it lands, then foam drawn out in lines downstream
        vec2 q=vec2(dot(p,TAIL),dot(p,vec2(-TAIL.y,TAIL.x)));float line=nd(vec2(q.x*.45-vh.w*1.2,q.y*2.3)).x+.5*nd(vec2(q.x*1.1-vh.w*2.4,q.y*5.1)).x,far_=smoothstep(.25,.8,vr.x),f=smoothstep(.25,.75,mix(h.x*.6+vh.x*.45,.46+line*.9,far_)+.38*(1.-vr.x)-.14);vec3 c=mix(mix(SHADE*1.8,DARK*1.6,far_),MID,smoothstep(.05,.45,h.x*.5+vh.x*.5));c=mix(c,CREST,f*.72)*light(up);
        float al=smoothstep(1.,.30,vr.x+(h.x-.4)*.35-line*.22)*smoothstep(.0,.10,vr.y)*smoothstep(.01,.12,much);gl_FragColor=vec4(haze(c,vP),al*mix(.95,.55+.4*f,far_));` +
          END,
        { side: THREE.DoubleSide },
      ),
      2.6,
    );
  }
  // torn water: threads and drops that ride the fall, blown spray along its edges, bursts off the ledge, splashes at the foot, and brown mist that drifts downstream
  {
    const n = 1500,
      g = new THREE.InstancedBufferGeometry(),
      ran = (s) =>
        new THREE.InstancedBufferAttribute(
          Float32Array.from({ length: n * 4 }, (_, i) => rnd(i, s, 93)),
          4,
        );
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.setAttribute("k", ran(2));
    g.setAttribute("m", ran(5));
    g.instanceCount = n;
    add(
      g,
      water(
        COMMON +
          PATH +
          `attribute vec4 k,m;varying vec2 u;varying vec4 vk;varying vec3 vP;void main(){float sq=min(sqrt(much),1.05),kind=k.w,g=9.81,al=1.,sz=.2,torn=.5,soft=0.,slim=1.,tone=m.w,after,broke;vec3 vel=vec3(0.,-1.,0.);float mid=.25,wide=.9+2.45*sq;
        if(kind<.30){float T=2.7,x=time/T+k.x,c=floor(x),l=.25+.95*gh(vec2(k.y*91.,c)),e0=gh(vec2(k.z*77.,c+3.))*2.-1.,a0=mid+sign(e0)*pow(abs(e0),.55)*wide*1.05;T=last(a0,mid,l);x=time/T+k.x;float t=fract(x)*T,b=time-t;vec4 p=path(a0,mid,l,t,b,broke,after);float j=(m.x-.5)*t*.55,o=.25+m.y*(.5+.35*t)*sq;vP=place(p.x+j+(m.z-.5)*after*1.2,p.y+o,p.z+m.z*.3);vel=vec3(0.,-p.w*1.9,0.);slim=.42;sz=mix(.18,.55,m.z*m.z)*(.6+.4*t)*mix(.45,1.,smoothstep(.05,.7,much));torn=clamp(mix(1.,.25,smoothstep(.1,.7,much))+.30*t+.45*m.x,0.,1.);al=smoothstep(.25,.8,t)*mix(.45,.8,smoothstep(0.,.5,after))*smoothstep(-.25,.25,nd(vec2(a0*.9,b*1.3)).x+(k.x-.35)*.3);}
        else if(kind<.44){float T=1.6+1.2*m.x,x=time/T+k.x,c=floor(x),t=fract(x)*T,e0=gh(vec2(k.z*77.,c+3.)),sd=k.y>.42?-1.:1.,z0=mix(70.5,FOOT+3.,pow(e0,.8)),a=mid+sd*(wide*(.78+.34*smoothstep(72.,56.,z0))-.3-log(max(1.-m.y,.03))*.75*smoothstep(72.,62.,z0)),z=z0-2.2*t-1.6*t*t;a+=sd*t*(.3+.9*m.z)-t*.35;vP=place(a,rock(a,max(z,FOOT)).r+.5+1.5*k.y*sq+t*.6,z);vel=vec3(-.4+sd*.5,-3.2-3.*t,0.);sz=(.45+1.1*m.z*m.z)*(.6+.6*t);soft=.5;al=sin(3.14159*t/T)*sq*.62*step(FOOT,z)*smoothstep(-.12,.22,nd(vec2(z0*.35+sd*9.,(time-t)*.7)).x);}
        else if(kind<.72){float T=1.9,x=time/T+k.x,c=floor(x),t=fract(x)*T,b=time-t,a0=.25+(gh(vec2(k.y*77.,c))*2.-1.)*wide*1.05,su=surge(b-1.5,a0)+.5;vec3 v=vec3((m.x-.5)*4.6+(a0-.25)*.5,(1.0+3.6*m.y)*(.45+sq*.6),(.4+5.0*m.z*m.z)*su*1.5);float z=LEDGE+.2+v.z*t-.5*g*t*t,a=a0+v.x*t;vP=place(a,max(rock(a0,LEDGE).r+.25+v.y*t,rock(a,z).r+.3),z);vel=vec3(v.x,(v.z-g*t)*1.4,0.);float fog_=step(.45,m.x);slim=mix(.55,1.,fog_);soft=.5*fog_;sz=mix(mix(.16,.55,k.z*k.z),.5+1.*k.z,fog_)*(.8+.6*t);torn=clamp(.45+.45*t,0.,1.);al=smoothstep(0.,.1,t)*smoothstep(.25,.55,su)*smoothstep(.05,.35,much)*mix(1.,.75*smoothstep(1.7,.5,t),fog_);}
        else if(kind<.90){float vz=(1.4+5.2*m.z*m.z)*(.4+.65*sq),T=2.*vz/g,x=time/T+k.x,c=floor(x),t=fract(x)*T,a=.6+(gh(vec2(k.y*77.,c))*2.-1.)*(.8+3.2*sq),d=6.9+(gh(vec2(k.z*51.,c))*2.-1.)*1.7*sq;vec2 v=vec2((m.x-.5)*4.5,(m.y-.25)*3.6)*sq;vP=place(a+v.x*t,d+v.y*t,FOOT+.1+vz*t-.5*g*t*t);vel=vec3(v.x,(vz-g*t)*1.5,0.);slim=.6;soft=.5*step(.55,m.x);sz=mix(.18,.65,k.z*k.z)*(.7+.9*t)*(1.+soft);torn=clamp(.4+.6*t,0.,1.);al=smoothstep(0.,.08,t)*smoothstep(T,T*.75,t)*smoothstep(.02,.2,much);}
        else{float T=3.5+3.*m.x,x=time/T+k.x,t=fract(x);vec2 q=vec2(${O})+vec2(${OUT})*(5.8+2.6*k.z)+vec2(${ALONG})*((k.y-.5)*8.+.3)+TAIL*(t*t*4.+t*7.)*(.5+m.y);vP=vec3(q.x,FOOT+.5+(1.-exp(-t*3.))*(1.+4.2*m.z)*sq,-q.y);vel=vec3(0.);sz=(1.0+3.0*t)*(.7+.6*m.z);soft=1.;al=smoothstep(0.,.15,t)*(1.-t)*(1.-t)*smoothstep(.05,.7,much)*.42;}
        vec4 e=viewMatrix*vec4(vP,1.);vec3 w=(viewMatrix*vec4(vel.x*${ALONG[0]},vel.y,-vel.x*${ALONG[1]},0.)).xyz;float sp=length(w.xy);vec2 y=sp>.01?-w.xy/sp:vec2(0.,1.);if(soft>.5||y.y<.0&&sp<2.)y=vec2(0.,1.);vec2 z=vec2(y.y,-y.x),c=position.xy*sz*vec2(slim,1.);c.y*=1.+min(sp,26.)*.085*(1.-soft);e.xy+=z*c.x+y*c.y;u=position.xy;vk=vec4(torn,soft,al,tone);gl_Position=projectionMatrix*e;if(al<.01||kind<.90&&k.x*.5+m.w*.5>.18+much*1.1)gl_Position=vec4(2.);}`
            .replaceAll("LEDGE", f2(LEDGE))
            .replaceAll("FOOT", f2(FOOT)),
        COMMON +
          TORN,
      ),
      3.5,
    );
  }
  const runoff = await makeRunoff({ S, U, NOISE, file: "lot_runoff.json.gz", rain });
  return runoff;
}
// Storm water off the slickrock: lines traced down the terrain by pipeline/pack_runoff.py. One mesh of ribbons, one of splashes
export async function makeRunoff({ S, U, NOISE, file, rain, off }) {
  let packed;
  try {
    packed = await unzip(file);
  } catch (err) {
    console.warn(file + " did not load, so the small runoff is left out", err);
    return { runoff: [], set() {} };
  }
  const J = JSON.parse(new TextDecoder().decode(packed)),
    C = J.cols.map((c) => {
      let v = 0;
      return c.map((d) => (v += d));
    }),
    uniforms = {
      time: U.time,
      much: U.fall,
      skyC: U.skyC,
      sunC: U.sunC,
      fogC: U.fogC,
      fogD: U.fogD,
      run: { value: new THREE.Vector2() },
    },
    COMMON =
      common(NOISE) +
      "uniform vec2 run;\n// how much of its highest flow a line carries: small ones follow the rain, large ones lag, Bear Canyon follows the model\nfloat share(float area){float k=clamp(log(area/500.)/4.,0.,1.);return area>2e5?much:mix(run.x,run.y,k);}\n",
    P = [],
    Q = [],
    A = [],
    I = [],
    hits = [],
    runoff = [];
  let r = 0;
  for (const [n, path] of J.paths.entries()) {
    const line = { area: path.area, fall: path.fall, points: [] };
    let air = 0,
      gone = 0;
    // how hard it has just hit, rising a little before the ground so nothing jumps there
    const burst = new Float32Array(path.n);
    for (let k = 1; k < path.n; k++) burst[k] = C[13][r + k] ? 1 : burst[k - 1] * Math.exp((C[9][r + k - 1] - C[9][r + k]) * 0.06);
    for (let k = path.n - 2; k >= 0; k--) burst[k] = max(burst[k], burst[k + 1] * 0.45);
    for (let k = 0; k < path.n; k++, r++) {
      const at = (c, i) => J.low[i] + C[3 * c + i][r] * J.unit,
        t = C[9][r] / 50,
        v = C[10][r] / 100,
        on = C[11][r],
        area = (C[12][r] / 20) ** 2,
        fell = C[13][r] / 100,
        wide = hypot(at(2, 0) - at(0, 0), at(2, 1) - at(0, 1)),
        dt = k ? t - C[9][r - 1] / 50 : 0;
      air = on ? max(0, air - dt * 0.8) : min(1.3, air + dt);
      gone += dt * v;
      if (fell) hits.push([at(1, 0), at(1, 2), -at(1, 1), wide * 0.24, fell, area]);
      line.points.push([at(1, 0), at(1, 1), at(1, 2), wide * 0.5, on]);
      const end = min(1, k / 5, (path.n - 1 - k) / 2 + 0.15);
      const way = [at(2, 1) - at(0, 1), at(0, 0) - at(2, 0)].map((v) => v / max(wide, 0.01)), // out from the wall
        bump = off && v > 3.2 ? max(on ? -1 : 0, relief(at(1, 0), at(1, 1), at(1, 2), way[0], way[1], off)) : 0;
      for (const [c, e] of [
        [0, -1],
        [1, 0],
        [2, 1],
      ]) {
        P.push(at(c, 0) + way[0] * bump, at(c, 2), -at(c, 1) - way[1] * bump);
        Q.push(e * wide * 0.5, t, v, on);
        A.push(area, air, burst[k], n + 0.5 + end * 0.49);
        if (c < 2 && k < path.n - 1) {
          const o = 3 * r + c;
          I.push(o, o + 3, o + 1, o + 1, o + 3, o + 4);
        }
      }
    }
    runoff.push(line);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("q", new THREE.Float32BufferAttribute(Q, 4));
  g.setAttribute("r", new THREE.Float32BufferAttribute(A, 4));
  g.setIndex(I);
  put(
    S,
    g,
    skin(
      uniforms,
      // drawn a little toward the camera, so bumps finer than the line do not cut it
      `attribute vec4 q,r;varying vec4 vq,vr;varying vec3 vP;varying float half_;void main(){vq=q;vr=r;vP=position;half_=min(.7*pow(r.x/1000.,.36),4.5);vec3 v=cameraPosition-position;float d=length(v);gl_Position=projectionMatrix*viewMatrix*vec4(position+v/d*min(.30+d*.0012,d*.2),1.);}`,
      COMMON +
        `varying vec4 vq,vr;varying vec3 vP;varying float half_;void main(){float id=floor(vr.w),end=(vr.w-id-.5)/.49,f=share(vr.x),v=max(vq.z,.8),b=time-vq.y,a=vq.x+id*13.7,on=smoothstep(.3,.7,vq.w),fw=length(fwidth(vP)),burst=vr.z;if(f<.004)discard;
      float w=(half_*.52+fw*.9)*pow(min(f,1.2),.3),big=clamp(half_*.8,.32,1.7),air=smoothstep(0.,1.1,vr.y),near_=1.-smoothstep(.05,.22,fw),flat_=1.-smoothstep(1.8,3.8,vq.z);
      // long threads that follow the fall, and lumps that show once the water has left the rock
      vec3 t1=nd(vec2(a*3.4/max(big,.7),b*.95)),t2=nd(vec2(a*7.1+4.,b*2.4))*near_,t3=nd(vec2(a*1.1,b*3.1+id));vec3 lump=lobes(a,b,v,big)*air;
      // finer threads close up, and surges that run down the whole width
      float t4=nd(vec2(a*13.+7.,b*2.9)).x*(1.-smoothstep(.03,.10,fw)),t5=nd(vec2(a*29.+2.,b*6.)).x*(1.-smoothstep(.012,.04,fw)),thr=(t4*.9+t5*.7)*(1.-flat_),gust=nd(vec2(b*1.15,id*5.)).x+.6*nd(vec2(b*2.7,id*3.+a*.8)).x;
      // from far off the beads would blink on and off, so the line evens out
      float far_=smoothstep(.04,.16,fw);t3.x*=1.-.75*far_;lump.x=mix(lump.x,.4*air,.6*far_);
      float fine=t1.x*1.1+t2.x*.8+thr*.9+gust*.5*air,h=.42+fine*mix(.75,.4,flat_)+t3.x*.28+(lump.x-.35)*.55*air,wander=nd(vec2(id*3.1,b*.7+vq.y*.5)).x*half_*.22*air,e=abs(vq.x-wander)/max(w*(1.+.45*air+.12*burst),.05);
      // on rock it is a thin sheet with ripples, in the air it breaks into threads and clumps
      float body=1.-smoothstep(.15,1.25,e+(h-.42)*-.9),al=body*smoothstep(.0,.62,.78*pow(min(f,1.),.3)+(h-.42)*mix(.9,1.5,air)-.26*air*(1.-min(half_*.3,.8))+.06+.22*far_+.30*flat_+.25*burst)*mix(.94,.84,on*(1.-min(half_*.4,1.)));al*=smoothstep(.0,.06,f)*clamp(end,0.,1.);
      float up=clamp(.66+t3.x*.35-t1.y*.05-lump.z*big*.13,0.,1.);vec3 c=mix(SHADE*1.7,BODY*1.12,smoothstep(.05,.50,h));c=mix(c,CREST,smoothstep(.45,1.05,h*.6+up*.35+.12*air+.15*burst)*.62)*light(up)*(1.+thr*.8+gust*.25*air);
      // little water is clear: black rock shows through it and only its threads catch the sky. Much water, or water on soil, is mud
      float mud=max(max(smoothstep(1500.,7000.,vr.x*min(f,1.)),smoothstep(8000.,11500.,vr.x)*.75),flat_),shine=smoothstep(.12,1.15,h+.35*t3.x+.2*burst+.12*air),glint=smoothstep(.62,.95,h+t2.x*.5);c=mix(mix(MID*.5*skyC,skyC*mix(vec3(.66,.55,.49),vec3(.70,.52,.43),far_),shine)+skyC*.30*glint*(1.-far_),c,.12+.88*mud);al*=mix(.30+.55*shine,1.,mud);
      float wet=(1.-smoothstep(half_*.30,half_*1.0,abs(vq.x)+(nd(vec2(vP.x+vP.z,vP.y*.35)*1.3).x)*half_*.8))*mix(.45,.78,vq.w)*smoothstep(3.2,5.2,vq.z)*smoothstep(0.,.05,f)*clamp(end,0.,1.);
      float a_=al+wet*(1.-al);gl_FragColor=vec4(haze(mix(BLACK,c,al/max(a_,.001)),vP),a_);\n#include <colorspace_fragment>\ngl_FragColor.rgb*=a_;}`,
      {
        side: THREE.DoubleSide,
        premultipliedAlpha: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      },
    ),
    2.4,
  );
  // splashes where falling water hits
  {
    const p = [],
      s = [],
      k = [];
    hits.forEach((h, i) => {
      const n = min(26, Math.round(5 + h[3] * 9));
      for (let j = 0; j < n; j++) {
        p.push(h[0], h[1], h[2], h[3]);
        s.push(h[4], h[5]);
        for (let c = 0; c < 4; c++) k.push(rnd(i * 31 + j, c, 95));
      }
    });
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.setAttribute("p", new THREE.InstancedBufferAttribute(new Float32Array(p), 4));
    g.setAttribute("s", new THREE.InstancedBufferAttribute(new Float32Array(s), 2));
    g.setAttribute("k", new THREE.InstancedBufferAttribute(new Float32Array(k), 4));
    g.instanceCount = p.length / 4;
    put(
      S,
      g,
      skin(
        uniforms,
        COMMON +
          `attribute vec4 p,k;attribute vec2 s;varying vec2 u;varying vec4 vk;varying vec3 vP;void main(){float f=min(share(s.y),1.1),up=(.6+.16*s.x*k.x)*(.5+.5*f),T=2.*up/9.81+.15,x=time/T+k.y,c=floor(x),t=fract(x)*T,an=6.283*gh(vec2(k.z*91.,c)),go=(.3+.09*s.x)*k.w*(.6+.4*p.w);vP=p.xyz+vec3(cos(an)*(p.w*.6+go*t),up*t-4.905*t*t+.1,sin(an)*(p.w*.6+go*t));float sz=(.10+.22*k.z*k.z)*(.7+min(p.w,1.6))*(.8+1.6*t/T);vk=vec4(.35+.6*t/T,0.,smoothstep(0.,.15,t/T)*smoothstep(1.,.6,t/T)*smoothstep(.02,.3,f)*.8,k.x);u=position.xy;vec4 e=viewMatrix*vec4(vP,1.);e.xyz*=1.-min(.5/length(e.xyz),.2);e.xy+=position.xy*sz;gl_Position=projectionMatrix*e;}`,
        COMMON + TORN,
      ),
      3.6,
    );
  }
  // the flow through the day: rain over what soaks in, held back a few minutes on small slopes and longer on large ones, then a slow drip
  const t0 = rain[0][0],
    hold = (k) => {
      const o = [];
      let q = 0,
        slow = 0;
      for (let m = t0; m <= 900; m++) {
        const i = rain.findIndex((r) => r[0] > m),
          x = max(0, (i > 0 ? rain[i - 1][1] : 0) - 0.5);
        slow += x * 0.004 - slow / 45;
        q += (x - q) / k;
        o.push(q + slow);
      }
      const top = max(...o);
      return (m) => {
        const i = min(o.length - 2, max(0, floor(m - t0)));
        return (o[i] + (o[i + 1] - o[i]) * min(1, max(0, m - t0 - i))) / top;
      };
    },
    quick = hold(8),
    late = hold(15);
  return {
    runoff,
    set: (m) => uniforms.run.value.set(quick(m), late(m)),
  };
}
