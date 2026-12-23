// The small deer on the wide map: the same body as the life-size ones, built coarser and drawn as figures that keep
// a steady size on screen. Their steps are worked out once, so moving them costs little.
import * as THREE from "three";
import { build } from "./body.js";
import { SKIN } from "./deer.js";
import { herdRig } from "./gait.js";

const STEPS = 32, // moments of one stride; the row after them grazes
  CELL = 0.036;

export function makeHerd(n, { sun, haze }) {
  const body = build(CELL),
    rig = herdRig(STEPS + 1);
  for (let i = 0; i < STEPS; i++) rig.pose(i, { phase: i / STEPS });
  rig.pose(STEPS, { phase: 0, a: 2 });

  const g = new THREE.InstancedBufferGeometry();
  for (const k of ["position", "normal", "color", "bi", "bw", "mus"]) g.setAttribute(k, body.attributes[k]);
  g.setIndex(body.index);
  const each = (name, size) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a);
    return a;
  };
  const spot = each("spot", 4), // where its feet are, and its size
    way = each("way", 2),
    pair = each("pair", 3); // two rows of the rig and the share of the second
  const uni = {
    rig: { value: rig.map },
    sun: { value: sun },
    haze: { value: haze },
    glow: { value: new THREE.Color() },
    fade: { value: 1 },
  };
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      vertexColors: true,
      uniforms: uni,
      vertexShader:
        "attribute vec4 spot;attribute vec2 way;attribute vec3 pair;varying vec3 N,C,E;varying float V;\n" +
        SKIN.replaceAll("gl_InstanceID", "row").replace("uniform sampler2D rig;", "uniform sampler2D rig;int row;") +
        `void main(){vec4 a,b,c,d,e,f;row=int(pair.x+.5);rigAt(a,b,c);if(pair.z>.001){row=int(pair.y+.5);rigAt(d,e,f);a=mix(a,d,pair.z);b=mix(b,e,pair.z);c=mix(c,f,pair.z);}
vec4 q=vec4(position,1.);vec3 p=vec3(dot(a,q),dot(b,q),dot(c,q)),n=normalize(rigTurn(a,b,c,normal));
mat3 turn=mat3(way.x,0.,way.y,0.,1.,0.,-way.y,0.,way.x);vec4 v=viewMatrix*vec4(turn*p*spot.w+spot.xyz,1.);
gl_Position=projectionMatrix*v;V=gl_Position.w;
// hills in front hide a deer, the slope it stands on does not
vec4 near=projectionMatrix*vec4(v.xyz*max(.5,1.-1.6*spot.w/length(v.xyz)),1.);gl_Position.z=near.z/near.w*gl_Position.w;
N=turn*n;C=color;E=normalize(cameraPosition-(turn*p*spot.w+spot.xyz));}`,
      fragmentShader:
        "uniform vec3 sun,haze,glow;uniform float fade;varying vec3 N,C,E;varying float V;void main(){vec3 n=normalize(N);" +
        "float l=max(0.,dot(n,sun)),r=pow(1.-abs(dot(n,normalize(E))),2.);" +
        "vec3 c=(C*vec3(1.55,1.20,.86)+vec3(.02,.014,.01))*(mix(vec3(.30,.25,.30),vec3(.62,.60,.72),n.y*.5+.5)+vec3(1.75,1.42,1.05)*l)+glow*r*.4;" +
        "gl_FragColor=vec4(mix(haze,c,exp(-V*V*.0000176)),fade);\n#include <colorspace_fragment>\n}",
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 7;
  return {
    mesh: m,
    uni,
    // walk runs from 0, grazing, to 1; stride counts strides
    put(i, x, y, z, size, heading, stride, walk) {
      const u = (((stride % 1) + 1) % 1) * STEPS,
        k = Math.floor(u) % STEPS;
      spot.setXYZW(i, x, y, z, size);
      way.setXY(i, Math.cos(heading), Math.sin(heading));
      if (walk > 0.98) pair.setXYZ(i, k, (k + 1) % STEPS, u - Math.floor(u));
      else pair.setXYZ(i, k, STEPS, 1 - walk);
    },
    show(count) {
      g.instanceCount = count;
      m.visible = count > 0;
      spot.needsUpdate = way.needsUpdate = pair.needsUpdate = true;
    },
  };
}

// How many trips of the same season pass near each point of a route, from 0 for one trip to 1 for the busiest place.
export function shared(routes, cell = 0.6) {
  const seen = new Map(),
    key = (f, x, z) => f + "," + x + "," + z,
    walk = (p, each) => {
      for (let i = 0; i < p.length - 1; i++) {
        const [a, b] = [p[i], p[i + 1]],
          n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (cell / 2)));
        for (let k = 0; k <= n; k++) each(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
      }
    };
  routes.forEach((q, id) =>
    walk(q.p, (x, z) => {
      const k = key(q.f, Math.round(x / cell), Math.round(z / cell));
      if (!seen.has(k)) seen.set(k, new Set());
      seen.get(k).add(id);
    }),
  );
  const top = Math.max(...[...seen.values()].map((s) => s.size)),
    at = (f, i, j) => seen.get(key(f, i, j))?.size || 0;
  return (f, x, z) => {
    // blend the four nearest cells, so the brightness has no steps
    const i = Math.floor(x / cell),
      j = Math.floor(z / cell),
      u = x / cell - i,
      v = z / cell - j,
      n = (at(f, i, j) * (1 - u) + at(f, i + 1, j) * u) * (1 - v) + (at(f, i, j + 1) * (1 - u) + at(f, i + 1, j + 1) * u) * v;
    return Math.min(1, Math.log(Math.max(1, n)) / Math.log(Math.max(2, top)));
  };
}
