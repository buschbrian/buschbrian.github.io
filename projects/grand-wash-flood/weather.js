// The weather seen from the ground: the sky over the wash, the rain close by and the haze it makes.
// Where cloud and rain stand in the sky, and how much light comes through, was traced through the storm's satellite and
// radar volume from Grand Wash (pipeline/pack_sky.py). Cloud texture, drops and gusts are drawn in.
import * as THREE from "three";
const AZ = 72,
  EL = 24,
  { min, max, sin, cos, sqrt, PI } = Math,
  cl = (v, a = 0, b = 1) => min(b, max(a, v));
// how bright a cloud or a curtain of rain looks when a share L of the sunlight gets through to it
const TONE = "float tone(float L){return .54+.46*pow(clamp(L*1.7,0.,1.),.60);}\n",
  tone = (L) => 0.54 + 0.46 * cl(L * 1.7) ** 0.6;

export async function makeWeather(NOISE, U, times) {
  const answer = await fetch(new URL("./sky.bin", import.meta.url));
  if (!answer.ok) throw new Error("sky.bin did not load");
  const d = new Uint8Array(await answer.arrayBuffer()),
    n = times.length,
    seen = new THREE.Data3DTexture(d, AZ, EL, n);
  seen.minFilter = seen.magFilter = THREE.LinearFilter;
  seen.wrapS = THREE.RepeatWrapping;
  seen.needsUpdate = true;
  // for each scan: overall light, the side the light comes from, and the brightness of the rain near the horizon
  const sums = times.map((_, f) => {
    let w = 0,
      sum = 0,
      x = 0,
      z = 0,
      low = 0,
      lows = 0;
    for (let j = 0; j < EL; j++)
      for (let i = 0; i < AZ; i++) {
        const k = 4 * ((f * EL + j) * AZ + i),
          s = (j / (EL - 1)) ** 2,
          b = d[k + 2] / 255,
          L = tone(d[k + 1] / 255) * (1 - b) + tone(d[k + 3] / 255) * b,
          a = ((i + 0.5) / AZ) * 2 * PI,
          q = s * j;
        w += q;
        sum += L * q;
        x += L * sin(a) * sqrt(1 - s * s) * q;
        z -= L * cos(a) * sqrt(1 - s * s) * q;
        if (j > 1 && j < 8) {
          low += L;
          lows++;
        }
      }
    return [sum / w, x / w, z / w, low / lows];
  });
  const dome = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      time: U.time,
      seen: { value: seen },
      scan: { value: 0 },
      bolt: { value: 0 },
      haze: { value: new THREE.Color() },
      thick: { value: 0 },
      boltD: { value: new THREE.Vector3(0, 1, 0) },
    },
    vertexShader:
      "varying vec3 d;void main(){d=normalize(position);vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}",
    fragmentShader:
      NOISE +
      TONE +
      `uniform highp sampler3D seen;uniform float time,scan,bolt;uniform vec3 boltD,haze;uniform float thick;varying vec3 d;
      float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*gn(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
      void main(){vec3 v=normalize(d);float e=max(v.y,.004),az=atan(v.x,-v.z);vec4 s=texture(seen,vec3(az/6.2831853,(sqrt(e)*${EL - 1}.+.5)/${EL}.,scan));
        // two decks: the main base, and torn lower cloud that moves faster. Both drift with the storm, east-northeast
        vec2 q=v.xz/(e+.16),go=vec2(.89,-.46)*time;float k=fb(q*.9-go*.010+vec2(4.,2.)),k2=fb(q*2.3-go*.026+k*1.8),low=smoothstep(.50,.76,fb(q*1.5-go*.045+9.))*smoothstep(.04,.30,e);
        float there=smoothstep(.1,.75,s.r*1.25-(1.-k)*.42),b=tone(s.g)*mix(.68,1.18,smoothstep(.28,.66,k*.62+k2*.38));b*=1.-.24*low;
        vec3 clear=mix(vec3(.70,.77,.85),vec3(.20,.38,.68),smoothstep(0.,.7,e)),c=mix(clear,b*mix(vec3(.93,.97,1.04),vec3(1.01,1.,.98),clamp(s.g*3.,0.,1.)),there);
        // rain between here and the cloud hides it behind a pale veil that hangs in slanted curtains
        float hang=gn(vec2(az*9.+e*2.6-time*.012,e*1.3))*.6+gn(vec2(az*31.+e*9.-time*.03,e*2.+4.))*.4;hang=mix(hang,.5,smoothstep(.10,.55,e)*.8);
        c=mix(c,tone(s.a)*vec3(.985,.99,1.01)*mix(.92,1.06,hang)*mix(.90,1.06,smoothstep(.28,.66,k*.62+k2*.38)),clamp(s.b*mix(.72,1.10,hang),0.,.93)*mix(1.,.82,smoothstep(.3,.9,e)));
        // the same haze that hides the far cliffs hides the lowest sky
        c=mix(c,haze,thick*exp(-e*7.));
        c+=vec3(.34,.37,.48)*bolt*(.25+1.5*exp(-7.*(1.-dot(v,boltD))))*(.5+k);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb+=(gh(gl_FragCoord.xy)+gh(gl_FragCoord.yx+31.7)-1.)/255.;}`,
  });

  // drops: short faint streaks, many more of them far than near. k sorts them, so lighter rain simply draws fewer
  const RN = 26000,
    drops = new THREE.InstancedBufferGeometry();
  {
    drops.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
    drops.setIndex([0, 1, 2, 1, 3, 2]);
    const a = Float32Array.from({ length: RN * 4 }, Math.random);
    drops.setAttribute("at", new THREE.InstancedBufferAttribute(a, 4));
    drops.instanceCount = 0;
  }
  // one veil per depth. Each is a sheet across the view, hidden by whatever stands in front of it
  const sheets = new THREE.InstancedBufferGeometry();
  sheets.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  sheets.setIndex([0, 1, 2, 1, 3, 2]);
  sheets.setAttribute("n", new THREE.InstancedBufferAttribute(new Float32Array([2, 1, 0]), 1));
  sheets.instanceCount = 3;
  const much = { value: 0 },
    light = { value: new THREE.Color() },
    wet = [];

  // rain for one scene. depth: how far off the three veils hang, in meters. lean: how far the wind pushes a drop per meter it falls.
  // foot: the height of the eye, for someone standing on the ground: the veils thin out below it, so no line shows where they meet the ground
  function rain(S, { depth, lean, foot = 0, zoom = { value: 1 } }) {
    const uniforms = {
        time: U.time,
        much,
        zoom,
        light,
        lean: { value: lean },
        foot: { value: foot },
        depth: { value: new THREE.Vector3(...depth) },
        px: { value: 0.001 },
      },
      base = { transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms };
    const near = new THREE.Mesh(
        drops,
        new THREE.ShaderMaterial({
          ...base,
          vertexShader: `attribute vec4 at;uniform float time,zoom,lean,px;varying float a,u;void main(){
            float z=2.5+30.*at.w*at.w,B=z*2.2*zoom,fall=7.5+2.5*fract(at.x*91.);vec3 p=at.xyz;p.y-=time*fall/B;p.x+=time*fall*lean/B;p=(fract(p-cameraPosition/B)-.5)*B;
            float L=(.15+.011*z)*zoom;vec4 m=viewMatrix*vec4(p+cameraPosition,1.),n=viewMatrix*vec4(p+cameraPosition+vec3(lean*L,-L,0.),1.);float d=-m.z;
            vec2 dir=normalize(n.xy/-n.z-m.xy/-m.z+1e-6),side=vec2(-dir.y,dir.x)*max(px*d*.62,.0009);vec4 q=mix(m,n,position.y);q.xy+=side*position.x;u=position.x;
            float r=d/zoom;a=smoothstep(.8,2.2,r)*smoothstep(34.,14.,r)*step(.4,r)*mix(.20,.42,fract(at.z*57.))*sin(position.y*2.2+.45);gl_Position=projectionMatrix*q;}`,
          fragmentShader:
            "uniform vec3 light;varying float a,u;void main(){gl_FragColor=vec4(light,a*(1.-u*u*.8));\n#include <colorspace_fragment>\n}",
        }),
      ),
      veil = new THREE.Mesh(
        sheets,
        new THREE.ShaderMaterial({
          ...base,
          vertexShader:
            "attribute float n;uniform vec3 depth;varying vec3 w;varying float z;void main(){z=n>1.5?depth.z:n>.5?depth.y:depth.x;vec4 p=vec4(position.x/projectionMatrix[0][0]*z,position.y/projectionMatrix[1][1]*z,-z,1.);w=transpose(mat3(viewMatrix))*p.xyz;gl_Position=projectionMatrix*p;}",
          fragmentShader:
            NOISE +
            `uniform float time,much,lean,foot,px;uniform vec3 light;varying vec3 w;varying float z;void main(){float az=atan(w.x,-w.z),h=w.y/length(w.xz)*z,x=az*z-h*lean,f=1./(z*px*2.6);
            // gusts carry denser curtains past; inside them the drops blur into fine short streaks
            float gust=gn(vec2(x/(z*.22)+time*.30+z,h/(z*.55)+time*.10))*.65+gn(vec2(x/(z*.07)+time*.6,h/(z*.25)+time*.25+z))*.35;gust=smoothstep(.22,.80,gust);
            float fine=smoothstep(.60,.95,gn(vec2(x*f,(h+time*9.)*f*.085+z)))+.7*smoothstep(.62,.95,gn(vec2(x*f*.61+7.,(h+time*8.)*f*.05)));
            gl_FragColor=vec4(light,much*(.02+.09*gust+fine*(.05+.13*gust))*(foot>0.?smoothstep(-foot,foot*1.5,h):1.));
            #include <colorspace_fragment>
            }`,
        }),
      );
    for (const o of [near, veil]) {
      o.frustumCulled = false;
      o.renderOrder = 5;
      S.add(o);
      wet.push(o);
      o.onBeforeRender = (R, _, cam) => {
        uniforms.px.value = (2 * Math.tan((cam.fov * PI) / 360)) / R.domElement.height;
      };
    }
  }
  return {
    dome,
    rain,
    // the sky itself, for one scene
    sky(S) {
      const o = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 32), dome);
      o.frustumCulled = false;
      S.add(o);
    },
    // m: minutes after midnight. mm: rain at the wash, mm an hour. lately: how wet the last while was, 0 to 1
    set(m, mm, lately) {
      let f = 0;
      while (f < n - 2 && times[f + 1] <= m) f++;
      const k = cl((m - times[f]) / (times[f + 1] - times[f])),
        [sky, x, z, low] = sums[f].map((v, i) => v + (sums[f + 1][i] - v) * k);
      dome.uniforms.scan.value = (f + k + 0.5) / n;
      much.value = cl(mm / 22) ** 0.55;
      if (mm < 0.05) much.value = 0;
      for (const o of wet) o.visible = much.value > 0;
      drops.instanceCount = Math.round(RN * much.value);
      light.value.setRGB(low * 0.99, low, low * 1.02);
      // haze: what the rain here hides, or damp air and rain nearby once it has eased
      const thick = max(cl(mm / 15) ** 0.6, lately);
      dome.uniforms.thick.value = cl(thick);
      dome.uniforms.haze.value.setRGB(low * 1.02, low, low * 1.005);
      return { sky, from: [x, z], pale: dome.uniforms.haze.value, haze: 0.0003 + 0.001 * thick };
    },
    flash(b, x, y) {
      dome.uniforms.bolt.value = b;
      if (x !== undefined) dome.uniforms.boltD.value.set(x, 6, -y).normalize();
    },
  };
}
