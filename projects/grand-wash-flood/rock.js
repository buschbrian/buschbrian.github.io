// The steep rock of Grand Wash, shared by the canyon and the trailhead.
// Three rock units show here, and they tilt about 8 degrees to the northeast. Their order, thickness, color and bedding follow
// USGS Professional Paper 363 (Smith, Huff, Hinrichs and Luedke, 1963) and its plate 1, and the National Park Service's 2006 geology report.
// The cliff tops and benches in the lidar place the contacts to within a few meters. The joints, beds, stains and small relief are drawn in.
// Bed heights are in meters in the trailhead's frame: x east, y north, z above 1600 m, from 481000 E 4235000 N.
import * as THREE from "three";
const { min, max, hypot, floor, abs } = Math;
export const TILT = [0.1136, 0.0766], // meters down for each meter east and north
  TOPS = { wingate: 108, kayenta: 215, navajo: 480 };
const f1 = (v) => v.toFixed(4);

// Poly Haven scans (CC0), three numbers a pixel: slope across, slope up and brightness
const SCANS = ["marble_cliff_05", "marble_cliff_04", "marble_cliff_03", "cliff_side", "rock_surface"];
let scans = null;
export function rockScans(base, aniso) {
  return (scans ??= (async () => {
    const loader = new THREE.TextureLoader(),
      pics = await Promise.all(SCANS.map((n) => loader.loadAsync(base + "tex/rock_" + n + ".jpg"))),
      n = 1024,
      c = document.createElement("canvas");
    c.width = c.height = n;
    const x = c.getContext("2d", { willReadFrequently: true }),
      d = new Uint8Array(n * n * 4 * pics.length);
    x.translate(0, n);
    x.scale(1, -1);
    pics.forEach((t, i) => {
      x.drawImage(t.image, 0, 0, n, n);
      d.set(x.getImageData(0, 0, n, n).data, i * n * n * 4);
      t.dispose();
    });
    const t = new THREE.DataArrayTexture(d, n, n, pics.length);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = min(8, aniso);
    t.needsUpdate = true;
    return { value: t };
  })());
}

// How soaked the walls are, from the rain record. x: how far down the streaks have come, y: how wet the rock is now, both 0 to 1.
// Rain fills both, a little late, as water takes time to gather and run down. The rock dries over the next hour and the streaks keep their length longer. The rates are chosen by eye.
export const SOAK = { value: new THREE.Vector2() };
export function soakFrom(rainAt, from = 540, to = 860) {
  const w = [];
  let x = 0,
    y = 0,
    far = 0,
    wet = 0;
  for (let m = from; m <= to; m++) {
    const mm = rainAt(m) / 60;
    x = x * Math.exp(-1 / 110) + mm;
    y = y * Math.exp(-1 / 42) + mm;
    far += (1 - Math.exp(-x / 1.3) - far) / 12;
    wet += (1 - Math.exp(-y / 0.95) - wet) / 5;
    w.push([far, wet]);
  }
  return (m) => {
    const t = min(to - from, max(0, m - from)),
      i = min(w.length - 2, floor(t)),
      f = t - i;
    SOAK.value.set(w[i][0] + (w[i + 1][0] - w[i][0]) * f, w[i][1] + (w[i + 1][1] - w[i][1]) * f);
  };
}

