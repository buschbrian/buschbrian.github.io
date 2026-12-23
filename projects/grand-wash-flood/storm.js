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
  const HAZE =
    "vec3 skyc(vec3 d){float e=max(d.y,0.);return mix(vec3(.40,.52,.66),vec3(.045,.13,.34),pow(smoothstep(0.,.55,e),.6));}\n";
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
          "uniform sampler2D img,nrm;uniform vec3 sun,eye;uniform vec4 fl[3];varying vec3 w;void main(){vec2 u=vec2(w.x,-w.z)/" +
          (2 * half).toFixed(1) +
          "+.5;vec3 c=texture2D(img,u).rgb,q=texture2D(nrm,u).rgb*2.-1.,n=normalize(vec3(q.x*1.5,q.z,-q.y*1.5));vec4 v=cell(vec3(w.x,w.y+.25,w.z));vec2 e=abs(w.xz)/" +
          (box / 2).toFixed(1) +
          ";float in_=1.-smoothstep(.85,1.,max(e.x,e.y));float sh=mix(1.,smoothstep(.02,.9,v.b),in_);vec3 l=vec3(1.22,1.16,1.08)*max(dot(n,sun),0.)*sh+vec3(.30,.36,.46)*mix(.38,1.,sh)*(.6+.4*n.y);c=pow(c,vec3(1.12))*vec3(1.03,.97,.97)*l;c*=1.-.35*v.g*in_;for(int i=0;i<3;i++)c+=vec3(.55,.62,.9)*.10*fl[i].w*exp(-dot(w.xz-fl[i].xz,w.xz-fl[i].xz)/40.);vec3 d=w-eye;float r=length(d);float f=1.-exp(-r*r*.00011);f=max(f,smoothstep(28.,39.,max(abs(w.x),abs(w.z)))*smoothstep(22.,45.,r));c=mix(c,skyc(vec3(0.,.02,0.)),f);gl_FragColor=vec4(c,1.);}",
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
    // cloud thickness at a point: the measured cloud, with its edge broken into billows
    float body(vec3 p,vec4 c,float fine){if(c.r<.02)return 0.;vec3 w=vec3(p.x-time*.010,p.y*1.1-time*.020,p.z+time*.006);float a=texture(bil,w/16.).r,b=texture(bil,w/5.3+.3).r;float e=c.r*1.55-(1.-a)*.80-(1.-b)*.42;if(fine>.5)e-=(1.-texture(bil,w/2.7).g)*.24*(1.-clamp(e,0.,1.));return smoothstep(0.,.16,e);}
    void main(){vec4 h=inv*vec4(q*2.-1.,1.,1.);vec3 d=normalize(h.xyz/h.w-eye);float z=texture2D(dep,q).r;vec4 g=inv*vec4(q*2.-1.,z*2.-1.,1.);float stop=z>=.99999?1e4:length(g.xyz/g.w-eye);
      vec3 lo=vec3(-${(box / 2).toFixed(1)},1.5,-${(box / 2).toFixed(1)}),hi=vec3(${(box / 2).toFixed(1)},16.2,${(box / 2).toFixed(1)}),t0=(lo-eye)/d,t1=(hi-eye)/d,a=min(t0,t1),b=max(t0,t1);float s=max(max(a.x,a.y),max(a.z,0.)),e=min(min(b.x,b.y),min(b.z,stop));if(e<=s){gl_FragColor=vec4(0.);return;}
      float st=max((e-s)/steps*.5,.13),j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));float t=s+st*j,T=1.;vec3 C=vec3(0.);float mu=dot(d,sun),ph=.72+.55*pow(max(mu,0.),6.);float near=0.,wsum=0.;
      for(int i=0;i<260;i++){if(t>e||T<.015)break;vec3 p=eye+d*t;vec4 c=cell(p);vec2 ed=abs(p.xz)/${(box / 2).toFixed(1)};c.rg*=1.-smoothstep(.80,.98,max(ed.x,ed.y));float dn=body(p,c,1.);
        if(dn>.01){float l1=body(p+sun*.38,cell(p+sun*.38),0.),l2=body(p+sun*1.0,cell(p+sun*1.0),0.);float self=exp(-l1*1.25-l2*.95);float lit=pow(c.b,.60)*(.14+.86*self);float up=smoothstep(3.,12.5,p.y);vec3 amb=mix(vec3(.085,.10,.13),vec3(.26,.33,.45),up)*(.5+.5*self)*(1.55-1.15*c.r);vec3 col=vec3(1.50,1.42,1.30)*lit*ph+amb;
          for(int f=0;f<3;f++){vec3 r=p-fl[f].xyz;float r2=dot(r,r);col+=vec3(.72,.80,1.25)*fl[f].w*(exp(-r2/7.)*2.2+exp(-r2/40.)*.75);}
          float x=exp(-dn*mix(3.1,.035,xray)*st);C+=T*(1.-x)*col;wsum+=T*(1.-x);near+=T*(1.-x)*t;T*=x;}
        if(xray>.01&&c.a>.28&&p.y>3.9){float z=c.a*70.;vec3 rc=z<30.?mix(vec3(.05,.45,.55),vec3(.05,.65,.20),(z-20.)/10.):z<40.?mix(vec3(.05,.65,.20),vec3(.95,.80,.10),(z-30.)/10.):z<50.?mix(vec3(.95,.80,.10),vec3(.95,.25,.05),(z-40.)/10.):mix(vec3(.95,.25,.05),vec3(.85,.05,.35),min(1.,(z-50.)/10.));float x=exp(-xray*pow(smoothstep(18.,60.,z),2.8)*smoothstep(3.9,4.5,p.y)*1.5*st);C+=T*(1.-x)*rc*(.55+.6*c.b);wsum+=T*(1.-x);near+=T*(1.-x)*t;T*=x;}
        float r=c.g*(1.-smoothstep(4.2,6.0,p.y))*(1.-xray*.45);if(r>.02&&dn<.5){float lean=(6.-p.y)*.10;float sk=texture(bil,vec3((p.x+lean)/2.2,p.y*.035+time*.05,p.z/2.2)).r*.6+texture(bil,vec3((p.x+lean)/.8,p.y*.05+time*.08,p.z/.8)).g*.4;float x=exp(-r*r*(.25+2.2*sk*sk)*1.9*st);vec3 col=mix(vec3(.085,.105,.14),vec3(.42,.47,.54),pow(c.b,.8)*.75);for(int f=0;f<3;f++){vec3 q3=p-fl[f].xyz;q3.y*=.4;col+=vec3(.5,.58,.9)*fl[f].w*.35*exp(-dot(q3,q3)/10.);}C+=T*(1.-x)*col;wsum+=T*(1.-x);near+=T*(1.-x)*t;T*=x;}
        t+=st*(dn>.01?1.:c.r>.02?1.2:c.g>.02?2.:3.2);}
      float A=1.-T;if(wsum>.001){float r=near/wsum;C=mix(C,skyc(vec3(d.x,max(d.y,.05),d.z))*A,1.-exp(-r*r*.00007));}gl_FragColor=vec4(C,A);}`,
  });
  const over = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { land: { value: land.texture }, puff: { value: puff.texture }, px: { value: new THREE.Vector2() } },
    vertexShader: QV,
    fragmentShader:
      "uniform sampler2D land,puff;uniform vec2 px;varying vec2 q;void main(){vec4 c=texture2D(puff,q)*.28;c+=(texture2D(puff,q+vec2(px.x,0.))+texture2D(puff,q-vec2(px.x,0.))+texture2D(puff,q+vec2(0.,px.y))+texture2D(puff,q-vec2(0.,px.y)))*.12;c+=(texture2D(puff,q+px)+texture2D(puff,q-px)+texture2D(puff,q+vec2(px.x,-px.y))+texture2D(puff,q-vec2(px.x,-px.y)))*.06;vec3 o=texture2D(land,q).rgb*(1.-c.a)+c.rgb;o*=1.75;o=o*(1.+o/11.)/(1.+o);o=mix(o,o*o*(3.-2.*o),.55);o=max(mix(vec3(dot(o,vec3(.3,.59,.11))),o,1.22),0.);gl_FragColor=vec4(o,1.);\n#include <colorspace_fragment>\n}",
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
