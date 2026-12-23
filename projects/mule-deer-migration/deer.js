// A mule deer, built in code after a photo of a doe: coat and fur. body.js makes the body and the hairs, gait.js moves them.
// Metres; x forward, y up, z to the side; hooves at y = 0. Proportions measured from a side-on photograph.
import * as THREE from "three";
import { B, BONES, DEER, J, V, cl, earAxes, make, mix, ss } from "./body.js";
import { ELK } from "./elk.js";
export { BONES, J, V };
const { sqrt, floor } = Math,
  glsl = (v) => `vec3(${[...v].map((q) => q.toFixed(4))})`,
  KIND = { deer: DEER, elk: ELK };

// ---- shading. Each instance reads its own row of the rig, and carries tint = (light, warmth, how far the eyes are shut)
export const SKIN =
  "attribute float fur,kind;attribute vec4 bi,bw,mus;attribute vec3 tint;uniform sampler2D rig;\n" +
  // a working muscle moves the skin over it in the rest pose, before the bones do; mus is the slope of the swelling, and muscle + share
  `vec4 flexAt(){return texelFetch(rig,ivec2(${BONES.length * 3}+int(mus.w),gl_InstanceID),0)*step(1e-6,fract(mus.w));}vec3 flexed(vec3 n){return normalize(n-(mus.xyz-n*dot(mus.xyz,n))*flexAt().w);}\n` +
  "void rigAt(out vec4 a,out vec4 b,out vec4 c){a=b=c=vec4(0.);for(int i=0;i<4;i++){float q=bw[i];if(q<=0.)continue;ivec2 t=ivec2(int(bi[i]+.5)*3,gl_InstanceID);a+=texelFetch(rig,t,0)*q;b+=texelFetch(rig,t+ivec2(1,0),0)*q;c+=texelFetch(rig,t+ivec2(2,0),0)*q;}vec4 f=flexAt();vec3 d=(f.xyz+normal*f.w)*fract(mus.w);a.w+=dot(a.xyz,d);b.w+=dot(b.xyz,d);c.w+=dot(c.xyz,d);}\n" +
  "vec3 rigTurn(vec4 a,vec4 b,vec4 c,vec3 v){return vec3(dot(a.xyz,v),dot(b.xyz,v),dot(c.xyz,v));}\n";
// Hair and coat come from one photograph of a doe: a repeating patch of hair, and its whole side in the model's own coordinates.
const HAIR =
  "uniform sampler2D hairM,coatM;varying vec3 vH;float st1(vec2 p,vec2 f,float k){return texture2D(hairM,vec2(dot(p,f)*k*.17,dot(p,vec2(-f.y,f.x))*k)).r;}float strand(vec3 p,vec3 n,float k){vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;float l=1.-smoothstep(.46,.60,p.y),nk=smoothstep(.26,.40,p.x)*smoothstep(.70,.80,p.y),hd=smoothstep(.565,.62,p.x)*smoothstep(.90,.95,p.y);\nfloat s=mix(st1(p.xy,vec2(-.86,-.51),k),st1(p.xy,vec2(-.12,-.99),k),l);if(nk>.0)s=mix(s,st1(p.xy,vec2(-.62,-.78),k),nk);if(hd>.0)s=mix(s,st1(p.xy,vec2(-.90,.43),k),hd);\nreturn s*w.z+st1(p.xz,vec2(1.,0.),k)*w.y+st1(p.zy,vec2(0.,1.),k)*w.x;}float hr(vec3 p,vec3 n,float k){vec3 w=pow(abs(n),vec3(3.));w/=w.x+w.y+w.z;float l=(1.-smoothstep(.44,.58,p.y)),h=smoothstep(.30,.42,p.x)*smoothstep(.70,.80,p.y)*(1.-smoothstep(.55,.62,p.x));p*=k;" +
  "float s=texture2D(hairM,p.xy).r,v=texture2D(hairM,p.yx).r,d=texture2D(hairM,vec2(p.x*.62+p.y*.78,p.y*.62-p.x*.78)).r;s=mix(mix(s,d,h),v,l);return s*w.z+texture2D(hairM,p.xz).r*w.y+texture2D(hairM,p.yz).r*w.x;}\n";
