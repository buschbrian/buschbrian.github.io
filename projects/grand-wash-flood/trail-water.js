// The flood along the whole trail, as it runs down the canyon, over Highway 24 and into the Fremont River.
import * as THREE from "three";
export async function makeTrailWater({ S, T }) {
  // stand-in: one flat sheet a tile, in one color
  const U = { ...T.U, skyC: { value: new THREE.Color() } },
    m = new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader:
        T.GLSL +
        "varying float d;void main(){vec2 p=vec2(position.x,-position.z);vec4 w=trWater(p);d=w.x-trGround(p);gl_Position=projectionMatrix*viewMatrix*vec4(position.x,w.x,position.z,1.);}",
      fragmentShader: "varying float d;uniform vec3 skyC;void main(){if(d<.03)discard;gl_FragColor=vec4(vec3(.46,.22,.15)*skyC,1.);\n#include <colorspace_fragment>\n}",
    });
  for (const [a, b] of T.J.water.tiles) {
    const g = new THREE.PlaneGeometry(T.T, T.T, 32, 32).rotateX(-Math.PI / 2);
    g.translate(T.X0 + (a + 0.5) * T.T, 0, -(T.Y1 - (b + 0.5) * T.T));
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    S.add(o);
  }
  return { set: (now, e) => U.skyC.value.copy(e.skyC), step() {} };
}