// The shader. It needs gh() and gn() from NOISE. off moves local x, y to the trailhead's frame.
// rockFace() gives the color and fills rkN (what to add to the normal), rkO (shade in cracks and under ledges) and rkWet (how soaked the rock is).
// rockSoak() then darkens the finished color, photos too, and rockSheen() is the sky seen in the wet rock.
export const rockShader = (off = [0, 0]) =>
  `uniform highp sampler2DArray rocks;uniform vec2 soak;
vec3 rkN=vec3(0.);float rkO=1.,rkWet=0.,rkDamp=0.,rkGlint=0.,rkDeep=0.,rkPx=0.,rkL=1.;
float bedOf(vec3 p){return p.z+${f1(TILT[0])}*(p.x+${f1(off[0])})+${f1(TILT[1])}*(p.y+${f1(off[1])});}
float gn3(vec3 p){float i=floor(p.z),f=p.z-i;f=f*f*(3.-2.*f);return mix(gn(p.xy+i*vec2(37.,17.)),gn(p.xy+(i+1.)*vec2(37.,17.)),f);}
// one scan with its repeats broken up: two shifted copies, chosen by a slow noise. slide.y is 0 where beds must stay level
vec3 rkCopy(float i,vec2 u,vec2 gx,vec2 gy,vec2 slide){float k=gn(u*.83+i*11.)*6.,a=floor(k),f=smoothstep(.3,.7,k-a);vec3 c=vec3(0.);
  if(f<.99)c+=(1.-f)*textureGrad(rocks,vec3(u+vec2(gh(vec2(a,i)),gh(vec2(i+3.,a)))*slide,i),gx,gy).rgb;if(f>.01)c+=f*textureGrad(rocks,vec3(u+vec2(gh(vec2(a+1.,i)),gh(vec2(i+3.,a+1.)))*slide,i),gx,gy).rgb;return c;}
// seen from the sides and from above, each only where it counts: brightness around 1 in w, slopes in xyz
vec4 rkScan(float i,vec3 q,vec3 dx,vec3 dy,vec3 w,float size,vec2 slide){vec4 o=vec4(0.);float s=1./size;
  if(w.x>0.){vec3 t=rkCopy(i,q.yz*s,dx.yz*s,dy.yz*s,slide);o+=w.x*vec4(0.,t.xy*2.-1.,t.z*t.z*2.4);}
  if(w.y>0.){vec3 t=rkCopy(i,q.xz*s+.37,dx.xz*s,dy.xz*s,slide);o+=w.y*vec4(t.x*2.-1.,0.,t.y*2.-1.,t.z*t.z*2.4);}
  if(w.z>0.){vec3 t=rkCopy(i,q.xy*s+.71,dx.xy*s,dy.xy*s,vec2(1.));o+=w.z*vec4(t.xy*2.-1.,0.,t.z*t.z*2.4);}return o;}
// upright joints: x is the nearness of a crack, y how far this block stands out
vec2 rkJoint(vec3 p,vec3 n,vec2 dir,float gap,float seed,float px){float t=dot(p.xy,dir)/gap+(gn(p.xy*.021+seed)-.5)*.9+(gn(vec2(p.z*.09+seed,seed))-.5)*.10,i=floor(t),f=t-i,j=.5+.6*(gh(vec2(i,seed))-.5),d=(f-j)*gap+(gn(vec2(p.z*.75,i+seed))-.5)*.55+(gn(vec2(p.z*3.1,i))-.5)*.14,w=.03+.11*gn(vec2(p.z*.4+9.,i))+px*.8;
  float see=1.-smoothstep(.70,.93,abs(dot(n.xy,dir))/max(length(n.xy),.05));float b0=gh(vec2(i,seed+5.)),b1=gh(vec2(i+1.,seed+5.)),there=smoothstep(.34,.56,gn(vec2(i*7.3+seed,p.z*.05))*.72+gn(vec2(i*3.1,p.z*.42))*.28);
  return vec2((1.-smoothstep(0.,w,abs(d)))*min(1.,.10/w+.15)*see*there,(mix(b0,b1,smoothstep(-.12-px*2.,.12+px*2.,d))-.5)*see);}
// wind-laid crossbeds: sets t meters thick between tilted planes, each with layers that sweep down toward the southeast and flatten at the base
vec3 rkSweep(vec3 p,float b,float t,float seed,float px){float k=b/t+(gn(p.xy*.009+seed)-.5)*1.1,i=floor(k),f=k-i,a=-.8+(gh(vec2(i,seed))-.5)*1.5;float q=dot(p.xy,vec2(cos(a),sin(a)))+t*2.1*log(f+.08),fp=px*(1.+2.8/(f+.05));
  float l=(gn(vec2(q*.33,i*3.+seed))-.5)*.9*smoothstep(1.6,.5,fp)+(gn(vec2(q*1.15,i*5.))-.5)*.8*smoothstep(.55,.15,fp)+(gn(vec2(q*4.1,i*7.))-.5)*.5*smoothstep(.16,.05,fp);
  float e=.05+px*2./t,g=min(f,(1.-f)*2.);return vec3(l*smoothstep(0.,e,g),smoothstep(e,0.,g)*min(1.,.25*t/max(px*4.,.25*t)),gh(vec2(i,seed+2.)));}
// desert varnish: x a few broad patches, y narrow streaks. Each starts at a ledge that follows the beds, hangs down and tapers out.
// They gather in groups with clean rock between; pulling the place along the wall out of shape makes the widths and gaps uneven
vec2 rkVarnish(vec3 p,float b,float px){vec2 q=p.xy+(vec2(gn(p.xy*.047+2.),gn(p.xy*.047+11.))-.5)*24.,o;
  float k=b/55.+(gn(p.xy*.013+4.)-.5)*1.3+(gn(q*.21+5.)-.5)*.34+(gn(q*.9)-.5)*.10,i=floor(k),d=1.-k+i,v=gn(q*.075+i*7.)*.62+gn(q*.31+i*3.)*.26+gn(q*1.3)*.12,l=.22+.95*gn(q*.13+i*13.);
  o.x=smoothstep(0.,.20,v-.40-.42*d/l)*smoothstep(0.,.09,d)*mix(.35,1.,smoothstep(.30,.62,gn(q*.55+3.)*.55+gn3(vec3(q*1.7,p.z*.09))*.45))*smoothstep(.50,.60,gn(p.xy*.021+i*19.+3.));
  k=b/37.+(gn(p.xy*.031+8.)-.5)*1.4+(gn(q*.7+9.)-.5)*.5;i=floor(k);d=1.-k+i;v=gn(q*.36+i*5.)*.5+gn(q*1.25+i*9.)*.5;l=gn(q*.8+i*11.);l=.06+1.25*l*l;
  o.y=smoothstep(0.,.10+px*.3,v-.47-.36*d/l)*smoothstep(0.,.03,d)*smoothstep(.42,.60,gn(p.xy*.036+i*23.+7.));return o;}
// the Navajo is bare rock on gentle ground too: 1 where the far ground should be drawn as rock
float slick(vec3 p,vec3 n){return smoothstep(${f1(TOPS.kayenta)}+4.,${f1(TOPS.kayenta)}+22.,bedOf(p))*(1.-smoothstep(.90,.975,n.z+.05*(gn(p.xy*.06)-.5)));}
// where water soaks the wall, 0 to 1. The only place that decides this. It also fills rkDamp, the wider damp edge, rkDeep, how black it is there, and rkGlint, threads of shine.
// Streaks start at a rim or ledge, or fade in, and come down as soak.x grows. A drawn-out noise makes them wander, join and split;
// soak.y sets how much of it is wet, so they widen in the rain and dry in from their edges. stain (about .4) is higher in cracks and old stains, lower on blocks that stand out.
// Where a pixel covers too much wall to show streaks, all of it takes their average
float rockRunoff(vec3 p,float stain){if(soak.y<.01)return 0.;float b=bedOf(p),wg=1.-smoothstep(-2.,2.,b-${f1(TOPS.wingate)}),px=rkPx,z=p.z,far=smoothstep(.26,.60,px),all=smoothstep(.05,1.,soak.y)*mix(.62,.40,wg)*clamp(1.+(stain-.4)*2.2,0.,1.);
  rkDamp=all;rkDeep=.5;rkGlint=0.;if(far>.99)return all*.7;
  vec2 q=p.xy+(vec2(gn(p.xy*.05+3.),gn(p.xy*.05+17.))-.5)*16.+(vec2(gn(vec2(z*.10,p.x*.03)),gn(vec2(z*.10+9.,p.y*.03)))-.5)*2.4;
  float v=.28*gn3(vec3(q*.10,z*.012))+.34*gn3(vec3(q*.42+7.,z*.030))+.25*mix(.5,gn3(vec3(q*1.5+3.,z*.055)),smoothstep(.7,.2,px))+.13*mix(.5,gn3(vec3(q*5.2,z*.10)),smoothstep(.2,.06,px));
  // a: what a streak has lost at this drop below its ledge. The one from the ledge above runs on past the next ledge
  float jag=(gn(q*.12+2.)-.5)*14.+(gn(q*.7+9.)-.5)*5.,k=(b+jag)/46.,i=floor(k),d=mix((1.-k+i)*46.,max(${f1(TOPS.wingate)}-b+jag*.35,0.),wg),l=gn(q*.55+i*7.*(1.-wg)),a=.30*min(d/(mix(mix(26.,16.,wg),170.,l*l)*soak.x+.5),3.)+.34*smoothstep(mix(mix(5.,22.,l),.8,wg),0.,d);
  if(wg<.99){l=gn(q*.55+i*7.+7.);a=min(a,.30*min((d+46.)/(mix(26.,170.,l*l)*soak.x+.5),3.)+wg);}
  float ka=(1.-wg)*(1.-smoothstep(-4.,0.,b-${f1(TOPS.kayenta)}));if(ka>.01){k=(b+jag*.5)/17.;i=floor(k);d=(1.-k+i)*17.;l=gn(q*.9+i*11.);a=min(a,.03+.30*min(d/(mix(3.,40.,l*l)*soak.x+.3),3.)+.3*smoothstep(.5,0.,d)+1.-ka);}
  float F=v-a+(stain-.4)*.4-mix(.78,mix(.215,.375,wg),soak.y),run=gn3(vec3(q*.9,z*.12)),th=mix(.5,gn3(vec3(q*3.4+5.,z*.05)),smoothstep(.45,.10,px));
  // crisp beside running lines, soft where water only soaks in and where a streak begins and ends
  float w=mix(.02,.13,max(smoothstep(.60,.32,run),smoothstep(.08,.26,a)*.8));rkDeep=clamp(smoothstep(.0,.16,F)*.70+smoothstep(.42,.66,th)*.40+smoothstep(.45,.7,run)*.25,0.,1.);
  rkDamp=mix(smoothstep(-w-.05,w*.1,F),all,far);rkGlint=smoothstep(.60,.84,th)*smoothstep(.45,.70,run)*smoothstep(.03,.14,F)*(1.-far);return mix(smoothstep(-.3*w,w*.7+px*.12,F),all*.7,far);}
// wet sandstone: a damp brown edge, then nearly black, reddest where it only soaked in
vec3 rockSoak(vec3 c){return mix(c*mix(vec3(1.),vec3(.50,.45,.43),rkDamp),mix(c*.17+vec3(.012,.0048,.0034),c*.07+vec3(.0055,.0027,.0022),rkDeep),rkWet);}
// N and V in view space, up the sky's direction there, sky how bright it is
vec3 rockSheen(vec3 N,vec3 V,vec3 up,vec3 sky){if(rkWet<.01)return vec3(0.);float f=.04+.96*pow(1.-clamp(dot(N,V),0.,1.),5.);return sky*rkWet*(f*smoothstep(0.,.6,dot(reflect(-V,N),up))*.20+rkGlint*.065)*vec3(1.,.95,.90);}
vec3 rockFace(vec3 p,vec3 n,float dist){
  vec3 sx=dFdx(p),sy=dFdy(p);float px=max(length(sx),length(sy))*.7,b=bedOf(p)+(gn(p.xy*.012)-.5)*3.;
  float wg=1.-smoothstep(-1.5,1.5,b-${f1(TOPS.wingate)}+(gn(p.xy*.035)-.5)*4.),nv=smoothstep(-2.,2.,b-${f1(TOPS.kayenta)}+(gn(p.xy*.03+9.)-.5)*5.),ka=1.-wg-nv;
  vec3 w=pow(abs(n),vec3(12.));w/=w.x+w.y+w.z;w=max(w-.08,0.);w/=w.x+w.y+w.z;
  vec3 q=vec3(p.xy,b),dx=vec3(sx.xy,bedOf(sx)-bedOf(vec3(0.))),dy=vec3(sy.xy,bedOf(sy)-bedOf(vec3(0.)));
  float up=smoothstep(.45,.75,n.z),h=0.,o=1.,rub=smoothstep(.40,.62,n.z+.22*(gn(p.xy*.5)-.5)+.12*(gn(p.xy*2.1)-.5))*(1.-smoothstep(236.,250.,b));
  // stains run straight down: they change quickly along the wall and slowly with height, and each one starts and ends somewhere
  vec2 s=p.xy;float fall=1.-smoothstep(.30,.62,n.z);
  float s3=mix(.5,gn3(vec3(s*2.3+13.,p.z*.085)),smoothstep(.45,.12,px));vec2 vn=rkVarnish(p,b,px)*fall;float st=.40+.12*max(vn.x,vn.y),big=gn3(vec3(p.xy*.035,b*.028)),mid=gn3(vec3(p.xy*.11+5.,b*.085));
  vec3 c=vec3(0.),bump=vec3(0.);float lit=0.;
  vec2 j1=rkJoint(p,n,vec2(.97,.24),11.,3.,px),j2=rkJoint(p,n,vec2(-.42,.91),15.,8.,px);float crack=max(j1.x,j2.x);
  if(wg>.01){ // Wingate: sheer, smooth and red, with dark varnish and pale mineral streaks
    vec4 a=rkScan(0.,q,dx,dy,w,19.,vec2(1.)),d=vec4(0.);float m=smoothstep(.45,.62,big);if(m>.01)d=rkScan(1.,q,dx,dy,w,15.,vec2(1.,.6));a=mix(a,d,m*.8);vec3 x=rkSweep(p,b,9.,4.,px);
    vec3 r=mix(vec3(.315,.112,.074),vec3(.395,.165,.108),smoothstep(.3,.7,mid));r*=1.+x.x*.16;
    float scar=smoothstep(.60,.615+px*.02,big*.6+mid*.4);r=mix(r,vec3(.49,.235,.155),scar*.6);
    float dark=max(vn.x*.80,vn.y)*(1.-scar*.6);r=mix(r,vec3(.205,.078,.060),dark*.62);
    float pale=smoothstep(.50,.78,gn3(vec3(s*.8+31.,p.z*.020))*.62+s3*.38)*smoothstep(.34,.58,gn3(vec3(p.xy*.055+21.,p.z*.03)))*fall;r=mix(r,vec3(.64,.45,.36),pale*.66);
    lit+=wg*a.w;c+=wg*r*mix(1.,a.w,.50);bump+=wg*a.xyz*.65;h+=wg*(j1.y*.8+j2.y*.7+x.x*.05-scar*.12);o*=1.-wg*crack*.60;}
  if(ka>.01){ // Kayenta: ledges of sandstone between thin red beds that wear back, and a white sandstone near the top
    float white=smoothstep(168.,171.,b)*(1.-smoothstep(183.,186.,b)),k=b*.40+(gn(vec2(b*.16,3.))-.5)*2.2+(gn(p.xy*.014+5.)-.5)*1.3,i=floor(k),f=k-i,e=.05+px*.5,h0=gh(vec2(i-1.,31.)),h1=gh(vec2(i,31.)),h2=gh(vec2(i+1.,31.)),tone=gh(vec2(i,57.));
    float out_=mix(h0,h1,smoothstep(0.,e*2.,f)),soft=1.-smoothstep(.22,.42,h1);vec4 a=rkScan(3.,q,dx,dy,w,5.5,vec2(1.,0.)),d=rkScan(2.,q,dx,dy,w,9.,vec2(1.,0.));a=mix(d,a,max(soft,.35));
    float tan_=smoothstep(188.,212.,b);vec3 r=mix(mix(vec3(.44,.225,.142),vec3(.61,.425,.310),smoothstep(.15,.85,tone)),mix(vec3(.315,.122,.080),vec3(.43,.235,.155),tan_),soft*.85);r=mix(r,vec3(.56,.385,.275),tan_*.55*(1.-soft));r=mix(r,vec3(.64,.50,.385),white*.85);
    float th=gn(vec2(b*3.1,i))*.6+gn(vec2(b*8.3,i+4.))*.4;r*=1.+(th-.5)*.35*smoothstep(.30,.08,px);r=mix(r,vec3(.22,.098,.070),max(vn.x*.8,vn.y)*.50*(1.-soft));
    lit+=ka*a.w;c+=ka*r*mix(1.,a.w,.80);bump+=ka*a.xyz*1.1;h+=ka*((out_-.5)*mix(1.1,.5,white)+(th-.5)*.10*smoothstep(.2,.06,px)+(j1.y+j2.y)*.45);o*=1.-ka*max(crack*.6*(1.-soft),.62*smoothstep(.45,1.,f)*clamp((h2-h1)*1.7,0.,1.)*(1.-up));}
  if(nv>.01){ // Navajo: pale buff, great sweeping crossbeds, brown varnish on the sheer faces
    vec4 a=rkScan(0.,q,dx,dy,w,23.,vec2(1.)),d=vec4(0.);float m=smoothstep(.40,.60,mid);if(m>.01)d=rkScan(2.,q,dx,dy,w,12.,vec2(1.,.5));a=mix(a,d,m*.75);vec3 x=rkSweep(p,b,14.,6.,px);
    vec3 r=mix(vec3(.535,.350,.245),vec3(.60,.445,.330),x.z);r=mix(r,vec3(.56,.385,.225),smoothstep(.6,.8,gn(vec2(b*.21,2.)))*.5);r*=1.+x.x*.34;r=mix(r,vec3(.33,.135,.088),smoothstep(-6.,6.,b-${f1(TOPS.navajo)}));
    float sheer=1.-smoothstep(.25,.55,n.z),patch_=max(vn.x,smoothstep(.60,.65,big*.55+mid*.45));r=mix(r,vec3(.225,.125,.088),patch_*.66*sheer);
    r=mix(r,vec3(.165,.100,.075),vn.y*.62);
    lit+=nv*a.w;c+=nv*r*mix(1.,a.w,.85);bump+=nv*a.xyz*1.1;h+=nv*(x.x*mix(.16,.26,up)-x.y*.20+(j1.y+j2.y)*.7-patch_*sheer*.05);o*=1.-nv*max(crack*.70,x.y*.34)*mix(.25,1.,smoothstep(1.,.2,px));}
  // loose stone lies on the lean at the foot of a wall and between ledges
  if(rub>.01){vec3 a=abs(n);bool top=a.z>.58,ew=a.x>a.y;float k=1./4.1;vec2 u=(top?p.xy:ew?p.yz:p.xz)*k,gx=(top?sx.xy:ew?sx.yz:sx.xz)*k,gy=(top?sy.xy:ew?sy.yz:sy.xz)*k;
    vec3 g=textureGrad(stack,vec3(u,4.),gx,gy).rgb,m=textureGrad(stack,vec3(u,5.),gx,gy).rgb*2.-1.;float l=dot(g,vec3(.3,.59,.11));l=l*l/.18;
    vec3 e=mix(vec3(.335,.165,.108),mix(vec3(.41,.225,.152),vec3(.46,.305,.222),smoothstep(195.,215.,b)),smoothstep(.25,.75,gn3(p*vec3(.7,.7,1.1))*.5+gn3(p*3.1+7.)*.5));
    c=mix(c,e*mix(.30,1.,min(l,2.)),rub);bump=mix(bump,(top?vec3(m.xy,0.):ew?vec3(0.,m.xy):vec3(m.x,0.,m.y))*1.2,rub);h*=1.-rub*.8;o=mix(o,1.,rub);lit=mix(lit,l,rub);}
  // cracks a hand wide, then grain, as the camera comes near
  float close=smoothstep(130.,25.,dist)*(1.-rub);if(close>.01){vec4 g=rkScan(2.,q+3.7,dx,dy,w,3.3,vec2(1.));c*=mix(1.,g.w,.42*close);lit*=mix(1.,g.w,.6*close);bump+=g.xyz*.55*close;}
  close=smoothstep(45.,8.,dist)*(1.-rub);if(close>.01){vec4 g=rkScan(4.,q,dx,dy,w,1.3,vec2(1.));c*=mix(1.,g.w,.60*close);lit*=mix(1.,g.w,close);bump+=g.xyz*.5*close;}
  // waterfall.js draws the water that runs
  rkPx=px;st+=crack*.10*smoothstep(.16,.05,px)-clamp(h,-1.,1.)*.09-.34*smoothstep(.35,.62,n.z);rkWet=rockRunoff(p,st)*(1.-rub*.8);rkDamp*=1.-rub*.8;
  // relief to normal, from the change across the screen
  {vec3 r1=cross(sy,n),r2=cross(n,sx);float det=dot(sx,r1);vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2)/max(abs(det),1e-7);float l=length(g);g*=min(1.,1.6/max(l,1e-4));rkN=bump*smoothstep(0.,.2,1.-px*.25)-g;}
  rkN*=1.-rkWet*mix(.55,.85,smoothstep(.04,.14,px));rkL=lit;rkO=o;return c*mix(1.,o,.45);
}
`;