// lids, nose pad, nostrils and mouth, painted per pixel where the mesh is too coarse
const EYES = ({ EYE }) => `vec2 eyeAt(vec3 q){q-=vec3(${EYE.x},${EYE.y},${EYE.z});vec2 e=vec2(q.x*${EYE.c.toFixed(4)}-q.z*${EYE.s.toFixed(4)},q.y);e.y+=.18*e.x;return e${EYE.k === 1 ? "" : `/${EYE.k}`};}\n`;
const FACE =
  `if(vR.x>.6&&vK<1.5&&vK>-.5){vec3 q=vec3(vR.xy,abs(vR.z));vec2 e=eyeAt(q);float er=length(e/vec2(.0205,e.y>0.?.0158:.0128));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.013,.011),1.-smoothstep(.93,1.10,er));fz*=smoothstep(.93,1.10,er);` +
  "float a=(q.x-.8)*.864-(q.y-1.)*.503,u=(q.x-.8)*.503+(q.y-1.)*.864,w=u>0.?.0192-.5*max(0.,u-.009):mix(.0192,.0042,1.-smoothstep(-.015,0.,u));" +
  "pad=smoothstep(-.0012,.0012,w-q.z)*smoothstep(-.0015,.0015,a-mix(.006,-.004,smoothstep(-.006,.016,u)))*smoothstep(-.022,-.018,u);" +
  "vec2 n=vec2(q.z-.0135+(u-.001)*.3,u-.0005-45.*(q.z-.0135)*(q.z-.0135));float hole=(1.-smoothstep(.7,1.2,length(n/vec2(.0052,.0032))))*smoothstep(-.004,.002,a);" +
  "float lip=min(1.,.35+.0012/lw)*(1.-smoothstep(.0006,.0016+lw,abs(q.y-.9835+(q.x-.79)*.42)))*smoothstep(.728,.745,q.x);" +
  "diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.027,.0255,.025)*(.75+.5*h2)*(1.-.5*(1.-smoothstep(.0004,.0012,q.z))),pad);diffuseColor.rgb*=1.-.8*lip*(1.-pad);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.002),hole);}" +
  // a brown iris with a level pupil
  `if(vK>1.5){vec2 e=eyeAt(vec3(vR.xy,abs(vR.z)));diffuseColor.rgb=mix(vec3(.026,.013,.007),vec3(.004,.004,.006),max(1.-smoothstep(.8,1.2,length(e/vec2(.0085,.0042))),smoothstep(.0105,.0135,length(e))));float edge=e.y-mix(.0145,-.0092,vT.z)-40.*e.x*e.x*(1.-2.*vT.z);lidK=vT.z>.01?smoothstep(-.0007,.0007,edge):0.;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.068,.054)*(.7+.6*h2)*smoothstep(-.001,.0035,edge),lidK);}`;
// the thin ear lets sunlight through, darker along its veins. sun(z) is the shadow map read z nearer the sun
const EAR = ({ EARS }, ear = earAxes(1, EARS)) =>
  `if(vK<-.5){vec3 e=vec3(vR.xy,abs(vR.z))-${glsl(ear.base)};float u=dot(e,${glsl(ear.ax)})/${EARS.long},t=dot(e,${glsl(ear.sd)})/${`${EARS.wide}`.slice(1)}/(.3+.9*u),v=t*1.7+.14*sin(u*10.+t*5.),l=1.-smoothstep(.02,.09,abs(fract(v)-.5)),fine=1.-smoothstep(.03,.12,abs(fract(v*2.6+u*3.)-.5));` +
  "float through=max(0.,-dot(normal,directionalLights[0].direction)),lit=1.;\n#if defined(USE_SHADOWMAP)&&NUM_DIR_LIGHT_SHADOWS>0\nlit=texture(directionalShadowMap[0],vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w-vec3(0.,0.,.0008));\n#endif\n" +
  "outgoingLight+=directionalLights[0].color*vec3(.030,.031,.034)*through*lit*mix(.55,1.1,smoothstep(0.,.7,u))*(1.-.5*l*(1.-.6*u))*(1.-.22*fine);}";
