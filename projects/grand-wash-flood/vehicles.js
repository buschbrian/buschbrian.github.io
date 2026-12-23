// Parked vehicles from openly licensed models, packed by pipeline/pack_vehicles.py. No real make or badge. Dust, mud, rain and
// the shadow under each one are drawn in. If the files do not load, the simpler bodies in cars.js stand in.
//   Pickup, SUV, wagon and hatchback: "Generic passenger car pack" by Comrade1280, CC BY 4.0
//   Small SUV: "MMC Generic Small SUV Car" by MMC Works, CC BY 4.0
//   Van: "Shvan '92 - Low poly model" by Daniel Zhabotinsky, CC BY 4.0
import * as THREE from "three";
import { DATA, unzip } from "./data.js";
import { makeCar } from "./cars.js";

const PLAIN = { crossover: "suv", wagon: "car", hatchback: "car" };
let file = null,
  wait = null;

export function loadVehicles() {
  return (wait ||= Promise.all([unzip("cars.bin.gz"), new THREE.TextureLoader().loadAsync(DATA + "cars.webp")])
    .then(([bin, atlas]) => {
      const n = new DataView(bin).getUint32(0, true),
        kinds = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n)));
      atlas.anisotropy = 4;
      for (const k of Object.values(kinds)) for (const f of ["near", "far"]) k[f] = body(bin, 4 + n, k[f]);
      file = { kinds, atlas };
    })
    .catch((err) => console.warn("The vehicle models did not load, so plain ones are used.", err)));
}

// the arrays follow each other in the file: place, picture spot, normal, material, shade, then the faces
function body(bin, from, { at, verts: n, index, faces }) {
  const g = new THREE.BufferGeometry(),
    o = from + at,
    p = Float32Array.from(new Int16Array(bin, o, n * 3), (v) => v / 8000),
    kind = new Uint8Array(bin, o + n * 13, n),
    shade = new Uint8Array(bin, o + n * 14, n),
    look = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) {
    look[2 * i] = kind[i];
    look[2 * i + 1] = shade[i];
  }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setAttribute("spot", new THREE.BufferAttribute(new Uint16Array(bin, o + n * 6, n * 2), 2, true));
  g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(bin, o + n * 10, n * 3), 3, true));
  g.setAttribute("look", new THREE.BufferAttribute(look, 2));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, from + faces, index), 1));
  return g;
}

const HEAD = `varying vec3 vCar;varying vec2 vSpot,vLook;`;
const COLOR = `
  float cRough=.5,cMetal=0.;
  {
    int k=int(vLook.x+.5);
    float s=vLook.y,painted=0.;
    vec3 paint=diffuse,c;
    if(k==0){ // skin: shade, painted panel and bare metal come from the picture
      vec3 a=texture2D(atlas,vSpot).rgb;
      painted=a.g;
      cMetal=smoothstep(.45,.9,a.b)*(1.-a.g);
      c=mix(vec3(max(pow(a.r,2.2),.006))*(1.+.6*cMetal),paint*pow(a.r*1.25,.85),a.g);
      cRough=mix(mix(.62,.3,cMetal),.2,a.g);
    }else if(k==8){c=paint*s;cRough=.2;painted=1.;}
    else if(k==1){c=vec3(.075,.082,.088);cRough=.04;cMetal=1.;} // no color of its own, only what it reflects
    else if(k==2){c=vec3(.34,.36,.37)*(.8+.2*sin(vCar.z*170.))*s;cRough=.08;cMetal=.45;}
    else if(k==3){c=vec3(.40,.105,.012)*s;cRough=.14;}
    else if(k==4){c=vec3(.33,.012,.010)*(.85+.15*sin(vCar.y*190.))*s;cRough=.12;}
    else if(k==5){c=vec3(.016)*(.6+s);cRough=.8;}
    else if(k==6){c=vec3(.52)*s;cRough=.34;cMetal=.8;}
    else{c=vec3(max(pow(s,2.2),.007));cRough=.5;}
    // red dust and mud thrown up from the road, most behind the wheels and on the tail, with rain running down through it
    float h=vCar.y*tall,side=vCar.z*3.1;
    bool wheel=k==5||k==6||(k==0&&vSpot.x>.801);
    float along=abs(vNormal0.z)>.6?vCar.x:vCar.z;
    float n=cn(vec2(vCar.x*1.7+side,h*2.2+side)),fine=cn(vec2(along*19.+side,h*17.))*.55+cn(vec2(along*47.,h*43.+side))*.45;
    float runs=cn(vec2(along*23.,h*1.1+side));
    vec2 w=vec2(vCar.x-axles.x,vCar.x-axles.y)+.40;
    float spray=dot(exp(-w*w*6.),vec2(1.));
    // how much mud there is here, then speckle: it thins out into separate spots, not into a haze
    float load=smoothstep(.80,.26,h-.34*(n-.5)-.24*spray);
    load=max(load,.8*smoothstep(tail+.3,tail,vCar.x)*smoothstep(1.05,.4,h-.4*(n-.5)));
    load*=1.-.5*smoothstep(.45,.75,runs)*smoothstep(.35,.7,h);
    float dirt=(.42*load+.42*smoothstep(.95-load,1.45-load,fine*.86+.07))*muddy;
    dirt=max(dirt,.07*muddy*smoothstep(.4,.8,n));
    if(wheel)dirt=(.12+.62*smoothstep(.42,.72,cn(vCar.xy*9.+side)*.6+fine*.4))*muddy*(k==5||k==6||length(c)>.12?.55:.8);
    if(k==1)dirt*=.18;
    dirt=clamp(dirt,0.,.92);
    c=mix(c,vec3(.175,.078,.050)*(.7+.6*fine),dirt);
    cRough=mix(cRough,.55,dirt);
    cMetal*=1.-dirt;
    // beads of rain on the paint
    cRough+=.10*painted*(1.-dirt)*cn(vCar.xz*31.+h*27.);
    diffuseColor.rgb=c;
  }`;
