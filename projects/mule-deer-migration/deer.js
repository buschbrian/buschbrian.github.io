// A mule deer, built in code after a photo of a doe: skeleton, walk, coat and fur. body.js makes the body and the hairs.
// Metres; x forward, y up, z to the side; hooves at y = 0. Proportions measured from a side-on photograph.
import * as THREE from "three";
import { B, BONES, EYE, J, LEGS, V, cl, make, mix, ss } from "./body.js";
export { BONES, J, V };
const { sin, cos, sqrt, hypot, atan2, PI, exp, floor } = Math;

// ---- motion: a four-beat walk, standing, and browsing, baked to a texture of bone matrices
export const FR = 48,
  STRIDE = 0.94,
  HALT = 8 / 48; // a point in the walk with every hoof near the ground, where a deer can stop and start
const DUTY = 0.64,
  rot = ([x, y], a) => [x * cos(a) - y * sin(a), x * sin(a) + y * cos(a)],
  sub = (a, b) => [a[0] - b[0], a[1] - b[1]],
  plus = (a, b) => [a[0] + b[0], a[1] + b[1]],
  ang = (a, b) => atan2(b[1] - a[1], b[0] - a[0]),
  rad = PI / 180;
const keys = (k, t) => {
  t = ((t % 1) + 1) % 1;
  let o = 0,
    wt = 0;
  for (let q = -3; q <= 3; q++) {
    const w = exp((-q * q) / 4),
      u = (((t + q * 0.014) % 1) + 1) % 1;
    let i = 0;
    while (i < k.length - 1 && k[i + 1][0] <= u) i++;
    const [a, va] = k[i],
      [b, vb] = k[i + 1] || [1 + k[0][0], k[0][1]];
    o += w * mix(va, vb, ss(0, 1, (u - a) / (b - a)));
    wt += w;
  }
  return o / wt;
};
const D0 = DUTY,
  sw = (s) => D0 + s * (1 - D0);