// The same joints, ledges and crossbeds as real shape, for walls close to the camera. Matches the shader's height, without its fine parts.
const fr = (v) => v - floor(v),
  gh = (x, y) => {
    let a = fr(x * 0.1031),
      b = fr(y * 0.1031),
      c = a;
    const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
    return fr((a + d + b + d) * (c + d));
  },
  gn = (x, y) => {
    const i = floor(x),
      j = floor(y);
    let f = x - i,
      g = y - j;
    f = f * f * (3 - 2 * f);
    g = g * g * (3 - 2 * g);
    return (gh(i, j) * (1 - f) + gh(i + 1, j) * f) * (1 - g) + (gh(i, j + 1) * (1 - f) + gh(i + 1, j + 1) * f) * g;
  },
  st = (a, b, v) => {
    const t = min(1, max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  },
  gn3 = (x, y, z) => {
    const i = floor(z),
      f = st(0, 1, z - i);
    return gn(x + i * 37, y + i * 17) * (1 - f) + gn(x + (i + 1) * 37, y + (i + 1) * 17) * f;
  };
const joint = (x, y, z, nx, ny, dx, dy, gap, seed) => {
  const t =
      (x * dx + y * dy) / gap +
      (gn(x * 0.021 + seed, y * 0.021 + seed) - 0.5) * 0.9 +
      (gn(z * 0.09 + seed, seed) - 0.5) * 0.1,
    i = floor(t),
    d = (t - i - 0.5 - 0.6 * (gh(i, seed) - 0.5)) * gap,
    see = 1 - st(0.7, 0.93, abs(nx * dx + ny * dy) / max(hypot(nx, ny), 0.05)),
    k = st(-0.12, 0.12, d);
  return (gh(i, seed + 5) * (1 - k) + gh(i + 1, seed + 5) * k - 0.5) * see;
};
export function relief(x, y, z, nx, ny, off) {
  const b = z + TILT[0] * (x + off[0]) + TILT[1] * (y + off[1]) + (gn(x * 0.012, y * 0.012) - 0.5) * 3,
    wg = 1 - st(-1.5, 1.5, b - TOPS.wingate + (gn(x * 0.035, y * 0.035) - 0.5) * 4),
    nv = st(-2, 2, b - TOPS.kayenta + (gn(x * 0.03 + 9, y * 0.03 + 9) - 0.5) * 5),
    ka = 1 - wg - nv,
    j = joint(x, y, z, nx, ny, 0.97, 0.24, 11, 3) + joint(x, y, z, nx, ny, -0.42, 0.91, 15, 8);
  let h = j * (0.75 * wg + 0.45 * ka + 0.7 * nv);
  if (ka > 0.01) {
    const k = b * 0.4 + (gn(b * 0.16, 3) - 0.5) * 2.2 + (gn(x * 0.014 + 5, y * 0.014 + 5) - 0.5) * 1.3,
      i = floor(k),
      e = st(0, 0.12, k - i);
    h += ka * 1.1 * (gh(i - 1, 31) * (1 - e) + gh(i, 31) * e - 0.5);
  }
  if (nv > 0.01) {
    const k = b / 14 + (gn(x * 0.009 + 6, y * 0.009 + 6) - 0.5) * 1.1;
    h -= nv * 0.35 * (1 - st(0, 0.07, k - floor(k)));
  }
  return h + (gn3(x * 0.11 + 5, y * 0.11 + 5, b * 0.085) - 0.5) * 0.9;
}

// A height grid has only one or two points on a sheer wall. This adds points up the wall, takes the steps of the grid out of
// its line, and pushes the drawn relief in and out. P holds x, y up, z south; A holds shade. Both grow; I is the grid's own triangles.
export function carve(P, A, I, off, size, most = 4) {
  let pos = Array.from(P),
    ao = Array.from(A),
    flat = [],
    tri = [];
  const len2 = (a, b) => {
      const x = pos[3 * a] - pos[3 * b],
        y = pos[3 * a + 1] - pos[3 * b + 1],
        z = pos[3 * a + 2] - pos[3 * b + 2];
      return x * x + y * y + z * z;
    },
    long = (a, b) => {
      const t = min(most, size((pos[3 * a] + pos[3 * b]) / 2, -(pos[3 * a + 2] + pos[3 * b + 2]) / 2));
      return len2(a, b) > t * t;
    };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t],
      b = I[t + 1],
      c = I[t + 2];
    (long(a, b) || long(b, c) || long(c, a) ? tri : flat).push(a, b, c);
  }
  for (let pass = 0; pass < 9; pass++) {
    const mid = new Map(),
      out = [];
    const half = (a, b) => {
      if (!long(a, b)) return -1;
      const k = a < b ? a * 4194304 + b : b * 4194304 + a;
      let m = mid.get(k);
      if (m === undefined) {
        m = pos.length / 3;
        mid.set(k, m);
        for (let i = 0; i < 3; i++) pos.push((pos[3 * a + i] + pos[3 * b + i]) / 2);
        ao.push((ao[a] + ao[b]) / 2);
      }
      return m;
    };
    for (let t = 0; t < tri.length; t += 3) {
      let a = tri[t],
        b = tri[t + 1],
        c = tri[t + 2],
        x = half(a, b),
        y = half(b, c),
        z = half(c, a);
      const n = (x >= 0) + (y >= 0) + (z >= 0);
      if (!n) out.push(a, b, c);
      else if (n === 3) out.push(a, x, z, x, b, y, z, y, c, x, y, z);
      else {
        // turn it so the first side is split, and with two splits the third side is whole
        while (n === 1 ? x < 0 : z >= 0) [a, b, c, x, y, z] = [b, c, a, y, z, x];
        if (n === 1) out.push(a, x, c, x, b, c);
        else out.push(x, b, y, a, x, y, a, y, c);
      }
    }
    tri = out;
    if (!mid.size) break;
  }
  const n = pos.length / 3,
    on = new Uint8Array(n);
  for (const v of tri) on[v] = 1;
  for (const v of flat) on[v] = 0;
  P = Float32Array.from(pos);
  // smooth the line of the wall
  const S = new Float32Array(n * 3),
    C = new Uint16Array(n);
  for (let k = 0; k < 7; k++) {
    S.fill(0);
    C.fill(0);
    for (let t = 0; t < tri.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = tri[t + e],
          b = tri[t + ((e + 1) % 3)];
        for (let i = 0; i < 3; i++) {
          S[3 * a + i] += P[3 * b + i];
          S[3 * b + i] += P[3 * a + i];
        }
        C[a]++;
        C[b]++;
      }
    for (let v = 0; v < n; v++)
      if (on[v]) for (const i of [0, 2]) P[3 * v + i] += 0.6 * (S[3 * v + i] / C[v] - P[3 * v + i]);
  }
  const all = Uint32Array.from(flat.concat(tri)),
    g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setIndex(new THREE.BufferAttribute(all, 1));
  g.computeVertexNormals();
  const N = g.attributes.normal.array;
  for (let v = 0; v < n; v++) {
    if (!on[v]) continue;
    const w = 1 - st(0.35, 0.75, N[3 * v + 1]);
    if (w <= 0) continue;
    const x = P[3 * v],
      y = -P[3 * v + 2],
      h = relief(x, y, P[3 * v + 1], N[3 * v], -N[3 * v + 2], off) * w,
      l = max(0.2, hypot(N[3 * v], N[3 * v + 2]));
    P[3 * v] += (N[3 * v] / l) * h;
    P[3 * v + 2] += (N[3 * v + 2] / l) * h;
  }
  return { position: P, normal: N, ao: Float32Array.from(ao), index: all };
}