export function deerMaterial(rig, tex, { rim = "#ffc48a", kind = "deer" } = {}) {
  const own = KIND[kind],
    // a longer muzzle carries the painted nose and mouth with it
    face = own.long ? FACE.replace("vec2 e=", `q.xy-=vec2(.864,-.503)*${own.long}*smoothstep(.66,.76,q.x);vec2 e=`).replace("float a=", `q.z*=${own.slim};float a=`) : FACE;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  const u = {
    rig: { value: rig.map },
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
          "vec4 r0,r1,r2;rigAt(r0,r1,r2);vec3 objectNormal=normalize(rigTurn(r0,r1,r2,flexed(normal)));\n",
        )
        .replace(
          "#include <begin_vertex>",
          "vec3 transformed=vec3(dot(r0,vec4(position,1.)),dot(r1,vec4(position,1.)),dot(r2,vec4(position,1.)));{vec3 f=mix(vec3(-.86,-.50,0.),vec3(-.12,-1.,0.),(1.-smoothstep(.46,.60,position.y)));f=mix(f,vec3(-.62,-.78,0.),smoothstep(.26,.40,position.x)*smoothstep(.70,.80,position.y));f=mix(f,vec3(-.95,.45,0.),smoothstep(.565,.62,position.x)*smoothstep(.90,.95,position.y));f-=normal*dot(f,normal);if(kind>1.5)f=vec3(0.,0.,sign(position.z));vH=mat3(modelViewMatrix)*mat3(instanceMatrix)*rigTurn(r0,r1,r2,f);}vR=position;vN0=normal;vT=tint;vF=fur;vK=kind;vA=ao;\n",
        );
    s.fragmentShader =
      "varying vec3 vR,vT,vN0;varying float vF,vK,vA;uniform vec3 rimC;uniform float rimK;\n" +
      HAIR +
      EYES(own) +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\nfloat pad=0.,lidK=0.,lw=fwidth(vR.y),fz=vF>.0015?1.:0.;vec3 n0=normalize(vN0);" +
            "float h1=mix(hr(vR,n0,4.5),strand(vR,n0,16.),.65),h2=mix(hr(vR+.37,n0,11.),strand(vR+.37,n0,34.),.75);" +
            "float side=" + own.PHOTO.toFixed(1) + "*smoothstep(.3,.8,abs(n0.z))*(1.-smoothstep(.84,.925,vR.y))*step(0.,n0.z*vR.z+.002),reg=(1.-smoothstep(.15,.35,vR.x))*smoothstep(.38,.48,vR.y)*smoothstep(-.53,-.40,vR.x)*fz;" +
            "vec2 cu=vec2((vR.x+.6)/1.024,1.-(1.-vR.y)/.768);vec3 ph=mix(texture2D(coatM,cu).rgb,textureLod(coatM,cu,5.).rgb,.5+.2*smoothstep(-.22,-.12,vR.x)*(1.-smoothstep(.16,.24,vR.x)));float pw=side*reg;ph=mix(dot(ph,vec3(.3,.59,.11))*vec3(1.07,.99,.96),ph,.3);" +
            "vec3 own=diffuseColor.rgb*mix(1.,(.76+.48*h1)*(.82+.36*h2),fz)*vA;diffuseColor.rgb=mix(own,ph*1.08*mix(1.,vA,.8)*(.80+.40*h2),pw);" +
            "diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))),diffuseColor.rgb,.95)*mix(1.,.82,fz);" +
            face +
            "diffuseColor.rgb*=vT.x*mix(vec3(1.),vec3(1.05,1.,.94),vT.y);\n",
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nif(vK>1.5)roughnessFactor=mix(.10,.9,lidK);roughnessFactor=mix(roughnessFactor,.46,pad);\n",
        )
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\n{float hh_=mix(h1,h2,.5)*.0006*fz+texture2D(hairM,vR.zy*37.).r*texture2D(hairM,vR.yz*31.+.3).r*.0006*pad;vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,normal),r2=cross(normal,sx);float dt=dot(sx,r1);vec3 gr=sign(dt)*(dFdx(hh_)*r1+dFdy(hh_)*r2);if(abs(dt)>1e-14)normal=normalize(abs(dt)*normal-clamp(gr,-.6*abs(dt),.6*abs(dt)));}\n",
        )
        .replace(
          "#include <lights_fragment_end>",
          "#include <lights_fragment_end>\n{float up=(vec4(normal,0.)*viewMatrix).y,deep=mix(1.,mix(.5,1.,smoothstep(-.75,.45,up)),step(vK,1.5));vec3 amb=reflectedLight.indirectDiffuse/max(diffuseColor.rgb,vec3(.001));reflectedLight.indirectDiffuse=mix(vec3(dot(amb,vec3(.3,.59,.11))),amb,.4)*vec3(1.05,1.,.85)*deep*diffuseColor.rgb;if(vK<.5){vec3 sheen=reflectedLight.indirectSpecular;reflectedLight.indirectSpecular=dot(sheen,vec3(.3,.59,.11))*vec3(.55,.5,.44)*deep;}reflectedLight.directDiffuse*=mix(.72,1.,deep);float hit=dot(reflectedLight.directDiffuse,vec3(.33))/(dot(diffuseColor.rgb,vec3(.33))+.01);reflectedLight.indirectDiffuse*=mix(3.2,1.,smoothstep(0.,.4,hit));}\n",
        )
        .replace(
          "#include <opaque_fragment>",
          "fz*=1.-pad;float fr=pow(max(0.,1.-abs(dot(normalize(vViewPosition),normal))),2.6);\n#if NUM_DIR_LIGHTS>0\n{vec3 T=normalize(vH+normal*(h2-.5)*.5),Lh=normalize(directionalLights[0].direction+normalize(vViewPosition));float th=dot(T,Lh),sn=sqrt(max(0.,1.-th*th)),wr=smoothstep(-.15,.45,dot(normal,directionalLights[0].direction));float sh=clamp(dot(reflectedLight.directDiffuse,vec3(.33))/(dot(diffuseColor.rgb,vec3(.33))+.02)*.6,0.,1.);outgoingLight+=directionalLights[0].color*fz*wr*sh*(pow(sn,60.)*.018+pow(sn,14.)*.085*diffuseColor.rgb*2.)*(.4+1.2*h2);}\n" + EAR(own) + "\n#endif\noutgoingLight+=rimC*fr*rimK*fz*(.25+.75*smoothstep(-.3,.7,(vec4(normal,0.)*viewMatrix).y))*(.5+h1)*(diffuseColor.rgb*1.3+.03);\nif(vK>1.5){vec3 vd=normalize(vViewPosition),rf=reflect(-vd,normal),up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;float sk=smoothstep(-.05,.75,dot(rf,up));outgoingLight+=(1.-lidK)*(vec3(.30,.33,.42)*sk*(.05+.35*pow(1.-max(dot(vd,normal),0.),3.))+vec3(1.,.95,.86)*(.2*smoothstep(.978,.998,dot(normal,normalize(vd*.45+normalize(vH)*.8+up*.34)))+.05*smoothstep(.80,1.,dot(normal,normalize(vd*.4+normalize(vH)*.8-up*.40)))));}\n#include <opaque_fragment>",
        );
  };
  m.customProgramCacheKey = () => kind;
  return m;
}

