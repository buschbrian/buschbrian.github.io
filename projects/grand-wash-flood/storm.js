// The storm of June 23, 2022 over Capitol Reef, at true scale. Kilometers: x east, y up from sea level, z south, from Grand Wash.
// Cloud tops come from the GOES-17 weather satellite and the rain and hail from the Cedar City radar. The billows on the
// cloud edges and the streaks in the rain are drawn in, because neither instrument can see anything that small.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { DATA as D, buffer, get, unzip } from "./data.js";
const { min, max, floor, hypot, sin, cos, tan } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v)),
  lerp = (a, b, t) => a + (b - a) * t;
export async function makeStorm(R, sunAt, Q) {
  const meta = await get("storm.json").then((r) => r.json()),
    load = (u) => new THREE.TextureLoader().loadAsync(D + u);
  const [vol, bil, wz, img, nrm] = await Promise.all([
    unzip("storm.bin.gz").then((b) => new Uint8Array(b)),
    buffer("billow.bin").then((b) => new Uint8Array(b)),
    buffer("wide_z.bin").then((b) => new Uint16Array(b)),
    load("wide.webp"),
    load("wide_n.webp"),
  ]);
  img.colorSpace = THREE.SRGBColorSpace;
  for (const t of [img, nrm]) t.anisotropy = R.capabilities.getMaxAnisotropy();
  const n = meta.n,
    nz = meta.nz,
    F = n * n * nz,
    box = (n * meta.cell) / 1000,
    z0 = meta.z0 / 1000,
    high = (nz * meta.dz) / 1000;
  const v3 = () => {
      const t = new THREE.Data3DTexture(new Uint8Array(F * 4), n, n, nz);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.unpackAlignment = 1;
      return t;
    },
    A = v3(),
    B = v3(),
    fill = (t, f) => {
      const d = t.image.data;
      for (let i = 0, a = f * F * 4; i < 1; i++) d.set(vol.subarray(a, a + F * 4));
      t.needsUpdate = true;
    };
  const bn = Math.round((bil.length / 2) ** (1 / 3)),
    bt = new THREE.Data3DTexture(bil, bn, bn, bn);
  bt.format = THREE.RGFormat;
  bt.minFilter = bt.magFilter = THREE.LinearFilter;
  bt.wrapS = bt.wrapT = bt.wrapR = THREE.RepeatWrapping;
  bt.unpackAlignment = 1;
  bt.needsUpdate = true;
  const U = {
    vA: { value: A },
    vB: { value: B },
    k: { value: 0 },
    mv: { value: new THREE.Vector2() },
    bil: { value: bt },
    sun: { value: new THREE.Vector3(0, 1, 0) },
    time: { value: 0 },
    xray: { value: 0 },
    eye: { value: new THREE.Vector3() },
    fl: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 7, 0, 0)) },
  };
  const VOL =
    "uniform highp sampler3D vA,vB;uniform float k;uniform vec2 mv;vec4 cell(vec3 p){vec3 u=vec3(p.x/" +
    box.toFixed(1) +
    "+.5,-p.z/" +
    box.toFixed(1) +
    "+.5,(p.y-" +
    z0.toFixed(2) +
    ")/" +
    high.toFixed(2) +
    ");vec3 m=vec3(mv/" +
    box.toFixed(1) +
    ",0.);return mix(texture(vA,u-m*k),texture(vB,u+m*(1.-k)),k);}\n";
  // the clear sky: thin haze low down, deep blue overhead
  const HAZE =
    "vec3 skyc(vec3 d){float e=max(d.y,0.);return mix(mix(vec3(.46,.55,.65),vec3(.17,.33,.58),1.-exp(-e*7.)),vec3(.030,.095,.28),smoothstep(.08,.75,e));}\n";
  const S = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(40, 1, 0.2, 400),
    ctl = new OrbitControls(cam, R.domElement);
  ctl.enableDamping = true;
  ctl.maxPolarAngle = 1.62;
  ctl.minDistance = 6;
  ctl.maxDistance = 60;
  // land
  const m = meta.wide.n,
    half = meta.wide.half / 1000,
    hAt = (x, y) => {
      const u = cl(((x + half) / (2 * half)) * (m - 1), 0, m - 1.001),
        v = cl(((half - y) / (2 * half)) * (m - 1), 0, m - 1.001),
        i = u | 0,
        j = v | 0,
        a = u - i,
        b = v - j,
        q = j * m + i;
      return ((wz[q] * (1 - a) + wz[q + 1] * a) * (1 - b) + (wz[q + m] * (1 - a) + wz[q + m + 1] * a) * b) / 10000;
    };
  {
    const P = new Float32Array(m * m * 3),
      I = new Uint32Array((m - 1) ** 2 * 6);
    for (let j = 0, q = 0; j < m; j++)
      for (let i = 0; i < m; i++, q++) {
        P[3 * q] = -half + (2 * half * i) / (m - 1);
        P[3 * q + 1] = wz[q] / 10000;
        P[3 * q + 2] = -half + (2 * half * j) / (m - 1);
      }
    for (let j = 0, t = 0; j < m - 1; j++)
      for (let i = 0; i < m - 1; i++) {
        const q = j * m + i;
        for (const v of [q, q + m, q + 1, q + 1, q + m, q + m + 1]) I[t++] = v;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    const o = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...U, img: { value: img }, nrm: { value: nrm } },
        vertexShader:
          "varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
        fragmentShader:
          VOL +
          HAZE +
          `uniform sampler2D img,nrm;uniform highp sampler3D bil;uniform vec3 sun,eye;uniform vec4 fl[3];varying vec3 w;
    void main(){vec2 u=vec2(w.x,-w.z)/${(2 * half).toFixed(1)}+.5;vec3 c=texture2D(img,u).rgb,q=texture2D(nrm,u).rgb*2.-1.,n=normalize(vec3(q.x*2.1,q.z,-q.y*2.1));
      vec2 e=abs(w.xz)/${(box / 2).toFixed(1)};float in_=1.-smoothstep(.85,1.,max(e.x,e.y)),r=length(w-eye);
      // the shadow comes from the measured cloud; its edge is broken up at the size of the billows
      float ragged=texture(bil,vec3(w.x/7.,.3,w.z/7.)).r-.5;vec4 v=cell(vec3(w.x,w.y+.25,w.z)+ragged*vec3(1.3,0.,1.3));
      float sh=mix(1.,smoothstep(.10,.80,v.b),in_),wet=smoothstep(.12,.45,v.g)*in_;
      float g=dot(c,vec3(.3,.59,.11));c=mix(vec3(g),c,.96);c=pow(max(c,0.),vec3(1.34))*vec3(1.05,.86,.86)*mix(1.,.62,wet);
      vec3 tint=c;c*=vec3(1.22,1.13,1.02)*max(dot(n,sun),0.)*sh+mix(vec3(.105,.125,.155),vec3(.25,.31,.42),sh)*(.55+.45*n.y);
      for(int i=0;i<3;i++){vec2 o=w.xz-fl[i].xz;c+=(tint*.55+.02)*vec3(.8,.88,1.2)*fl[i].w*exp(-dot(o,o)/30.);}
      float f=1.-exp(-r*r*.00010);f=max(f,smoothstep(28.,39.,max(abs(w.x),abs(w.z)))*smoothstep(22.,45.,r));gl_FragColor=vec4(mix(c,skyc(vec3(0.,.02,0.)),f),1.);}`,
      }),
    );
    o.frustumCulled = false;
    S.add(o);
  }
  {
    const o = new THREE.Mesh(
      new THREE.SphereGeometry(200, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader:
          "varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}",
        fragmentShader: HAZE + "varying vec3 d;void main(){gl_FragColor=vec4(skyc(normalize(d)),1.);}",
      }),
    );
    o.frustumCulled = false;
    o.renderOrder = -1;
    S.add(o);
  }
  // the ground that drains into Grand Wash, and a pole at the narrows
  const line = (pts, wide, col, close) => {
      const P = [],
        N = [],
        I = [];
      pts.forEach((p, i) => {
        const a = pts[close ? (i + pts.length - 1) % pts.length : max(0, i - 1)],
          b = pts[close ? (i + 1) % pts.length : min(pts.length - 1, i + 1)];
        for (const s of [-1, 1]) {
          P.push(...p);
          N.push(b[0] - a[0], b[1] - a[1], b[2] - a[2], s);
        }
        if (i || close) {
          const q = 2 * i,
            r = i ? q - 2 : 2 * pts.length - 2;
          I.push(r, r + 1, q, r + 1, q + 1, q);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute("go", new THREE.Float32BufferAttribute(N, 4));
      g.setIndex(I);
      const o = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          side: THREE.DoubleSide,
          uniforms: { res: RES, wide: { value: wide }, col: { value: new THREE.Color(col) } },
          vertexShader:
            "attribute vec4 go;uniform vec2 res;uniform float wide;void main(){vec4 a=projectionMatrix*viewMatrix*vec4(position,1.),b=projectionMatrix*viewMatrix*vec4(position+normalize(go.xyz)*.05,1.);vec2 d=normalize((b.xy/b.w-a.xy/a.w)*res+1e-7);a.xy+=vec2(-d.y,d.x)*go.w*wide/res*a.w;a.z-=.0006*a.w;gl_Position=a;}",
          fragmentShader: "uniform vec3 col;void main(){gl_FragColor=vec4(col,1.);}",
        }),
      );
      o.frustumCulled = false;
      S.add(o);
    },
    RES = { value: new THREE.Vector2(1, 1) };
  line(
    meta.ring.map(([x, y]) => [x / 1000, hAt(x / 1000, y / 1000) + 0.03, -y / 1000]),
    2.4,
    "#ff7a1c",
    true,
  );
  const spot = [0.05, hAt(0.05, 0.16), -0.16];
  line([spot, [spot[0], spot[1] + 1.15, spot[2]]], 1.6, "#ffffff", false);
  // clouds, half size, then laid over the land
  const land = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
    }),
    puff = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }),
    flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    quad = (mat) => {
      const s = new THREE.Scene(),
        o = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      o.frustumCulled = false;
      s.add(o);
      return s;
    },
    QV = "varying vec2 q;void main(){q=uv;gl_Position=vec4(position.xy,0.,1.);}";
  const march = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      ...U,
      dep: { value: land.depthTexture },
      inv: { value: new THREE.Matrix4() },
      steps: { value: +(Q.get("steps") || 150) },
    },
    vertexShader: QV,
    fragmentShader:
      VOL +
      HAZE +
      `
    uniform highp sampler3D bil;uniform sampler2D dep;uniform mat4 inv;uniform vec3 eye,sun;uniform float time,steps,xray;uniform vec4 fl[3];varying vec2 q;
    // cloud thickness at a point: the measured cloud, with its edge broken into billows. Away from the radar cores the
    // high cloud is ice, so there it is drawn as streaks along the storm's path, east-northeast, instead of puffs.
    float crease=1.;
    float body(vec3 p,vec4 c,float fine){if(c.r<.02)return 0.;float ice=smoothstep(8.6,10.6,p.y)*(1.-smoothstep(.30,.55,c.a));
      vec3 w=vec3(p.x-time*.010,p.y*1.1-time*.020,p.z+time*.006),f=vec3((w.x*.89-w.z*.46)*.34,w.y*1.3,w.x*.46+w.z*.89);w=mix(w,f,ice);
      float a=texture(bil,w/16.).r,b=texture(bil,w/5.3+.3).r,e=c.r*1.62-(1.-a)*.86-(1.-b)*.46;
      if(fine>.5&&e>-.1){float n=texture(bil,w/2.7).g,m=texture(bil,w/1.13+.6).g;e-=((1.-n)*.26+(1.-m)*.11)*(1.-clamp(e*1.6,0.,1.));crease=smoothstep(.12,.78,a*.30+b*.38+n*.22+m*.10);}
      return clamp(e*mix(9.,3.,ice),0.,1.);}
    float hg(float m,float g){return (1.-g*g)/pow(1.+g*g-2.*g*m,1.5);}
    // sunlight at a point in the cloud. Light that has bounced many times gets deeper in, so it is added as three
    // passes, each dimmer, less blocked and less directional than the last
    vec3 lit(vec3 p,vec4 c,float dn,vec3 ph){float o=0.,h=.10;
      for(int i=0;i<4;i++){vec3 r=p+sun*h;o+=body(r,cell(r),0.)*h*.85;h*=2.1;}
      float far=pow(c.b,.55),fold=mix(.42,1.30,crease);vec3 k=vec3(exp(-o*3.6),exp(-o*1.3)*.52,exp(-o*.42)*.30);
      float s=dot(k,ph)*far*mix(.62,1.12,crease)*(1.-.35*exp(-o*9.-dn*2.)),up=smoothstep(3.6,12.,p.y);
      vec3 sky=mix(vec3(.040,.050,.068),vec3(.19,.25,.36),up)*(.30+.70*exp(-o*1.1))*(.35+.65*far)*fold,ground=vec3(.13,.092,.062)*(1.-smoothstep(3.8,6.6,p.y))*c.b*fold;
      return vec3(1.02,.96,.87)*s+sky+ground;}
    vec3 flash(vec3 p){vec3 o=vec3(0.);for(int f=0;f<3;f++){if(fl[f].w<.004)continue;vec3 r=p-fl[f].xyz;r.y*=.8;float r2=dot(r,r);o+=vec3(.66,.74,1.18)*fl[f].w*(exp(-r2/2.2)*5.+exp(-r2/9.)*1.7+exp(-r2/60.)*.60);}return o;}
    void main(){vec4 h=inv*vec4(q*2.-1.,1.,1.);vec3 d=normalize(h.xyz/h.w-eye);float z=texture2D(dep,q).r;vec4 g=inv*vec4(q*2.-1.,z*2.-1.,1.);float stop=z>=.99999?1e4:length(g.xyz/g.w-eye);
      vec3 lo=vec3(-${(box / 2).toFixed(1)},1.5,-${(box / 2).toFixed(1)}),hi=vec3(${(box / 2).toFixed(1)},14.6,${(box / 2).toFixed(1)}),t0=(lo-eye)/d,t1=(hi-eye)/d,a=min(t0,t1),b=max(t0,t1);float s=max(max(a.x,a.y),max(a.z,0.)),e=min(min(b.x,b.y),min(b.z,stop));if(e<=s){gl_FragColor=vec4(0.);return;}
      float st=max((e-s)/steps*.5,.13),j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));float t=s+st*j,last=st*j,T=1.;vec3 C=vec3(0.);float mu=dot(d,sun);
      vec3 ph=vec3(min(.55*hg(mu,.70)+.62*hg(mu,-.22),3.2),.45*hg(mu,.4)+.6,1.);float near=0.,wsum=0.;bool inside=false;
      for(int i=0;i<230;i++){if(t>e||T<.012)break;vec3 p=eye+d*t;vec4 c=cell(p);vec2 ed=abs(p.xz)/${(box / 2).toFixed(1)};float rim=1.-smoothstep(.80,.98,max(ed.x,ed.y));c.rg*=rim;float dn=body(p,c,1.),go=st;
        // the first step into a cloud lands somewhere past its edge, so step back to the edge itself
        if(dn>0.&&!inside&&xray<.5){float x0=max(t-last,s),x1=t;for(int k=0;k<3;k++){float m=.5*(x0+x1);vec3 r=eye+d*m;vec4 v=cell(r);v.r*=rim;if(body(r,v,1.)>0.)x1=m;else x0=m;}t=x1+.02*j;p=eye+d*t;c=cell(p);c.rg*=rim;dn=body(p,c,1.);}
        inside=dn>0.;
        if(dn>.004){go=mix(.11,.20,smoothstep(20.,60.,t))*mix(1.25,.75,dn);float x=exp(-dn*mix(11.,.035,xray)*go),w=T*(1.-x);C+=w*(lit(p,c,dn,ph)+flash(p));wsum+=w;near+=w*t;T*=x;}
        if(xray>.01&&c.a>.28&&p.y>3.9){float z=c.a*70.;vec3 rc=z<30.?mix(vec3(.05,.45,.55),vec3(.05,.65,.20),(z-20.)/10.):z<40.?mix(vec3(.05,.65,.20),vec3(.95,.80,.10),(z-30.)/10.):z<50.?mix(vec3(.95,.80,.10),vec3(.95,.25,.05),(z-40.)/10.):mix(vec3(.95,.25,.05),vec3(.85,.05,.35),min(1.,(z-50.)/10.));float x=exp(-xray*pow(smoothstep(18.,60.,z),2.8)*smoothstep(3.9,4.5,p.y)*1.5*go);C+=T*(1.-x)*rc*(.55+.6*c.b);wsum+=T*(1.-x);near+=T*(1.-x)*t;T*=x;}
        // rain: how much light it blocks follows the radar echo. The shafts, their slant and the light rain that dries up
        // on the way down (virga) are drawn in, because the radar beam passes above all of it
        if(c.g>.02&&dn<.5&&p.y<5.6){float drop=4.4-p.y;vec2 q2=p.xz+vec2(.27,-.13)*max(drop,0.)*(.7+.6*texture(bil,vec3(p.xz/23.,.7)).r);
          float n1=texture(bil,vec3(q2.x/9.,p.y*.012,q2.y/9.)).r,n2=texture(bil,vec3(q2.x/3.1,p.y*.03+time*.012,q2.y/3.1)+.4).r,n3=texture(bil,vec3(q2.x/1.5,p.y*.05+time*.05,q2.y/1.5)).g;
          float shaft=smoothstep(.30,.72,n1*.52+n2*.34+n3*.14),reach=mix(.5,4.5,smoothstep(.10,.42,c.g*(.55+.9*shaft))),fall=1.-smoothstep(reach*.45,reach,drop+(n3-.5)*.5);
          float k=.099*(exp(4.35*c.g)-1.)*(.12+2.1*shaft*shaft)*fall*(1.-smoothstep(4.3,5.6,p.y))*(1.-xray*.45);
          if(k>.002){float x=exp(-k*go),w=T*(1.-x);C+=w*(mix(vec3(.030,.040,.056),vec3(.40,.44,.48),pow(c.b,.75)*.85)*(.84+.30*shaft)*(1.+.25*smoothstep(3.,1.8,p.y))+flash(p)*.10);wsum+=w;near+=w*t;T*=x;}}
        last=dn>0.?go:c.r>.02?go*1.15:c.g>.02?go*1.8:go*3.4;t+=last;}
      float A=1.-T;if(wsum>.001){float r=near/wsum;C=mix(C,skyc(vec3(d.x,max(d.y,.05),d.z))*A,1.-exp(-r*r*.00006));}gl_FragColor=vec4(C,A);}`,
  });
  const over = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { land: { value: land.texture }, puff: { value: puff.texture }, px: { value: new THREE.Vector2() } },
    vertexShader: QV,
    fragmentShader:
      `uniform sampler2D land,puff;uniform vec2 px;varying vec2 q;float grain(vec2 p){vec3 r=fract(vec3(p.xyx)*.1031);r+=dot(r,r.yzx+33.33);return fract((r.x+r.y)*r.z);}
    void main(){vec4 c=texture2D(puff,q)*.40;c+=(texture2D(puff,q+px*vec2(.9,.35))+texture2D(puff,q+px*vec2(-.35,.9))+texture2D(puff,q-px*vec2(.9,.35))+texture2D(puff,q-px*vec2(-.35,.9)))*.15;
      vec3 o=texture2D(land,q).rgb*(1.-c.a)+c.rgb;o*=1.75;o=o*(1.+o/11.)/(1.+o);o=mix(o,o*o*(3.-2.*o),.55);o=max(mix(vec3(dot(o,vec3(.3,.59,.11))),o,1.18),0.);gl_FragColor=vec4(o,1.);
      #include <colorspace_fragment>
      // a little grain, so the smooth sky does not show as bands
      gl_FragColor.rgb+=(grain(gl_FragCoord.xy)+grain(gl_FragCoord.xy+71.3)-1.)/255.;}`,
  });
  const s1 = quad(march),
    s2 = quad(over);
  let share = 0.6,
    slow = 0.02,
    seen = 0,
    dim = [1, 1, 1];
  let shown = -1,
    lastFlash = -9,
    slot = 0,
    was = 0;
  const glow = [0, 0, 0],
    T = meta.times;
  const pose = () => {
    const c = Q.has("scam") ? Q.get("scam").split(",").map(Number) : [24, 4.7, 30, -3, 6.2, -3, 42];
    cam.position.set(...c.slice(0, 3));
    ctl.target.set(...c.slice(3, 6));
    cam.fov = c[6] || 42;
    cam.updateProjectionMatrix();
    ctl.update();
  };
  pose();
  const spark = (f) => {
    U.fl.value[slot].set(f[1], 6.2 + ((((f[1] * 7.3) % 1) + 1) % 1) * 2.2, -f[2], 0);
    glow[slot] = 0.55 + 0.35 * cl(f[3] / 3);
    slot = (slot + 1) % 3;
  };
  return {
    cam,
    ctl,
    meta,
    hAt,
    spot,
    base: meta.base,
    xray(v) {
      U.xray.value = v ? 1 : 0;
    },
    facing() {
      const a =
        ((Math.atan2(ctl.target.x - cam.position.x, cam.position.z - ctl.target.z) * 180) / Math.PI + 360) % 360;
      return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][
        Math.round(a / 45) % 8
      ];
    },
    size(w, h, pr) {
      dim = [w, h, pr];
      const W = floor(w * pr),
        H = floor(h * pr),
        s = +(Q.get("half") || share);
      land.setSize(W, H);
      puff.setSize(floor(W * s), floor(H * s));
      over.uniforms.px.value.set(1 / floor(W * s), 1 / floor(H * s));
      RES.value.set(W, H);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    },
    set(m) {
      let f = 0;
      while (f < T.length - 2 && T[f + 1] <= m) f++;
      if (f !== shown) {
        fill(A, f);
        fill(B, f + 1);
        shown = f;
      }
      U.k.value = cl((m - T[f]) / (T[f + 1] - T[f]));
      U.mv.value.set(...meta.move[f]);
      U.sun.value.copy(sunAt(m));
    },
    // flashes at their recorded time and place, at most one every 2.5 seconds so it never strobes
    flash(m, wall) {
      if (m > was && m - was < 1)
        for (const f of meta.flashes)
          if (f[0] > was && f[0] <= m && wall - lastFlash > 2.5) {
            spark(f);
            lastFlash = wall;
          }
      was = m;
    },
    still(m) {
      const f = meta.flashes.reduce((a, b) => (Math.abs(b[0] - m) < Math.abs(a[0] - m) ? b : a));
      if (Math.abs(f[0] - m) < 1) spark(f);
    },
    render(dt, hold) {
      if (!hold && dt > 0) {
        slow = slow * 0.95 + dt * 0.05;
        if (++seen > 60 && slow > 0.036 && share > 0.26) {
          share = max(0.25, share * 0.75);
          seen = 0;
          slow = 0.02;
          this.size(...dim);
        }
      }
      U.time.value += dt;
      glow.forEach((g, i) => {
        U.fl.value[i].w = g;
        if (!hold) glow[i] = g * Math.exp(-dt * 5);
      });
      ctl.update();
      cam.updateMatrixWorld();
      U.eye.value.copy(cam.position);
      march.uniforms.inv.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
      R.setRenderTarget(land);
      R.render(S, cam);
      R.setRenderTarget(puff);
      R.render(s1, flat);
      R.setRenderTarget(null);
      R.render(s2, flat);
    },
    label(w, h) {
      const v = new THREE.Vector3(spot[0], spot[1] + 1.2, spot[2]).project(cam);
      return [(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h, v.z < 1];
    },
  };
}