const HOOF = {
  F: [
    [0, 4],
    [0.05, 0],
    [D0 * 0.78, 0],
    [D0, -42],
    [sw(0.35), -82],
    [sw(0.85), 6],
  ],
  H: [
    [0, 3],
    [0.05, 0],
    [D0 * 0.74, 0],
    [D0, -46],
    [sw(0.35), -70],
    [sw(0.85), 5],
  ],
};
const CAN = {
  F: [
    [0, 17],
    [D0 * 0.5, 0],
    [D0 * 0.85, -17],
    [D0, -34],
    [sw(0.36), -84],
    [sw(0.72), -14],
    [sw(0.93), 18],
  ],
  H: [
    [0, 14],
    [D0 * 0.5, -4],
    [D0 * 0.85, -22],
    [D0, -40],
    [sw(0.34), -62],
    [sw(0.75), -4],
    [sw(0.94), 15],
  ],
};
function pose(clip, t) {
  // clip 3 grazes on halted walking legs: body and legs held at HALT, neck and head as in browse
  const M = [],
    halt = clip === 3,
    w = clip === 0 || halt,
    gait = clip === 0,
    u = halt ? HALT : t,
    c2 = (o) => cos(4 * PI * (u + o)),
    c1 = (o) => cos(2 * PI * (u + o));
  if (halt) clip = 2;
  const T = (rest, now, a, z = 0) => ({ rest, now, a, z }),
    ap = (m, p) => plus(rot(sub(p, m.rest), m.a), m.now);
  const br = sin(2 * PI * t) * 0.0025,
    pc = w ? 1.1 * rad * c2(0.08) : clip === 2 ? -1.5 * rad : 0,
    body = T([0, 0.75], [0, 0.75 + (w ? -0.016 + 0.009 * c2(0.05) : br * 0.5)], pc, w ? 0.008 * c1(0.1) : 0);
  M[B.chest] = body;
  M[B.pelvis] = T([-0.1, 0.8], ap(body, [-0.1, 0.8]), pc + (w ? 1.2 * rad * c2(0.3) : 0), body.z);
  const nk = gait
      ? [2, 2, 1].map((a, i) => a + (3.1 - i * 0.7) * c2(0.19 + i * 0.025))
      : clip === 1
        ? [0, 0, 0].map((a, i) => a + 1.2 * sin(2 * PI * t + i))
        : [-46, -33, -20].map((a, i) => a + 2.4 * sin(2 * PI * t * 2 + i)),
    hdA = gait ? -3 - 4.4 * c2(0.23) : clip === 1 ? 2 * sin(2 * PI * t) : 62 + 4 * sin(2 * PI * t * 3);
  let par = body,
    a = pc;
  ["neck1", "neck2", "neck3"].forEach((n, i) => {
    a += nk[i] * rad;
    par = M[B[n]] = T(J[n], ap(par, J[n]), a, body.z);
  });
  const hd = (M[B.head] = T(J.head, ap(par, J.head), a + hdA * rad, body.z));
  const flick = (o) => {
    const u = (((t + o) % 1) + 1) % 1;
    return u < 0.12 ? sin((u / 0.12) * PI) : 0;
  };
  M[B.earL] = T(J.ear, ap(hd, J.ear), hd.a + 0.05 + (gait ? 5 * c2(0.4) : 24 * flick(0.2)) * rad, body.z);
  M[B.earR] = T(J.ear, ap(hd, J.ear), hd.a - 0.06 + (gait ? 5 * c2(0.46) : 24 * flick(0.63)) * rad, body.z);
  const pv = M[B.pelvis];
  M[B.tail] = T(J.tail, ap(pv, J.tail), pv.a + (w ? 4 * c2(0.2) : 9 * flick(0.4)) * rad, body.z + (w ? 0.006 * c1(0.3) : 0));
  LEGS.forEach(([n], i) => {
    const fr = n[0] === "F",
      R = fr ? J.F : J.H,
      up = fr ? body : pv,
      off = { HL: 0, FL: 0.22, HR: 0.5, FR: 0.72 }[n],
      ph = (((u - off) % 1) + 1) % 1,
      A = (STRIDE * DUTY) / 2;
    let toe = [...R[4]],
      hoof = 0,
      can = 0,
      dx = 0;
    if (w) {
      if (ph < DUTY) dx = A * (1 - (2 * ph) / DUTY);
      else {
        const s = (ph - DUTY) / (1 - DUTY);
        dx = -A + 2 * A * mix(s, ss(0, 1, s), 0.75);
        toe[1] = (fr ? 0.105 : 0.085) * Math.pow(sin(PI * Math.pow(s, 0.85)), 1.25);
      }
      toe[0] += dx + (fr ? -0.01 : 0.015);
      hoof = keys(fr ? HOOF.F : HOOF.H, ph) * rad;
      can = keys(fr ? CAN.F : CAN.H, ph) * rad;
    } else {
      const st = { FL: 0.035, FR: -0.05, HL: -0.05, HR: 0.045 }[n];
      toe[0] += st;
      can = st * (fr ? 0.9 : 1.3);
    }
    const fet = plus(toe, rot(sub(R[3], R[4]), hoof)),
      top = plus(ap(up, R[0]), [fr ? dx * 0.32 : dx * 0.07, 0]),
      l1 = hypot(...sub(R[1], R[0])),
      l2 = hypot(...sub(R[2], R[1]));
    let kn = plus(fet, rot(sub(R[2], R[3]), can));
    let v = sub(kn, top),
      d = hypot(...v);
    const mx = (l1 + l2) * 0.9985;
    if (d > mx) {
      kn = plus(top, [(v[0] * mx) / d, (v[1] * mx) / d]);
      d = mx;
    }
    const q = Math.acos(cl((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)),
      th = ang(top, kn) + (fr ? -q : q),
      mid = plus(top, [l1 * cos(th), l1 * sin(th)]);
    const b = B[n + "1"],
      ft = plus(kn, rot(sub(R[3], R[2]), ang(kn, fet) - ang(R[2], R[3])));
    M[b] = T(R[0], top, th - ang(R[0], R[1]), body.z);
    M[b + 1] = T(R[1], mid, ang(mid, kn) - ang(R[1], R[2]), body.z * 0.6);
    M[b + 2] = T(R[2], kn, ang(kn, fet) - ang(R[2], R[3]), body.z * 0.2);
    M[b + 3] = T(R[3], ft, hoof, 0);
  });
  return M;
}
export function motion() {
  const W = BONES.length * 2,
    D = new Float32Array(W * FR * 4 * 4);
  for (let c = 0; c < 4; c++)
    for (let f = 0; f < FR; f++)
      pose(c, f / FR).forEach((m, b) => {
        const C_ = cos(m.a),
          S_ = sin(m.a),
          o = ((c * FR + f) * W + b * 2) * 4;
        D.set([C_, S_, m.now[0] - C_ * m.rest[0] + S_ * m.rest[1], m.now[1] - S_ * m.rest[0] - C_ * m.rest[1], m.z, 0, 0, 0], o);
      });
  const t = new THREE.DataTexture(D, W, FR * 4, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  // where each hoof is through the walk, for its shade on the ground
  t.hooves = Array.from({ length: FR }, (_, f) => {
    const m = pose(0, f / FR);
    return LEGS.map(([n, s]) => {
      const q = m[B[n + "4"]],
        r = n[0] === "F" ? J.F[4] : J.H[4],
        v = plus(rot(sub(r, q.rest), q.a), q.now);
      return [v[0], v[1], s * 0.077];
    });
  });
  return t;
}

// ---- shading. Instances carry anim = (phase, clip A, clip B, blend) and tint = (light, warmth, unused)
export const SKIN =
  "attribute float fur,kind;attribute vec4 bi,bw,anim;attribute vec3 tint;uniform sampler2D rig;\n" +
  "void bone(float row,int b,float w,inout vec4 m,inout float z){ivec2 t=ivec2(b*2,int(row));m+=texelFetch(rig,t,0)*w;z+=texelFetch(rig,t+ivec2(1,0),0).x*w;}\n" +
  "void clipAt(float c,float ph,float w,inout vec4 m,inout float z){float f=fract(ph)*48.,a=floor(f),k=f-a;\nfor(int i=0;i<4;i++){float q=bw[i]*w;if(q<.004)continue;int b=int(bi[i]+.5);bone(c*48.+a,b,q*(1.-k),m,z);bone(c*48.+mod(a+1.,48.),b,q*k,m,z);}\n}\n" +
  "void rigAt(out vec4 m,out float z){m=vec4(0.);z=0.;clipAt(anim.y,anim.x,1.-anim.w,m,z);if(anim.w>.004)clipAt(anim.z,anim.x,anim.w,m,z);}\n";
// Hair and coat come from one photograph of a doe: a repeating patch of hair, and its whole side in the model's own coordinates.
const HAIR =
  "uniform sampler2D hairM,coatM;varying vec3 vH;float st1(vec2 p,vec2 f,float k){return texture2D(hairM,vec2(dot(p,f)*k*.17,dot(p,vec2(-f.y,f.x))*k)).r;}float strand(vec3 p,vec3 n,float k){vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;float l=1.-smoothstep(.46,.60,p.y),nk=smoothstep(.26,.40,p.x)*smoothstep(.70,.80,p.y),hd=smoothstep(.56,.62,p.x)*smoothstep(.93,.98,p.y);\nfloat s=mix(st1(p.xy,vec2(-.86,-.51),k),st1(p.xy,vec2(-.12,-.99),k),l);if(nk>.0)s=mix(s,st1(p.xy,vec2(-.62,-.78),k),nk);if(hd>.0)s=mix(s,st1(p.xy,vec2(-.90,.43),k),hd);\nreturn s*w.z+st1(p.xz,vec2(1.,0.),k)*w.y+st1(p.zy,vec2(0.,1.),k)*w.x;}float hr(vec3 p,vec3 n,float k){vec3 w=pow(abs(n),vec3(3.));w/=w.x+w.y+w.z;float l=(1.-smoothstep(.44,.58,p.y)),h=smoothstep(.30,.42,p.x)*smoothstep(.70,.80,p.y)*(1.-smoothstep(.55,.62,p.x));p*=k;" +
  "float s=texture2D(hairM,p.xy).r,v=texture2D(hairM,p.yx).r,d=texture2D(hairM,vec2(p.x*.62+p.y*.78,p.y*.62-p.x*.78)).r;s=mix(mix(s,d,h),v,l);return s*w.z+texture2D(hairM,p.xz).r*w.y+texture2D(hairM,p.yz).r*w.x;}\n";
// lids, tear line, nostrils and mouth, painted per pixel where the mesh is too coarse
const FACE =
  `if(vR.x>.6&&vK<1.5){vec3 q=vec3(vR.xy,abs(vR.z));vec2 e=q.xy-vec2(${EYE.x},${EYE.y});e.y+=.18*e.x;float er=length(e/vec2(.0186,e.y>0.?.0132:.0112));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.013,.011),1.-smoothstep(.93,1.10,er));` +
  "vec2 n=vec2(q.x-.801+(q.y-1.004)*.2,q.y-1.004);float ns=length(vec2(n.x/.0075,(n.y-n.x*.5)/.0052))+abs(q.z-.0125)*42.;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.004),(1.-smoothstep(.75,1.15,ns)));}";
export function deerMaterial(rig, tex, { rim = "#ffc48a" } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  const u = {
    rig: { value: rig },
    hairM: { value: tex.hair },
    coatM: { value: tex.coat },
    rimC: { value: new THREE.Color(rim) },
    rimK: { value: 0.9 },
  };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader =
      SKIN +
      "attribute float ao;varying vec3 vR,vT,vN0,vH;varying float vF,vK,vA;\n" +
      s.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          "vec4 rm;float rz;rigAt(rm,rz);vec2 cs=rm.xy/max(length(rm.xy),1e-4);vec3 objectNormal=vec3(cs.x*normal.x-cs.y*normal.y,cs.y*normal.x+cs.x*normal.y,normal.z);\n",
        )
        .replace(
          "#include <begin_vertex>",
          "vec3 q0=position;" +
            "vec3 transformed=vec3(rm.x*q0.x-rm.y*q0.y+rm.z,rm.y*q0.x+rm.x*q0.y+rm.w,q0.z+rz);{vec3 f=mix(vec3(-.86,-.50,0.),vec3(-.12,-1.,0.),(1.-smoothstep(.46,.60,position.y)));f=mix(f,vec3(-.62,-.78,0.),smoothstep(.26,.40,position.x)*smoothstep(.70,.80,position.y));f=mix(f,vec3(-.95,.45,0.),smoothstep(.56,.62,position.x)*smoothstep(.93,.98,position.y));f-=normal*dot(f,normal);if(kind>1.5)f=vec3(0.,0.,sign(position.z));vH=mat3(modelViewMatrix)*mat3(instanceMatrix)*vec3(rm.x*f.x-rm.y*f.y,rm.y*f.x+rm.x*f.y,f.z);}vR=position;vN0=normal;vT=tint;vF=fur;vK=kind;vA=ao;\n",
        );
    s.fragmentShader =
      "varying vec3 vR,vT,vN0;varying float vF,vK,vA;uniform vec3 rimC;uniform float rimK;\n" +
      HAIR +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\nfloat fz=vF>.0015?1.:0.;vec3 n0=normalize(vN0);" +
            "float h1=mix(hr(vR,n0,4.5),strand(vR,n0,16.),.65),h2=mix(hr(vR+.37,n0,11.),strand(vR+.37,n0,34.),.75);" +
            "float side=smoothstep(.42,.74,abs(n0.z))*(1.-smoothstep(.875,.925,vR.y))*step(0.,n0.z*vR.z+.002),reg=(1.-smoothstep(.215,.350,vR.x+smoothstep(.62,.9,vR.y)*.02))*smoothstep(.38,.48,vR.y)*smoothstep(-.545,-.50,vR.x)*fz;" +
            "vec2 cu=vec2((vR.x+.6)/1.024,1.-(1.-vR.y)/.768);vec3 ph=mix(texture2D(coatM,cu).rgb,textureLod(coatM,cu,5.).rgb,.5+.2*smoothstep(-.22,-.12,vR.x)*(1.-smoothstep(.16,.24,vR.x)));float pw=side*reg;" +
            "vec3 own=diffuseColor.rgb*mix(1.,(.62+.76*h1)*(.72+.56*h2),fz)*vA;diffuseColor.rgb=mix(own,ph*vec3(1.16,1.06,1.)*mix(1.,vA,.8)*(.70+.60*h2),pw);" +
            "diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))),diffuseColor.rgb,.95)*mix(1.,.72,fz);" +
            FACE +
            "diffuseColor.rgb*=vT.x*mix(vec3(1.),vec3(1.05,1.,.94),vT.y);\n",
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nif(vK>1.5)roughnessFactor=.12;else if(vK>.5)roughnessFactor=.42;\n",
        )
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\n{float hh_=mix(h1,h2,.5)*.0006*fz;vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,normal),r2=cross(normal,sx);float dt=dot(sx,r1);vec3 gr=sign(dt)*(dFdx(hh_)*r1+dFdy(hh_)*r2);if(abs(dt)>1e-14)normal=normalize(abs(dt)*normal-clamp(gr,-.6*abs(dt),.6*abs(dt)));}\n",
        )
        .replace(
          "#include <lights_fragment_end>",
          "#include <lights_fragment_end>\n{float up=(vec4(normal,0.)*viewMatrix).y,deep=mix(1.,mix(.5,1.,smoothstep(-.75,.45,up)),step(vK,1.5));vec3 amb=reflectedLight.indirectDiffuse;reflectedLight.indirectDiffuse=mix(vec3(dot(amb,vec3(.3,.59,.11))),amb,.6)*deep;reflectedLight.directDiffuse*=mix(.72,1.,deep);}\n",
        )
        .replace(
          "#include <opaque_fragment>",
          "float fr=pow(max(0.,1.-abs(dot(normalize(vViewPosition),normal))),2.6);\n#if NUM_DIR_LIGHTS>0\n{vec3 T=normalize(vH+normal*(h2-.5)*.5),Lh=normalize(directionalLights[0].direction+normalize(vViewPosition));float th=dot(T,Lh),sn=sqrt(max(0.,1.-th*th)),wr=smoothstep(-.15,.45,dot(normal,directionalLights[0].direction));float sh=clamp(dot(reflectedLight.directDiffuse,vec3(.33))/(dot(diffuseColor.rgb,vec3(.33))+.02)*.6,0.,1.);outgoingLight+=directionalLights[0].color*fz*wr*sh*(pow(sn,60.)*.018+pow(sn,14.)*.085*diffuseColor.rgb*2.)*(.4+1.2*h2);}\n#endif\noutgoingLight+=rimC*fr*rimK*fz*(.25+.75*smoothstep(-.3,.7,(vec4(normal,0.)*viewMatrix).y))*(.5+h1)*(diffuseColor.rgb*1.3+.03);\nif(vK>1.5){vec3 vd=normalize(vViewPosition),rf=reflect(-vd,normal),up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;float sk=smoothstep(-.05,.75,dot(rf,up));outgoingLight+=(vec3(.30,.33,.42)*sk*(.05+.35*pow(1.-max(dot(vd,normal),0.),3.))+vec3(1.,.95,.86)*(.3*smoothstep(.96,.992,dot(normal,normalize(vd*.45+normalize(vH)*.8+up*.34)))+.05*smoothstep(.80,1.,dot(normal,normalize(vd*.4+normalize(vH)*.8-up*.40)))));}\n#include <opaque_fragment>",
        );
  };
  m.customProgramCacheKey = () => "deer";
  return m;
}