// ---- the body and its hairs, made in a worker
export async function grow(tex, { cell = 0.011, count = 150000, kind = "deer" } = {}) {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 192;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  cx.drawImage(tex.coat.image, 0, 0, 256, 192);
  // soften the smudges of light in the photo, keep its colors
  cx.globalAlpha = 0.65;
  cx.drawImage(tex.coat.image, 0, 0, 24, 18);
  cx.drawImage(cv, 0, 0, 24, 18, 0, 0, 256, 192);
  cx.globalAlpha = 1;
  const job = { cell, count, photo: cx.getImageData(0, 0, 256, 192).data };
  let work = null;
  const { index, skin, hair } = await new Promise((done, fail) => {
    work = new Worker(new URL(kind === "elk" ? "./elk.js" : "./body.js", import.meta.url), { type: "module" });
    work.onmessage = (e) => done(e.data);
    work.onerror = fail;
    work.postMessage(job);
  }).catch(() => make(job, KIND[kind]));
  work?.terminate();
  const shape = new THREE.BufferGeometry();
  for (const [name, a, n] of skin) shape.setAttribute(name, new THREE.BufferAttribute(a, n));
  shape.setIndex(new THREE.BufferAttribute(index, 1));
  return { shape, hair };
}

// ---- fur: one instance per hair. The hair rides the same bones as the skin.
// from is another fur mesh: the new one has its own pose but reads the same hair buffers
export function furMesh({ root, tip, nrm, data, size, bi, bw, mus }, rig, from) {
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
  add("hm", mus, 4);
  g.instanceCount = count;

  const U = {
      pal: { value: new Float32Array(rig.width * 4) },
      wide: { value: 1 },
      px: { value: 1 / 900 },
      calm: { value: 1 },
      self: { value: new THREE.Vector2(0, 1) }, // which deer, and how weathered
      gloom: { value: 1 }, // the share of the sky that reaches the deer
    };
  const mat = new THREE.ShaderMaterial({
    lights: true,
    fog: true,
    clipping: true,
    uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]), U),
    vertexShader: `
      attribute vec3 hr, ht, hn; attribute vec4 hc, hb, hw, hm; attribute vec2 hs;
      uniform vec4 pal[${rig.width}]; uniform float wide, px, calm; uniform vec2 self;
      varying vec3 vCol, vSun; varying float vTurn, vCover;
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
        vec4 r0 = vec4(0.), r1 = r0, r2 = r0;
        for (int i = 0; i < 4; i++) { int b = int(hb[i] + .5) * 3; r0 += pal[b] * hw[i]; r1 += pal[b + 1] * hw[i]; r2 += pal[b + 2] * hw[i]; }
        vec4 fx = pal[${BONES.length * 3} + int(hm.w)] * step(1e-6, fract(hm.w));
        vec3 fd = (fx.xyz + hn * fx.w) * fract(hm.w), fn = hn - (hm.xyz - hn * dot(hm.xyz, hn)) * fx.w;
        r0.w += dot(r0.xyz, fd); r1.w += dot(r1.xyz, fd); r2.w += dot(r2.xyz, fd);
        #define TURN(v) vec3(dot(r0.xyz, v), dot(r1.xyz, v), dot(r2.xyz, v))
        #define MOVE(v) vec4(dot(r0, vec4(v, 1.)), dot(r1, vec4(v, 1.)), dot(r2, vec4(v, 1.)), 1.)
        mat3 mv = mat3(modelViewMatrix);
        vec3 N = normalize(mv * TURN(fn));
        float s = position.y, bow = hs.y * .16;
        vec3 p = hr + ht * s + hn * (bow * s * (1. - s)), t = ht + hn * (bow * (1. - 2. * s));
        vec4 at = MOVE(p);
        vec4 mvPosition = modelViewMatrix * at;
        vec3 V = normalize(-mvPosition.xyz), T = normalize(mv * TURN(t));
        if (dot(N, normalize(-(modelViewMatrix * MOVE(hr)).xyz)) < mix(-.02, -.35, smoothstep(.008, .022, hs.y))) { gl_Position = vec4(2., 2., 2., 1.); return; } // hidden behind the body
        vec3 side = normalize(cross(T, V) + 1e-5);
        float full = max(hs.x * wide, -mvPosition.z * px * .85), w = full * (s < .5 ? 1. : 1. - 1.4 * (s - .5));
        vCover = clamp(hs.x * wide / full, .5, 1.); // a hair thinner than a pixel covers only its share
        mvPosition.xyz += side * (position.x * w * .5);
        gl_Position = projectionMatrix * mvPosition;

        vec3 base = hc.rgb * hc.rgb;
        float tone = 1. + (hc.a - .5) * self.y + .07 * self.y * sin(hr.x * 27. + self.x * 2.3) * sin(hr.y * 33. + self.x * 4.1), fair = step(.62, hc.a), ring = calm * smoothstep(.011, .022, hs.y) * (1. - smoothstep(.26, .52, dot(base, vec3(.3, .59, .11))));
        base *= tone * mix(mix(1.02, .62, calm), 1.08, smoothstep(0., .7, s)) * (1. + ring * (s > .7 && s < .8 ? .16 : s > .9 ? mix(-.2, .16 * self.y, fair) : 0.));
        // the sun is behind the camera, so the shape shows by its darker underside
        float deep = mix(.5, 1., smoothstep(-.75, .45, (vec4(N, 0.) * viewMatrix).y));
        vec3 col = vec3(0.); vSun = vec3(0.); vTurn = 0.;
        #if NUM_HEMI_LIGHTS > 0
          col += mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, .5 + .5 * dot(N, hemisphereLights[0].direction)) * .34;
          col = base * mix(vec3(dot(col, vec3(.3, .59, .11))), col, .4) * vec3(1.05, 1., .85) * deep; // the light is violet, the coat keeps its own color
        #endif
        #if NUM_DIR_LIGHTS > 0
          vec3 L = directionalLights[0].direction, S = directionalLights[0].color, H = normalize(L + V);
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
            vec3 wn = N * mat3(viewMatrix);
            vec4 sc = directionalShadowMatrix[0] * (modelMatrix * at + vec4(wn * .012, 0.));
            vShade = sc.xyz / sc.w - vec3(0., 0., .0006);
          #endif
          float ear = abs(hb.x - ${B.earL + 0.5}) < .6 ? 1. : 0.,
            nl = max(0., (dot(N, L) + .18) / 1.18), th = dot(normalize(T + N * (hc.a - .5) * .3), H), sn = sqrt(max(0., 1. - th * th));
          vTurn = smoothstep(0., .4, nl);
          float edge = pow(1. - abs(dot(N, V)), 2.);
          vSun = S * (base * nl * .3183 + (pow(sn, 60.) * .012 + pow(sn, 14.) * .10 * base) * nl * s + base * s * edge * (.06 + .55 * pow(max(0., dot(-L, V)), 3.))) * mix(.72, 1., deep);
          // sunlight through the ear
          vSun += S * (base * .08 + vec3(.022, .023, .025)) * ear * max(0., -dot(N, L));
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
            vShade.z -= .0008 * ear;
          #endif
        #endif
        vCol = col;
        #include <clipping_planes_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vCol, vSun; varying float vTurn, vCover;
      uniform float gloom;
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
        varying vec3 vShade;
      #endif
      #include <common>
      #include <fog_pars_fragment>
      #include <clipping_planes_pars_fragment>
      void main() {
        vec4 diffuseColor = vec4(1., 1., 1., vCover); // the clipping code fades its alpha at a cut
        #include <clipping_planes_fragment>
        float lit = 1.;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          lit = texture(directionalShadowMap[0], vShade);
        #endif
        gl_FragColor = vec4(vCol * gloom * mix(3.6, 1., lit * vTurn) + vSun * lit, diffuseColor.a); // in shade the eye opens to the sky
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.side = THREE.DoubleSide;
  mat.alphaToCoverage = true;
  // the share a hair covers must not make the canvas itself see-through
  Object.assign(mat, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.receiveShadow = true;
  m.renderOrder = -1; // before the skin, which then only fills the gaps
  // read the pose of one deer from the rig. pixels is how tall one meter is on screen, view is the width of one pixel
  // at one meter. most caps the share of hairs, and scale is the size of the deer
  m.pose = (row, pixels = 900, view = 1 / 900, most = 1, scale = 1) => {
    U.pal.value.set(rig.data.subarray(row * rig.width * 4, (row + 1) * rig.width * 4));
    // far away, fewer and wider hairs cover the same skin
    // a cap on the hairs only suits a deer some way off: close up, few and wide hairs read as specks on bare skin
    const part = Math.min(cl(pixels / 620, 0.12, 1), Math.max(most, 0.6 * ss(140, 620, pixels)));
    g.instanceCount = floor(count * part);
    U.wide.value = scale * Math.min(2.4, 1 / sqrt(part));
    U.px.value = view;
    U.self.value.set(row, ss(0.6, 0.95, scale) * 0.6 + 0.4); // the young one is the neatest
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
  g.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 < 2 ? 1 : 0)), 3));
  const m = new THREE.InstancedMesh(g, mat, n);
  m.frustumCulled = false;
  return m;
}
