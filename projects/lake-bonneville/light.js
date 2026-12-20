import * as THREE from "three";

// In world coordinates the vertical axis is Y and north is negative Z.
export const atmosphere = `
  const vec3 sun = normalize(vec3(-.62,.62,-.38));
  const vec3 haze = vec3(.60,.63,.66);
  uniform float fogStart;
  uniform vec2 viewport;

  vec3 sky(vec3 ray) {
    float up = clamp(ray.y,0.,1.);
    vec3 zenith = mix(haze,vec3(.11,.16,.25),smoothstep(0.,.55,up));
    float alignment = dot(ray.xz,normalize(sun.xz)) / max(length(vec3(ray.xz,up)),.0001);
    return zenith + vec3(.10,.08,.05)*pow(max(alignment,0.),6.)*(1.-up);
  }
  vec3 aerial(vec3 color,vec3 ray,float distanceKm) {
    float transmission = exp(-max(distanceKm-fogStart,0.)*.000592593);
    return mix(sky(ray),color,transmission);
  }
  vec3 finishLight(vec3 c) {
    float y = gl_FragCoord.y/viewport.y;
    float edge = smoothstep(.80,1.,y)+1.-smoothstep(0.,.12,y);
    vec3 mapped = clamp(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),0.,1.);
    return mapped*(1.-.10*edge);
  }
`;

export const land = atmosphere + `
  uniform sampler2D shadowAtlas;
  uniform float rise, cut;
  varying vec3 world;

  vec3 landColor(float h) {
    vec3 c = mix(vec3(.50,.50,.40),vec3(.83,.76,.61),smoothstep(200.,1290.,h));
    c = mix(c,vec3(.55,.51,.43),smoothstep(1290.,1500.,h));
    c = mix(c,vec3(.34,.41,.33),smoothstep(1500.,2200.,h));
    c = mix(c,vec3(.34,.36,.32),smoothstep(2200.,3000.,h));
    return mix(c,vec3(.78),smoothstep(3150.,3700.,h));
  }
  float shadeOnLand() {
    if (rise<=.01 || cut<=0.) return 1.;
    vec2 uv = (world.xz-world.y*sun.xz/sun.y+vec2(144.,280.))/vec2(672.,800.);
    if (any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) return 1.;
    vec2 pixel = 1./vec2(textureSize(shadowAtlas,0));
    float shadow = texture2D(shadowAtlas,uv).r * .4;
    shadow += .15*(texture2D(shadowAtlas,uv+pixel).r + texture2D(shadowAtlas,uv-pixel).r
                + texture2D(shadowAtlas,uv+vec2(pixel.x,-pixel.y)).r
                + texture2D(shadowAtlas,uv+vec2(-pixel.x,pixel.y)).r);
    return 1.-.235*shadow*smoothstep(.01,.09,rise);
  }
`;

export function skyline(camera, uniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, inverseProjection: { value: camera.projectionMatrixInverse } },
    vertexShader: `
      uniform mat4 inverseProjection;
      varying vec3 looking;
      void main() {
        looking=(vec4((inverseProjection*vec4(position.xy,1.,1.)).xyz,0.)*viewMatrix).xyz;
        gl_Position=vec4(position.xy,1.,1.);
      }
    `,
    fragmentShader: atmosphere + `
      varying vec3 looking;
      void main() {
        gl_FragColor=vec4(finishLight(sky(normalize(looking))),1.);
      }
    `,
    depthWrite: false, depthTest: false
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  return sky;
}

// Project the time solid onto the zero-height plane along the sun direction.
// The footprint stays fixed during an orbit. Regenerate it only when the solid changes.
export function shadowMap(renderer, uniforms) {
  const map = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, format: THREE.RedFormat });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,0,2);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, samples: { value: 96 } },
    vertexShader: `
      varying vec2 st;
      void main() {
        st=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }
    `,
    fragmentShader: atmosphere + `
      varying vec2 st;
      uniform sampler2D history, threshold;
      uniform float cut, timeHeight, slice;
      uniform bool section;
      uniform vec2 sizeKm;
      uniform int samples;
      void main() {
        vec2 base=st*vec2(672.,800.)-vec2(144.,280.);
        float top=cut*timeHeight+1.5;
        vec2 path=sun.xz/sun.y;
        float hit=0.;
        for (int i=0;i<128;i++) {
          if (i>=samples) break;
          float y=top*(float(i)+.5)/float(samples);
          vec2 p=base+y*path;
          if (p.x < -140. || p.y < -275.) break;
          if (p.x > 140. || p.y > 275. || (section && p.y>slice)) continue;
          vec4 d=texture2D(threshold,p/sizeKm+.5);
          float u=(y-dot(d.ba,vec2(19.584,.0765))+3.834)/timeHeight;
          if (u<0. || u>cut) continue;
          vec2 h=texture2D(history,vec2((u*4095.+.5)/4096.,.5)).rg;
          if (dot(h-d.rg,vec2(256.,1.))>=0.) { hit=1.;break; }
        }
        gl_FragColor=vec4(hit,0.,0.,1.);
      }
    `
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), material));
  uniforms.shadowAtlas = { value: map.texture };
  let previous;
  return fast => {
    const size = fast ? 448 : 1024;
    const key = [uniforms.timeHeight.value, uniforms.cut.value, uniforms.section.value, uniforms.slice.value].join();
    if (previous === key && map.width >= size) return;
    previous = key;
    material.uniforms.samples.value = fast ? 48 : 128;
    if (map.width !== size) map.setSize(size,size);
    renderer.setRenderTarget(map);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
  };
}