// ---- the body and its hairs, made in a worker
export async function grow(tex, { cell = 0.011, count = 150000 } = {}) {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 192;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  cx.drawImage(tex.coat.image, 0, 0, 256, 192);
  // soften the smudges of light in the photo, keep its colours
  cx.globalAlpha = 0.65;
  cx.drawImage(tex.coat.image, 0, 0, 24, 18);
  cx.drawImage(cv, 0, 0, 24, 18, 0, 0, 256, 192);
  cx.globalAlpha = 1;
  const job = { cell, count, photo: cx.getImageData(0, 0, 256, 192).data };
  let work = null;
  const { index, skin, hair } = await new Promise((done, fail) => {
    work = new Worker(new URL("./body.js", import.meta.url), { type: "module" });
    work.onmessage = (e) => done(e.data);
    work.onerror = fail;
    work.postMessage(job);
  }).catch(() => make(job));
  work?.terminate();
  const shape = new THREE.BufferGeometry();
  for (const [name, a, n] of skin) shape.setAttribute(name, new THREE.BufferAttribute(a, n));
  shape.setIndex(new THREE.BufferAttribute(index, 1));
  return { shape, hair };
}

// ---- fur: one instance per hair. The hair rides the same bones as the skin.
// from is another fur mesh: the new one has its own pose but reads the same hair buffers
export function furMesh({ root, tip, nrm, data, size, bi, bw }, rig, from) {
  const count = root.length / 3;
  const g = new THREE.InstancedBufferGeometry(),
    add = (n, a, w, norm = false) =>
      g.setAttribute(n, from ? from.geometry.attributes[n] : new THREE.InstancedBufferAttribute(a, w, norm));
  // x is the side of the blade, y runs from root to tip
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 0.4, 0, 1, 0.4, 0, -1, 0.75, 0, 1, 0.75, 0, 0, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  add("hr", root, 3);
  add("ht", tip, 3);
  add("hn", nrm, 3);
  add("hc", data, 4, true);
  add("hs", size, 2);
  add("hb", bi, 4);
  add("hw", bw, 4, true);
  g.instanceCount = count;

  const nb = BONES.length,
    U = {
      pal: { value: Array.from({ length: nb }, () => new THREE.Vector4()) },
      pz: { value: new Float32Array(nb) },
      wide: { value: 1 },
      px: { value: 1 / 900 },
      calm: { value: 1 },
    };
  const mat = new THREE.ShaderMaterial({
    lights: true,
    fog: true,
    clipping: true,
    uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]), U),
    vertexShader: `
      attribute vec3 hr, ht, hn; attribute vec4 hc, hb, hw; attribute vec2 hs;
      uniform vec4 pal[${nb}]; uniform float pz[${nb}]; uniform float wide, px, calm;
      varying vec3 vCol, vSun;
      struct Hemi { vec3 direction, skyColor, groundColor; };
      struct Sun { vec3 direction, color; };
      #if NUM_HEMI_LIGHTS > 0
        uniform Hemi hemisphereLights[NUM_HEMI_LIGHTS];
      #endif
      #if NUM_DIR_LIGHTS > 0
        uniform Sun directionalLights[NUM_DIR_LIGHTS];
      #endif
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
        varying vec3 vShade;
      #endif
      #include <fog_pars_vertex>
      #include <clipping_planes_pars_vertex>
      void main() {
        vec4 rm = vec4(0.); float rz = 0.;
        for (int i = 0; i < 4; i++) { int b = int(hb[i] + .5); rm += pal[b] * hw[i]; rz += pz[b] * hw[i]; }
        vec2 cs = rm.xy / max(length(rm.xy), 1e-4);
        mat3 mv = mat3(modelViewMatrix);
        vec3 N = normalize(mv * vec3(cs.x * hn.x - cs.y * hn.y, cs.y * hn.x + cs.x * hn.y, hn.z));
        float s = position.y, bow = hs.y * .16;
        vec3 p = hr + ht * s + hn * (bow * s * (1. - s)), t = ht + hn * (bow * (1. - 2. * s));
        vec4 at = vec4(rm.x * p.x - rm.y * p.y + rm.z, rm.y * p.x + rm.x * p.y + rm.w, p.z + rz, 1.);
        vec4 mvPosition = modelViewMatrix * at;
        vec3 V = normalize(-mvPosition.xyz), T = normalize(mv * vec3(cs.x * t.x - cs.y * t.y, cs.y * t.x + cs.x * t.y, t.z));
        if (dot(N, normalize(-(modelViewMatrix * vec4(rm.x * hr.x - rm.y * hr.y + rm.z, rm.y * hr.x + rm.x * hr.y + rm.w, hr.z + rz, 1.)).xyz)) < -.35) { gl_Position = vec4(2., 2., 2., 1.); return; } // hidden behind the body
        vec3 side = normalize(cross(T, V) + 1e-5);
        float w = max(hs.x * wide, -mvPosition.z * px * .85) * (s < .5 ? 1. : 1. - 1.1 * (s - .5));
        mvPosition.xyz += side * (position.x * w * .5);
        gl_Position = projectionMatrix * mvPosition;

        vec3 base = hc.rgb * hc.rgb;
        float tone = hc.a + .5, ring = calm * smoothstep(.011, .022, hs.y) * (1. - smoothstep(.26, .52, dot(base, vec3(.3, .59, .11))));
        base *= tone * mix(.50, 1.12, smoothstep(0., .7, s)) * (1. + ring * (s > .7 && s < .8 ? .16 : s > .9 ? -.4 : 0.));
        // the sun is behind the camera, so the shape shows by its darker underside
        float deep = mix(.5, 1., smoothstep(-.75, .45, (vec4(N, 0.) * viewMatrix).y));
        vec3 col = vec3(0.); vSun = vec3(0.);
        #if NUM_HEMI_LIGHTS > 0
          col += base * mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, .5 + .5 * dot(N, hemisphereLights[0].direction)) * .34;
          col = mix(vec3(dot(col, vec3(.3, .59, .11))), col, .6) * deep;
        #endif
        #if NUM_DIR_LIGHTS > 0
          vec3 L = directionalLights[0].direction, S = directionalLights[0].color, H = normalize(L + V);
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
            vec3 wn = N * mat3(viewMatrix);
            vec4 sc = directionalShadowMatrix[0] * (modelMatrix * at + vec4(wn * .012, 0.));
            vShade = sc.xyz / sc.w - vec3(0., 0., .0006);
          #endif
          float nl = max(0., (dot(N, L) + .18) / 1.18), th = dot(normalize(T + N * (hc.a - .5) * .3), H), sn = sqrt(max(0., 1. - th * th));
          float edge = pow(1. - abs(dot(N, V)), 2.);
          vSun = S * (base * nl * .3183 + (pow(sn, 60.) * .012 + pow(sn, 14.) * .10 * base) * nl * s + base * s * edge * (.06 + .55 * pow(max(0., dot(-L, V)), 3.))) * mix(.72, 1., deep);
        #endif
        vCol = col;
        #include <clipping_planes_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vCol, vSun;
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
        varying vec3 vShade;
      #endif
      #include <common>
      #include <fog_pars_fragment>
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        float lit = 1.;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          lit = texture(directionalShadowMap[0], vShade);
        #endif
        gl_FragColor = vec4(vCol + vSun * lit, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.side = THREE.DoubleSide;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.receiveShadow = true;
  m.renderOrder = -1; // before the skin, which then only fills the gaps
  const src = rig.image.data,
    W = rig.image.width * 4;
  // pose the hair like the skin: phase, clip a, clip b and their mix. pixels is how tall one metre is on screen,
  // view is the width of one pixel at one metre. most caps the share of hairs, and scale is the size of the deer
  m.pose = (ph, a, b, w, pixels = 900, view = 1 / 900, most = 1, scale = 1) => {
    const f = (((ph % 1) + 1) % 1) * FR,
      i = floor(f) % FR,
      k = f - floor(f),
      j = (i + 1) % FR;
    for (let q = 0; q < nb; q++) {
      const v = [0, 0, 0, 0, 0].map((_, e) => {
        const get = (c) => mix(src[(c * FR + i) * W + q * 8 + e], src[(c * FR + j) * W + q * 8 + e], k);
        return mix(get(a), get(b), w);
      });
      U.pal.value[q].set(v[0], v[1], v[2], v[3]);
      U.pz.value[q] = v[4];
    }
    // far away, fewer and wider hairs cover the same skin
    const part = Math.min(cl(pixels / 620, 0.12, 1), most);
    g.instanceCount = floor(count * part);
    U.wide.value = scale / sqrt(part);
    U.px.value = view;
    U.calm.value = mix(0.35, 1, ss(250, 1100, pixels));
  };
  return m;
}
export async function coatTextures(load, hair, coat) {
  const [h, c] = await Promise.all([load(hair), load(coat)]);
  h.wrapS = h.wrapT = THREE.RepeatWrapping;
  c.colorSpace = THREE.SRGBColorSpace;
  h.anisotropy = c.anisotropy = 8;
  return { hair: h, coat: c };
}
export function herdMesh(geo, mat, n) {
  const g = geo.clone();
  g.setAttribute("anim", new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
  g.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3));
  const m = new THREE.InstancedMesh(g, mat, n);
  m.frustumCulled = false;
  return m;
}