const NOISE = `float ch(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*37.);}
  float cn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(ch(i),ch(i+vec2(1,0)),f.x),mix(ch(i+vec2(0,1)),ch(i+vec2(1,1)),f.x),f.y);}`;

function coat(color, env, k, muddy) {
  const m = new THREE.MeshStandardMaterial({ color, envMap: env });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      atlas: { value: file.atlas },
      axles: { value: new THREE.Vector2(...k.axles) },
      tail: { value: -k.size[0] / 2 },
      muddy: { value: muddy },
      tall: { value: 0.42 / k.wheel },
    });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 spot,look;varying vec3 vNormal0;" + HEAD)
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvCar=position;vSpot=spot;vNormal0=normal;vLook=vec2(look.x,look.y/255.);",
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform sampler2D atlas;uniform vec2 axles;uniform float tail,muddy,tall;varying vec3 vNormal0;${HEAD}${NOISE}`,
      )
      .replace("#include <color_fragment>", COLOR)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=cRough;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor=cMetal;");
  };
  m.customProgramCacheKey = () => "vehicle";
  return m;
}

export function makeVehicle(kind, color, env, { muddy = 1, covered = false } = {}) {
  const k = file?.kinds[kind];
  if (!k) {
    const c = makeCar(PLAIN[kind] || kind, color, env);
    c.userData.stance = { front: 1.6, rear: -1.6, side: 0.8, length: 5.2, width: 1.9 };
    return c;
  }
  const o = new THREE.LOD(),
    m = coat(color, env, k, muddy);
  for (const f of ["near", "far"]) {
    const b = new THREE.Mesh(k[f], m);
    b.castShadow = b.receiveShadow = true;
    o.addLevel(b, f === "near" ? 0 : 1);
  }
  if (covered) o.children.forEach((b) => b.add(new THREE.Mesh(bedCover(), m)));
  // the views use long lenses, so the detail follows the size on screen and not the distance
  o.update = (cam) => {
    const big = k.size[0] / (cam.position.distanceTo(o.position) * Math.tan((cam.fov * Math.PI) / 360)) > 0.15;
    o.children[0].visible = big;
    o.children[1].visible = !big;
  };
  o.userData = {
    mats: [m],
    stance: { front: k.axles[0], rear: k.axles[1], side: k.track, length: k.size[0], width: k.width },
  };
  return o;
}

// a soft black cover over a pickup's bed, from the cab to the tailgate
function bedCover() {
  const g = new THREE.BufferGeometry(),
    [x0, x1, y, z] = [-2.87, -0.93, 1.355, 0.86];
  g.setAttribute("position", new THREE.Float32BufferAttribute([x0, y, z, x1, y, z, x1, y, -z, x0, y, -z], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute("spot", new THREE.Float32BufferAttribute(new Float32Array(8), 2));
  g.setAttribute("look", new THREE.BufferAttribute(new Uint8Array([7, 30, 7, 30, 7, 30, 7, 30]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

// the dark patch where no sky reaches the ground, one for each vehicle
export function footprints(cars) {
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: `attribute vec2 size;varying vec2 v,b;void main(){b=size*.5;v=position.xz*(size+1.2);

        // a little toward the eye, so that bumps in the ground do not cut it
        vec4 p=modelViewMatrix*instanceMatrix*vec4(v.x,.035,v.y,1.);p.xyz*=1.-min(.007,.35/length(p.xyz));gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying vec2 v,b;void main(){vec2 q=abs(v)-b+.32;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.3;
        gl_FragColor=vec4(.05,.018,.012,.78*smoothstep(.42,-.42,d));}`,
    }),
    o = new THREE.InstancedMesh(g, m, cars.length),
    size = new Float32Array(cars.length * 2);
  cars.forEach((c, i) => {
    c.updateMatrix();
    o.setMatrixAt(i, c.matrix);
    size.set([c.userData.stance.length, c.userData.stance.width], 2 * i);
  });
  g.setAttribute("size", new THREE.InstancedBufferAttribute(size, 2));
  o.frustumCulled = false;
  o.renderOrder = -1; // before the flood, which covers three of them
  return o;
}

// what the paint and glass reflect: bright storm cloud over red canyon walls and wet red ground
export function canyonLight(R) {
  const s = new THREE.Scene();
  s.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(10, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader:
          "varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
        fragmentShader: `varying vec3 v;void main(){float a=atan(v.z,v.x),rim=.30+.07*sin(a*3.+1.)+.045*sin(a*7.);
          vec3 wall=mix(vec3(.25,.12,.08),vec3(.40,.21,.145),.5+.5*sin(a*17.+3.*sin(a*5.)));
          vec3 c=mix(vec3(.20,.105,.07),wall,smoothstep(-.12,.05,v.y));
          vec3 sky=mix(vec3(1.05,1.08,1.12),vec3(.70,.74,.80),smoothstep(.35,1.,v.y+.12*sin(a*2.)));
          gl_FragColor=vec4(mix(c,sky,smoothstep(rim-.03,rim+.05,v.y)),1.);}`,
      }),
    ),
  );
  const p = new THREE.PMREMGenerator(R),
    t = p.fromScene(s, 0.02).texture;
  p.dispose();
  return t;
}
