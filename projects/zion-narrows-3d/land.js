// The land around the block, 10 by 12 km: a coarser elevation model with an aerial photograph on it.
import * as THREE from "three";
import { bytes, json, address, Reader } from "./data.js";
import { NOISE, LIGHT, HAZE, OCT } from "./shaders.js";

export const WIDEST = 8200, DEEPEST = 9000;   // the shadow map for the far land, in meters

export async function makeLand(shared, onBytes, aniso) {
  const [info, data, photo] = await Promise.all([json("far.json"), bytes("far.bin.gz", onBytes), new THREE.TextureLoader().loadAsync(address("far-small.webp"))]);
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.anisotropy = Math.min(8, aniso);
  const r = new Reader(data), pos = r.u16(info.v, 3), more = new Uint8Array(info.v * 4), g = new THREE.BufferGeometry();
  r.u8(info.v, 3, more, 4, 0);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aN", new THREE.BufferAttribute(more, 4, true));
  g.setIndex(new THREE.BufferAttribute(r.corners(info.t), 1));
  const [x, y, z] = info.lo, [a, b, c] = info.step.map((s) => 1 / s), [bx, by, bw, bh] = info.box;
  const material = (defines) => new THREE.ShaderMaterial({
    defines, glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, uFarPhoto: { value: photo }, uBox: { value: new THREE.Vector4(bx, by, bw, bh) } },
    vertexShader: `in vec4 aN; out vec3 vP, vN; out float vOpen; ${OCT} void main() { vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; vN = oct(aN.xy); vOpen = aN.z * aN.z; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `precision highp float; in vec3 vP, vN; in float vOpen; out vec4 outColor;
      uniform sampler2D uFarPhoto; uniform highp sampler2D uShade2; uniform mat4 uShadeM2; uniform vec4 uBox;
      ${NOISE}${LIGHT}${HAZE}
      void main() {
        #ifdef SWEEP
        float d = distance(vP, uScan.xyz); if (d < uScan.w) discard;
        #endif
        vec3 N = normalize(vN); vec2 uv = (vec2(vP.x, -vP.z) - uBox.xy) / uBox.zw; vec3 c = texture(uFarPhoto, uv).rgb;
        float steep = 1. - smoothstep(.45, .72, N.y), band = gn3(vP * vec3(.02, .09, .02)); c *= vec3(.93, .88, .79);
        // The photograph is bluish on steep faces, so they take the colors of the rock in the block.
        vec3 rock = mix(mix(vec3(.44, .29, .20), vec3(.36, .24, .175), gn3(vP * .012)), mix(vec3(.60, .49, .375), vec3(.52, .395, .29), gn3(vP * vec3(.03, .012, .03) + 9.)), smoothstep(60., 330., vP.y + 150. * (gn3(vP * .006) - .5)));
        c = mix(c, rock * (.72 + .5 * band), steep * .75); c *= .86 + .28 * gn(vP.xz * .12);
        vec3 q = (uShadeM1 * vec4(vP, 1.)).xyz * .5 + .5; float sun = 0.;
        if (dot(N, uSun) > 0.) {
          if (max(abs(q.x - .5), abs(q.y - .5)) < .48) sun = sunlit(vP, N);
          else { q = (uShadeM2 * vec4(vP + N * 5., 1.)).xyz * .5 + .5; sun = max(abs(q.x - .5), abs(q.y - .5)) > .5 ? 1. : shadeIn(uShade2, vec3(q.xy, q.z - .0004), ${(2 * WIDEST).toFixed(1)}, ${(2 * DEEPEST).toFixed(1)}, blueish(gl_FragCoord.xy) * 6.2832, 5.); }
        }
        vec3 light = uSunCol * max(0., dot(N, uSun)) * sun + mix(uSkyCol, vec3(dot(uSkyCol, vec3(.33))), .25) * vOpen + ((1. - vOpen) * .7 + .5 - .5 * N.y) * uSunCol * max(0., uSun.y) * vec3(.15, .115, .085) + (1. - vOpen) * uSkyCol * .2;
        vec2 e = min(uv, 1. - uv) * uBox.zw; float gone = 1. - smoothstep(0., 1500., min(e.x, e.y));
        vec3 o = haze(c * light, distance(vP, uEye)); outColor = vec4(mix(o, uHaze.rgb, gone * gone), 1.);
        #ifdef SWEEP
        d -= uScan.w; outColor.rgb += vec3(1., .55, .22) * exp(-d * d * .02) * .5;
        #endif
      }`,
  });
  const mesh = new THREE.Mesh(g, material({}));
  mesh.plain = mesh.material;
  mesh.sweep = material({ SWEEP: "" });
  mesh.matrixAutoUpdate = false;
  mesh.matrix.set(a, 0, 0, x, 0, 0, c, z, 0, -b, 0, -y, 0, 0, 0, 1);
  mesh.frustumCulled = false;
  mesh.photo = photo;
  return mesh;
}
