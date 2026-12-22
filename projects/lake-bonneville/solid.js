import * as THREE from "three";
import { air } from "./shaders.js";

// Deep Time: 35,000 years of lake as one solid.
//
// There is no mesh for this shape. For each pixel the shader walks along the line of sight and
// asks one question at every step: at this place and this time, was the lake at least as high as
// the level that floods this ground? The first yes is the surface. This is called ray marching.
const lookup = `
  uniform sampler2D history, threshold;
  uniform float timeHeight, cut, slice;
  uniform vec2 sizeKm;
  uniform bool section;
  // Returns the lake level that floods this ground, then the height of the ground in the scene.
  vec2 field(vec2 p) {
    vec4 d = texture2D(threshold, p / sizeKm + .5);
    return vec2(1270. + dot(d.rg, vec2(1305.6, 5.1)), dot(d.ba, vec2(19.584, .0765)) - 3.834);
  }
  // The lake level at a height in the solid. u runs from 0, 35,000 years ago, to 1, the year 2026.
  float plane(float u) {
    vec2 h = texture2D(history, vec2((clamp(u, 0., 1.) * 4095. + .5) / 4096., .5)).rg;
    return 1270. + dot(h, vec2(1305.6, 5.1));
  }
`;

const volume = `
  varying vec3 exitPoint;
  uniform float uLevel, stride;
  uniform mat4 projectionMatrix;
` + air + lookup + `
  float density(vec3 p) {
    vec2 d = field(p.xz);
    float u = (p.y - d.y) / timeHeight;
    if (u < 0. || u > cut) return -1.;
    return plane(u) - d.x;
  }
  // Old layers are deep blue and recent layers are pale.
  vec3 strata(float t) {
    vec3 c = mix(vec3(.010, .026, .070), vec3(.018, .075, .140), smoothstep(0., .28, t));
    c = mix(c, vec3(.045, .170, .235), smoothstep(.25, .46, t));
    c = mix(c, vec3(.200, .270, .240), smoothstep(.485, .60, t));
    c = mix(c, vec3(.520, .420, .270), smoothstep(.60, .78, t));
    return mix(c, vec3(.800, .720, .560), smoothstep(.78, 1., t));
  }
  void main() {
    vec3 ray = normalize(exitPoint - cameraPosition);
    vec3 bound = vec3(140., cut * timeHeight + 3., 275.);
    vec3 lo = (vec3(-140., -1., -275.) - cameraPosition) / ray;
    vec3 hi = (vec3(bound.xy, section ? slice : bound.z) - cameraPosition) / ray;
    vec3 entry = min(lo, hi), end = max(lo, hi);
    float t = max(0., max(max(entry.x, entry.y), entry.z));
    float farT = min(min(end.x, end.y), end.z);
    if (farT <= t) discard;
    float first = t;
    bool found = false;
    for (int i = 0; i < 1152; i++) {
      if (t > farT) break;
      vec3 p = cameraPosition + ray * t;
      vec2 d = field(p.xz);
      float u = (p.y - d.y) / timeHeight;
      if (u >= 0. && u <= cut && plane(u) >= d.x) { found = true; break; }
      t += stride;
    }
    if (!found) discard;
    // The step went a little too far. Halve the gap seven times to land on the surface.
    float a = max(first, t - stride);
    for (int i = 0; i < 7; i++) {
      float mid = (a + t) * .5;
      if (density(cameraPosition + ray * mid) >= 0.) t = mid;
      else a = mid;
    }
    vec3 p = cameraPosition + ray * t;
    vec2 d = field(p.xz);
    float u = clamp((p.y - d.y) / timeHeight, 0., cut);
    float age = 35000. - 35076. * u;
    bool side = section && abs(p.z - slice) < .04;
    bool cap = !side && (cut - u) * timeHeight < .12;
    vec2 q = vec2(.46, 0.);
    float dx = field(p.xz + q.xy).x - field(p.xz - q.xy).x;
    float dz = field(p.xz + q.yx).x - field(p.xz - q.yx).x;
    float dh = plane(u - .46 / timeHeight) - plane(u + .46 / timeHeight);
    vec3 n = normalize(vec3(dx, dh + .0001, dz));
    if (dot(ray, n) > 0.) n = -n;
    if (side) n = vec3(0., 0., 1.);
    if (cap) n = vec3(0., 1., 0.);
    vec3 base = strata(u);
    if (abs(n.y) < .76) {
      float line = abs(fract(age * .001 + .5) - .5);
      base *= .74 + .26 * smoothstep(.008, .032, line);
      if (abs(fract(age / 5000. + .5) - .5) < .008) base *= .66;
    }
    if (abs(age - 18200.) < 68.) base = vec3(.560, .110, .032); // the flood
    if (cap) base = mix(vec3(.110, .330, .380), vec3(.006, .030, .085), pow(clamp((uLevel - d.x) / 320., 0., 1.), .55));
    float shadow = 1.;
    for (int i = 1; i <= 26; i++) {
      vec3 test = p + SUN * (float(i * i) * .75) + n * .6;
      if (test.y > bound.y) break;
      if ((!section || test.z < slice) && density(test) > .0) { shadow = .34; break; }
    }
    float ao = mix(.50, 1., smoothstep(0., 4.86, p.y - d.y));
    // Sky from above, sun from the northwest and a weak bounce that keeps the shaded side readable.
    vec3 light = vec3(.30, .38, .52) * (.5 + .5 * n.y) * ao + vec3(1.42, 1.30, 1.10) * max(dot(n, SUN), 0.) * shadow
      + vec3(.34, .30, .26) * max(dot(n, normalize(vec3(.5, .15, .85))), 0.) * ao;
    vec3 color = base * light + HORIZON * .16 * pow(max(0., 1. - abs(dot(ray, n))), 3.);
    if (cap) color += .5 * shadow * pow(max(dot(reflect(ray, n), SUN), 0.), 60.);
    // Write the true depth, so a mountain in front of the solid hides its foot.
    vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.);
    gl_FragDepth = clip.z / clip.w * .5 + .5;
    gl_FragColor = vec4(develop(aerial(color, ray, t)), 1.);
  }
`;

function texture(bytes, width, height, format = THREE.RGBAFormat) {
  const tex = new THREE.DataTexture(bytes, width, height, format);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Build the lookup textures for the shader.
export function sculpture(data, uniforms) {
  const { connection, dem, info } = data;
  const { cols, rows } = info;
  const cells = new Uint8Array(connection.length * 4);
  const curve = new Uint8Array(4096 * 2);
  function pack(bytes, offset, h) {
    const v = Math.round((h - 1270) * 50);
    bytes[offset] = v >> 8;
    bytes[offset + 1] = v & 255;
  }
  // Match the native three-cell box filter without changing probe or area data.
  const field = Float32Array.from(connection, (h, i) => h || Math.min(1613.42, Math.max(1553.92, dem[i] / 10)));
  for (let i = 0; i < connection.length; i++) {
    let h = field[i];
    if (i >= cols + 1 && i < field.length - cols - 1 && i % cols && i % cols < cols - 1) {
      h = (field[i-cols-1] + field[i-cols] + field[i-cols+1] + field[i-1] + h +
        field[i+1] + field[i+cols-1] + field[i+cols] + field[i+cols+1]) / 9;
    }
    pack(cells, 4 * i, connection[i] ? h : Math.max(1553.67, h));
    cells[4 * i + 2] = dem[i] >> 8;
    cells[4 * i + 3] = dem[i] & 255;
  }
  for (let i = 0; i < 4096; i++) pack(curve, i * 2, data.at(35000 - 35076 * i / 4095)[1]);
  uniforms.threshold.value = texture(cells, cols, rows);
  uniforms.history.value = texture(curve, 4096, 1, THREE.RGFormat);
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide,
    vertexShader: `
      varying vec3 exitPoint;
      void main() {
        exitPoint = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(exitPoint, 1.);
        gl_Position.z = min(gl_Position.z, gl_Position.w * .9999);
      }
    `,
    fragmentShader: volume
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(280, 1, 550), material);
  mesh.renderOrder = 3;
  return mesh;
}

// Project the solid onto the ground along the direction of the sun.
// The footprint stays fixed during an orbit. Draw it again only when the solid changes.
export function shadowMap(renderer, uniforms) {
  const map = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, format: THREE.RedFormat });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const material = new THREE.ShaderMaterial({
    uniforms: Object.assign(Object.create(null), uniforms, { samples: { value: 96 } }),
    vertexShader: "varying vec2 st; void main() { st = uv; gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: `
      varying vec2 st;
      uniform int samples;
    ` + air + lookup + `
      void main() {
        vec2 base = st * vec2(620., 890.) - vec2(144., 280.);
        float top = cut * timeHeight + 1.5;
        vec2 path = SUN.xz / SUN.y;
        float hit = 0.;
        for (int i = 0; i < 128; i++) {
          if (i >= samples) break;
          float y = top * (float(i) + .5) / float(samples);
          vec2 p = base + y * path;
          if (p.x < -140. || p.y < -275.) break;
          if (p.x > 140. || p.y > 275. || (section && p.y > slice)) continue;
          vec2 d = field(p);
          float u = (y - d.y) / timeHeight;
          if (u < 0. || u > cut) continue;
          if (plane(u) >= d.x) { hit = 1.; break; }
        }
        gl_FragColor = vec4(hit, 0., 0., 1.);
      }
    `
  });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  uniforms.uShadow.value = map.texture;
  let previous;
  function update(fast) {
    const size = fast ? 448 : 1024;
    const key = [uniforms.timeHeight.value, uniforms.cut.value, uniforms.section.value, uniforms.slice.value].join();
    if (previous === key && map.width >= size) return;
    previous = key;
    material.uniforms.samples.value = fast ? 48 : 128;
    if (map.width !== size) map.setSize(size, size);
    renderer.setRenderTarget(map);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
  }
  update.ready = () => {
    renderer.setRenderTarget(map);
    const done = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    return done;
  };
  return update;
}
